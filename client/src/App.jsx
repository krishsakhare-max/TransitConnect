import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import AuthScreen from "./components/Auth/AuthScreen.jsx";
import AlertsPanel from "./components/Alerts/AlertsPanel.jsx";
import CarpoolPanel from "./components/Carpool/CarpoolPanel.jsx";
import TabNav from "./components/Layout/TabNav.jsx";
import TopBar from "./components/Layout/TopBar.jsx";
import PlannerPanel from "./components/Planner/PlannerPanel.jsx";
import RoutesPanel from "./components/Planner/RoutesPanel.jsx";
import SavedRoutesPanel from "./components/SavedRoutes/SavedRoutesPanel.jsx";
import { cityConfigs } from "./data/cities/index.js";
import { useCarpool } from "./hooks/useCarpool.js";
import { useSavedRoutes } from "./hooks/useSavedRoutes.js";
import { useSession } from "./hooks/useSession.js";
import { useStoredState } from "./hooks/useStoredState.js";
import {
  planTransitJourney,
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
  const [selectedCarpoolId, setSelectedCarpoolId] = useState(null);
  const [isOffline, setIsOffline] = useState(() => !navigator.onLine);
  const [gtfsByCity, setGtfsByCity] = useState({
    bangalore: { bus: null, metro: null },
    ahmedabad: { bus: null, metro: null },
  });

  const city = useMemo(() => cityConfigs[cityId] ?? cityConfigs.ahmedabad, [cityId]);

  const [originInput, setOriginInput] = useState(city.defaultOrigin);
  const [destinationInput, setDestinationInput] = useState(city.defaultDestination);
  const [departureMode, setDepartureMode] = useState("now");
  const [customTime, setCustomTime] = useState("09:00");
  const [preference, setPreference] = useState("fastest");
  const [planning, setPlanning] = useState(false);
  const [planError, setPlanError] = useState("");
  const [alternativePlans, setAlternativePlans] = useState(null);
  const [savingRoute, setSavingRoute] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState("");
  const [locating, setLocating] = useState(false);
  const [pickMode, setPickMode] = useState(null);
  const [liveLocation, setLiveLocation] = useState(null);
  const [droppedOrigin, setDroppedOrigin] = useState(null);
  const [droppedDestination, setDroppedDestination] = useState(null);

  const carpool = useCarpool(city.id, Boolean(user));
  const savedRoutes = useSavedRoutes(city.id, Boolean(user));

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
    setAlternativePlans(null);
    setPlanError("");
    setSaveFeedback("");
    setSelectedCarpoolId(null);
    setPickMode(null);
    setDroppedOrigin(null);
    setDroppedDestination(null);
  }, [city]);

  useEffect(() => {
    const current = gtfsByCity[city.id];
    if (current?.bus) return;
    let active = true;
    const urls =
      city.id === "bangalore"
        ? ["/data/bmtc-gtfs.json", "/data/bmrcl-gtfs.json"]
        : ["/data/ahmedabad-gtfs.json", "/data/ahmedabad-metro-gtfs.json"];

    Promise.all(
      urls.map((url) =>
        fetch(url)
          .then((res) => (res.ok ? res.json() : null))
          .catch(() => null),
      ),
    ).then(([bus, metro]) => {
      if (active) {
        setGtfsByCity((prev) => ({
          ...prev,
          [city.id]: { bus, metro },
        }));
      }
    });

    return () => {
      active = false;
    };
  }, [city.id, gtfsByCity]);

  const runPlan = useCallback(
    async ({
      originText = originInput,
      destinationText = destinationInput,
      pref = preference,
      depMode = departureMode,
      depTime = customTime,
    } = {}) => {
      setPlanning(true);
      setPlanError("");
      setSaveFeedback("");

      try {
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
                cityLabel: city.label,
              }),
        ]);

        if (!origRes) {
          setPlanError(`Could not find "${originText}" in ${city.label}.`);
          return null;
        }
        if (!destRes) {
          setPlanError(`Could not find "${destinationText}" in ${city.label}.`);
          return null;
        }

        const departureAt = new Date();
        if (depMode === "custom" && depTime) {
          const [h, m] = depTime.split(":").map(Number);
          if (Number.isFinite(h) && Number.isFinite(m)) {
            departureAt.setHours(h, m, 0, 0);
          }
        }

        const buildForPref = (p) =>
          planTransitJourney({
            originId: origRes.matchedNode.id,
            destinationId: destRes.matchedNode.id,
            nodes: city.nodes,
            edges: city.edges,
            alerts: city.alerts,
            preference: p,
            observedCrowd: "medium",
            departureAt,
            preWalkMinutes: origRes.walkingMinutes ?? 0,
            preWalkLabel: origRes.matchType !== "exact" ? origRes.input : null,
            postWalkMinutes: destRes.walkingMinutes ?? 0,
            postWalkLabel: destRes.matchType !== "exact" ? destRes.input : null,
          });

        const plans = {
          fastest: buildForPref("fastest"),
          cheapest: buildForPref("cheapest"),
          least_walking: buildForPref("least_walking"),
        };

        setAlternativePlans(plans);
        const primaryPlan = plans[pref] ?? plans.fastest;

        if (primaryPlan) {
          setCachedRoutesByCity((prev) => ({
            ...prev,
            [city.id]: {
              originId: primaryPlan.origin.id,
              destinationId: primaryPlan.destination.id,
              preference: primaryPlan.preference,
              observedCrowd: primaryPlan.observedCrowd,
              totalMinutes: primaryPlan.totalMinutes,
              totalFare: primaryPlan.totalFare,
              safetyScore: primaryPlan.safetyScore,
              crowdLevel: primaryPlan.crowdLevel,
              summary: primaryPlan.summary,
              cachedAt: new Date().toISOString(),
            },
          }));
        }
        return primaryPlan;
      } finally {
        setPlanning(false);
      }
    },
    [
      city,
      originInput,
      destinationInput,
      preference,
      departureMode,
      customTime,
      droppedOrigin,
      droppedDestination,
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
    setPreference(route.preference);
    setActiveTab("plan");
    await runPlan({
      originText: route.originId,
      destinationText: route.destinationId,
      pref: route.preference,
    });
  };

  const handleToggleFollowLine = (line) => {
    setFollowedLines((prev) =>
      prev.includes(line) ? prev.filter((item) => item !== line) : [...prev, line],
    );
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

  const activePlan = alternativePlans?.[preference] ?? null;
  const activeGtfs = gtfsByCity[city.id] ?? { bus: null, metro: null };
  const cachedSnapshot = cachedRoutesByCity?.[city.id] ?? null;
  const isCurrentRouteSaved = Boolean(
    activePlan &&
    savedRoutes.routes.some(
      (r) =>
        r.originId === activePlan.origin.id &&
        r.destinationId === activePlan.destination.id &&
        r.preference === activePlan.preference,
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
      />

      <main className={activeTab === "map" ? "workspace-main map-mode" : "workspace-main"}>
        {activeTab === "plan" ? (
          <PlannerPanel
            city={city}
            originInput={originInput}
            destinationInput={destinationInput}
            onChangeOrigin={setOriginInput}
            onChangeDestination={setDestinationInput}
            onSwapLocations={handleSwapLocations}
            departureMode={departureMode}
            customTime={customTime}
            onChangeDepartureMode={setDepartureMode}
            onChangeCustomTime={setCustomTime}
            preference={preference}
            onChangePreference={setPreference}
            onPlanRoute={() => runPlan()}
            onUseLiveLocation={handleUseLiveLocation}
            locating={locating}
            onPickOnMap={(target) => {
              setPickMode(target);
              setActiveTab("map");
            }}
            planning={planning}
            planError={planError}
            alternativePlans={alternativePlans}
            journeyPlan={activePlan}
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
          />
        ) : null}

        {activeTab === "map" ? (
          <Suspense fallback={<p className="surface-card">Loading map...</p>}>
            <TransitMap
              cityId={city.id}
              nodes={city.nodes}
              edges={city.edges}
              routeNodeIds={activePlan?.routeNodeIds ?? []}
              bounds={city.bounds}
              carpoolRequests={carpool.requests}
              selectedCarpoolId={selectedCarpoolId}
              onSelectCarpool={setSelectedCarpoolId}
              onJoinCarpool={carpool.joinRide}
              onLeaveCarpool={carpool.leaveRide}
              onCancelCarpool={carpool.cancelRide}
              gtfsData={activeGtfs.bus}
              pickMode={pickMode}
              onCancelPickMode={() => {
                setPickMode(null);
                setActiveTab("plan");
              }}
              onMapPick={handleMapPick}
              onSetOriginFromStop={(stop) => {
                setOriginInput(stop.name);
                setDroppedOrigin(null);
                setActiveTab("plan");
              }}
              onSetDestinationFromStop={(stop) => {
                setDestinationInput(stop.name);
                setDroppedDestination(null);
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
            followedLines={followedLines}
            onToggleFollowLine={handleToggleFollowLine}
            onPlanAround={() => {
              setPreference("least_walking");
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
            journeyPlan={activePlan}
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
        alertCount={city.alerts?.length ?? 0}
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
    </div>
  );
}
