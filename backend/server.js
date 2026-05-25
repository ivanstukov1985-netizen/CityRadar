import cors from "cors";
import express from "express";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const app = express();
const port = process.env.PORT || 4000;
const __dirname = dirname(fileURLToPath(import.meta.url));
const dataDir = join(__dirname, "data");
const dataFile = join(dataDir, "events.json");
const streamClients = new Set();

const categories = {
  danger: { label: "Danger", ttlHours: 2 },
  block: { label: "Blocked / Closed", ttlHours: 4 },
  weather: { label: "Weather", ttlHours: 6 },
  event: { label: "Event / Activity", ttlHours: 6 },
  urban_issue: { label: "Urban Issue", ttlHours: 24 * 7 }
};

const seedEvents = [
  ["event", 43.7696, 11.2558, "Small aperitivo gathering near Piazza della Repubblica.", "/covers/event-aperitivo.svg"],
  ["block", 43.7712, 11.2486, "Via de' Tornabuoni partly closed for maintenance.", "/covers/block-barrier.svg"],
  ["weather", 43.7761, 11.2604, "Large puddles after rain near Sant'Ambrogio.", "/covers/weather-puddle.svg"],
  ["urban_issue", 43.7669, 11.2531, "Poor lighting along this side street.", "/covers/urban-lighting.svg"],
  ["danger", 43.7684, 11.2638, "Loose paving stones near the crossing.", "/covers/danger-alert.svg"],
  ["event", 43.7624, 11.2482, "Street musicians drawing a crowd near Santo Spirito.", "/covers/event-music.svg"],
  ["block", 43.7814, 11.2522, "Temporary roadworks close to Fortezza da Basso.", "/covers/block-cone.svg"],
  ["weather", 43.7581, 11.2627, "Slippery steps after a brief storm.", "/covers/weather-rain.svg"],
  ["urban_issue", 43.7749, 11.2691, "Overflowing bin beside the bus stop.", "/covers/urban-waste.svg"],
  ["danger", 43.7732, 11.2418, "Caution: narrow passage around scaffolding.", "/covers/danger-alert.svg"],
  ["event", 43.7643, 11.2801, "Evening food market getting busy.", "/covers/event-market.svg"],
  ["block", 43.7516, 11.2459, "Bike lane blocked by temporary barriers.", "/covers/block-barrier.svg"],
  ["urban_issue", 43.7842, 11.2676, "Traffic light button appears broken.", "/covers/urban-manhole.svg"],
  ["weather", 43.7672, 11.2468, "Underpass has standing water near the curb.", "/covers/weather-puddle.svg"],
  ["danger", 43.7719, 11.2734, "Low-hanging cable marked by tape on the sidewalk.", "/covers/danger-alert.svg"]
];

function nowIso() {
  return new Date().toISOString();
}

function addHours(date, hours) {
  return new Date(date.getTime() + hours * 60 * 60 * 1000).toISOString();
}

function createSeedEvents() {
  const now = new Date();
  return seedEvents.map(([category, latitude, longitude, description, coverImage], index) => ({
    id: `seed-${index + 1}`,
    category,
    latitude,
    longitude,
    description,
    cover_image: coverImage,
    status: "active",
    confirmations_count: index % 4,
    not_actual_count: 0,
    created_at: new Date(now.getTime() - (index + 1) * 18 * 60 * 1000).toISOString(),
    expires_at: addHours(now, categories[category].ttlHours)
  }));
}

function ensureDataFile() {
  if (!existsSync(dataDir)) {
    mkdirSync(dataDir, { recursive: true });
  }

  if (!existsSync(dataFile)) {
    writeFileSync(dataFile, JSON.stringify(createSeedEvents(), null, 2));
  }
}

function loadEvents() {
  ensureDataFile();
  try {
    return JSON.parse(readFileSync(dataFile, "utf8"));
  } catch {
    return [];
  }
}

function saveEvents(events) {
  writeFileSync(dataFile, JSON.stringify(events, null, 2));
}

function isActive(event) {
  return event.status === "active" && new Date(event.expires_at).getTime() > Date.now();
}

function distanceMeters(lat1, lng1, lat2, lng2) {
  const earthRadius = 6371000;
  const toRadians = (value) => (value * Math.PI) / 180;
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLng / 2) ** 2;
  return earthRadius * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getRadiusQuery(query) {
  const lat = Number(query.lat);
  const lng = Number(query.lng);
  const radius = Number(query.radius);

  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !Number.isFinite(radius)) {
    return null;
  }

  if (radius <= 0 || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return null;
  }

  return { lat, lng, radius };
}

function sendStreamMessage(res, message) {
  res.write(`data: ${JSON.stringify(message)}\n\n`);
}

function broadcast(message) {
  for (const client of streamClients) {
    sendStreamMessage(client, message);
  }
}

function sanitizeEvent(input) {
  const category = String(input.category || "");
  if (!categories[category]) {
    return { error: "Choose a valid category." };
  }

  const latitude = Number(input.latitude);
  const longitude = Number(input.longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return { error: "Choose a valid location." };
  }

  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
    return { error: "Location is outside valid map bounds." };
  }

  return {
    category,
    latitude,
    longitude,
    description: String(input.description || "").trim().slice(0, 160)
  };
}

app.use(cors());
app.use(express.json());

app.get("/api/events", (req, res) => {
  const radiusQuery = getRadiusQuery(req.query);
  let events = loadEvents().filter(isActive);

  if (req.query.category && categories[req.query.category]) {
    events = events.filter((event) => event.category === req.query.category);
  }

  if (radiusQuery) {
    events = events
      .map((event) => ({
        ...event,
        distance_m: Math.round(
          distanceMeters(radiusQuery.lat, radiusQuery.lng, event.latitude, event.longitude)
        )
      }))
      .filter((event) => event.distance_m <= radiusQuery.radius);
  }

  res.json(events);
});

app.get("/api/events/stream", (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  streamClients.add(res);
  sendStreamMessage(res, { type: "connected" });

  const keepAlive = setInterval(() => {
    sendStreamMessage(res, { type: "ping" });
  }, 25000);

  req.on("close", () => {
    clearInterval(keepAlive);
    streamClients.delete(res);
  });
});

app.post("/api/events", (req, res) => {
  const cleaned = sanitizeEvent(req.body);
  if (cleaned.error) {
    res.status(400).json({ error: cleaned.error });
    return;
  }

  const createdAt = nowIso();
  const event = {
    id: randomUUID(),
    ...cleaned,
    status: "active",
    confirmations_count: 0,
    not_actual_count: 0,
    created_at: createdAt,
    expires_at: addHours(new Date(createdAt), categories[cleaned.category].ttlHours)
  };

  const events = loadEvents();
  events.unshift(event);
  saveEvents(events);
  broadcast({ type: "event_created", event });
  res.status(201).json(event);
});

app.post("/api/events/:id/confirm", (req, res) => {
  const events = loadEvents();
  const event = events.find((item) => item.id === req.params.id);
  if (!event) {
    res.status(404).json({ error: "Event not found." });
    return;
  }

  event.confirmations_count += 1;
  saveEvents(events);
  broadcast({
    type: "event_updated",
    event_id: event.id,
    patch: { confirmations_count: event.confirmations_count }
  });
  res.json(event);
});

app.post("/api/events/:id/not-actual", (req, res) => {
  const events = loadEvents();
  const event = events.find((item) => item.id === req.params.id);
  if (!event) {
    res.status(404).json({ error: "Event not found." });
    return;
  }

  event.not_actual_count += 1;
  if (event.not_actual_count >= 2) {
    event.status = "resolved";
  }

  saveEvents(events);
  if (event.status === "resolved") {
    broadcast({
      type: "event_resolved",
      event_id: event.id
    });
  } else {
    broadcast({
      type: "event_updated",
      event_id: event.id,
      patch: { not_actual_count: event.not_actual_count }
    });
  }
  res.json(event);
});

app.listen(port, () => {
  console.log(`QiuLa API running at http://localhost:${port}`);
});
