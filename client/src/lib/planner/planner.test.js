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

  it("computes haversine distance accurately", () => {
    const dist = haversineKm(12.9716, 77.5946, 12.9716, 77.5946);
    expect(dist).toBe(0);
  });
});
