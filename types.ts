export type TransitMode = "metro" | "bus" | "walk";
export type NodeKind = "metro" | "bus" | "interchange" | "place";
export type CityId = "bangalore" | "ahmedabad";
export type DashboardTab =
  | "dashboard"
  | "planner"
  | "routes"
  | "alerts"
  | "last_mile"
  | "carpool"
  | "saved";
export type RoutePreference = "fastest" | "cheapest" | "least_walking";
export type CrowdLevel = "low" | "medium" | "high";
export type AlertType = "traffic" | "metro" | "bus";
export type AlertSeverity = "low" | "medium" | "high";
export type LastMileMode = "walk" | "auto" | "bike";

export interface TransitMapBounds {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

export interface TransitNode {
  id: string;
  name: string;
  kind: NodeKind;
  lat: number;
  lng: number;
  zone: string;
  demandScore: number;
  description: string;
  modes: TransitMode[];
  aliases: string[];
}

export interface TransitEdge {
  id: string;
  from: string;
  to: string;
  mode: TransitMode;
  line: string;
  travelMinutes: number;
  headwayMinutes: number;
  firstDeparture: string;
  lastDeparture: string;
  reliability: number;
}

export interface JourneySegment {
  edge: TransitEdge;
  from: TransitNode;
  to: TransitNode;
  departureTime: Date;
  arrivalTime: Date;
  waitMinutes: number;
  cumulativeMinutes: number;
  estimatedFare: number;
  crowdScore: number;
  crowdLevel: CrowdLevel;
}

export interface JourneyPlan {
  origin: TransitNode;
  destination: TransitNode;
  generatedAt: Date;
  preference: RoutePreference;
  observedCrowd: CrowdLevel;
  segments: JourneySegment[];
  totalMinutes: number;
  totalWalkingMinutes: number;
  totalFare: number;
  transferCount: number;
  linesUsed: string[];
  interchanges: string[];
  firstBoardingStop: string;
  firstBoardingMode: TransitMode | null;
  nextDepartureLabel: string;
  reliabilityScore: number;
  crowdScore: number;
  routeCrowdLevel: CrowdLevel;
  safetyScore: number;
  routeNodeIds: string[];
  navigationSteps: string[];
  lastMileSuggestions: LastMileSuggestion[];
  relevantAlerts: TransitAlert[];
  cabFallback?: CabFallbackSuggestion | null;
}

export interface CabFallbackSuggestion {
  transitStopId: string;
  transitStopName: string;
  cabDistanceKm: number;
  etaMinutes: number;
  estimatedCost: number;
  reason: string;
}

export interface UserProfile {
  name: string;
  email: string;
}

export interface CarpoolAcceptance {
  riderName: string;
  riderEmail: string;
  acceptedAt: string;
}

export interface DataSourceNote {
  label: string;
  url: string;
  description: string;
}

export interface TransitRouteReference {
  line: string;
  routeName: string;
  startStop: string;
  endStop: string;
  stopNames: string[];
  firstDeparture: string;
  lastDeparture: string;
  headwayMinutes: number;
  stopCount: number;
  sourceUrl: string;
}

export interface TransitArea {
  id: string;
  name: string;
  zone: string;
  anchorNodeId: string;
  aliases: string[];
  coverageKm: number;
  description: string;
}

export interface TransitPlace {
  id: string;
  name: string;
  zone: string;
  category: string;
  anchorNodeId: string;
  aliases: string[];
  description: string;
  source?: string;
}

export interface TransitLocationResolution {
  input: string;
  matchedNode: TransitNode;
  matchType: "exact" | "alias" | "nearest";
  matchedLabel: string;
  geocodedAddress?: string;
  coordinates?: {
    lat: number;
    lng: number;
  };
  distanceKm?: number;
  walkingMinutes?: number;
}

export interface TransitCityData {
  id: CityId;
  label: string;
  subtitle: string;
  heroTitle: string;
  heroCopy: string;
  defaultOrigin: string;
  defaultDestination: string;
  bounds: TransitMapBounds;
  transitNodes: TransitNode[];
  transitEdges: TransitEdge[];
  transitAlerts: TransitAlert[];
  dataSourceNotes: DataSourceNote[];
  routeReferences?: TransitRouteReference[];
  transitAreas?: TransitArea[];
  transitPlaces?: TransitPlace[];
}

export interface CarpoolRequest {
  id: string;
  riderName: string;
  riderEmail: string;
  pickupNodeId: string;
  destinationNodeId: string;
  departureAt: string;
  seatsAvailable: number;
  note: string;
  createdAt: string;
  acceptedBy: CarpoolAcceptance[];
}

export interface TransitAlert {
  id: string;
  type: AlertType;
  severity: AlertSeverity;
  title: string;
  description: string;
  affectedNodeIds: string[];
  affectedLines: string[];
  delayMinutes: number;
}

export interface LastMileSuggestion {
  mode: LastMileMode;
  title: string;
  etaMinutes: number;
  estimatedCost: number;
  reason: string;
  recommended: boolean;
}

export interface SavedRoute {
  id: string;
  label: string;
  originId: string;
  destinationId: string;
  preference: RoutePreference;
  observedCrowd: CrowdLevel;
  createdAt: string;
  lastUsedAt: string;
}

export interface CachedRouteSnapshot {
  originId: string;
  destinationId: string;
  preference: RoutePreference;
  observedCrowd: CrowdLevel;
  cachedAt: string;
  totalMinutes: number;
  totalFare: number;
  safetyScore: number;
  crowdLevel: CrowdLevel;
  summary: string;
}

export interface CarpoolMatch {
  request: CarpoolRequest;
  score: number;
  pickupLabel: string;
  destinationLabel: string;
  timeDifferenceMinutes: number;
  rationale: string;
}
