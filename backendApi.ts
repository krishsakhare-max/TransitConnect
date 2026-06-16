import type { CarpoolRequest, SavedRoute } from "./types";

const getApiBaseUrl = () =>
  (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.[
    "VITE_API_BASE_URL"
  ]?.trim() ?? "";

const apiBaseUrl = getApiBaseUrl();

const hasBackendApi = () => apiBaseUrl.length > 0;

const requestJson = async <T,>(
  path: string,
  init?: RequestInit,
): Promise<T | null> => {
  if (!hasBackendApi()) {
    return null;
  }

  try {
    const response = await fetch(`${apiBaseUrl}${path}`, {
      headers: {
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
      ...init,
    });

    if (!response.ok) {
      return null;
    }

    return (await response.json()) as T;
  } catch {
    return null;
  }
};

export const isBackendConfigured = hasBackendApi;

export const fetchCarpoolRequests = async (cityId: string) => {
  const payload = await requestJson<{ requests: CarpoolRequest[] }>(`/api/carpool/${cityId}`);
  return payload?.requests ?? null;
};

export const createCarpoolRequest = async (cityId: string, request: CarpoolRequest) => {
  const payload = await requestJson<{ requests: CarpoolRequest[] }>(`/api/carpool/${cityId}`, {
    method: "POST",
    body: JSON.stringify(request),
  });
  return payload?.requests ?? null;
};

export const acceptCarpoolRequest = async (
  cityId: string,
  requestId: string,
  acceptance: { riderName: string; riderEmail: string; acceptedAt: string },
) => {
  const payload = await requestJson<{ requests: CarpoolRequest[] }>(
    `/api/carpool/${cityId}/${requestId}/accept`,
    {
      method: "POST",
      body: JSON.stringify(acceptance),
    },
  );
  return payload?.requests ?? null;
};

export const fetchSavedRoutes = async (cityId: string) => {
  const payload = await requestJson<{ routes: SavedRoute[] }>(`/api/saved-routes/${cityId}`);
  return payload?.routes ?? null;
};

export const upsertSavedRoute = async (cityId: string, route: SavedRoute) => {
  const payload = await requestJson<{ routes: SavedRoute[] }>(`/api/saved-routes/${cityId}`, {
    method: "POST",
    body: JSON.stringify(route),
  });
  return payload?.routes ?? null;
};

export const touchSavedRoute = async (cityId: string, routeId: string) => {
  const payload = await requestJson<{ routes: SavedRoute[] }>(
    `/api/saved-routes/${cityId}/${routeId}/use`,
    {
      method: "POST",
    },
  );
  return payload?.routes ?? null;
};
