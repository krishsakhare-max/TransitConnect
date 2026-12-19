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

export default function AlertsPanel({
  city,
  followedLines = [],
  onToggleFollowLine,
  onPlanAround,
}) {
  const [filterMode, setFilterMode] = useState("all");

  const sortedAlerts = useMemo(() => {
    const raw = [...(city.alerts ?? [])];
    raw.sort((a, b) => (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9));

    if (filterMode === "followed") {
      return raw.filter((alert) =>
        alert.affectedLines?.some((line) => followedLines.includes(line)),
      );
    }
    return raw;
  }, [city.alerts, filterMode, followedLines]);

  return (
    <section className="surface-card" aria-label="Service alerts">
      <div className="section-header-row">
        <h1 className="screen-title">{city.label} Alerts</h1>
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
        </div>
      </div>

      {sortedAlerts.length === 0 ? (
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
              <p className="caption muted alert-detail">{alert.description}</p>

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
