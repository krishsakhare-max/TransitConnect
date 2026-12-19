import { createReadStream, existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const rootDir = join(__dirname, "..");

const FEEDS = [
  {
    key: "bmtc",
    cityId: "bangalore",
    label: "BMTC Bengaluru Bus",
    inputDir: join(rootDir, "public", "bmtc-gtfs"),
    outputFile: join(rootDir, "client", "public", "data", "bmtc-gtfs.json"),
    defaultSourceUrl: "https://github.com/Vonter/bmtc-gtfs",
    maxStops: Infinity,
    maxRoutes: Infinity,
  },
  {
    key: "bmrcl",
    cityId: "bangalore",
    label: "Namma Metro (BMRCL)",
    inputDir: join(rootDir, "public", "bmrcl-gtfs"),
    outputFile: join(rootDir, "client", "public", "data", "bmrcl-gtfs.json"),
    defaultSourceUrl: "https://github.com/Vonter/bmrcl-gtfs",
    maxStops: Infinity,
    maxRoutes: Infinity,
  },
  {
    key: "ahmedabad",
    cityId: "ahmedabad",
    label: "Ahmedabad AMTS + Janmarg BRTS",
    inputDir: join(rootDir, "public", "ahmedabad-gtfs"),
    outputFile: join(rootDir, "client", "public", "data", "ahmedabad-gtfs.json"),
    defaultSourceUrl: "https://github.com/croyla/amd-gtfs",
    maxStops: Infinity,
    maxRoutes: Infinity,
  },
  {
    key: "ahmedabad-metro",
    cityId: "ahmedabad",
    label: "Ahmedabad Metro (GMRC)",
    inputDir: join(rootDir, "public", "ahmedabad-metro-gtfs"),
    outputFile: join(rootDir, "client", "public", "data", "ahmedabad-metro-gtfs.json"),
    defaultSourceUrl: "https://github.com/reclaimchennai/India_GTFS",
    maxStops: Infinity,
    maxRoutes: Infinity,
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

const parseGtfsTimeSeconds = (value) => {
  if (!value) return null;
  const parts = value.split(":").map((part) => Number(part));
  if (parts.length < 2 || parts.some((part) => !Number.isFinite(part))) {
    return null;
  }
  const [hours, minutes, seconds = 0] = parts;
  return hours * 3600 + minutes * 60 + seconds;
};

const formatClockTime = (seconds) => {
  const normalized = ((seconds % 86400) + 86400) % 86400;
  const hours = Math.floor(normalized / 3600);
  const minutes = Math.floor((normalized % 3600) / 60);
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
};

const formatYyyymmdd = (raw) => {
  if (!/^\d{8}$/.test(raw || "")) return null;
  return `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`;
};

async function streamStopTimes(filePath, onRow) {
  const rl = createInterface({
    input: createReadStream(filePath, { encoding: "utf8" }),
    crlfDelay: Infinity,
  });

  let headers = null;
  let idxTrip = -1;
  let idxStop = -1;
  let idxSeq = -1;
  let idxDep = -1;
  let idxArr = -1;

  for await (const line of rl) {
    if (!line.trim()) continue;
    const cols = parseCsvLine(line);
    if (!headers) {
      headers = cols;
      idxTrip = headers.indexOf("trip_id");
      idxStop = headers.indexOf("stop_id");
      idxSeq = headers.indexOf("stop_sequence");
      idxDep = headers.indexOf("departure_time");
      idxArr = headers.indexOf("arrival_time");
      continue;
    }

    onRow({
      trip_id: cols[idxTrip] ?? "",
      stop_id: cols[idxStop] ?? "",
      stop_sequence: cols[idxSeq] ?? "",
      departure_time: cols[idxDep] ?? "",
      arrival_time: cols[idxArr] ?? "",
    });
  }
}

async function compileFeed(feed) {
  if (!existsSync(join(feed.inputDir, "routes.txt"))) {
    console.warn(`Skipping ${feed.key}: ${feed.inputDir} not found.`);
    return;
  }

  const [routesText, stopsText, tripsText, calendarText, feedInfoText] = await Promise.all([
    readFile(join(feed.inputDir, "routes.txt"), "utf8"),
    readFile(join(feed.inputDir, "stops.txt"), "utf8"),
    readFile(join(feed.inputDir, "trips.txt"), "utf8"),
    readFile(join(feed.inputDir, "calendar.txt"), "utf8").catch(() => ""),
    readFile(join(feed.inputDir, "feed_info.txt"), "utf8").catch(() => ""),
  ]);

  const routeRows = parseCsvTextToObjects(routesText);
  const stopRows = parseCsvTextToObjects(stopsText);
  const tripRows = parseCsvTextToObjects(tripsText);
  const calendarRows = calendarText ? parseCsvTextToObjects(calendarText) : [];
  const feedInfoRows = feedInfoText ? parseCsvTextToObjects(feedInfoText) : [];

  const feedInfo = feedInfoRows[0] ?? {};
  const feedDate =
    formatYyyymmdd(feedInfo.feed_start_date) ??
    formatYyyymmdd(calendarRows[0]?.start_date) ??
    "2015-01-01";
  const feedEndDate =
    formatYyyymmdd(feedInfo.feed_end_date) ?? formatYyyymmdd(calendarRows[0]?.end_date) ?? null;
  const feedYear = Number(feedDate.slice(0, 4));
  const isOutdatedFeed = feedYear < 2024;
  const sourceUrl = feedInfo.feed_publisher_url || feed.defaultSourceUrl;

  const routeLookup = new Map(routeRows.map((row) => [row.route_id, row]));
  const stopLookup = new Map();
  for (const row of stopRows) {
    const lat = Number(row.stop_lat);
    const lng = Number(row.stop_lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !row.stop_id) continue;
    stopLookup.set(row.stop_id, {
      id: row.stop_id,
      name: row.stop_name || row.stop_id,
      lat,
      lng,
      aliases: [row.stop_name, row.stop_code].filter(Boolean),
    });
  }

  const tripLookup = new Map(tripRows.map((row) => [row.trip_id, row]));
  const tripStops = new Map();

  await streamStopTimes(join(feed.inputDir, "stop_times.txt"), (row) => {
    const sequence = Number(row.stop_sequence);
    if (
      !Number.isFinite(sequence) ||
      !stopLookup.has(row.stop_id) ||
      !tripLookup.has(row.trip_id)
    ) {
      return;
    }
    const list = tripStops.get(row.trip_id) ?? [];
    list.push({
      stopId: row.stop_id,
      sequence,
      departureSeconds: parseGtfsTimeSeconds(row.departure_time || row.arrival_time),
    });
    tripStops.set(row.trip_id, list);
  });

  const stopTripCounts = new Map();
  const stopRouteSets = new Map();
  const patternMap = new Map();

  for (const [tripId, items] of tripStops.entries()) {
    const trip = tripLookup.get(tripId);
    if (!trip) continue;
    const route = routeLookup.get(trip.route_id);
    if (!route) continue;

    items.sort((a, b) => a.sequence - b.sequence);
    const orderedStopIds = items.map((item) => item.stopId);
    if (orderedStopIds.length === 0) continue;

    const uniqueStops = new Set(orderedStopIds);
    for (const stopId of uniqueStops) {
      stopTripCounts.set(stopId, (stopTripCounts.get(stopId) ?? 0) + 1);
      const routesForStop = stopRouteSets.get(stopId) ?? new Set();
      routesForStop.add(route.route_short_name || route.route_id);
      stopRouteSets.set(stopId, routesForStop);
    }

    const direction = trip.direction_id || "0";
    // Group by route + direction + first-last stop so variant patterns stay compact
    const firstStopId = orderedStopIds[0];
    const lastStopId = orderedStopIds[orderedStopIds.length - 1];
    const patternKey = `${route.route_id}::${direction}::${firstStopId}->${lastStopId}`;
    const firstDep = items[0]?.departureSeconds ?? null;

    const existing = patternMap.get(patternKey);
    if (existing) {
      existing.tripCount += 1;
      if (firstDep !== null) {
        existing.departureSeconds.push(firstDep);
      }
      continue;
    }

    const stopNames = orderedStopIds.map((id) => stopLookup.get(id)?.name ?? id);
    const points = orderedStopIds
      .map((id) => {
        const stop = stopLookup.get(id);
        return stop ? [stop.lat, stop.lng] : null;
      })
      .filter(Boolean);

    patternMap.set(patternKey, {
      id: `${route.route_short_name || route.route_id}-${direction}-${patternMap.size + 1}`,
      routeShortName: route.route_short_name || route.route_id,
      routeLongName: route.route_long_name || trip.trip_headsign || route.route_short_name,
      headsign: trip.trip_headsign || stopNames[stopNames.length - 1] || "",
      tripCount: 1,
      stopIds: orderedStopIds,
      stopNames,
      points,
      departureSeconds: firstDep !== null ? [firstDep] : [],
    });
  }

  const maxTripCount = Math.max(1, ...stopTripCounts.values());

  const stops = Array.from(stopLookup.values())
    .map((stop) => {
      const tripCount = stopTripCounts.get(stop.id) ?? 0;
      const routeCount = stopRouteSets.get(stop.id)?.size ?? 0;
      const heatmapIntensity = Number((tripCount / maxTripCount).toFixed(3));
      const usageScore = Math.round(heatmapIntensity * 100);
      return {
        id: stop.id,
        name: stop.name,
        lat: Number(stop.lat.toFixed(5)),
        lng: Number(stop.lng.toFixed(5)),
        tripCount,
        routeCount,
        usageScore,
        heatmapIntensity,
      };
    })
    .filter((stop) => stop.tripCount > 0)
    .sort((a, b) => b.tripCount - a.tripCount)
    .slice(0, feed.maxStops);

  const routes = Array.from(patternMap.values())
    .sort((a, b) => b.tripCount - a.tripCount)
    .slice(0, feed.maxRoutes)
    .map((pattern) => {
      const sortedDeps = [...pattern.departureSeconds].sort((a, b) => a - b);
      const firstSec = sortedDeps[0] ?? 6 * 3600;
      const lastSec = sortedDeps[sortedDeps.length - 1] ?? 22 * 3600;
      const spanMinutes = Math.max(30, Math.round((lastSec - firstSec) / 60));
      const headwayMinutes = Math.max(
        4,
        Math.min(45, Math.round(spanMinutes / Math.max(1, pattern.tripCount))),
      );
      const estimatedFare = Math.min(60, Math.max(10, Math.round(pattern.stopIds.length * 1.5)));

      return {
        id: pattern.id,
        routeShortName: pattern.routeShortName,
        routeLongName: pattern.routeLongName,
        headsign: pattern.headsign,
        tripCount: pattern.tripCount,
        stopIds: pattern.stopIds,
        firstDeparture: formatClockTime(firstSec),
        lastDeparture: formatClockTime(lastSec),
        headwayMinutes,
        estimatedFare,
      };
    });

  const payload = {
    cityId: feed.cityId,
    label: feed.label,
    feedDate,
    feedEndDate,
    isOutdatedFeed,
    feedNote: isOutdatedFeed
      ? `Built from archived ${feedDate} ${feed.label} GTFS snapshot.`
      : `${feed.label} GTFS timetable (${feedDate}${feedEndDate ? ` to ${feedEndDate}` : ""}).`,
    sourceUrl,
    totalStopsInFeed: stopTripCounts.size,
    totalPatternsInFeed: patternMap.size,
    stops,
    routes,
  };

  await mkdir(dirname(feed.outputFile), { recursive: true });
  await writeFile(feed.outputFile, JSON.stringify(payload), "utf8");
  console.info(
    `Generated ${feed.outputFile}: ${stops.length}/${stopTripCounts.size} stops, ${routes.length}/${patternMap.size} route patterns (feedDate=${feedDate})`,
  );
}

for (const feed of FEEDS) {
  await compileFeed(feed);
}
