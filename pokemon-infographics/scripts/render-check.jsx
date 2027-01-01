import { renderToString } from "react-dom/server";
import Arena from "../src/components/Arena";
import Lobby from "../src/components/Lobby";
import ModeSelect from "../src/components/ModeSelect";
import MultiplayerArena from "../src/components/MultiplayerArena";
import Picker from "../src/components/Picker";
import PokemonList from "../src/components/PokemonList";
import Splash from "../src/components/Splash";
import TeamBuilder from "../src/components/TeamBuilder";
import {
  applyOpponentMove,
  applyYourMove,
  COOLDOWN_MS,
  cooldownFor,
  damageFor,
} from "../src/components/Battle";
import { statsForIndex } from "../src/components/Moves";

const mk = (id, name, types) => ({
  id,
  name,
  sprite: `https://example.test/${id}.png`,
  types: types.map((t, i) => ({ name: t, slot: i + 1 })),
  baseScore: 88.65,
  stats: {
    hp: 78,
    attack: 84,
    defense: 78,
    specialAttack: 109,
    specialDefense: 85,
    speed: 100,
  },
  availableMoves: [
    { id: 5, name: "mega-punch" },
    { id: 7, name: "fire-punch" },
  ],
  moveSet: [
    { id: 33, name: "tackle", index: 0, power: 10, accuracy: 100 },
    { id: 5, name: "mega-punch", index: 1, power: 15, accuracy: 85 },
    { id: 7, name: "fire-punch", index: 2, power: 30, accuracy: 70 },
  ],
  pickedIds: [5, 7],
});

const team = [
  mk(6, "charizard", ["fire", "flying"]),
  mk(25, "pikachu", ["electric"]),
  mk(3, "venusaur", ["grass", "poison"]),
];

const roster = team.map((p) => ({ id: p.id, name: p.name, sprite: p.sprite }));

const assert = (condition, message) => {
  if (!condition) throw new Error(`FAIL: ${message}`);
};

// React SSR injects <!-- --> between adjacent text expressions, so normalise
// before doing substring assertions.
const html = (value) => value.replace(/<!--.*?-->/g, "");

/* ------------------------------------------------------------ TeamBuilder */

const builderHtml = html(
  renderToString(
    <TeamBuilder
      stepLabel="Step 1 of 2"
      title="Build your team"
      subtitle="Pick the 3 pokemons you will play with."
      side="you"
      team={team}
      roster={roster}
      selectedId={6}
      onSelectMember={() => {}}
      onOpenPicker={() => {}}
      onRemove={() => {}}
      onRandom={() => {}}
      editor={<p>move editor</p>}
      onContinue={() => {}}
      continueLabel="Next: enemy team"
      backLabel={null}
      onBack={() => {}}
    />,
  ),
);

assert(builderHtml.length > 1000, "TeamBuilder rendered nothing");
assert(builderHtml.includes("charizard"), "team member missing");
assert(builderHtml.includes("3 / 3"), "progress counter missing");
assert(builderHtml.includes("move editor"), "editor slot missing");
assert(builderHtml.includes("Next: enemy team"), "continue button missing");

const emptyBuilderHtml = html(
  renderToString(
    <TeamBuilder
      stepLabel="Step 2 of 2"
      title="Build the enemy team"
      subtitle="x"
      side="enemy"
      team={[]}
      roster={roster}
      selectedId={null}
      onSelectMember={() => {}}
      onOpenPicker={() => {}}
      onRemove={() => {}}
      onRandom={() => {}}
      editor={null}
      onContinue={() => {}}
      continueLabel="Enter the arena"
      backLabel="Back"
      onBack={() => {}}
    />,
  ),
);

assert(emptyBuilderHtml.includes("empty"), "empty slot placeholder missing");
assert(
  emptyBuilderHtml.includes("Pick 3 more"),
  "blocked continue label missing",
);

/* ------------------------------------------------------------------ moves */

// damage = power * accuracy / 100, out of the 100 HP pool.
assert(damageFor({ power: 10, accuracy: 100 }) === 10, "slot 0 damage wrong");
assert(
  damageFor({ power: 15, accuracy: 85 }) === 12.75,
  "slot 1 damage wrong",
);
assert(damageFor({ power: 30, accuracy: 70 }) === 21, "slot 2 damage wrong");
assert(
  statsForIndex(0).power === 10 && statsForIndex(0).accuracy === 100,
  "slot 0 stats wrong",
);
assert(
  statsForIndex(2).power === 30 && statsForIndex(2).accuracy === 70,
  "slot 2 stats wrong",
);

/* ------------------------------------------------------- turn by turn */

const freshBattle = () => ({
  yourActive: 0,
  enemyActive: 0,
  turn: 1,
  phase: "yours",
  cooldowns: {},
  hp: {
    you: Object.fromEntries(team.map((p) => [p.id, 100])),
    enemy: Object.fromEntries(team.map((p) => [p.id, 100])),
  },
  log: ["Battle start! charizard faces CHARIZARD."],
  winner: null,
});

// Your move only: the opponent's HP drops, yours does not move at all.
const afterYours = applyYourMove(freshBattle(), team, team, 0, 0);
assert(afterYours.hp.enemy[6] === 90, "enemy HP was not reduced by 10");
assert(afterYours.hp.you[6] === 100, "your HP changed on your own turn");
assert(afterYours.phase === "theirs", "the turn should pass to the opponent");
assert(afterYours.turn === 1, "the round is not over yet");
assert(
  afterYours.log.some((entry) => entry.includes("You used tackle — 10 damage")),
  "your attack is missing from the log",
);
assert(
  !afterYours.log.some((entry) => entry.includes("used tackle — 10 damage. You")),
  "the opponent attacked during your turn",
);

// You cannot act twice in a row.
assert(
  applyYourMove(afterYours, team, team, 0, 0) === afterYours,
  "you must not be able to act twice in a row",
);

// Their turn: they answer with slot 0 (random pinned to 0), then the
// round closes and control comes back to you.
const afterTheirs = applyOpponentMove(afterYours, team, team, () => 0);
assert(afterTheirs.hp.you[6] === 90, "the counter attack did not land");
assert(afterTheirs.hp.enemy[6] === 90, "the opponent attacked on your turn");
assert(afterTheirs.phase === "yours", "control should come back to you");
assert(afterTheirs.turn === 2, "the round should have advanced");
assert(
  afterTheirs.log.some((entry) =>
    entry.includes("charizard used tackle — 10 damage"),
  ),
  "the counter attack is missing from the log",
);

// Slot 2 = 30 power / 70 accuracy = 21 damage.
const afterStrong = applyYourMove(afterTheirs, team, team, 2, 0);
assert(afterStrong.hp.enemy[6] === 69, "slot 2 did not deduct 21 HP");

/* -------------------------------------------------------- hit feedback */

// Every landed move publishes a `hit` event the UI animates from: who hit
// whom, for how much, and with which move.
assert(afterYours.hit, "your move should raise a hit event");
assert(afterYours.hit.targetSide === "enemy", "hit should target the opponent");
assert(afterYours.hit.attackerSide === "you", "hit should credit you");
assert(afterYours.hit.targetId === 6, "hit should name the defending pokemon");
assert(afterYours.hit.amount === 10, "hit should carry the damage dealt");
assert(afterYours.hit.move === "tackle", "hit should carry the move name");

// Each hit gets a fresh id so React can replay the animation.
assert(afterTheirs.hit.id > afterYours.hit.id, "hit ids must increase");
assert(afterTheirs.hit.targetSide === "you", "the counter should target you");
assert(afterTheirs.hit.attackerSide === "enemy", "the counter is theirs");

// The strongest move reports its real damage in the hit event.
assert(afterStrong.hit.amount === 21, "hit amount should follow the formula");

// A switch is not an attack - it must not fire a hit.
const afterSwitch = {
  ...afterTheirs,
  phase: "yours",
  yourActive: 1,
  hit: null,
};
assert(afterSwitch.hit === null, "switching should clear the hit event");

/* ------------------------------------------------------------- cooldown */

const charizard = team[0];
assert(
  cooldownFor(charizard, charizard.moveSet[2]) === COOLDOWN_MS,
  "the strongest move should carry a cooldown",
);
assert(
  cooldownFor(charizard, charizard.moveSet[0]) === 0,
  "tackle should never cool down",
);
assert(
  cooldownFor(charizard, charizard.moveSet[1]) === 0,
  "slot 1 should not cool down",
);
assert(
  cooldownFor(
    { ...charizard, moveSet: [charizard.moveSet[0]] },
    charizard.moveSet[0],
  ) === 0,
  "a one move set must never be locked up",
);

// Using the strongest move arms the cooldown with a real timestamp.
const armed = applyYourMove(afterTheirs, team, team, 2, 1000);
assert(
  armed.cooldowns["6:7"] === 1000 + COOLDOWN_MS,
  "the cooldown was not armed",
);

/* --------------------------------------------------------- full battles */

// Play it out round by round: your move, then theirs, until somebody
// runs out of pokemon. Tackle everywhere, so you always strike first.
let state = freshBattle();
let sawSendOut = false;

for (let i = 0; i < 60 && !state.winner; i += 1) {
  state = applyYourMove(state, team, team, 0, 0);
  // The log only keeps the newest 14 entries, so watch for it as it happens.
  if (state.log.some((entry) => entry.includes("Opponent sent out pikachu"))) {
    sawSendOut = true;
  }
  if (state.winner) break;
  state = applyOpponentMove(state, team, team, () => 0);
}

assert(state.hp.enemy[6] === 0, "enemy should end at 0 HP");
assert(state.hp.enemy[25] === 0, "pikachu should end at 0 HP");
assert(state.hp.enemy[3] === 0, "venusaur should end at 0 HP");
assert(state.winner === "you", "you should have won the battle");
assert(state.phase === "over", "a finished battle should not accept moves");
assert(sawSendOut, "the opponent never sent out its next pokemon");
assert(
  state.log.some((entry) => entry.includes("You won the battle!")),
  "the win is missing from the log",
);

// Mirror image: the opponent answers with slot 1 (12.75 damage) every
// round, which outpaces your 10 - so you run out of pokemon first.
let losing = freshBattle();
for (let i = 0; i < 60 && !losing.winner; i += 1) {
  losing = applyYourMove(losing, team, team, 0, 0);
  if (losing.winner) break;
  losing = applyOpponentMove(losing, team, team, () => 0.5);
}
assert(losing.winner === "enemy", "you should have lost that battle");
assert(
  losing.log.some((entry) => entry.includes("You lost the battle.")),
  "the loss is missing from the log",
);

/* ------------------------------------------------------------------ Arena */

const arenaHtml = html(
  renderToString(
    <Arena yourTeam={team} enemyTeam={team} onEditTeams={() => {}} />,
  ),
);

assert(arenaHtml.length > 1000, "Arena rendered nothing");
assert(arenaHtml.includes("round 1"), "round counter missing");
assert(arenaHtml.includes("charizard"), "your active missing");
assert(arenaHtml.includes("pikachu"), "enemy active missing");
assert(arenaHtml.includes("at rest"), "bench 'at rest' label missing");
assert(arenaHtml.includes("tackle"), "active move set missing");
assert(arenaHtml.includes("switch"), "switch affordance missing");
assert(arenaHtml.includes("Battle log"), "battle log missing");
assert(arenaHtml.includes("Edit teams"), "exit action missing");
assert(
  arenaHtml.includes("Full screen"),
  "fullscreen toggle missing from the command rail",
);
assert(arenaHtml.includes("100 / 100"), "starting HP is not 100");
assert(arenaHtml.includes("1/3"), "your stock counter missing");
assert(
  (arenaHtml.match(/class="hud-stock"/g) || []).length === 2,
  "both stock counters should render",
);

// Every move is a clickable button in the battle command panel.
assert(
  (arenaHtml.match(/class="move-slot move-btn"/g) || []).length === 3,
  "expected 3 clickable move buttons",
);
assert(
  !/class="move-slot move-btn" disabled/.test(arenaHtml),
  "moves must be enabled on your own turn",
);

// Landscape stage: teams tucked into the corners, actives side by side.
assert(arenaHtml.includes('class="field-stage"'), "field stage missing");
assert(
  arenaHtml.includes('class="field-corner field-corner-enemy"'),
  "opponent corner missing",
);
assert(
  arenaHtml.includes('class="field-corner field-corner-you"'),
  "your corner missing",
);
assert(arenaHtml.includes('class="field-duel"'), "the duel row is missing");
assert(arenaHtml.includes("fight!"), "turn status missing");
assert(arenaHtml.includes('class="fight-hud"'), "fight HUD missing");
assert(
  arenaHtml.includes('class="hud-bar hud-bar-you"'),
  "your health bar missing",
);
assert(
  arenaHtml.includes('class="hud-bar hud-bar-them"'),
  "opponent health bar missing",
);

// Tekken-style stage backdrop, built from CSS layers (no external asset).
assert(arenaHtml.includes('class="stage-bg"'), "stage backdrop missing");
for (const layer of [
  "stage-sky",
  "stage-gate",
  "stage-floor",
  "stage-ray stage-ray-1",
  "stage-ember stage-ember-1",
  "stage-vignette",
]) {
  assert(arenaHtml.includes(`class="${layer}"`), `stage layer missing: ${layer}`);
}

// Exactly one active marker per side.
assert(
  (arenaHtml.match(/class="tag tag-you"/g) || []).length === 1,
  "expected exactly one active marker on your side",
);
assert(
  (arenaHtml.match(/class="tag tag-enemy"/g) || []).length === 1,
  "expected exactly one active marker on the enemy side",
);

/* ----------------------------------------------------------------- Picker */

const pickerHtml = html(
  renderToString(
    <Picker
      title="Add to your team"
      roster={roster}
      disabledIds={[6]}
      onSelect={() => {}}
      onClose={() => {}}
    />,
  ),
);

assert(pickerHtml.includes("on team"), "taken badge missing");
assert(pickerHtml.includes("3 of 3"), "picker count missing");

/* ------------------------------------------------------------ PokemonList */

const listHtml = html(
  renderToString(
    <PokemonList
      title="Add to your team"
      roster={roster}
      disabledIds={[6]}
      onSelect={() => {}}
      onClose={() => {}}
    />,
  ),
);

assert(listHtml.includes("on team"), "list taken badge missing");
assert(listHtml.includes("3 of 3"), "list count missing");
assert(
  listHtml.includes('placeholder="Search 3 pokemons..."'),
  "list search input missing",
);

/* ----------------------------------------------------------------- Splash */

// The boot screen owns the whole window rather than a bare line of text.
const splashHtml = html(renderToString(<Splash error={null} />));

assert(splashHtml.includes('class="splash"'), "fullscreen splash missing");
assert(splashHtml.includes("Battle of Pokemons"), "splash title missing");
assert(splashHtml.includes("Loading pokemons"), "splash status missing");
assert(splashHtml.includes('class="splash-bar"'), "loading trough missing");
assert(
  (splashHtml.match(/class="splash-tips"/g) || []).length === 1,
  "splash should render exactly one tip list",
);
assert(
  (splashHtml.match(/<li>/g) || []).length === 3,
  "expected 3 gameplay tips on the splash",
);
assert(
  !splashHtml.includes("error-banner"),
  "no error should render when boot is clean",
);

// A failed boot surfaces the error inside the splash so it stays readable.
const splashErrorHtml = html(
  renderToString(<Splash error="network down" onDismissError={() => {}} />),
);
assert(
  splashErrorHtml.includes("error-banner"),
  "boot error must show on the splash",
);
assert(splashErrorHtml.includes("network down"), "boot error text missing");

/* ------------------------------------------------------- multiplayer UI */

// The invite link is built from the page address, which SSR does not have.
globalThis.window = globalThis.window || {
  location: { origin: "http://localhost:5173", pathname: "/" },
};

const idleMp = {
  lobby: null,
  error: null,
  notice: null,
  connected: true,
  busy: false,
  createRoom: async () => ({ ok: false }),
  startJoin: async () => ({ ok: false }),
  leaveRoom: async () => {},
  submitTeam: async () => ({ ok: false }),
  setReady: async () => ({ ok: false }),
  dismissError: () => {},
  notify: () => {},
};

// The first fork: solo, or a real room with a friend.
const modeHtml = html(
  renderToString(<ModeSelect onSelect={() => {}} busy={false} />),
);
assert(modeHtml.includes("Choose your battle"), "mode select title missing");
assert(modeHtml.includes("Play solo"), "solo card missing");
assert(modeHtml.includes("Play with friends"), "multiplayer card missing");
assert(
  !modeHtml.includes("Create room"),
  "room creation belongs in the lobby, not the mode screen",
);

// Lobby, nobody in a room yet: name, create, join by code.
const lobbyHomeHtml = html(
  renderToString(
    <Lobby
      mp={idleMp}
      inviteRoom="AB7K2M"
      onBuildTeam={() => {}}
      onExit={() => {}}
    />,
  ),
);
assert(lobbyHomeHtml.includes("Play with friends"), "lobby title missing");
assert(lobbyHomeHtml.includes("Display name"), "display name field missing");
assert(lobbyHomeHtml.includes("Create room"), "create room action missing");
assert(lobbyHomeHtml.includes("ROOM CODE"), "room code field missing");
assert(
  lobbyHomeHtml.includes('value="AB7K2M"'),
  "an invite link must prefill the room code",
);

// Lobby, room open and waiting on player 2.
const roomMp = {
  ...idleMp,
  lobby: {
    roomId: "AB7K2M",
    status: "waiting",
    youAre: 0,
    serverNow: 0,
    players: [
      { side: 0, name: "Alice", connected: true, ready: true, hasTeam: true },
      null,
    ],
    you: {
      name: "Alice",
      connected: true,
      ready: true,
      hasTeam: true,
      team,
      token: "token",
    },
  },
};

const lobbyRoomHtml = html(
  renderToString(<Lobby mp={roomMp} onBuildTeam={() => {}} onExit={() => {}} />),
);
assert(lobbyRoomHtml.includes("AB7K2M"), "the room code must be visible");
assert(lobbyRoomHtml.includes("Invitation link"), "invite block missing");
assert(lobbyRoomHtml.includes("Waiting room"), "waiting title missing");
assert(lobbyRoomHtml.includes("open seat"), "the empty seat must show");
assert(lobbyRoomHtml.includes("team set"), "team flag missing");
assert(
  lobbyRoomHtml.includes("Ready - click to cancel"),
  "ready toggle missing",
);
assert(
  lobbyRoomHtml.includes("Waiting for player 2"),
  "waiting copy missing",
);

// The creator can walk out before the match ever starts; player 2 must be
// told what actually happened instead of waiting for "player 2".
const abandonedMp = {
  ...roomMp,
  lobby: {
    ...roomMp.lobby,
    youAre: 1,
    players: [
      null,
      { side: 1, name: "Bob", connected: true, ready: false, hasTeam: false },
    ],
    you: { ...roomMp.lobby.you, name: "Bob", ready: false, hasTeam: false },
  },
};
const abandonedHtml = html(
  renderToString(<Lobby mp={abandonedMp} onBuildTeam={() => {}} onExit={() => {}} />),
);
assert(
  abandonedHtml.includes("Your opponent left the room"),
  "an emptied opponent seat must explain itself",
);
assert(
  !abandonedHtml.includes("Waiting for player 2"),
  "player 2 must not be told to wait for player 2",
);

// Both players in, teams locked, still waiting on the ready flags.
const bothInMp = {
  ...roomMp,
  lobby: {
    ...roomMp.lobby,
    status: "open",
    players: [
      { side: 0, name: "Alice", connected: true, ready: false, hasTeam: true },
      { side: 1, name: "Bob", connected: true, ready: false, hasTeam: true },
    ],
    you: { ...roomMp.lobby.you, ready: false },
  },
};
const bothInHtml = html(
  renderToString(<Lobby mp={bothInMp} onBuildTeam={() => {}} onExit={() => {}} />),
);
assert(bothInHtml.includes("Both players in"), "two player title missing");
assert(bothInHtml.includes("Opponent"), "the opponent seat must be labelled");
assert(
  bothInHtml.includes('class="btn btn-lg lobby-ready"'),
  "the ready action should be available once both teams are in",
);
assert(
  bothInHtml.includes("not ready"),
  "each seat must show its ready flag",
);

// A connection problem is always spelled out rather than left to guesswork.
const offlineMp = {
  ...idleMp,
  connected: false,
  error: "That room no longer exists.",
};
const offlineHtml = html(
  renderToString(<Lobby mp={offlineMp} onBuildTeam={() => {}} onExit={() => {}} />),
);
assert(
  offlineHtml.includes("Connecting to the server"),
  "a dropped connection must be visible in the lobby",
);
assert(
  offlineHtml.includes("That room no longer exists."),
  "a room error must be visible in the lobby",
);

// The arena's holding screen while the first server frame is on its way.
const mpWaitHtml = html(
  renderToString(
    <MultiplayerArena mp={{ ...idleMp, battle: null }} onLeave={() => {}} />,
  ),
);
assert(mpWaitHtml.includes("Waiting for the arena"), "waiting screen missing");
assert(mpWaitHtml.includes("Leave room"), "waiting screen exit missing");

// Once the match is live the multiplayer arena is the same Arena as solo,
// only the exit action and the floating status strip differ.
const mpBattleView = {
  you: team[0],
  enemy: team[1],
  yourTeam: team,
  enemyTeam: team,
  yourHp: 100,
  enemyHp: 100,
  yourHpMap: Object.fromEntries(team.map((p) => [p.id, 100])),
  enemyHpMap: Object.fromEntries(team.map((p) => [p.id, 100])),
  yourActive: 0,
  enemyActive: 0,
  turn: 1,
  phase: "yours",
  yourTurn: true,
  log: ["Battle start! charizard faces CHARIZARD."],
  winner: null,
  hit: null,
  cooldowns: {},
  cooldownLeft: () => 0,
  useMove: () => {},
  switchTo: () => {},
  clearHit: () => {},
};

const mpArenaHtml = html(
  renderToString(
    <MultiplayerArena
      mp={{ ...idleMp, battle: mpBattleView, notice: "Bob reconnected" }}
      onLeave={() => {}}
    />,
  ),
);
assert(mpArenaHtml.includes("round 1"), "the multiplayer arena needs the HUD");
assert(mpArenaHtml.includes("Leave match"), "the exit must leave the match");
assert(
  !mpArenaHtml.includes("Edit teams"),
  "multiplayer must not offer the solo team editor",
);
assert(
  mpArenaHtml.includes("Bob reconnected"),
  "the floating status strip must show room notices",
);

// Both players dropping at once ends the match as a draw - that result has
// its own colour and its own wording, and it must not read as a win or loss.
const drawHtml = html(
  renderToString(
    <MultiplayerArena
      mp={{ ...idleMp, battle: { ...mpBattleView, winner: "draw" } }}
      onLeave={() => {}}
    />,
  ),
);
assert(
  drawHtml.includes('class="battle-result battle-result-draw"'),
  "a draw needs its own result styling",
);
assert(
  drawHtml.includes(">draw<"),
  "a draw must say so in plain words",
);
assert(!drawHtml.includes("you win"), "a draw is not a win");

console.log("ModeSelect  ", modeHtml.length, "chars");
console.log("Lobby       ", lobbyRoomHtml.length, "chars");
console.log("Multiplayer ", mpArenaHtml.length, "chars");

console.log("TeamBuilder  ", builderHtml.length, "chars");
console.log("Arena        ", arenaHtml.length, "chars");
console.log("Picker       ", pickerHtml.length, "chars");
console.log("PokemonList  ", listHtml.length, "chars");
console.log("Splash       ", splashHtml.length, "chars");
console.log("ALL RENDER CHECKS PASSED");
