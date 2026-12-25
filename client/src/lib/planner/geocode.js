import { findNearestNode, findNodeByQuery, haversineKm, normalizeQuery } from "./graph.js";
import { RAPTOR_DEFAULTS } from "./preferences.js";

const WALK_SPEED_KMH = RAPTOR_DEFAULTS.walkSpeedKmh;

function computeWalkingMinutes(distanceKm) {
  return Math.max(
    1,
    Math.round(((distanceKm * RAPTOR_DEFAULTS.detourFactor) / WALK_SPEED_KMH) * 60),
  );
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
  { areas = [], places = [], gtfsStops = [], cityLabel = "" } = {},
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

  if (gtfsStops.length > 0) {
    const gtfsMatch = findNodeByQuery(trimmed, gtfsStops);
    if (gtfsMatch) {
      const nearest = findNearestNode(gtfsMatch.lat, gtfsMatch.lng, nodes);
      return {
        input: gtfsMatch.name,
        matchedNode: nearest?.node ?? gtfsMatch,
        matchType: "nearest",
        matchedLabel: gtfsMatch.name,
        coordinates: { lat: gtfsMatch.lat, lng: gtfsMatch.lng },
        distanceKm: nearest ? Number(nearest.distanceKm.toFixed(2)) : 0,
        walkingMinutes: nearest ? computeWalkingMinutes(nearest.distanceKm) : 0,
      };
    }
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

/**
 * Search Nominatim for city landmarks, small areas, societies, and addresses (autocomplete).
 */
export async function searchNominatimPlaces(query, bounds, cityLabel) {
  const trimmed = String(query ?? "").trim();
  if (trimmed.length < 3) return [];

  const searchQuery =
    cityLabel && !trimmed.toLowerCase().includes(cityLabel.toLowerCase())
      ? `${trimmed}, ${cityLabel}`
      : trimmed;

  const params = new URLSearchParams({
    q: searchQuery,
    format: "jsonv2",
    limit: "5",
    countrycodes: "in",
  });

  if (bounds) {
    params.set("viewbox", `${bounds.minLng},${bounds.maxLat},${bounds.maxLng},${bounds.minLat}`);
    params.set("bounded", "1");
  }

  try {
    const response = await fetch(
      `https://nominatim.openstreetmap.org/search?${params.toString()}`,
      {
        headers: { Accept: "application/json" },
      },
    );
    if (!response.ok) return [];
    const results = await response.json();
    if (!Array.isArray(results)) return [];
    return results
      .map((item) => {
        const lat = Number.parseFloat(item.lat);
        const lng = Number.parseFloat(item.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
        const parts = String(item.display_name || "")
          .split(",")
          .map((s) => s.trim());
        const shortName = parts[0] || trimmed;
        const subtitle = parts.slice(1, 3).join(", ");
        return {
          name: shortName,
          subtitle: subtitle || cityLabel,
          lat,
          lng,
          kind: "place",
        };
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

const osrmCache = new Map();
const osrmInFlight = new Map();

function formatMinHHMM(totalMin) {
  const norm = ((Math.round(totalMin) % 1440) + 1440) % 1440;
  return `${String(Math.floor(norm / 60)).padStart(2, "0")}:${String(norm % 60).padStart(2, "0")}`;
}

function parseHHMMToMin(hhmm) {
  const [h, m] = String(hhmm || "00:00")
    .split(":")
    .map(Number);
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

async function queryOsrmEndpoint(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const data = await res.json();
    const route = data?.routes?.[0];
    if (!route || !Number.isFinite(route.distance)) return null;

    const shape = Array.isArray(route.geometry?.coordinates)
      ? route.geometry.coordinates.map(([lng, lat]) => [
          Number(lat.toFixed(5)),
          Number(lng.toFixed(5)),
        ])
      : null;

    return {
      distanceM: Math.round(route.distance),
      durationSec: Number(route.duration) || 0,
      shape,
    };
  } catch {
    return null;
  }
}

async function fetchOsrmRoute(profile, fromCoords, toCoords) {
  const key = `${profile}:${fromCoords[0].toFixed(4)},${fromCoords[1].toFixed(4)}->${toCoords[0].toFixed(4)},${toCoords[1].toFixed(4)}`;
  if (osrmCache.has(key)) {
    return osrmCache.get(key);
  }
  if (osrmInFlight.has(key)) {
    return osrmInFlight.get(key);
  }

  const coords = `${fromCoords[1]},${fromCoords[0]};${toCoords[1]},${toCoords[0]}`;
  const urls =
    profile === "foot"
      ? [
          `https://routing.openstreetmap.de/routed-foot/route/v1/driving/${coords}?overview=full&geometries=geojson`,
          `https://router.project-osrm.org/route/v1/foot/${coords}?overview=full&geometries=geojson`,
        ]
      : [
          `https://routing.openstreetmap.de/routed-car/route/v1/driving/${coords}?overview=full&geometries=geojson`,
          `https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson`,
        ];

  const promise = (async () => {
    let result = null;
    for (const url of urls) {
      result = await queryOsrmEndpoint(url);
      if (result) break;
    }
    if (result) {
      osrmCache.set(key, result);
    }
    osrmInFlight.delete(key);
    return result;
  })();

  osrmInFlight.set(key, promise);
  return promise;
}

/**
 * Refine walk/auto/taxi legs in RAPTOR journeys with real street-network distances & polylines via OSRM.
 * Falls back gracefully to haversine * 1.3 if offline or OSRM times out.
 */
export async function refineJourneysWithStreetDistances(raptorResult) {
  if (!raptorResult) return raptorResult;

  const refineSingleJourney = async (journey) => {
    if (!journey?.legs?.length) return journey;
    const refinedLegs = await Promise.all(
      journey.legs.map(async (leg) => {
        if (
          (leg.mode !== "walk" && leg.mode !== "auto" && leg.mode !== "taxi") ||
          !leg.fromCoords ||
          !leg.toCoords
        ) {
          return leg;
        }

        const straightM =
          haversineKm(leg.fromCoords[0], leg.fromCoords[1], leg.toCoords[0], leg.toCoords[1]) *
          1000;
        if (straightM < 25) return leg;

        const osrmProfile = leg.mode === "walk" ? "foot" : "driving";
        const osrm = await fetchOsrmRoute(osrmProfile, leg.fromCoords, leg.toCoords);
        if (!osrm) return leg;

        if (leg.mode === "walk") {
          // Always use the real OSRM walkable foot-network path (handles detours around buildings/blocks/rivers)
          const distanceM = Math.max(Math.round(straightM), osrm.distanceM);
          const walkBySpeedMin = Math.round(distanceM / ((RAPTOR_DEFAULTS.walkSpeedKmh * 1000) / 60));
          const walkByOsrmMin = osrm.durationSec > 0 ? Math.round(osrm.durationSec / 60) : 0;
          const durationMin = Math.max(1, walkByOsrmMin > 0 ? Math.max(walkBySpeedMin, walkByOsrmMin) : walkBySpeedMin);
          return {
            ...leg,
            distanceM,
            durationMin,
            shape: osrm.shape ?? leg.shape,
          };
        }

        // Auto-rickshaw & Taxi: use OSRM road distance + OSRM road-segment duration adjusted for Indian city traffic
        const distanceM = Math.max(Math.round(straightM), osrm.distanceM);
        const km = distanceM / 1000;
        const depMin = parseHHMMToMin(leg.departTime);
        const isNight = depMin >= 23 * 60 || depMin < 5 * 60;
        const isPeak =
          (depMin >= 8 * 60 + 30 && depMin <= 11 * 60) ||
          (depMin >= 17 * 60 + 30 && depMin <= 21 * 60);
        const trafficMult = isNight ? 1.05 : isPeak ? 1.45 : 1.25;
        const nightMult = isNight ? 1.25 : 1.0;
        const speedKmh =
          leg.mode === "taxi"
            ? (RAPTOR_DEFAULTS.taxiSpeedKmh ?? 22)
            : (RAPTOR_DEFAULTS.autoSpeedKmh ?? 18);
        const fallbackMin = Math.round((km / speedKmh) * 60) + 2;
        const osrmMin =
          osrm.durationSec > 0 ? Math.round((osrm.durationSec / 60) * trafficMult) + 2 : 0;
        const durationMin = Math.max(4, osrmMin > 0 ? osrmMin : fallbackMin);
        const baseFare =
          leg.mode === "taxi"
            ? RAPTOR_DEFAULTS.taxiBaseInr +
              Math.max(0, km - (RAPTOR_DEFAULTS.taxiBaseKm ?? 2.0)) * RAPTOR_DEFAULTS.taxiPerKmInr
            : RAPTOR_DEFAULTS.autoBaseInr +
              Math.max(0, km - (RAPTOR_DEFAULTS.autoBaseKm ?? 1.5)) * RAPTOR_DEFAULTS.autoPerKmInr;
        const fare = Math.round(baseFare * nightMult);

        return {
          ...leg,
          distanceM,
          durationMin,
          fare,
          shape: osrm.shape ?? leg.shape,
        };
      }),
    );

    // Recompute cascaded depart/arrive times, totalMin, totalFare, walkMeters
    let cursorMin = parseHHMMToMin(journey.departTime);
    const cascaded = refinedLegs.map((leg, idx) => {
      const isTransit = leg.mode !== "walk" && leg.mode !== "auto" && leg.mode !== "taxi";
      if (isTransit && idx > 0) {
        const scheduledDep = parseHHMMToMin(leg.departTime);
        if (scheduledDep >= cursorMin) {
          cursorMin = scheduledDep;
        }
      }
      const departTime = formatMinHHMM(cursorMin);
      cursorMin += leg.durationMin;
      const arriveTime = formatMinHHMM(cursorMin);
      return { ...leg, departTime, arriveTime };
    });

    const totalMin = Math.max(1, cursorMin - parseHHMMToMin(journey.departTime));
    const totalFare = cascaded.reduce((sum, l) => sum + (l.fare ?? 0), 0);
    const walkMeters = cascaded
      .filter((l) => l.mode === "walk")
      .reduce((sum, l) => sum + (l.distanceM ?? 0), 0);

    return {
      ...journey,
      legs: cascaded,
      totalMin,
      totalFare,
      walkMeters,
      arriveTime: formatMinHHMM(parseHHMMToMin(journey.departTime) + totalMin),
    };
  };

  const [refinedJourneys, rawDirectAuto, directTaxi] = await Promise.all([
    Promise.all((raptorResult.journeys ?? []).map(refineSingleJourney)),
    raptorResult.directAuto ? refineSingleJourney(raptorResult.directAuto) : Promise.resolve(null),
    raptorResult.directTaxi ? refineSingleJourney(raptorResult.directTaxi) : Promise.resolve(null),
  ]);

  const directAuto =
    rawDirectAuto && directTaxi
      ? { ...rawDirectAuto, taxiFare: directTaxi.totalFare, taxiMin: directTaxi.totalMin }
      : rawDirectAuto;

  const hasWarnings = (raptorResult.warnings ?? []).length > 0;
  const journeys =
    !hasWarnings && directAuto
      ? refinedJourneys.filter(
          (j) => !(j.totalMin >= directAuto.totalMin && j.totalFare >= directAuto.totalFare),
        )
      : refinedJourneys;

  return {
    ...raptorResult,
    journeys,
    directAuto,
    directTaxi,
  };
}
