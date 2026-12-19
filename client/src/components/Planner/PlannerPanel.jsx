import { useState } from "react";
import {
  PREFERENCE_OPTIONS,
  formatClock,
  formatCurrency,
  formatMinutes,
  getCrowdLevelLabel,
} from "../../lib/planner/index.js";

const MODE_ICON = {
  metro: "🚇",
  bus: "🚌",
  walk: "🚶",
};

export default function PlannerPanel({
  city,
  originInput,
  destinationInput,
  onChangeOrigin,
  onChangeDestination,
  onSwapLocations,
  departureMode,
  customTime,
  onChangeDepartureMode,
  onChangeCustomTime,
  preference,
  onChangePreference,
  onPlanRoute,
  onUseLiveLocation,
  locating,
  onPickOnMap,
  planning,
  planError,
  alternativePlans,
  journeyPlan,
  cachedSnapshot,
  onSaveRoute,
  savingRoute,
  isSaved,
  saveFeedback,
  onPreviewDaytime,
}) {
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [showOptions, setShowOptions] = useState(false);
  const [expandedLegs, setExpandedLegs] = useState({});

  const toggleDetails = (legId) => {
    setExpandedLegs((prev) => ({ ...prev, [legId]: !prev[legId] }));
  };

  const activePlan = alternativePlans?.[preference] ?? journeyPlan;
  const firstSegment = activePlan?.segments?.[0];
  const lastSegment = activePlan?.segments?.[activePlan.segments.length - 1];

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
          <div className="stacked-inputs">
            <div className="input-with-icons">
              <span className="dot-indicator origin" aria-hidden="true" />
              <label htmlFor="planner-origin" className="sr-only">
                From
              </label>
              <input
                id="planner-origin"
                list="city-stops-datalist"
                value={originInput}
                onChange={(event) => onChangeOrigin(event.target.value)}
                placeholder="From: stop, area, or address"
                required
              />
              <button
                type="button"
                className="field-icon-btn"
                disabled={locating}
                onClick={onUseLiveLocation}
                aria-label="Use my live location"
                title="Use live location"
              >
                {locating ? "…" : "🎯"}
              </button>
              <button
                type="button"
                className="field-icon-btn"
                onClick={() => onPickOnMap("origin")}
                aria-label="Pick starting point on map"
                title="Pick on map"
              >
                📌
              </button>
            </div>

            <div className="swap-divider">
              <button
                type="button"
                className="swap-circle-btn"
                onClick={onSwapLocations}
                aria-label="Swap From and To"
                title="Swap"
              >
                ⇅
              </button>
            </div>

            <div className="input-with-icons">
              <span className="dot-indicator dest" aria-hidden="true" />
              <label htmlFor="planner-destination" className="sr-only">
                To
              </label>
              <input
                id="planner-destination"
                list="city-stops-datalist"
                value={destinationInput}
                onChange={(event) => onChangeDestination(event.target.value)}
                placeholder="To: destination stop or area"
                required
              />
              <button
                type="button"
                className="field-icon-btn"
                onClick={() => onPickOnMap("destination")}
                aria-label="Pick destination on map"
                title="Pick on map"
              >
                📌
              </button>
            </div>
          </div>

          <datalist id="city-stops-datalist">
            {city.nodes.map((node) => (
              <option key={node.id} value={node.name} />
            ))}
          </datalist>

          <div className="planner-chips-row">
            <button
              type="button"
              className="compact-chip"
              aria-expanded={showTimePicker}
              onClick={() => setShowTimePicker((prev) => !prev)}
            >
              🕒 {departureMode === "now" ? "Leave now" : customTime} ▾
            </button>

            <button
              type="button"
              className="compact-chip"
              aria-expanded={showOptions}
              onClick={() => setShowOptions((prev) => !prev)}
            >
              ⚙ {PREFERENCE_OPTIONS.find((p) => p.id === preference)?.label ?? "Fastest"} ▾
            </button>
          </div>

          {showTimePicker ? (
            <div className="disclosure-box">
              <div className="pill-row">
                <button
                  type="button"
                  className={departureMode === "now" ? "pill-chip active" : "pill-chip"}
                  onClick={() => {
                    onChangeDepartureMode("now");
                    setShowTimePicker(false);
                  }}
                >
                  Leave now
                </button>
                <input
                  type="time"
                  aria-label="Departure time"
                  value={customTime}
                  onChange={(event) => {
                    onChangeDepartureMode("custom");
                    onChangeCustomTime(event.target.value);
                  }}
                />
              </div>
            </div>
          ) : null}

          {showOptions ? (
            <div className="disclosure-box" role="group" aria-label="Route preference">
              <div className="segmented-control">
                {PREFERENCE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={preference === opt.id ? "segment-btn active" : "segment-btn"}
                    onClick={() => onChangePreference(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <button type="submit" className="primary-cta" disabled={planning}>
            {planning ? "Finding route..." : "Find route"}
          </button>
        </form>

        {planError ? (
          <p className="inline-alert error" role="alert">
            {planError}
          </p>
        ) : null}
      </div>

      {activePlan ? (
        <div className="results-stack" aria-live="polite">
          {activePlan.hasAfterHoursWait && activePlan.nextServiceInfo ? (
            <div className="inline-alert warning" role="note">
              <div className="alert-headline">
                Service closed until {formatClock(activePlan.nextServiceInfo.departAt)}
              </div>
              <div className="alert-actions">
                <span className="pill-chip static">
                  🛺 Auto ~
                  {formatCurrency(activePlan.nextServiceInfo.nightFallback.autoEstimatedCost)}
                </span>
                <span className="pill-chip static">
                  🚕 Taxi ~{formatCurrency(activePlan.nextServiceInfo.nightFallback.estimatedCost)}
                </span>
                {onPreviewDaytime ? (
                  <button type="button" className="ghost-btn" onClick={onPreviewDaytime}>
                    Preview 9:00 am
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

          {alternativePlans ? (
            <div className="alternatives-strip" role="tablist" aria-label="Route alternatives">
              {PREFERENCE_OPTIONS.map((opt) => {
                const alt = alternativePlans[opt.id];
                if (!alt) return null;
                const selected = preference === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    className={selected ? "alt-card active" : "alt-card"}
                    onClick={() => onChangePreference(opt.id)}
                  >
                    <span className="caption">{opt.label}</span>
                    <strong>{formatMinutes(alt.totalMinutes)}</strong>
                    <span className="caption">
                      {formatCurrency(alt.totalFare)} • {alt.transferCount} xfer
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
                  {firstSegment && lastSegment
                    ? `${formatClock(firstSegment.departAt)} → ${formatClock(lastSegment.arriveAt)}`
                    : activePlan.summary}
                </div>
                <div className="caption muted">
                  {formatMinutes(activePlan.totalMinutes)} • {formatCurrency(activePlan.totalFare)}{" "}
                  • {activePlan.transferCount} transfer{activePlan.transferCount === 1 ? "" : "s"}
                </div>
              </div>

              <div className="results-header-icons">
                <span
                  className="meta-icon"
                  title={`Safety score: ${activePlan.safetyScore}/100`}
                  aria-label={`Safety score ${activePlan.safetyScore} out of 100`}
                >
                  🛡️ {activePlan.safetyScore}
                </span>
                <span
                  className="meta-icon"
                  title={getCrowdLevelLabel(activePlan.crowdLevel)}
                  aria-label={getCrowdLevelLabel(activePlan.crowdLevel)}
                >
                  👥
                </span>
                <button
                  type="button"
                  className={isSaved ? "icon-btn active" : "icon-btn"}
                  disabled={savingRoute}
                  aria-label="Save this route"
                  title={saveFeedback || "Save route"}
                  onClick={() =>
                    onSaveRoute({
                      label: `${activePlan.origin.name} → ${activePlan.destination.name}`,
                      originId: activePlan.origin.id,
                      destinationId: activePlan.destination.id,
                      preference: activePlan.preference,
                      observedCrowd: activePlan.observedCrowd,
                    })
                  }
                >
                  {isSaved ? "★" : "☆"}
                </button>
              </div>
            </div>

            {saveFeedback ? (
              <p className="caption accent-text" role="status">
                {saveFeedback}
              </p>
            ) : null}

            {activePlan.cabFallback ? (
              <div className="inline-alert warning">
                <strong>No direct transit path</strong>
                <div className="alert-actions">
                  <span className="pill-chip static">
                    🛺 Auto ~{formatCurrency(activePlan.cabFallback.autoEstimatedCost)}
                  </span>
                  <span className="pill-chip static">
                    🚕 Taxi ~{formatCurrency(activePlan.cabFallback.estimatedCost)} (
                    {activePlan.cabFallback.etaMinutes} min)
                  </span>
                </div>
                {activePlan.cabFallback.nearestToOrigin?.length > 0 ? (
                  <p className="caption">
                    Nearest to {activePlan.origin.name}:{" "}
                    {activePlan.cabFallback.nearestToOrigin
                      .map((s) => `${s.name} (${s.distanceKm} km)`)
                      .join(", ")}
                  </p>
                ) : null}
              </div>
            ) : (
              <ol className="timeline-list">
                {activePlan.segments.map((seg) => {
                  const isOpen = Boolean(expandedLegs[seg.id]);
                  const hasDetails =
                    seg.waitMinutes > 0 ||
                    (seg.intermediateStops?.length ?? 0) > 0 ||
                    seg.stopCount > 1;
                  return (
                    <li key={seg.id} className="timeline-item">
                      <span className={`mode-dot ${seg.mode}`} aria-hidden="true">
                        {MODE_ICON[seg.mode] ?? "•"}
                      </span>
                      <div className="timeline-body">
                        <div className="timeline-main-row">
                          <div>
                            <strong>{seg.line}</strong>{" "}
                            <span className="muted">
                              {seg.from} → {seg.to}
                            </span>
                          </div>
                          <span className="caption">
                            {formatClock(seg.departAt)} – {formatClock(seg.arriveAt)}
                          </span>
                        </div>

                        {hasDetails ? (
                          <button
                            type="button"
                            className="details-toggle"
                            onClick={() => toggleDetails(seg.id)}
                            aria-expanded={isOpen}
                          >
                            {isOpen ? "Hide details ▴" : "Details ▾"}
                          </button>
                        ) : null}

                        {isOpen ? (
                          <div className="timeline-details caption muted">
                            {seg.minutes} min
                            {seg.waitMinutes > 0 ? ` • Wait ${formatMinutes(seg.waitMinutes)}` : ""}
                            {seg.mode !== "walk"
                              ? ` • ${seg.stopCount} stop${seg.stopCount === 1 ? "" : "s"} • ${formatCurrency(seg.fare)}`
                              : ""}
                            {seg.intermediateStops?.length > 0 ? (
                              <div>Via: {seg.intermediateStops.join(" → ")}</div>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}

            {activePlan.lastMileSuggestions?.length > 0 ? (
              <div className="last-mile-strip">
                <span className="caption muted">Last mile:</span>
                {activePlan.lastMileSuggestions.map((item) => (
                  <span key={item.mode} className="pill-chip static">
                    {item.mode === "walk" ? "🚶" : item.mode === "auto" ? "🛺" : "🚲"}{" "}
                    {item.etaMinutes}m{" "}
                    {item.estimatedCost > 0 ? `~${formatCurrency(item.estimatedCost)}` : "Free"}
                  </span>
                ))}
              </div>
            ) : null}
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
