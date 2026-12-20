import { useState } from "react";
import { formatCurrency, formatMinutes } from "../../lib/planner/index.js";

const MODE_ICON = {
  metro: "🚇",
  brts: "🚌",
  bus: "🚌",
  walk: "🚶",
  auto: "🛺",
  taxi: "🚕",
};

const TAG_LABELS = {
  fastest: "Fastest",
  cheapest: "Cheapest",
  "least-walking": "Least walking",
  auto: "Direct Auto",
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
}) {
  const [expandedLegs, setExpandedLegs] = useState({});

  const toggleDetails = (legKey) => {
    setExpandedLegs((prev) => ({ ...prev, [legKey]: !prev[legKey] }));
  };

  const warnings = selectedJourney?.warnings?.length
    ? selectedJourney.warnings
    : (raptorResult?.warnings ?? []);
  const options = raptorResult
    ? [...(raptorResult.journeys ?? []), raptorResult.directAuto].filter(Boolean)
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
              onClick={() => onChangeDepartureMode(departureMode === "now" ? "custom" : "now")}
            >
              🕒 {departureMode === "now" ? "Leave now" : customTime} ▾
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
                  <span className="pill-chip static">
                    🛺 Auto ~{formatCurrency(raptorResult.directAuto.totalFare)} (
                    {raptorResult.directAuto.totalMin}m)
                  </span>
                  <span className="pill-chip static">
                    🚕 Taxi ~{formatCurrency(raptorResult.directAuto.taxiFare)} (
                    {raptorResult.directAuto.taxiMin}m)
                  </span>
                  {onPreviewDaytime ? (
                    <button type="button" className="ghost-btn" onClick={onPreviewDaytime}>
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
                    <span className="caption">{TAG_LABELS[opt.tag] ?? opt.tag}</span>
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
                  {isSaved ? "★" : "☆"}
                </button>
              ) : null}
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
                    <span className={`mode-dot ${leg.mode}`} aria-hidden="true">
                      {MODE_ICON[leg.mode] ?? "•"}
                    </span>
                    <div className="timeline-body">
                      {isTransfer ? (
                        <div className="caption accent-text">
                          🔄 Switch to {leg.routeName} at {leg.from}
                        </div>
                      ) : null}

                      <div className="timeline-main-row">
                        <div>
                          <strong>{leg.routeName}</strong>{" "}
                          {leg.headsign ? (
                            <span className="caption muted">({leg.headsign})</span>
                          ) : null}{" "}
                          <span className="muted">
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
                        {leg.distanceM > 0 && (leg.mode === "walk" || leg.mode === "auto")
                          ? ` • ${(leg.distanceM / 1000).toFixed(1)} km`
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
                            {isOpen
                              ? "Hide stops ▴"
                              : `Stops (${leg.intermediateStops?.length ?? leg.stopsCount}) ▾`}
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
