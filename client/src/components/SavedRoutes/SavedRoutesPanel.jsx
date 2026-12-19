const dateFormatter = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});

export default function SavedRoutesPanel({
  city,
  routes,
  loading,
  error,
  busyId,
  onReuseRoute,
  onDeleteRoute,
  onGoToPlanner,
}) {
  return (
    <section className="card" aria-label="Saved routes">
      <h2>Saved routes ({city.label})</h2>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}

      {loading ? <p role="status">Loading saved routes...</p> : null}

      {!loading && routes.length === 0 ? (
        <div>
          <p className="empty-state">
            No saved routes in {city.label} yet. Plan a trip and click &ldquo;Save route&rdquo;.
          </p>
          {onGoToPlanner ? (
            <button type="button" className="primary-button" onClick={onGoToPlanner}>
              Go to Planner
            </button>
          ) : null}
        </div>
      ) : (
        <div className="corridor-grid">
          {routes.map((route) => (
            <article key={route.id} className="corridor-card">
              <h3>{route.label}</h3>
              <p>
                Preference: {route.preference} • Crowd: {route.observedCrowd}
              </p>
              <p className="muted">Last used: {dateFormatter.format(new Date(route.lastUsedAt))}</p>
              <div className="carpool-actions">
                <button
                  type="button"
                  disabled={busyId === route.id}
                  onClick={() => onReuseRoute(route)}
                >
                  Reuse route
                </button>
                <button
                  type="button"
                  className="danger-button"
                  disabled={busyId === route.id}
                  onClick={() => onDeleteRoute(route.id)}
                >
                  Delete
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
