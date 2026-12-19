import { useCallback, useEffect, useRef, useState } from "react";
import {
  MapContainer,
  TileLayer,
  Marker,
  Popup,
  useMap,
  useMapEvents,
} from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import Home from "./Home";
import "leaflet/dist/leaflet.css";
import "./map-styles.css";

const API = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");

const REFRESH_MS = 5 * 1000;

const CHENNAI = [13.0827, 80.2707];

const PLANE_PATH =
  "M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z";

function planeIcon(heading, isSelected) {
  const color = isSelected ? "#e11d48" : "#1d4ed8";
  return L.divIcon({
    className: "plane-icon",
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    html: `<svg width="28" height="28" viewBox="0 0 24 24"
      style="transform: rotate(${heading || 0}deg); display:block;">
      <path d="${PLANE_PATH}" fill="${color}" stroke="#fff" stroke-width="1"/>
    </svg>`,
  });
}

// Reports the visible map area to the parent
function BoundsWatcher({ onBounds }) {
  const map = useMap();

  useEffect(() => {
    onBounds(map.getBounds());
  }, [map, onBounds]);

  useMapEvents({
    moveend: () => onBounds(map.getBounds()),
    zoomend: () => onBounds(map.getBounds()),
  });

  return null;
}

export default function MapPage() {
  const [flights, setFlights] = useState([]);
  const [selected, setSelected] = useState(null);
  const [route, setRoute] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [boundsReady, setBoundsReady] = useState(false);

  const bounds = useRef(null);

  const handleBounds = useCallback((b) => {
    bounds.current = {
      south: b.getSouth(),
      north: b.getNorth(),
      west: b.getWest(),
      east: b.getEast(),
    };
    setBoundsReady(true);
  }, []);

  const load = useCallback(async () => {
    const b = bounds.current;
    if (!b) return;

    const q = new URLSearchParams({
      lamin: Math.max(-90, b.south),
      lamax: Math.min(90, b.north),
      lomin: Math.max(-180, b.west),
      lomax: Math.min(180, b.east),
    });

    try {
      const res = await fetch(`${API}/api/flights?${q}`);

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || res.status);
      }

      setFlights(await res.json());
      setError("");
    } catch (e) {
      setError(`Could not load flights: ${e.message}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!boundsReady) return;

    load();
    const timer = setInterval(load, REFRESH_MS);

    return () => clearInterval(timer);
  }, [boundsReady, load]);

  // Reload right after the user pans or zooms
  const handleBoundsAndReload = useCallback(
    (b) => {
      handleBounds(b);
      load();
    },
    [handleBounds, load]
  );

  async function selectFlight(flight) {
    setSelected(flight);
    setRoute(null);

    if (!flight.callsign) {
      setRoute({ found: false });
      return;
    }

    try {
      const res = await fetch(
        `${API}/api/route/${encodeURIComponent(flight.callsign)}`
      );
      setRoute(await res.json());
    } catch {
      setRoute({ found: false });
    }
  }

  return (
    <>
      <Home />
      <div className="map-page">
        <MapContainer
          center={CHENNAI}
          zoom={6}
          style={{ width: "100%", height: "calc(100vh - 75px)" }}
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          />

          <BoundsWatcher onBounds={handleBoundsAndReload} />

          {flights.map((f) => (
            <Marker
              key={f.icao24}
              position={[f.lat, f.lon]}
              icon={planeIcon(f.heading, selected?.icao24 === f.icao24)}
              eventHandlers={{ click: () => selectFlight(f) }}
            >
              {selected?.icao24 === f.icao24 && (
                <Popup
                  eventHandlers={{ remove: () => setSelected(null) }}
                >
                  <div style={{ minWidth: "180px" }}>
                    <strong>{f.callsign || f.icao24}</strong>

                    {route?.airline && <div>{route.airline}</div>}

                    {!route && <div>Loading route…</div>}

                    {route?.found && (
                      <div style={{ margin: "6px 0" }}>
                        <div>
                          From: {route.origin.city} ({route.origin.iata})
                        </div>
                        <div>
                          To: {route.destination.city} ({route.destination.iata})
                        </div>
                      </div>
                    )}

                    {route && !route.found && <div>Route not available</div>}

                    <div style={{ color: "#555", fontSize: "12px" }}>
                      {Math.round((f.altitude_m || 0) * 3.281).toLocaleString()} ft
                      {" · "}
                      {Math.round((f.speed_ms || 0) * 1.944)} kt
                      {f.country ? ` · ${f.country}` : ""}
                    </div>
                  </div>
                </Popup>
              )}
            </Marker>
          ))}
        </MapContainer>

        {loading && !error && (
          <div className="map-loading">
            Loading flights… the server can take up to a minute to wake up.
          </div>
        )}

        {error && <div className="map-error">{error}</div>}

        <div className="map-credit">
          Flight positions: simulated demo data · Routes:{" "}
          <a href="https://www.adsbdb.com" target="_blank" rel="noreferrer">
            adsbdb
          </a>
        </div>
      </div>
    </>
  );
}