export {
  buildTransitGraph,
  findNearestNode,
  findNodeByQuery,
  haversineKm,
  normalizeQuery,
} from "./graph.js";
export {
  CROWD_MULTIPLIERS,
  CROWD_OPTIONS,
  CROWD_SCORES,
  PREFERENCE_OPTIONS,
  RAPTOR_DEFAULTS,
  VALUE_OF_TIME_PROFILES,
  computeTransitionCost,
  getEdgeFare,
  getEdgeTravelMinutes,
} from "./preferences.js";
export { planTransitJourney } from "./dijkstra.js";
export {
  findNearbyStops,
  formatMinutesToHHMM,
  mergeCityFeeds,
  planRaptorJourneys,
} from "./raptor.js";
export {
  refineJourneysWithStreetDistances,
  resolveTransitLocation,
  resolveTransitLocationFromCoordinates,
  reverseGeocodeCoordinates,
  searchNominatimPlaces,
} from "./geocode.js";
export { matchCarpoolRequests } from "./matching.js";

const timeFormatter = new Intl.DateTimeFormat("en-IN", {
  hour: "numeric",
  minute: "2-digit",
});

const currencyFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

export const formatClock = (value) => timeFormatter.format(new Date(value));

export const formatMinutes = (minutes) => {
  const safe = Math.max(0, Math.round(minutes));
  if (safe < 60) {
    return `${safe} min`;
  }
  const hrs = Math.floor(safe / 60);
  const rem = safe % 60;
  return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
};

export const formatCurrency = (value) => currencyFormatter.format(value ?? 0);

export const getCrowdLevelLabel = (level) => {
  if (level === "low") return "Low crowd";
  if (level === "high") return "High crowd";
  return "Moderate crowd";
};
