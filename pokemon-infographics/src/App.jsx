import { useEffect, useLayoutEffect, useRef, useState } from "react";
import * as api from "./api";
import "./App.css";
import "./arena.css";
import Arena from "./components/Arena";
import Lobby from "./components/Lobby";
import ModeSelect from "./components/ModeSelect";
import MultiplayerArena from "./components/MultiplayerArena";
import Picker from "./components/Picker";
import Splash from "./components/Splash";
import TeamBuilder from "./components/TeamBuilder";
import { MoveEditor } from "./components/Moves";
import { TEAM_SIZE } from "./components/parts";
import { readSession, roomIdFromLocation } from "./net/socket";
import useMultiplayer from "./net/useMultiplayer";

const MY_TEAM_KEY = "team.you";
const ENEMY_TEAM_KEY = "team.enemy";

const readTeamIds = (key) => {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(parsed) ? parsed.slice(0, TEAM_SIZE) : [];
  } catch {
    return [];
  }
};

const loadTeam = async (key) => {
  const results = await Promise.all(
    readTeamIds(key).map((id) =>
      api.fetchPokemon(id).then((response) => response.pokemon).catch(() => null),
    ),
  );

  return results.filter(Boolean);
};

// Drop ?room= from the address bar so a refresh after leaving does not
// bounce the player back into a room they just walked out of.
const stripRoomParam = () => {
  try {
    window.history.replaceState(null, "", window.location.pathname);
  } catch {
    /* ignore - the query string is cosmetic */
  }
};

export default function App() {
  const [roster, setRoster] = useState([]);
  const [phase, setPhase] = useState("loading");
  const [booted, setBooted] = useState(false);

  // null -> mode select, "solo" -> the original flow, "party" -> rooms.
  const [mode, setMode] = useState(null);
  const [inviteRoom, setInviteRoom] = useState(() => roomIdFromLocation());

  const [myTeam, setMyTeam] = useState([]);
  const [enemyTeam, setEnemyTeam] = useState([]);

  const [pickerSide, setPickerSide] = useState(null);
  // Viewport point of the button that opened the picker - the dialog
  // scales out from there instead of always from the screen center.
  const [pickerOrigin, setPickerOrigin] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [error, setError] = useState(null);

  // Skeleton handoff: keep the splash mounted for one fade duration after
  // boot finishes so it crossfades out over the real content instead of
  // vanishing in a single frame. Only ever fires on the loading->next edge.
  const [splashLeaving, setSplashLeaving] = useState(false);
  const previousPhase = useRef(phase);

  // useLayoutEffect so the fade starts in the same paint as the content
  // swap - with useEffect the splash would hard-unmount for one frame.
  useLayoutEffect(() => {
    const previous = previousPhase.current;
    previousPhase.current = phase;

    if (previous !== "loading" || phase === "loading") return undefined;

    setSplashLeaving(true);
    const timer = setTimeout(() => setSplashLeaving(false), 260);
    return () => clearTimeout(timer);
  }, [phase]);

  /* ------------------------------------------------------------- boot */

  useEffect(() => {
    let cancelled = false;

    const boot = async () => {
      try {
        const [rosterRes, mine, theirs] = await Promise.all([
          api.fetchRoster(),
          loadTeam(MY_TEAM_KEY),
          loadTeam(ENEMY_TEAM_KEY),
        ]);

        if (cancelled) return;

        setRoster(rosterRes.pokemons);
        setMyTeam(mine);
        setEnemyTeam(theirs);

        // An invite link or a saved seat resumes straight into a room;
        // everybody else picks a mode first.
        if (inviteRoom || readSession()) {
          setMode("party");
          setPhase("lobby");
        } else {
          setPhase("mode");
        }
      } catch (bootError) {
        if (!cancelled) setError(bootError.message);
      } finally {
        if (!cancelled) setBooted(true);
      }
    };

    boot();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist only after boot, otherwise the empty initial state would wipe
  // whatever was saved last session.
  useEffect(() => {
    if (!booted) return;
    localStorage.setItem(MY_TEAM_KEY, JSON.stringify(myTeam.map((p) => p.id)));
  }, [booted, myTeam]);

  useEffect(() => {
    if (!booted) return;
    localStorage.setItem(
      ENEMY_TEAM_KEY,
      JSON.stringify(enemyTeam.map((p) => p.id)),
    );
  }, [booted, enemyTeam]);

  /* ----------------------------------------------------- multiplayer */

  const mp = useMultiplayer({ enabled: mode === "party", inviteRoom });

  // The invite link is only the way in. Once this player is actually sitting
  // in a room - created, joined by code, or joined from the link itself -
  // the link must stop driving reconnects, or a later drop would send them
  // back to the room on the URL instead of the one they are in.
  useEffect(() => {
    if (!inviteRoom || !mp.lobby || !mp.lobby.roomId) return;
    if (mp.lobby.roomId !== inviteRoom) setInviteRoom(null);
  }, [inviteRoom, mp.lobby]);

  // A match coming up (both ready, or a rejoin mid-fight) moves the screen
  // into the arena; a room that disappears under us moves it back out.
  useEffect(() => {
    if (mode === "party" && mp.battle && (phase === "lobby" || phase === "mp-build")) {
      setPhase("mp-battle");
    }
  }, [mode, mp.battle, phase]);

  useEffect(() => {
    if (phase === "mp-battle" && !mp.battle) setPhase("lobby");
  }, [phase, mp.battle]);

  const chooseMode = (next) => {
    setMode(next);
    setPhase(next === "solo" ? "build-you" : "lobby");
  };

  const exitToMode = () => {
    setMode(null);
    setInviteRoom(null);
    setPhase("mode");
    stripRoomParam();
  };

  const leaveMatch = async () => {
    // Flip the screen first so clearing the battle state cannot bounce us
    // through the lobby on the way out.
    setMode(null);
    setInviteRoom(null);
    setPhase("mode");
    stripRoomParam();
    await mp.leaveRoom();
  };

  /* ------------------------------------------------------ team editing */

  const teamOf = (side) => (side === "you" ? myTeam : enemyTeam);
  const setTeamOf = (side) => (side === "you" ? setMyTeam : setEnemyTeam);

  const addToTeam = async (side, id) => {
    const team = teamOf(side);
    if (team.length >= TEAM_SIZE || team.some((member) => member.id === id)) {
      setPickerSide(null);
      return;
    }

    try {
      setError(null);
      const { pokemon } = await api.fetchPokemon(id);
      setTeamOf(side)([...team, pokemon]);
      setSelectedId(pokemon.id);
      setPickerSide(null);
    } catch (addError) {
      setError(addError.message);
    }
  };

  const removeFromTeam = (side, id) => {
    setTeamOf(side)(teamOf(side).filter((member) => member.id !== id));
    setSelectedId(null);
  };

  const fillEmptySlots = async (side) => {
    const team = teamOf(side);
    const empty = TEAM_SIZE - team.length;
    if (empty <= 0) return;

    const taken = new Set(team.map((member) => member.id));
    const pool = roster.filter((entry) => !taken.has(entry.id));
    const chosen = [];
    const used = new Set();

    while (chosen.length < empty && used.size < pool.length) {
      const pick = pool[Math.floor(Math.random() * pool.length)];
      if (used.has(pick.id)) continue;
      used.add(pick.id);
      chosen.push(pick);
    }

    try {
      setError(null);
      const details = await Promise.all(
        chosen.map((entry) =>
          api.fetchPokemon(entry.id).then((response) => response.pokemon),
        ),
      );
      setTeamOf(side)([...team, ...details]);
    } catch (randomError) {
      setError(randomError.message);
    }
  };

  const updateMember = (side, updated) => {
    setTeamOf(side)(
      teamOf(side).map((member) =>
        member.id === updated.id ? updated : member,
      ),
    );
  };

  /* ------------------------------------------------------------ render */

  const mySelected = myTeam.find((member) => member.id === selectedId);
  const enemySelected = enemyTeam.find((member) => member.id === selectedId);

  const editorFor = (side) => {
    const member = side === "you" ? mySelected : enemySelected;
    if (!member) return null;

    return (
      <MoveEditor
        pokemon={member}
        onSaved={(updated) => updateMember(side, updated)}
        onError={setError}
      />
    );
  };

  const buildProps = (side) => {
    const team = teamOf(side);
    const isYou = side === "you";

    return {
      stepLabel: isYou ? "Step 1 of 2" : "Step 2 of 2",
      title: isYou ? "Build your team" : "Build the enemy team",
      subtitle: isYou
        ? `Pick the ${TEAM_SIZE} pokemons you will play with.`
        : `Pick the ${TEAM_SIZE} pokemons you will fight.`,
      side,
      team,
      roster,
      selectedId,
      onSelectMember: setSelectedId,
      onOpenPicker: (event) => openPicker(side, event),
      onRemove: (id) => removeFromTeam(side, id),
      onRandom: () => fillEmptySlots(side),
      editor: editorFor(side),
      onContinue: () => {
        setSelectedId(null);
        if (isYou) {
          setPhase("build-enemy");
        } else if (myTeam.length === TEAM_SIZE && enemyTeam.length === TEAM_SIZE) {
          setPhase("battle");
        }
      },
      continueLabel: isYou ? "Next: enemy team" : "Enter the arena",
      backLabel: isYou ? null : "Back",
      onBack: () => {
        setSelectedId(null);
        setPhase("build-you");
      },
    };
  };

  const openPicker = (side, event) => {
    const rect = event && event.currentTarget
      ? event.currentTarget.getBoundingClientRect()
      : null;
    setPickerOrigin(
      rect
        ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
        : null,
    );
    setPickerSide(side);
  };

  // Multiplayer only ever builds your own half - the opponent builds theirs
  // in their own browser, and the server refuses anything but 3 pokemon.
  const mpBuildProps = {
    stepLabel: "Your team",
    title: "Build your team",
    subtitle: `Pick the ${TEAM_SIZE} pokemons you will battle with.`,
    side: "you",
    team: myTeam,
    roster,
    selectedId,
    onSelectMember: setSelectedId,
    onOpenPicker: (event) => openPicker("you", event),
    onRemove: (id) => removeFromTeam("you", id),
    onRandom: () => fillEmptySlots("you"),
    editor: editorFor("you"),
    onContinue: async () => {
      setSelectedId(null);
      const result = await mp.submitTeam(myTeam);
      if (result.ok) setPhase("lobby");
    },
    continueLabel: "Lock in team",
    // Team submission is a real async request - show busy state on the
    // continue button (mp.busy is set for the duration of submitTeam).
    continueBusy: mp.busy,
    backLabel: "← Back to room",
    onBack: () => {
      setSelectedId(null);
      setPhase("lobby");
    },
  };

  const inBattle = phase === "battle" || phase === "mp-battle";

  return (
    <div className={`app${inBattle ? " is-battle" : ""}`}>
      {!inBattle && phase !== "loading" && (
        <header className="app-header">
          <div className="brand">
            <span className="brand-mark">P</span>
            <div>
              <h1>Battle of Pokemons</h1>
              <p>Two teams of {TEAM_SIZE}. One active pokemon at a time.</p>
            </div>
            <span className="brand-tag">Round One</span>
          </div>
        </header>
      )}

      {phase === "loading" ? (
        <Splash error={error} onDismissError={() => setError(null)} />
      ) : splashLeaving ? (
        // One frame of overlap: the splash fades out over the content that
        // just finished loading instead of hard-cutting to it.
        <Splash error={null} onDismissError={() => {}} leaving />
      ) : (
        error && (
          <p className="error-banner" onClick={() => setError(null)}>
            {error} <span className="hint">(click to dismiss)</span>
          </p>
        )
      )}

      {phase === "mp-build" && mp.error && (
        <p className="error-banner" onClick={mp.dismissError}>
          {mp.error} <span className="hint">(click to dismiss)</span>
        </p>
      )}

      {phase === "mode" && <ModeSelect onSelect={chooseMode} busy={mp.busy} />}

      {(phase === "build-you" || phase === "build-enemy") && (
        <TeamBuilder {...buildProps(phase === "build-you" ? "you" : "enemy")} />
      )}

      {phase === "lobby" && (
        <Lobby
          mp={mp}
          inviteRoom={inviteRoom}
          onBuildTeam={() => setPhase("mp-build")}
          onExit={exitToMode}
        />
      )}

      {phase === "mp-build" && <TeamBuilder {...mpBuildProps} />}

      {phase === "battle" && (
        <Arena
          yourTeam={myTeam}
          enemyTeam={enemyTeam}
          onEditTeams={() => setPhase("build-you")}
        />
      )}

      {phase === "mp-battle" && (
        <MultiplayerArena mp={mp} onLeave={leaveMatch} />
      )}

      {pickerSide && (
        <Picker
          title={
            pickerSide === "you"
              ? "Add to your team"
              : "Add to the enemy team"
          }
          origin={pickerOrigin}
          roster={roster}
          disabledIds={teamOf(pickerSide).map((member) => member.id)}
          onSelect={(id) => addToTeam(pickerSide, id)}
          onClose={() => setPickerSide(null)}
        />
      )}
    </div>
  );
}
