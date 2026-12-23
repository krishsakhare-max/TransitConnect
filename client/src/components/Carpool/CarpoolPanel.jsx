import { useMemo, useState } from "react";
import { matchCarpoolRequests } from "../../lib/planner/index.js";

const timeFormatter = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});

function defaultDepartureLocal() {
  const d = new Date(Date.now() + 45 * 60 * 1000);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function CarpoolPanel({
  city,
  requests,
  loading,
  error,
  busyId,
  journeyPlan,
  onCreateRide,
  onJoinRide: _onJoinRide,
  onLeaveRide,
  onCancelRide,
  onFocusOnMap,
}) {
  const [pickupNodeId, setPickupNodeId] = useState(city.nodes[0]?.id ?? "");
  const [destinationNodeId, setDestinationNodeId] = useState(city.nodes[1]?.id ?? "");
  const [departureLocal, setDepartureLocal] = useState(defaultDepartureLocal);
  const [seatsAvailable, setSeatsAvailable] = useState(2);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");

  const nodeLookup = useMemo(() => new Map(city.nodes.map((n) => [n.id, n])), [city.nodes]);

  const myRides = useMemo(() => requests.filter((r) => r.isMine), [requests]);
  const joinedRides = useMemo(() => requests.filter((r) => !r.isMine && r.hasJoined), [requests]);
  const openOtherRides = useMemo(
    () => requests.filter((r) => !r.isMine && !r.hasJoined),
    [requests],
  );
  const matchedRides = useMemo(
    () => matchCarpoolRequests(requests, journeyPlan, city.nodes),
    [requests, journeyPlan, city.nodes],
  );

  const handleCreate = async (event) => {
    event.preventDefault();
    setFormError("");
    setSubmitting(true);
    try {
      const iso = new Date(departureLocal).toISOString();
      await onCreateRide({
        pickupNodeId,
        destinationNodeId,
        departureAt: iso,
        seatsAvailable: Number(seatsAvailable),
        note: note.trim(),
      });
      setNote("");
      setDepartureLocal(defaultDepartureLocal());
    } catch (err) {
      setFormError(err?.message || "Unable to post carpool ride.");
    } finally {
      setSubmitting(false);
    }
  };

  const renderRouteLabel = (ride) => {
    const from = nodeLookup.get(ride.pickupNodeId)?.name ?? ride.pickupNodeId;
    const to = nodeLookup.get(ride.destinationNodeId)?.name ?? ride.destinationNodeId;
    return `${from} → ${to}`;
  };

  return (
    <section className="panel-grid" aria-label="Carpool sharing">
      <div className="card">
        <h2>Post a carpool ride ({city.label})</h2>
        {formError ? (
          <p className="form-error" role="alert" aria-live="assertive">
            {formError}
          </p>
        ) : null}

        <form className="planner-form" onSubmit={handleCreate}>
          <div className="form-row">
            <label htmlFor="carpool-pickup">Pickup stop</label>
            <select
              id="carpool-pickup"
              value={pickupNodeId}
              onChange={(event) => setPickupNodeId(event.target.value)}
              required
            >
              {city.nodes.map((node) => (
                <option key={node.id} value={node.id}>
                  {node.name}
                </option>
              ))}
            </select>
          </div>

          <div className="form-row">
            <label htmlFor="carpool-destination">Destination stop</label>
            <select
              id="carpool-destination"
              value={destinationNodeId}
              onChange={(event) => setDestinationNodeId(event.target.value)}
              required
            >
              {city.nodes.map((node) => (
                <option key={node.id} value={node.id}>
                  {node.name}
                </option>
              ))}
            </select>
          </div>

          <div className="form-row">
            <label htmlFor="carpool-departure">Departure time</label>
            <input
              id="carpool-departure"
              type="datetime-local"
              value={departureLocal}
              onChange={(event) => setDepartureLocal(event.target.value)}
              required
            />
          </div>

          <div className="form-row">
            <label htmlFor="carpool-seats">Seats offered (1–6)</label>
            <input
              id="carpool-seats"
              type="number"
              min={1}
              max={6}
              value={seatsAvailable}
              onChange={(event) => setSeatsAvailable(event.target.value)}
              required
            />
          </div>

          <div className="form-row">
            <label htmlFor="carpool-note">Note (optional)</label>
            <textarea
              id="carpool-note"
              maxLength={280}
              rows={2}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Pickup landmark or luggage info"
            />
          </div>

          <button type="submit" disabled={submitting}>
            {submitting ? "Posting ride..." : "Post carpool ride"}
          </button>
        </form>
      </div>

      <div className="card">
        <h2>Carpool board</h2>
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}

        {loading ? <p role="status">Loading carpool rides...</p> : null}

        {matchedRides.length > 0 ? (
          <div className="carpool-section">
            <h3>Matched to your planned route</h3>
            {matchedRides.map((match) => (
              <article key={match.request.id} className="corridor-card">
                <strong>
                  {match.pickupLabel} → {match.destinationLabel} ({match.score}% match)
                </strong>
                <p className="muted">{match.rationale}</p>
              </article>
            ))}
          </div>
        ) : null}

        <div className="carpool-section">
          <h3>Your rides</h3>
          {myRides.length === 0 ? (
            <p className="empty-state">You have not posted any open rides in {city.label}.</p>
          ) : (
            myRides.map((ride) => (
              <article key={ride.id} className="corridor-card">
                <strong>{renderRouteLabel(ride)}</strong>
                <p>
                  Departs: {timeFormatter.format(new Date(ride.departureAt))} • Seats:{" "}
                  {ride.acceptedCount}/{ride.seatsAvailable}
                </p>
                {ride.note ? <p className="muted">{ride.note}</p> : null}
                <div>
                  <strong>Joined riders:</strong>
                  {ride.acceptedBy?.length > 0 ? (
                    <ul>
                      {ride.acceptedBy.map((rider) => (
                        <li key={rider.riderEmail}>
                          {rider.riderName} (
                          <a href={`mailto:${rider.riderEmail}`}>{rider.riderEmail}</a>)
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <span className="muted"> No riders yet.</span>
                  )}
                </div>
                <div className="carpool-actions">
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => onFocusOnMap(ride.id)}
                  >
                    Show on map
                  </button>
                  <button
                    type="button"
                    className="danger-button"
                    disabled={busyId === ride.id}
                    onClick={() => onCancelRide(ride.id)}
                  >
                    {busyId === ride.id ? "Cancelling..." : "Cancel ride"}
                  </button>
                </div>
              </article>
            ))
          )}
        </div>

        <div className="carpool-section">
          <h3>Rides you joined</h3>
          {joinedRides.length === 0 ? (
            <p className="empty-state">You have not joined any rides yet.</p>
          ) : (
            joinedRides.map((ride) => (
              <article key={ride.id} className="corridor-card">
                <strong>{renderRouteLabel(ride)}</strong>
                <p>
                  Driver: {ride.riderName} •{" "}
                  <a href={`mailto:${ride.riderEmail}`}>{ride.riderEmail}</a>
                </p>
                <p>
                  Departs: {timeFormatter.format(new Date(ride.departureAt))} • Seats:{" "}
                  {ride.acceptedCount}/{ride.seatsAvailable}
                </p>
                <div className="carpool-actions">
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={busyId === ride.id}
                    onClick={() => onLeaveRide(ride.id)}
                  >
                    {busyId === ride.id ? "Leaving..." : "Leave ride"}
                  </button>
                </div>
              </article>
            ))
          )}
        </div>

        <div className="carpool-section">
          <h3>Open rides</h3>
          <p className="privacy-note" role="note">
            Carpool registration is paused while safety verification is being finalized. Rides remain
            visible on the map.
          </p>
          {openOtherRides.length === 0 ? (
            <p className="empty-state">No open rides from other commuters right now.</p>
          ) : (
            openOtherRides.map((ride) => (
              <article key={ride.id} className="corridor-card">
                <strong>{renderRouteLabel(ride)}</strong>
                <p>
                  Driver: {ride.riderName} • Departs:{" "}
                  {timeFormatter.format(new Date(ride.departureAt))} • Seats: {ride.acceptedCount}
                  /{ride.seatsAvailable}
                </p>
                {ride.note ? <p className="muted">{ride.note}</p> : null}
                <p className="privacy-note">
                  Contact sharing and ride registration are paused for safety verification.
                </p>
                <div className="carpool-actions">
                  <button
                    type="button"
                    disabled
                    aria-disabled="true"
                    title="Carpool registration is paused while safety checks are finalized"
                  >
                    Registration paused
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => onFocusOnMap(ride.id)}
                  >
                    Show on map
                  </button>
                </div>
              </article>
            ))
          )}
        </div>
      </div>
    </section>
  );
}
