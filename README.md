# QiuLa

A local MVP demo of a PWA-style civic map for Florence, Italy. Users can browse active nearby events, report something, confirm it, or mark it as no longer actual.

## Tech

- Frontend: React + Vite
- Map: Leaflet + OpenStreetMap tiles
- Backend: Node.js + Express
- Storage: JSON file persistence at `backend/data/events.json`
- Live updates: local in-memory Server-Sent Events

## Install

Install dependencies in each app:

```bash
cd backend
npm install

cd ../frontend
npm install
```

## Run

Start the backend:

```bash
cd backend
npm run dev
```

Backend URL:

```text
http://localhost:4000
```

Start the frontend in another terminal:

```bash
cd frontend
npm run dev
```

Frontend URL:

```text
http://localhost:5173
```

To open on a phone connected to the same network, use the network URL printed by Vite. The frontend dev server proxies `/api` requests to the backend.

## Radar Mode

QiuLa uses a radar area to keep the map focused instead of showing every event at once.

- Default radius: `1 km`
- Radius options: `500 m`, `1 km`, `3 km`, `5 km`, `10 km`
- The selected radius is saved in `localStorage`
- If geolocation is allowed, the radar starts around the user
- If geolocation is denied, the radar uses the current map center
- The radar circle is drawn on the map
- `Around me` tries geolocation again and moves the radar there
- `Search this area` sets the radar center to the current map center

The app does not aggressively recenter the map. It only moves the map when the user explicitly chooses actions such as `Around me` or selecting a feed item outside the visible map.

## Radius API

The backend supports radius filtering:

```text
GET /api/events?lat={lat}&lng={lng}&radius={meters}
```

When `lat`, `lng`, and `radius` are provided, the API returns only active non-expired events inside the radius and adds:

```json
{
  "distance_m": 220
}
```

Without radius params, `GET /api/events` keeps the original behavior and returns all active non-expired events.

## Live Updates

The frontend loads events once with `GET /api/events?...radar params...`, then listens to:

```text
GET /api/events/stream
```

SSE delta messages update local state without refetching everything:

- `event_created`
- `event_updated`
- `event_resolved`

If SSE is connected, fallback polling is rare. If SSE fails, the frontend falls back to periodic refresh.

SSE is local and in-memory only. It is fine for this local MVP, but it is not production-scalable across multiple backend instances. A later production version would need Redis Pub/Sub or a similar shared message layer.

## Demo Flow

1. Open the frontend.
2. Choose a radar radius.
3. Browse nearby active events on the map and in the bottom feed.
4. Tap `+` to report something.
5. Choose a category, add an optional short description, then use current location or choose on map.
6. Submit the event.
7. If the event is inside the current radar area, it appears on the map and feed.
8. Tap a marker or feed card to sync selection.
9. Confirm the event or mark it as no longer actual.

## Two-Browser Live Test

1. Start backend and frontend.
2. Open `http://localhost:5173` in two browser windows.
3. Use the same radar area and radius in both windows.
4. Create an event in the first window.
5. The second window should receive the SSE delta and update without a full reload.

## Manual Checklist

1. Open app.
2. Allow geolocation or deny it.
3. Change radar radius.
4. Confirm radar circle changes.
5. Add event inside radar.
6. See event in map and bottom feed.
7. Open app in second browser.
8. Add event in first browser.
9. See second browser update via SSE.
10. Click marker and confirm feed card highlights.
11. Click feed card and marker highlights.
12. Pan map and click `Search this area`.
13. Confirm events reload for new radar center.
14. Test cluster hover/click summary.
15. Mark event as not actual twice and confirm it disappears.
# CityRadar
