import { transitAlerts, transitEdges, transitNodes } from "./transitData";
import {
  CarpoolMatch,
  CarpoolRequest,
  CrowdLevel,
  JourneyPlan,
  JourneySegment,
  LastMileSuggestion,
  RoutePreference,
  CabFallbackSuggestion,
  TransitAlert,
  TransitEdge,
  TransitMapBounds,
  TransitLocationResolution,
  TransitNode,
  TransitMode,
  TransitArea,
  TransitPlace,
  TransitRouteReference,
} from "./types";

interface PlannerDataset {
  nodes?: TransitNode[];
  edges?: TransitEdge[];
  alerts?: TransitAlert[];
  routeReferences?: TransitRouteReference[];
  areas?: TransitArea[];
  places?: TransitPlace[];
}

const createTransitContext = (dataset: PlannerDataset = {}) => {
  const nodes = dataset.nodes ?? transitNodes;
  const edges = dataset.edges ?? transitEdges;
  const alerts = dataset.alerts ?? transitAlerts;
  const adjacency = new Map<string, TransitEdge[]>();
  const nodeLookup = new Map<string, TransitNode>();

  nodes.forEach((node) => {
    nodeLookup.set(node.id, node);
  });

  edges.forEach((edge) => {
    const bucket = adjacency.get(edge.from) ?? [];
    bucket.push(edge);
    adjacency.set(edge.from, bucket);
  });

  return {
    nodes,
    edges,
    alerts,
    adjacency,
    nodeLookup,
  };
};

const timeFormatter = new Intl.DateTimeFormat("en-IN", {
  hour: "numeric",
  minute: "2-digit",
});

const currencyFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

const crowdScoreMap: Record<CrowdLevel, number> = {
  low: 24,
  medium: 56,
  high: 82,
};

const severityWeight: Record<TransitAlert["severity"], number> = {
  low: 2,
  medium: 5,
  high: 8,
};

const normalize = (value: string) => value.trim().toLowerCase();

const normalizeLoose = (value: string) =>
  normalize(value)
    .replace(/[\u2019']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const normalizeLocationKey = (value: string) =>
  normalizeLoose(value)
    .split(" ")
    .filter((token) => token && !["brts", "amts", "metro", "bus"].includes(token))
    .join(" ");

interface RouteReferenceStopMatch {
  reference: TransitRouteReference;
  stopName: string;
  stopIndex: number;
}

const chunkList = <T,>(values: T[], size: number) => {
  const chunks: T[][] = [];

  for (let index = 0; index < values.length; index += size) {
    chunks.push(values.slice(index, index + size));
  }

  return chunks;
};

const getRouteReferenceMode = (reference: TransitRouteReference): TransitMode =>
  /metro/i.test(reference.line) || /metro/i.test(reference.routeName) ? "metro" : "bus";

const matchesRouteReferenceStop = (node: TransitNode, stopName: string) => {
  const stopKey = normalizeLocationKey(stopName);
  const candidateKeys = new Set(
    [node.name, ...node.aliases].map((value) => normalizeLocationKey(value)),
  );

  return candidateKeys.has(stopKey);
};

const findNearestResolvableStopOnReference = (
  reference: TransitRouteReference,
  stopIndex: number,
  nodes: TransitNode[],
) => {
  for (let offset = 0; offset < reference.stopNames.length; offset += 1) {
    const leftIndex = stopIndex - offset;
    const rightIndex = stopIndex + offset;

    if (leftIndex >= 0) {
      const leftNode = findNodeByQuery(reference.stopNames[leftIndex], nodes);
      if (leftNode) {
        return leftNode;
      }
    }

    if (offset > 0 && rightIndex < reference.stopNames.length) {
      const rightNode = findNodeByQuery(reference.stopNames[rightIndex], nodes);
      if (rightNode) {
        return rightNode;
      }
    }
  }

  return null;
};

const findRouteReferenceStopMatch = (
  query: string,
  routeReferences: TransitRouteReference[],
): RouteReferenceStopMatch | null => {
  const locationQuery = normalizeLocationKey(query);

  for (const reference of routeReferences) {
    const stopIndex = reference.stopNames.findIndex(
      (stopName) => normalizeLocationKey(stopName) === locationQuery,
    );

    if (stopIndex >= 0) {
      return {
        reference,
        stopName: reference.stopNames[stopIndex],
        stopIndex,
      };
    }
  }

  return null;
};

const findAreaByQuery = (query: string, areas: TransitArea[] = []) => {
  const normalizedQuery = normalizeLocationKey(query);

  return (
    areas.find((area) => normalizeLocationKey(area.name) === normalizedQuery) ??
    areas.find((area) => area.aliases.some((alias) => normalizeLocationKey(alias) === normalizedQuery))
  );
};

const findPlaceByQuery = (query: string, places: TransitPlace[] = []) => {
  const normalizedQuery = normalizeLocationKey(query);

  return (
    places.find((place) => normalizeLocationKey(place.name) === normalizedQuery) ??
    places.find((place) => place.aliases.some((alias) => normalizeLocationKey(alias) === normalizedQuery))
  );
};

const clamp = (value: number, minimum: number, maximum: number) =>
  Math.min(Math.max(value, minimum), maximum);

const parseClockOnDay = (clock: string, reference: Date): Date => {
  const [hours, minutes] = clock.split(":").map(Number);
  const copy = new Date(reference);
  copy.setHours(hours, minutes, 0, 0);
  return copy;
};

const minutesBetween = (from: Date, to: Date) =>
  Math.max(0, Math.round((to.getTime() - from.getTime()) / 60000));

const differenceInMinutes = (from: Date, to: Date) =>
  Math.abs(Math.round((to.getTime() - from.getTime()) / 60000));

const haversineDistanceKm = (from: TransitNode, to: TransitNode) => {
  const toRadians = (value: number) => (value * Math.PI) / 180;
  const earthRadiusKm = 6371;
  const deltaLat = toRadians(to.lat - from.lat);
  const deltaLng = toRadians(to.lng - from.lng);
  const lat1 = toRadians(from.lat);
  const lat2 = toRadians(to.lat);
  const a =
    Math.sin(deltaLat / 2) * Math.sin(deltaLat / 2) +
    Math.sin(deltaLng / 2) * Math.sin(deltaLng / 2) * Math.cos(lat1) * Math.cos(lat2);
  return earthRadiusKm * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

const distanceBetweenPointAndNodeKm = (
  lat: number,
  lng: number,
  node: TransitNode,
) => {
  const toRadians = (value: number) => (value * Math.PI) / 180;
  const earthRadiusKm = 6371;
  const deltaLat = toRadians(node.lat - lat);
  const deltaLng = toRadians(node.lng - lng);
  const lat1 = toRadians(lat);
  const lat2 = toRadians(node.lat);
  const a =
    Math.sin(deltaLat / 2) * Math.sin(deltaLat / 2) +
    Math.sin(deltaLng / 2) * Math.sin(deltaLng / 2) * Math.cos(lat1) * Math.cos(lat2);
  return earthRadiusKm * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

const estimateWalkingMinutesFromDistance = (distanceKm: number) =>
  clamp(Math.round(Math.max(distanceKm, 0.1) * 12), 1, 90);

const buildCabFallback = (
  routeNodes: TransitNode[],
  destination: TransitNode,
  preferredTransitStop?: TransitNode | null,
): CabFallbackSuggestion | null => {
  const candidateNodes = routeNodes.filter((node) => node.id !== destination.id);

  const transitStop =
    preferredTransitStop ??
    (candidateNodes.length > 0
      ? candidateNodes.reduce((closest, node) => {
          const currentDistance = haversineDistanceKm(node, destination);
          const closestDistance = haversineDistanceKm(closest, destination);
          return currentDistance < closestDistance ? node : closest;
        }, candidateNodes[0])
      : null);

  if (!transitStop) {
    return null;
  }

  const cabDistanceKm = Math.max(
    0.8,
    Number(haversineDistanceKm(transitStop, destination).toFixed(1)),
  );
  const etaMinutes = clamp(Math.round(cabDistanceKm * 5.5 + 6), 6, 35);
  const estimatedCost = clamp(Math.round(cabDistanceKm * 22 + 35), 45, 320);

  return {
    transitStopId: transitStop.id,
    transitStopName: transitStop.name,
    cabDistanceKm,
    etaMinutes,
    estimatedCost,
    reason:
      "This is the closest practical transit stop before the trip becomes too long, so a cab keeps the rest of the journey reasonable.",
  };
};

const estimateFallbackLeg = (
  from: TransitNode,
  to: TransitNode,
  preference: RoutePreference,
) => {
  const distanceKm = Math.max(0.8, Number(haversineDistanceKm(from, to).toFixed(1)));

  if (preference === "fastest") {
    const etaMinutes = clamp(Math.round(distanceKm * 5.5 + 6), 6, 35);
    const estimatedCost = clamp(Math.round(distanceKm * 22 + 35), 45, 320);

    return {
      mode: "cab" as const,
      label: "cab",
      etaMinutes,
      estimatedCost,
      reason:
        "Fastest fallback when no direct transit route exists between the selected points.",
    };
  }

  if (preference === "least_walking") {
    const etaMinutes = clamp(Math.round(distanceKm * 7.2 + 5), 8, 55);
    const estimatedCost = clamp(Math.round(distanceKm * 14 + 18), 25, 180);

    return {
      mode: "bike" as const,
      label: "bike/rickshaw",
      etaMinutes,
      estimatedCost,
      reason:
        "Least-walking fallback when the network is disconnected, so a bike/rickshaw finishes the trip from the nearest stop.",
    };
  }

  const etaMinutes = clamp(Math.round(distanceKm * 14.5), 10, 120);

  return {
    mode: "walk" as const,
    label: "walking",
    etaMinutes,
    estimatedCost: 0,
    reason:
      "Cheapest fallback when the network is disconnected, so the final stretch is done on foot from the nearest stop.",
  };
};

const buildDisconnectedRoutePlan = (
  origin: TransitNode,
  destination: TransitNode,
  departureTime: Date,
  preference: RoutePreference,
  observedCrowd: CrowdLevel,
  transitStop: TransitNode,
  transitSegments: JourneySegment[],
  nodes: TransitNode[],
  alerts: TransitAlert[],
): JourneyPlan => {
  const fallbackLeg = estimateFallbackLeg(transitStop, destination, preference);

  const navigationSteps = [
    `1. No direct transit route was found between ${origin.name} and ${destination.name}.`,
    transitSegments.length > 0
      ? `2. Take public transport as close as possible to ${destination.name}, ending at ${transitStop.name}.`
      : `2. Start from the nearest usable stop, ${transitStop.name}.`,
    `3. From ${transitStop.name}, take ${fallbackLeg.label} to ${destination.name} in about ${formatMinutes(fallbackLeg.etaMinutes)}. Estimated ${fallbackLeg.label} fare: ${formatCurrency(fallbackLeg.estimatedCost)}. ${fallbackLeg.reason}`,
    `4. Reach ${destination.name}.`,
  ];

  const routeNodeIds = Array.from(
    new Set([
      origin.id,
      ...transitSegments.flatMap((segment) => [segment.from.id, segment.to.id]),
      transitStop.id,
      destination.id,
    ]),
  );
  const routeNodes = routeNodeIds
    .map((nodeId) => nodes.find((node) => node.id === nodeId))
    .filter((node): node is TransitNode => Boolean(node));
  const relevantAlerts = getRelevantAlerts(routeNodeIds, [], alerts);
  const routeCrowdLevel = observedCrowd;
  const safetyScore = buildSafetyScore(routeNodes, departureTime, routeCrowdLevel, relevantAlerts);
  return {
    origin,
    destination,
    generatedAt: departureTime,
    preference,
    observedCrowd,
    segments: transitSegments,
    totalMinutes:
      transitSegments.reduce(
        (sum, segment) => sum + segment.edge.travelMinutes + segment.waitMinutes,
        0,
      ) + fallbackLeg.etaMinutes,
    totalWalkingMinutes:
      transitSegments
        .filter((segment) => segment.edge.mode === "walk")
        .reduce((sum, segment) => sum + segment.edge.travelMinutes, 0) +
      (fallbackLeg.mode === "walk" ? fallbackLeg.etaMinutes : 0),
    totalFare: fallbackLeg.estimatedCost,
    transferCount: 0,
    linesUsed: Array.from(new Set(transitSegments.map((segment) => segment.edge.line))),
    interchanges: [],
    firstBoardingStop: transitSegments[0]?.from.name ?? origin.name,
    firstBoardingMode: transitSegments[0]?.edge.mode ?? null,
    nextDepartureLabel: "No direct transit route found",
    reliabilityScore: 0,
    crowdScore: crowdScoreMap[observedCrowd],
    routeCrowdLevel,
    safetyScore,
    routeNodeIds,
    navigationSteps,
    lastMileSuggestions: buildLastMileSuggestions(
      destination,
      transitSegments
        .filter((segment) => segment.edge.mode === "walk")
        .reduce((sum, segment) => sum + segment.edge.travelMinutes, 0) +
        (fallbackLeg.mode === "walk" ? fallbackLeg.etaMinutes : 0),
      routeCrowdLevel,
      preference,
    ),
    relevantAlerts,
    cabFallback:
      fallbackLeg.mode === "cab"
        ? {
            transitStopId: transitStop.id,
            transitStopName: transitStop.name,
            cabDistanceKm: Math.max(
              0.8,
              Number(haversineDistanceKm(transitStop, destination).toFixed(1)),
            ),
            etaMinutes: fallbackLeg.etaMinutes,
            estimatedCost: fallbackLeg.estimatedCost,
            reason: fallbackLeg.reason,
          }
        : null,
  };
};

const createStateKey = (nodeId: string, currentLine: string | null) =>
  `${nodeId}::${currentLine ?? "none"}`;

const scoreToCrowdLevel = (score: number): CrowdLevel => {
  if (score < 40) {
    return "low";
  }

  if (score < 70) {
    return "medium";
  }

  return "high";
};

const estimateEdgeFare = (edge: TransitEdge) => {
  if (edge.mode === "walk") {
    return 0;
  }

  if (edge.mode === "metro") {
    return clamp(Math.round(edge.travelMinutes * 1.8), 18, 42);
  }

  if (edge.line.startsWith("KIA")) {
    return clamp(Math.round(edge.travelMinutes * 2.8), 90, 130);
  }

  return clamp(Math.round(edge.travelMinutes * 0.65), 12, 36);
};

const estimateTransitGroupFare = (
  mode: TransitEdge["mode"],
  line: string,
  travelMinutes: number,
) => {
  if (mode === "walk") {
    return 0;
  }

  if (line.startsWith("KIA")) {
    return clamp(Math.round(travelMinutes * 2.8), 90, 130);
  }

  if (mode === "metro") {
    return clamp(Math.round(travelMinutes * 1.8), 18, 42);
  }

  return clamp(Math.round(travelMinutes * 0.65), 12, 36);
};

const estimateEdgeCrowdScore = (
  edge: TransitEdge,
  from: TransitNode,
  to: TransitNode,
) => {
  const demandBase = (from.demandScore + to.demandScore) / 2;
  const modeAdjustment = edge.mode === "bus" ? 6 : edge.mode === "metro" ? -3 : -10;
  const frequencyAdjustment =
    edge.headwayMinutes >= 15 ? 7 : edge.headwayMinutes >= 10 ? 4 : 1;
  const reliabilityAdjustment = Math.round((1 - edge.reliability) * 32);

  return clamp(
    Math.round(demandBase + modeAdjustment + frequencyAdjustment + reliabilityAdjustment),
    18,
    96,
  );
};

const estimateNodeSafety = (node: TransitNode) => {
  const kindAdjustment: Record<TransitNode["kind"], number> = {
    metro: 6,
    bus: -4,
    interchange: -6,
    place: 2,
  };
  const zoneAdjustment = node.zone.includes("Airport")
    ? 6
    : node.zone.includes("CBD")
      ? -2
      : node.zone.includes("Outer East") || node.zone.includes("South Corridor")
        ? -3
        : 1;

  return clamp(
    Math.round(86 - node.demandScore * 0.24 + kindAdjustment[node.kind] + zoneAdjustment),
    42,
    92,
  );
};

const getTraversalWeight = (
  currentLine: string | null,
  edge: TransitEdge,
  preference: RoutePreference,
) => {
  const stayingOnSameLine = currentLine === edge.line;
  const waitPenalty =
    edge.mode === "walk" || stayingOnSameLine
      ? 0
      : Math.max(2, edge.headwayMinutes / 2);
  const transferPenalty = currentLine && currentLine !== edge.line ? 3 : 0;
  const baseTime = edge.travelMinutes + waitPenalty + transferPenalty;
  const estimatedFare = estimateEdgeFare(edge);
  const walkingPenalty = edge.mode === "walk" ? edge.travelMinutes : 0;

  if (preference === "cheapest") {
    return estimatedFare * 3 + baseTime * 0.4 + walkingPenalty * 0.8;
  }

  if (preference === "least_walking") {
    return baseTime + walkingPenalty * 8 + estimatedFare * 0.25;
  }

  return baseTime + estimatedFare * 0.15 + walkingPenalty * 0.4;
};

const getRelevantAlerts = (
  routeNodeIds: string[],
  linesUsed: string[],
  alerts: TransitAlert[] = transitAlerts,
) => {
  const nodeIdSet = new Set(routeNodeIds);
  const lineSet = new Set(linesUsed);

  return [...alerts]
    .filter(
      (alert) =>
        alert.affectedNodeIds.some((nodeId) => nodeIdSet.has(nodeId)) ||
        alert.affectedLines.some((line) => lineSet.has(line)),
    )
    .sort((left, right) => {
      const rightScore = severityWeight[right.severity] * 10 + right.delayMinutes;
      const leftScore = severityWeight[left.severity] * 10 + left.delayMinutes;
      return rightScore - leftScore;
    });
};

const buildNavigationSteps = (
  segments: JourneySegment[],
  destination: TransitNode,
): string[] => {
  const grouped: Array<{
    line: string;
    mode: TransitEdge["mode"];
    from: TransitNode;
    to: TransitNode;
    waitMinutes: number;
    travelMinutes: number;
  }> = [];

  segments.forEach((segment) => {
    const previousGroup = grouped[grouped.length - 1];

    if (
      previousGroup &&
      previousGroup.line === segment.edge.line &&
      previousGroup.mode === segment.edge.mode
    ) {
      previousGroup.to = segment.to;
      previousGroup.travelMinutes += segment.edge.travelMinutes;
      previousGroup.waitMinutes += segment.waitMinutes;
      return;
    }

    grouped.push({
      line: segment.edge.line,
      mode: segment.edge.mode,
      from: segment.from,
      to: segment.to,
      waitMinutes: segment.waitMinutes,
      travelMinutes: segment.edge.travelMinutes,
    });
  });

  const steps = grouped.map((group, index) => {
    if (group.mode === "walk") {
      return `${index + 1}. Walk from ${group.from.name} to ${group.to.name} in about ${formatMinutes(group.travelMinutes)}.`;
    }

    const waitText =
      group.waitMinutes > 0 ? ` after about ${formatMinutes(group.waitMinutes)} wait` : "";

    return `${index + 1}. Take ${group.line} from ${group.from.name}${waitText} and continue to ${group.to.name} in about ${formatMinutes(group.travelMinutes)}.`;
  });

  steps.push(`${steps.length + 1}. Reach ${destination.name}.`);

  return steps;
};

const buildLastMileSuggestions = (
  destination: TransitNode,
  totalWalkingMinutes: number,
  routeCrowdLevel: CrowdLevel,
  preference: RoutePreference,
): LastMileSuggestion[] => {
  const baselineWalk = clamp(
    totalWalkingMinutes > 0 ? totalWalkingMinutes : destination.kind === "place" ? 11 : 7,
    5,
    24,
  );
  const autoEta = clamp(
    Math.round(baselineWalk * 0.55 + (destination.zone.includes("Airport") ? 10 : 5)),
    6,
    28,
  );
  const bikeEta = clamp(Math.round(baselineWalk * 0.7 + 2), 5, 18);

  const suggestions: LastMileSuggestion[] = [
    {
      mode: "walk",
      title: `Walk to ${destination.name}`,
      etaMinutes: baselineWalk,
      estimatedCost: 0,
      reason:
        baselineWalk <= 12
          ? "Best zero-cost option when the final stop is already close."
          : "Works if you are okay with a longer but free last-mile stretch.",
      recommended: preference === "cheapest" && baselineWalk <= 15,
    },
    {
      mode: "auto",
      title: `Auto from the final stop`,
      etaMinutes: autoEta,
      estimatedCost: clamp(autoEta * 8 + 18, 40, 240),
      reason:
        destination.zone.includes("Airport") || routeCrowdLevel === "high"
          ? "Cuts down transfer friction when the corridor is busy."
          : "Useful for fast doorstep access from the final transit node.",
      recommended:
        preference === "fastest" ||
        destination.zone.includes("Airport") ||
        routeCrowdLevel === "high",
    },
    {
      mode: "bike",
      title: `Bike the last mile`,
      etaMinutes: bikeEta,
      estimatedCost: clamp(bikeEta * 5 + 14, 25, 110),
      reason:
        destination.zone.includes("Outer East") || destination.zone.includes("South")
          ? "A flexible option for sprawling office and residential corridors."
          : "Balances speed and cost better than a full auto trip.",
      recommended: preference === "least_walking" ? false : bikeEta <= 14,
    },
  ];

  if (!suggestions.some((suggestion) => suggestion.recommended)) {
    suggestions[1].recommended = true;
  }

  return suggestions;
};

const buildSafetyScore = (
  routeNodes: TransitNode[],
  generatedAt: Date,
  routeCrowdLevel: CrowdLevel,
  relevantAlerts: TransitAlert[],
) => {
  const averageNodeSafety =
    routeNodes.reduce((sum, node) => sum + estimateNodeSafety(node), 0) / routeNodes.length;
  const hour = generatedAt.getHours();
  const timePenalty = hour >= 22 || hour < 5 ? 20 : hour >= 20 ? 11 : hour >= 18 ? 5 : 0;
  const crowdPenalty = routeCrowdLevel === "high" ? 15 : routeCrowdLevel === "medium" ? 8 : 3;
  const alertPenalty = Math.min(
    18,
    relevantAlerts.reduce((sum, alert) => sum + severityWeight[alert.severity], 0),
  );

  return clamp(
    Math.round(averageNodeSafety - timePenalty - crowdPenalty - alertPenalty),
    24,
    96,
  );
};

interface RouteReferencePlanMatch {
  reference: TransitRouteReference;
  orderedStopNames: string[];
  routeNodes: TransitNode[];
}

const buildRouteReferencePlan = (
  origin: TransitNode,
  destination: TransitNode,
  departureTime: Date,
  preference: RoutePreference,
  observedCrowd: CrowdLevel,
  routeReferences: TransitRouteReference[] = [],
  nodes: TransitNode[] = transitNodes,
  alerts: TransitAlert[] = transitAlerts,
): JourneyPlan | null => {
  const candidates: Array<RouteReferencePlanMatch & { score: number }> = [];

  routeReferences.forEach((reference) => {
    const originIndex = reference.stopNames.findIndex((stopName) =>
      matchesRouteReferenceStop(origin, stopName),
    );
    const destinationIndex = reference.stopNames.findIndex((stopName) =>
      matchesRouteReferenceStop(destination, stopName),
    );

    if (originIndex < 0 || destinationIndex < 0) {
      return;
    }

    const spanStart = Math.min(originIndex, destinationIndex);
    const spanEnd = Math.max(originIndex, destinationIndex);
    const orderedStopNames =
      originIndex <= destinationIndex
        ? reference.stopNames.slice(spanStart, spanEnd + 1)
        : reference.stopNames.slice(spanStart, spanEnd + 1).reverse();

    const resolvedStops: TransitNode[] = [];
    orderedStopNames.forEach((stopName) => {
      const node = findNodeByQuery(stopName, nodes);

      if (!node) {
        return;
      }

      const lastResolvedStop = resolvedStops[resolvedStops.length - 1];
      if (!lastResolvedStop || lastResolvedStop.id !== node.id) {
        resolvedStops.push(node);
      }
    });

    if (resolvedStops.length === 0) {
      return;
    }

    candidates.push({
      reference,
      orderedStopNames,
      routeNodes: resolvedStops,
      score: spanEnd - spanStart - resolvedStops.length / 100,
    });
  });

  const bestCandidate =
    candidates.sort((left, right) => left.score - right.score)[0] ?? null;

  if (!bestCandidate) {
    return null;
  }

  const { reference } = bestCandidate;
  const routeMode = getRouteReferenceMode(reference);
  const routeNodes = [origin, ...bestCandidate.routeNodes, destination].filter((node, index, list) => {
    const previous = list[index - 1];
    return !previous || previous.id !== node.id;
  });

  const fallbackNodes: TransitNode[] = [origin, destination];
  const effectiveRouteNodes = routeNodes.length >= 2 ? routeNodes : fallbackNodes;

  if (effectiveRouteNodes.length < 2) {
    return null;
  }

  const segments: JourneySegment[] = [];
  let timeline = new Date(departureTime);

  effectiveRouteNodes.forEach((from, index) => {
    const to = effectiveRouteNodes[index + 1];

    if (!to) {
      return;
    }

    const travelMinutes = Math.max(
      2,
      Math.round(haversineDistanceKm(from, to) * (routeMode === "metro" ? 4.1 : 4.8) + 1),
    );
    const edge: TransitEdge = {
      id: `reference-${reference.line}-${from.id}-${to.id}-${index}`,
      from: from.id,
      to: to.id,
      mode: routeMode,
      line: reference.line,
      travelMinutes,
      headwayMinutes: reference.headwayMinutes,
      firstDeparture: reference.firstDeparture,
      lastDeparture: reference.lastDeparture,
      reliability: 0.9,
    };
    const departure =
      index === 0 ? getNextDeparture(edge, timeline) : new Date(timeline);
    const waitMinutes = index === 0 ? minutesBetween(timeline, departure) : 0;
    const arrival = new Date(departure);
    arrival.setMinutes(arrival.getMinutes() + travelMinutes);
    timeline = arrival;
    const crowdScore = estimateEdgeCrowdScore(edge, from, to);

    segments.push({
      edge,
      from,
      to,
      departureTime: departure,
      arrivalTime: arrival,
      waitMinutes,
      cumulativeMinutes: minutesBetween(departureTime, arrival),
      estimatedFare: 0,
      crowdScore,
      crowdLevel: scoreToCrowdLevel(crowdScore),
    });
  });

  if (segments.length === 0) {
    return null;
  }

  const fareGroups: Array<{
    mode: TransitEdge["mode"];
    line: string;
    endIndex: number;
    travelMinutes: number;
  }> = [];

  segments.forEach((segment, index) => {
    const previousGroup = fareGroups[fareGroups.length - 1];
    const sameGroup =
      previousGroup &&
      previousGroup.mode === segment.edge.mode &&
      previousGroup.line === segment.edge.line;

    if (sameGroup) {
      previousGroup.endIndex = index;
      previousGroup.travelMinutes += segment.edge.travelMinutes;
      return;
    }

    fareGroups.push({
      mode: segment.edge.mode,
      line: segment.edge.line,
      endIndex: index,
      travelMinutes: segment.edge.travelMinutes,
    });
  });

  fareGroups.forEach((group) => {
    const groupFare = estimateTransitGroupFare(group.mode, group.line, group.travelMinutes);

    if (segments[group.endIndex]) {
      segments[group.endIndex].estimatedFare = groupFare;
    }
  });

  const transitSegments = segments.filter((segment) => segment.edge.mode !== "walk");
  const routeNodeIds = Array.from(new Set(routeNodes.map((node) => node.id)));
  const routeCrowdLevel = scoreToCrowdLevel(
    clamp(
      Math.round(
        transitSegments.reduce(
          (sum, segment) => sum + segment.crowdScore * Math.max(segment.edge.travelMinutes, 1),
          0,
        ) /
          transitSegments.reduce(
            (sum, segment) => sum + Math.max(segment.edge.travelMinutes, 1),
            0,
          ),
      ),
      18,
      96,
    ),
  );
  const relevantAlerts = getRelevantAlerts(routeNodeIds, [reference.line], alerts);
  const totalWalkingMinutes = segments
    .filter((segment) => segment.edge.mode === "walk")
    .reduce((sum, segment) => sum + segment.edge.travelMinutes, 0);
  const totalFare = segments.reduce((sum, segment) => sum + segment.estimatedFare, 0);
  const totalMinutes = segments.reduce(
    (sum, segment) => sum + segment.edge.travelMinutes + segment.waitMinutes,
    0,
  );
  const lineLabel = `${reference.routeName} (${reference.line})`;
  const betweenStops = bestCandidate.orderedStopNames.slice(1, -1);
  const navigationSteps = [
    `1. Board ${lineLabel} from ${origin.name}.`,
    ...chunkList(betweenStops, 8).map(
      (chunk, index) =>
        `${index + 2}. Continue via ${chunk.join(", ")}.`,
    ),
    `${chunkList(betweenStops, 8).length + 2}. Alight at ${destination.name}.`,
  ];
  const nextDepartureLabel =
    reference.headwayMinutes > 180
      ? `service window ${reference.firstDeparture} - ${reference.lastDeparture}`
      : `every ${reference.headwayMinutes} min`;
  const routeNodesForSafety = routeNodes.length > 0 ? routeNodes : [origin, destination];

  return {
    origin,
    destination,
    generatedAt: departureTime,
    preference,
    observedCrowd,
    segments,
    totalMinutes,
    totalWalkingMinutes,
    totalFare,
    transferCount: 0,
    linesUsed: [reference.line],
    interchanges: [],
    firstBoardingStop: origin.name,
    firstBoardingMode: routeMode,
    nextDepartureLabel,
    reliabilityScore: 0.9,
    crowdScore: crowdScoreMap[observedCrowd],
    routeCrowdLevel,
    safetyScore: buildSafetyScore(routeNodesForSafety, departureTime, routeCrowdLevel, relevantAlerts),
    routeNodeIds,
    navigationSteps,
    lastMileSuggestions: buildLastMileSuggestions(
      destination,
      totalWalkingMinutes,
      routeCrowdLevel,
      preference,
    ),
    relevantAlerts,
    cabFallback: null,
  };
};

export const formatClock = (value: Date) => timeFormatter.format(value);

export const formatMinutes = (minutes: number) => {
  if (minutes < 60) {
    return `${minutes} min`;
  }

  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;

  if (remainder === 0) {
    return `${hours} hr`;
  }

  return `${hours} hr ${remainder} min`;
};

export const formatCurrency = (value: number) => currencyFormatter.format(value);

export const getCrowdLevelLabel = (level: CrowdLevel) => {
  if (level === "low") {
    return "Low";
  }

  if (level === "medium") {
    return "Medium";
  }

  return "High";
};

export const findNodeByQuery = (query: string, nodes: TransitNode[] = transitNodes) => {
  const normalizedQuery = normalize(query);
  const looseQuery = normalizeLoose(query);
  const locationQuery = normalizeLocationKey(query);

  return (
    nodes.find((node) => normalize(node.name) === normalizedQuery) ??
    nodes.find((node) => normalizeLoose(node.name) === looseQuery) ??
    nodes.find((node) => normalizeLocationKey(node.name) === locationQuery) ??
    nodes.find((node) => node.aliases.some((alias) => normalize(alias) === normalizedQuery)) ??
    nodes.find((node) => node.aliases.some((alias) => normalizeLoose(alias) === looseQuery)) ??
    nodes.find((node) => node.aliases.some((alias) => normalizeLocationKey(alias) === locationQuery))
  );
};

const getEnvValue = (key: string) => {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  return env?.[key];
};

const buildGeocodeQuery = (query: string, cityLabel?: string) => {
  const normalizedQuery = normalizeLoose(query);
  const normalizedCity = cityLabel ? normalizeLoose(cityLabel) : "";

  if (!cityLabel || normalizedQuery.includes(normalizedCity)) {
    return query.trim();
  }

  return `${query.trim()}, ${cityLabel}, India`;
};

const buildGoogleLocationBias = (bounds?: TransitMapBounds) => {
  if (!bounds) {
    return undefined;
  }

  return {
    rectangle: {
      low: {
        latitude: bounds.minLat,
        longitude: bounds.minLng,
      },
      high: {
        latitude: bounds.maxLat,
        longitude: bounds.maxLng,
      },
    },
  };
};

interface ResolvedGeoLocation {
  lat: number;
  lng: number;
  formattedAddress: string;
  provider: "google" | "nominatim";
  placeName?: string;
  googleMapsUri?: string;
}

const searchWithGoogleMaps = async (
  query: string,
  cityLabel?: string,
  bounds?: TransitMapBounds,
): Promise<ResolvedGeoLocation | null> => {
  const apiKey = getEnvValue("VITE_GOOGLE_MAPS_API_KEY")?.trim();

  if (!apiKey) {
    return null;
  }

  const textQuery = buildGeocodeQuery(query, cityLabel);
  const response = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": apiKey,
      "X-Goog-FieldMask":
        "places.displayName,places.formattedAddress,places.location,places.googleMapsUri",
    },
    body: JSON.stringify({
      textQuery,
      languageCode: "en",
      regionCode: "IN",
      includedRegionCodes: ["IN"],
      includeQueryPredictions: true,
      includePureServiceAreaBusinesses: true,
      locationBias: buildGoogleLocationBias(bounds),
    }),
  });

  if (!response.ok) {
    return null;
  }

  const payload = (await response.json()) as {
    places?: Array<{
      displayName?: { text?: string };
      formattedAddress?: string;
      location?: { latitude?: number; longitude?: number };
      googleMapsUri?: string;
    }>;
  };

  const place = payload.places?.[0];
  if (!place) {
    return null;
  }

  const location = place?.location;

  if (location?.latitude == null || location.longitude == null) {
    return null;
  }

  return {
    lat: location.latitude,
    lng: location.longitude,
    formattedAddress: place.formattedAddress ?? textQuery,
    googleMapsUri: place.googleMapsUri,
    placeName: place.displayName?.text,
    provider: "google" as const,
  };
};

const geocodeWithGoogleMaps = async (
  query: string,
  cityLabel?: string,
): Promise<ResolvedGeoLocation | null> => {
  const apiKey = getEnvValue("VITE_GOOGLE_MAPS_API_KEY")?.trim();

  if (!apiKey) {
    return null;
  }

  const address = buildGeocodeQuery(query, cityLabel);
  const response = await fetch(
    `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(
      address,
    )}&key=${encodeURIComponent(apiKey)}&region=in&language=en`,
  );

  if (!response.ok) {
    return null;
  }

  const payload = (await response.json()) as {
    status?: string;
    results?: Array<{
      formatted_address?: string;
      geometry?: { location?: { lat?: number; lng?: number } };
    }>;
  };

  if (payload.status !== "OK") {
    return null;
  }

  const result = payload.results?.[0];
  const location = result?.geometry?.location;

  if (location?.lat == null || location.lng == null) {
    return null;
  }

  return {
    lat: location.lat,
    lng: location.lng,
    formattedAddress: result?.formatted_address ?? address,
    provider: "google",
  };
};

const geocodeWithNominatim = async (query: string, cityLabel?: string) => {
  const address = buildGeocodeQuery(query, cityLabel);
  const response = await fetch(
    `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=in&q=${encodeURIComponent(
      address,
    )}`,
    {
      headers: {
        Accept: "application/json",
      },
    },
  );

  if (!response.ok) {
    return null;
  }

  const payload = (await response.json()) as Array<{
    display_name?: string;
    lat?: string;
    lon?: string;
  }>;

  const result = payload[0];

  if (!result?.lat || !result.lon) {
    return null;
  }

  return {
    lat: Number(result.lat),
    lng: Number(result.lon),
    formattedAddress: result.display_name ?? address,
    provider: "nominatim" as const,
  };
};

const findNearestTransitNode = (
  lat: number,
  lng: number,
  nodes: TransitNode[] = transitNodes,
) =>
  nodes.reduce<TransitNode | null>((bestNode, node) => {
    if (!bestNode) {
      return node;
    }

    const currentDistance = distanceBetweenPointAndNodeKm(lat, lng, node);
    const bestDistance = distanceBetweenPointAndNodeKm(lat, lng, bestNode);

    return currentDistance < bestDistance ? node : bestNode;
  }, null);

export const resolveTransitLocation = async (
  query: string,
  nodes: TransitNode[] = transitNodes,
  routeReferences: TransitRouteReference[] = [],
  areas: TransitArea[] = [],
  places: TransitPlace[] = [],
  cityLabel?: string,
  bounds?: TransitMapBounds,
): Promise<TransitLocationResolution | null> => {
  const trimmedQuery = query.trim();

  if (!trimmedQuery) {
    return null;
  }

  const exactNode = findNodeByQuery(trimmedQuery, nodes);
  if (exactNode) {
    const isExactName = normalize(exactNode.name) === normalize(trimmedQuery);

    return {
      input: trimmedQuery,
      matchedNode: exactNode,
      matchType: isExactName ? "exact" : "alias",
      matchedLabel: exactNode.name,
    };
  }

  const routeReferenceMatch = findRouteReferenceStopMatch(trimmedQuery, routeReferences);
  if (routeReferenceMatch) {
    const matchedNode = findNearestResolvableStopOnReference(
      routeReferenceMatch.reference,
      routeReferenceMatch.stopIndex,
      nodes,
    );

    if (matchedNode) {
      return {
        input: trimmedQuery,
        matchedNode,
        matchType: "alias",
        matchedLabel: routeReferenceMatch.stopName,
      };
    }
  }

  const areaMatch = findAreaByQuery(trimmedQuery, areas);
  if (areaMatch) {
    const matchedNode = nodes.find((node) => node.id === areaMatch.anchorNodeId);

    if (matchedNode) {
      return {
        input: trimmedQuery,
        matchedNode,
        matchType: "alias",
        matchedLabel: areaMatch.name,
      };
    }
  }

  const placeMatch = findPlaceByQuery(trimmedQuery, places);
  if (placeMatch) {
    const matchedNode = nodes.find((node) => node.id === placeMatch.anchorNodeId);

    if (matchedNode) {
      return {
        input: trimmedQuery,
        matchedNode,
        matchType: "alias",
        matchedLabel: placeMatch.name,
      };
    }
  }

  const geocodedLocation: ResolvedGeoLocation | null =
    (await searchWithGoogleMaps(trimmedQuery, cityLabel, bounds)) ??
    (await geocodeWithGoogleMaps(trimmedQuery, cityLabel)) ??
    (await geocodeWithNominatim(trimmedQuery, cityLabel));

  if (!geocodedLocation) {
    return null;
  }

  const nearestNode = findNearestTransitNode(geocodedLocation.lat, geocodedLocation.lng, nodes);

  if (!nearestNode) {
    return null;
  }

  return {
    input: trimmedQuery,
    matchedNode: nearestNode,
    matchType: "nearest",
    matchedLabel: geocodedLocation.placeName ?? nearestNode.name,
    geocodedAddress: geocodedLocation.formattedAddress,
    coordinates: {
      lat: geocodedLocation.lat,
      lng: geocodedLocation.lng,
    },
    distanceKm: Number(distanceBetweenPointAndNodeKm(geocodedLocation.lat, geocodedLocation.lng, nearestNode).toFixed(1)),
    walkingMinutes: estimateWalkingMinutesFromDistance(
      distanceBetweenPointAndNodeKm(geocodedLocation.lat, geocodedLocation.lng, nearestNode),
    ),
  };
};

export const resolveTransitLocationFromCoordinates = (
  input: string,
  lat: number,
  lng: number,
  nodes: TransitNode[] = transitNodes,
  options: {
    matchedLabel?: string;
    geocodedAddress?: string;
    provider?: "google" | "nominatim";
  } = {},
): TransitLocationResolution | null => {
  const nearestNode = findNearestTransitNode(lat, lng, nodes);

  if (!nearestNode) {
    return null;
  }

  const distanceKm = Number(distanceBetweenPointAndNodeKm(lat, lng, nearestNode).toFixed(1));

  return {
    input,
    matchedNode: nearestNode,
    matchType: "nearest",
    matchedLabel: options.matchedLabel ?? nearestNode.name,
    geocodedAddress: options.geocodedAddress,
    coordinates: {
      lat,
      lng,
    },
    distanceKm,
    walkingMinutes: estimateWalkingMinutesFromDistance(distanceKm),
  };
};

export const getNextDeparture = (edge: TransitEdge, after: Date) => {
  if (edge.mode === "walk") {
    return new Date(after);
  }

  const first = parseClockOnDay(edge.firstDeparture, after);
  const last = parseClockOnDay(edge.lastDeparture, after);

  if (after.getTime() <= first.getTime()) {
    return first;
  }

  if (after.getTime() > last.getTime()) {
    const tomorrow = new Date(after);
    tomorrow.setDate(tomorrow.getDate() + 1);
    return parseClockOnDay(edge.firstDeparture, tomorrow);
  }

  const elapsed = minutesBetween(first, after);
  const departuresSinceStart = Math.ceil(elapsed / edge.headwayMinutes);
  const departure = new Date(first);
  departure.setMinutes(first.getMinutes() + departuresSinceStart * edge.headwayMinutes);

  return departure;
};

export const planTransitJourney = (
  originId: string,
  destinationId: string,
  departureTime: Date,
  preference: RoutePreference = "fastest",
  observedCrowd: CrowdLevel = "medium",
  dataset: PlannerDataset = {},
): JourneyPlan | null => {
  const { adjacency, alerts, nodeLookup } = createTransitContext(dataset);
  const routeReferences = dataset.routeReferences ?? [];
  const origin = nodeLookup.get(originId);
  const destination = nodeLookup.get(destinationId);

  if (!origin || !destination) {
    return null;
  }

  if (origin.id === destination.id) {
    return {
      origin,
      destination,
      generatedAt: departureTime,
      preference,
      observedCrowd,
      segments: [],
      totalMinutes: 0,
      totalWalkingMinutes: 0,
      totalFare: 0,
      transferCount: 0,
      linesUsed: [],
      interchanges: [],
      firstBoardingStop: origin.name,
      firstBoardingMode: null,
      nextDepartureLabel: "You're already at your destination",
      reliabilityScore: 1,
      crowdScore: crowdScoreMap[observedCrowd],
      routeCrowdLevel: observedCrowd,
      safetyScore: buildSafetyScore([origin], departureTime, observedCrowd, []),
      routeNodeIds: [origin.id],
      navigationSteps: ["1. You are already at your destination."],
      lastMileSuggestions: buildLastMileSuggestions(destination, 0, observedCrowd, preference),
      relevantAlerts: [],
      cabFallback: null,
    };
  }

  const routeReferencePlan = buildRouteReferencePlan(
    origin,
    destination,
    departureTime,
    preference,
    observedCrowd,
    routeReferences,
    nodeLookup.size > 0 ? [...nodeLookup.values()] : transitNodes,
    alerts,
  );

  if (routeReferencePlan) {
    return routeReferencePlan;
  }

  const distances = new Map<string, number>();
  const previous = new Map<string, { previousKey: string | null; edge: TransitEdge | null }>();
  const queue: Array<{
    key: string;
    nodeId: string;
    currentLine: string | null;
    cost: number;
  }> = [];

  const startKey = createStateKey(origin.id, null);
  distances.set(startKey, 0);
  previous.set(startKey, { previousKey: null, edge: null });
  queue.push({ key: startKey, nodeId: origin.id, currentLine: null, cost: 0 });
  let bestDestinationKey: string | null = null;

  while (queue.length > 0) {
    queue.sort((left, right) => left.cost - right.cost);
    const current = queue.shift();

    if (!current) {
      break;
    }

    if (current.nodeId === destination.id) {
      bestDestinationKey = current.key;
      break;
    }

    if (current.cost > (distances.get(current.key) ?? Number.POSITIVE_INFINITY)) {
      continue;
    }

    const outgoing = adjacency.get(current.nodeId) ?? [];

    outgoing.forEach((edge) => {
      const nextLine = edge.mode === "walk" ? null : edge.line;
      const nextKey = createStateKey(edge.to, nextLine);
      const candidateCost =
        current.cost + getTraversalWeight(current.currentLine, edge, preference);

      if (candidateCost < (distances.get(nextKey) ?? Number.POSITIVE_INFINITY)) {
        distances.set(nextKey, candidateCost);
        previous.set(nextKey, { previousKey: current.key, edge });
        queue.push({
          key: nextKey,
          nodeId: edge.to,
          currentLine: nextLine,
          cost: candidateCost,
        });
      }
    });
  }

  const pickApproximateKey = () => {
    let bestKey: string | null = null;
    let bestScore = Number.POSITIVE_INFINITY;

    distances.forEach((cost, key) => {
      const nodeId = key.split("::")[0];
      const node = nodeLookup.get(nodeId);

      if (!node) {
        return;
      }

      const distanceScore = haversineDistanceKm(node, destination) * 1000;
      const totalScore = distanceScore + cost;

      if (totalScore < bestScore) {
        bestScore = totalScore;
        bestKey = key;
      }
    });

    return bestKey;
  };

  const targetKey = bestDestinationKey ?? pickApproximateKey();

  if (!targetKey) {
    return buildDisconnectedRoutePlan(
      origin,
      destination,
      departureTime,
      preference,
      observedCrowd,
      origin,
      [],
      nodeLookup.size > 0 ? [...nodeLookup.values()] : transitNodes,
      alerts,
    );
  }

  const orderedEdges: TransitEdge[] = [];
  let cursorKey = targetKey;

  while (cursorKey !== startKey) {
    const step = previous.get(cursorKey);

    if (!step?.edge || !step.previousKey) {
      return null;
    }

    orderedEdges.unshift(step.edge);
    cursorKey = step.previousKey;
  }

  const segments: JourneySegment[] = [];
  let timeline = new Date(departureTime);
  let activeLine: string | null = null;

  orderedEdges.forEach((edge) => {
    const from = nodeLookup.get(edge.from)!;
    const to = nodeLookup.get(edge.to)!;
    const stayingOnSameLine = edge.mode !== "walk" && activeLine === edge.line;
    const departure =
      edge.mode === "walk" || stayingOnSameLine
        ? new Date(timeline)
        : getNextDeparture(edge, timeline);
    const waitMinutes =
      edge.mode === "walk" || stayingOnSameLine
        ? 0
        : minutesBetween(timeline, departure);
    const arrival = new Date(departure);
    arrival.setMinutes(arrival.getMinutes() + edge.travelMinutes);
    const crowdScore = estimateEdgeCrowdScore(edge, from, to);
    timeline = arrival;
    activeLine = edge.mode === "walk" ? null : edge.line;

    segments.push({
      edge,
      from,
      to,
      departureTime: departure,
      arrivalTime: arrival,
      waitMinutes,
      cumulativeMinutes: minutesBetween(departureTime, arrival),
      estimatedFare: 0,
      crowdScore,
      crowdLevel: scoreToCrowdLevel(crowdScore),
    });
  });

  const fareGroups: Array<{
    mode: TransitEdge["mode"];
    line: string;
    endIndex: number;
    travelMinutes: number;
  }> = [];

  segments.forEach((segment, index) => {
    const previousGroup = fareGroups[fareGroups.length - 1];
    const sameGroup =
      previousGroup &&
      previousGroup.mode === segment.edge.mode &&
      previousGroup.line === segment.edge.line;

    if (sameGroup) {
      previousGroup.endIndex = index;
      previousGroup.travelMinutes += segment.edge.travelMinutes;
      return;
    }

    fareGroups.push({
      mode: segment.edge.mode,
      line: segment.edge.line,
      endIndex: index,
      travelMinutes: segment.edge.travelMinutes,
    });
  });

  fareGroups.forEach((group) => {
    const groupFare = estimateTransitGroupFare(group.mode, group.line, group.travelMinutes);

    if (segments[group.endIndex]) {
      segments[group.endIndex].estimatedFare = groupFare;
    }
  });

  const longWaitTriggerIndex =
    preference === "fastest"
      ? segments.findIndex((segment) => segment.edge.mode !== "walk" && segment.waitMinutes > 45)
      : -1;
  let journeySegments = segments;
  let fallbackStartNode: TransitNode | null = null;

  if (longWaitTriggerIndex >= 0) {
    fallbackStartNode = segments[longWaitTriggerIndex]?.from ?? null;
    journeySegments = segments.slice(0, longWaitTriggerIndex);
  }

  const routeEndNode = journeySegments[journeySegments.length - 1]?.to ?? fallbackStartNode ?? origin;
  const isDisconnectedRoute = bestDestinationKey == null;
  const fallbackSourceNode = fallbackStartNode ?? (isDisconnectedRoute ? routeEndNode : null);
  const fallbackLeg =
    fallbackSourceNode !== null
      ? estimateFallbackLeg(fallbackSourceNode, destination, preference)
      : null;
  const cabFallback =
    fallbackLeg?.mode === "cab" && fallbackSourceNode !== null
      ? {
          transitStopId: fallbackSourceNode.id,
          transitStopName: fallbackSourceNode.name,
          cabDistanceKm: Math.max(
            0.8,
            Number(haversineDistanceKm(fallbackSourceNode, destination).toFixed(1)),
          ),
          etaMinutes: fallbackLeg.etaMinutes,
          estimatedCost: fallbackLeg.estimatedCost,
          reason: fallbackLeg.reason,
        }
      : null;

  const transitSegments = journeySegments.filter((segment) => segment.edge.mode !== "walk");
  const linesUsed = Array.from(new Set(transitSegments.map((segment) => segment.edge.line)));
  const routeNodeIds = Array.from(
    new Set([
      origin.id,
      ...journeySegments.flatMap((segment) => [segment.from.id, segment.to.id]),
      ...(fallbackSourceNode ? [fallbackSourceNode.id] : []),
      destination.id,
    ]),
  );
  const routeNodes = routeNodeIds
    .map((nodeId) => nodeLookup.get(nodeId))
    .filter((node): node is TransitNode => Boolean(node));

  let transferCount = 0;
  const interchanges: string[] = [];

  transitSegments.forEach((segment, index) => {
    const previousSegment = transitSegments[index - 1];

    if (previousSegment && previousSegment.edge.line !== segment.edge.line) {
      transferCount += 1;
      interchanges.push(segment.from.name);
    }
  });

  const firstTransitSegment = transitSegments[0] ?? null;
  const reliabilityScore =
    transitSegments.length === 0
      ? 1
      : Number(
          (
            transitSegments.reduce(
              (sum, segment) => sum + segment.edge.reliability,
              0,
            ) / transitSegments.length
          ).toFixed(2),
        );
  const totalFare = journeySegments.reduce((sum, segment) => sum + segment.estimatedFare, 0);
  const weightedCrowdScore =
    journeySegments.reduce(
      (sum, segment) => sum + segment.crowdScore * Math.max(segment.edge.travelMinutes, 1),
      0,
    ) /
    journeySegments.reduce(
      (sum, segment) => sum + Math.max(segment.edge.travelMinutes, 1),
      0,
    );
  const crowdScore = clamp(
    Math.round(weightedCrowdScore * 0.74 + crowdScoreMap[observedCrowd] * 0.26),
    18,
    96,
  );
  const routeCrowdLevel = scoreToCrowdLevel(crowdScore);
  const relevantAlerts = getRelevantAlerts(routeNodeIds, linesUsed, alerts);
  const totalWalkingMinutes = journeySegments
    .filter((segment) => segment.edge.mode === "walk")
    .reduce((sum, segment) => sum + segment.edge.travelMinutes, 0);
  const navigationSteps = buildNavigationSteps(journeySegments, routeEndNode);

  if (fallbackLeg && fallbackSourceNode) {
    navigationSteps.push(
      `${navigationSteps.length + 1}. From ${fallbackSourceNode.name}, take ${fallbackLeg.label} for the final ${formatMinutes(fallbackLeg.etaMinutes)}. Estimated ${fallbackLeg.label} fare: ${formatCurrency(fallbackLeg.estimatedCost)}. ${fallbackLeg.reason}`,
    );
    navigationSteps.push(`${navigationSteps.length + 1}. Reach ${destination.name}.`);
  }

  return {
    origin,
    destination,
    generatedAt: departureTime,
    preference,
    observedCrowd,
    segments: journeySegments,
    totalMinutes:
      journeySegments.reduce(
        (sum, segment) => sum + segment.edge.travelMinutes + segment.waitMinutes,
        0,
      ) + (fallbackLeg?.etaMinutes ?? 0),
    totalWalkingMinutes,
    totalFare: totalFare + (fallbackLeg?.estimatedCost ?? 0),
    transferCount,
    linesUsed,
    interchanges,
    firstBoardingStop: firstTransitSegment?.from.name ?? origin.name,
    firstBoardingMode: firstTransitSegment?.edge.mode ?? null,
    nextDepartureLabel: firstTransitSegment
      ? formatClock(firstTransitSegment.departureTime)
      : "No transit boarding required",
    reliabilityScore,
    crowdScore,
    routeCrowdLevel,
    safetyScore: buildSafetyScore(routeNodes, departureTime, routeCrowdLevel, relevantAlerts),
    routeNodeIds,
    navigationSteps,
    lastMileSuggestions: buildLastMileSuggestions(
      destination,
      totalWalkingMinutes,
      routeCrowdLevel,
      preference,
    ),
    relevantAlerts,
    cabFallback,
  };
};

export const matchCarpoolRequests = (
  routePlan: JourneyPlan | null,
  carpoolRequests: CarpoolRequest[],
  nodes: TransitNode[] = transitNodes,
): CarpoolMatch[] => {
  if (!routePlan) {
    return [];
  }

  const nodeLookup = new Map(nodes.map((node) => [node.id, node]));
  const routeNodeSet = new Set(routePlan.routeNodeIds);
  const routeNodes = routePlan.routeNodeIds
    .map((nodeId) => nodeLookup.get(nodeId))
    .filter((node): node is TransitNode => Boolean(node));
  const routeDeparture = routePlan.segments[0]?.departureTime ?? routePlan.generatedAt;

  return carpoolRequests
    .map((request) => {
      const pickupNode = nodeLookup.get(request.pickupNodeId);
      const destinationNode = nodeLookup.get(request.destinationNodeId);

      if (!pickupNode || !destinationNode) {
        return null;
      }

      let score = 0;
      const reasons: string[] = [];

      if (routeNodeSet.has(request.pickupNodeId) || request.pickupNodeId === routePlan.origin.id) {
        score += 36;
        reasons.push("pickup overlaps your current corridor");
      } else if (
        pickupNode.zone === routePlan.origin.zone ||
        routeNodes.some((node) => node.zone === pickupNode.zone)
      ) {
        score += 18;
        reasons.push("pickup is in the same zone as your route");
      }

      if (
        routeNodeSet.has(request.destinationNodeId) ||
        request.destinationNodeId === routePlan.destination.id
      ) {
        score += 36;
        reasons.push("drop overlaps your destination corridor");
      } else if (
        destinationNode.zone === routePlan.destination.zone ||
        routeNodes.some((node) => node.zone === destinationNode.zone)
      ) {
        score += 18;
        reasons.push("drop is close to your destination zone");
      }

      const timeDifferenceMinutes = differenceInMinutes(
        new Date(request.departureAt),
        routeDeparture,
      );

      if (timeDifferenceMinutes <= 15) {
        score += 24;
        reasons.push("departure time is closely aligned");
      } else if (timeDifferenceMinutes <= 45) {
        score += 14;
        reasons.push("departure time still overlaps well");
      } else if (timeDifferenceMinutes <= 90) {
        score += 7;
        reasons.push("departure time is partially compatible");
      }

      score += Math.min(request.seatsAvailable * 2, 6);

      if (score < 30) {
        return null;
      }

      return {
        request,
        score: Math.min(100, score),
        pickupLabel: pickupNode.name,
        destinationLabel: destinationNode.name,
        timeDifferenceMinutes,
        rationale: reasons.join(", "),
      };
    })
    .filter((match): match is CarpoolMatch => match !== null)
    .sort((left, right) => right.score - left.score)
    .slice(0, 3);
};
