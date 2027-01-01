import Arena from "./Arena";

// The multiplayer battle screen. It is the exact same Arena the solo mode
// uses - same layout, same animations, same buttons - but the state comes
// from the server instead of the local engine, and the exit action leaves
// the room rather than editing teams.
export default function MultiplayerArena({ mp, onLeave }) {
  const battle = mp.battle;

  // Reconnection notice + room errors ride along as a floating strip so a
  // dropped wifi never leaves the player staring at a frozen arena.
  const strip = !mp.connected
    ? "Connection lost - reconnecting..."
    : mp.notice || mp.error;

  if (!battle) {
    return (
      <section className="mp-wait">
        <p className="step-label">Battle</p>
        <h1>Waiting for the arena…</h1>
        <span className="slash-rule" />
        <p className="mp-wait-copy">
          The match state is on its way from the server.
        </p>
        <button type="button" className="btn btn-ghost" onClick={onLeave}>
          &larr; Leave room
        </button>
      </section>
    );
  }

  return (
    <div className="mp-arena">
      <Arena
        yourTeam={battle.yourTeam}
        enemyTeam={battle.enemyTeam}
        battle={battle}
        exitLabel="← Leave match"
        onEditTeams={onLeave}
      />

      {strip && (
        <p className={`mp-strip${!mp.connected ? " is-off" : ""}`}>{strip}</p>
      )}
    </div>
  );
}
