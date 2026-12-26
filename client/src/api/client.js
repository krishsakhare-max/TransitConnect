// @ts-check

/**
 * @typedef {object} User
 * @property {string} id
 * @property {string} name
 * @property {string} email
 */

/**
 * @typedef {object} CarpoolAcceptance
 * @property {string} riderName
 * @property {string} riderEmail
 * @property {string} acceptedAt
 */

/**
 * @typedef {object} CarpoolRequest
 * @property {string} id
 * @property {string} riderName
 * @property {string} [riderEmail]
 * @property {string} pickupNodeId
 * @property {string} destinationNodeId
 * @property {string} departureAt
 * @property {number} seatsAvailable
 * @property {string} note
 * @property {string} createdAt
 * @property {number} acceptedCount
 * @property {CarpoolAcceptance[]} acceptedBy
 * @property {boolean} isMine
 * @property {boolean} hasJoined
 */

/**
 * @typedef {object} SavedRoute
 * @property {string} id
 * @property {string} label
 * @property {string} originId
 * @property {string} destinationId
 * @property {"fastest" | "cheapest" | "least_walking"} preference
 * @property {"low" | "medium" | "high"} observedCrowd
 * @property {string} createdAt
 * @property {string} lastUsedAt
 */

export class ApiError extends Error {
  /**
   * @param {number} status
   * @param {string} code
   * @param {string} message
   * @param {unknown} [details]
   */
  constructor(status, code, message, details) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** @type {(() => void) | null} */
let sessionExpiredHandler = null;

/**
 * Register a global callback invoked when a non-auth endpoint returns 401.
 * @param {(() => void) | null} handler
 */
export function setOnSessionExpired(handler) {
  sessionExpiredHandler = handler;
}

/**
 * @template T
 * @param {string} path
 * @param {RequestInit} [init]
 * @returns {Promise<T>}
 */
async function requestJson(path, init = {}) {
  let response;
  try {
    response = await fetch(path, {
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        ...(init.headers ?? {}),
      },
      ...init,
    });
  } catch {
    throw new ApiError(
      0,
      "network_error",
      "Unable to reach the server. Check your connection and try again.",
    );
  }

  if (response.status === 204) {
    return /** @type {T} */ (undefined);
  }

  /** @type {any} */
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const code = payload?.error?.code ?? "request_failed";
    const message = payload?.error?.message ?? `Request failed with status ${response.status}.`;
    const details = payload?.error?.details;

    if (response.status === 401 && !path.startsWith("/api/auth/") && sessionExpiredHandler) {
      sessionExpiredHandler();
    }

    throw new ApiError(response.status, code, message, details);
  }

  return /** @type {T} */ (payload);
}

/**
 * @param {{ name: string, email: string, password: string }} body
 * @returns {Promise<User>}
 */
export async function registerUser(body) {
  const data = await requestJson("/api/auth/register", {
    method: "POST",
    body: JSON.stringify(body),
  });
  return data.user;
}

/**
 * @param {{ email: string, password: string }} body
 * @returns {Promise<User>}
 */
export async function loginUser(body) {
  const data = await requestJson("/api/auth/login", {
    method: "POST",
    body: JSON.stringify(body),
  });
  return data.user;
}

/**
 * @returns {Promise<void>}
 */
export async function logoutUser() {
  await requestJson("/api/auth/logout", { method: "POST" });
}

/**
 * @returns {Promise<User>}
 */
export async function getMe() {
  const data = await requestJson("/api/auth/me");
  return data.user;
}

/**
 * @param {string} cityId
 * @returns {Promise<CarpoolRequest[]>}
 */
export async function fetchCarpoolRequests(cityId) {
  const data = await requestJson(`/api/carpool/${cityId}`);
  return data.requests;
}

/**
 * @param {string} cityId
 * @param {{ pickupNodeId: string, destinationNodeId: string, departureAt: string, seatsAvailable: number, note?: string }} body
 * @returns {Promise<{ request: CarpoolRequest | null, requests: CarpoolRequest[] }>}
 */
export async function createCarpoolRequest(cityId, body) {
  return requestJson(`/api/carpool/${cityId}`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

/**
 * @param {string} cityId
 * @param {string} requestId
 * @returns {Promise<CarpoolRequest[]>}
 */
export async function acceptCarpoolRequest(cityId, requestId) {
  const data = await requestJson(`/api/carpool/${cityId}/${requestId}/accept`, {
    method: "POST",
  });
  return data.requests;
}

/**
 * @param {string} cityId
 * @param {string} requestId
 * @returns {Promise<CarpoolRequest[]>}
 */
export async function leaveCarpoolRequest(cityId, requestId) {
  const data = await requestJson(`/api/carpool/${cityId}/${requestId}/accept`, {
    method: "DELETE",
  });
  return data.requests;
}

/**
 * @param {string} cityId
 * @param {string} requestId
 * @returns {Promise<CarpoolRequest[]>}
 */
export async function cancelCarpoolRequest(cityId, requestId) {
  const data = await requestJson(`/api/carpool/${cityId}/${requestId}`, {
    method: "DELETE",
  });
  return data.requests;
}

/**
 * @param {string} cityId
 * @returns {Promise<SavedRoute[]>}
 */
export async function fetchSavedRoutes(cityId) {
  const data = await requestJson(`/api/saved-routes/${cityId}`);
  return data.routes;
}

/**
 * @param {string} cityId
 * @param {{ label: string, originId: string, destinationId: string, preference: string, observedCrowd: string }} body
 * @returns {Promise<SavedRoute[]>}
 */
export async function upsertSavedRoute(cityId, body) {
  const data = await requestJson(`/api/saved-routes/${cityId}`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  return data.routes;
}

/**
 * @param {string} cityId
 * @param {string} routeId
 * @returns {Promise<SavedRoute[]>}
 */
export async function touchSavedRoute(cityId, routeId) {
  const data = await requestJson(`/api/saved-routes/${cityId}/${routeId}/use`, {
    method: "POST",
  });
  return data.routes;
}

/**
 * @param {string} cityId
 * @param {string} routeId
 * @returns {Promise<SavedRoute[]>}
 */
export async function deleteSavedRoute(cityId, routeId) {
  const data = await requestJson(`/api/saved-routes/${cityId}/${routeId}`, {
    method: "DELETE",
  });
  return data.routes;
}

/**
 * @param {string} cityId
 * @param {boolean} [refresh]
 * @returns {Promise<{ alerts: any[], source: string, updatedAt: string }>}
 */
export async function fetchLiveAlerts(cityId, refresh = false) {
  const query = refresh ? "?refresh=1" : "";
  return requestJson(`/api/alerts/${cityId}${query}`);
}

/**
 * @param {string} cityId
 * @param {{ locationName: string, lineName: string, severity: "high"|"medium"|"low", title: string, description?: string }} body
 * @returns {Promise<{ verified: boolean, reportCount: number, requiredCount: number, locationName: string }>}
 */
export async function reportTransitAlert(cityId, body) {
  return requestJson(`/api/alerts/${cityId}/report`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

/**
 * @returns {Promise<{ totalUsers: number, usersLast24h: number, usersLast7d: number, totalSavedRoutes: number, openCarpoolRequests: number, totalCarpoolRequests: number, recentUsers: Array<{ name: string, email: string, createdAt: string }> }>}
 */
export async function fetchAdminStats() {
  return requestJson("/api/admin/stats");
}
