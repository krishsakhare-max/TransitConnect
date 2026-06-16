import { FormEvent, useState } from "react";
import { UserProfile } from "./types";

interface LoginScreenProps {
  onSubmit: (profile: UserProfile) => void;
  themeMode: "dark" | "light";
  onSetTheme: (mode: "dark" | "light") => void;
}

const featureNotes = [
  "Switch between Bengaluru and Ahmedabad",
  "Link metro, BRTS, AMTS, and bus corridors in one route",
  "Post or spot carpool requests directly on the live map",
];

export default function LoginScreen({ onSubmit, themeMode, onSetTheme }: LoginScreenProps) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSubmit({
      name: name.trim(),
      email: email.trim(),
    });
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
                  themeMode === "light"
                    ? "theme-switch-thumb light"
                    : "theme-switch-thumb dark"
                }
              />
            </span>
            <span className="theme-switch-label">{themeMode === "dark" ? "Dark" : "Light"}</span>
          </button>
        </div>
        <h1>Make city transit feel connected, not confusing.</h1>
        <p>
          This frontend prototype helps riders discover the fastest chain of metro,
          BRTS, AMTS, and bus links between two city points, with demand-aware heat
          zones and clear interchange timing.
        </p>

        <div className="feature-grid">
          {featureNotes.map((note) => (
            <article className="feature-tile" key={note}>
              <span className="feature-index">0{featureNotes.indexOf(note) + 1}</span>
              <p>{note}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="auth-card">
        <h1 className="auth-title">Login</h1>
        <form className="auth-form" onSubmit={handleSubmit}>
          <label htmlFor="name">Name</label>
          <input
            id="name"
            type="text"
            placeholder="Your name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
          />

          <label htmlFor="email">Email</label>
          <input
            id="email"
            type="email"
            placeholder="you@example.com"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />

          <button type="submit">Open the transit dashboard</button>
        </form>
      </section>
    </main>
  );
}
