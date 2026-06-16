import type { TransitRouteReference } from "./types";

export interface BusStopPoint {
  id: string;
  name: string;
  lat: number;
  lng: number;
  usageScore: number;
  tripCount: number;
  routeCount: number;
  aliases: string[];
}

export interface BusRoutePattern {
  id: string;
  routeShortName: string;
  routeLongName: string;
  headsign: string;
  tripCount: number;
  stopIds: string[];
  stopNames: string[];
  points: Array<[number, number]>;
  firstDeparture: string;
  lastDeparture: string;
  headwayMinutes: number;
  estimatedFare: number;
}

export interface BangaloreBusOverlay {
  stops: BusStopPoint[];
  routes: BusRoutePattern[];
  routeReferences: TransitRouteReference[];
}

interface RouteRow {
  route_id: string;
  route_short_name: string;
  route_long_name: string;
  route_type: string;
}

interface StopRow {
  stop_id: string;
  stop_name: string;
  stop_lat: string;
  stop_lon: string;
  stop_code: string;
}

interface TripRow {
  trip_id: string;
  route_id: string;
  trip_headsign: string;
  trip_short_name: string;
  direction_id: string;
}

interface StopTimeRow {
  arrival_time: string;
  departure_time: string;
  trip_id: string;
  stop_id: string;
  stop_sequence: string;
}

const GTFS_BASE = "/bmtc-gtfs";
const GTFS_SOURCE_URL =
  "https://storage.googleapis.com/storage/v1/b/mdb-latest/o/in-karnataka-bangalore-metropolitan-transport-corporation-bmtc-gtfs-2013.zip?alt=media";
const TUMI_DATASET_URL = "https://hub.tumidata.org/dataset/gtfs-bengaluru";

let cachedOverlayPromise: Promise<BangaloreBusOverlay> | null = null;

const normalizeKey = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[\u2019']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const parseCsv = (text: string): string[][] => {
  const rows: string[][] = [];
  let field = "";
  let row: string[] = [];
  let inQuotes = false;

  const pushField = () => {
    row.push(field);
    field = "";
  };

  const pushRow = () => {
    rows.push(row);
    row = [];
  };

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];

    if (char === '"' && inQuotes && next === '"') {
      field += '"';
      index += 1;
      continue;
    }

    if (char === '"') {
      inQuotes = !inQuotes;
      continue;
    }

    if (char === "," && !inQuotes) {
      pushField();
      continue;
    }

    if ((char === "\n" || char === "\r") && !inQuotes) {
      if (char === "\r" && next === "\n") {
        index += 1;
      }

      pushField();
      if (row.length > 1 || row[0] !== "") {
        pushRow();
      }
      continue;
    }

    field += char;
  }

  if (field.length > 0 || row.length > 0) {
    pushField();
    pushRow();
  }

  return rows.filter((currentRow) => currentRow.some((value) => value.trim().length > 0));
};

const rowsToObjects = <T extends object>(text: string): T[] => {
  const rows = parseCsv(text);
  if (rows.length === 0) {
    return [];
  }

  const headers = rows[0];
  return rows.slice(1).map((row) => {
    const record: Record<string, string> = {};
    headers.forEach((header, index) => {
      record[header] = row[index] ?? "";
    });
    return record as T;
  });
};

const fetchText = async (fileName: string) => {
  const response = await fetch(`${GTFS_BASE}/${fileName}`);
  if (!response.ok) {
    throw new Error(`Unable to load ${fileName} from the BMTC GTFS feed.`);
  }

  return response.text();
};

const loadTable = async <T extends object>(fileName: string) =>
  rowsToObjects<T>(await fetchText(fileName));

const toNumber = (value: string) => Number.parseFloat(value);

const parseGtfsClock = (value: string) => {
  const [hours, minutes] = value.split(":").map((part) => Number.parseInt(part, 10));
  if (Number.isNaN(hours) || Number.isNaN(minutes)) {
    return null;
  }

  return hours * 60 + minutes;
};

const formatGtfsClock = (minutes: number) => {
  const safeMinutes = Math.max(0, Math.round(minutes));
  const hours = Math.floor(safeMinutes / 60);
  const remainingMinutes = safeMinutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(remainingMinutes).padStart(2, "0")}`;
};

const median = (values: number[]) => {
  if (values.length === 0) {
    return 0;
  }

  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);

  if (sorted.length % 2 === 0) {
    return (sorted[middle - 1] + sorted[middle]) / 2;
  }

  return sorted[middle];
};

const buildAliases = (stopName: string, stopCode: string) => {
  const aliases = new Set<string>();

  if (stopCode.trim()) {
    aliases.add(stopCode.trim());
  }

  if (stopName.trim()) {
    aliases.add(stopName.trim());
  }

  return [...aliases];
};

export const loadBangaloreBusOverlay = async (): Promise<BangaloreBusOverlay> => {
  if (!cachedOverlayPromise) {
    cachedOverlayPromise = (async () => {
      const [routes, stops, trips, stopTimes] = await Promise.all([
        loadTable<RouteRow>("routes.txt"),
        loadTable<StopRow>("stops.txt"),
        loadTable<TripRow>("trips.txt"),
        loadTable<StopTimeRow>("stop_times.txt"),
      ]);

      const busRoutes = routes.filter((route) => route.route_type === "3");
      const routeById = new Map(busRoutes.map((route) => [route.route_id, route]));

      const stopLookup = new Map<string, StopRow>();
      const stopNameLookup = new Map<string, StopRow>();
      stops.forEach((stop) => {
        if (!stop.stop_id || !stop.stop_name) {
          return;
        }

        stopLookup.set(stop.stop_id, stop);
        const key = normalizeKey(stop.stop_name);
        if (!stopNameLookup.has(key)) {
          stopNameLookup.set(key, stop);
        }
      });

      const tripLookup = new Map<string, TripRow>();
      trips.forEach((trip) => {
        if (routeById.has(trip.route_id)) {
          tripLookup.set(trip.trip_id, trip);
        }
      });

      const stopTimesByTrip = new Map<string, StopTimeRow[]>();
      stopTimes.forEach((row) => {
        if (!tripLookup.has(row.trip_id)) {
          return;
        }

        const current = stopTimesByTrip.get(row.trip_id) ?? [];
        current.push(row);
        stopTimesByTrip.set(row.trip_id, current);
      });

      const stopTripCounts = new Map<string, number>();
      const stopRouteCounts = new Map<string, Set<string>>();
      const patternGroups = new Map<
        string,
        {
          route: RouteRow;
          tripCount: number;
          stopIds: string[];
          headsigns: string[];
          departureMinutes: number[];
        }
      >();

      tripLookup.forEach((trip) => {
        const route = routeById.get(trip.route_id);
        const tripStopTimes = stopTimesByTrip.get(trip.trip_id);

        if (!route || !tripStopTimes || tripStopTimes.length < 2) {
          return;
        }

        const orderedStopTimes = [...tripStopTimes].sort(
          (left, right) => Number.parseInt(left.stop_sequence, 10) - Number.parseInt(right.stop_sequence, 10),
        );
        const stopIds = orderedStopTimes.map((row) => row.stop_id);
        const firstDepartureMinutes =
          parseGtfsClock(orderedStopTimes[0]?.departure_time || orderedStopTimes[0]?.arrival_time || "") ??
          null;
        const patternKey = [
          route.route_id,
          trip.direction_id || "0",
          stopIds.join(">"),
        ].join("|");

        const group =
          patternGroups.get(patternKey) ??
          {
            route,
            tripCount: 0,
            stopIds,
            headsigns: [],
            departureMinutes: [],
          };

        group.tripCount += 1;
        if (trip.trip_headsign.trim()) {
          group.headsigns.push(trip.trip_headsign.trim());
        }
        if (firstDepartureMinutes !== null) {
          group.departureMinutes.push(firstDepartureMinutes);
        }
        patternGroups.set(patternKey, group);

        stopIds.forEach((stopId) => {
          stopTripCounts.set(stopId, (stopTripCounts.get(stopId) ?? 0) + 1);
          const routeSet = stopRouteCounts.get(stopId) ?? new Set<string>();
          routeSet.add(route.route_short_name || route.route_long_name || route.route_id);
          stopRouteCounts.set(stopId, routeSet);
        });
      });

      const routesOut: BusRoutePattern[] = Array.from(patternGroups.entries())
        .map(([patternKey, group]) => {
          const stopNames = group.stopIds
            .map((stopId) => stopLookup.get(stopId)?.stop_name ?? null)
            .filter((value): value is string => Boolean(value));
          const points = group.stopIds
            .map((stopId) => stopLookup.get(stopId))
            .filter((stop): stop is StopRow => Boolean(stop))
            .map((stop) => [toNumber(stop.stop_lat), toNumber(stop.stop_lon)] as [number, number]);

          if (stopNames.length < 2 || points.length < 2) {
            return null;
          }

          const routeShortName = group.route.route_short_name || group.route.route_id;
          const routeLongName = group.route.route_long_name || routeShortName;
          const headsign = group.headsigns[0] ?? routeLongName;
          const departureMinutes = [...group.departureMinutes].sort((left, right) => left - right);
          const firstDeparture = formatGtfsClock(departureMinutes[0] ?? 0);
          const lastDeparture = formatGtfsClock(departureMinutes[departureMinutes.length - 1] ?? 0);
          const gaps = departureMinutes
            .slice(1)
            .map((departure, index) => departure - departureMinutes[index])
            .filter((gap) => gap > 0);
          const headwayMinutes =
            departureMinutes.length > 1 ? Math.max(1, Math.round(median(gaps) || 0)) : 1440;
          const estimatedFare = Math.max(
            10,
            Math.min(60, Math.round(group.stopIds.length * 1.15 + headwayMinutes / 18)),
          );

          return {
            id: patternKey,
            routeShortName,
            routeLongName,
            headsign,
            tripCount: group.tripCount,
            stopIds: group.stopIds,
            stopNames,
            points,
            firstDeparture,
            lastDeparture,
            headwayMinutes,
            estimatedFare,
          } satisfies BusRoutePattern;
        })
        .filter((value): value is BusRoutePattern => Boolean(value));

      const routeSummaries = new Map<
        string,
        {
          route: RouteRow;
          tripCount: number;
          stopIds: string[];
          stopNames: string[];
          departureMinutes: number[];
        }
      >();

      patternGroups.forEach((group) => {
        const summaryKey = group.route.route_id;
        const stopNames = group.stopIds
          .map((stopId) => stopLookup.get(stopId)?.stop_name ?? null)
          .filter((value): value is string => Boolean(value));

        if (stopNames.length < 2) {
          return;
        }

        const current = routeSummaries.get(summaryKey);
        if (!current) {
          routeSummaries.set(summaryKey, {
            route: group.route,
            tripCount: group.tripCount,
            stopIds: group.stopIds,
            stopNames,
            departureMinutes: [...group.departureMinutes],
          });
          return;
        }

        current.tripCount += group.tripCount;
        current.departureMinutes.push(...group.departureMinutes);

        const currentStopsScore = current.stopNames.length * 1000 + current.tripCount;
        const candidateStopsScore = stopNames.length * 1000 + group.tripCount;
        if (candidateStopsScore > currentStopsScore) {
          current.stopIds = group.stopIds;
          current.stopNames = stopNames;
        }
      });

      const routeReferencesOut: TransitRouteReference[] = Array.from(routeSummaries.values())
        .map((group) => {
          const routeShortName = group.route.route_short_name || group.route.route_id;
          const routeLongName = group.route.route_long_name || routeShortName;
          const departureMinutes = [...group.departureMinutes].sort((left, right) => left - right);
          const firstDeparture = formatGtfsClock(departureMinutes[0] ?? 0);
          const lastDeparture = formatGtfsClock(departureMinutes[departureMinutes.length - 1] ?? 0);
          const gaps = departureMinutes
            .slice(1)
            .map((departure, index) => departure - departureMinutes[index])
            .filter((gap) => gap > 0);
          const headwayMinutes =
            departureMinutes.length > 1 ? Math.max(1, Math.round(median(gaps) || 0)) : 1440;

          return {
            line: routeShortName,
            routeName: routeLongName,
            startStop: group.stopNames[0],
            endStop: group.stopNames[group.stopNames.length - 1],
            stopNames: group.stopNames,
            firstDeparture,
            lastDeparture,
            headwayMinutes,
            stopCount: group.stopNames.length,
            sourceUrl: TUMI_DATASET_URL,
          } satisfies TransitRouteReference;
        })
        .filter((value): value is TransitRouteReference => Boolean(value));

      const stopsOut: BusStopPoint[] = stops
        .map((stop) => {
          const lat = toNumber(stop.stop_lat);
          const lng = toNumber(stop.stop_lon);
          if (Number.isNaN(lat) || Number.isNaN(lng)) {
            return null;
          }

          const routesForStop = stopRouteCounts.get(stop.stop_id) ?? new Set<string>();
          const tripCount = stopTripCounts.get(stop.stop_id) ?? 0;
          const routeCount = routesForStop.size;
          const usageScore = Math.min(100, Math.round(Math.log1p(tripCount + routeCount * 6) * 17));

          return {
            id: stop.stop_id,
            name: stop.stop_name,
            lat,
            lng,
            usageScore,
            tripCount,
            routeCount,
            aliases: buildAliases(stop.stop_name, stop.stop_code),
          } satisfies BusStopPoint;
        })
        .filter((value): value is BusStopPoint => Boolean(value));

      return {
        stops: stopsOut,
        routes: routesOut,
        routeReferences: routeReferencesOut,
      };
    })();
  }

  return cachedOverlayPromise;
};

export const bangaloreBusOverlaySources = [
  {
    label: "BMTC GTFS Feed",
    url: TUMI_DATASET_URL,
    description: "Bus stops and route patterns loaded from the GTFS Bengaluru feed.",
  },
  {
    label: "Source ZIP",
    url: GTFS_SOURCE_URL,
    description: "Public BMTC GTFS archive used to build the on-map bus layer.",
  },
];
