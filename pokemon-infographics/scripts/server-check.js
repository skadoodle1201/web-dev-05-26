/* ==========================================================================
   Server battle engine check.

   The multiplayer engine in server/battle-engine.js has to behave exactly
   like the single player engine in src/components/Battle.jsx - same damage,
   same turn structure, same cooldown, same prose - otherwise a room and a
   solo match would feel like two different games.

   Run with: node scripts/server-check.js
   ========================================================================== */

const assert = (condition, message) => {
  if (!condition) throw new Error(`FAIL: ${message}`);
};

const eq = (actual, expected, message) =>
  assert(
    actual === expected,
    `${message} (got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)})`,
  );

const engine = require("../server/battle-engine");
const { RoomManager } = require("../server/room-manager");

const {
  damageFor,
  statsForIndex,
  cooldownFor,
  sanitizeTeam,
  createBattle,
  useMove,
  switchTo,
  forfeit,
  declareDraw,
  project,
  renderLog,
  isOver,
  COOLDOWN_MS,
  MAX_HP,
  TEAM_SIZE,
} = engine;

/* ------------------------------------------------------------ fixtures */

// The shape the client sends over the wire. Power and accuracy are NOT
// trusted: the server rebuilds every slot from its position.
const entry = (id, name) => ({
  id,
  name,
  sprite: `https://client.invalid/${id}.png`,
  types: [{ name: "fire", slot: 1 }],
  baseScore: 88.65,
  stats: {
    hp: 78,
    attack: 84,
    defense: 78,
    specialAttack: 109,
    specialDefense: 85,
    speed: 100,
  },
  moveSet: [
    { id: 33, name: "tackle", index: 0 },
    { id: 5, name: "mega-punch", index: 1 },
    { id: 7, name: "fire-punch", index: 2, power: 9999, accuracy: 100 },
  ],
});

const rawA = [entry(6, "charizard"), entry(25, "pikachu"), entry(3, "venusaur")];
const rawB = [entry(9, "blastoise"), entry(1, "bulbasaur"), entry(4, "charmander")];

const teamA = sanitizeTeam(rawA);
const teamB = sanitizeTeam(rawB);

const fresh = () => createBattle(teamA, teamB);

/* ------------------------------------------------------------- damage */

eq(statsForIndex(0).power, 10, "slot 0 power");
eq(statsForIndex(0).accuracy, 100, "slot 0 accuracy");
eq(statsForIndex(1).power, 15, "slot 1 power");
eq(statsForIndex(1).accuracy, 85, "slot 1 accuracy");
eq(statsForIndex(2).power, 30, "slot 2 power");
eq(statsForIndex(2).accuracy, 70, "slot 2 accuracy");

eq(damageFor({ power: 10, accuracy: 100 }), 10, "slot 0 damage");
eq(damageFor({ power: 15, accuracy: 85 }), 12.75, "slot 1 damage");
eq(damageFor({ power: 30, accuracy: 70 }), 21, "slot 2 damage");

/* -------------------------------------------------------- team intake */

assert(Array.isArray(teamA) && teamA.length === TEAM_SIZE, "team A not built");
assert(Array.isArray(teamB) && teamB.length === TEAM_SIZE, "team B not built");

eq(teamA[0].moveSet.length, 3, "three slots expected");
eq(
  teamA[0].moveSet.map((move) => move.index).join(","),
  "0,1,2",
  "slot indices must be positional",
);
eq(
  teamA[0].moveSet.map((move) => move.power).join(","),
  "10,15,30",
  "slot powers must be rebuilt server side",
);
eq(
  teamA[0].moveSet.map((move) => move.accuracy).join(","),
  "100,85,70",
  "slot accuracies must be rebuilt server side",
);

// The spoofed fire-punch (power 9999) must come back as a plain slot 2.
eq(teamA[0].moveSet[2].power, 30, "client power must be ignored");

// Sprites are rebuilt from the id - a client cannot point a player at a
// hostile image host.
assert(
  teamA[0].sprite.startsWith(
    "https://raw.githubusercontent.com/PokeAPI/sprites/",
  ),
  "sprite URL must be rebuilt server side",
);

eq(sanitizeTeam(rawA.slice(0, 2)), null, "a team needs 3 pokemon");
eq(sanitizeTeam([]), null, "an empty team is not a team");
eq(
  sanitizeTeam([rawA[0], rawA[0], rawA[1]]),
  null,
  "duplicate pokemon must be rejected",
);
eq(
  sanitizeTeam([
    { id: 6, name: "charizard", moveSet: [] },
    rawA[1],
    rawA[2],
  ]),
  null,
  "a pokemon without moves must be rejected",
);
eq(sanitizeTeam("nope"), null, "a non-array team must be rejected");

/* ------------------------------------------------------- battle setup */

const battle = fresh();
eq(battle.hp[0][6], MAX_HP, "side 0 starts at full HP");
eq(battle.hp[1][9], MAX_HP, "side 1 starts at full HP");
eq(battle.active[0], 0, "side 0 leads with slot 0");
eq(battle.active[1], 0, "side 1 leads with slot 0");
eq(battle.phase, 0, "side 0 opens the match");
eq(battle.turn, 1, "round counter starts at 1");
eq(battle.winner, null, "nobody has won yet");
eq(battle.log.length, 1, "the start banner is the first log entry");
eq(
  renderLog(battle.log[0], 0),
  "Battle start! charizard faces BLASTOISE.",
  "start banner for side 0",
);
eq(
  renderLog(battle.log[0], 1),
  "Battle start! blastoise faces CHARIZARD.",
  "start banner for side 1",
);

/* ------------------------------------------------------- turn ordering */

// Acting out of turn must be a no-op, never a silent extra attack.
eq(useMove(battle, 1, 0), battle, "side 1 must not act first");

const afterA = useMove(battle, 0, 0);
assert(afterA !== battle, "side 0's move was rejected");
eq(afterA.hp[1][9], 90, "slot 0 deducts 10 HP");
eq(afterA.hp[0][6], MAX_HP, "your own HP does not move on your turn");
eq(afterA.phase, 1, "the turn passes to side 1");
eq(afterA.turn, 1, "the round is not over yet");
eq(useMove(afterA, 0, 0), afterA, "nobody may act twice in a row");

const afterB = useMove(afterA, 1, 0);
assert(afterB !== afterA, "side 1's move was rejected");
eq(afterB.hp[0][6], 90, "the counter attack landed");
eq(afterB.hp[1][9], 90, "side 1's HP is untouched by its own attack");
eq(afterB.phase, 0, "control returns to side 0");
eq(afterB.turn, 2, "the round advanced");

/* -------------------------------------------------------- slot damage */

const slotOne = useMove(fresh(), 0, 1);
eq(slotOne.hp[1][9], 87.25, "slot 1 deducts 12.75 HP");
const slotTwo = useMove(fresh(), 0, 2);
eq(slotTwo.hp[1][9], 79, "slot 2 deducts 21 HP");

/* ----------------------------------------------------------- cooldown */

const cooled = useMove(fresh(), 0, 2, 1000);
eq(
  cooled.cooldowns["0:6:7"],
  1000 + COOLDOWN_MS,
  "the strongest move arms a side scoped cooldown",
);
eq(cooled.cooldowns["0:6:33"], undefined, "tackle never cools down");

// The projection strips the side prefix so the client key matches again.
eq(
  project(cooled, 0, 1000).cooldowns["6:7"],
  1000 + COOLDOWN_MS,
  "side 0 sees its own cooldown",
);
eq(
  project(cooled, 1, 1000).cooldowns["6:7"],
  undefined,
  "the opponent must not inherit your cooldown",
);

eq(
  cooldownFor(
    { ...teamA[0], moveSet: [teamA[0].moveSet[0]] },
    teamA[0].moveSet[0],
  ),
  0,
  "a one move set must never lock up",
);

/* -------------------------------------------------- faint and send-out */

const fainting = fresh();
fainting.hp[1][9] = 10; // blastoise is one tackle from fainting
const afterFaint = useMove(fainting, 0, 0);
eq(afterFaint.hp[1][9], 0, "the fainting blow lands");
eq(afterFaint.active[1], 1, "side 1 sends out its next pokemon");
const sendOut = afterFaint.log.find((line) => line.kind === "sendout");
assert(sendOut, "the send-out is missing from the log");
eq(renderLog(sendOut, 1), "You sent out bulbasaur.", "side 1 reads its own send-out");
eq(
  renderLog(sendOut, 0),
  "Opponent sent out bulbasaur.",
  "side 0 reads it as the opponent's",
);

/* ---------------------------------------------------------------- win */

const dying = fresh();
dying.hp[1][9] = 0;
dying.hp[1][1] = 0;
dying.hp[1][4] = 10;
dying.active[1] = 2; // the last one standing is already in the ring
const won = useMove(dying, 0, 0);
eq(won.winner, 0, "clearing the last pokemon wins the match");
eq(won.phase, "over", "a finished match stops accepting moves");
assert(isOver(won), "isOver should report a finished match");
eq(useMove(won, 0, 0), won, "a finished match rejects further moves");
eq(
  renderLog(won.log[0], 0),
  "You won the battle!",
  "the winner reads its own victory",
);
eq(
  renderLog(won.log[0], 1),
  "You lost the battle.",
  "the loser reads the same entry as a defeat",
);

/* ------------------------------------------------------------- switch */

const switching = fresh();
const afterSwitch = switchTo(switching, 0, 2);
assert(afterSwitch !== switching, "the switch was rejected");
eq(afterSwitch.active[0], 2, "the switch changes your active pokemon");
eq(afterSwitch.phase, 1, "switching costs you your turn");
eq(afterSwitch.hit, null, "a switch is not an attack - no hit event");
eq(
  renderLog(afterSwitch.log[0], 0),
  "Turn 1 — you sent out venusaur.",
  "your own switch reads as yours",
);

const theirTurn = useMove(switching, 0, 0); // hands the turn to side 1
eq(
  renderLog(switchTo(theirTurn, 1, 2).log[0], 0),
  "Turn 1 — opponent sent out charmander.",
  "their switch reads as the opponent's",
);

eq(switchTo(switching, 1, 2), switching, "the opponent must not act on your turn");
eq(switchTo(switching, 0, 0), switching, "switching to the active pokemon is refused");
eq(switchTo(switching, 0, 99), switching, "an empty bench slot is refused");
const wounded = fresh();
wounded.hp[1][9] = 0;
eq(
  switchTo(wounded, 1, 0),
  wounded,
  "a fainted pokemon can never be switched in",
);

/* ------------------------------------------------- room level validation */

// The engine falls back to slot 0 on a junk index; the room manager is the
// layer that refuses bad slots and out of turn actions outright.
const rooms = new RoomManager({ notify: () => {} });
const room = rooms.createRoom("Alice").room;
rooms.joinRoom({ roomId: room.id, name: "Bob" });
rooms.setTeam(room.id, 0, teamA);
rooms.setTeam(room.id, 1, teamB);
rooms.setReady(room.id, 0, true);
rooms.setReady(room.id, 1, true);
assert(rooms.tryStart(room.id), "both ready players must start a match");

const expectFail = (run, code, message) => {
  try {
    run();
  } catch (error) {
    eq(error.code, code, message);
    return;
  }
  throw new Error(`FAIL: ${message} (nothing was thrown)`);
};

expectFail(() => rooms.applyMove(room.id, 0, 99), "bad-move", "out of range slot");
expectFail(() => rooms.applyMove(room.id, 0, -1), "bad-move", "negative slot");
expectFail(() => rooms.applyMove(room.id, 0, "x"), "bad-move", "junk slot");
expectFail(() => rooms.applyMove(room.id, 1, 0), "not-your-turn", "out of turn");
expectFail(() => rooms.applySwitch(room.id, 1, 2), "not-your-turn", "switching out of turn");
expectFail(() => rooms.applyMove("NOPE", 0, 0), "room-not-found", "unknown room");
expectFail(() => rooms.joinRoom({ roomId: room.id, name: "Carol" }), "room-full", "third player");
expectFail(() => rooms.setTeam(room.id, 0, teamA), "match-started", "changing teams mid fight");
expectFail(() => rooms.setReady(room.id, 0, false), "match-started", "readying mid fight");
expectFail(
  () => rooms.joinRoom({ roomId: room.id, token: "deadbeef" }),
  "session-expired",
  "an unknown seat token must never seat somebody else",
);

rooms.applyMove(room.id, 0, 0); // the legal one
assert(rooms.get(room.id).state.hp[1][9] === 90, "the legal move should land");

/* ------------------------------------------------------ full simulation */

// Both sides spam slot 0. Side 0 always strikes first, so it lands the
// killing blow on the final pokemon before the answer comes back.
let sim = fresh();
let rounds = 0;

while (sim.winner === null && rounds < 200) {
  const before = sim;
  sim = useMove(sim, 0, 0);
  assert(sim !== before, `side 0 move rejected in round ${rounds + 1}`);
  if (sim.winner !== null) break;

  const beforeReply = sim;
  sim = useMove(sim, 1, 0);
  assert(sim !== beforeReply, `side 1 move rejected in round ${rounds + 1}`);
  rounds += 1;
}

eq(sim.winner, 0, "the first striker wins the war of attrition");
assert(
  Object.values(sim.hp[1]).every((hp) => hp === 0),
  "the losing side should be swept",
);
assert(rounds <= 35, `the simulation took too long (${rounds} rounds)`);
assert(
  sim.log.some((line) => line.kind === "win" && line.winner === 0),
  "the win entry is missing",
);

/* -------------------------------------------------------- projections */

const mid = useMove(fresh(), 0, 0);
const view0 = project(mid, 0, 4242);
const view1 = project(mid, 1, 4242);

eq(view0.you.id, 6, "side 0 looks at its own pokemon");
eq(view0.enemy.id, 9, "side 0 looks at the opponent");
eq(view1.you.id, 9, "side 1 looks at its own pokemon");
eq(view1.enemy.id, 6, "side 1 looks at the opponent");
eq(view0.yourTeam, teamA, "your team stays yours");
eq(view1.yourTeam, teamB, "and theirs stays theirs");
eq(view0.enemyHp, 90, "the attacker sees the damage it dealt");
eq(view1.yourHp, 90, "the defender sees the damage it took");
eq(view0.phase, "theirs", "side 0 handed the turn over");
eq(view1.phase, "yours", "side 1 inherited the turn");
eq(view0.yourTurn, false, "side 0 may not act");
eq(view1.yourTurn, true, "side 1 may act");
eq(view0.turn, 1, "both sides agree on the round");
eq(view1.turn, 1, "both sides agree on the round");
eq(view0.now, 4242, "the server clock rides along");
eq(view0.hit.attackerSide, "you", "your hit reads as yours");
eq(view1.hit.attackerSide, "enemy", "their hit reads as the opponent's");
eq(view0.hit.targetSide, "enemy", "you hit the opponent");
eq(view1.hit.targetSide, "you", "you got hit");
eq(view0.hit.amount, 10, "the hit carries the damage");

// The log is stored as data and rendered per viewer, so both players read
// the same event in their own words - byte for byte the solo wording.
eq(
  view0.log[0],
  "You used tackle — 10 damage. blastoise: 90/100 HP.",
  "side 0 move prose",
);
eq(
  view1.log[0],
  "charizard used tackle — 10 damage. You: 90/100 HP.",
  "side 1 move prose",
);

const reply = useMove(afterA, 1, 0);
eq(
  project(reply, 0).log[0],
  "blastoise used tackle — 10 damage. You: 90/100 HP.",
  "the counter reads as the opponent's attack",
);
eq(
  project(reply, 1).log[0],
  "You used tackle — 10 damage. charizard: 90/100 HP.",
  "the counter reads as your own attack",
);

/* ------------------------------------------------------ forfeit / draw */

const lost = forfeit(mid, 0);
eq(lost.winner, 1, "forfeiting side 0 hands the win to side 1");
eq(project(lost, 0).winner, "enemy", "the quitter sees a loss");
eq(project(lost, 1).winner, "you", "the stayer sees a win");
eq(
  renderLog(lost.log.find((line) => line.kind === "forfeit"), 0),
  "You left the match — you lost by forfeit.",
  "the quitter reads its own forfeit",
);
eq(
  renderLog(lost.log.find((line) => line.kind === "forfeit"), 1),
  "Opponent left the match — you win by forfeit.",
  "the stayer reads the opponent's forfeit",
);
eq(forfeit(lost, 1), lost, "a decided match cannot be forfeited again");

const drawn = declareDraw(mid);
eq(drawn.winner, "draw", "both players gone is a draw");
eq(project(drawn, 0).winner, "draw", "side 0 sees the draw");
eq(project(drawn, 1).winner, "draw", "side 1 sees the draw");
eq(
  renderLog(drawn.log.find((line) => line.kind === "draw"), 0),
  "Both players left the match — it's a draw.",
  "the draw reads the same for everyone",
);
eq(declareDraw(drawn), drawn, "a decided match cannot be redrawn");

/* --------------------------------------------------------------- done */

console.log("engine      damage / turns / cooldown / faint / win / draw");
console.log("room        slot + turn + capacity validation");
console.log("projection  per viewer prose and perspective");
console.log("ALL SERVER ENGINE CHECKS PASSED");
