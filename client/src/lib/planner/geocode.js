import { findNearestNode, findNodeByQuery, haversineKm, normalizeQuery } from "./graph.js";

const WALK_SPEED_KMH = 5;

function computeWalkingMinutes(distanceKm) {
  return Math.max(1, Math.round((distanceKm / WALK_SPEED_KMH) * 60));
}

function findPlaceOrAreaMatch(query, nodes, areas = [], places = []) {
  const clean = normalizeQuery(query);
  if (!clean) return null;

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const candidates = [...areas, ...places];

  for (const item of candidates) {
    const names = [item.name, ...(item.aliases ?? [])].map(normalizeQuery);
    if (names.some((n) => n === clean || n.includes(clean) || clean.includes(n))) {
      const anchor = nodeMap.get(item.anchorNodeId);
      if (anchor) {
        return { item, anchor };
      }
    }
  }
  return null;
}

async function geocodeWithNominatim(query, bounds, cityLabel) {
  const searchQuery =
    cityLabel && !query.toLowerCase().includes(cityLabel.toLowerCase())
      ? `${query}, ${cityLabel}`
      : query;

  const params = new URLSearchParams({
    q: searchQuery,
    format: "jsonv2",
    limit: "1",
    countrycodes: "in",
  });

  if (bounds) {
    params.set("viewbox", `${bounds.minLng},${bounds.maxLat},${bounds.maxLng},${bounds.minLat}`);
    params.set("bounded", "1");
  }

  const response = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
    headers: {
      Accept: "application/json",
    },
  });

  if (!response.ok) {
    return null;
  }

  const results = await response.json();
  const top = Array.isArray(results) ? results[0] : null;
  if (!top) {
    return null;
  }

  const lat = Number.parseFloat(top.lat);
  const lng = Number.parseFloat(top.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return null;
  }

  return {
    lat,
    lng,
    label: top.display_name || query,
  };
}

/**
 * Snap raw GPS / map-dropped coordinates to the nearest transit node and compute walking leg.
 */
export function resolveTransitLocationFromCoordinates(
  lat,
  lng,
  nodes = [],
  label = "Pinned location",
) {
  const nearest = findNearestNode(lat, lng, nodes);
  if (!nearest) {
    return null;
  }

  const distanceKm = Number(haversineKm(lat, lng, nearest.node.lat, nearest.node.lng).toFixed(2));
  const walkingMinutes = computeWalkingMinutes(distanceKm);

  return {
    input: label,
    matchedNode: nearest.node,
    matchType: "nearest",
    matchedLabel: `${label} → ${nearest.node.name}`,
    coordinates: { lat, lng },
    distanceKm,
    walkingMinutes,
  };
}

/**
 * Reverse-geocode raw coordinates to a human-readable neighborhood/place name via Nominatim,
 * falling back to the nearest transit stop's zone/name so raw coordinates are never shown.
 */
export async function reverseGeocodeCoordinates(lat, lng, nodes = []) {
  try {
    const params = new URLSearchParams({
      lat: String(lat),
      lon: String(lng),
      format: "jsonv2",
      zoom: "16",
    });
    const response = await fetch(
      `https://nominatim.openstreetmap.org/reverse?${params.toString()}`,
      {
        headers: { Accept: "application/json" },
      },
    );
    if (response.ok) {
      const data = await response.json();
      const addr = data?.address;
      const placeName =
        addr?.neighbourhood ||
        addr?.suburb ||
        addr?.road ||
        addr?.city_district ||
        data?.name ||
        data?.display_name?.split(",")[0];
      if (placeName && typeof placeName === "string") {
        return placeName.trim();
      }
    }
  } catch {
    // Fall back to nearest stop below
  }

  const nearest = findNearestNode(lat, lng, nodes);
  return nearest ? `Near ${nearest.node.name}` : "Selected location";
}

/**
 * Resolve typed location text (stop, area, landmark, or free-text address) to a transit node.
 * Matches node names/aliases and curated areas/places first; otherwise geocodes via Nominatim
 * (restricted to India + city viewbox) and snaps to the nearest transit node by haversine distance.
 */
export async function resolveTransitLocation(
  query,
  nodes = [],
  bounds = null,
  { areas = [], places = [], cityLabel = "" } = {},
) {
  const trimmed = String(query ?? "").trim();
  if (!trimmed) {
    return null;
  }

  const directMatch = findNodeByQuery(trimmed, nodes);
  if (directMatch) {
    return {
      input: trimmed,
      matchedNode: directMatch,
      matchType: "exact",
      matchedLabel: directMatch.name,
      distanceKm: 0,
      walkingMinutes: 0,
    };
  }

  const areaOrPlace = findPlaceOrAreaMatch(trimmed, nodes, areas, places);
  if (areaOrPlace) {
    return {
      input: trimmed,
      matchedNode: areaOrPlace.anchor,
      matchType: "alias",
      matchedLabel: `${areaOrPlace.item.name} → ${areaOrPlace.anchor.name}`,
      distanceKm: 0.4,
      walkingMinutes: 5,
    };
  }

  try {
    const geocoded = await geocodeWithNominatim(trimmed, bounds, cityLabel);
    if (!geocoded) {
      return null;
    }

    const nearest = findNearestNode(geocoded.lat, geocoded.lng, nodes);
    if (!nearest) {
      return null;
    }

    const distanceKm = Number(
      haversineKm(geocoded.lat, geocoded.lng, nearest.node.lat, nearest.node.lng).toFixed(2),
    );
    const walkingMinutes = computeWalkingMinutes(distanceKm);

    return {
      input: trimmed,
      matchedNode: nearest.node,
      matchType: "nearest",
      matchedLabel: `${geocoded.label.split(",")[0]} → ${nearest.node.name}`,
      geocodedAddress: geocoded.label,
      coordinates: { lat: geocoded.lat, lng: geocoded.lng },
      distanceKm,
      walkingMinutes,
    };
  } catch {
    return null;
  }
}
