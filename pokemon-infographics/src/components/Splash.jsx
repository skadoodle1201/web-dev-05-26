const TIPS = [
  "Both sides start at 100 HP.",
  "Your strongest move needs a 2 second cooldown.",
  "Switching pokemon costs you a turn.",
];

// Fullscreen boot screen: the loader owns the whole window instead of
// leaving a bare line of text floating on an empty page.
//
// `leaving` is set while the app content underneath is already mounted:
// the splash crossfades out (opacity only - it is a fixed overlay, so
// there is zero layout shift) instead of vanishing in a single frame.
export default function Splash({ error, onDismissError, leaving = false }) {
  return (
    <div
      className={leaving ? "splash is-leaving" : "splash"}
      aria-hidden={leaving || undefined}
    >
      <div className="splash-core">
        <span className="splash-mark">P</span>
        <p className="step-label">Round One</p>
        <h1 className="splash-title">Battle of Pokemons</h1>
        <span className="slash-rule" />
        <p className="splash-sub">Loading pokemons…</p>

        <div className="splash-bar" aria-hidden="true">
          <span className="splash-bar-fill" />
        </div>

        <ul className="splash-tips">
          {TIPS.map((tip) => (
            <li key={tip}>{tip}</li>
          ))}
        </ul>
      </div>

      {error && (
        <p className="error-banner splash-error" onClick={onDismissError}>
          {error} <span className="hint">(click to dismiss)</span>
        </p>
      )}
    </div>
  );
}
