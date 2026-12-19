import { haversineKm } from "./graph.js";

function proximityScore(distanceKm) {
  if (distanceKm <= 0.5) {
    return 1;
  }
  if (distanceKm >= 3.0) {
    return 0;
  }
  return 1 - (distanceKm - 0.5) / 2.5;
}

function timeGapScore(diffMinutes) {
  if (diffMinutes <= 10) {
    return 1;
  }
  if (diffMinutes >= 60) {
    return 0;
  }
  return 1 - (diffMinutes - 10) / 50;
}

/**
 * Score open carpool rides from 0 to 100 against the planned route.
 * 50% pickup proximity to nearest route node, 30% destination proximity, 20% time gap.
 * Excludes own and full rides, filters score >= 40, sorts descending.
 */
export function matchCarpoolRequests(requests = [], plan, nodes = []) {
  if (!plan || !Array.isArray(requests) || requests.length === 0) {
    return [];
  }

  const nodeLookup = new Map(nodes.map((node) => [node.id, node]));
  const routeNodes = (plan.routeNodeIds ?? []).map((id) => nodeLookup.get(id)).filter(Boolean);

  if (routeNodes.length === 0 && plan.origin && plan.destination) {
    routeNodes.push(plan.origin, plan.destination);
  }

  const planDepartureMs = new Date(plan.generatedAt ?? Date.now()).getTime();
  const matches = [];

  for (const request of requests) {
    if (request.isMine) {
      continue;
    }
    if ((request.acceptedCount ?? 0) >= (request.seatsAvailable ?? 0)) {
      continue;
    }

    const pickupNode = nodeLookup.get(request.pickupNodeId);
    const destNode = nodeLookup.get(request.destinationNodeId);
    if (!pickupNode || !destNode) {
      continue;
    }

    let minPickupKm = Infinity;
    let minDestKm = Infinity;
    for (const rNode of routeNodes) {
      minPickupKm = Math.min(
        minPickupKm,
        haversineKm(pickupNode.lat, pickupNode.lng, rNode.lat, rNode.lng),
      );
      minDestKm = Math.min(
        minDestKm,
        haversineKm(destNode.lat, destNode.lng, rNode.lat, rNode.lng),
      );
    }

    const rideDepartureMs = new Date(request.departureAt).getTime();
    const diffMinutes = Math.abs(rideDepartureMs - planDepartureMs) / 60000;

    const pScore = proximityScore(minPickupKm) * 50;
    const dScore = proximityScore(minDestKm) * 30;
    const tScore = timeGapScore(diffMinutes) * 20;
    const totalScore = Math.round(pScore + dScore + tScore);

    if (totalScore < 40) {
      continue;
    }

    const pickupMeters = Math.round(minPickupKm * 1000);
    const rationale = `Pickup ${pickupMeters}m from route • ${Math.round(diffMinutes)}m time gap`;

    matches.push({
      request,
      score: totalScore,
      pickupLabel: pickupNode.name,
      destinationLabel: destNode.name,
      timeDifferenceMinutes: Math.round(diffMinutes),
      rationale,
    });
  }

  return matches.sort((a, b) => b.score - a.score);
}
