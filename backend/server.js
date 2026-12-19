require("dotenv").config();
const dns = require("dns");
const express = require("express");
const cors = require("cors");
const mongoose = require("mongoose");

dns.setDefaultResultOrder("ipv4first");

const app = express();
app.use(cors());
app.use(express.json({ limit: "1mb" }));

// ======================================
// CONFIG
// ======================================

const MONGODB_URI = (process.env.MONGODB_URI || "").trim();
const ADMIN_KEY = (process.env.ADMIN_KEY || "").trim(); // optional, protects write endpoints

const ADSBDB = "https://api.adsbdb.com/v0/callsign/";

const MAX_FLIGHTS = 100;
const ROUTE_TIMEOUT = 15 * 1000;
const ROUTE_TTL = 6 * 60 * 60 * 1000; // 6 hours
const MOVE_INTERVAL_MS = 5000;

// Area where simulated aircraft fly (around Chennai / South India)
const BOX = { latMin: 9, latMax: 17, lonMin: 76, lonMax: 84 };

const routeCache = new Map();

// ======================================
// DATABASE MODEL (no auto-delete)
// ======================================

const flightSchema = new mongoose.Schema(
  {
    icao24: { type: String, required: true, unique: true },
    callsign: String,
    country: String,
    lat: Number,
    lon: Number,
    altitude_m: Number,
    speed_ms: Number,
    heading: Number,
    updatedAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

flightSchema.index({ lat: 1, lon: 1 });

const Flight = mongoose.model("Flight", flightSchema);

// ======================================
// HELPERS
// ======================================

const toNum = (v) => (v === undefined || v === "" ? NaN : Number(v));

function describeError(e) {
  const c = e && e.cause;
  if (c) return [c.code, c.message].filter(Boolean).join(": ") || String(c);
  return (e && e.message) || String(e);
}

function requireAdmin(req, res, next) {
  if (!ADMIN_KEY) return next();
  if (req.get("x-admin-key") === ADMIN_KEY) return next();
  return res.status(401).json({ error: "Unauthorized" });
}

// ======================================
// SIMULATED FLIGHT DATA
// ======================================

const AIRLINES = ["AIC", "IGO", "SEJ", "VTI", "UAE", "SIA", "QTR", "ETD", "AXB", "TGW"];
const COUNTRIES = ["India", "India", "India", "India", "UAE", "Singapore", "Qatar", "UAE", "India", "Singapore"];

function generateFlights(n = 100) {
  const rand = (a, b) => a + Math.random() * (b - a);
  return Array.from({ length: n }, (_, i) => {
    const k = Math.floor(Math.random() * AIRLINES.length);
    return {
      icao24: (0x800000 + i).toString(16),
      callsign: AIRLINES[k] + Math.floor(rand(100, 999)),
      country: COUNTRIES[k],
      lat: +rand(BOX.latMin, BOX.latMax).toFixed(4),
      lon: +rand(BOX.lonMin, BOX.lonMax).toFixed(4),
      altitude_m: Math.round(rand(3000, 12000)),
      speed_ms: Math.round(rand(150, 260)),
      heading: Math.round(rand(0, 359)),
    };
  });
}

async function saveFlights(list) {
  const ops = list
    .filter((f) => f && f.icao24 && Number.isFinite(f.lat) && Number.isFinite(f.lon))
    .slice(0, MAX_FLIGHTS)
    .map((f) => ({
      updateOne: {
        filter: { icao24: String(f.icao24) },
        update: {
          $set: {
            icao24: String(f.icao24),
            callsign: f.callsign || "",
            country: f.country || null,
            lat: f.lat,
            lon: f.lon,
            altitude_m: f.altitude_m ?? null,
            speed_ms: f.speed_ms ?? null,
            heading: f.heading ?? 0,
            updatedAt: new Date(),
          },
        },
        upsert: true,
      },
    }));

  if (!ops.length) return 0;
  await Flight.bulkWrite(ops);
  return ops.length;
}

// Moves every aircraft along its heading so the map looks live
async function moveFlights() {
  const flights = await Flight.find().lean();
  if (!flights.length) return;

  const dt = MOVE_INTERVAL_MS / 1000;
  const ops = flights.map((f) => {
    const dist = (f.speed_ms || 200) * dt * 20; // x20 so motion is visible
    const rad = ((f.heading || 0) * Math.PI) / 180;
    let lat = f.lat + (dist * Math.cos(rad)) / 111000;
    let lon =
      f.lon + (dist * Math.sin(rad)) / (111000 * Math.cos((f.lat * Math.PI) / 180));
    let heading = f.heading || 0;

    if (lat < BOX.latMin || lat > BOX.latMax || lon < BOX.lonMin || lon > BOX.lonMax) {
      heading = (heading + 180) % 360; // turn around at the edge
      lat = Math.min(BOX.latMax, Math.max(BOX.latMin, lat));
      lon = Math.min(BOX.lonMax, Math.max(BOX.lonMin, lon));
    }

    return {
      updateOne: {
        filter: { _id: f._id },
        update: { $set: { lat, lon, heading, updatedAt: new Date() } },
      },
    };
  });

  await Flight.bulkWrite(ops);
}

// ======================================
// FLIGHTS API
// ======================================

app.get("/api/flights", async (req, res) => {
  const lamin = toNum(req.query.lamin);
  const lamax = toNum(req.query.lamax);
  const lomin = toNum(req.query.lomin);
  const lomax = toNum(req.query.lomax);

  if (![lamin, lamax, lomin, lomax].every(Number.isFinite)) {
    return res.status(400).json({
      error: "lamin, lamax, lomin, lomax are required numbers",
    });
  }

  if (
    lamin < -90 ||
    lamax > 90 ||
    lomin < -180 ||
    lomax > 180 ||
    lamin >= lamax ||
    lomin >= lomax
  ) {
    return res.status(400).json({ error: "Invalid geographic bounding box" });
  }

  try {
    const flights = await Flight.find({
      lat: { $gte: lamin, $lte: lamax },
      lon: { $gte: lomin, $lte: lomax },
    })
      .select("-_id -updatedAt")
      .limit(MAX_FLIGHTS)
      .lean();

    return res.json(flights);
  } catch (e) {
    console.error("Database query failed:", e.message);
    return res.status(500).json({ error: "Database error" });
  }
});

// Upload your own flights (Postman: POST, raw JSON array)
app.post("/api/flights/bulk", requireAdmin, async (req, res) => {
  const list = Array.isArray(req.body) ? req.body : req.body && req.body.flights;
  if (!Array.isArray(list) || !list.length) {
    return res.status(400).json({ error: "Send a JSON array of flights" });
  }
  try {
    const saved = await saveFlights(list);
    if (!saved) return res.status(400).json({ error: "No valid flights" });
    res.json({ saved });
  } catch (e) {
    res.status(500).json({ error: "Database error", details: e.message });
  }
});

// Generate 100 simulated flights
app.post("/api/flights/seed", requireAdmin, async (req, res) => {
  try {
    const saved = await saveFlights(generateFlights(MAX_FLIGHTS));
    res.json({ saved });
  } catch (e) {
    res.status(500).json({ error: "Database error", details: e.message });
  }
});

// ======================================
// AIRCRAFT ROUTE API
// ======================================

app.get("/api/route/:callsign", async (req, res) => {
  const callsign = (req.params.callsign || "").trim().toUpperCase();

  if (!callsign) {
    return res.status(400).json({ error: "Empty callsign" });
  }

  const hit = routeCache.get(callsign);

  if (hit && Date.now() - hit.time < ROUTE_TTL) {
    return res.json(hit.data);
  }

  let data;

  try {
    console.log(`Fetching route for ${callsign}`);

    const r = await fetch(ADSBDB + encodeURIComponent(callsign), {
      signal: AbortSignal.timeout(ROUTE_TIMEOUT),
    });

    if (!r.ok) throw new Error(`ADSBDB HTTP ${r.status}`);

    data = await r.json();
  } catch (e) {
    console.error("Route lookup failed:", e.message, e.cause || "");

    if (hit) return res.json(hit.data);

    return res.status(502).json({
      error: "Route lookup failed",
      details: describeError(e),
    });
  }

  const resp = data && data.response;
  const fr = resp && typeof resp === "object" ? resp.flightroute : null;

  let result;

  if (!fr) {
    result = { found: false };
  } else {
    const airport = (a = {}) => ({
      name: a.name,
      city: a.municipality,
      country: a.country_name,
      iata: a.iata_code,
      lat: a.latitude,
      lon: a.longitude,
    });

    result = {
      found: true,
      airline: (fr.airline || {}).name,
      origin: airport(fr.origin),
      destination: airport(fr.destination),
    };
  }

  routeCache.set(callsign, { time: Date.now(), data: result });

  return res.json(result);
});

// ======================================
// HEALTH CHECK
// ======================================

app.get("/api/health", async (req, res) => {
  try {
    const count = await Flight.countDocuments();
    const newest = await Flight.findOne()
      .sort({ updatedAt: -1 })
      .select("updatedAt")
      .lean();

    res.json({
      db: mongoose.connection.readyState === 1 ? "connected" : "not connected",
      storedFlights: count,
      lastUpdate: newest ? newest.updatedAt : null,
    });
  } catch (e) {
    res.status(500).json({ error: "Health check failed", details: e.message });
  }
});

// ======================================
// HOME API
// ======================================

app.get("/", (req, res) => {
  res.json({
    name: "AirTrace API",
    status: "running",
    source: "Simulated demo data (MongoDB)",
    storage: "MongoDB Atlas",
    endpoints: [
      "GET /api/flights",
      "POST /api/flights/bulk",
      "POST /api/flights/seed",
      "GET /api/route/:callsign",
      "GET /api/health",
    ],
  });
});

// ======================================
// START
// ======================================

const PORT = process.env.PORT || 5000;

async function start() {
  if (!MONGODB_URI) throw new Error("MONGODB_URI is not set");

  await mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 15000 });
  console.log("Connected to MongoDB Atlas");

  await Flight.init();

  // Seed 100 flights once if the collection is empty
  if ((await Flight.countDocuments()) === 0) {
    const n = await saveFlights(generateFlights(MAX_FLIGHTS));
    console.log(`Seeded ${n} simulated flights`);
  }

  // Keep the aircraft moving
  setInterval(() => {
    moveFlights().catch((e) => console.error("Move failed:", e.message));
  }, MOVE_INTERVAL_MS);

  app.listen(PORT, () => {
    console.log("--------------------------------");
    console.log(`AirTrace backend running on port ${PORT}`);
    console.log("--------------------------------");
  });
}

start().catch((e) => {
  console.error("Startup failed:", e.message);
  process.exit(1);
});