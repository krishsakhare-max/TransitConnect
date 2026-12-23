import { useMemo, useState } from "react";
import { AlertCircle, AlertTriangle, Info, RefreshCw, Star } from "lucide-react";
import RouteBullet from "../Layout/RouteBullet.jsx";

const SEVERITY_RANK = {
  high: 0,
  medium: 1,
  low: 2,
};

function SeverityIcon({ severity }) {
  if (severity === "high") return <AlertCircle size={16} strokeWidth={1.5} />;
  if (severity === "medium") return <AlertTriangle size={16} strokeWidth={1.5} />;
  return <Info size={16} strokeWidth={1.5} />;
}

const dateFmt = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});

export default function AlertsPanel({
  city,
  alerts,
  source = "live",
  updatedAt,
  loading = false,
  onRefresh,
  onReportAlert,
  followedLines = [],
  onToggleFollowLine,
  onPlanAround,
}) {
  const [filterMode, setFilterMode] = useState("all");
  const [reportOpen, setReportOpen] = useState(false);
  const [locationName, setLocationName] = useState("");
  const [lineName, setLineName] = useState(
    city.id === "ahmedabad" ? "Janmarg BRTS" : "Namma Metro",
  );
  const [severity, setSeverity] = useState("medium");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [reportError, setReportError] = useState("");
  const [reportNotice, setReportNotice] = useState("");

  const handleSubmitReport = async (event) => {
    event.preventDefault();
    if (!onReportAlert) return;
    setReportError("");
    setReportNotice("");
    setSubmitting(true);
    try {
      const res = await onReportAlert({
        locationName: locationName.trim(),
        lineName: lineName.trim(),
        severity,
        title: title.trim(),
        description: description.trim(),
      });
      if (res.verified) {
        setReportNotice(
          `Verified by ${res.reportCount} commuters at ${res.locationName}. Alert is now live.`,
        );
        setTitle("");
        setDescription("");
        setLocationName("");
      } else {
        setReportNotice(
          `Report recorded at ${res.locationName} (${res.reportCount}/${res.requiredCount} commuters). It will be posted once ${res.requiredCount} distinct users report at this location.`,
        );
        setTitle("");
        setDescription("");
      }
    } catch (err) {
      setReportError(err?.message || "Unable to submit alert report.");
    } finally {
      setSubmitting(false);
    }
  };

  const sortedAlerts = useMemo(() => {
    const raw = [...(alerts ?? city.alerts ?? [])];
    raw.sort((a, b) => (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9));

    if (filterMode === "followed") {
      return raw.filter((alert) =>
        alert.affectedLines?.some((line) => followedLines.includes(line)),
      );
    }
    return raw;
  }, [alerts, city.alerts, filterMode, followedLines]);

  return (
    <section className="surface-card" aria-label="Service alerts">
      <div className="section-header-row">
        <div>
          <h1 className="screen-title">{city.label} Alerts</h1>
          <div className="caption muted">
            {source === "live"
              ? "Live transit updates"
              : source === "cached"
                ? "Cached live updates"
                : "Offline fallback alerts"}
            {updatedAt ? ` • ${dateFmt.format(new Date(updatedAt))}` : ""}
          </div>
        </div>
        <div className="pill-row" role="group" aria-label="Filter alerts">
          <button
            type="button"
            className={filterMode === "all" ? "pill-chip active" : "pill-chip"}
            onClick={() => setFilterMode("all")}
          >
            All
          </button>
          <button
            type="button"
            className={filterMode === "followed" ? "pill-chip active" : "pill-chip"}
            onClick={() => setFilterMode("followed")}
          >
            <span>Followed ({followedLines.length})</span>
          </button>
          {onReportAlert ? (
            <button
              type="button"
              className={reportOpen ? "pill-chip active" : "pill-chip"}
              onClick={() => setReportOpen((prev) => !prev)}
            >
              + Report
            </button>
          ) : null}
          {onRefresh ? (
            <button
              type="button"
              className="icon-btn"
              disabled={loading}
              onClick={onRefresh}
              aria-label="Refresh live alerts"
              title="Refresh live alerts"
            >
              <RefreshCw size={15} strokeWidth={1.5} />
            </button>
          ) : null}
        </div>
      </div>

      {reportOpen && onReportAlert ? (
        <form className="compact-planner-form" onSubmit={handleSubmitReport}>
          <p className="caption muted">
            To prevent spam, community alerts go live only after 5 distinct commuters report at the
            same location.
          </p>
          {reportError ? (
            <p className="inline-alert error" role="alert">
              {reportError}
            </p>
          ) : null}
          {reportNotice ? (
            <p className="inline-alert warning" role="status">
              {reportNotice}
            </p>
          ) : null}
          <div className="form-row">
            <label htmlFor="alert-location">Station / stop / area</label>
            <input
              id="alert-location"
              list="alert-location-options"
              value={locationName}
              onChange={(e) => setLocationName(e.target.value)}
              placeholder="e.g. Majestic, Paldi BRTS, Indiranagar"
              maxLength={120}
              required
            />
            <datalist id="alert-location-options">
              {(city.nodes ?? []).map((n) => (
                <option key={n.id} value={n.name} />
              ))}
            </datalist>
          </div>
          <div className="form-row">
            <label htmlFor="alert-line">Line / service</label>
            <input
              id="alert-line"
              value={lineName}
              onChange={(e) => setLineName(e.target.value)}
              placeholder="e.g. Purple Line, Janmarg BRTS, BMTC Bus"
              maxLength={80}
              required
            />
          </div>
          <div className="form-row">
            <label htmlFor="alert-severity">Severity</label>
            <select
              id="alert-severity"
              value={severity}
              onChange={(e) => setSeverity(e.target.value)}
            >
              <option value="high">High (halted / major delay)</option>
              <option value="medium">Medium (crowding / diversion)</option>
              <option value="low">Low (advisory)</option>
            </select>
          </div>
          <div className="form-row">
            <label htmlFor="alert-title">What is happening?</label>
            <input
              id="alert-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Signal delay on eastbound platform"
              minLength={3}
              maxLength={120}
              required
            />
          </div>
          <div className="form-row">
            <label htmlFor="alert-desc">Details (optional)</label>
            <input
              id="alert-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Any helpful context for other commuters"
              maxLength={280}
            />
          </div>
          <button type="submit" className="primary-cta" disabled={submitting}>
            {submitting ? "Submitting..." : "Submit report"}
          </button>
        </form>
      ) : null}

      {loading && sortedAlerts.length === 0 ? (
        <p className="empty-state">Fetching live transit alerts...</p>
      ) : sortedAlerts.length === 0 ? (
        <p className="empty-state">
          {filterMode === "followed"
            ? "No alerts on followed lines yet."
            : "No active service alerts right now."}
        </p>
      ) : (
        <ul className="alerts-list">
          {sortedAlerts.map((alert) => (
            <li key={alert.id} className={`alert-row ${alert.severity}`}>
              <div className="alert-row-header">
                <span aria-hidden="true">
                  <SeverityIcon severity={alert.severity} />
                </span>
                <strong>{alert.title}</strong>
                {alert.isCommunityVerified ? (
                  <span className="pill-chip static">Verified ({alert.reportCount})</span>
                ) : null}
              </div>
              <p className="caption muted alert-detail">
                {alert.description}
                {alert.publishedAt ? ` • ${dateFmt.format(new Date(alert.publishedAt))}` : ""}
                {alert.url ? (
                  <>
                    {" "}
                    •{" "}
                    <a href={alert.url} target="_blank" rel="noreferrer" className="accent-text">
                      Read ↗
                    </a>
                  </>
                ) : null}
              </p>

              <div className="alert-footer">
                <div className="pill-row">
                  {(alert.affectedLines ?? []).map((line) => {
                    const isFollowed = followedLines.includes(line);
                    return (
                      <button
                        key={line}
                        type="button"
                        className={isFollowed ? "pill-chip active" : "pill-chip"}
                        onClick={() => onToggleFollowLine?.(line)}
                        title={isFollowed ? `Unfollow ${line}` : `Follow ${line} alerts`}
                      >
                        <Star
                          size={12}
                          strokeWidth={1.5}
                          fill={isFollowed ? "currentColor" : "none"}
                        />
                        <RouteBullet name={line} />
                      </button>
                    );
                  })}
                </div>

                {onPlanAround ? (
                  <button type="button" className="ghost-btn" onClick={() => onPlanAround(alert)}>
                    Plan around this
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
