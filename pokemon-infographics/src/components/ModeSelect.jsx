import useTilt from "../micro/useTilt";

// First fork in the road: solo against the CPU, or a real room on the
// server that a friend can join from another device.
export default function ModeSelect({ onSelect, busy = false }) {
  const soloTilt = useTilt();
  const partyTilt = useTilt();

  return (
    <section className="mode-select">
      <header className="mode-head">
        <p className="step-label">Battle of Pokemons</p>
        <h1>Choose your battle</h1>
        <span className="slash-rule" />
        <p className="mode-sub">
          Three versus three, 100 HP a fighter, strongest move on a 2 second
          cooldown.
        </p>
      </header>

      <div className="mode-grid">
        <button
          type="button"
          className="mode-card"
          onClick={() => onSelect("solo")}
          disabled={busy}
          {...soloTilt}
        >
          <span className="mode-kick">Single player</span>
          <span className="mode-title">Play solo</span>
          <span className="mode-copy">
            Build both teams yourself and battle the CPU, one turn at a time.
          </span>
          <span className="mode-cta">Start solo</span>
        </button>

        <button
          type="button"
          className="mode-card mode-card-hot"
          onClick={() => onSelect("party")}
          disabled={busy}
          {...partyTilt}
        >
          <span className="mode-kick">Real time 1v1</span>
          <span className="mode-title">Play with friends</span>
          <span className="mode-copy">
            Open a private room, send the invite link and fight your friend
            live over the internet.
          </span>
          <span className="mode-cta">Enter lobby</span>
        </button>
      </div>

      <p className="hint mode-note">
        Multiplayer runs on this server over WebSockets - both players need to
        be able to reach it.
      </p>
    </section>
  );
}
