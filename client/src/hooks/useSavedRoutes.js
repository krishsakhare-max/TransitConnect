import { useCallback, useEffect, useState } from "react";
import {
  deleteSavedRoute,
  fetchSavedRoutes,
  touchSavedRoute,
  upsertSavedRoute,
} from "../api/client.js";

export function useSavedRoutes(cityId, enabled) {
  const [routes, setRoutes] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState(null);

  const reload = useCallback(async () => {
    if (!enabled) {
      return;
    }
    setLoading(true);
    try {
      const next = await fetchSavedRoutes(cityId);
      setRoutes(next);
      setError("");
    } catch (err) {
      setError(err?.message || "Unable to load saved routes.");
    } finally {
      setLoading(false);
    }
  }, [cityId, enabled]);

  useEffect(() => {
    if (!enabled) {
      setRoutes([]);
      setError("");
      return;
    }
    reload();
  }, [enabled, reload]);

  const saveRoute = useCallback(
    async (payload) => {
      setError("");
      const next = await upsertSavedRoute(cityId, payload);
      setRoutes(next);
      return next;
    },
    [cityId],
  );

  const useRoute = useCallback(
    async (routeId) => {
      setBusyId(routeId);
      setError("");
      try {
        const next = await touchSavedRoute(cityId, routeId);
        setRoutes(next);
      } catch (err) {
        setError(err?.message || "Unable to update saved route.");
        throw err;
      } finally {
        setBusyId(null);
      }
    },
    [cityId],
  );

  const removeRoute = useCallback(
    async (routeId) => {
      setBusyId(routeId);
      setError("");
      try {
        const next = await deleteSavedRoute(cityId, routeId);
        setRoutes(next);
      } catch (err) {
        setError(err?.message || "Unable to delete saved route.");
        throw err;
      } finally {
        setBusyId(null);
      }
    },
    [cityId],
  );

  return {
    routes,
    loading,
    error,
    busyId,
    reload,
    saveRoute,
    useRoute,
    removeRoute,
  };
}
