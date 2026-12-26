import { useEffect, useRef, useState } from "react";
import { BarChart3, Info, Menu, Moon, Sun, TrainFront } from "lucide-react";
import { cityShortList } from "../../data/cities/index.js";

export default function TopBar({
  cityId,
  onSelectCity,
  user,
  onLogout,
  themeMode,
  onSetTheme,
  isOffline,
  activeTab,
  onSelectTab,
  onOpenAboutData,
  onOpenAdminStats,
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [menuOpen]);

  return (
    <header className="compact-topbar">
      <div className="topbar-left">
        <button
          type="button"
          className="brand-link"
          onClick={() => onSelectTab("plan")}
          aria-label="Go to Plan home"
        >
          TransitConnect
        </button>

        <div className="city-select-wrap">
          <label htmlFor="city-select" className="sr-only">
            Select city
          </label>
          <select
            id="city-select"
            className="city-select"
            value={cityId}
            onChange={(event) => onSelectCity(event.target.value)}
          >
            {cityShortList.map((city) => (
              <option key={city.id} value={city.id}>
                {city.label}
              </option>
            ))}
          </select>
        </div>

        {isOffline ? (
          <span className="offline-pill" role="status">
            Offline
          </span>
        ) : null}
      </div>

      <div className="topbar-right" ref={menuRef}>
        <button
          type="button"
          className="icon-btn"
          onClick={() => onSetTheme(themeMode === "dark" ? "light" : "dark")}
          aria-label={`Switch to ${themeMode === "dark" ? "light" : "dark"} mode`}
          title={themeMode === "dark" ? "Switch to light mode" : "Switch to dark mode"}
        >
          {themeMode === "dark" ? (
            <Sun size={16} strokeWidth={1.5} />
          ) : (
            <Moon size={16} strokeWidth={1.5} />
          )}
        </button>

        <button
          type="button"
          className={menuOpen || activeTab === "routes" ? "icon-btn active" : "icon-btn"}
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          aria-label="More options"
          onClick={() => setMenuOpen((prev) => !prev)}
        >
          <Menu size={16} strokeWidth={1.5} />
          <span>More</span>
        </button>

        {menuOpen ? (
          <div className="more-menu" role="menu">
            <div className="more-menu-user">
              <strong>{user.name}</strong>
              <span className="caption">{user.email}</span>
            </div>
            <button
              type="button"
              role="menuitem"
              className={activeTab === "routes" ? "more-menu-item active" : "more-menu-item"}
              onClick={() => {
                onSelectTab("routes");
                setMenuOpen(false);
              }}
            >
              <TrainFront size={15} strokeWidth={1.5} /> Routes &amp; Timetables
            </button>
            <button
              type="button"
              role="menuitem"
              className="more-menu-item"
              onClick={() => {
                onOpenAboutData();
                setMenuOpen(false);
              }}
            >
              <Info size={15} strokeWidth={1.5} /> About transit data
            </button>
            {user?.isAdmin && onOpenAdminStats ? (
              <button
                type="button"
                role="menuitem"
                className="more-menu-item"
                onClick={() => {
                  onOpenAdminStats();
                  setMenuOpen(false);
                }}
              >
                <BarChart3 size={15} strokeWidth={1.5} /> Admin stats
              </button>
            ) : null}
            <hr className="menu-divider" />
            <button
              type="button"
              role="menuitem"
              className="more-menu-item danger"
              onClick={() => {
                setMenuOpen(false);
                onLogout();
              }}
            >
              Sign out
            </button>
          </div>
        ) : null}
      </div>
    </header>
  );
}
