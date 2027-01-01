/* ==========================================================================
   Multiplayer end to end check.

   Spins up a real HTTP + Socket.IO server on an ephemeral port and drives it
   with two (and sometimes three) real socket clients: create a room, share
   the code, fill both seats, lock in teams, ready up, fight to a win, then
   walk through every way a room can fall apart.

   Run with: node scripts/multiplayer-check.js
   ========================================================================== */

const http = require("http");
const { Server } = require("socket.io");
const { io: connect } = require("socket.io-client");

const attachSocket = require("../server/socket");

const GRACE_MS = 260;

/* ------------------------------------------------------------ helpers */

const assert = (condition, message) => {
  if (!condition) throw new Error(`FAIL: ${message}`);
};

const eq = (actual, expected, message) =>
  assert(
    actual === expected,
    `${message} (got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)})`,
  );

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const until = async (test, timeout = 5000) => {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (test()) return;
    await delay(15);
  }
  throw new Error("FAIL: condition not met before the deadline");
};

const once = (socket, event, timeout = 5000) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`FAIL: timed out waiting for "${event}"`)),
      timeout,
    );
    socket.once(event, (...args) => {
      clearTimeout(timer);
      resolve(args[0]);
    });
  });

// Fire an event and wait for the server's acknowledgement.
const emit = (socket, event, payload = {}, timeout = 4000) =>
  new Promise((resolve, reject) => {
    socket.timeout(timeout).emit(event, payload, (error, response) => {
      if (error) {
        reject(new Error(`FAIL: no acknowledgement for "${event}"`));
        return;
      }
      resolve(response || { ok: false, error: "empty" });
    });
  });

// Wait for one specific event, ignoring anything that does not match.
const waitFor = (socket, event, predicate = () => true, timeout = 5000) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, onEvent);
      reject(new Error(`FAIL: timed out waiting for "${event}"`));
    }, timeout);

    const onEvent = (payload) => {
      if (!predicate(payload)) return;
      clearTimeout(timer);
      socket.off(event, onEvent);
      resolve(payload);
    };

    socket.on(event, onEvent);
  });

/* ----------------------------------------------------------- fixtures */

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
    { id: 7, name: "fire-punch", index: 2 },
  ],
});

const teamA = [
  entry(6, "charizard"),
  entry(25, "pikachu"),
  entry(3, "venusaur"),
];
const teamB = [
  entry(9, "blastoise"),
  entry(1, "bulbasaur"),
  entry(4, "charmander"),
];

/* ------------------------------------------------------------- server */

const server = http.createServer();
const io = new Server(server, {
  cors: { origin: "*", methods: ["GET", "POST"] },
  maxHttpBufferSize: 256 * 1024,
});

const { manager } = attachSocket(io, { graceMs: GRACE_MS });

const sockets = [];
const open = () => {
  const socket = connect(`http://127.0.0.1:${server.address().port}`, {
    transports: ["websocket"],
    reconnection: false,
    timeout: 4000,
  });
  sockets.push(socket);
  return socket;
};

const shutdown = () => {
  for (const socket of sockets) {
    try {
      socket.close();
    } catch {
      /* already gone */
    }
  }
  try {
    io.close();
  } catch {
    /* already gone */
  }
};

/* --------------------------------------------------------------- run */

const run = async () => {
  await new Promise((resolve) => server.listen(0, resolve));

  /* ---------------------------------------------------- room plumbing */

  const alice = open();
  if (!alice.connected) await once(alice, "connect");

  const noName = await emit(alice, "room:create", {});
  eq(noName.ok, false, "a display name is required");
  eq(noName.error, "name-required", "name-required is the code");

  const created = await emit(alice, "room:create", { name: "Alice" });
  eq(created.ok, true, "the room opens");
  eq(created.roomId.length, 6, "room codes are six characters");
  assert(
    /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/.test(created.roomId),
    `room codes use the readable alphabet (got ${created.roomId})`,
  );
  eq(created.side, 0, "the creator becomes player 1");
  assert(created.token, "the creator gets a seat token");
  const roomId = created.roomId;

  // A socket with no seat cannot do anything in a room.
  const stray = open();
  if (!stray.connected) await once(stray, "connect");
  eq((await emit(stray, "room:join", { roomId: "", name: "Zoe" })).error, "bad-room");
  eq(
    (await emit(stray, "room:join", { roomId: "ZZZZZZ", name: "Zoe" })).error,
    "room-not-found",
    "an unknown room is refused",
  );
  eq(
    (await emit(stray, "team:submit", { team: teamA })).error,
    "no-room",
    "a seatless socket cannot submit a team",
  );
  stray.close();

  /* ------------------------------------------------------- both seats */

  const seatsFilled = waitFor(
    alice,
    "room:state",
    (payload) => payload.players.filter(Boolean).length === 2,
  );

  const bob = open();
  if (!bob.connected) await once(bob, "connect");

  // Lower case on the way in: codes are normalised, not case sensitive.
  const joined = await emit(bob, "room:join", {
    roomId: roomId.toLowerCase(),
    name: "Bob",
  });
  eq(joined.ok, true, "the second player joins");
  eq(joined.roomId, roomId, "the room code is normalised");
  eq(joined.side, 1, "the second player becomes player 2");
  eq(joined.rejoin, false, "a fresh seat is not a rejoin");
  await seatsFilled;

  // Exactly two players - a third is turned away with a visible message.
  const carol = open();
  if (!carol.connected) await once(carol, "connect");
  const overflow = await emit(carol, "room:join", { roomId, name: "Carol" });
  eq(overflow.ok, false, "a third player must be refused");
  eq(overflow.error, "room-full", "room-full is the code");
  assert(overflow.message, "the refusal carries a readable message");
  carol.close();

  /* -------------------------------------------------- team + ready up */

  eq(
    (await emit(alice, "team:submit", { team: [teamA[0]] })).error,
    "bad-team",
    "a team needs all three pokemon",
  );
  eq(
    (await emit(alice, "ready:set", { ready: true })).error,
    "team-required",
    "readying without a team is refused",
  );
  eq((await emit(bob, "team:submit", { team: teamB })).ok, true, "Bob locks in");
  eq((await emit(alice, "team:submit", { team: teamA })).ok, true, "Alice locks in");

  // Every frame either player receives from here on lands in these buckets.
  const frames = { alice: [], bob: [] };
  const track = (socket, key) => {
    const push = (payload) => {
      if (payload && payload.battle) frames[key].push(payload.battle);
    };
    socket.on("battle:start", push);
    socket.on("battle:state", push);
  };
  track(alice, "alice");
  track(bob, "bob");

  const latest = (key) => frames[key][frames[key].length - 1];

  // Staggered ready clicks: the first one arms the match, it does not start it.
  const firstReady = await emit(alice, "ready:set", { ready: true });
  eq(firstReady.ok, true, "readying is accepted");
  eq(firstReady.started, false, "one ready player must not start the match");
  await delay(140);
  eq(frames.alice.length, 0, "no battle frame until both players are ready");

  const secondReady = await emit(bob, "ready:set", { ready: true });
  eq(secondReady.started, true, "the second ready starts the match");
  await until(() => frames.alice.length > 0 && frames.bob.length > 0);

  const startA = latest("alice");
  const startB = latest("bob");
  eq(startA.you.name, "charizard", "Alice sees her own lead");
  eq(startB.you.name, "blastoise", "Bob sees his own lead");
  eq(startA.enemy.name, "blastoise", "Alice sees the opponent");
  eq(startB.enemy.name, "charizard", "Bob sees the opponent");
  eq(startA.yourHp, 100, "both sides start at full HP");
  eq(startB.yourHp, 100, "both sides start at full HP");
  eq(startA.turn, 1, "both sides start on round 1");
  eq(startB.turn, 1, "both sides start on round 1");
  eq(
    startA.log[0],
    "Battle start! charizard faces BLASTOISE.",
    "Alice reads the opening from her side",
  );
  eq(
    startB.log[0],
    "Battle start! blastoise faces CHARIZARD.",
    "Bob reads the opening from his side",
  );

  /* --------------------------------------------------- shared reality */

  // Alice attacks: both clients must land on the same numbers.
  let markA = frames.alice.length;
  let markB = frames.bob.length;
  eq((await emit(alice, "battle:move", { index: 0 })).ok, true, "the move is accepted");
  await until(() => frames.alice.length > markA && frames.bob.length > markB);

  let viewA = latest("alice");
  let viewB = latest("bob");
  eq(viewA.enemyHp, 90, "the attacker sees the damage it dealt");
  eq(viewB.yourHp, 90, "the defender sees the damage it took");
  eq(viewA.phase, "theirs", "Alice handed the turn over");
  eq(viewB.phase, "yours", "Bob inherited the turn");
  eq(viewA.yourTurn, false, "Alice may not act again");
  eq(viewB.yourTurn, true, "Bob may act");
  eq(viewA.hit.targetSide, "enemy", "Alice sees her own hit");
  eq(viewB.hit.targetSide, "you", "Bob sees himself getting hit");

  // Nobody can sneak in a second action or a made up slot.
  const outOfTurn = await emit(alice, "battle:move", { index: 0 });
  eq(outOfTurn.ok, false, "acting twice in a row is refused");
  eq(outOfTurn.error, "not-your-turn", "not-your-turn is the code");
  const badSlot = await emit(alice, "battle:move", { index: 9 });
  eq(badSlot.ok, false, "an invented move slot is refused");
  eq(badSlot.error, "bad-move", "bad-move is the code");

  // Bob answers.
  markA = frames.alice.length;
  markB = frames.bob.length;
  eq((await emit(bob, "battle:move", { index: 0 })).ok, true, "Bob's move is accepted");
  await until(() => frames.alice.length > markA && frames.bob.length > markB);

  viewA = latest("alice");
  viewB = latest("bob");
  eq(viewA.yourHp, 90, "Alice sees her own HP drop");
  eq(viewB.enemyHp, 90, "Bob sees the damage he dealt");
  eq(viewA.turn, 2, "the round advanced");
  eq(viewB.turn, 2, "both sides agree on the round");
  eq(viewA.yourTurn, true, "control comes back to Alice");

  /* ----------------------------------------------------- refresh flow */

  // Bob refreshes mid-fight: a fresh connection carrying his seat token
  // takes the seat over and the stale tab is told why it lost it.
  const bob2 = open();
  if (!bob2.connected) await once(bob2, "connect");
  track(bob2, "bob");

  const taken = waitFor(bob, "room:taken");
  const staleGone = once(bob, "disconnect");
  const backIn = waitFor(
    bob2,
    "battle:state",
    (payload) => payload.battle && payload.battle.turn >= 1,
  );
  const rejoin = await emit(bob2, "room:join", {
    roomId,
    token: joined.token,
    name: "Bob",
  });
  eq(rejoin.ok, true, "the seat token is accepted");
  assert(rejoin.rejoin, "a seat token reseats the same player");
  eq(rejoin.side, 1, "the refresh keeps the same seat");
  await Promise.all([taken, staleGone, backIn]);
  // Let the rejoin's own battle frame land before the loop starts counting,
  // otherwise it could be mistaken for the answer to the next move.
  await delay(60);

  /* ----------------------------------------------------- play to a win */

  const bobNow = bob2;
  let rounds = 0;

  while (rounds < 120) {
    const last = latest("alice");
    if (last && last.winner) break;

    const actor = last && last.yourTurn ? alice : bobNow;
    const before = { a: latest("alice"), b: latest("bob") };

    const result = await emit(actor, "battle:move", { index: 0 });
    assert(result.ok, `move rejected after ${rounds} rounds: ${result.error}`);
    await until(
      () => latest("alice") !== before.a && latest("bob") !== before.b,
    );
    rounds += 1;
  }

  const finalA = latest("alice");
  const finalB = latest("bob");
  assert(finalA.winner, "the match should be over");
  eq(finalA.winner, "you", "Alice wins the war of attrition");
  eq(finalB.winner, "enemy", "Bob sees the same result as a loss");
  eq(finalA.yourTurn, false, "nobody can act once it is over");
  eq(finalB.yourTurn, false, "nobody can act once it is over");
  eq(
    finalA.log[0],
    "You won the battle!",
    "the winner reads its own victory",
  );
  eq(
    finalB.log[0],
    "You lost the battle.",
    "the loser reads the same entry as a defeat",
  );

  const afterOver = await emit(alice, "battle:move", { index: 0 });
  eq(afterOver.ok, false, "a finished match rejects moves");
  eq(afterOver.error, "match-over", "match-over is the code");
  const switchAfterOver = await emit(alice, "battle:switch", { index: 1 });
  eq(switchAfterOver.ok, false, "a finished match rejects switches");
  eq(switchAfterOver.error, "match-over", "match-over is the code");

  /* ---------------------------------------------------------- cleanup */

  const bobOffline = waitFor(
    alice,
    "room:state",
    (payload) => payload.players[1] && payload.players[1].connected === false,
  );
  eq((await emit(bobNow, "room:leave", {})).left, true, "Bob leaves");
  await bobOffline;
  assert(manager.get(roomId), "the room survives while Alice is still in it");

  eq((await emit(alice, "room:leave", {})).left, true, "Alice leaves too");
  eq(manager.get(roomId), null, "a room with nobody left is deleted");

  /* ------------------------------------------- leaving before the start */

  const dana = open();
  if (!dana.connected) await once(dana, "connect");
  const createdEarly = await emit(dana, "room:create", { name: "Dana" });
  const evan = open();
  if (!evan.connected) await once(evan, "connect");
  await emit(evan, "room:join", {
    roomId: createdEarly.roomId,
    name: "Evan",
  });

  const seatBack = waitFor(
    evan,
    "room:state",
    (payload) => payload.players[0] === null,
  );
  eq((await emit(dana, "room:leave", {})).left, true, "the creator walks out");
  const afterLeave = await seatBack;
  eq(afterLeave.players[0], null, "the creator's seat is open again");
  eq(afterLeave.status, "waiting", "the room goes back to waiting");
  eq((await emit(evan, "room:leave", {})).left, true, "Evan gives up too");
  eq(
    manager.get(createdEarly.roomId),
    null,
    "a room that lost everybody is deleted",
  );
  dana.close();
  evan.close();

  /* ------------------------------------------ leaving mid match forfeits */

  const f1 = open();
  if (!f1.connected) await once(f1, "connect");
  const createdForfeit = await emit(f1, "room:create", { name: "Fay" });
  const f2 = open();
  if (!f2.connected) await once(f2, "connect");
  await emit(f2, "room:join", { roomId: createdForfeit.roomId, name: "Gil" });
  await emit(f1, "team:submit", { team: teamA });
  await emit(f2, "team:submit", { team: teamB });

  const forfeitStart = waitFor(f1, "battle:start");
  await emit(f1, "ready:set", { ready: true });
  await emit(f2, "ready:set", { ready: true });
  await forfeitStart;

  const forfeitWin = waitFor(
    f1,
    "battle:state",
    (payload) => payload.battle && payload.battle.winner === "you",
  );
  eq((await emit(f2, "room:leave", {})).left, true, "Gil quits mid match");
  const wonByForfeit = await forfeitWin;
  eq(wonByForfeit.battle.winner, "you", "the player who stayed wins");
  assert(
    wonByForfeit.battle.log.some((line) =>
      line.includes("Opponent left the match"),
    ),
    "the forfeit is spelled out in the log",
  );
  f1.close();
  f2.close();

  /* --------------------------------------- dropped connection forfeits */

  const g1 = open();
  if (!g1.connected) await once(g1, "connect");
  const createdDrop = await emit(g1, "room:create", { name: "Fay" });
  const g2 = open();
  if (!g2.connected) await once(g2, "connect");
  await emit(g2, "room:join", { roomId: createdDrop.roomId, name: "Gil" });
  await emit(g1, "team:submit", { team: teamA });
  await emit(g2, "team:submit", { team: teamB });

  const dropStart = waitFor(g1, "battle:start");
  await emit(g1, "ready:set", { ready: true });
  await emit(g2, "ready:set", { ready: true });
  await dropStart;

  const dropOffline = waitFor(
    g1,
    "room:state",
    (payload) => payload.players[1] && payload.players[1].connected === false,
  );
  const dropWin = waitFor(
    g1,
    "battle:state",
    (payload) => payload.battle && payload.battle.winner === "you",
  );

  g2.close(); // wifi drops - the seat is held for the grace period

  const [offlineLobby, droppedWin] = await Promise.all([dropOffline, dropWin]);
  eq(
    offlineLobby.players[1].connected,
    false,
    "the lobby shows the opponent as offline",
  );
  eq(droppedWin.battle.winner, "you", "the grace period expires into a win");
  assert(
    droppedWin.battle.log.some((line) =>
      line.includes("Opponent left the match"),
    ),
    "the disconnect is spelled out in the log",
  );
  g1.close();

  /* ----------------------------------------------------- both gone = draw */

  const h1 = open();
  if (!h1.connected) await once(h1, "connect");
  const createdDraw = await emit(h1, "room:create", { name: "Dee" });
  const h2 = open();
  if (!h2.connected) await once(h2, "connect");
  await emit(h2, "room:join", { roomId: createdDraw.roomId, name: "Em" });
  await emit(h1, "team:submit", { team: teamA });
  await emit(h2, "team:submit", { team: teamB });

  const drawStart1 = waitFor(h1, "battle:start");
  const drawStart2 = waitFor(h2, "battle:start");
  await emit(h1, "ready:set", { ready: true });
  await emit(h2, "ready:set", { ready: true });
  await Promise.all([drawStart1, drawStart2]);

  const drawRoomId = createdDraw.roomId;
  h1.close();
  h2.close();

  await until(() => {
    const room = manager.get(drawRoomId);
    return Boolean(room && room.state && room.state.winner === "draw");
  }, 4000);

  console.log("rooms       create / join / overflow / leave / delete");
  console.log("lobby       team + staggered ready + both start together");
  console.log("battle      shared state, turn order, refresh, win, forfeit, draw");
  console.log("ALL MULTIPLAYER CHECKS PASSED");
};

run()
  .catch((error) => {
    console.error(error && error.stack ? error.stack : error);
    process.exitCode = 1;
  })
  .finally(shutdown);
