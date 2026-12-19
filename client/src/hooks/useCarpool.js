import { useCallback, useEffect, useState } from "react";
import {
  acceptCarpoolRequest,
  cancelCarpoolRequest,
  createCarpoolRequest,
  fetchCarpoolRequests,
  leaveCarpoolRequest,
} from "../api/client.js";

const POLL_INTERVAL_MS = 30000;

export function useCarpool(cityId, enabled) {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState(null);

  const reload = useCallback(
    async ({ silent = false } = {}) => {
      if (!enabled) {
        return;
      }
      if (!silent) {
        setLoading(true);
      }
      try {
        const next = await fetchCarpoolRequests(cityId);
        setRequests(next);
        setError("");
      } catch (err) {
        setError(err?.message || "Unable to load carpool rides.");
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [cityId, enabled],
  );

  useEffect(() => {
    if (!enabled) {
      setRequests([]);
      setError("");
      return;
    }

    reload();

    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        reload({ silent: true });
      }
    }, POLL_INTERVAL_MS);

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        reload({ silent: true });
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [enabled, reload]);

  const createRide = useCallback(
    async (payload) => {
      setError("");
      const data = await createCarpoolRequest(cityId, payload);
      setRequests(data.requests);
      return data.request;
    },
    [cityId],
  );

  const joinRide = useCallback(
    async (requestId) => {
      setBusyId(requestId);
      setError("");
      try {
        const next = await acceptCarpoolRequest(cityId, requestId);
        setRequests(next);
      } catch (err) {
        setError(err?.message || "Unable to join carpool ride.");
        throw err;
      } finally {
        setBusyId(null);
      }
    },
    [cityId],
  );

  const leaveRide = useCallback(
    async (requestId) => {
      setBusyId(requestId);
      setError("");
      try {
        const next = await leaveCarpoolRequest(cityId, requestId);
        setRequests(next);
      } catch (err) {
        setError(err?.message || "Unable to leave carpool ride.");
        throw err;
      } finally {
        setBusyId(null);
      }
    },
    [cityId],
  );

  const cancelRide = useCallback(
    async (requestId) => {
      setBusyId(requestId);
      setError("");
      try {
        const next = await cancelCarpoolRequest(cityId, requestId);
        setRequests(next);
      } catch (err) {
        setError(err?.message || "Unable to cancel carpool ride.");
        throw err;
      } finally {
        setBusyId(null);
      }
    },
    [cityId],
  );

  return {
    requests,
    loading,
    error,
    busyId,
    reload,
    createRide,
    joinRide,
    leaveRide,
    cancelRide,
  };
}
