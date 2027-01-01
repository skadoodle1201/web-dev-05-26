/* ==========================================================================
   Server side battle engine - perspective neutral and authoritative.

   The single player engine in src/components/Battle.jsx is written from one
   player's point of view ("you" vs "enemy"). This one keeps both fighters as
   side 0 and side 1 and only turns them into "you"/"enemy" at the very end,
   in project(), so a single state can be sent to both clients without them
   ever disagreeing about what happened.

   The rules are deliberately identical to single player:
     - 3 pokemon a side, 100 HP each
     - damage = power * accuracy / 100  -> 10 / 12.75 / 21
     - only the strongest move of a set has a cooldown
     - switching costs you your turn
     - whoever runs out of pokemon first loses
   ========================================================================== */

const { spriteUrlFor } = require("../pokemon.service");

const MAX_HP = 100;
const TEAM_SIZE = 3;
const MAX_MOVES = 3;
const COOLDOWN_MS = 2000;
const HIT_MS = 900;
const TACKLE_ID = 33;

const LOG_LIMIT = 14;

const prettify = (value) => String(value).replace(/-/g, " ");

// power(i)    = i < 1 ? 10 : 15 * 2 ** (i - 1)
// accuracy(i) = i < 1 ? 100 : 100 - 15 * 2 ** (i - 1)
const statsForIndex = (i) => ({
  power: i < 1 ? 10 : 15 * 2 ** (i - 1),
  accuracy: i < 1 ? 100 : 100 - 15 * 2 ** (i - 1),
});

const damageFor = (move) => {
  const value = (move.power * move.accuracy) / 100;
  return Math.round(value * 100) / 100;
};

const cooldownFor = (pokemon, move) => {
  const slots = pokemon.moveSet || [];
  if (slots.length < 2) return 0;

  const strongest = Math.max(...slots.map((slot) => slot.power));
  return move.power === strongest ? COOLDOWN_MS : 0;
};

const moveKey = (pokemon, move) => `${pokemon.id}:${move.id}`;

/* -------------------------------------------------------- team intake */

const STAT_KEYS = [
  "hp",
  "attack",
  "defense",
  "specialAttack",
  "specialDefense",
  "speed",
];

const sanitizeStats = (raw) => {
  const out = {};
  for (const key of STAT_KEYS) {
    const value = Number(raw && raw[key]);
    out[key] = Number.isFinite(value) ? Math.max(0, Math.min(255, value)) : 0;
  }
  return out;
};

// A client sends the team it picked; the server rebuilds every slot from its
// position so power and accuracy can never be spoofed - damage is always
// derived from where the move sits in the set.
const sanitizeTeam = (raw) => {
  if (!Array.isArray(raw) || raw.length !== TEAM_SIZE) return null;

  const seenPokemon = new Set();
  const team = [];

  for (const entry of raw) {
    const id = Number(entry && entry.id);
    if (!Number.isInteger(id) || id <= 0 || seenPokemon.has(id)) return null;
    seenPokemon.add(id);

    const rawSlots = entry && Array.isArray(entry.moveSet) ? entry.moveSet : [];
    const seenMoves = new Set();
    const slots = [];

    for (const slot of rawSlots) {
      if (slots.length >= MAX_MOVES) break;

      const moveId = Number(slot && slot.id);
      if (!Number.isFinite(moveId) || seenMoves.has(moveId)) continue;
      seenMoves.add(moveId);

      slots.push({
        id: moveId,
        name: String((slot && slot.name) || "move").slice(0, 64),
        index: slots.length,
        ...statsForIndex(slots.length),
      });
    }

    if (slots.length === 0) return null;

    const types = Array.isArray(entry.types) ? entry.types : [];

    team.push({
      id,
      name: String(entry.name || `pokemon-${id}`).slice(0, 64),
      sprite: spriteUrlFor(id),
      types: types
        .slice(0, 4)
        .map((type, index) => ({
          name: String((type && type.name) || "unknown").slice(0, 24),
          slot: index + 1,
        })),
      baseScore: Number(entry.baseScore) || 0,
      stats: sanitizeStats(entry.stats),
      moveSet: slots,
      pickedIds: slots.filter((slot) => slot.id !== TACKLE_ID).map((slot) => slot.id),
    });
  }

  return team;
};

/* ------------------------------------------------------------- helpers */

const fullHp = (team) => Object.fromEntries(team.map((p) => [p.id, MAX_HP]));

const clampHp = (current, damage) =>
  Math.max(0, Math.round(((current ?? 0) - damage) * 100) / 100);

const pushLog = (log, entries) => [
  ...entries.slice().reverse(),
  ...log,
].slice(0, LOG_LIMIT);

const clone = (prev) => ({
  ...prev,
  active: [...prev.active],
  hp: [{ ...prev.hp[0] }, { ...prev.hp[1] }],
  cooldowns: { ...prev.cooldowns },
  log: [...prev.log],
});

const finish = (next, winner) => {
  next.winner = winner;
  next.phase = "over";
  next.endedAt = Date.now();
};

/* --------------------------------------------------------------- state */

const createBattle = (teamA, teamB) => ({
  teams: [teamA, teamB],
  active: [0, 0],
  hp: [fullHp(teamA), fullHp(teamB)],
  cooldowns: {},
  turn: 1,
  phase: 0,
  winner: null,
  hit: null,
  hitSeq: 0,
  log: [
    {
      kind: "start",
      a: prettify(teamA[0].name),
      b: prettify(teamB[0].name),
    },
  ],
  startedAt: Date.now(),
  endedAt: null,
});

/* ----------------------------------------------------------- actions */

// side plays moveIndex against the other side. Returns the same object when
// the action is not legal (wrong turn, finished match, bad slot).
const useMove = (prev, side, moveIndex, now = Date.now()) => {
  if (prev.winner !== null || prev.phase !== side) return prev;
  if (side !== 0 && side !== 1) return prev;

  const other = side === 0 ? 1 : 0;
  const attacker = prev.teams[side][prev.active[side]];
  const defender = prev.teams[other][prev.active[other]];
  if (!attacker || !defender) return prev;

  const slots = attacker.moveSet || [];
  const move =
    slots.find((slot) => slot.index === Number(moveIndex)) || slots[0];
  if (!move) return prev;

  const next = clone(prev);
  const entries = [];

  const damage = damageFor(move);
  const defenderHp = clampHp(prev.hp[other][defender.id], damage);
  next.hp[other] = { ...prev.hp[other], [defender.id]: defenderHp };

  next.hitSeq = prev.hitSeq + 1;
  next.hit = {
    id: next.hitSeq,
    attackerSide: side,
    attackerId: attacker.id,
    targetSide: other,
    targetId: defender.id,
    amount: damage,
    move: prettify(move.name),
  };

  entries.push({
    kind: "move",
    side,
    attacker: prettify(attacker.name),
    defender: prettify(defender.name),
    move: prettify(move.name),
    damage,
    defenderHp,
  });

  const cooldown = cooldownFor(attacker, move);
  if (cooldown > 0) {
    next.cooldowns = {
      ...prev.cooldowns,
      [`${side}:${moveKey(attacker, move)}`]: now + cooldown,
    };
  }

  if (defenderHp <= 0) {
    entries.push({ kind: "faint", pokemon: prettify(defender.name) });

    const survivor = prev.teams[other].findIndex(
      (pokemon) => (next.hp[other][pokemon.id] ?? 0) > 0,
    );

    if (survivor === -1) {
      finish(next, side);
      entries.push({ kind: "win", winner: side });
    } else {
      next.active[other] = survivor;
      entries.push({
        kind: "sendout",
        side: other,
        pokemon: prettify(prev.teams[other][survivor].name),
      });
    }
  }

  if (next.winner === null) {
    next.phase = other;
    // A full round is closed when control comes back to player 0.
    if (next.phase === 0) next.turn = prev.turn + 1;
  }

  next.log = pushLog(prev.log, entries);
  return next;
};

// Swapping pokemon spends your turn exactly like an attack does.
const switchTo = (prev, side, index) => {
  if (prev.winner !== null || prev.phase !== side) return prev;
  if (side !== 0 && side !== 1) return prev;

  const other = side === 0 ? 1 : 0;
  const slot = Number(index);
  const incoming = prev.teams[side][slot];
  if (!incoming || slot === prev.active[side]) return prev;
  if ((prev.hp[side][incoming.id] ?? 0) <= 0) return prev;

  const next = clone(prev);
  next.active[side] = slot;
  next.hit = null;
  next.phase = other;
  if (next.phase === 0) next.turn = prev.turn + 1;
  next.log = pushLog(prev.log, [
    { kind: "switch", side, turn: prev.turn, pokemon: prettify(incoming.name) },
  ]);

  return next;
};

// A player never came back: the other one takes the match.
const forfeit = (prev, loser) => {
  if (prev.winner !== null) return prev;
  if (loser !== 0 && loser !== 1) return prev;

  const winner = loser === 0 ? 1 : 0;
  const next = clone(prev);
  finish(next, winner);
  next.hit = null;
  next.log = pushLog(prev.log, [
    { kind: "forfeit", loser, winner },
    { kind: "win", winner },
  ]);
  return next;
};

// Both players vanished - the only way this match can end level.
const declareDraw = (prev) => {
  if (prev.winner !== null) return prev;

  const next = clone(prev);
  finish(next, "draw");
  next.hit = null;
  next.log = pushLog(prev.log, [
    { kind: "draw" },
    { kind: "win", winner: "draw" },
  ]);
  return next;
};

/* -------------------------------------------------------- projection */

// Every log entry is stored as data, not prose, so each player reads it from
// their own side of the ring.
const renderLog = (entry, viewer) => {
  switch (entry.kind) {
    case "start":
      return viewer === 0
        ? `Battle start! ${entry.a} faces ${entry.b.toUpperCase()}.`
        : `Battle start! ${entry.b} faces ${entry.a.toUpperCase()}.`;

    case "move":
      return entry.side === viewer
        ? `You used ${entry.move} — ${entry.damage} damage. ` +
            `${entry.defender}: ${entry.defenderHp}/${MAX_HP} HP.`
        : `${entry.attacker} used ${entry.move} — ${entry.damage} damage. ` +
            `You: ${entry.defenderHp}/${MAX_HP} HP.`;

    case "faint":
      return `${entry.pokemon} fainted!`;

    case "sendout":
      return entry.side === viewer
        ? `You sent out ${entry.pokemon}.`
        : `Opponent sent out ${entry.pokemon}.`;

    case "switch":
      return `Turn ${entry.turn} — ${
        entry.side === viewer ? "you" : "opponent"
      } sent out ${entry.pokemon}.`;

    case "forfeit":
      return entry.winner === viewer
        ? "Opponent left the match — you win by forfeit."
        : "You left the match — you lost by forfeit.";

    case "draw":
      return "Both players left the match — it's a draw.";

    case "win":
      if (entry.winner === "draw") return "The match ends in a draw.";
      return entry.winner === viewer ? "You won the battle!" : "You lost the battle.";

    default:
      return "";
  }
};

// Turn one shared state into the exact shape single player already renders,
// seen from `viewer`'s side.
const project = (state, viewer, now = Date.now()) => {
  const other = viewer === 0 ? 1 : 0;
  const you = state.teams[viewer][state.active[viewer]];
  const enemy = state.teams[other][state.active[other]];
  const yourHpMap = state.hp[viewer];
  const enemyHpMap = state.hp[other];

  const prefix = `${viewer}:`;
  const cooldowns = {};
  for (const key of Object.keys(state.cooldowns)) {
    if (key.startsWith(prefix)) {
      cooldowns[key.slice(prefix.length)] = state.cooldowns[key];
    }
  }

  const hit = state.hit
    ? {
        ...state.hit,
        attackerSide: state.hit.attackerSide === viewer ? "you" : "enemy",
        targetSide: state.hit.targetSide === viewer ? "you" : "enemy",
      }
    : null;

  return {
    you,
    enemy,
    yourTeam: state.teams[viewer],
    enemyTeam: state.teams[other],
    yourHp: yourHpMap[you.id] ?? 0,
    enemyHp: enemyHpMap[enemy.id] ?? 0,
    yourHpMap,
    enemyHpMap,
    yourActive: state.active[viewer],
    enemyActive: state.active[other],
    turn: state.turn,
    phase:
      state.phase === "over" ? "over" : state.phase === viewer ? "yours" : "theirs",
    yourTurn: state.phase === viewer,
    log: state.log.map((entry) => renderLog(entry, viewer)),
    winner:
      state.winner === null
        ? null
        : state.winner === "draw"
          ? "draw"
          : state.winner === viewer
            ? "you"
            : "enemy",
    hit,
    cooldowns,
    now,
  };
};

const isOver = (state) => Boolean(state && state.winner !== null);

module.exports = {
  MAX_HP,
  TEAM_SIZE,
  MAX_MOVES,
  COOLDOWN_MS,
  HIT_MS,
  TACKLE_ID,
  prettify,
  statsForIndex,
  damageFor,
  cooldownFor,
  moveKey,
  sanitizeTeam,
  createBattle,
  useMove,
  switchTo,
  forfeit,
  declareDraw,
  project,
  renderLog,
  isOver,
};
