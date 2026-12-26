import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpDown,
  Bus,
  Car,
  ChevronDown,
  ChevronUp,
  Clock,
  Crosshair,
  Footprints,
  Map as MapIcon,
  MapPin,
  RefreshCw,
  Star,
  TrainFront,
} from "lucide-react";
import { formatCurrency, formatMinutes, searchNominatimPlaces } from "../../lib/planner/index.js";
import RouteBullet from "../Layout/RouteBullet.jsx";

function ModeIcon({ mode }) {
  if (mode === "metro") return <TrainFront size={16} strokeWidth={1.5} />;
  if (mode === "brts" || mode === "bus") return <Bus size={16} strokeWidth={1.5} />;
  if (mode === "walk") return <Footprints size={16} strokeWidth={1.5} />;
  return <Car size={16} strokeWidth={1.5} />;
}

function getTransitModeLabel(mode, cityId) {
  if (mode === "metro") return "Metro";
  if (mode === "brts") return "BRTS";
  if (mode === "bus") return cityId === "ahmedabad" ? "AMTS Bus" : "BMTC Bus";
  return mode;
}

function formatLegDistance(distanceM) {
  const m = Math.round(distanceM);
  if (m < 1000) return `${m} m`;
  return `${(m / 1000).toFixed(1)} km`;
}

const TAG_LABELS = {
  fastest: "Fastest",
  cheapest: "Cheapest",
  "least-walking": "Least walking",
  auto: "Direct Auto",
  taxi: "Direct Taxi",
};

function LocationField({
  id,
  dotClass,
  label,
  placeholder,
  value,
  onChange,
  onSelectSuggestion,
  localIndex,
  city,
  extraButtons,
}) {
  const [open, setOpen] = useState(false);
  const [remoteResults, setRemoteResults] = useState([]);
  const wrapRef = useRef(null);

  useEffect(() => {
    const onDocClick = (event) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const localMatches = useMemo(() => {
    const q = value.trim().toLowerCase();
    if (!q) return localIndex.slice(0, 8);
    const exact = [];
    const starts = [];
    const contains = [];
    for (const item of localIndex) {
      const lowerName = item.name.toLowerCase();
      if (lowerName === q) {
        exact.push(item);
      } else if (lowerName.startsWith(q)) {
        starts.push(item);
      } else if (item.searchText.includes(q)) {
        contains.push(item);
      }
    }
    return [...exact, ...starts, ...contains].slice(0, 10);
  }, [value, localIndex]);

  useEffect(() => {
    const q = value.trim();
    if (!open || q.length < 3 || localMatches.length >= 5) {
      setRemoteResults([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      const hits = await searchNominatimPlaces(q, city.bounds, city.label);
      setRemoteResults(hits);
    }, 320);
    return () => window.clearTimeout(timer);
  }, [value, open, localMatches.length, city.bounds, city.label]);

  const combined = useMemo(() => {
    const seen = new Set(localMatches.map((m) => m.name.toLowerCase()));
    const extra = remoteResults.filter((r) => !seen.has(r.name.toLowerCase()));
    return [...localMatches, ...extra].slice(0, 8);
  }, [localMatches, remoteResults]);

  return (
    <div className="autocomplete-wrap" ref={wrapRef}>
      <div className="input-with-icons">
        <span className={`dot-indicator ${dotClass}`} aria-hidden="true" />
        <label htmlFor={id} className="sr-only">
          {label}
        </label>
        <input
          id={id}
          value={value}
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            onChange(event.target.value);
            onSelectSuggestion(null);
            setOpen(true);
          }}
          placeholder={placeholder}
          autoComplete="off"
          required
        />
        {extraButtons}
      </div>

      {open && combined.length > 0 ? (
        <ul className="autocomplete-dropdown" role="listbox" aria-label={`${label} suggestions`}>
          {combined.map((item, idx) => (
            <li key={`${item.name}-${idx}`}>
              <button
                type="button"
                className="autocomplete-option"
                onClick={() => {
                  onChange(item.name);
                  onSelectSuggestion(
                    typeof item.lat === "number" && typeof item.lng === "number"
                      ? { lat: item.lat, lng: item.lng, label: item.name }
                      : null,
                  );
                  setOpen(false);
                }}
              >
                <span className="autocomplete-name">{item.name}</span>
                {item.subtitle ? <span className="caption muted">{item.subtitle}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export default function PlannerPanel({
  city,
  gtfsBundle,
  pois = [],
  originInput,
  destinationInput,
  onChangeOrigin,
  onChangeDestination,
  onSelectOriginCoords,
  onSelectDestinationCoords,
  onSwapLocations,
  departureMode,
  customTime,
  onChangeDepartureMode,
  onChangeCustomTime,
  onSelectTag,
  onPlanRoute,
  onUseLiveLocation,
  locating,
  onPickOnMap,
  planning,
  indexReady,
  planError,
  raptorResult,
  selectedJourney,
  cachedSnapshot,
  onSaveRoute,
  savingRoute,
  isSaved,
  saveFeedback,
  onPreviewDaytime,
  onViewOnMap,
}) {
  const [expandedLegs, setExpandedLegs] = useState({});

  const localIndex = useMemo(() => {
    const items = [];
    const seen = new Set();
    const pushItem = (name, subtitle, lat, lng, aliases = []) => {
      if (!name) return;
      const key = name.trim().toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      items.push({
        name: name.trim(),
        subtitle,
        lat,
        lng,
        searchText: [name, ...aliases].join(" ").toLowerCase(),
      });
    };

    for (const node of city.nodes ?? []) {
      pushItem(node.name, node.zone || node.kind, node.lat, node.lng, node.aliases);
    }
    for (const area of city.areas ?? []) {
      pushItem(area.name, `${area.zone || "Area"}`, null, null, area.aliases);
    }
    for (const place of city.places ?? []) {
      pushItem(place.name, place.category || place.zone || "Landmark", null, null, place.aliases);
    }
    for (const stop of gtfsBundle?.metro?.stops ?? []) {
      pushItem(stop.name, "Metro station", stop.lat, stop.lng);
    }
    for (const stop of gtfsBundle?.bus?.stops ?? []) {
      pushItem(stop.name, "Bus / BRTS stop", stop.lat, stop.lng);
    }
    for (const poi of pois) {
      pushItem(poi.name, poi.category || "Landmark", poi.lat, poi.lng);
    }

    return items;
  }, [city.nodes, city.areas, city.places, gtfsBundle, pois]);

  const toggleDetails = (legKey) => {
    setExpandedLegs((prev) => ({ ...prev, [legKey]: !prev[legKey] }));
  };

  const warnings = selectedJourney?.warnings?.length
    ? selectedJourney.warnings
    : (raptorResult?.warnings ?? []);
  const serviceClosedNow = warnings.some(
    (w) => w.startsWith("Service starts at") || w.startsWith("No transit"),
  );
  const options = raptorResult
    ? serviceClosedNow
      ? [raptorResult.directAuto, raptorResult.directTaxi].filter(Boolean)
      : [...(raptorResult.journeys ?? []), raptorResult.directAuto].filter(Boolean)
    : [];

  return (
    <section className="plan-screen" aria-label="Plan a trip">
      <div className="surface-card planner-card">
        <h1 className="screen-title">Where to?</h1>

        <form
          className="compact-planner-form"
          onSubmit={(event) => {
            event.preventDefault();
            onPlanRoute();
          }}
        >
          <div className="route-fields-row">
            <div className="stacked-inputs">
              <span className="connector-line" aria-hidden="true" />
              <LocationField
                id="planner-origin"
                dotClass="origin"
                label="From"
                placeholder="From: area, landmark, stop, or address"
                value={originInput}
                onChange={onChangeOrigin}
                onSelectSuggestion={(coords) => onSelectOriginCoords?.(coords)}
                localIndex={localIndex}
                city={city}
                extraButtons={
                  <>
                    <button
                      type="button"
                      className="field-icon-btn"
                      disabled={locating}
                      onClick={onUseLiveLocation}
                      aria-label="Use my live location"
                      title="Use live location"
                    >
                      {locating ? "…" : <Crosshair size={20} strokeWidth={1.5} />}
                    </button>
                    <button
                      type="button"
                      className="field-icon-btn"
                      onClick={() => onPickOnMap("origin")}
                      aria-label="Pick starting point on map"
                      title="Pick on map"
                    >
                      <MapPin size={20} strokeWidth={1.5} />
                    </button>
                  </>
                }
              />

              <LocationField
                id="planner-destination"
                dotClass="dest"
                label="To"
                placeholder="To: area, landmark, stop, or address"
                value={destinationInput}
                onChange={onChangeDestination}
                onSelectSuggestion={(coords) => onSelectDestinationCoords?.(coords)}
                localIndex={localIndex}
                city={city}
                extraButtons={
                  <button
                    type="button"
                    className="field-icon-btn"
                    onClick={() => onPickOnMap("destination")}
                    aria-label="Pick destination on map"
                    title="Pick on map"
                  >
                    <MapPin size={20} strokeWidth={1.5} />
                  </button>
                }
              />
            </div>

            <button
              type="button"
              className="swap-circle-btn"
              onClick={onSwapLocations}
              aria-label="Swap From and To"
              title="Swap"
            >
              <ArrowUpDown size={16} strokeWidth={1.5} />
            </button>
          </div>

          <div className="planner-chips-row">
            <button
              type="button"
              className="compact-chip"
              onClick={() => onChangeDepartureMode(departureMode === "now" ? "custom" : "now")}
            >
              <Clock size={14} strokeWidth={1.5} />
              <span>{departureMode === "now" ? "Leave now" : customTime}</span>
              <ChevronDown size={14} strokeWidth={1.5} />
            </button>
            {departureMode === "custom" ? (
              <input
                type="time"
                aria-label="Departure time"
                value={customTime}
                onChange={(event) => onChangeCustomTime(event.target.value)}
              />
            ) : null}
          </div>

          <button type="submit" className="primary-cta" disabled={planning || !indexReady}>
            {!indexReady ? "Loading timetable..." : planning ? "Finding routes..." : "Find route"}
          </button>
        </form>

        {planError ? (
          <p className="inline-alert error" role="alert">
            {planError}
          </p>
        ) : null}
      </div>

      {raptorResult && selectedJourney ? (
        <div className="results-stack" aria-live="polite">
          {warnings.length > 0 ? (
            <div className="inline-alert warning" role="note">
              <div className="alert-headline">{warnings.join(" • ")}</div>
              {raptorResult.directAuto ? (
                <div className="alert-actions">
                  <span className="notice-chip">
                    <Car size={14} strokeWidth={1.5} /> Auto{" "}
                    {formatCurrency(raptorResult.directAuto.totalFare)} ·{" "}
                    {raptorResult.directAuto.totalMin}m
                  </span>
                  <span className="notice-chip">
                    <Car size={14} strokeWidth={1.5} /> Taxi{" "}
                    {formatCurrency(raptorResult.directAuto.taxiFare)} ·{" "}
                    {raptorResult.directAuto.taxiMin}m
                  </span>
                  {onPreviewDaytime ? (
                    <button type="button" className="text-link-btn" onClick={onPreviewDaytime}>
                      Preview 9:00 am
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {options.length > 0 ? (
            <div className="alternatives-strip" role="tablist" aria-label="Route options">
              {options.map((opt) => {
                const isSelected = selectedJourney.tag === opt.tag;
                return (
                  <button
                    key={opt.tag}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    className={isSelected ? "alt-card active" : "alt-card"}
                    onClick={() => onSelectTag(opt.tag)}
                  >
                    <span className="caption">
                      {opt.tag === "auto"
                        ? opt.isNight
                          ? "Auto now (+25% night)"
                          : "Auto now"
                        : opt.tag === "taxi"
                          ? opt.isNight
                            ? "Taxi now (+25% night)"
                            : "Taxi now"
                          : opt.tag === "fastest" &&
                              raptorResult.directAuto &&
                              raptorResult.directAuto.totalMin < opt.totalMin
                            ? "Fastest transit"
                            : (TAG_LABELS[opt.tag] ?? opt.tag)}
                    </span>
                    <strong>{formatMinutes(opt.totalMin)}</strong>
                    <span className="caption">
                      {formatCurrency(opt.totalFare)} • {opt.transfers} xfer • {opt.arriveTime}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}

          <div className="surface-card results-card">
            <div className="results-header">
              <div>
                <div className="results-time-range">
                  {selectedJourney.departTime} → {selectedJourney.arriveTime}
                </div>
                <div className="caption muted">
                  {formatMinutes(selectedJourney.totalMin)} •{" "}
                  {formatCurrency(selectedJourney.totalFare)} • {selectedJourney.transfers} transfer
                  {selectedJourney.transfers === 1 ? "" : "s"}
                  {selectedJourney.walkMeters > 0
                    ? ` • ${Math.round(selectedJourney.walkMeters)} m walk`
                    : ""}
                </div>
              </div>

              <div className="results-header-icons">
                {onViewOnMap ? (
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="View route on map"
                    title="View route on map"
                    onClick={onViewOnMap}
                  >
                    <MapIcon size={16} strokeWidth={1.5} />
                  </button>
                ) : null}
                {raptorResult.originPoint && raptorResult.destPoint ? (
                  <button
                    type="button"
                    className={isSaved ? "icon-btn active" : "icon-btn"}
                    disabled={savingRoute}
                    aria-label="Save this route"
                    title={saveFeedback || "Save route"}
                    onClick={() =>
                      onSaveRoute({
                        label: `${raptorResult.originPoint.name} → ${raptorResult.destPoint.name}`,
                        originId: raptorResult.originPoint.id,
                        destinationId: raptorResult.destPoint.id,
                        preference:
                          selectedJourney.tag === "least-walking"
                            ? "least_walking"
                            : selectedJourney.tag === "auto"
                              ? "fastest"
                              : selectedJourney.tag,
                        observedCrowd: "medium",
                      })
                    }
                  >
                    <Star
                      size={16}
                      strokeWidth={1.5}
                      fill={isSaved ? "currentColor" : "none"}
                    />
                  </button>
                ) : null}
              </div>
            </div>

            {saveFeedback ? (
              <p className="caption accent-text" role="status">
                {saveFeedback}
              </p>
            ) : null}

            <ol className="timeline-list">
              {selectedJourney.legs.map((leg, idx) => {
                const legKey = `${leg.mode}-${leg.routeName}-${idx}`;
                const isOpen = Boolean(expandedLegs[legKey]);
                const prevTransit = selectedJourney.legs
                  .slice(0, idx)
                  .reverse()
                  .find((l) => l.mode === "metro" || l.mode === "brts" || l.mode === "bus");
                const isTransit = leg.mode === "metro" || leg.mode === "brts" || leg.mode === "bus";
                const isTransfer = Boolean(isTransit && prevTransit);
                const hasDetails = leg.stopsCount > 0 || (leg.intermediateStops?.length ?? 0) > 0;

                return (
                  <li key={legKey} className="timeline-item">
                    {isTransit ? (
                      <RouteBullet name={leg.routeName} mode={leg.mode} tileOnly />
                    ) : (
                      <span className={`mode-dot ${leg.mode}`} aria-hidden="true">
                        <ModeIcon mode={leg.mode} />
                      </span>
                    )}
                    <div className="timeline-body">
                      {isTransfer ? (
                        <div className="caption">
                          <RefreshCw size={12} strokeWidth={1.5} />{" "}
                          {getTransitModeLabel(prevTransit.mode, city.id)} →{" "}
                          {getTransitModeLabel(leg.mode, city.id)} • Switch to {leg.routeName} at{" "}
                          {leg.from}
                        </div>
                      ) : null}

                      <div className="timeline-main-row">
                        <div>
                          <strong>{leg.routeName}</strong>{" "}
                          {leg.headsign ? (
                            <span className="caption muted">({leg.headsign})</span>
                          ) : null}{" "}
                          <span className="caption muted">
                            {leg.from} → {leg.to}
                          </span>
                        </div>
                        <span className="caption">
                          {leg.departTime} – {leg.arriveTime}
                        </span>
                      </div>

                      <div className="caption muted">
                        {leg.durationMin} min
                        {leg.stopsCount > 0
                          ? ` • ${leg.stopsCount} stop${leg.stopsCount === 1 ? "" : "s"}`
                          : ""}
                        {leg.distanceM > 0 &&
                        (leg.mode === "walk" || leg.mode === "auto" || leg.mode === "taxi")
                          ? ` • ${formatLegDistance(leg.distanceM)}`
                          : ""}
                        {leg.fare > 0 ? ` • ${formatCurrency(leg.fare)}` : ""}
                      </div>

                      {hasDetails ? (
                        <>
                          <button
                            type="button"
                            className="details-toggle"
                            onClick={() => toggleDetails(legKey)}
                            aria-expanded={isOpen}
                          >
                            {isOpen ? (
                              <>
                                Hide stops <ChevronUp size={13} strokeWidth={1.5} />
                              </>
                            ) : (
                              <>
                                Stops ({leg.intermediateStops?.length ?? leg.stopsCount}){" "}
                                <ChevronDown size={13} strokeWidth={1.5} />
                              </>
                            )}
                          </button>
                          {isOpen ? (
                            <div className="timeline-details caption muted">
                              {leg.intermediateStops?.length > 0
                                ? `Via: ${leg.intermediateStops.join(" → ")}`
                                : `${leg.from} → ${leg.to}`}
                            </div>
                          ) : null}
                        </>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      ) : cachedSnapshot ? (
        <div className="surface-card">
          <div className="caption muted">Last cached route</div>
          <strong>{cachedSnapshot.summary}</strong>
        </div>
      ) : null}
    </section>
  );
}
