# AirTrace: Live Flight Tracker (React + Node.js/Express + Google Maps)

AirTrace shows live aircraft positions on a Google Map. Click a flight to see its airline, origin and destination.

**Tech stack:** React (Vite), Node.js, Express, Google Maps JavaScript API, OpenSky Network API, adsbdb API

## Features
- Live aircraft positions for the visible map area
- Flight details on click: airline, origin and destination airports
- OAuth2 (client-credentials) authentication with OpenSky, with token reuse until shortly before expiry
- In-memory caching: flight data for 30 seconds, route data for 6 hours
- Falls back to the last cached data if OpenSky is unavailable, and returns a clear error on rate limits

## 1. Backend
Requires Node.js 18 or higher.

    cd backend
    cp .env.example .env            # Windows: copy .env.example .env
    npm install
    npm start                       # runs on http://localhost:5000

Add your OpenSky API credentials to `backend/.env`:

    OSKY_CLIENT_ID=your-client-id
    OSKY_CLIENT_SECRET=your-client-secret
    PORT=5000

Never commit `.env`. It is listed in `.gitignore`.

### API endpoints
| Endpoint | Description |
|---|---|
| `GET /api/flights?lamin=&lamax=&lomin=&lomax=` | Airborne flights inside a bounding box |
| `GET /api/route/:callsign` | Airline, origin and destination for a callsign |

Example: `http://localhost:5000/api/flights?lamin=8&lamax=14&lomin=76&lomax=82`

## 2. Frontend

    cd frontend
    cp .env.example .env            # then put your Google Maps key in .env
    npm install
    npm run dev                     # open the URL it prints (usually :5173)

## Google Maps key
Google Cloud Console -> create project -> enable "Maps JavaScript API"
-> Credentials -> create API key (billing must be enabled; monthly free credit applies).

## OpenSky credentials
Create an account at opensky-network.org, then create an API client in your account page to get a client ID and secret.

## Notes
- Live positions: OpenSky Network (free, rate-limited). The backend caches each area for 30 seconds, so refreshing faster than that returns cached data.
- Origin/destination: adsbdb.com by callsign, cached for 6 hours. Some flights have no route data.

## Deployment
- Backend: Render or Railway. Build command `npm install`, start command `npm start`, and add the OpenSky variables in the dashboard.
- Frontend: Vercel. Set the API URL to the deployed backend.