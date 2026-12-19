export const normalizeQuery = (value) =>
  String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\u2019']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

export function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const earthRadiusKm = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * earthRadiusKm * Math.asin(Math.sqrt(a));
}

export function buildTransitGraph(nodes = [], edges = []) {
  const nodeLookup = new Map();
  const adjacency = new Map();

  for (const node of nodes) {
    nodeLookup.set(node.id, node);
    adjacency.set(node.id, []);
  }

  for (const edge of edges) {
    const bucket = adjacency.get(edge.from) ?? [];
    bucket.push(edge);
    adjacency.set(edge.from, bucket);
  }

  return { nodes, edges, nodeLookup, adjacency };
}

export function findNodeByQuery(query, nodes = []) {
  const clean = normalizeQuery(query);
  if (!clean) {
    return null;
  }

  // Exact id or exact name/alias match first
  for (const node of nodes) {
    if (normalizeQuery(node.id) === clean || normalizeQuery(node.name) === clean) {
      return node;
    }
    if (Array.isArray(node.aliases)) {
      for (const alias of node.aliases) {
        if (normalizeQuery(alias) === clean) {
          return node;
        }
      }
    }
  }

  // Substring match
  for (const node of nodes) {
    if (normalizeQuery(node.name).includes(clean)) {
      return node;
    }
    if (Array.isArray(node.aliases)) {
      for (const alias of node.aliases) {
        if (normalizeQuery(alias).includes(clean)) {
          return node;
        }
      }
    }
  }

  return null;
}

export function findNearestNode(lat, lng, nodes = []) {
  let bestNode = null;
  let bestDistanceKm = Infinity;

  for (const node of nodes) {
    const dist = haversineKm(lat, lng, node.lat, node.lng);
    if (dist < bestDistanceKm) {
      bestDistanceKm = dist;
      bestNode = node;
    }
  }

  return bestNode ? { node: bestNode, distanceKm: bestDistanceKm } : null;
}
