import { RAPTOR_DEFAULTS, VALUE_OF_TIME_PROFILES } from "./preferences.js";

// TODO(McRAPTOR): Upgrade to multi-criteria RAPTOR (McRAPTOR) to track Pareto-optimal (time, fare) labels per stop.

const INF = 1e9;

export function haversineMeters(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export function formatMinutesToHHMM(totalMin) {
  const norm = ((Math.round(totalMin) % 1440) + 1440) % 1440;
  const h = Math.floor(norm / 60);
  const m = norm % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function estimateWalkMinutes(distMeters, cfg) {
  const speedMPerMin = (cfg.walkSpeedKmh * 1000) / 60;
  return Math.max(1, Math.round(distMeters / speedMPerMin));
}

function isNightMinute(totalMin) {
  const norm = ((Math.round(totalMin) % 1440) + 1440) % 1440;
  return norm >= 23 * 60 || norm < 5 * 60;
}

function estimateAutoOrTaxi(distMeters, cfg, mode = "auto", depMin = 540) {
  const km = Math.max(0.5, distMeters / 1000);
  const base = mode === "taxi" ? cfg.taxiBaseInr : cfg.autoBaseInr;
  const baseKm = mode === "taxi" ? (cfg.taxiBaseKm ?? 2.0) : (cfg.autoBaseKm ?? 1.5);
  const perKm = mode === "taxi" ? cfg.taxiPerKmInr : cfg.autoPerKmInr;
  const speedKmh = mode === "taxi" ? (cfg.taxiSpeedKmh ?? 22) : (cfg.autoSpeedKmh ?? 18);
  const durationMin = Math.max(4, Math.round((km / speedKmh) * 60) + 2);
  const dayFare = base + Math.max(0, km - baseKm) * perKm;
  const nightMultiplier = isNightMinute(depMin) ? 1.25 : 1.0;
  const fare = Math.round(dayFare * nightMultiplier);
  return { durationMin, fare, isNight: nightMultiplier > 1 };
}

/**
 * Merge multiple pre-indexed GTFS JSON feeds (e.g. Metro + BRTS/AMTS) into one unified RAPTOR index.
 */
export function mergeCityFeeds(feeds = []) {
  const validFeeds = feeds.filter((f) => f && Array.isArray(f.stops) && Array.isArray(f.routes));
  if (validFeeds.length === 0) {
    return null;
  }

  const cellSize = validFeeds[0].grid?.cellSize ?? 0.008;
  const stops = [];
  const routes = [];
  const stopRoutes = [];
  const transfers = [];
  const gridCells = {};
  const serviceActiveMasks = [];
  const feedFares = [];

  for (let fIdx = 0; fIdx < validFeeds.length; fIdx += 1) {
    const feed = validFeeds[fIdx];
    const stopOffset = stops.length;
    const serviceOffset = serviceActiveMasks.length;
    feedFares.push(feed.fares ?? { mode: "stage_fallback", pairFares: {}, areaFares: {} });

    const sIds = feed.serviceIds ?? [];
    for (const sId of sIds) {
      const cal = feed.calendars?.[sId];
      serviceActiveMasks.push(cal?.mask ?? 127);
    }

    for (let i = 0; i < feed.stops.length; i += 1) {
      const s = feed.stops[i];
      const globalIdx = stops.length;
      stops.push({ ...s, feedIdx: fIdx });
      stopRoutes.push([]);
      transfers.push([]);

      const cKey = `${Math.floor(s.lat / cellSize)},${Math.floor(s.lng / cellSize)}`;
      if (!gridCells[cKey]) gridCells[cKey] = [];
      gridCells[cKey].push(globalIdx);
    }

    for (let i = 0; i < feed.stops.length; i += 1) {
      const localTransfers = feed.transfers?.[i] ?? [];
      for (const [toLocal, minMin, distM] of localTransfers) {
        transfers[stopOffset + i].push([stopOffset + toLocal, minMin, distM]);
      }
    }

    for (const r of feed.routes) {
      const globalRouteIdx = routes.length;
      const globalStopIdx = (r.stopIdx ?? []).map((idx) => stopOffset + idx);
      for (const sIdx of new Set(globalStopIdx)) {
        stopRoutes[sIdx].push(globalRouteIdx);
      }
      const remappedTrips = (r.trips ?? []).map((t) => [serviceOffset + t[0], ...t.slice(1)]);
      routes.push({
        ...r,
        feedIdx: fIdx,
        stopIdx: globalStopIdx,
        trips: remappedTrips,
      });
    }
  }

  // Cross-feed footpath transfers (< 300m) when more than 1 feed is merged
  if (validFeeds.length > 1) {
    for (let i = 0; i < stops.length; i += 1) {
      const a = stops[i];
      const cx = Math.floor(a.lat / cellSize);
      const cy = Math.floor(a.lng / cellSize);
      const existingTargets = new Set(transfers[i].map((t) => t[0]));

      for (let dx = -1; dx <= 1; dx += 1) {
        for (let dy = -1; dy <= 1; dy += 1) {
          const cell = gridCells[`${cx + dx},${cy + dy}`] ?? [];
          for (const j of cell) {
            if (i === j || existingTargets.has(j) || stops[j].feedIdx === a.feedIdx) continue;
            const b = stops[j];
            const distM = haversineMeters(a.lat, a.lng, b.lat, b.lng);
            if (distM <= RAPTOR_DEFAULTS.footpathRadiusM) {
              const detourM = Math.round(distM * RAPTOR_DEFAULTS.detourFactor);
              const isMetroTransfer =
                stopRoutes[j].some((rIdx) => routes[rIdx].mode === "metro") ||
                stopRoutes[i].some((rIdx) => routes[rIdx].mode === "metro");
              const minMin = Math.max(
                isMetroTransfer
                  ? RAPTOR_DEFAULTS.minTransferMetroMin
                  : RAPTOR_DEFAULTS.minTransferBusMin,
                estimateWalkMinutes(detourM, RAPTOR_DEFAULTS),
              );
              existingTargets.add(j);
              transfers[i].push([j, minMin, detourM]);
            }
          }
        }
      }
    }
  }

  return {
    stops,
    routes,
    stopRoutes,
    transfers,
    grid: { cellSize, cells: gridCells },
    serviceActiveMasks,
    feedFares,
  };
}

/**
 * Find all stops within radiusMeters (using the spatial grid) sorted by walking distance.
 */
export function findNearbyStops(
  lat,
  lng,
  index,
  radiusMeters = RAPTOR_DEFAULTS.nearbyRadiusM,
  detourFactor = RAPTOR_DEFAULTS.detourFactor,
) {
  const { stops, grid } = index;
  const cellSize = grid.cellSize ?? 0.008;
  const cellRadius = Math.max(1, Math.ceil(radiusMeters / 111000 / cellSize));
  const cx = Math.floor(lat / cellSize);
  const cy = Math.floor(lng / cellSize);

  const results = [];
  for (let dx = -cellRadius; dx <= cellRadius; dx += 1) {
    for (let dy = -cellRadius; dy <= cellRadius; dy += 1) {
      const bucket = grid.cells[`${cx + dx},${cy + dy}`] ?? [];
      for (const sIdx of bucket) {
        const stop = stops[sIdx];
        const straightM = haversineMeters(lat, lng, stop.lat, stop.lng);
        if (straightM <= radiusMeters) {
          results.push({
            stopIdx: sIdx,
            stop,
            straightM,
            walkM: Math.round(straightM * detourFactor),
          });
        }
      }
    }
  }

  return results.sort((a, b) => a.walkM - b.walkM);
}

function lookupLegFare(route, fromStop, toStop, hops, index) {
  const mult = RAPTOR_DEFAULTS.fareMultiplier ?? 1.3;
  const fares = index.feedFares?.[route.feedIdx];
  if (fares?.pairFares) {
    const fKey = fromStop.zoneId || fromStop.id;
    const tKey = toStop.zoneId || toStop.id;
    const direct =
      fares.pairFares[`${fromStop.id}->${toStop.id}`] ?? fares.pairFares[`${fKey}->${tKey}`];
    if (typeof direct === "number") return Math.round(direct * mult);
  }
  if (fares?.areaFares && fromStop.areaId && toStop.areaId) {
    const areaFare = fares.areaFares[`${fromStop.areaId}->${toStop.areaId}`];
    if (typeof areaFare === "number") return Math.round(areaFare * mult);
  }
  if (route.mode === "metro") {
    return Math.round(Math.min(40, Math.max(5, 5 + hops * 4)) * mult);
  }
  if (route.mode === "brts") {
    return Math.round(Math.min(30, Math.max(5, 5 + hops * 2)) * mult);
  }
  return Math.round(Math.min(45, Math.max(10, 10 + hops * 2)) * mult);
}

function findEarliestTripIndex(trips, stopPos, minBoardMin, activeServiceSet) {
  // Trips are sorted by first departure; scan from binary-searched lower bound
  const arrOffset = 1 + stopPos * 2;
  const depOffset = arrOffset + 1;

  for (let i = 0; i < trips.length; i += 1) {
    const trip = trips[i];
    if (!activeServiceSet.has(trip[0])) continue;
    const depMin = trip[depOffset];
    if (depMin >= minBoardMin) {
      return i;
    }
  }
  return -1;
}

function runRaptorCore({ originStops, departureMin, dayMask, index, cfg, maxFirstWaitMin }) {
  const { stops, routes, stopRoutes, transfers, serviceActiveMasks } = index;
  const numStops = stops.length;

  const activeServiceSet = new Set();
  for (let i = 0; i < serviceActiveMasks.length; i += 1) {
    if ((serviceActiveMasks[i] & dayMask) !== 0) {
      activeServiceSet.add(i);
    }
  }

  const bestArrival = new Int32Array(numStops).fill(INF);
  // arrivals[k][s] = earliest arrival minute at stop s in round k
  const arrivals = Array.from({ length: cfg.maxRounds + 1 }, () =>
    new Int32Array(numStops).fill(INF),
  );
  const parents = Array.from({ length: cfg.maxRounds + 1 }, () => new Array(numStops).fill(null));
  const faresSoFar = Array.from({ length: cfg.maxRounds + 1 }, () =>
    new Int32Array(numStops).fill(0),
  );

  let markedStops = new Set();

  for (const item of originStops) {
    const walkMin = estimateWalkMinutes(item.walkM, cfg);
    const arr = departureMin + walkMin;
    if (arr < bestArrival[item.stopIdx]) {
      bestArrival[item.stopIdx] = arr;
      arrivals[0][item.stopIdx] = arr;
      faresSoFar[0][item.stopIdx] = 0;
      parents[0][item.stopIdx] = {
        type: "seed_walk",
        walkM: item.walkM,
        departMin: departureMin,
        arriveMin: arr,
        toStopIdx: item.stopIdx,
      };
      markedStops.add(item.stopIdx);
    }
  }

  for (let k = 1; k <= cfg.maxRounds; k += 1) {
    const nextMarked = new Set();

    // Collect routes serving marked stops from round k-1 (earliest marked position per route)
    const routeQueue = new Map();
    for (const sIdx of markedStops) {
      const rList = stopRoutes[sIdx] ?? [];
      for (const rIdx of rList) {
        const stopOrder = routes[rIdx].stopIdx;
        const pos = stopOrder.indexOf(sIdx);
        if (pos === -1) continue;
        const prevPos = routeQueue.get(rIdx);
        if (prevPos === undefined || pos < prevPos) {
          routeQueue.set(rIdx, pos);
        }
      }
    }

    // Scan each queued route
    for (const [rIdx, startPos] of routeQueue.entries()) {
      const route = routes[rIdx];
      const stopOrder = route.stopIdx;
      const trips = route.trips;
      if (!trips || trips.length === 0) continue;

      let activeTripIdx = -1;
      let boardStopPos = -1;
      let boardStopIdx = -1;
      let boardMin = 0;
      let prevFare = 0;

      for (let pos = startPos; pos < stopOrder.length; pos += 1) {
        const sIdx = stopOrder[pos];

        if (activeTripIdx !== -1) {
          const trip = trips[activeTripIdx];
          const arrMin = trip[1 + pos * 2];
          if (arrMin < bestArrival[sIdx] && arrMin < arrivals[k][sIdx]) {
            const legFare = lookupLegFare(
              route,
              stops[boardStopIdx],
              stops[sIdx],
              pos - boardStopPos,
              index,
            );
            bestArrival[sIdx] = arrMin;
            arrivals[k][sIdx] = arrMin;
            faresSoFar[k][sIdx] = prevFare + legFare;
            parents[k][sIdx] = {
              type: "transit",
              routeIdx: rIdx,
              tripIdx: activeTripIdx,
              fromStopIdx: boardStopIdx,
              toStopIdx: sIdx,
              fromPos: boardStopPos,
              toPos: pos,
              departMin: boardMin,
              arriveMin: arrMin,
              stopsCount: pos - boardStopPos,
              fare: legFare,
              prevRound: k - 1,
            };
            nextMarked.add(sIdx);
          }
        }

        // Check if we can board an earlier trip at sIdx from round k-1
        const prevArr = arrivals[k - 1][sIdx];
        if (prevArr < INF) {
          const minBoard =
            k === 1
              ? prevArr
              : prevArr +
                (route.mode === "metro" ? cfg.minTransferMetroMin : cfg.minTransferBusMin);

          const candidateTripIdx = findEarliestTripIndex(trips, pos, minBoard, activeServiceSet);
          if (candidateTripIdx !== -1) {
            const candDep = trips[candidateTripIdx][1 + pos * 2 + 1];
            const firstWaitOk = k > 1 || candDep - prevArr <= maxFirstWaitMin;
            const isBetterTrip =
              activeTripIdx === -1 || candDep < trips[activeTripIdx][1 + pos * 2 + 1];
            if (firstWaitOk && isBetterTrip) {
              activeTripIdx = candidateTripIdx;
              boardStopPos = pos;
              boardStopIdx = sIdx;
              boardMin = candDep;
              prevFare = faresSoFar[k - 1][sIdx];
            }
          }
        }
      }
    }

    // Footpath transfers from newly reached stops
    const transferMarked = new Set(nextMarked);
    for (const sIdx of nextMarked) {
      const arr = arrivals[k][sIdx];
      const baseFare = faresSoFar[k][sIdx];
      for (const [toIdx, walkMin, walkM] of transfers[sIdx] ?? []) {
        const nextArr = arr + walkMin;
        if (nextArr < bestArrival[toIdx] && nextArr < arrivals[k][toIdx]) {
          bestArrival[toIdx] = nextArr;
          arrivals[k][toIdx] = nextArr;
          faresSoFar[k][toIdx] = baseFare;
          parents[k][toIdx] = {
            type: "transfer_walk",
            fromStopIdx: sIdx,
            toStopIdx: toIdx,
            departMin: arr,
            arriveMin: nextArr,
            walkM,
            prevRound: k,
          };
          transferMarked.add(toIdx);
        }
      }
    }

    markedStops = transferMarked;
    if (markedStops.size === 0) break;
  }

  return { arrivals, parents, faresSoFar, bestArrival, activeServiceSet };
}

function reconstructJourney(
  endStopIdx,
  endRound,
  state,
  index,
  origin,
  destination,
  departureMin,
  profile,
  warnings,
  cfg,
) {
  const { stops, routes } = index;
  const { arrivals, parents, faresSoFar } = state;

  const endArrMin = arrivals[endRound][endStopIdx];
  const endStop = stops[endStopIdx];
  const lastStraightM = haversineMeters(endStop.lat, endStop.lng, destination.lat, destination.lng);
  const lastDistM = Math.round(lastStraightM * cfg.detourFactor);
  const isLastWalk = lastDistM <= cfg.lastMileWalkMaxM;

  const rawLegs = [];
  let currStop = endStopIdx;
  let currRound = endRound;

  while (currRound >= 0 && currStop !== null) {
    const p = parents[currRound][currStop];
    if (!p) break;

    if (p.type === "seed_walk") {
      if (p.walkM >= 30) {
        rawLegs.unshift({
          mode: "walk",
          from: origin.name,
          to: stops[p.toStopIdx].name,
          fromCoords: [origin.lat, origin.lng],
          toCoords: [stops[p.toStopIdx].lat, stops[p.toStopIdx].lng],
          departTime: formatMinutesToHHMM(p.departMin),
          arriveTime: formatMinutesToHHMM(p.arriveMin),
          durationMin: Math.max(1, p.arriveMin - p.departMin),
          distanceM: p.walkM,
          routeName: "Walk",
          stopsCount: 0,
          fare: 0,
        });
      }
      break;
    }

    if (p.type === "transfer_walk") {
      rawLegs.unshift({
        mode: "walk",
        from: stops[p.fromStopIdx].name,
        to: stops[p.toStopIdx].name,
        fromCoords: [stops[p.fromStopIdx].lat, stops[p.fromStopIdx].lng],
        toCoords: [stops[p.toStopIdx].lat, stops[p.toStopIdx].lng],
        departTime: formatMinutesToHHMM(p.departMin),
        arriveTime: formatMinutesToHHMM(p.arriveMin),
        durationMin: Math.max(1, p.arriveMin - p.departMin),
        distanceM: p.walkM,
        routeName: "Transfer walk",
        stopsCount: 0,
        fare: 0,
      });
      currStop = p.fromStopIdx;
      currRound = p.prevRound;
      continue;
    }

    if (p.type === "transit") {
      const route = routes[p.routeIdx];
      const fStop = stops[p.fromStopIdx];
      const tStop = stops[p.toStopIdx];
      const segmentCoords = route.stopIdx
        .slice(p.fromPos, p.toPos + 1)
        .map((idx) => [stops[idx].lat, stops[idx].lng]);
      const intermediateStops = route.stopIdx
        .slice(p.fromPos + 1, p.toPos)
        .map((idx) => stops[idx].name);

      rawLegs.unshift({
        mode: route.mode,
        from: fStop.name,
        to: tStop.name,
        fromCoords: [fStop.lat, fStop.lng],
        toCoords: [tStop.lat, tStop.lng],
        shape: route.shape ?? segmentCoords,
        departTime: formatMinutesToHHMM(p.departMin),
        arriveTime: formatMinutesToHHMM(p.arriveMin),
        durationMin: Math.max(1, p.arriveMin - p.departMin),
        distanceM: Math.round(
          haversineMeters(fStop.lat, fStop.lng, tStop.lat, tStop.lng) * cfg.detourFactor,
        ),
        routeName: route.routeShortName || route.routeLongName,
        routeLongName: route.routeLongName || "",
        headsign: route.headsign || "",
        stopsCount: p.stopsCount,
        intermediateStops,
        fare: p.fare,
      });
      currStop = p.fromStopIdx;
      currRound = p.prevRound;
      continue;
    }

    break;
  }

  let lastLegMin = 0;
  let lastLegFare = 0;
  if (lastDistM >= 30) {
    if (isLastWalk) {
      lastLegMin = estimateWalkMinutes(lastDistM, cfg);
      rawLegs.push({
        mode: "walk",
        from: endStop.name,
        to: destination.name,
        fromCoords: [endStop.lat, endStop.lng],
        toCoords: [destination.lat, destination.lng],
        departTime: formatMinutesToHHMM(endArrMin),
        arriveTime: formatMinutesToHHMM(endArrMin + lastLegMin),
        durationMin: lastLegMin,
        distanceM: lastDistM,
        routeName: "Walk",
        stopsCount: 0,
        fare: 0,
      });
    } else {
      const est = estimateAutoOrTaxi(lastDistM, cfg, "auto", endArrMin);
      lastLegMin = est.durationMin;
      lastLegFare = est.fare;
      rawLegs.push({
        mode: "auto",
        from: endStop.name,
        to: destination.name,
        fromCoords: [endStop.lat, endStop.lng],
        toCoords: [destination.lat, destination.lng],
        departTime: formatMinutesToHHMM(endArrMin),
        arriveTime: formatMinutesToHHMM(endArrMin + lastLegMin),
        durationMin: lastLegMin,
        distanceM: lastDistM,
        routeName: est.isNight ? "Auto-rickshaw (night fare)" : "Auto-rickshaw",
        stopsCount: 0,
        fare: lastLegFare,
      });
    }
  }

  const totalMin = Math.max(1, endArrMin + lastLegMin - departureMin);
  const totalFare = faresSoFar[endRound][endStopIdx] + lastLegFare;
  const transitLegs = rawLegs.filter(
    (l) => l.mode !== "walk" && l.mode !== "auto" && l.mode !== "taxi",
  );
  const transfers = Math.max(0, transitLegs.length - 1);
  const walkMeters = rawLegs
    .filter((l) => l.mode === "walk")
    .reduce((sum, l) => sum + l.distanceM, 0);

  return {
    legs: rawLegs,
    totalMin,
    totalFare,
    transfers,
    walkMeters,
    departTime: formatMinutesToHHMM(departureMin),
    arriveTime: formatMinutesToHHMM(endArrMin + lastLegMin),
    tag: profile.tag,
    warnings: [...warnings],
  };
}

function findNextServiceDepartureMin(originStops, afterMin, dayMask, index, cfg) {
  const { routes, stopRoutes, serviceActiveMasks } = index;
  let earliestBoard = INF;
  let earliestLeave = INF;

  const activeSet = new Set();
  for (let i = 0; i < serviceActiveMasks.length; i += 1) {
    if ((serviceActiveMasks[i] & dayMask) !== 0) activeSet.add(i);
  }

  for (const item of originStops) {
    const walkMin = estimateWalkMinutes(item.walkM, cfg);
    for (const rIdx of stopRoutes[item.stopIdx] ?? []) {
      const route = routes[rIdx];
      const pos = route.stopIdx.indexOf(item.stopIdx);
      if (pos === -1) continue;
      const tIdx = findEarliestTripIndex(route.trips, pos, afterMin + walkMin, activeSet);
      if (tIdx !== -1) {
        const dep = route.trips[tIdx][1 + pos * 2 + 1];
        if (dep < earliestBoard) {
          earliestBoard = dep;
          earliestLeave = Math.max(afterMin, dep - walkMin);
        }
      }
    }
  }

  if (earliestBoard < INF) {
    return { nextBoardMin: earliestBoard, leaveAtMin: earliestLeave };
  }

  // Next morning fallback: scan from 04:00 (240)
  for (const item of originStops) {
    const walkMin = estimateWalkMinutes(item.walkM, cfg);
    for (const rIdx of stopRoutes[item.stopIdx] ?? []) {
      const route = routes[rIdx];
      const pos = route.stopIdx.indexOf(item.stopIdx);
      if (pos === -1) continue;
      const tIdx = findEarliestTripIndex(route.trips, pos, 240, activeSet);
      if (tIdx !== -1) {
        const dep = route.trips[tIdx][1 + pos * 2 + 1];
        if (dep < earliestBoard) {
          earliestBoard = dep;
          earliestLeave = Math.max(0, dep - walkMin);
        }
      }
    }
  }

  return earliestBoard < INF ? { nextBoardMin: earliestBoard, leaveAtMin: earliestLeave } : null;
}

/**
 * Plan up to 3 deduplicated RAPTOR journeys (fastest, cheapest, least-walking) + pure auto/taxi comparison.
 */
export function planRaptorJourneys({
  origin,
  destination,
  departureAt = new Date(),
  index,
  config = {},
}) {
  const cfg = { ...RAPTOR_DEFAULTS, ...config };
  const directDistM = Math.round(
    haversineMeters(origin.lat, origin.lng, destination.lat, destination.lng) * cfg.detourFactor,
  );

  const depDate = departureAt instanceof Date ? departureAt : new Date(departureAt);
  const requestedDepMin = depDate.getHours() * 60 + depDate.getMinutes();
  const dayMask = 1 << depDate.getDay();

  const autoEst = estimateAutoOrTaxi(directDistM, cfg, "auto", requestedDepMin);
  const taxiEst = estimateAutoOrTaxi(directDistM, cfg, "taxi", requestedDepMin);
  const doorToDoorAuto = {
    legs: [
      {
        mode: "auto",
        from: origin.name,
        to: destination.name,
        fromCoords: [origin.lat, origin.lng],
        toCoords: [destination.lat, destination.lng],
        departTime: formatMinutesToHHMM(requestedDepMin),
        arriveTime: formatMinutesToHHMM(requestedDepMin + autoEst.durationMin),
        durationMin: autoEst.durationMin,
        distanceM: directDistM,
        routeName: autoEst.isNight ? "Direct Auto (night fare +25%)" : "Direct Auto-rickshaw",
        stopsCount: 0,
        fare: autoEst.fare,
      },
    ],
    totalMin: autoEst.durationMin,
    totalFare: autoEst.fare,
    transfers: 0,
    walkMeters: 0,
    departTime: formatMinutesToHHMM(requestedDepMin),
    arriveTime: formatMinutesToHHMM(requestedDepMin + autoEst.durationMin),
    tag: "auto",
    warnings: [],
    isNight: autoEst.isNight,
    taxiFare: taxiEst.fare,
    taxiMin: taxiEst.durationMin,
  };
  const doorToDoorTaxi = {
    legs: [
      {
        mode: "taxi",
        from: origin.name,
        to: destination.name,
        fromCoords: [origin.lat, origin.lng],
        toCoords: [destination.lat, destination.lng],
        departTime: formatMinutesToHHMM(requestedDepMin),
        arriveTime: formatMinutesToHHMM(requestedDepMin + taxiEst.durationMin),
        durationMin: taxiEst.durationMin,
        distanceM: directDistM,
        routeName: taxiEst.isNight ? "Direct Taxi (night fare +25%)" : "Direct Taxi",
        stopsCount: 0,
        fare: taxiEst.fare,
      },
    ],
    totalMin: taxiEst.durationMin,
    totalFare: taxiEst.fare,
    transfers: 0,
    walkMeters: 0,
    departTime: formatMinutesToHHMM(requestedDepMin),
    arriveTime: formatMinutesToHHMM(requestedDepMin + taxiEst.durationMin),
    tag: "taxi",
    warnings: [],
    isNight: taxiEst.isNight,
  };

  // Same-neighborhood walk-only journey
  if (directDistM <= cfg.lastMileWalkMaxM) {
    const walkMin = estimateWalkMinutes(directDistM, cfg);
    const walkJourney = {
      legs: [
        {
          mode: "walk",
          from: origin.name,
          to: destination.name,
          fromCoords: [origin.lat, origin.lng],
          toCoords: [destination.lat, destination.lng],
          departTime: formatMinutesToHHMM(requestedDepMin),
          arriveTime: formatMinutesToHHMM(requestedDepMin + walkMin),
          durationMin: walkMin,
          distanceM: directDistM,
          routeName: "Walk",
          stopsCount: 0,
          fare: 0,
        },
      ],
      totalMin: walkMin,
      totalFare: 0,
      transfers: 0,
      walkMeters: directDistM,
      departTime: formatMinutesToHHMM(requestedDepMin),
      arriveTime: formatMinutesToHHMM(requestedDepMin + walkMin),
      tag: "fastest",
      warnings: [],
    };
    return {
      journeys: [walkJourney],
      directAuto: doorToDoorAuto,
      directTaxi: doorToDoorTaxi,
      warnings: [],
    };
  }

  if (!index || index.stops.length === 0) {
    return {
      journeys: [],
      directAuto: doorToDoorAuto,
      directTaxi: doorToDoorTaxi,
      warnings: ["Transit timetable unavailable."],
    };
  }

  let originStops = findNearbyStops(
    origin.lat,
    origin.lng,
    index,
    cfg.nearbyRadiusM,
    cfg.detourFactor,
  );
  const warnings = [];

  if (originStops.length === 0) {
    // Expand search to 5 km so isolated origins still bridge to nearest transit stop
    originStops = findNearbyStops(origin.lat, origin.lng, index, 5000, cfg.detourFactor).slice(
      0,
      3,
    );
  }

  if (originStops.length === 0) {
    return {
      journeys: [],
      directAuto: doorToDoorAuto,
      directTaxi: doorToDoorTaxi,
      warnings: ["No transit stops nearby. Use Auto or Taxi."],
    };
  }

  let effectiveDepMin = requestedDepMin;
  let state = runRaptorCore({
    originStops,
    departureMin: effectiveDepMin,
    dayMask,
    index,
    cfg,
    maxFirstWaitMin: cfg.maxFirstWaitMin,
  });

  // Check if any transit leg (round >= 1) was reached
  const anyTransitReached = () => {
    for (let k = 1; k <= cfg.maxRounds; k += 1) {
      for (let s = 0; s < index.stops.length; s += 1) {
        if (state.arrivals[k][s] < INF) return true;
      }
    }
    return false;
  };

  if (!anyTransitReached()) {
    const nextService = findNextServiceDepartureMin(
      originStops,
      requestedDepMin,
      dayMask,
      index,
      cfg,
    );
    if (nextService) {
      const startLabel = formatMinutesToHHMM(nextService.nextBoardMin);
      warnings.push(`Service starts at ${startLabel}`);
      effectiveDepMin = nextService.leaveAtMin;
      state = runRaptorCore({
        originStops,
        departureMin: effectiveDepMin,
        dayMask,
        index,
        cfg,
        maxFirstWaitMin: cfg.maxFirstWaitMin,
      });
    }
  }

  const profiles = [
    VALUE_OF_TIME_PROFILES.fastest,
    VALUE_OF_TIME_PROFILES.cheapest,
    VALUE_OF_TIME_PROFILES["least-walking"],
  ];

  const journeys = [];
  const seenSignatures = new Set();

  for (const profile of profiles) {
    let bestStop = -1;
    let bestRound = -1;
    let bestScore = INF;

    for (let k = 1; k <= cfg.maxRounds; k += 1) {
      for (let s = 0; s < index.stops.length; s += 1) {
        const arr = state.arrivals[k][s];
        if (arr >= INF) continue;

        const stop = index.stops[s];
        const lastM = Math.round(
          haversineMeters(stop.lat, stop.lng, destination.lat, destination.lng) * cfg.detourFactor,
        );

        let lastMin = 0;
        let lastCost = 0;
        let walkAddM = 0;
        if (lastM <= cfg.lastMileWalkMaxM) {
          lastMin = estimateWalkMinutes(lastM, cfg);
          walkAddM = lastM;
        } else {
          const est = estimateAutoOrTaxi(lastM, cfg, "auto", arr);
          lastMin = est.durationMin;
          lastCost = est.fare;
        }

        const totalMin = Math.max(1, arr + lastMin - effectiveDepMin);
        const totalCost = state.faresSoFar[k][s] + lastCost;
        const score =
          totalMin * profile.valueOfTime + totalCost + walkAddM * profile.walkPenaltyPerM;

        if (score < bestScore) {
          bestScore = score;
          bestStop = s;
          bestRound = k;
        }
      }
    }

    if (bestStop !== -1) {
      const journey = reconstructJourney(
        bestStop,
        bestRound,
        state,
        index,
        origin,
        destination,
        effectiveDepMin,
        profile,
        warnings,
        cfg,
      );
      const sig = journey.legs.map((l) => `${l.mode}:${l.routeName}:${l.from}->${l.to}`).join("|");
      const dominatedByAuto =
        warnings.length === 0 &&
        journey.totalMin >= doorToDoorAuto.totalMin &&
        journey.totalFare >= doorToDoorAuto.totalFare;
      if (!dominatedByAuto && !seenSignatures.has(sig)) {
        seenSignatures.add(sig);
        journeys.push(journey);
      }
    }
  }

  return { journeys, directAuto: doorToDoorAuto, directTaxi: doorToDoorTaxi, warnings };
}
