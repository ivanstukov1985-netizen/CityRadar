import "leaflet/dist/leaflet.css";
import "leaflet.markercluster/dist/MarkerCluster.css";
import "leaflet.markercluster/dist/MarkerCluster.Default.css";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Circle, MapContainer, Marker, TileLayer, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";
import "./styles.css";

const FLORENCE = [43.7696, 11.2558];
const DEFAULT_RADIUS = 1000;
const RADIUS_OPTIONS = [500, 1000, 3000, 5000, 10000];
const CATEGORY_PRIORITY = {
  danger: 5,
  block: 4,
  weather: 3,
  event: 2,
  urban_issue: 1
};

const categories = {
  danger: { icon: "⚠️", label: "Danger", shortLabel: "Danger" },
  block: { icon: "🚧", label: "Blocked / Closed", shortLabel: "Blocked" },
  weather: { icon: "🌧️", label: "Weather", shortLabel: "Weather" },
  event: { icon: "🎉", label: "Event / Activity", shortLabel: "Event" },
  urban_issue: { icon: "💡", label: "Urban Issue", shortLabel: "Urban Issue" }
};

const categoryKeys = Object.keys(categories);

const clusterColors = {
  danger: "#e45f3d",
  block: "#9a6a30",
  weather: "#3977b8",
  event: "#c34aa4",
  urban_issue: "#f0b323"
};

function confirmationLabel(category, count) {
  if (category === "event") {
    if (count === 0) return "New event";
    if (count <= 2) return "Happening now";
    if (count <= 5) return "People are there";
    return "Hot nearby";
  }

  if (count === 0) return "New signal";
  if (count <= 2) return "Community noticed";
  if (count <= 5) return "Strong community confirmation";
  return "Hot signal";
}

function markerBadge(category, count) {
  if (count === 0) return category === "event" ? "New" : "New";
  if (count >= 6) return category === "event" ? "Hot" : "Hot";
  return category === "event" ? "Now" : String(count);
}

function confirmButtonLabel(category) {
  return category === "event" ? "It's happening" : "I also see this";
}

function notActualButtonLabel(category) {
  return category === "event" ? "Event ended" : "No longer actual";
}

function eventIcon(event, isDraft = false, isSelected = false) {
  const category = typeof event === "string" ? event : event.category;
  const confirmations = typeof event === "string" ? 0 : event.confirmations_count;
  return L.divIcon({
    className: `event-marker marker-${category} ${isDraft ? "draft" : ""} ${isSelected ? "selected" : ""}`,
    html: `<span class="marker-symbol">${categories[category]?.icon || "•"}</span>${isDraft ? "" : `<b class="marker-badge">${markerBadge(category, confirmations)}</b>`}`,
    iconSize: [42, 42],
    iconAnchor: [21, 38],
    popupAnchor: [0, -34]
  });
}

function emptyCategoryCounts() {
  return categoryKeys.reduce((result, key) => ({ ...result, [key]: 0 }), {});
}

function markerCategoryBreakdown(markers) {
  return markers.reduce((counts, marker) => {
    const markerCategory = marker.options.eventCategory;
    if (counts[markerCategory] !== undefined) {
      counts[markerCategory] += 1;
    }
    return counts;
  }, emptyCategoryCounts());
}

function clusterMeta(cluster) {
  const markers = cluster.getAllChildMarkers();
  const counts = markerCategoryBreakdown(markers);
  const activeCategories = categoryKeys.filter((key) => counts[key] > 0);
  return { total: markers.length, counts, activeCategories };
}

function clusterDonutStyle(meta) {
  try {
    let start = 0;
    const segments = meta.activeCategories.map((key) => {
      const size = (meta.counts[key] / meta.total) * 100;
      const segment = `${clusterColors[key]} ${start}% ${start + size}%`;
      start += size;
      return segment;
    });

    return segments.length ? `background: conic-gradient(${segments.join(", ")});` : "";
  } catch {
    return "";
  }
}

function clusterTooltipHtml(meta) {
  const title = `${meta.total} active ${meta.total === 1 ? "item" : "items"}`;
  const rows = meta.activeCategories
    .map((key) => (
      `<div class="cluster-tooltip-row"><i style="background:${clusterColors[key]}"></i><span>${categories[key].icon} ${categories[key].shortLabel}</span><b>${meta.counts[key]}</b></div>`
    ))
    .join("");

  return `<div class="cluster-tooltip-card"><strong>${title}</strong>${rows}</div>`;
}

function MapCenterTracker({ enabled, onCenterChange }) {
  useMapEvents({
    move(event) {
      if (enabled) {
        const center = event.target.getCenter();
        onCenterChange({ latitude: center.lat, longitude: center.lng });
      }
    },
    zoomend(event) {
      if (enabled) {
        const center = event.target.getCenter();
        onCenterChange({ latitude: center.lat, longitude: center.lng });
      }
    }
  });
  return null;
}

function MapBridge({ onMapReady, onMoveEnd }) {
  const map = useMap();

  useEffect(() => {
    onMapReady(map);
  }, [map, onMapReady]);

  useMapEvents({
    moveend(event) {
      const center = event.target.getCenter();
      onMoveEnd({ latitude: center.lat, longitude: center.lng });
    }
  });

  return null;
}

function ClusteredMarkers({ events, onClusterClick, onEventClick, selectedEventId }) {
  const map = useMap();

  useEffect(() => {
    let clusterLayer;
    let cancelled = false;

    window.L = L;

    import("leaflet.markercluster").then(() => {
      if (cancelled) return;

      clusterLayer = L.markerClusterGroup({
        showCoverageOnHover: false,
        maxClusterRadius: 48,
        zoomToBoundsOnClick: false,
        iconCreateFunction(cluster) {
          const meta = clusterMeta(cluster);
          if (meta.activeCategories.length === 1) {
            const key = meta.activeCategories[0];
            return L.divIcon({
              className: `cluster-marker cluster-single cluster-single-${key}`,
              html: `<span class="cluster-single-icon" style="background:${clusterColors[key]}"><em>${categories[key].icon}</em><b>${meta.total}</b></span>`,
              iconSize: [54, 54],
              iconAnchor: [27, 27]
            });
          }

          const donutStyle = clusterDonutStyle(meta);
          return L.divIcon({
            className: "cluster-marker",
            html: `<span class="cluster-donut" style="${donutStyle}"><b class="cluster-count">${meta.total}</b></span>`,
            iconSize: [54, 54],
            iconAnchor: [27, 27]
          });
        }
      });

      clusterLayer.on("clustermouseover", (event) => {
        if (!window.matchMedia("(hover: hover)").matches) return;
        const meta = clusterMeta(event.layer);
        event.layer
          .bindTooltip(clusterTooltipHtml(meta), {
            className: "cluster-tooltip",
            direction: "top",
            offset: [0, -24],
            opacity: 1,
            sticky: false
          })
          .openTooltip();
      });

      clusterLayer.on("clustermouseout", (event) => {
        event.layer.closeTooltip();
      });

      clusterLayer.on("clusterclick", (event) => {
        const meta = clusterMeta(event.layer);
        onClusterClick({
          total: meta.total,
          counts: meta.counts,
          activeCategories: meta.activeCategories,
          zoomIn: () => map.fitBounds(event.layer.getBounds(), { padding: [34, 34] })
        });
      });

      events.forEach((event) => {
        const marker = L.marker([event.latitude, event.longitude], {
          icon: eventIcon(event, false, event.id === selectedEventId),
          eventCategory: event.category
        });
        marker.on("click", () => onEventClick(event));
        clusterLayer.addLayer(marker);
      });

      map.addLayer(clusterLayer);
    });

    return () => {
      cancelled = true;
      if (clusterLayer) {
        map.removeLayer(clusterLayer);
      }
    };
  }, [events, map, onClusterClick, onEventClick, selectedEventId]);

  return null;
}

function timeAgo(value) {
  const seconds = Math.max(1, Math.round((Date.now() - new Date(value).getTime()) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  return `${Math.round(hours / 24)} days ago`;
}

function expiresIn(value) {
  const minutes = Math.max(0, Math.round((new Date(value).getTime() - Date.now()) / 60000));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours <= 0) return `${rest}m`;
  return `${hours}h ${rest}m`;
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

function formatDistance(value) {
  if (!Number.isFinite(value)) return "";
  if (value < 1000) return `${Math.round(value)} m`;
  return `${(value / 1000).toFixed(value < 10000 ? 1 : 0)} km`;
}

function formatRadius(value) {
  return value < 1000 ? `${value} m` : `${value / 1000} km`;
}

function withRadarDistance(event, radarCenter) {
  if (!radarCenter) return event;
  return {
    ...event,
    distance_m: Math.round(
      distanceMeters(radarCenter.latitude, radarCenter.longitude, event.latitude, event.longitude)
    )
  };
}

function isInsideRadar(event, radarCenter, radarRadius) {
  if (!radarCenter) return true;
  const distance = event.distance_m ?? withRadarDistance(event, radarCenter).distance_m;
  return distance <= radarRadius;
}

function sortImportance(event) {
  const createdMinutes = (Date.now() - new Date(event.created_at).getTime()) / 60000;
  return (
    event.confirmations_count * 2 -
    event.not_actual_count * 3 +
    CATEGORY_PRIORITY[event.category] +
    (createdMinutes < 30 ? 2 : 0)
  );
}

function App() {
  const savedRadius = Number(localStorage.getItem("qiula-radar-radius"));
  const [events, setEvents] = useState([]);
  const [activeFilter, setActiveFilter] = useState("all");
  const [selectedEventId, setSelectedEventId] = useState(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");
  const [location, setLocation] = useState(null);
  const [mapSelectMode, setMapSelectMode] = useState(false);
  const [mapCenter, setMapCenter] = useState({ latitude: FLORENCE[0], longitude: FLORENCE[1] });
  const [mapInstance, setMapInstance] = useState(null);
  const [radarCenter, setRadarCenter] = useState({ latitude: FLORENCE[0], longitude: FLORENCE[1] });
  const [radarRadius, setRadarRadius] = useState(
    RADIUS_OPTIONS.includes(savedRadius) ? savedRadius : DEFAULT_RADIUS
  );
  const [feedOpen, setFeedOpen] = useState(false);
  const [feedSort, setFeedSort] = useState("nearby");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [legendOpen, setLegendOpen] = useState(false);
  const [clusterSummary, setClusterSummary] = useState(null);
  const [liveStatus, setLiveStatus] = useState("reconnecting");
  const streamOpenedRef = useRef(false);
  const radarLocatedRef = useRef(false);
  const initialMapCenteredRef = useRef(false);
  const feedCardRefs = useRef({});

  const loadEvents = useCallback(async (center = radarCenter, radius = radarRadius) => {
    const params = new URLSearchParams({
      lat: String(center.latitude),
      lng: String(center.longitude),
      radius: String(radius)
    });
    const response = await fetch(`/api/events?${params.toString()}`);
    const data = await response.json();
    setEvents(data);
  }, [radarCenter, radarRadius]);

  useEffect(() => {
    loadEvents().catch(() => setMessage("Could not load city events. Is the backend running?"));
  }, [loadEvents]);

  useEffect(() => {
    localStorage.setItem("qiula-radar-radius", String(radarRadius));
  }, [radarRadius]);

  useEffect(() => {
    if (radarLocatedRef.current) return;
    if (!navigator.geolocation) return;
    radarLocatedRef.current = true;
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const nextCenter = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude
        };
        setRadarCenter(nextCenter);
        setMapCenter(nextCenter);
      },
      () => {},
      { enableHighAccuracy: true, timeout: 6000, maximumAge: 60000 }
    );
  }, [mapInstance]);

  useEffect(() => {
    if (!mapInstance || !radarLocatedRef.current || initialMapCenteredRef.current) return;
    initialMapCenteredRef.current = true;
    mapInstance.setView([radarCenter.latitude, radarCenter.longitude], 14, { animate: false });
  }, [mapInstance, radarCenter]);

  useEffect(() => {
    if (!window.EventSource) {
      setLiveStatus("fallback");
      return;
    }

    const stream = new EventSource("/api/events/stream");

    stream.onopen = () => {
      setLiveStatus("connected");
      if (streamOpenedRef.current) {
        loadEvents().catch(() => setLiveStatus("fallback"));
      }
      streamOpenedRef.current = true;
    };

    stream.onmessage = (message) => {
      let payload;
      try {
        payload = JSON.parse(message.data);
      } catch {
        return;
      }
      if (payload.type === "ping" || payload.type === "connected") return;

      if (payload.type === "event_created") {
        const eventWithDistance = withRadarDistance(payload.event, radarCenter);
        if (!isInsideRadar(eventWithDistance, radarCenter, radarRadius)) return;
        setEvents((current) => {
          if (current.some((event) => event.id === eventWithDistance.id)) return current;
          return [eventWithDistance, ...current];
        });
      }

      if (payload.type === "event_updated") {
        if (payload.patch?.status === "resolved") {
          setEvents((current) => current.filter((event) => event.id !== payload.event_id));
          setSelectedEventId((id) => (id === payload.event_id ? null : id));
          setClusterSummary(null);
          return;
        }
        setEvents((current) =>
          current.map((event) =>
            event.id === payload.event_id ? { ...event, ...payload.patch } : event
          )
        );
      }

      if (payload.type === "event_resolved") {
        setEvents((current) => current.filter((event) => event.id !== payload.event_id));
        setSelectedEventId((id) => (id === payload.event_id ? null : id));
        setClusterSummary(null);
      }
    };

    stream.onerror = () => {
      setLiveStatus("reconnecting");
    };

    return () => {
      stream.close();
    };
  }, [loadEvents, radarCenter, radarRadius]);

  useEffect(() => {
    const intervalMs = liveStatus === "connected" ? 120000 : 20000;
    const poll = setInterval(() => {
      loadEvents()
        .then(() => {
          if (liveStatus !== "connected") {
            setLiveStatus("fallback");
          }
        })
        .catch(() => setLiveStatus("offline"));
    }, intervalMs);

    return () => clearInterval(poll);
  }, [liveStatus, loadEvents]);

  const visibleEvents = useMemo(() => {
    if (activeFilter === "all") return events;
    return events.filter((event) => event.category === activeFilter);
  }, [activeFilter, events]);

  const sortedFeedEvents = useMemo(() => {
    const items = [...visibleEvents];
    if (feedSort === "important") {
      return items.sort((a, b) => sortImportance(b) - sortImportance(a));
    }
    if (feedSort === "soon") {
      return items.sort((a, b) => new Date(a.expires_at) - new Date(b.expires_at));
    }
    return items.sort((a, b) => (a.distance_m ?? Infinity) - (b.distance_m ?? Infinity));
  }, [feedSort, visibleEvents]);

  useEffect(() => {
    if (!selectedEventId || !feedOpen) return;
    feedCardRefs.current[selectedEventId]?.scrollIntoView({
      behavior: "smooth",
      block: "nearest"
    });
  }, [feedOpen, selectedEventId, sortedFeedEvents]);

  const mapAwayFromRadar = useMemo(() => {
    if (!mapCenter || !radarCenter) return false;
    return distanceMeters(
      mapCenter.latitude,
      mapCenter.longitude,
      radarCenter.latitude,
      radarCenter.longitude
    ) > Math.min(300, radarRadius * 0.25);
  }, [mapCenter, radarCenter, radarRadius]);

  const filterCounts = useMemo(() => {
    return events.reduce(
      (counts, event) => {
        counts.all += 1;
        counts[event.category] = (counts[event.category] || 0) + 1;
        return counts;
      },
      { all: 0, danger: 0, block: 0, weather: 0, event: 0, urban_issue: 0 }
    );
  }, [events]);

  function openCreate() {
    setSheetOpen(true);
    setSelectedEventId(null);
    setClusterSummary(null);
    setLegendOpen(false);
    setCategory("");
    setDescription("");
    setLocation(null);
    setMapSelectMode(false);
    setMessage("");
  }

  function useCurrentLocation() {
    setMessage("Finding your location...");
    if (!navigator.geolocation) {
      setMessage("Location is unavailable. Choose a point on the map.");
      chooseOnMap();
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocation({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude
        });
        setMapSelectMode(false);
        setMessage("Location added.");
      },
      () => {
        setMessage("Location was unavailable. Choose a point on the map.");
        chooseOnMap();
      },
      { enableHighAccuracy: true, timeout: 7000, maximumAge: 30000 }
    );
  }

  function chooseOnMap() {
    setMapSelectMode(true);
    setSheetOpen(false);
    setSelectedEventId(null);
    setClusterSummary(null);
    setMessage("");
  }

  function confirmMapLocation() {
    setLocation(mapCenter);
    setMapSelectMode(false);
    setSheetOpen(true);
    setMessage("Location selected.");
  }

  function cancelMapLocation() {
    setMapSelectMode(false);
    setSheetOpen(true);
    setMessage("");
  }

  function searchThisArea() {
    setRadarCenter(mapCenter);
    setSelectedEventId(null);
    setClusterSummary(null);
    loadEvents(mapCenter, radarRadius).catch(() => setMessage("Could not load this radar area."));
  }

  function useRadarAroundMe() {
    if (!navigator.geolocation) {
      setMessage("Location is unavailable. Using the current map area.");
      searchThisArea();
      return;
    }

    setMessage("Finding your location...");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const nextCenter = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude
        };
        setRadarCenter(nextCenter);
        setMapCenter(nextCenter);
        setSelectedEventId(null);
        setClusterSummary(null);
        mapInstance?.setView([nextCenter.latitude, nextCenter.longitude], mapInstance.getZoom(), {
          animate: true
        });
        loadEvents(nextCenter, radarRadius).catch(() => setMessage("Could not load nearby events."));
        setMessage("Radar moved around you.");
      },
      () => {
        setMessage("Location was unavailable. Use Search this area instead.");
      },
      { enableHighAccuracy: true, timeout: 7000, maximumAge: 30000 }
    );
  }

  function changeRadarRadius(value) {
    const nextRadius = Number(value);
    setRadarRadius(nextRadius);
    setSelectedEventId(null);
    setClusterSummary(null);
    loadEvents(radarCenter, nextRadius).catch(() => setMessage("Could not update radar radius."));
  }

  async function submitEvent(event) {
    event.preventDefault();
    if (!category) {
      setMessage("Choose a category first.");
      return;
    }
    if (!location) {
      setMessage("Use your current location or choose a point on the map.");
      return;
    }

    setSubmitting(true);
    setMessage("");
    try {
      const response = await fetch("/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, description, ...location })
      });
      const created = await response.json();
      if (!response.ok) throw new Error(created.error || "Could not create event.");
      const createdWithDistance = withRadarDistance(created, radarCenter);
      if (isInsideRadar(createdWithDistance, radarCenter, radarRadius)) {
        setEvents((current) => [createdWithDistance, ...current]);
        setSelectedEventId(createdWithDistance.id);
        setFeedOpen(true);
      } else {
        setMessage("Event created outside current radar area.");
      }
      setSheetOpen(false);
      setCategory("");
      setDescription("");
      setLocation(null);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function updateEvent(id, action) {
    const response = await fetch(`/api/events/${id}/${action}`, { method: "POST" });
    const updated = await response.json();
    if (!response.ok) {
      setMessage(updated.error || "Could not update event.");
      return;
    }

    if (updated.status === "resolved") {
      setEvents((current) => current.filter((event) => event.id !== id));
      setSelectedEventId(null);
      setClusterSummary(null);
      return;
    }

    setEvents((current) => current.map((event) => (event.id === id ? { ...event, ...updated } : event)));
  }

  const finalCreateStep = Boolean(category && location);

  function openClusterSummary(summary) {
    setClusterSummary(summary);
    setSelectedEventId(null);
    setSheetOpen(false);
    setLegendOpen(false);
    setFeedOpen(false);
  }

  function zoomIntoCluster() {
    clusterSummary?.zoomIn();
    setClusterSummary(null);
  }

  function openEventDetail(event) {
    setSelectedEventId(event.id);
    setClusterSummary(null);
    setFeedOpen(true);
  }

  function selectFeedEvent(event) {
    openEventDetail(event);
    if (mapInstance) {
      const position = L.latLng(event.latitude, event.longitude);
      if (!mapInstance.getBounds().pad(-0.12).contains(position)) {
        mapInstance.panTo(position, { animate: true });
      }
    }
  }

  const liveLabel = {
    connected: "Live connected",
    reconnecting: "Reconnecting",
    fallback: "Fallback refresh",
    offline: "Offline"
  }[liveStatus];

  return (
    <main className="app-shell">
      <MapContainer center={FLORENCE} zoom={14} className="map" zoomControl={false}>
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <MapBridge onMapReady={setMapInstance} onMoveEnd={setMapCenter} />
        <MapCenterTracker enabled={mapSelectMode} onCenterChange={setMapCenter} />
        <Circle
          center={[radarCenter.latitude, radarCenter.longitude]}
          radius={radarRadius}
          pathOptions={{
            color: "#1f6f55",
            fillColor: "#1f6f55",
            fillOpacity: 0.08,
            opacity: 0.75,
            weight: 2
          }}
        />
        <ClusteredMarkers
          events={visibleEvents}
          onClusterClick={openClusterSummary}
          onEventClick={openEventDetail}
          selectedEventId={selectedEventId}
        />
        {location && category && (
          <Marker
            position={[location.latitude, location.longitude]}
            icon={eventIcon(category, true)}
          />
        )}
      </MapContainer>

      {mapSelectMode && (
        <section className="map-select-ui" aria-label="Choose location on map">
          <div className="center-pin" aria-hidden="true">
            <span />
          </div>
          <div className="select-instructions">
            <strong>Move the map to place the pin</strong>
            <small>
              {mapCenter.latitude.toFixed(4)}, {mapCenter.longitude.toFixed(4)}
            </small>
          </div>
          <div className="select-actions">
            <button type="button" onClick={cancelMapLocation}>Cancel</button>
            <button type="button" onClick={confirmMapLocation}>Confirm location</button>
          </div>
        </section>
      )}

      {!mapSelectMode && (
      <header className="top-bar">
        <div className="brand">
          <strong>QiuLa</strong>
          <span>Cosa succede intorno a te</span>
        </div>
        <div className="chips" aria-label="Category filters">
          <button className={activeFilter === "all" ? "active" : ""} onClick={() => setActiveFilter("all")}>
            All <strong>{filterCounts.all}</strong>
          </button>
          {categoryKeys.map((key) => (
            <button
              key={key}
              className={activeFilter === key ? "active" : ""}
              onClick={() => setActiveFilter(key)}
            >
              <span>{categories[key].icon}</span>
              {categories[key].shortLabel}
              <strong>{filterCounts[key]}</strong>
            </button>
          ))}
        </div>
      </header>
      )}

      {!mapSelectMode && (
        <section className="radar-panel" aria-label="Radar controls">
          <div>
            <strong>Radar: {formatRadius(radarRadius)}</strong>
            <select value={radarRadius} onChange={(event) => changeRadarRadius(event.target.value)}>
              {RADIUS_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {formatRadius(option)}
                </option>
              ))}
            </select>
          </div>
          <button type="button" onClick={useRadarAroundMe}>Around me</button>
        </section>
      )}

      {!mapSelectMode && mapAwayFromRadar && (
        <button className="search-area-button" type="button" onClick={searchThisArea}>
          Search this area
        </button>
      )}

      {message && !mapSelectMode && <div className="toast">{message}</div>}

      {!mapSelectMode && (
        <div className={`live-indicator live-${liveStatus}`}>
          <span />
          {liveLabel}
        </div>
      )}

      {!mapSelectMode && (
        <>
          <button
            className="legend-toggle"
            type="button"
            onClick={() => {
              setClusterSummary(null);
              setLegendOpen((open) => !open);
            }}
            aria-label="Open cluster legend"
          >
            ?
          </button>
          {legendOpen && (
            <section className="legend-card" aria-label="Cluster legend">
              <div className="legend-title">
                <strong>Cluster legend</strong>
                <button type="button" onClick={() => setLegendOpen(false)} aria-label="Close legend">
                  ×
                </button>
              </div>
              <p>Donut clusters summarize nearby active items. The number in the center is the total active items. Colored segments show the category mix.</p>
              <div className="legend-list">
                {categoryKeys.map((key) => (
                  <span key={key}>
                    <i style={{ backgroundColor: clusterColors[key] }} />
                    {categories[key].icon} {categories[key].shortLabel}
                  </span>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {!mapSelectMode && (
      <button className="fab" type="button" onClick={openCreate} aria-label="Report event">
        <span className="plus">+</span>
        <span className="fab-label">Report</span>
      </button>
      )}

      {sheetOpen && (
        <section className="sheet create-sheet" aria-label="Create event">
          <div className="sheet-handle" />
          <div className="sheet-title">
            <h1>What did you notice?</h1>
            <button type="button" onClick={() => setSheetOpen(false)} aria-label="Close">
              ×
            </button>
          </div>

          <form onSubmit={submitEvent}>
            {!finalCreateStep ? (
            <div className="category-grid">
              {categoryKeys.map((key) => (
                <button
                  key={key}
                  type="button"
                  className={category === key ? "selected" : ""}
                  onClick={() => setCategory(key)}
                >
                  <span>{categories[key].icon}</span>
                  {categories[key].label}
                </button>
              ))}
            </div>
            ) : (
              <div className="selected-summary">
                <span>{categories[category].icon}</span>
                <div>
                  <strong>{categories[category].label}</strong>
                  <small>Location selected</small>
                </div>
              </div>
            )}

            {category && (
            <label className="field">
              <span>Short description</span>
              <textarea
                maxLength="160"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="Optional details"
              />
            </label>
            )}

            {category && !finalCreateStep && (
            <div className="location-actions">
              <button type="button" onClick={useCurrentLocation}>Use current location</button>
              <button type="button" onClick={chooseOnMap}>Choose on map</button>
            </div>
            )}

            {location && (
              <p className="location-pill">
                Location selected: {location.latitude.toFixed(4)}, {location.longitude.toFixed(4)}
              </p>
            )}

            <button className="submit" type="submit" disabled={submitting}>
              {submitting ? "Adding..." : "Submit event"}
            </button>
          </form>
        </section>
      )}

      {!mapSelectMode && !sheetOpen && !clusterSummary && (
        <section className={`event-feed ${feedOpen ? "open" : "collapsed"}`} aria-label="Nearby events">
          <button className="feed-grip" type="button" onClick={() => setFeedOpen((open) => !open)}>
            <span />
          </button>
          <div className="feed-header">
            <div>
              <h2>Nearby now</h2>
              <p>{visibleEvents.length} inside {formatRadius(radarRadius)}</p>
            </div>
            <button type="button" onClick={() => setFeedOpen((open) => !open)}>
              {feedOpen ? "Close" : "Open"}
            </button>
          </div>
          <div className="feed-tabs">
            {[
              ["nearby", "Nearby"],
              ["important", "Important"],
              ["soon", "Soon"]
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={feedSort === key ? "active" : ""}
                onClick={() => setFeedSort(key)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="feed-list">
            {sortedFeedEvents.length === 0 ? (
              <p className="feed-empty">Nothing active in this radar area.</p>
            ) : (
              sortedFeedEvents.map((event) => {
                const isSelected = selectedEventId === event.id;
                return (
                <article
                  key={event.id}
                  ref={(node) => {
                    if (node) {
                      feedCardRefs.current[event.id] = node;
                    }
                  }}
                  className={`feed-card ${isSelected ? "selected" : ""}`}
                >
                  <button className="feed-card-summary" type="button" onClick={() => selectFeedEvent(event)}>
                    <span className="feed-icon">{categories[event.category].icon}</span>
                    <span className="feed-main">
                      <strong>{event.description || categories[event.category].label}</strong>
                      <small>
                        {formatDistance(event.distance_m)} · expires in {expiresIn(event.expires_at)}
                      </small>
                    </span>
                    <span className="feed-status">
                      {confirmationLabel(event.category, event.confirmations_count)}
                    </span>
                  </button>

                  {isSelected && (
                    <div className="feed-card-details">
                      <div className="feed-detail-title">
                        <span>{categories[event.category].icon}</span>
                        <strong>{categories[event.category].label}</strong>
                      </div>
                      <p>{event.description || "No description added."}</p>
                      <div className="feed-detail-meta">
                        <span>{formatDistance(event.distance_m)}</span>
                        <span>created {timeAgo(event.created_at)}</span>
                        <span>expires in {expiresIn(event.expires_at)}</span>
                        <span>{confirmationLabel(event.category, event.confirmations_count)}</span>
                        <span>{event.confirmations_count} confirmations</span>
                      </div>
                      <div className="feed-detail-actions">
                        <button type="button" onClick={() => updateEvent(event.id, "confirm")}>
                          {confirmButtonLabel(event.category)}
                        </button>
                        <button type="button" onClick={() => updateEvent(event.id, "not-actual")}>
                          {notActualButtonLabel(event.category)}
                        </button>
                      </div>
                    </div>
                  )}
                </article>
                );
              })
            )}
          </div>
        </section>
      )}

      {clusterSummary && !sheetOpen && (
        <section className="sheet cluster-summary-sheet" aria-label="Cluster summary">
          <div className="sheet-handle" />
          <div className="sheet-title">
            <div>
              <p className="eyebrow">Area summary</p>
              <h2>{clusterSummary.total} active items</h2>
            </div>
            <button type="button" onClick={() => setClusterSummary(null)} aria-label="Close">
              ×
            </button>
          </div>
          <p className="description">This circle summarizes nearby active items.</p>
          <div className="breakdown-list">
            {clusterSummary.activeCategories
              .map((key) => (
                <div key={key} className="breakdown-row">
                  <span>
                    <i style={{ backgroundColor: clusterColors[key] }} />
                    {categories[key].icon} {categories[key].shortLabel}
                  </span>
                  <strong>{clusterSummary.counts[key]}</strong>
                </div>
              ))}
          </div>
          <button className="submit" type="button" onClick={zoomIntoCluster}>
            Zoom in
          </button>
        </section>
      )}
    </main>
  );
}

createRoot(document.getElementById("root")).render(<App />);
