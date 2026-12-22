import { describe, expect, it } from "vitest";
import bangalore from "../../data/cities/bangalore.js";
import ahmedabad from "../../data/cities/ahmedabad.js";
import { findNodeByQuery, haversineKm, matchCarpoolRequests, planTransitJourney } from "./index.js";

describe("Transit Planner", () => {
  it("finds nodes by exact name, alias, and partial query", () => {
    const majestic = findNodeByQuery("Majestic", bangalore.nodes);
    expect(majestic).not.toBeNull();
    expect(majestic.id).toBe("majestic");

    const ahmedabadNode = findNodeByQuery(ahmedabad.defaultOrigin, ahmedabad.nodes);
    expect(ahmedabadNode).not.toBeNull();
  });

  it("plans a multimodal route in Bengaluru with segments, fare, and summary", () => {
    const plan = planTransitJourney({
      originId: bangalore.defaultOrigin,
      destinationId: bangalore.defaultDestination,
      nodes: bangalore.nodes,
      edges: bangalore.edges,
      alerts: bangalore.alerts,
      preference: "fastest",
      observedCrowd: "medium",
      departureAt: new Date("2026-01-01T09:00:00+05:30"),
    });

    expect(plan).not.toBeNull();
    expect(plan.segments.length).toBeGreaterThan(0);
    expect(plan.totalMinutes).toBeGreaterThan(0);
    expect(plan.totalFare).toBeGreaterThan(0);
    expect(plan.summary).toContain("min");
    expect(plan.navigationSteps.length).toBeGreaterThan(0);
  });

  it("merges consecutive same-line hops into one leg and respects metro operating hours", () => {
    const nodes = [
      { id: "s1", name: "Station 1", kind: "metro", lat: 12.9, lng: 77.5, aliases: [] },
      { id: "s2", name: "Station 2", kind: "metro", lat: 12.91, lng: 77.51, aliases: [] },
      { id: "s3", name: "Station 3", kind: "metro", lat: 12.92, lng: 77.52, aliases: [] },
    ];
    const edges = [
      {
        id: "e1",
        from: "s1",
        to: "s2",
        mode: "metro",
        line: "Purple Line",
        minutes: 4,
        fare: 15,
        firstDeparture: "05:00",
        lastDeparture: "23:00",
        headwayMinutes: 5,
      },
      {
        id: "e2",
        from: "s2",
        to: "s3",
        mode: "metro",
        line: "Purple Line",
        minutes: 4,
        fare: 15,
        firstDeparture: "05:00",
        lastDeparture: "23:00",
        headwayMinutes: 5,
      },
    ];

    const daytime = planTransitJourney({
      originId: "s1",
      destinationId: "s3",
      nodes,
      edges,
      departureAt: new Date("2026-01-01T09:00:00+05:30"),
    });
    expect(daytime.segments).toHaveLength(1);
    expect(daytime.segments[0].from).toBe("Station 1");
    expect(daytime.segments[0].to).toBe("Station 3");
    expect(daytime.segments[0].stopCount).toBe(2);
    expect(daytime.segments[0].intermediateStops).toEqual(["Station 2"]);
    expect(daytime.hasAfterHoursWait).toBe(false);

    const lateNight = planTransitJourney({
      originId: "s1",
      destinationId: "s3",
      nodes,
      edges,
      departureAt: new Date("2026-01-01T02:30:00+05:30"),
    });
    expect(lateNight.hasAfterHoursWait).toBe(true);
    expect(lateNight.segments[0].waitMinutes).toBe(150);
  });

  it("applies crowd multiplier to bus segments", () => {
    const sampleNodes = [
      { id: "a", name: "Stop A", kind: "bus", lat: 12.97, lng: 77.59, aliases: [] },
      { id: "b", name: "Stop B", kind: "bus", lat: 12.98, lng: 77.6, aliases: [] },
    ];
    const sampleEdges = [
      { id: "e1", from: "a", to: "b", mode: "bus", line: "500D", minutes: 20, fare: 20 },
    ];

    const low = planTransitJourney({
      originId: "a",
      destinationId: "b",
      nodes: sampleNodes,
      edges: sampleEdges,
      preference: "fastest",
      observedCrowd: "low",
      departureAt: new Date("2026-01-01T09:00:00+05:30"),
    });
    const high = planTransitJourney({
      originId: "a",
      destinationId: "b",
      nodes: sampleNodes,
      edges: sampleEdges,
      preference: "fastest",
      observedCrowd: "high",
      departureAt: new Date("2026-01-01T09:00:00+05:30"),
    });

    expect(low.segments[0].minutes).toBe(20);
    expect(high.segments[0].minutes).toBe(27); // 20 * 1.35
  });

  it("respects cheapest vs fastest vs least_walking preferences", () => {
    const nodes = [
      { id: "a", name: "A", kind: "interchange", lat: 12.9, lng: 77.5, aliases: [] },
      { id: "b", name: "B", kind: "metro", lat: 12.91, lng: 77.51, aliases: [] },
      { id: "c", name: "C", kind: "bus", lat: 12.92, lng: 77.52, aliases: [] },
    ];
    const edges = [
      {
        id: "fast-expensive",
        from: "a",
        to: "c",
        mode: "metro",
        line: "Purple Line",
        minutes: 10,
        fare: 50,
      },
      { id: "slow-cheap", from: "a", to: "b", mode: "bus", line: "Bus 1", minutes: 18, fare: 10 },
      { id: "slow-cheap-2", from: "b", to: "c", mode: "bus", line: "Bus 1", minutes: 12, fare: 10 },
    ];

    const fastest = planTransitJourney({
      originId: "a",
      destinationId: "c",
      nodes,
      edges,
      preference: "fastest",
      observedCrowd: "low",
      departureAt: new Date("2026-01-01T09:00:00+05:30"),
    });
    const cheapest = planTransitJourney({
      originId: "a",
      destinationId: "c",
      nodes,
      edges,
      preference: "cheapest",
      observedCrowd: "low",
      departureAt: new Date("2026-01-01T09:00:00+05:30"),
    });

    expect(fastest.totalMinutes).toBe(10);
    expect(cheapest.totalFare).toBe(20);
  });

  it("scores and filters carpool matches against planned route", () => {
    const plan = planTransitJourney({
      originId: bangalore.defaultOrigin,
      destinationId: bangalore.defaultDestination,
      nodes: bangalore.nodes,
      edges: bangalore.edges,
      preference: "fastest",
      observedCrowd: "medium",
      departureAt: new Date("2026-01-01T09:00:00Z"),
    });

    const requests = [
      {
        id: "own-ride",
        isMine: true,
        pickupNodeId: plan.origin.id,
        destinationNodeId: plan.destination.id,
        departureAt: "2026-01-01T09:05:00Z",
        seatsAvailable: 2,
        acceptedCount: 0,
      },
      {
        id: "full-ride",
        isMine: false,
        pickupNodeId: plan.origin.id,
        destinationNodeId: plan.destination.id,
        departureAt: "2026-01-01T09:05:00Z",
        seatsAvailable: 2,
        acceptedCount: 2,
      },
      {
        id: "good-ride",
        isMine: false,
        pickupNodeId: plan.origin.id,
        destinationNodeId: plan.destination.id,
        departureAt: "2026-01-01T09:05:00Z",
        seatsAvailable: 3,
        acceptedCount: 1,
      },
    ];

    const matches = matchCarpoolRequests(requests, plan, bangalore.nodes);
    expect(matches).toHaveLength(1);
    expect(matches[0].request.id).toBe("good-ride");
    expect(matches[0].score).toBeGreaterThanOrEqual(80);
    expect(matches[0].rationale).toContain("from route");
  });

  it("routes to closest reachable transit stop + auto/walk leg when destination is disconnected", () => {
    const nodes = [
      { id: "a", name: "Start", kind: "metro", lat: 23.01, lng: 72.55, aliases: [] },
      { id: "b", name: "Closest Hub", kind: "metro", lat: 23.03, lng: 72.58, aliases: [] },
      { id: "c", name: "Isolated Area", kind: "place", lat: 23.06, lng: 72.62, aliases: [] },
    ];
    const edges = [
      { id: "e1", from: "a", to: "b", mode: "metro", line: "Blue Line", minutes: 10, fare: 15 },
    ];

    const plan = planTransitJourney({
      originId: "a",
      destinationId: "c",
      nodes,
      edges,
      departureAt: new Date("2026-01-01T09:00:00+05:30"),
    });

    expect(plan).not.toBeNull();
    expect(plan.cabFallback).toBeNull();
    expect(plan.segments).toHaveLength(2);
    expect(plan.segments[0].to).toBe("Closest Hub");
    expect(plan.segments[1].mode).toBe("auto");
    expect(plan.segments[1].to).toBe("Isolated Area");
    expect(plan.summary).toContain("Closest stop: Closest Hub");
  });

  it("bridges isolated origin node to nearest connected transit hub", () => {
    const nodes = [
      {
        id: "iso-start",
        name: "Isolated Start",
        kind: "place",
        lat: 23.0,
        lng: 72.54,
        aliases: [],
      },
      { id: "hub1", name: "Hub 1", kind: "metro", lat: 23.01, lng: 72.55, aliases: [] },
      { id: "hub2", name: "Hub 2", kind: "metro", lat: 23.03, lng: 72.58, aliases: [] },
    ];
    const edges = [
      {
        id: "e1",
        from: "hub1",
        to: "hub2",
        mode: "metro",
        line: "Blue Line",
        minutes: 10,
        fare: 15,
      },
    ];

    const plan = planTransitJourney({
      originId: "iso-start",
      destinationId: "hub2",
      nodes,
      edges,
      departureAt: new Date("2026-01-01T09:00:00+05:30"),
    });

    expect(plan).not.toBeNull();
    expect(plan.cabFallback).toBeNull();
    expect(plan.segments).toHaveLength(2);
    expect(plan.segments[0].to).toBe("Hub 1");
    expect(plan.segments[1].line).toBe("Blue Line");
  });

  it("computes haversine distance accurately", () => {
    const dist = haversineKm(12.9716, 77.5946, 12.9716, 77.5946);
    expect(dist).toBe(0);
  });
});

import { mergeCityFeeds, planRaptorJourneys } from "./index.js";

function makeFixtureFeed() {
  // Stops:
  // 0: Metro A (23.0200, 72.5500) - 200m from origin
  // 1: Metro B (23.0200, 72.5800) - direct metro
  // 2: Metro C (23.0200, 72.6100) - metro end
  // 3: Slow Bus Stop (23.0205, 72.5505) - slightly closer to origin than Metro A!
  // 4: Slow Bus End (23.0200, 72.5805) - near Metro B
  const stops = [
    { id: "mA", name: "Metro A", lat: 23.02, lng: 72.55, areaId: "A1" },
    { id: "mB", name: "Metro B", lat: 23.02, lng: 72.58, areaId: "A2" },
    { id: "mC", name: "Metro C", lat: 23.02, lng: 72.61, areaId: "A3" },
    { id: "b1", name: "Bus Stop 1", lat: 23.0204, lng: 72.5504, areaId: "B1" },
    { id: "b2", name: "Bus Stop 2", lat: 23.0204, lng: 72.5802, areaId: "B2" },
  ];

  const gridCells = {};
  for (let i = 0; i < stops.length; i += 1) {
    const key = `${Math.floor(stops[i].lat / 0.008)},${Math.floor(stops[i].lng / 0.008)}`;
    if (!gridCells[key]) gridCells[key] = [];
    gridCells[key].push(i);
  }

  return {
    cityId: "ahmedabad",
    serviceIds: ["DAILY"],
    calendars: { DAILY: { mask: 127, start: "20260101", end: "20271231" } },
    grid: { cellSize: 0.008, cells: gridCells },
    stops,
    stopRoutes: [[0], [0], [0], [1], [1]],
    transfers: [[], [], [], [], []],
    routes: [
      {
        id: "blue-metro",
        routeShortName: "Blue Line",
        routeLongName: "Metro A - Metro C",
        mode: "metro",
        stopIdx: [0, 1, 2],
        // 06:00 (360) and 09:05 (545) fast metro (8 min to mB, 16 min to mC)
        trips: [
          [0, 360, 360, 368, 368, 376, 376],
          [0, 545, 545, 553, 553, 561, 561],
        ],
      },
      {
        id: "amts-slow",
        routeShortName: "AMTS 101",
        routeLongName: "Bus 1 - Bus 2",
        mode: "bus",
        stopIdx: [3, 4],
        // 09:02 (542) cheap slow bus (30 min to b2)
        trips: [[0, 542, 542, 572, 572]],
      },
    ],
    fares: {
      mode: "gtfs_table",
      pairFares: { "mA->mB": 20, "mA->mC": 30 },
      areaFares: { "B1->B2": 5 },
    },
  };
}

describe("RAPTOR Transit Engine", () => {
  it("returns a direct metro journey between two points near a single metro line", () => {
    const index = mergeCityFeeds([makeFixtureFeed()]);
    const result = planRaptorJourneys({
      origin: { name: "Origin", lat: 23.0201, lng: 72.5501 },
      destination: { name: "Dest", lat: 23.0201, lng: 72.6101 },
      departureAt: new Date("2026-06-01T09:00:00+05:30"),
      index,
    });

    expect(result.journeys.length).toBeGreaterThan(0);
    const transitLegs = result.journeys[0].legs.filter((l) => l.mode === "metro");
    expect(transitLegs).toHaveLength(1);
    expect(transitLegs[0].routeName).toBe("Blue Line");
    expect(result.journeys[0].transfers).toBe(0);
  });

  it("routes to best drop-off stop + auto leg when destination has no transit within 2 km", () => {
    const index = mergeCityFeeds([makeFixtureFeed()]);
    const result = planRaptorJourneys({
      origin: { name: "Origin", lat: 23.02, lng: 72.55 },
      // ~4 km east of Metro C
      destination: { name: "Far Destination", lat: 23.02, lng: 72.65 },
      departureAt: new Date("2026-06-01T09:00:00+05:30"),
      index,
    });

    expect(result.journeys.length).toBeGreaterThan(0);
    const best = result.journeys[0];
    const lastLeg = best.legs[best.legs.length - 1];
    expect(lastLeg.mode).toBe("auto");
    expect(lastLeg.from).toBe("Metro C");
    expect(lastLeg.to).toBe("Far Destination");
    expect(lastLeg.fare).toBeGreaterThan(0);
  });

  it("returns walking only for origin and destination in the same neighborhood", () => {
    const index = mergeCityFeeds([makeFixtureFeed()]);
    const result = planRaptorJourneys({
      origin: { name: "Home", lat: 23.02, lng: 72.55 },
      destination: { name: "Cafe", lat: 23.022, lng: 72.552 },
      departureAt: new Date("2026-06-01T09:00:00+05:30"),
      index,
    });

    expect(result.journeys).toHaveLength(1);
    expect(result.journeys[0].legs).toHaveLength(1);
    expect(result.journeys[0].legs[0].mode).toBe("walk");
    expect(result.journeys[0].totalFare).toBe(0);
  });

  it("returns 'Service starts at' warning at 2:45 am without a 2+ hour wait inside totalMin", () => {
    const index = mergeCityFeeds([makeFixtureFeed()]);
    const result = planRaptorJourneys({
      origin: { name: "Origin", lat: 23.02, lng: 72.55 },
      destination: { name: "Dest", lat: 23.02, lng: 72.61 },
      departureAt: new Date("2026-06-01T02:45:00+05:30"),
      index,
    });

    expect(result.warnings.some((w) => w.startsWith("Service starts at"))).toBe(true);
    expect(result.journeys[0].totalMin).toBeLessThan(60);
    expect(result.directAuto.tag).toBe("auto");
  });

  it("proves multi-stop seeding beats nearest-stop-only", () => {
    const index = mergeCityFeeds([makeFixtureFeed()]);
    // Origin is closer to Bus Stop 1 (23.0204, 72.5504) than Metro A (23.02, 72.55),
    // yet multi-stop seeding finds Metro A -> Metro B (arrives 09:13 vs bus 09:32)!
    const origin = { name: "Closer to Bus", lat: 23.0205, lng: 72.5505 };
    const destination = { name: "Dest", lat: 23.02, lng: 72.58 };

    const multiStop = planRaptorJourneys({
      origin,
      destination,
      departureAt: new Date("2026-06-01T09:00:00+05:30"),
      index,
    });

    const singleStopOnly = planRaptorJourneys({
      origin,
      destination,
      departureAt: new Date("2026-06-01T09:00:00+05:30"),
      index,
      // Restrict radius to 30m so only Bus Stop 1 is seeded
      config: { nearbyRadiusM: 30 },
    });

    expect(multiStop.journeys[0].totalMin).toBeLessThan(singleStopOnly.journeys[0].totalMin);
  });

  it("ensures Cheapest never costs more than Fastest and Fastest is never slower than Cheapest", () => {
    const index = mergeCityFeeds([makeFixtureFeed()]);
    const result = planRaptorJourneys({
      origin: { name: "Origin", lat: 23.0202, lng: 72.5502 },
      destination: { name: "Dest", lat: 23.0202, lng: 72.5802 },
      departureAt: new Date("2026-06-01T09:00:00+05:30"),
      index,
    });

    const fastest = result.journeys.find((j) => j.tag === "fastest");
    const cheapest = result.journeys.find((j) => j.tag === "cheapest");
    expect(fastest).toBeDefined();
    expect(cheapest).toBeDefined();
    expect(cheapest.totalFare).toBeLessThanOrEqual(fastest.totalFare);
    expect(fastest.totalMin).toBeLessThanOrEqual(cheapest.totalMin);
  });

  it("excludes transit journeys that are both slower and more expensive than directAuto", () => {
    const base = makeFixtureFeed();
    // Make the metro slow and expensive relative to a ~1.5km directAuto trip
    base.routes[0].trips = [[0, 545, 545, 580, 580, 610, 610]];
    base.fares.pairFares = { "mA->mB": 200, "mA->mC": 300 };
    const index = mergeCityFeeds([base]);

    const result = planRaptorJourneys({
      origin: { name: "Origin", lat: 23.02, lng: 72.55 },
      destination: { name: "Dest", lat: 23.02, lng: 72.565 },
      departureAt: new Date("2026-06-01T09:00:00+05:30"),
      index,
    });

    for (const j of result.journeys) {
      const dominated =
        j.totalMin >= result.directAuto.totalMin && j.totalFare >= result.directAuto.totalFare;
      expect(dominated).toBe(false);
    }
  });
});
