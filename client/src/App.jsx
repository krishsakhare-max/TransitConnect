import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import AuthScreen from "./components/Auth/AuthScreen.jsx";
import AlertsPanel from "./components/Alerts/AlertsPanel.jsx";
import CarpoolPanel from "./components/Carpool/CarpoolPanel.jsx";
import TabNav from "./components/Layout/TabNav.jsx";
import TopBar from "./components/Layout/TopBar.jsx";
import PlannerPanel from "./components/Planner/PlannerPanel.jsx";
import RoutesPanel from "./components/Planner/RoutesPanel.jsx";
import SavedRoutesPanel from "./components/SavedRoutes/SavedRoutesPanel.jsx";
import { fetchAdminStats, fetchLiveAlerts, reportTransitAlert } from "./api/client.js";
import { cityConfigs } from "./data/cities/index.js";
import { useCarpool } from "./hooks/useCarpool.js";
import { useSavedRoutes } from "./hooks/useSavedRoutes.js";
import { useSession } from "./hooks/useSession.js";
import { useStoredState } from "./hooks/useStoredState.js";
import {
  refineJourneysWithStreetDistances,
  resolveTransitLocation,
  resolveTransitLocationFromCoordinates,
  reverseGeocodeCoordinates,
} from "./lib/planner/index.js";

const TransitMap = lazy(() => import("./components/Map/TransitMap.jsx"));

export default function App() {
  const { user, booting, sessionNotice, login, register, logout } = useSession();

  const [themeMode, setThemeMode] = useStoredState("tc-theme", "dark");
  const [cityId, setCityId] = useStoredState("tc-city", "ahmedabad");
  const [cachedRoutesByCity, setCachedRoutesByCity] = useStoredState("tc-last-routes", {});
  const [followedLines, setFollowedLines] = useStoredState("tc-followed-lines", []);

  const [activeTab, setActiveTab] = useState("plan");
  const [aboutOpen, setAboutOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [adminStats, setAdminStats] = useState(null);
  const [adminError, setAdminError] = useState("");
  const [selectedCarpoolId, setSelectedCarpoolId] = useState(null);
  const [isOffline, setIsOffline] = useState(() => !navigator.onLine);
  const [gtfsByCity, setGtfsByCity] = useState({
    bangalore: { bus: null, metro: null },
    ahmedabad: { bus: null, metro: null },
  });
  const [poisByCity, setPoisByCity] = useState({
    bangalore: [],
    ahmedabad: [],
  });
  const [liveAlertsState, setLiveAlertsState] = useState({
    alerts: [],
    source: "loading",
    updatedAt: null,
    loading: false,
  });
  const [workerReadyByCity, setWorkerReadyByCity] = useState({});

  const workerRef = useRef(null);
  const pendingReqRef = useRef(new Map());
  const nextReqIdRef = useRef(1);

  const city = useMemo(() => cityConfigs[cityId] ?? cityConfigs.ahmedabad, [cityId]);

  const [originInput, setOriginInput] = useState(city.defaultOrigin);
  const [destinationInput, setDestinationInput] = useState(city.defaultDestination);
  const [departureMode, setDepartureMode] = useState("now");
  const [customTime, setCustomTime] = useState("09:00");
  const [selectedTag, setSelectedTag] = useState("fastest");
  const [planning, setPlanning] = useState(false);
  const [planError, setPlanError] = useState("");
  const [raptorPlanResult, setRaptorPlanResult] = useState(null);
  const [savingRoute, setSavingRoute] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState("");
  const [locating, setLocating] = useState(false);
  const [pickMode, setPickMode] = useState(null);
  const [liveLocation, setLiveLocation] = useState(null);
  const [droppedOrigin, setDroppedOrigin] = useState(null);
  const [droppedDestination, setDroppedDestination] = useState(null);

  const loadAlerts = useCallback(
    async (refresh = false) => {
      if (!user) return;
      setLiveAlertsState((prev) => ({ ...prev, loading: true }));
      try {
        const data = await fetchLiveAlerts(city.id, refresh);
        setLiveAlertsState({
          alerts: data.alerts?.length ? data.alerts : (city.alerts ?? []),
          source: data.alerts?.length ? data.source : "fallback",
          updatedAt: data.updatedAt ?? null,
          loading: false,
        });
      } catch {
        setLiveAlertsState({
          alerts: city.alerts ?? [],
          source: "fallback",
          updatedAt: null,
          loading: false,
        });
      }
    },
    [user, city.id, city.alerts],
  );

  useEffect(() => {
    loadAlerts(false);
  }, [loadAlerts]);

  const carpool = useCarpool(city.id, Boolean(user));
  const savedRoutes = useSavedRoutes(city.id, Boolean(user));

  // Initialize RAPTOR Web Worker
  useEffect(() => {
    const worker = new Worker(new URL("./lib/planner/raptor.worker.js", import.meta.url), {
      type: "module",
    });
    worker.onmessage = (event) => {
      const { id, ok, result, error, stopCount } = event.data ?? {};
      const resolver = pendingReqRef.current.get(id);
      if (resolver) {
        pendingReqRef.current.delete(id);
        if (ok) resolver.resolve({ result, stopCount });
        else resolver.reject(new Error(error || "Worker error"));
      }
    };
    workerRef.current = worker;
    setWorkerReadyByCity({});
    const pendingMap = pendingReqRef.current;
    return () => {
      worker.terminate();
      workerRef.current = null;
      pendingMap.clear();
    };
  }, []);

  const callWorker = useCallback((type, payload) => {
    return new Promise((resolve, reject) => {
      if (!workerRef.current) {
        reject(new Error("Routing worker not ready."));
        return;
      }
      const id = nextReqIdRef.current;
      nextReqIdRef.current += 1;
      pendingReqRef.current.set(id, { resolve, reject });
      workerRef.current.postMessage({ id, type, payload });
    });
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", themeMode);
  }, [themeMode]);

  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  useEffect(() => {
    setOriginInput(city.defaultOrigin);
    setDestinationInput(city.defaultDestination);
    setRaptorPlanResult(null);
    setPlanError("");
    setSaveFeedback("");
    setSelectedCarpoolId(null);
    setPickMode(null);
    setDroppedOrigin(null);
    setDroppedDestination(null);
  }, [city]);

  // Separate effect to always ensure POIs are loaded even if GTFS was already cached
  useEffect(() => {
    if ((poisByCity[city.id] ?? []).length > 0) return;
    let active = true;
    fetch(`/data/${city.id}-pois.json`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && Array.isArray(data?.pois)) {
          setPoisByCity((prev) => ({ ...prev, [city.id]: data.pois }));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [city.id, poisByCity]);

  // Load GTFS JSONs for active city and index them inside the Web Worker
  useEffect(() => {
    const current = gtfsByCity[city.id];
    if (current?.bus && workerReadyByCity[city.id]) return;
    let active = true;

    const loadAndIndex = async () => {
      let bus = current?.bus;
      let metro = current?.metro;
      if (!bus) {
        const urls =
          city.id === "bangalore"
            ? ["/data/bmtc-gtfs.json", "/data/bmrcl-gtfs.json", "/data/bangalore-pois.json"]
            : [
                "/data/ahmedabad-gtfs.json",
                "/data/ahmedabad-metro-gtfs.json",
                "/data/ahmedabad-pois.json",
              ];

        const [busData, metroData, poisData] = await Promise.all(
          urls.map((url) =>
            fetch(url)
              .then((res) => (res.ok ? res.json() : null))
              .catch(() => null),
          ),
        );
        bus = busData;
        metro = metroData;
        if (active) {
          setGtfsByCity((prev) => ({ ...prev, [city.id]: { bus, metro } }));
          if (Array.isArray(poisData?.pois)) {
            setPoisByCity((prev) => ({ ...prev, [city.id]: poisData.pois }));
          }
        }
      }

      if (active && (bus || metro) && !workerReadyByCity[city.id]) {
        try {
          await callWorker("LOAD_CITY", {
            cityId: city.id,
            feeds: [metro, bus].filter(Boolean),
          });
          if (active) {
            setWorkerReadyByCity((prev) => ({ ...prev, [city.id]: true }));
          }
        } catch {
          // Worker load error handled on plan
        }
      }
    };

    loadAndIndex();
    return () => {
      active = false;
    };
  }, [city.id, gtfsByCity, workerReadyByCity, callWorker]);

  const runPlan = useCallback(
    async ({
      originText = originInput,
      destinationText = destinationInput,
      pref = selectedTag,
      depMode = departureMode,
      depTime = customTime,
    } = {}) => {
      setPlanning(true);
      setPlanError("");
      setSaveFeedback("");

      try {
        const gtfsStops = [
          ...(gtfsByCity[city.id]?.metro?.stops ?? []),
          ...(gtfsByCity[city.id]?.bus?.stops ?? []),
          ...(poisByCity[city.id] ?? []),
        ];

        const [origRes, destRes] = await Promise.all([
          droppedOrigin && originText === droppedOrigin.label
            ? Promise.resolve(
                resolveTransitLocationFromCoordinates(
                  droppedOrigin.lat,
                  droppedOrigin.lng,
                  city.nodes,
                  droppedOrigin.label,
                ),
              )
            : resolveTransitLocation(originText, city.nodes, city.bounds, {
                areas: city.areas,
                places: city.places,
                gtfsStops,
                cityLabel: city.label,
              }),
          droppedDestination && destinationText === droppedDestination.label
            ? Promise.resolve(
                resolveTransitLocationFromCoordinates(
                  droppedDestination.lat,
                  droppedDestination.lng,
                  city.nodes,
                  droppedDestination.label,
                ),
              )
            : resolveTransitLocation(destinationText, city.nodes, city.bounds, {
                areas: city.areas,
                places: city.places,
                gtfsStops,
                cityLabel: city.label,
              }),
        ]);

        if (!origRes) {
          setPlanError(
            `Could not find "${originText}" in ${city.label}. Check the spelling, search for your area name, use live location (🎯), or drop a pin on the map (📌).`,
          );
          return null;
        }
        if (!destRes) {
          setPlanError(
            `Could not find "${destinationText}" in ${city.label}. Check the spelling, search for the area name, or drop a pin on the map (📌).`,
          );
          return null;
        }

        const originPoint = {
          id: origRes.matchedNode.id,
          name: origRes.input || origRes.matchedNode.name,
          lat: origRes.coordinates?.lat ?? origRes.matchedNode.lat,
          lng: origRes.coordinates?.lng ?? origRes.matchedNode.lng,
        };
        const destPoint = {
          id: destRes.matchedNode.id,
          name: destRes.input || destRes.matchedNode.name,
          lat: destRes.coordinates?.lat ?? destRes.matchedNode.lat,
          lng: destRes.coordinates?.lng ?? destRes.matchedNode.lng,
        };

        const departureAt = new Date();
        if (depMode === "custom" && depTime) {
          const [h, m] = depTime.split(":").map(Number);
          if (Number.isFinite(h) && Number.isFinite(m)) {
            departureAt.setHours(h, m, 0, 0);
          }
        }

        const ensureIndexAndPlan = async () => {
          if (!workerReadyByCity[city.id]) {
            const feeds = [gtfsByCity[city.id]?.metro, gtfsByCity[city.id]?.bus].filter(Boolean);
            if (feeds.length > 0) {
              await callWorker("LOAD_CITY", { cityId: city.id, feeds });
              setWorkerReadyByCity((prev) => ({ ...prev, [city.id]: true }));
            }
          }

          try {
            return await callWorker("PLAN", {
              cityId: city.id,
              origin: originPoint,
              destination: destPoint,
              departureAtIso: departureAt.toISOString(),
            });
          } catch (planErr) {
            if (String(planErr?.message || "").includes("not loaded")) {
              const feeds = [gtfsByCity[city.id]?.metro, gtfsByCity[city.id]?.bus].filter(Boolean);
              if (feeds.length > 0) {
                await callWorker("LOAD_CITY", { cityId: city.id, feeds });
                setWorkerReadyByCity((prev) => ({ ...prev, [city.id]: true }));
                return await callWorker("PLAN", {
                  cityId: city.id,
                  origin: originPoint,
                  destination: destPoint,
                  departureAtIso: departureAt.toISOString(),
                });
              }
            }
            throw planErr;
          }
        };

        const { result: rawResult } = await ensureIndexAndPlan();
        const result = await refineJourneysWithStreetDistances(rawResult);

        const enriched = {
          ...result,
          originPoint,
          destPoint,
        };
        setRaptorPlanResult(enriched);

        const serviceClosedNow = (result.warnings ?? []).some((w) =>
          w.startsWith("Service starts at"),
        );
        const chosen =
          serviceClosedNow && result.directAuto
            ? result.directAuto
            : (result.journeys.find((j) => j.tag === pref) ??
              result.journeys[0] ??
              result.directAuto);
        if (chosen) {
          setSelectedTag(chosen.tag);
          setCachedRoutesByCity((prev) => ({
            ...prev,
            [city.id]: {
              originId: originPoint.id,
              destinationId: destPoint.id,
              preference: chosen.tag === "least-walking" ? "least_walking" : chosen.tag,
              observedCrowd: "medium",
              totalMinutes: chosen.totalMin,
              totalFare: chosen.totalFare,
              summary: `${originPoint.name} → ${destPoint.name}: ${chosen.totalMin} min • ₹${chosen.totalFare}`,
              cachedAt: new Date().toISOString(),
            },
          }));
        }
        return enriched;
      } catch (err) {
        setPlanError(err?.message || "Unable to calculate route right now.");
        return null;
      } finally {
        setPlanning(false);
      }
    },
    [
      city,
      gtfsByCity,
      poisByCity,
      originInput,
      destinationInput,
      selectedTag,
      departureMode,
      customTime,
      droppedOrigin,
      droppedDestination,
      workerReadyByCity,
      callWorker,
      setCachedRoutesByCity,
    ],
  );

  const handleSwapLocations = useCallback(() => {
    setOriginInput(destinationInput);
    setDestinationInput(originInput);
    setDroppedOrigin(droppedDestination);
    setDroppedDestination(droppedOrigin);
  }, [originInput, destinationInput, droppedOrigin, droppedDestination]);

  const handleUseLiveLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setPlanError("Location is not supported by your browser.");
      return;
    }
    setLocating(true);
    setPlanError("");
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude } = pos.coords;
        const placeName = await reverseGeocodeCoordinates(latitude, longitude, city.nodes);
        setLiveLocation({ lat: latitude, lng: longitude });
        setDroppedOrigin({ lat: latitude, lng: longitude, label: placeName });
        setOriginInput(placeName);
        setLocating(false);
      },
      (err) => {
        setLocating(false);
        setPlanError(err?.message || "Unable to access your live location.");
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }, [city.nodes]);

  const handleMapPick = useCallback(
    async (target, lat, lng) => {
      const placeName = await reverseGeocodeCoordinates(lat, lng, city.nodes);
      if (target === "origin") {
        setDroppedOrigin({ lat, lng, label: placeName });
        setOriginInput(placeName);
      } else {
        setDroppedDestination({ lat, lng, label: placeName });
        setDestinationInput(placeName);
      }
      setPickMode(null);
      setActiveTab("plan");
    },
    [city.nodes],
  );

  const handleSaveRoute = async (payload) => {
    setSavingRoute(true);
    setSaveFeedback("");
    try {
      await savedRoutes.saveRoute(payload);
      setSaveFeedback("Saved");
    } catch (err) {
      setSaveFeedback(err?.message || "Could not save route.");
    } finally {
      setSavingRoute(false);
    }
  };

  const handleReuseSavedRoute = async (route) => {
    await savedRoutes.useRoute(route.id);
    setOriginInput(route.originId);
    setDestinationInput(route.destinationId);
    const tag = route.preference === "least_walking" ? "least-walking" : route.preference;
    setSelectedTag(tag);
    setActiveTab("plan");
    await runPlan({
      originText: route.originId,
      destinationText: route.destinationId,
      pref: tag,
    });
  };

  const handleToggleFollowLine = (line) => {
    setFollowedLines((prev) =>
      prev.includes(line) ? prev.filter((item) => item !== line) : [...prev, line],
    );
  };

  const handleReportAlert = async (payload) => {
    const result = await reportTransitAlert(city.id, payload);
    if (result.verified) {
      await loadAlerts(true);
    }
    return result;
  };

  const handleOpenAdminStats = async () => {
    setAdminOpen(true);
    setAdminError("");
    try {
      const stats = await fetchAdminStats();
      setAdminStats(stats);
    } catch (err) {
      setAdminError(err?.message || "Unable to load admin stats.");
    }
  };

  if (booting) {
    return (
      <main className="loading-shell" aria-busy="true">
        <p>Loading TransitConnect...</p>
      </main>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        onLogin={login}
        onRegister={register}
        sessionNotice={sessionNotice}
        themeMode={themeMode}
        onSetTheme={setThemeMode}
      />
    );
  }

  const activeGtfs = gtfsByCity[city.id] ?? { bus: null, metro: null };
  const cachedSnapshot = cachedRoutesByCity?.[city.id] ?? null;

  const serviceClosedNow = (raptorPlanResult?.warnings ?? []).some(
    (w) => w.startsWith("Service starts at") || w.startsWith("No transit"),
  );
  const allOptions = raptorPlanResult
    ? serviceClosedNow
      ? [raptorPlanResult.directAuto, raptorPlanResult.directTaxi].filter(Boolean)
      : [...(raptorPlanResult.journeys ?? []), raptorPlanResult.directAuto].filter(Boolean)
    : [];
  const selectedJourney = allOptions.find((j) => j.tag === selectedTag) ?? allOptions[0] ?? null;

  const isCurrentRouteSaved = Boolean(
    raptorPlanResult?.originPoint &&
    raptorPlanResult?.destPoint &&
    savedRoutes.routes.some(
      (r) =>
        r.originId === raptorPlanResult.originPoint.id &&
        r.destinationId === raptorPlanResult.destPoint.id,
    ),
  );

  return (
    <div className="app-shell">
      <TopBar
        cityId={city.id}
        onSelectCity={setCityId}
        user={user}
        onLogout={logout}
        themeMode={themeMode}
        onSetTheme={setThemeMode}
        isOffline={isOffline}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onOpenAboutData={() => setAboutOpen(true)}
        onOpenAdminStats={handleOpenAdminStats}
      />

      <main className={activeTab === "map" ? "workspace-main map-mode" : "workspace-main"}>
        {activeTab === "plan" ? (
          <PlannerPanel
            city={city}
            gtfsBundle={activeGtfs}
            pois={poisByCity[city.id] ?? []}
            originInput={originInput}
            destinationInput={destinationInput}
            onChangeOrigin={setOriginInput}
            onChangeDestination={setDestinationInput}
            onSelectOriginCoords={(coords) => setDroppedOrigin(coords)}
            onSelectDestinationCoords={(coords) => setDroppedDestination(coords)}
            onSwapLocations={handleSwapLocations}
            departureMode={departureMode}
            customTime={customTime}
            onChangeDepartureMode={setDepartureMode}
            onChangeCustomTime={setCustomTime}
            selectedTag={selectedTag}
            onSelectTag={setSelectedTag}
            onPlanRoute={() => runPlan()}
            onUseLiveLocation={handleUseLiveLocation}
            locating={locating}
            onPickOnMap={(target) => {
              setPickMode(target);
              setActiveTab("map");
            }}
            planning={planning}
            indexReady={Boolean(workerReadyByCity[city.id])}
            planError={planError}
            raptorResult={raptorPlanResult}
            selectedJourney={selectedJourney}
            cachedSnapshot={cachedSnapshot}
            onSaveRoute={handleSaveRoute}
            savingRoute={savingRoute}
            isSaved={isCurrentRouteSaved}
            saveFeedback={saveFeedback}
            onPreviewDaytime={() => {
              setDepartureMode("custom");
              setCustomTime("09:00");
              runPlan({ depMode: "custom", depTime: "09:00" });
            }}
            onViewOnMap={() => setActiveTab("map")}
          />
        ) : null}

        {activeTab === "map" ? (
          <Suspense fallback={<p className="surface-card">Loading map...</p>}>
            <TransitMap
              cityId={city.id}
              nodes={city.nodes}
              edges={city.edges}
              selectedJourney={selectedJourney}
              bounds={city.bounds}
              carpoolRequests={carpool.requests}
              selectedCarpoolId={selectedCarpoolId}
              onSelectCarpool={setSelectedCarpoolId}
              onJoinCarpool={carpool.joinRide}
              onLeaveCarpool={carpool.leaveRide}
              onCancelCarpool={carpool.cancelRide}
              gtfsData={activeGtfs.bus}
              metroGtfsData={activeGtfs.metro}
              pois={poisByCity[city.id] ?? []}
              pickMode={pickMode}
              onCancelPickMode={() => {
                setPickMode(null);
                setActiveTab("plan");
              }}
              onMapPick={handleMapPick}
              onSetOriginFromStop={(stop) => {
                setOriginInput(stop.name);
                setDroppedOrigin({ lat: stop.lat, lng: stop.lng, label: stop.name });
                setActiveTab("plan");
              }}
              onSetDestinationFromStop={(stop) => {
                setDestinationInput(stop.name);
                setDroppedDestination({ lat: stop.lat, lng: stop.lng, label: stop.name });
                setActiveTab("plan");
              }}
              onOpenAboutData={() => setAboutOpen(true)}
              liveLocation={liveLocation}
              droppedOrigin={droppedOrigin}
              droppedDestination={droppedDestination}
            />
          </Suspense>
        ) : null}

        {activeTab === "alerts" ? (
          <AlertsPanel
            city={city}
            alerts={liveAlertsState.alerts}
            source={liveAlertsState.source}
            updatedAt={liveAlertsState.updatedAt}
            loading={liveAlertsState.loading}
            onRefresh={() => loadAlerts(true)}
            onReportAlert={handleReportAlert}
            followedLines={followedLines}
            onToggleFollowLine={handleToggleFollowLine}
            onPlanAround={() => {
              setSelectedTag("least-walking");
              setActiveTab("plan");
            }}
          />
        ) : null}

        {activeTab === "saved" ? (
          <SavedRoutesPanel
            city={city}
            routes={savedRoutes.routes}
            loading={savedRoutes.loading}
            error={savedRoutes.error}
            busyId={savedRoutes.busyId}
            onReuseRoute={handleReuseSavedRoute}
            onDeleteRoute={savedRoutes.removeRoute}
            onGoToPlanner={() => setActiveTab("plan")}
          />
        ) : null}

        {activeTab === "routes" ? (
          <RoutesPanel
            city={city}
            gtfsBundle={activeGtfs}
            onOpenAboutData={() => setAboutOpen(true)}
          />
        ) : null}

        {activeTab === "carpool" ? (
          <CarpoolPanel
            city={city}
            requests={carpool.requests}
            loading={carpool.loading}
            error={carpool.error}
            busyId={carpool.busyId}
            journeyPlan={null}
            onCreateRide={carpool.createRide}
            onJoinRide={carpool.joinRide}
            onLeaveRide={carpool.leaveRide}
            onCancelRide={carpool.cancelRide}
            onFocusOnMap={(rideId) => {
              setSelectedCarpoolId(rideId);
              setActiveTab("map");
            }}
          />
        ) : null}
      </main>

      <TabNav
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        alertCount={liveAlertsState.alerts.length}
      />

      {aboutOpen ? (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="About transit data"
        >
          <div className="surface-card modal-card">
            <div className="section-header-row">
              <h2>About {city.label} transit data</h2>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setAboutOpen(false)}
                aria-label="Close"
              >
                ✕
              </button>
            </div>
            {activeGtfs.metro?.feedNote ? (
              <p className="caption">{activeGtfs.metro.feedNote}</p>
            ) : null}
            {activeGtfs.bus?.feedNote ? <p className="caption">{activeGtfs.bus.feedNote}</p> : null}
            <ul className="caption muted">
              {(city.dataSourceNotes ?? []).map((src) => (
                <li key={src.label}>
                  <strong>{src.label}:</strong> {src.description}
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}

      {adminOpen ? (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Admin statistics"
        >
          <div className="surface-card modal-card">
            <div className="section-header-row">
              <h2>App statistics</h2>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setAdminOpen(false)}
                aria-label="Close"
              >
                ✕
              </button>
            </div>
            {adminError ? (
              <p className="inline-alert error" role="alert">
                {adminError}
              </p>
            ) : !adminStats ? (
              <p className="caption muted">Loading stats...</p>
            ) : (
              <>
                <div className="alternatives-strip">
                  <div className="alt-card">
                    <span className="caption muted">Total users</span>
                    <strong>{adminStats.totalUsers}</strong>
                  </div>
                  <div className="alt-card">
                    <span className="caption muted">Last 24h</span>
                    <strong>{adminStats.usersLast24h}</strong>
                  </div>
                  <div className="alt-card">
                    <span className="caption muted">Last 7d</span>
                    <strong>{adminStats.usersLast7d}</strong>
                  </div>
                </div>
                <p className="caption muted">
                  Saved routes: {adminStats.totalSavedRoutes} • Open carpools:{" "}
                  {adminStats.openCarpoolRequests} / {adminStats.totalCarpoolRequests}
                </p>
                <ul className="compact-list">
                  {(adminStats.recentUsers ?? []).map((u) => (
                    <li key={u.email} className="compact-row caption">
                      <strong>{u.name}</strong> ({u.email})
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
