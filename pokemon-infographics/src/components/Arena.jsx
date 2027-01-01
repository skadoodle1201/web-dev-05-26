import { useEffect, useState } from "react";
import { prettify, TypeBadges } from "./parts";
import Battle, { MoveMenu, BattleLog, useBattle } from "./Battle";

// True while the document itself is in browser fullscreen.
function useFullscreen() {
  const [full, setFull] = useState(false);

  useEffect(() => {
    const sync = () => setFull(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);

  const toggle = () => {
    if (document.fullscreenElement) {
      document.exitFullscreen?.();
    } else {
      document.documentElement.requestFullscreen?.().catch(() => {});
    }
  };

  return [full, toggle];
}

// The battle screen: the field (owned by Battle.jsx) plus the command
// panel with the clickable moves, the party and the log.
//
// Solo passes no `battle`, so this component runs the local engine exactly
// as before. Multiplayer passes the server's projected state instead - the
// rendering, layout and animations are the same either way.
export default function Arena({
  yourTeam,
  enemyTeam,
  onEditTeams,
  battle: provided,
  exitLabel = "← Edit teams",
}) {
  const localBattle = useBattle(yourTeam, enemyTeam);
  const battle = provided ?? localBattle;
  const { you, yourHpMap } = battle;
  const [isFullscreen, toggleFullscreen] = useFullscreen();

  if (!you || !battle.enemy) return null;

  return (
    <div className="arena-layout">
      <Battle yourTeam={yourTeam} enemyTeam={enemyTeam} battle={battle} />

      <aside className="command">
        <div className="command-head">
          <p className="step-label">Fighter</p>
          <h2>{prettify(you.name)}</h2>
          <span className="slash-rule" />
          <TypeBadges types={you.types} />
        </div>

        <section className="command-section">
          <h3 className="command-title">
            Moves{" "}
            <span className="hint">
              {battle.winner
                ? "battle over"
                : battle.yourTurn
                  ? "tap to attack"
                  : "opponent's turn…"}
            </span>
          </h3>
          <MoveMenu
            moves={you.moveSet}
            disabled={!battle.yourTurn}
            cooldownLeft={battle.cooldownLeft}
            onUse={battle.useMove}
          />
        </section>

        <section className="command-section">
          <h3 className="command-title">
            Party <span className="hint">tap to switch</span>
          </h3>
          <ul className="party-list">
            {yourTeam.map((pokemon, index) => {
              const isActive = index === battle.yourActive;
              const fainted = (yourHpMap[pokemon.id] ?? 0) <= 0;

              return (
                <li key={pokemon.id}>
                  <button
                    type="button"
                    className={`party-chip${isActive ? " is-active" : ""}`}
                    disabled={isActive || fainted || !battle.yourTurn}
                    onClick={() => battle.switchTo(index)}
                  >
                    <img src={pokemon.sprite} alt="" loading="lazy" />
                    <span className="party-name">{prettify(pokemon.name)}</span>
                    <span className="party-state">
                      {isActive ? "active" : fainted ? "fainted" : "at rest"}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="command-section command-section-log">
          <h3 className="command-title">Battle log</h3>
          <BattleLog log={battle.log} />
        </section>

        <div className="command-exit-row">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={toggleFullscreen}
            title="Toggle browser fullscreen"
          >
            {isFullscreen ? "⛶ Exit full screen" : "⛶ Full screen"}
          </button>

          <button
            type="button"
            className="btn btn-ghost"
            onClick={onEditTeams}
          >
            {exitLabel}
          </button>
        </div>
      </aside>
    </div>
  );
}
