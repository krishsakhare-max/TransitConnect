import { createReadStream, existsSync } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const rootDir = join(__dirname, "..");

const CELL_SIZE = 0.008; // ~890m grid cell for fast spatial indexing
const FOOTPATH_MAX_M = 300;
const WALK_SPEED_MPS = (4.8 * 1000) / 3600;
const DETOUR_FACTOR = 1.3;

const FEEDS = [
  {
    key: "bmtc",
    cityId: "bangalore",
    label: "BMTC Bengaluru Bus",
    defaultMode: "bus",
    inputDir: join(rootDir, "public", "bmtc-gtfs"),
    outputFile: join(rootDir, "client", "public", "data", "bmtc-gtfs.json"),
    defaultSourceUrl: "https://github.com/Vonter/bmtc-gtfs",
    includeShapes: false,
  },
  {
    key: "bmrcl",
    cityId: "bangalore",
    label: "Namma Metro (BMRCL)",
    defaultMode: "metro",
    inputDir: join(rootDir, "public", "bmrcl-gtfs"),
    outputFile: join(rootDir, "client", "public", "data", "bmrcl-gtfs.json"),
    defaultSourceUrl: "https://github.com/Vonter/bmrcl-gtfs",
    includeShapes: true,
  },
  {
    key: "ahmedabad",
    cityId: "ahmedabad",
    label: "Ahmedabad AMTS + Janmarg BRTS",
    defaultMode: "bus",
    inputDir: join(rootDir, "public", "ahmedabad-gtfs"),
    outputFile: join(rootDir, "client", "public", "data", "ahmedabad-gtfs.json"),
    defaultSourceUrl: "https://github.com/croyla/amd-gtfs",
    includeShapes: true,
  },
  {
    key: "ahmedabad-metro",
    cityId: "ahmedabad",
    label: "Ahmedabad Metro (GMRC)",
    defaultMode: "metro",
    inputDir: join(rootDir, "public", "ahmedabad-metro-gtfs"),
    outputFile: join(rootDir, "client", "public", "data", "ahmedabad-metro-gtfs.json"),
    defaultSourceUrl: "https://github.com/reclaimchennai/India_GTFS",
    includeShapes: true,
  },
];

const parseCsvLine = (line) => {
  const fields = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    const next = line[i + 1];

    if (char === '"' && inQuotes && next === '"') {
      field += '"';
      i += 1;
      continue;
    }
    if (char === '"') {
      inQuotes = !inQuotes;
      continue;
    }
    if (char === "," && !inQuotes) {
      fields.push(field.trim());
      field = "";
      continue;
    }
    field += char;
  }
  fields.push(field.trim());
  return fields;
};

const parseCsvTextToObjects = (text) => {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];
  const headers = parseCsvLine(lines[0]);
  return lines.slice(1).map((line) => {
    const values = parseCsvLine(line);
    const record = {};
    for (let i = 0; i < headers.length; i += 1) {
      record[headers[i]] = values[i] ?? "";
    }
    return record;
  });
};

const parseGtfsTimeMin = (value) => {
  if (!value) return null;
  const parts = value.split(":").map((part) => Number(part));
  if (parts.length < 2 || parts.some((part) => !Number.isFinite(part))) {
    return null;
  }
  const [hours, minutes, seconds = 0] = parts;
  return Math.round(hours * 60 + minutes + seconds / 60);
};

const formatClockTime = (minutes) => {
  const normalized = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const hours = Math.floor(normalized / 60);
  const mins = normalized % 60;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
};

const formatYyyymmdd = (raw) => {
  if (!/^\d{8}$/.test(raw || "")) return null;
  return `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`;
};

function haversineMeters(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

async function streamCsv(filePath, onRow) {
  const rl = createInterface({
    input: createReadStream(filePath, { encoding: "utf8" }),
    crlfDelay: Infinity,
  });

  let headers = null;
  for await (const line of rl) {
    if (!line.trim()) continue;
    const cols = parseCsvLine(line);
    if (!headers) {
      headers = cols;
      continue;
    }
    onRow(headers, cols);
  }
}

function classifyRouteMode(
  feedDefaultMode,
  routeShortName = "",
  routeLongName = "",
  agencyId = "",
) {
  if (feedDefaultMode === "metro") return "metro";
  if (agencyId === "AJL" || /brts|janmarg/i.test(`${routeShortName} ${routeLongName}`)) {
    return "brts";
  }
  return "bus";
}

function simplifyPolyline(points, maxPoints = 24) {
  if (!Array.isArray(points) || points.length <= maxPoints) {
    return points;
  }
  const step = (points.length - 1) / (maxPoints - 1);
  const result = [];
  for (let i = 0; i < maxPoints; i += 1) {
    const idx = Math.round(i * step);
    result.push(points[idx]);
  }
  return result;
}

async function compileFeed(feed) {
  if (!existsSync(join(feed.inputDir, "routes.txt"))) {
    console.warn(`Skipping ${feed.key}: ${feed.inputDir} not found.`);
    return;
  }

  const [
    routesText,
    stopsText,
    tripsText,
    calendarText,
    feedInfoText,
    transfersText,
    fareAttrText,
    fareProdText,
    stopAreasText,
  ] = await Promise.all([
    readFile(join(feed.inputDir, "routes.txt"), "utf8"),
    readFile(join(feed.inputDir, "stops.txt"), "utf8"),
    readFile(join(feed.inputDir, "trips.txt"), "utf8"),
    readFile(join(feed.inputDir, "calendar.txt"), "utf8").catch(() => ""),
    readFile(join(feed.inputDir, "feed_info.txt"), "utf8").catch(() => ""),
    readFile(join(feed.inputDir, "transfers.txt"), "utf8").catch(() => ""),
    readFile(join(feed.inputDir, "fare_attributes.txt"), "utf8").catch(() => ""),
    readFile(join(feed.inputDir, "fare_products.txt"), "utf8").catch(() => ""),
    readFile(join(feed.inputDir, "stop_areas.txt"), "utf8").catch(() => ""),
  ]);

  const routeRows = parseCsvTextToObjects(routesText);
  const stopRows = parseCsvTextToObjects(stopsText);
  const tripRows = parseCsvTextToObjects(tripsText);
  const calendarRows = calendarText ? parseCsvTextToObjects(calendarText) : [];
  const feedInfoRows = feedInfoText ? parseCsvTextToObjects(feedInfoText) : [];
  const transferRows = transfersText ? parseCsvTextToObjects(transfersText) : [];
  const fareAttrRows = fareAttrText ? parseCsvTextToObjects(fareAttrText) : [];
  const fareProdRows = fareProdText ? parseCsvTextToObjects(fareProdText) : [];
  const stopAreaRows = stopAreasText ? parseCsvTextToObjects(stopAreasText) : [];

  const feedInfo = feedInfoRows[0] ?? {};
  const feedDate =
    formatYyyymmdd(feedInfo.feed_start_date) ??
    formatYyyymmdd(calendarRows[0]?.start_date) ??
    "2026-01-01";
  const feedEndDate =
    formatYyyymmdd(feedInfo.feed_end_date) ?? formatYyyymmdd(calendarRows[0]?.end_date) ?? null;
  const sourceUrl = feedInfo.feed_publisher_url || feed.defaultSourceUrl;

  // 1. Calendars: service_id -> { mask (bit 0=Sun..6=Sat), start, end }
  const calendars = {};
  const serviceIdToIdx = new Map();
  const serviceIds = [];

  for (const row of calendarRows) {
    if (!row.service_id) continue;
    // JS getDay(): 0=Sun, 1=Mon, 2=Tue, 3=Wed, 4=Thu, 5=Fri, 6=Sat
    const mask =
      (row.sunday === "1" ? 1 : 0) |
      (row.monday === "1" ? 2 : 0) |
      (row.tuesday === "1" ? 4 : 0) |
      (row.wednesday === "1" ? 8 : 0) |
      (row.thursday === "1" ? 16 : 0) |
      (row.friday === "1" ? 32 : 0) |
      (row.saturday === "1" ? 64 : 0);
    calendars[row.service_id] = {
      mask: mask || 127,
      start: row.start_date || "20200101",
      end: row.end_date || "20991231",
    };
    if (!serviceIdToIdx.has(row.service_id)) {
      serviceIdToIdx.set(row.service_id, serviceIds.length);
      serviceIds.push(row.service_id);
    }
  }

  const getServiceIdx = (serviceId) => {
    const key = serviceId || "DEFAULT";
    if (!serviceIdToIdx.has(key)) {
      serviceIdToIdx.set(key, serviceIds.length);
      serviceIds.push(key);
      if (!calendars[key]) {
        calendars[key] = { mask: 127, start: "20200101", end: "20991231" };
      }
    }
    return serviceIdToIdx.get(key);
  };

  // 2. Stop areas (for GTFS v2 fares)
  const stopToArea = new Map();
  for (const row of stopAreaRows) {
    if (row.stop_id && row.area_id) {
      stopToArea.set(row.stop_id, row.area_id);
    }
  }

  // 3. Stops
  const routeLookup = new Map(routeRows.map((row) => [row.route_id, row]));
  const rawStopLookup = new Map();
  for (const row of stopRows) {
    const lat = Number(row.stop_lat);
    const lng = Number(row.stop_lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !row.stop_id) continue;
    rawStopLookup.set(row.stop_id, {
      id: row.stop_id,
      name: row.stop_name || row.stop_id,
      lat: Number(lat.toFixed(5)),
      lng: Number(lng.toFixed(5)),
      zoneId: row.zone_id || null,
      areaId: stopToArea.get(row.stop_id) ?? null,
    });
  }

  const tripLookup = new Map();
  for (const row of tripRows) {
    if (row.trip_id && routeLookup.has(row.route_id)) {
      tripLookup.set(row.trip_id, row);
    }
  }

  // 4. Stream stop_times.txt
  const tripStops = new Map();
  const stPath = join(feed.inputDir, "stop_times.txt");
  let idxTrip = -1;
  let idxStop = -1;
  let idxSeq = -1;
  let idxDep = -1;
  let idxArr = -1;

  await streamCsv(stPath, (headers, cols) => {
    if (idxTrip === -1) {
      idxTrip = headers.indexOf("trip_id");
      idxStop = headers.indexOf("stop_id");
      idxSeq = headers.indexOf("stop_sequence");
      idxDep = headers.indexOf("departure_time");
      idxArr = headers.indexOf("arrival_time");
    }
    const tripId = cols[idxTrip];
    const stopId = cols[idxStop];
    const seq = Number(cols[idxSeq]);
    if (!Number.isFinite(seq) || !rawStopLookup.has(stopId) || !tripLookup.has(tripId)) {
      return;
    }
    const arrMin = parseGtfsTimeMin(cols[idxArr] || cols[idxDep]);
    const depMin = parseGtfsTimeMin(cols[idxDep] || cols[idxArr]);
    if (arrMin === null || depMin === null) return;

    const list = tripStops.get(tripId) ?? [];
    list.push({ stopId, seq, arrMin, depMin });
    tripStops.set(tripId, list);
  });

  // 5. Group trips into route patterns (route_id + direction_id + ordered stops)
  const stopTripCounts = new Map();
  const stopRouteSets = new Map();
  const patternMap = new Map();

  for (const [tripId, items] of tripStops.entries()) {
    const trip = tripLookup.get(tripId);
    const route = trip ? routeLookup.get(trip.route_id) : null;
    if (!trip || !route || items.length < 2) continue;

    items.sort((a, b) => a.seq - b.seq);
    const orderedStopIds = items.map((i) => i.stopId);

    for (const stopId of new Set(orderedStopIds)) {
      stopTripCounts.set(stopId, (stopTripCounts.get(stopId) ?? 0) + 1);
      const rSet = stopRouteSets.get(stopId) ?? new Set();
      rSet.add(route.route_short_name || route.route_id);
      stopRouteSets.set(stopId, rSet);
    }

    const direction = trip.direction_id || "0";
    const patternKey = `${route.route_id}::${direction}::${orderedStopIds.join(">")}`;
    const serviceIdx = getServiceIdx(trip.service_id);
    const times = [];
    for (const item of items) {
      times.push(item.arrMin, item.depMin);
    }

    const existing = patternMap.get(patternKey);
    if (existing) {
      existing.trips.push({ serviceIdx, firstDep: items[0].depMin, times });
      if (!existing.shapeId && trip.shape_id) {
        existing.shapeId = trip.shape_id;
      }
      continue;
    }

    patternMap.set(patternKey, {
      id: `${route.route_short_name || route.route_id}-${direction}-${patternMap.size + 1}`,
      routeId: route.route_id,
      routeShortName: route.route_short_name || route.route_id,
      routeLongName: route.route_long_name || trip.trip_headsign || route.route_short_name,
      headsign:
        trip.trip_headsign ||
        rawStopLookup.get(orderedStopIds[orderedStopIds.length - 1])?.name ||
        "",
      mode: classifyRouteMode(
        feed.defaultMode,
        route.route_short_name,
        route.route_long_name,
        route.agency_id,
      ),
      stopIdStrings: orderedStopIds,
      shapeId: trip.shape_id || null,
      trips: [{ serviceIdx, firstDep: items[0].depMin, times }],
    });
  }

  // 6. Build indexed stops list & spatial grid
  const maxTripCount = Math.max(1, ...stopTripCounts.values());
  const stops = Array.from(rawStopLookup.values())
    .map((s) => {
      const tripCount = stopTripCounts.get(s.id) ?? 0;
      const routeCount = stopRouteSets.get(s.id)?.size ?? 0;
      const heatmapIntensity = Number((tripCount / maxTripCount).toFixed(3));
      const usageScore = Math.round(heatmapIntensity * 100);
      return {
        ...s,
        tripCount,
        routeCount,
        usageScore,
        heatmapIntensity,
      };
    })
    .filter((s) => s.tripCount > 0)
    .sort((a, b) => b.tripCount - a.tripCount);

  const stopIdToIdx = new Map(stops.map((s, idx) => [s.id, idx]));
  const gridCells = {};

  for (let idx = 0; idx < stops.length; idx += 1) {
    const s = stops[idx];
    const cellKey = `${Math.floor(s.lat / CELL_SIZE)},${Math.floor(s.lng / CELL_SIZE)}`;
    if (!gridCells[cellKey]) gridCells[cellKey] = [];
    gridCells[cellKey].push(idx);
  }

  // 7. Optional shapes (only for feeds where shapes.txt is reasonable)
  const shapesById = new Map();
  const shapesPath = join(feed.inputDir, "shapes.txt");
  if (feed.includeShapes && existsSync(shapesPath)) {
    const neededShapeIds = new Set(
      Array.from(patternMap.values())
        .map((p) => p.shapeId)
        .filter(Boolean),
    );
    let sIdIdx = -1;
    let sLatIdx = -1;
    let sLonIdx = -1;
    let sSeqIdx = -1;
    await streamCsv(shapesPath, (headers, cols) => {
      if (sIdIdx === -1) {
        sIdIdx = headers.indexOf("shape_id");
        sLatIdx = headers.indexOf("shape_pt_lat");
        sLonIdx = headers.indexOf("shape_pt_lon");
        sSeqIdx = headers.indexOf("shape_pt_sequence");
      }
      const shapeId = cols[sIdIdx];
      if (!neededShapeIds.has(shapeId)) return;
      const lat = Number(cols[sLatIdx]);
      const lng = Number(cols[sLonIdx]);
      const seq = Number(cols[sSeqIdx]);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
      const list = shapesById.get(shapeId) ?? [];
      list.push([seq, Number(lat.toFixed(5)), Number(lng.toFixed(5))]);
      shapesById.set(shapeId, list);
    });
    for (const [shapeId, pts] of shapesById.entries()) {
      pts.sort((a, b) => a[0] - b[0]);
      shapesById.set(
        shapeId,
        simplifyPolyline(
          pts.map((p) => [p[1], p[2]]),
          28,
        ),
      );
    }
  }

  // 8. Finalize routes (sorted trips + stopRoutes index)
  const stopRoutes = Array.from({ length: stops.length }, () => []);
  const routes = [];

  for (const pattern of patternMap.values()) {
    const stopIndices = pattern.stopIdStrings.map((id) => stopIdToIdx.get(id));
    if (stopIndices.some((idx) => idx === undefined)) continue;

    pattern.trips.sort((a, b) => a.firstDep - b.firstDep);
    const firstDep = pattern.trips[0]?.firstDep ?? 360;
    const lastDep = pattern.trips[pattern.trips.length - 1]?.firstDep ?? 1320;
    const span = Math.max(30, lastDep - firstDep);
    const headwayMinutes = Math.max(
      4,
      Math.min(1440, pattern.trips.length <= 1 ? 1440 : Math.round(span / pattern.trips.length)),
    );

    const routeIdx = routes.length;
    for (const sIdx of new Set(stopIndices)) {
      stopRoutes[sIdx].push(routeIdx);
    }

    routes.push({
      id: pattern.id,
      routeId: pattern.routeId,
      routeShortName: pattern.routeShortName,
      routeLongName: pattern.routeLongName,
      headsign: pattern.headsign,
      mode: pattern.mode,
      tripCount: pattern.trips.length,
      stopIds: pattern.stopIdStrings,
      stopIdx: stopIndices,
      firstDeparture: formatClockTime(firstDep),
      lastDeparture: formatClockTime(lastDep),
      headwayMinutes,
      estimatedFare: Math.min(65, Math.max(13, Math.round(stopIndices.length * 1.5 * 1.3))),
      shape: pattern.shapeId ? (shapesById.get(pattern.shapeId) ?? null) : null,
      // Compact trips: [serviceIdx, ...times(arr0,dep0,arr1,dep1,...)]
      trips: pattern.trips.map((t) => [t.serviceIdx, ...t.times]),
    });
  }

  // 9. Precompute transfers: transfers.txt + spatial footpath transfers (< 300m)
  const transfers = Array.from({ length: stops.length }, () => []);
  const transferSeen = Array.from({ length: stops.length }, () => new Set());

  for (const row of transferRows) {
    const fromIdx = stopIdToIdx.get(row.from_stop_id);
    const toIdx = stopIdToIdx.get(row.to_stop_id);
    if (fromIdx === undefined || toIdx === undefined || fromIdx === toIdx) continue;
    const minSec = Number(row.min_transfer_time) || 300;
    const minMin = Math.max(3, Math.ceil(minSec / 60));
    if (!transferSeen[fromIdx].has(toIdx)) {
      transferSeen[fromIdx].add(toIdx);
      transfers[fromIdx].push([toIdx, minMin, 0]);
    }
  }

  for (let i = 0; i < stops.length; i += 1) {
    const a = stops[i];
    const cx = Math.floor(a.lat / CELL_SIZE);
    const cy = Math.floor(a.lng / CELL_SIZE);
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        const neighbors = gridCells[`${cx + dx},${cy + dy}`] ?? [];
        for (const j of neighbors) {
          if (i === j || transferSeen[i].has(j)) continue;
          const b = stops[j];
          const distM = haversineMeters(a.lat, a.lng, b.lat, b.lng);
          if (distM <= FOOTPATH_MAX_M) {
            const walkMin = Math.max(3, Math.ceil((distM * DETOUR_FACTOR) / WALK_SPEED_MPS / 60));
            transferSeen[i].add(j);
            transfers[i].push([j, walkMin, Math.round(distM * DETOUR_FACTOR)]);
          }
        }
      }
    }
  }

  // 10. Fare tables
  const fares = {
    mode: feed.key === "bmtc" ? "stage_fallback" : "gtfs_table",
    pairFares: {},
    areaFares: {},
  };

  if (feed.key === "ahmedabad-metro" || feed.key === "bmrcl") {
    const farePriceById = new Map();
    for (const row of fareAttrRows) {
      const price = Number(row.price);
      if (row.fare_id && Number.isFinite(price)) {
        farePriceById.set(row.fare_id, price);
      }
    }
    const fareRulesPath = join(feed.inputDir, "fare_rules.txt");
    if (existsSync(fareRulesPath)) {
      let frFareIdx = -1;
      let frOrigIdx = -1;
      let frDestIdx = -1;
      await streamCsv(fareRulesPath, (headers, cols) => {
        if (frFareIdx === -1) {
          frFareIdx = headers.indexOf("fare_id");
          frOrigIdx = headers.indexOf("origin_id");
          frDestIdx = headers.indexOf("destination_id");
        }
        const price = farePriceById.get(cols[frFareIdx]);
        const orig = cols[frOrigIdx];
        const dest = cols[frDestIdx];
        if (price !== undefined && orig && dest) {
          fares.pairFares[`${orig}->${dest}`] = price;
        }
      });
    }
  }

  if (feed.key === "ahmedabad" || feed.key === "bmrcl") {
    const prodAmountById = new Map();
    for (const row of fareProdRows) {
      const amt = Number(row.amount);
      if (row.fare_product_id && Number.isFinite(amt)) {
        prodAmountById.set(row.fare_product_id, amt);
      }
    }
    const fareLegPath = join(feed.inputDir, "fare_leg_rules.txt");
    if (existsSync(fareLegPath)) {
      let flFromIdx = -1;
      let flToIdx = -1;
      let flProdIdx = -1;
      await streamCsv(fareLegPath, (headers, cols) => {
        if (flFromIdx === -1) {
          flFromIdx = headers.indexOf("from_area_id");
          flToIdx = headers.indexOf("to_area_id");
          flProdIdx = headers.indexOf("fare_product_id");
        }
        const prodId = cols[flProdIdx];
        // Prefer Adult fare over Child/Senior
        if (prodId && /CHILD|SENIOR|STUDENT/i.test(prodId)) return;
        const amt = prodAmountById.get(prodId);
        const fromA = cols[flFromIdx];
        const toA = cols[flToIdx];
        if (amt !== undefined && fromA && toA) {
          fares.areaFares[`${fromA}->${toA}`] = amt;
        }
      });
    }
  }

  const payload = {
    cityId: feed.cityId,
    feedKey: feed.key,
    label: feed.label,
    feedDate,
    feedEndDate,
    isOutdatedFeed: Number(feedDate.slice(0, 4)) < 2024,
    feedNote: `${feed.label} GTFS timetable (${feedDate}${feedEndDate ? ` to ${feedEndDate}` : ""}).`,
    sourceUrl,
    totalStopsInFeed: stops.length,
    totalPatternsInFeed: routes.length,
    serviceIds,
    calendars,
    grid: { cellSize: CELL_SIZE, cells: gridCells },
    stops,
    stopRoutes,
    routes,
    transfers,
    fares,
  };

  await mkdir(dirname(feed.outputFile), { recursive: true });
  await writeFile(feed.outputFile, JSON.stringify(payload), "utf8");
  const fileStats = await stat(feed.outputFile);
  const sizeMb = (fileStats.size / (1024 * 1024)).toFixed(2);
  console.info(
    `Generated ${feed.outputFile} (${sizeMb} MB): ${stops.length} stops, ${routes.length} patterns, ${serviceIds.length} services`,
  );
}

for (const feed of FEEDS) {
  await compileFeed(feed);
}
