import { useEffect, useState } from "react";
import { HpBar, MAX_HP, TypeBadges, prettify } from "./parts";
import { TeamRow } from "./PokemonCard";

/* --------------------------------------------------------------- engine */

// Pause between your move landing and the opponent answering back, so the
// two halves of a round are visibly separate turns.
export const OPPONENT_TURN_MS = 1000;

// The strongest move in a set cannot be spammed: it needs this long before
// it can be used again.
export const COOLDOWN_MS = 2000;

// How long the hit reaction (shake, flash, floating damage) stays on screen
// before the state clears, so the next hit can replay it.
export const HIT_MS = 900;

// damage = power * accuracy / 100, expressed as a percentage of the
// 100 HP pool - so slot 0 (10 / 100) takes 10 HP, slot 1 (15 / 85)
// takes 12.75 HP and slot 2 (30 / 70) takes 21 HP.
export const damageFor = (move) => {
  const value = (move.power * move.accuracy) / 100;
  return Math.round(value * 100) / 100;
};

// Only the hardest hitting move of a set is gated, and only when there is
// more than one move to pick from (locking a one-move set would deadlock).
export const cooldownFor = (pokemon, move) => {
  const slots = pokemon.moveSet || [];
  if (slots.length < 2) return 0;

  const strongest = Math.max(...slots.map((slot) => slot.power));
  return move.power === strongest ? COOLDOWN_MS : 0;
};

export const moveKey = (pokemon, move) => `${pokemon.id}:${move.id}`;

const fullHp = (team) =>
  Object.fromEntries(team.map((pokemon) => [pokemon.id, MAX_HP]));

const clampHp = (current, damage) =>
  Math.max(0, Math.round(((current ?? 0) - damage) * 100) / 100);

const yourMoveAt = (pokemon, index) => {
  const slots = pokemon.moveSet || [];
  return slots.find((slot) => slot.index === index) || slots[0] || null;
};

// The opponent answers with a slot of its own move set.
const randomMove = (pokemon, random = Math.random) => {
  const slots = pokemon.moveSet || [];
  if (slots.length === 0) return null;
  return slots[Math.floor(random() * slots.length)];
};

const pushLog = (state, entries) =>
  [...entries.reverse(), ...state.log].slice(0, 14);

const clone = (prev) => ({
  ...prev,
  hp: { you: { ...prev.hp.you }, enemy: { ...prev.hp.enemy } },
  cooldowns: { ...prev.cooldowns },
});

// Whoever runs out of pokemon first loses.
const afterFaint = (side, team, hpMap, next, entries) => {
  const survivor = team.findIndex((pokemon) => (hpMap[pokemon.id] ?? 0) > 0);

  if (survivor === -1) {
    next.winner = side === "enemy" ? "you" : "enemy";
    entries.push(
      side === "enemy" ? "You won the battle!" : "You lost the battle.",
    );
    return;
  }

  if (side === "enemy") {
    next.enemyActive = survivor;
    entries.push(`Opponent sent out ${prettify(team[survivor].name)}.`);
  } else {
    next.yourActive = survivor;
    entries.push(`You sent out ${prettify(team[survivor].name)}.`);
  }
};

/* ---------------------------------------------------------- your turn */

// Your move only: it deducts your damage from the opponent and then hands
// the turn over. Nothing of theirs lands here.
export const applyYourMove = (
  prev,
  yourTeam,
  enemyTeam,
  moveIndex,
  now = Date.now(),
) => {
  if (prev.winner || prev.phase !== "yours") return prev;

  const attacker = yourTeam[prev.yourActive];
  const defender = enemyTeam[prev.enemyActive];
  const move = attacker && yourMoveAt(attacker, moveIndex);
  if (!attacker || !defender || !move) return prev;

  const next = clone(prev);
  const entries = [];

  const damage = damageFor(move);
  const defenderHp = clampHp(prev.hp.enemy[defender.id], damage);
  next.hp.enemy[defender.id] = defenderHp;

  // Tell the UI who just landed a hit so it can react visually.
  next.hit = {
    id: (prev.hit?.id ?? 0) + 1,
    attackerSide: "you",
    attackerId: attacker.id,
    targetSide: "enemy",
    targetId: defender.id,
    amount: damage,
    move: prettify(move.name),
  };

  entries.push(
    `You used ${prettify(move.name)} — ${damage} damage. ` +
      `${prettify(defender.name)}: ${defenderHp}/${MAX_HP} HP.`,
  );

  // Gate the hardest hitting move so it cannot be spammed.
  const cooldown = cooldownFor(attacker, move);
  if (cooldown > 0) {
    next.cooldowns[moveKey(attacker, move)] = now + cooldown;
  }

  if (defenderHp <= 0) {
    entries.push(`${prettify(defender.name)} fainted!`);
    afterFaint("enemy", enemyTeam, next.hp.enemy, next, entries);
  }

  next.phase = next.winner ? "over" : "theirs";
  next.log = pushLog(prev, entries);

  return next;
};

/* ------------------------------------------------------ opponent's turn */

// The opponent's half of the round: it answers with one of its moves and
// hands control back to you.
export const applyOpponentMove = (
  prev,
  yourTeam,
  enemyTeam,
  random = Math.random,
) => {
  if (prev.winner || prev.phase !== "theirs") return prev;

  const attacker = enemyTeam[prev.enemyActive];
  const defender = yourTeam[prev.yourActive];
  const move = attacker && randomMove(attacker, random);

  // Nothing to attack with - still close the round.
  if (!attacker || !defender || !move) {
    return { ...prev, phase: "yours", turn: prev.turn + 1 };
  }

  const next = clone(prev);
  const entries = [];

  const damage = damageFor(move);
  const defenderHp = clampHp(prev.hp.you[defender.id], damage);
  next.hp.you[defender.id] = defenderHp;

  next.hit = {
    id: (prev.hit?.id ?? 0) + 1,
    attackerSide: "enemy",
    attackerId: attacker.id,
    targetSide: "you",
    targetId: defender.id,
    amount: damage,
    move: prettify(move.name),
  };

  entries.push(
    `${prettify(attacker.name)} used ${prettify(move.name)} — ${damage} damage. ` +
      `You: ${defenderHp}/${MAX_HP} HP.`,
  );

  if (defenderHp <= 0) {
    entries.push(`${prettify(defender.name)} fainted!`);
    afterFaint("you", yourTeam, next.hp.you, next, entries);
  }

  next.turn = prev.turn + 1;
  next.phase = next.winner ? "over" : "yours";
  next.log = pushLog(prev, entries);

  return next;
};

/* ------------------------------------------------------------ the hook */

// Owns everything that happens inside a battle: HP, turns, fainting, the
// cooldowns and the back-and-forth timing. Arena only renders it.
export function useBattle(yourTeam, enemyTeam) {
  const [battle, setBattle] = useState(() => {
    const firstYours = yourTeam[0];
    const firstTheirs = enemyTeam[0];

    return {
      yourActive: 0,
      enemyActive: 0,
      turn: 1,
      phase: "yours",
      cooldowns: {},
      hit: null,
      hp: { you: fullHp(yourTeam), enemy: fullHp(enemyTeam) },
      log: [
        firstYours && firstTheirs
          ? `Battle start! ${prettify(firstYours.name)} faces ${prettify(
              firstTheirs.name,
            ).toUpperCase()}.`
          : "Battle start!",
      ],
      winner: null,
    };
  });

  const [now, setNow] = useState(() => Date.now());

  const you = yourTeam[battle.yourActive];
  const enemy = enemyTeam[battle.enemyActive];
  const yourHp = battle.hp.you[you?.id] ?? 0;
  const enemyHp = battle.hp.enemy[enemy?.id] ?? 0;

  const yourTurn = !battle.winner && battle.phase === "yours";

  /* opponent takes its turn after yours */
  useEffect(() => {
    if (battle.winner || battle.phase !== "theirs") return;

    const timer = setTimeout(() => {
      setBattle((prev) =>
        prev.winner || prev.phase !== "theirs"
          ? prev
          : applyOpponentMove(prev, yourTeam, enemyTeam),
      );
    }, OPPONENT_TURN_MS);

    return () => clearTimeout(timer);
  }, [battle.phase, battle.winner, yourTeam, enemyTeam]);

  /* tick while a move is cooling down, so the button can count down */
  const cooling = Object.values(battle.cooldowns).some(
    (readyAt) => readyAt > now,
  );

  useEffect(() => {
    if (!cooling) return;
    const ticker = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(ticker);
  }, [cooling]);

  /* actions */

  const useMove = (moveIndex) => {
    if (!yourTurn) return;
    setBattle((prev) => applyYourMove(prev, yourTeam, enemyTeam, moveIndex));
  };

  // Switching spends your turn, so the opponent answers afterwards.
  const switchTo = (index) => {
    const incoming = yourTeam[index];
    if (!yourTurn || index === battle.yourActive || !incoming) return;
    if ((battle.hp.you[incoming.id] ?? 0) <= 0) return;

    setBattle((prev) => {
      if (prev.winner || prev.phase !== "yours") return prev;

      return {
        ...prev,
        yourActive: index,
        phase: "theirs",
        hit: null,
        log: pushLog(prev, [
          `Turn ${prev.turn} — you sent out ${prettify(incoming.name)}.`,
        ]),
      };
    });
  };

  // Milliseconds left before the strongest move is usable again.
  const cooldownLeft = (move) => {
    if (!you) return 0;
    const readyAt = battle.cooldowns[moveKey(you, move)] || 0;
    return Math.max(0, readyAt - now);
  };

  return {
    you,
    enemy,
    yourHp,
    enemyHp,
    yourHpMap: battle.hp.you,
    enemyHpMap: battle.hp.enemy,
    yourActive: battle.yourActive,
    enemyActive: battle.enemyActive,
    turn: battle.turn,
    phase: battle.phase,
    yourTurn,
    log: battle.log,
    winner: battle.winner,
    hit: battle.hit,
    cooldownLeft,
    useMove,
    switchTo,
    clearHit: (id) =>
      setBattle((prev) =>
        prev.hit && prev.hit.id === id ? { ...prev, hit: null } : prev,
      ),
  };
}

/* ------------------------------------------------------------ components */

// One fighter on the stage. When `hit` names this pokemon as the target it
// flashes, shakes and throws up a floating damage number; when it names it
// as the attacker it lunges forward.
export function Fighter({ pokemon, hp, side, hit, onExpire }) {
  const fainted = hp <= 0;

  const isTarget =
    Boolean(hit) && hit.targetSide === side && hit.targetId === pokemon.id;
  const isAttacker =
    Boolean(hit) &&
    hit.attackerSide === side &&
    hit.attackerId === pokemon.id;

  const classes = ["fighter", `fighter-${side}`];
  if (isTarget && !fainted) classes.push("is-hit");
  if (isTarget && fainted) classes.push("is-ko");
  if (isAttacker && !isTarget) classes.push("is-attacking");

  // A fresh key per hit makes the CSS animations replay from the start.
  const hitKey = isTarget && hit ? `hit-${hit.id}` : null;

  return (
    <div className={classes.join(" ")}>
      <div className="fighter-glow" />

      {isTarget && hit && (
        <span className="hit-spark" key={`spark-${hit.id}`} aria-hidden="true" />
      )}

      <div className="fighter-sprite">
        <img src={pokemon.sprite} alt={pokemon.name} />
      </div>

      {/* floating damage number + move name, keyed so it replays */}
      {isTarget && hit && (
        <div className="hit-popup" key={hitKey} aria-hidden="true">
          <span className="hit-amount">-{hit.amount}</span>
          <span className="hit-move">{hit.move}</span>
        </div>
      )}

      <div className="fighter-body">
        <div className="fighter-top">
          <span className="pokemon-id">#{pokemon.id}</span>
          <span className={`tag tag-${side}`}>{fainted ? "fainted" : "active"}</span>
        </div>

        <h3 className="fighter-name">{prettify(pokemon.name)}</h3>
        <TypeBadges types={pokemon.types} />

        <HpBar current={hp} max={MAX_HP} side={side} />

        <div className="fighter-stats-mini">
          <span>
            <b>{pokemon.baseScore}</b> base
          </span>
          <span>
            <b>{pokemon.stats.attack}</b> atk
          </span>
          <span>
            <b>{pokemon.stats.speed}</b> spd
          </span>
        </div>
      </div>

      {/* drop the hit state once the animation has had time to finish */}
      {hitKey && onExpire ? (
        <HitExpire hitId={hit.id} onExpire={onExpire} />
      ) : null}
    </div>
  );
}

// Clears the transient hit after the animations run, so the next click
// starts from a clean slate (and repeated hits on the same frame replay).
function HitExpire({ hitId, onExpire }) {
  useEffect(() => {
    const timer = setTimeout(() => onExpire(hitId), HIT_MS);
    return () => clearTimeout(timer);
  }, [hitId, onExpire]);

  return null;
}

// Clickable move set - each button deducts its damage from the opponent.
export function MoveMenu({ moves, disabled, cooldownLeft, onUse }) {
  return (
    <ol className="move-slots">
      {moves.map((move) => {
        const left = cooldownLeft ? cooldownLeft(move) : 0;
        const waiting = left > 0;

        return (
          <li key={`${move.index}-${move.id}`}>
            <button
              type="button"
              className="move-slot move-btn"
              disabled={disabled || waiting}
              onClick={() => onUse(move.index)}
              title={
                waiting
                  ? `Cooldown: ${(left / 1000).toFixed(1)}s left`
                  : `Deal ${damageFor(move)} damage`
              }
            >
              <span className="move-slot-index">slot {move.index}</span>
              <span className="move-name">{prettify(move.name)}</span>
              <span className="move-stats">
                {move.power} power &middot; {move.accuracy}% acc &middot;{" "}
                {waiting ? (
                  <span className="move-cooldown">
                    {(left / 1000).toFixed(1)}s
                  </span>
                ) : (
                  `${damageFor(move)} hp`
                )}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

export function BattleLog({ log }) {
  return (
    <ol className="battle-log">
      {log.length === 0 && <li className="log-empty">No moves yet.</li>}
      {log.map((entry, index) => (
        <li key={`${entry}-${index}`} className={index === 0 ? "fresh" : ""}>
          {entry}
        </li>
      ))}
    </ol>
  );
}

/* ------------------------------------------------------------ fight HUD */

// The fighting-game health bar across the top of the screen: your side
// drains right to left, the opponent's left to right, with the round
// counter between them.
export function FightHud({
  you,
  enemy,
  yourHp,
  enemyHp,
  turn,
  winner,
  yourTurn,
  teamSize,
  yourActive,
  enemyActive,
  hit = null,
}) {
  const yourPct = Math.max(0, Math.min((yourHp / MAX_HP) * 100, 100));
  const enemyPct = Math.max(0, Math.min((enemyHp / MAX_HP) * 100, 100));

  const yourHit = hit && hit.targetSide === "you" ? hit : null;
  const enemyHit = hit && hit.targetSide === "enemy" ? hit : null;

  const status = winner
    ? winner === "draw"
      ? "draw"
      : winner === "you"
        ? "you win"
        : "you lose"
    : yourTurn
      ? "fight!"
      : "wait…";

  return (
    <header className="fight-hud">
      <div className="hud-side hud-side-you">
        <div className="hud-name-row">
          <span className="hud-name">{prettify(you.name)}</span>
          <span className="hud-stock">
            {yourActive + 1}/{teamSize}
          </span>
        </div>
        <div className={`hud-bar hud-bar-you${yourHit ? " is-hit" : ""}`}>
          {/* the red "damage taken" trail that catches up a beat later */}
          <span className="hud-bar-ghost" style={{ width: `${yourPct}%` }} />
          <span className="hud-bar-fill" style={{ width: `${yourPct}%` }} />
          <span className="hud-bar-gloss" />
          {yourHit && (
            <span className="hud-hit-flash" key={`flash-you-${yourHit.id}`} />
          )}
          {yourHit && (
            <span className="hud-damage" key={`dmg-you-${yourHit.id}`}>
              -{yourHit.amount}
            </span>
          )}
        </div>
        <span className="hud-hp-num">{yourHp}</span>
      </div>

      <div className="hud-center">
        <span className="hud-round">round {turn}</span>
        <span
          className={`hud-status ${
            winner ? "is-over" : yourTurn ? "is-you" : "is-them"
          }`}
        >
          {status}
        </span>
      </div>

      <div className="hud-side hud-side-them">
        <div className="hud-name-row">
          <span className="hud-stock">
            {enemyActive + 1}/{teamSize}
          </span>
          <span className="hud-name">{prettify(enemy.name)}</span>
        </div>
        <div className={`hud-bar hud-bar-them${enemyHit ? " is-hit" : ""}`}>
          <span className="hud-bar-ghost" style={{ width: `${enemyPct}%` }} />
          <span className="hud-bar-fill" style={{ width: `${enemyPct}%` }} />
          <span className="hud-bar-gloss" />
          {enemyHit && (
            <span className="hud-hit-flash" key={`flash-enemy-${enemyHit.id}`} />
          )}
          {enemyHit && (
            <span className="hud-damage" key={`dmg-enemy-${enemyHit.id}`}>
              -{enemyHit.amount}
            </span>
          )}
        </div>
        <span className="hud-hp-num">{enemyHp}</span>
      </div>
    </header>
  );
}

/* ------------------------------------------------------------- battlefield */

// Landscape stage: both teams tucked into the corners, the two active
// pokemon side by side in the middle.
export default function Battle({ yourTeam, enemyTeam, battle }) {
  const { you, enemy, yourHp, enemyHp, turn, winner, yourTurn, hit, clearHit } =
    battle;

  if (!you || !enemy) return null;

  return (
    <section className="battlefield">
      <div className="stage-bg" aria-hidden="true">
        <span className="stage-sky" />
        <span className="stage-gate" />
        <span className="stage-floor" />
        <span className="stage-ray stage-ray-1" />
        <span className="stage-ray stage-ray-2" />
        <span className="stage-ray stage-ray-3" />
        <span className="stage-ember stage-ember-1" />
        <span className="stage-ember stage-ember-2" />
        <span className="stage-ember stage-ember-3" />
        <span className="stage-ember stage-ember-4" />
        <span className="stage-ember stage-ember-5" />
        <span className="stage-vignette" />
      </div>

      <FightHud
        you={you}
        enemy={enemy}
        yourHp={yourHp}
        enemyHp={enemyHp}
        turn={turn}
        winner={winner}
        yourTurn={yourTurn}
        teamSize={yourTeam.length}
        yourActive={battle.yourActive}
        enemyActive={battle.enemyActive}
        hit={hit}
      />

      {winner && (
        <p className={`battle-result battle-result-${winner}`}>
          {winner === "draw"
            ? "draw"
            : winner === "you"
              ? "you win"
              : "you lose"}
        </p>
      )}

      <div className="field-stage">
        <div className="field-corner field-corner-enemy">
          <p className="field-tag">Opponent</p>
          <TeamRow
            team={enemyTeam}
            activeIndex={battle.enemyActive}
            side="enemy"
            canSwitch={false}
            onSwitch={() => {}}
            hp={battle.enemyHpMap}
          />
        </div>

        <div className="field-duel">
          <Fighter
            pokemon={you}
            hp={yourHp}
            side="you"
            hit={hit}
            onExpire={clearHit}
          />

          <div className="duel-vs">
            <span className="vs-badge">VS</span>
          </div>

          <Fighter
            pokemon={enemy}
            hp={enemyHp}
            side="enemy"
            hit={hit}
            onExpire={clearHit}
          />
        </div>

        <div className="field-corner field-corner-you">
          <TeamRow
            team={yourTeam}
            activeIndex={battle.yourActive}
            side="you"
            canSwitch={yourTurn}
            onSwitch={battle.switchTo}
            hp={battle.yourHpMap}
          />
          <p className="field-tag field-tag-you">You</p>
        </div>
      </div>
    </section>
  );
}
