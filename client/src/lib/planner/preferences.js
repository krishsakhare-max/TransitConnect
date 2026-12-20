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
  detourFactor: 1.3,
  minTransferBusMin: 3,
  minTransferMetroMin: 5,
  maxFirstWaitMin: 45,
  maxRounds: 4,
  autoBaseInr: 30,
  autoPerKmInr: 15,
  taxiBaseInr: 50,
  taxiPerKmInr: 20,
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
    return Math.min(60, Math.max(10, Math.round(10 + mins * 1.8)));
  }
  return Math.min(45, Math.max(10, Math.round(8 + mins * 1.2)));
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
