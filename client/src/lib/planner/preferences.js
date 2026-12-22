export const PREFERENCE_OPTIONS = [
  {
    id: "fastest",
    label: "Fastest",
    description: "Optimized for quickest arrival time.",
    icon: "⚡",
  },
  {
    id: "cheapest",
    label: "Cheapest",
    description: "Keeps fares lower while staying practical.",
    icon: "₹",
  },
  {
    id: "least_walking",
    label: "Least walking",
    description: "Reduces walking-heavy transfers and connectors.",
    icon: "🚶",
  },
];

export const CROWD_OPTIONS = [
  { id: "low", label: "Low" },
  { id: "medium", label: "Medium" },
  { id: "high", label: "High" },
];

export const CROWD_MULTIPLIERS = {
  low: 1.0,
  medium: 1.15,
  high: 1.35,
};

export const CROWD_SCORES = {
  low: 24,
  medium: 56,
  high: 82,
};

// RAPTOR & last-mile scoring constants
export const RAPTOR_DEFAULTS = {
  nearbyRadiusM: 800,
  footpathRadiusM: 300,
  lastMileWalkMaxM: 1000,
  walkSpeedKmh: 4.8,
  detourFactor: 1.35,
  autoSpeedKmh: 18,
  taxiSpeedKmh: 22,
  minTransferBusMin: 3,
  minTransferMetroMin: 5,
  maxFirstWaitMin: 45,
  maxRounds: 4,
  autoBaseInr: 33,
  autoBaseKm: 1.5,
  autoPerKmInr: 20,
  taxiBaseInr: 65,
  taxiBaseKm: 2.0,
  taxiPerKmInr: 26,
  fareMultiplier: 1.3,
};

export const VALUE_OF_TIME_PROFILES = {
  fastest: { tag: "fastest", valueOfTime: 5.0, walkPenaltyPerM: 0 },
  cheapest: { tag: "cheapest", valueOfTime: 0.5, walkPenaltyPerM: 0 },
  "least-walking": { tag: "least-walking", valueOfTime: 2.0, walkPenaltyPerM: 0.05 },
  least_walking: { tag: "least-walking", valueOfTime: 2.0, walkPenaltyPerM: 0.05 },
};

export function getEdgeTravelMinutes(edge, observedCrowd = "medium") {
  const baseMinutes = Number(edge.minutes ?? edge.travelMinutes ?? 5);
  if (edge.mode === "bus") {
    const multiplier = CROWD_MULTIPLIERS[observedCrowd] ?? 1.0;
    return Math.max(1, Math.round(baseMinutes * multiplier));
  }
  return Math.max(1, Math.round(baseMinutes));
}

export function getEdgeFare(edge) {
  if (typeof edge.fare === "number") {
    return edge.fare;
  }
  if (edge.mode === "walk") {
    return 0;
  }
  const mins = Number(edge.minutes ?? edge.travelMinutes ?? 5);
  if (edge.mode === "metro") {
    return Math.min(78, Math.max(13, Math.round((10 + mins * 1.8) * 1.3)));
  }
  return Math.min(59, Math.max(13, Math.round((8 + mins * 1.2) * 1.3)));
}

export function computeTransitionCost({ edge, previousLine, preference, observedCrowd }) {
  const minutes = getEdgeTravelMinutes(edge, observedCrowd);
  const fare = getEdgeFare(edge);
  const isTransfer = Boolean(previousLine && previousLine !== edge.line && edge.mode !== "walk");

  if (preference === "cheapest") {
    return fare * 100 + minutes + (isTransfer ? 2 : 0);
  }
  if (preference === "least_walking") {
    const walkPenalty = edge.mode === "walk" ? minutes * 6 : minutes;
    return walkPenalty + (isTransfer ? 5 : 0);
  }
  return minutes + (isTransfer ? 4 : 0);
}
