export const PRIMARY_TABS = [
  { id: "plan", label: "Plan", icon: "🧭" },
  { id: "map", label: "Map", icon: "🗺️" },
  { id: "alerts", label: "Alerts", icon: "⚠️" },
  { id: "carpool", label: "Carpool", icon: "👥" },
  { id: "saved", label: "Saved", icon: "★" },
];

export default function TabNav({ activeTab, onChangeTab, alertCount = 0 }) {
  const handleKeyDown = (event, index) => {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      const next = PRIMARY_TABS[(index + 1) % PRIMARY_TABS.length];
      onChangeTab(next.id);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      const prev = PRIMARY_TABS[(index - 1 + PRIMARY_TABS.length) % PRIMARY_TABS.length];
      onChangeTab(prev.id);
    }
  };

  return (
    <nav className="primary-nav" role="tablist" aria-label="Main navigation">
      {PRIMARY_TABS.map((tab, index) => {
        const isActive = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            tabIndex={isActive ? 0 : -1}
            className={isActive ? "nav-item active" : "nav-item"}
            onClick={() => onChangeTab(tab.id)}
            onKeyDown={(event) => handleKeyDown(event, index)}
          >
            <span className="nav-icon" aria-hidden="true">
              {tab.icon}
            </span>
            <span className="nav-label">{tab.label}</span>
            {tab.id === "alerts" && alertCount > 0 ? (
              <span className="nav-badge" aria-label={`${alertCount} alerts`}>
                {alertCount}
              </span>
            ) : null}
          </button>
        );
      })}
    </nav>
  );
}
