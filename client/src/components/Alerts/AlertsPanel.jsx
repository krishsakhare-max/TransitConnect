import { useMemo, useState } from "react";

const SEVERITY_RANK = {
  high: 0,
  medium: 1,
  low: 2,
};

const SEVERITY_ICON = {
  high: "🚨",
  medium: "⚠️",
  low: "ℹ️",
};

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
  followedLines = [],
  onToggleFollowLine,
  onPlanAround,
}) {
  const [filterMode, setFilterMode] = useState("all");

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
            Followed ★ ({followedLines.length})
          </button>
          {onRefresh ? (
            <button
              type="button"
              className="icon-btn"
              disabled={loading}
              onClick={onRefresh}
              aria-label="Refresh live alerts"
              title="Refresh live alerts"
            >
              {loading ? "…" : "↻"}
            </button>
          ) : null}
        </div>
      </div>

      {loading && sortedAlerts.length === 0 ? (
        <p className="empty-state">Fetching live transit alerts...</p>
      ) : sortedAlerts.length === 0 ? (
        <p className="empty-state">
          {filterMode === "followed"
            ? "No alerts on your followed lines. Tap ☆ on any line pill to follow it."
            : "No active service alerts right now."}
        </p>
      ) : (
        <ul className="alerts-list">
          {sortedAlerts.map((alert) => (
            <li key={alert.id} className={`alert-row ${alert.severity}`}>
              <div className="alert-row-header">
                <span aria-hidden="true">{SEVERITY_ICON[alert.severity] ?? "ℹ️"}</span>
                <strong>{alert.title}</strong>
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
                        {isFollowed ? "★" : "☆"} {line}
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
