import { mergeCityFeeds, planRaptorJourneys } from "./raptor.js";

const indexCache = new Map();

self.addEventListener("message", (event) => {
  const { id, type, payload } = event.data ?? {};

  try {
    if (type === "LOAD_CITY") {
      const { cityId, feeds } = payload;
      const merged = mergeCityFeeds(feeds);
      indexCache.set(cityId, merged);
      self.postMessage({ id, ok: true, stopCount: merged?.stops?.length ?? 0 });
      return;
    }

    if (type === "PLAN") {
      const { cityId, origin, destination, departureAtIso, config } = payload;
      const index = indexCache.get(cityId);
      if (!index) {
        self.postMessage({ id, ok: false, error: `City index for ${cityId} is not loaded.` });
        return;
      }
      const result = planRaptorJourneys({
        origin,
        destination,
        departureAt: departureAtIso ? new Date(departureAtIso) : new Date(),
        index,
        config,
      });
      self.postMessage({ id, ok: true, result });
    }
  } catch (err) {
    self.postMessage({ id, ok: false, error: err?.message || "RAPTOR worker error" });
  }
});
