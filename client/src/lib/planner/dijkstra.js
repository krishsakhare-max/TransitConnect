import { buildTransitGraph, findNodeByQuery, haversineKm } from "./graph.js";
import {
  CROWD_SCORES,
  computeTransitionCost,
  getEdgeFare,
  getEdgeTravelMinutes,
} from "./preferences.js";

function parseClockMinutes(clockStr, fallbackMinutes) {
  if (!clockStr || typeof clockStr !== "string") return fallbackMinutes;
  const [h, m] = clockStr.split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return fallbackMinutes;
  return h * 60 + m;
}

/**
 * Compute wait minutes for the next departure of an edge given current clock Date,
 * respecting firstDeparture, lastDeparture, and headwayMinutes.
 */
function computeWaitMinutes(edge, clockDate) {
  if (edge.mode === "walk") {
    return { waitMinutes: 0, afterHours: false };
  }

  const defaultFirst = edge.mode === "metro" ? 5 * 60 : 5 * 60 + 30;
  const defaultLast = edge.mode === "metro" ? 23 * 60 : 22 * 60 + 30;
  const firstMin = parseClockMinutes(edge.firstDeparture, defaultFirst);
  const lastMin = parseClockMinutes(edge.lastDeparture, defaultLast);
  const headway = Math.max(2, Number(edge.headwayMinutes ?? (edge.mode === "metro" ? 6 : 12)));

  const nowMin = clockDate.getHours() * 60 + clockDate.getMinutes();

  if (nowMin < firstMin) {
    return { waitMinutes: firstMin - nowMin, afterHours: true };
  }
  if (nowMin > lastMin) {
    const minutesUntilNextMorning = 24 * 60 - nowMin + firstMin;
    return { waitMinutes: minutesUntilNextMorning, afterHours: true };
  }

  // Average realistic wait based on headway (roughly half headway, capped at headway)
  const minutesSinceFirst = nowMin - firstMin;
  const mod = minutesSinceFirst % headway;
  const wait = mod === 0 ? 0 : headway - mod;
  return { waitMinutes: Math.min(headway, wait), afterHours: false };
}

function buildLastMileSuggestions(destination, walkingMinutes) {
  const walkMins = Math.max(4, Math.min(18, Math.round(walkingMinutes || 7)));
  const autoMins = Math.max(3, Math.round(walkMins * 0.45));
  const bikeMins = Math.max(3, Math.round(walkMins * 0.55));

  return [
    {
      mode: "walk",
      title: `Walk to ${destination.name}`,
      etaMinutes: walkMins,
      estimatedCost: 0,
      reason: "Zero-cost pedestrian connector from the final transit stop.",
      recommended: walkMins <= 10,
    },
    {
      mode: "auto",
      title: "Metered Auto / E-Rickshaw",
      etaMinutes: autoMins,
      estimatedCost: 30,
      reason: "Best when carrying bags or during afternoon heat / rain.",
      recommended: walkMins > 10,
    },
    {
      mode: "bike",
      title: "Shared Bike / Metro Feeder",
      etaMinutes: bikeMins,
      estimatedCost: 15,
      reason: "Quick hop along dedicated feeder lanes.",
      recommended: false,
    },
  ];
}

function buildCabFallback(origin, destination, nodes = []) {
  const distKm = Math.max(
    1.2,
    Number(haversineKm(origin.lat, origin.lng, destination.lat, destination.lng).toFixed(1)),
  );
  const autoCost = Math.round(30 + distKm * 15);
  const cabCost = Math.round(50 + distKm * 20);
  const etaMinutes = Math.max(6, Math.round(distKm * 3.2));

  const nearestToOrigin = nodes
    .filter((n) => n.id !== origin.id)
    .map((n) => ({
      id: n.id,
      name: n.name,
      kind: n.kind,
      distanceKm: Number(haversineKm(origin.lat, origin.lng, n.lat, n.lng).toFixed(1)),
    }))
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, 2);

  const nearestToDestination = nodes
    .filter((n) => n.id !== destination.id)
    .map((n) => ({
      id: n.id,
      name: n.name,
      kind: n.kind,
      distanceKm: Number(haversineKm(destination.lat, destination.lng, n.lat, n.lng).toFixed(1)),
    }))
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, 2);

  return {
    transitStopId: destination.id,
    transitStopName: destination.name,
    cabDistanceKm: distKm,
    etaMinutes,
    estimatedCost: cabCost,
    autoEstimatedCost: autoCost,
    nearestToOrigin,
    nearestToDestination,
    reason:
      "No direct metro/bus path found between these stops; nearest stations and rickshaw/taxi estimates are shown below.",
  };
}

/**
 * Merge consecutive raw edges that share the same line and mode into a single rider leg:
 * only the boarding stop -> interchange/alighting stop is shown, with stop count & intermediate stops.
 */
function mergeRawLegs(rawEdges, nodeLookup, baseTime, observedCrowd, preWalk, postWalk) {
  const grouped = [];

  for (const edge of rawEdges) {
    const prevGroup = grouped[grouped.length - 1];
    if (prevGroup && prevGroup.mode === edge.mode && prevGroup.line === edge.line) {
      prevGroup.edges.push(edge);
    } else {
      grouped.push({
        mode: edge.mode,
        line: edge.line,
        edges: [edge],
      });
    }
  }

  let clockMs = baseTime.getTime();
  let totalMinutes = 0;
  let totalWalkingMinutes = 0;
  let totalFare = 0;
  let hasAfterHoursWait = false;
  const segments = [];
  const linesUsed = [];
  const interchanges = [];

  if (preWalk && preWalk.minutes > 0) {
    const departAt = new Date(clockMs);
    clockMs += preWalk.minutes * 60 * 1000;
    const arriveAt = new Date(clockMs);
    totalMinutes += preWalk.minutes;
    totalWalkingMinutes += preWalk.minutes;
    segments.push({
      id: "pre-walk",
      from: preWalk.fromLabel,
      to: preWalk.toName,
      mode: "walk",
      line: "Walk to stop",
      departAt,
      arriveAt,
      waitMinutes: 0,
      afterHours: false,
      minutes: preWalk.minutes,
      fare: 0,
      stopCount: 1,
      intermediateStops: [],
      actionLabel: "Walk to boarding stop",
    });
  }

  for (let i = 0; i < grouped.length; i += 1) {
    const group = grouped[i];
    const firstEdge = group.edges[0];
    const lastEdge = group.edges[group.edges.length - 1];
    const fromNode = nodeLookup.get(firstEdge.from);
    const toNode = nodeLookup.get(lastEdge.to);

    const { waitMinutes, afterHours } = computeWaitMinutes(firstEdge, new Date(clockMs));
    if (afterHours) {
      hasAfterHoursWait = true;
    }

    clockMs += waitMinutes * 60 * 1000;
    const departAt = new Date(clockMs);

    let rideMinutes = 0;
    let rawFare = 0;
    const intermediateStops = [];

    for (let j = 0; j < group.edges.length; j += 1) {
      const edge = group.edges[j];
      rideMinutes += getEdgeTravelMinutes(edge, observedCrowd);
      rawFare += getEdgeFare(edge);
      if (j < group.edges.length - 1) {
        const midNode = nodeLookup.get(edge.to);
        if (midNode) {
          intermediateStops.push(midNode.name);
        }
      }
    }

    // Cap single-line metro/bus leg fare realistically instead of summing per-station hops
    const legFare =
      group.mode === "walk"
        ? 0
        : group.mode === "metro"
          ? Math.min(60, Math.max(10, Math.round(10 + rideMinutes * 1.4)))
          : Math.min(50, Math.max(10, Math.round(8 + rideMinutes * 1.0)));

    const finalFare = Math.min(rawFare, legFare);

    clockMs += rideMinutes * 60 * 1000;
    const arriveAt = new Date(clockMs);

    totalMinutes += waitMinutes + rideMinutes;
    if (group.mode === "walk") {
      totalWalkingMinutes += rideMinutes;
    } else {
      if (!linesUsed.includes(group.line)) {
        linesUsed.push(group.line);
      }
    }
    totalFare += finalFare;

    const isLastTransit = i === grouped.length - 1;
    const actionLabel =
      group.mode === "walk"
        ? "Walk transfer"
        : isLastTransit
          ? `Get off at ${toNode?.name ?? lastEdge.to}`
          : `Change at ${toNode?.name ?? lastEdge.to}`;

    segments.push({
      id: `${firstEdge.id}-${lastEdge.id}`,
      from: fromNode?.name ?? firstEdge.from,
      to: toNode?.name ?? lastEdge.to,
      fromNode,
      toNode,
      mode: group.mode,
      line: group.line,
      departAt,
      arriveAt,
      waitMinutes,
      afterHours,
      minutes: rideMinutes,
      fare: finalFare,
      stopCount: group.edges.length,
      intermediateStops,
      actionLabel,
    });

    if (group.mode !== "walk" && !isLastTransit && toNode) {
      const nextGroup = grouped[i + 1];
      if (nextGroup && nextGroup.mode !== "walk" && !interchanges.includes(toNode.name)) {
        interchanges.push(toNode.name);
      }
    }
  }

  if (postWalk && postWalk.minutes > 0) {
    const departAt = new Date(clockMs);
    clockMs += postWalk.minutes * 60 * 1000;
    const arriveAt = new Date(clockMs);
    totalMinutes += postWalk.minutes;
    totalWalkingMinutes += postWalk.minutes;
    segments.push({
      id: "post-walk",
      from: postWalk.fromName,
      to: postWalk.toLabel,
      mode: "walk",
      line: "Walk to destination",
      departAt,
      arriveAt,
      waitMinutes: 0,
      afterHours: false,
      minutes: postWalk.minutes,
      fare: 0,
      stopCount: 1,
      intermediateStops: [],
      actionLabel: "Walk to destination",
    });
  }

  return {
    segments,
    totalMinutes,
    totalWalkingMinutes,
    totalFare,
    linesUsed,
    interchanges,
    hasAfterHoursWait,
  };
}

/**
 * Plan a multimodal journey using Dijkstra over (nodeId, currentLine) states.
 */
export function planTransitJourney({
  originId,
  destinationId,
  nodes = [],
  edges = [],
  alerts = [],
  preference = "fastest",
  observedCrowd = "medium",
  departureAt = new Date(),
  preWalkMinutes = 0,
  preWalkLabel = null,
  postWalkMinutes = 0,
  postWalkLabel = null,
}) {
  const { nodeLookup, adjacency } = buildTransitGraph(nodes, edges);
  const origin = nodeLookup.get(originId) ?? findNodeByQuery(originId, nodes);
  const destination = nodeLookup.get(destinationId) ?? findNodeByQuery(destinationId, nodes);

  if (!origin || !destination) {
    return null;
  }

  const baseTime = departureAt instanceof Date ? departureAt : new Date(departureAt);

  if (origin.id === destination.id) {
    return {
      origin,
      destination,
      generatedAt: baseTime,
      preference,
      observedCrowd,
      segments: [],
      totalMinutes: preWalkMinutes,
      totalWalkingMinutes: preWalkMinutes,
      totalFare: 0,
      transferCount: 0,
      linesUsed: [],
      interchanges: [],
      hasAfterHoursWait: false,
      safetyScore: 95,
      crowdScore: CROWD_SCORES[observedCrowd] ?? 56,
      crowdLevel: observedCrowd,
      routeNodeIds: [origin.id],
      summary: `Already at ${destination.name}`,
      navigationSteps: [`You are already at ${destination.name}.`],
      lastMileSuggestions: buildLastMileSuggestions(destination, 5),
      relevantAlerts: [],
      cabFallback: null,
    };
  }

  // If origin has no outgoing transit edges, bridge to the nearest connected transit stop
  let effectiveOrigin = origin;
  let originBridgeSeg = null;
  if ((adjacency.get(origin.id) ?? []).length === 0) {
    let nearestHub = null;
    let nearestHubDist = Infinity;
    for (const candidate of nodes) {
      if (candidate.id === origin.id) continue;
      if ((adjacency.get(candidate.id) ?? []).length === 0) continue;
      const d = haversineKm(origin.lat, origin.lng, candidate.lat, candidate.lng);
      if (d < nearestHubDist) {
        nearestHubDist = d;
        nearestHub = candidate;
      }
    }
    if (nearestHub) {
      const gapKm = Math.max(0.2, Number(nearestHubDist.toFixed(1)));
      const isWalkable = gapKm <= 1.2;
      const gapMinutes = isWalkable
        ? Math.max(2, Math.round((gapKm / 5) * 60))
        : Math.max(5, Math.round(gapKm * 3.2));
      const gapFare = isWalkable ? 0 : Math.round(30 + gapKm * 15);
      effectiveOrigin = nearestHub;
      originBridgeSeg = {
        fromName: preWalkLabel || origin.name,
        toName: nearestHub.name,
        mode: isWalkable ? "walk" : "auto",
        line: isWalkable ? `Walk (${gapKm} km)` : `Auto / Taxi to ${nearestHub.name} (${gapKm} km)`,
        minutes: gapMinutes,
        fare: gapFare,
      };
    }
  }

  const startKey = `${effectiveOrigin.id}::`;
  const dist = new Map([[startKey, 0]]);
  const prev = new Map();
  const visited = new Set();
  const queue = [{ key: startKey, nodeId: effectiveOrigin.id, line: "", cost: 0 }];

  let bestEndKey = null;
  let bestEndCost = Infinity;

  while (queue.length > 0) {
    queue.sort((a, b) => a.cost - b.cost);
    const current = queue.shift();
    if (!current || visited.has(current.key)) {
      continue;
    }
    visited.add(current.key);

    if (current.nodeId === destination.id) {
      bestEndKey = current.key;
      bestEndCost = current.cost;
      break;
    }

    const outgoing = adjacency.get(current.nodeId) ?? [];
    for (const edge of outgoing) {
      const nextLine = edge.mode === "walk" ? current.line : edge.line;
      const nextKey = `${edge.to}::${nextLine}`;
      if (visited.has(nextKey)) {
        continue;
      }

      const stepCost = computeTransitionCost({
        edge,
        previousLine: current.line,
        preference,
        observedCrowd,
      });
      const candidateCost = current.cost + stepCost;

      if (candidateCost < (dist.get(nextKey) ?? Infinity)) {
        dist.set(nextKey, candidateCost);
        prev.set(nextKey, { prevKey: current.key, edge });
        queue.push({ key: nextKey, nodeId: edge.to, line: nextLine, cost: candidateCost });
      }
    }
  }

  if (!bestEndKey || !Number.isFinite(bestEndCost)) {
    // Find the reachable node from origin that gets geographically closest to destination
    let closestNode = null;
    let closestKey = null;
    let closestDistKm = Infinity;

    for (const [key] of dist.entries()) {
      const [nodeId] = key.split("::");
      if (nodeId === origin.id) continue;
      const candidateNode = nodeLookup.get(nodeId);
      if (!candidateNode) continue;
      const dKm = haversineKm(
        candidateNode.lat,
        candidateNode.lng,
        destination.lat,
        destination.lng,
      );
      if (dKm < closestDistKm) {
        closestDistKm = dKm;
        closestNode = candidateNode;
        closestKey = key;
      }
    }

    if (closestNode && closestKey) {
      const partialEdges = [];
      let pCursor = closestKey;
      while (prev.has(pCursor)) {
        const step = prev.get(pCursor);
        partialEdges.unshift(step.edge);
        pCursor = step.prevKey;
      }

      const gapKm = Math.max(0.2, Number(closestDistKm.toFixed(1)));
      const isWalkable = gapKm <= 1.2;
      const gapMinutes = isWalkable
        ? Math.max(2, Math.round((gapKm / 5) * 60))
        : Math.max(5, Math.round(gapKm * 3.2));
      const gapFare = isWalkable ? 0 : Math.round(30 + gapKm * 15);

      const mergedPartial = mergeRawLegs(
        partialEdges,
        nodeLookup,
        baseTime,
        observedCrowd,
        preWalkMinutes > 0 && preWalkLabel
          ? { minutes: preWalkMinutes, fromLabel: preWalkLabel, toName: origin.name }
          : null,
        null,
      );

      if (originBridgeSeg) {
        const bDepart = new Date(baseTime);
        const bArrive = new Date(bDepart.getTime() + originBridgeSeg.minutes * 60 * 1000);
        mergedPartial.segments.unshift({
          id: `origin-bridge-${origin.id}-${effectiveOrigin.id}`,
          from: originBridgeSeg.fromName,
          to: originBridgeSeg.toName,
          mode: originBridgeSeg.mode,
          line: originBridgeSeg.line,
          departAt: bDepart,
          arriveAt: bArrive,
          waitMinutes: 0,
          afterHours: false,
          minutes: originBridgeSeg.minutes,
          fare: originBridgeSeg.fare,
          stopCount: 1,
          intermediateStops: [],
          actionLabel: `Board at ${originBridgeSeg.toName}`,
        });
        mergedPartial.totalMinutes += originBridgeSeg.minutes;
        mergedPartial.totalFare += originBridgeSeg.fare;
      }

      const lastSeg = mergedPartial.segments[mergedPartial.segments.length - 1];
      const gapDepart = lastSeg ? new Date(lastSeg.arriveAt) : new Date(baseTime);
      const gapArrive = new Date(gapDepart.getTime() + gapMinutes * 60 * 1000);

      mergedPartial.segments.push({
        id: `closest-gap-${closestNode.id}-${destination.id}`,
        from: closestNode.name,
        to: postWalkLabel || destination.name,
        fromNode: closestNode,
        toNode: destination,
        mode: isWalkable ? "walk" : "auto",
        line: isWalkable
          ? `Walk (${gapKm} km)`
          : `Auto / Taxi from ${closestNode.name} (${gapKm} km)`,
        departAt: gapDepart,
        arriveAt: gapArrive,
        waitMinutes: 0,
        afterHours: false,
        minutes: gapMinutes,
        fare: gapFare,
        stopCount: 1,
        intermediateStops: [],
        actionLabel: `Arrive at ${postWalkLabel || destination.name}`,
      });

      const totalMinutes = mergedPartial.totalMinutes + gapMinutes;
      const totalFare = mergedPartial.totalFare + gapFare;
      const transferCount = Math.max(0, mergedPartial.linesUsed.length - 1);
      const routeNodeIds = [origin.id, ...partialEdges.map((e) => e.to), destination.id];

      return {
        origin,
        destination,
        generatedAt: baseTime,
        preference,
        observedCrowd,
        segments: mergedPartial.segments,
        totalMinutes,
        totalWalkingMinutes: mergedPartial.totalWalkingMinutes + (isWalkable ? gapMinutes : 0),
        totalFare,
        transferCount,
        linesUsed: mergedPartial.linesUsed,
        interchanges: mergedPartial.interchanges,
        hasAfterHoursWait: mergedPartial.hasAfterHoursWait,
        nextServiceInfo: null,
        safetyScore: 84,
        crowdScore: CROWD_SCORES[observedCrowd] ?? 56,
        crowdLevel: observedCrowd,
        routeNodeIds,
        summary: `${totalMinutes} min • ₹${totalFare} • Closest stop: ${closestNode.name} (${gapKm} km away)`,
        navigationSteps: mergedPartial.segments.map(
          (seg, idx) => `${idx + 1}. ${seg.line}: ${seg.from} → ${seg.to} (${seg.minutes} min).`,
        ),
        lastMileSuggestions: buildLastMileSuggestions(destination, gapMinutes),
        relevantAlerts: [],
        cabFallback: null,
      };
    }

    return {
      origin,
      destination,
      generatedAt: baseTime,
      preference,
      observedCrowd,
      segments: [],
      totalMinutes: 0,
      totalWalkingMinutes: 0,
      totalFare: 0,
      transferCount: 0,
      linesUsed: [],
      interchanges: [],
      hasAfterHoursWait: false,
      safetyScore: 70,
      crowdScore: CROWD_SCORES[observedCrowd] ?? 56,
      crowdLevel: observedCrowd,
      routeNodeIds: [origin.id, destination.id],
      summary: `No direct transit graph path from ${origin.name} to ${destination.name}`,
      navigationSteps: ["No connected metro/bus path found; see cab fallback."],
      lastMileSuggestions: buildLastMileSuggestions(destination, 8),
      relevantAlerts: [],
      cabFallback: buildCabFallback(origin, destination, nodes),
    };
  }

  const rawEdges = [];
  let cursor = bestEndKey;
  while (prev.has(cursor)) {
    const step = prev.get(cursor);
    rawEdges.unshift(step.edge);
    cursor = step.prevKey;
  }

  const routeNodeIds = [origin.id, ...rawEdges.map((e) => e.to)];

  const merged = mergeRawLegs(
    rawEdges,
    nodeLookup,
    baseTime,
    observedCrowd,
    preWalkMinutes > 0 && preWalkLabel
      ? { minutes: preWalkMinutes, fromLabel: preWalkLabel, toName: origin.name }
      : null,
    postWalkMinutes > 0 && postWalkLabel
      ? { minutes: postWalkMinutes, fromName: destination.name, toLabel: postWalkLabel }
      : null,
  );

  if (originBridgeSeg) {
    const bDepart = new Date(baseTime);
    const bArrive = new Date(bDepart.getTime() + originBridgeSeg.minutes * 60 * 1000);
    merged.segments.unshift({
      id: `origin-bridge-${origin.id}-${effectiveOrigin.id}`,
      from: originBridgeSeg.fromName,
      to: originBridgeSeg.toName,
      mode: originBridgeSeg.mode,
      line: originBridgeSeg.line,
      departAt: bDepart,
      arriveAt: bArrive,
      waitMinutes: 0,
      afterHours: false,
      minutes: originBridgeSeg.minutes,
      fare: originBridgeSeg.fare,
      stopCount: 1,
      intermediateStops: [],
      actionLabel: `Board at ${originBridgeSeg.toName}`,
    });
    merged.totalMinutes += originBridgeSeg.minutes;
    merged.totalFare += originBridgeSeg.fare;
  }

  const transferCount = Math.max(0, merged.linesUsed.length - 1);
  const relevantAlerts = alerts.filter(
    (alert) =>
      alert.affectedNodeIds?.some((id) => routeNodeIds.includes(id)) ||
      alert.affectedLines?.some((line) => merged.linesUsed.includes(line)),
  );

  const alertPenalty = relevantAlerts.reduce(
    (sum, alert) => sum + (alert.severity === "high" ? 7 : alert.severity === "medium" ? 4 : 2),
    0,
  );
  const safetyScore = Math.max(55, Math.min(99, 94 - transferCount * 3 - alertPenalty));

  const navigationSteps = merged.segments.map((seg, idx) => {
    if (seg.mode === "walk") {
      return `${idx + 1}. Walk from ${seg.from} to ${seg.to} (${seg.minutes} min).`;
    }
    return `${idx + 1}. Board ${seg.line} (${seg.mode}) at ${seg.from} → ${seg.actionLabel} (${seg.stopCount} stop${seg.stopCount === 1 ? "" : "s"}, ${seg.minutes} min, ₹${seg.fare}).`;
  });

  const summary = `${merged.totalMinutes} min • ₹${merged.totalFare} • ${transferCount} transfer${transferCount === 1 ? "" : "s"} via ${merged.linesUsed.join(" → ") || "Walk"}`;

  const firstTransitLeg = merged.segments.find((seg) => seg.mode !== "walk") ?? null;
  const nextServiceInfo =
    merged.hasAfterHoursWait && firstTransitLeg
      ? {
          line: firstTransitLeg.line,
          mode: firstTransitLeg.mode,
          stopName: firstTransitLeg.from,
          departAt: firstTransitLeg.departAt,
          waitMinutes: firstTransitLeg.waitMinutes,
          nightFallback: buildCabFallback(origin, destination, nodes),
        }
      : null;

  return {
    origin,
    destination,
    generatedAt: baseTime,
    preference,
    observedCrowd,
    segments: merged.segments,
    totalMinutes: merged.totalMinutes,
    totalWalkingMinutes: merged.totalWalkingMinutes,
    totalFare: merged.totalFare,
    transferCount,
    linesUsed: merged.linesUsed,
    interchanges: merged.interchanges,
    hasAfterHoursWait: merged.hasAfterHoursWait,
    nextServiceInfo,
    safetyScore,
    crowdScore: CROWD_SCORES[observedCrowd] ?? 56,
    crowdLevel: observedCrowd,
    routeNodeIds,
    summary,
    navigationSteps,
    lastMileSuggestions: buildLastMileSuggestions(
      destination,
      Math.max(5, merged.totalWalkingMinutes),
    ),
    relevantAlerts,
    cabFallback: null,
  };
}
