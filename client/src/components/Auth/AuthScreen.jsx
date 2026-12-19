import { useState } from "react";

const featureNotes = [
  "Switch between Bengaluru and Ahmedabad",
  "Link metro, BRTS, AMTS, and bus corridors in one route",
  "Share carpool rides with real accounts and private contact reveal",
];

export default function AuthScreen({ onLogin, onRegister, sessionNotice, themeMode, onSetTheme }) {
  const [mode, setMode] = useState("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const isRegister = mode === "register";

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      if (isRegister) {
        await onRegister({
          name: name.trim(),
          email: email.trim(),
          password,
        });
      } else {
        await onLogin({
          email: email.trim(),
          password,
        });
      }
    } catch (err) {
      setError(err?.message || "Authentication failed. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="auth-shell">
      <section className="hero-copy">
        <div className="hero-topbar">
          <div className="brand-badge">TransitConnect</div>
          <button
            className="theme-switch"
            onClick={() => onSetTheme(themeMode === "dark" ? "light" : "dark")}
            type="button"
            role="switch"
            aria-checked={themeMode === "light"}
            aria-label={`Switch to ${themeMode === "dark" ? "light" : "dark"} mode`}
          >
            <span className="theme-switch-track">
              <span
                className={
                  themeMode === "light" ? "theme-switch-thumb light" : "theme-switch-thumb dark"
                }
              />
            </span>
            <span className="theme-switch-label">{themeMode === "dark" ? "Dark" : "Light"}</span>
          </button>
        </div>
        <h1>Make city transit feel connected, not confusing.</h1>
        <p>
          Plan multimodal metro, BRTS, AMTS, and bus trips across Bengaluru and Ahmedabad, save your
          frequent commutes, and share carpool rides safely.
        </p>

        <div className="feature-grid">
          {featureNotes.map((note, index) => (
            <article className="feature-tile" key={note}>
              <span className="feature-index">0{index + 1}</span>
              <p>{note}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="auth-card">
        <div className="auth-mode-toggle" role="tablist" aria-label="Authentication mode">
          <button
            type="button"
            role="tab"
            aria-selected={!isRegister}
            className={!isRegister ? "auth-mode-button active" : "auth-mode-button"}
            onClick={() => {
              setMode("login");
              setError("");
            }}
          >
            Sign in
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={isRegister}
            className={isRegister ? "auth-mode-button active" : "auth-mode-button"}
            onClick={() => {
              setMode("register");
              setError("");
            }}
          >
            Create account
          </button>
        </div>

        <h2 className="auth-title">{isRegister ? "Create account" : "Sign in"}</h2>

        {sessionNotice ? (
          <p className="status-banner warning" role="status" aria-live="polite">
            {sessionNotice}
          </p>
        ) : null}

        {error ? (
          <p className="form-error" role="alert" aria-live="assertive">
            {error}
          </p>
        ) : null}

        <form className="auth-form" onSubmit={handleSubmit}>
          {isRegister ? (
            <>
              <label htmlFor="auth-name">Name</label>
              <input
                id="auth-name"
                type="text"
                autoComplete="name"
                placeholder="Your full name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={80}
                required
              />
            </>
          ) : null}

          <label htmlFor="auth-email">Email</label>
          <input
            id="auth-email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />

          <label htmlFor="auth-password">Password</label>
          <div className="password-field-wrap">
            <input
              id="auth-password"
              type={showPassword ? "text" : "password"}
              autoComplete={isRegister ? "new-password" : "current-password"}
              placeholder={isRegister ? "Minimum 8 characters" : "Your password"}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              minLength={isRegister ? 8 : 1}
              maxLength={128}
              required
            />
            <button
              type="button"
              className="password-toggle-btn"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? "Hide" : "Show"}
            </button>
          </div>
          {isRegister ? <span className="field-hint">At least 8 characters.</span> : null}

          <button type="submit" disabled={submitting}>
            {submitting
              ? isRegister
                ? "Creating account..."
                : "Signing in..."
              : isRegister
                ? "Create account & open dashboard"
                : "Sign in to dashboard"}
          </button>
        </form>
      </section>
    </main>
  );
}
