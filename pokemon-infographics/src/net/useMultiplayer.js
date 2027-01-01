/* ==========================================================================
   useMultiplayer - the client half of the room system.

   One hook owns the shared socket session: creating and joining rooms, the
   lobby view the server pushes, the projected battle state, and the local
   bits the server cannot know about (the transient hit animation and the
   cooldown countdown clock).

   Single player never calls this hook, so the solo mode is unchanged.
   ========================================================================== */

import { useCallback, useEffect, useRef, useState } from "react";
import { moveKey } from "../components/Battle";
import {
  clearSession,
  connectSocket,
  emit,
  getSocket,
  readName,
  readSession,
  writeName,
  writeSession,
} from "./socket";

const intentFromSession = (session) =>
  session
    ? {
        roomId: session.roomId,
        token: session.token,
        name: session.name || readName(),
      }
    : null;

export default function useMultiplayer({
  enabled = false,
  inviteRoom = null,
  onGameStart,
}) {
  const [lobby, setLobby] = useState(null);
  const [battle, setBattle] = useState(null);
  const [hit, setHit] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const [offset, setOffset] = useState(0);
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);

  const lobbyRef = useRef(null);
  const intentRef = useRef(null);
  const boundRef = useRef(false); // are we seated in a room on this connection
  const creatingRef = useRef(false);
  const takenRef = useRef(false); // this seat moved to another tab or device
  const lastHitId = useRef(0);
  const noticeTimer = useRef(null);
  const inviteRef = useRef(inviteRoom);
  const onGameStartRef = useRef(onGameStart);

  useEffect(() => {
    lobbyRef.current = lobby;
  }, [lobby]);

  useEffect(() => {
    inviteRef.current = inviteRoom;
  }, [inviteRoom]);

  useEffect(() => {
    onGameStartRef.current = onGameStart;
  }, [onGameStart]);

  const notify = useCallback((message) => {
    setNotice(message);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), 3400);
  }, []);

  useEffect(
    () => () => {
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
    },
    [],
  );

  /* ------------------------------------------------------------ joining */

  const runJoin = useCallback(async (intent) => {
    intentRef.current = null;
    if (!intent) return { ok: false };

    setBusy(true);
    try {
      const response = await emit("room:join", intent);

      if (response.ok) {
        boundRef.current = true;
        writeSession({
          roomId: response.roomId,
          token: response.token,
          name: response.name || intent.name || "",
        });
        setError(null);
      } else {
        if (
          response.error === "room-not-found" ||
          response.error === "session-expired"
        ) {
          clearSession();
        }
        setError(response.message || "Could not join that room.");
      }

      return response;
    } finally {
      setBusy(false);
    }
  }, []);

  // Which room, if any, this connection should be sitting in: a seat token
  // wins over an invite link, an invite link wins over nothing.
  const initialIntent = useCallback(() => {
    if (intentRef.current) return intentRef.current;

    const invite = inviteRef.current;
    const session = readSession();

    // A seat we already hold is a refresh, not a new visit - it always wins.
    if (session && (!invite || session.roomId === invite)) {
      return intentFromSession(session);
    }

    // An invite link only drops you straight in when the server has
    // something to call you; otherwise the lobby asks for your name first
    // and the Join button takes it from there.
    if (invite) {
      const name = readName();
      if (name) return { roomId: invite, token: null, name };
    }

    if (session) return intentFromSession(session);
    return null;
  }, []);

  const performInitialJoin = useCallback(async () => {
    // One seat per connection: never join twice because two effects raced,
    // and never claw back a seat another tab or device has taken over.
    if (boundRef.current || creatingRef.current || takenRef.current) return;
    await runJoin(initialIntent());
  }, [initialIntent, runJoin]);

  // Leaving first stops the old seat from being left "connected" forever when
  // somebody opens a different invite in the same tab.
  const leaveCurrentRoom = useCallback(async () => {
    const current = lobbyRef.current;
    if (!current || !current.roomId || current.status === "closed") return;

    await emit("room:leave", {});
    clearSession();
    boundRef.current = false;
    setLobby(null);
    setBattle(null);
    setHit(null);
  }, []);

  const startJoin = useCallback(
    async (roomId, token = null) => {
      const id = String(roomId || "")
        .trim()
        .toUpperCase();

      if (!id) {
        setError("Enter a room code first.");
        return { ok: false };
      }

      setError(null);
      await leaveCurrentRoom();

      // A deliberate join lifts the "seat was taken" lock from earlier.
      takenRef.current = false;
      intentRef.current = { roomId: id, token, name: readName() };

      const socket = connectSocket();
      if (socket.connected) return runJoin(intentRef.current);

      return { ok: true, pending: true };
    },
    [leaveCurrentRoom, runJoin],
  );

  const createRoom = useCallback(
    async (name) => {
      const trimmed = String(name || "").trim();
      if (!trimmed) {
        setError("Enter a display name first.");
        return { ok: false };
      }

      writeName(trimmed);
      setError(null);

      await leaveCurrentRoom();
      clearSession();
      takenRef.current = false;
      intentRef.current = null;

      creatingRef.current = true;
      setBusy(true);
      try {
        const response = await emit("room:create", { name: trimmed });

        if (response.ok) {
          boundRef.current = true;
          writeSession({
            roomId: response.roomId,
            token: response.token,
            name: trimmed,
          });
        } else {
          setError(response.message || "Could not open a room.");
        }

        return response;
      } finally {
        setBusy(false);
        creatingRef.current = false;
      }
    },
    [leaveCurrentRoom],
  );

  const leaveRoom = useCallback(async () => {
    await emit("room:leave", {});
    clearSession();
    intentRef.current = null;
    boundRef.current = false;
    setLobby(null);
    setBattle(null);
    setHit(null);
    setError(null);
  }, []);

  const submitTeam = useCallback(async (team) => {
    setBusy(true);
    try {
      const response = await emit("team:submit", { team });
      if (!response.ok) setError(response.message || "Could not save that team.");
      else setError(null);
      return response;
    } finally {
      setBusy(false);
    }
  }, []);

  const setReady = useCallback(
    async (ready) => {
      setBusy(true);
      try {
        const response = await emit("ready:set", { ready });
        if (!response.ok) {
          notify(response.message || "Could not update your ready status.");
        }
        return response;
      } finally {
        setBusy(false);
      }
    },
    [notify],
  );

  /* --------------------------------------------------------- listeners */

  useEffect(() => {
    const socket = getSocket();

    const onRoomState = (payload) => {
      if (!payload) return;

      if (payload.status === "closed") {
        clearSession();
        intentRef.current = null;
        boundRef.current = false;
        setLobby(null);
        setBattle(null);
        setError((prev) => prev || "That room has closed.");
        return;
      }

      setLobby(payload);
    };

    const onStart = (payload) => {
      const view = payload && payload.battle;
      if (!view) return;

      setBattle(view);
      setHit(null);
      lastHitId.current = view.hit ? view.hit.id : 0;
      if (view.now) setOffset(view.now - Date.now());
      setNow(Date.now());

      if (onGameStartRef.current) onGameStartRef.current(payload);
    };

    const onState = (payload) => {
      const view = payload && payload.battle;
      if (!view) return;

      setBattle(view);
      if (view.now) setOffset(view.now - Date.now());
      setNow(Date.now());

      const incoming = view.hit;
      if (incoming && incoming.id > lastHitId.current) {
        lastHitId.current = incoming.id;
        setHit(incoming);
      } else if (!incoming) {
        setHit(null);
      }
    };

    // Another tab or device claimed this seat. The room is not ours any more:
    // say so plainly, drop everything room shaped and stop fighting for it.
    const onRoomTaken = (payload) => {
      takenRef.current = true;
      clearSession();
      intentRef.current = null;
      boundRef.current = false;
      setLobby(null);
      setBattle(null);
      setHit(null);
      setError(
        (payload && payload.message) ||
          "This room is already open in another tab or device.",
      );
    };

    // Fires on the first connection and on every automatic reconnect - the
    // seat is always re-taken with the stored token.
    const onConnect = () => {
      setConnected(true);
      boundRef.current = false;
      performInitialJoin();
    };

    const onDisconnect = (reason) => {
      setConnected(false);
      boundRef.current = false;

      // A forced kick is the one case Socket.IO will not recover from on its
      // own (`socket.active` goes false). Come back so the lobby still works;
      // `takenRef` keeps us from re-claiming a seat we no longer own.
      if (reason === "io server disconnect") {
        setTimeout(() => {
          const instance = getSocket();
          if (!instance.connected) instance.connect();
        }, 0);
      }
    };

    socket.on("room:state", onRoomState);
    socket.on("room:taken", onRoomTaken);
    socket.on("battle:start", onStart);
    socket.on("battle:state", onState);
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);

    return () => {
      socket.off("room:state", onRoomState);
      socket.off("room:taken", onRoomTaken);
      socket.off("battle:start", onStart);
      socket.off("battle:state", onState);
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
    };
  }, [performInitialJoin]);

  /* ----------------------------------------------------- boot / rejoin */

  useEffect(() => {
    if (!enabled) return;

    const socket = connectSocket();
    // Already up (mode switched after a previous session) -> join now.
    // Otherwise the "connect" listener above does it.
    if (socket.connected) performInitialJoin();
  }, [enabled, performInitialJoin]);

  /* ------------------------------------------------------- battle view */

  const cooling = Boolean(
    battle &&
      Object.values(battle.cooldowns || {}).some(
        (readyAt) => readyAt > now + offset,
      ),
  );

  useEffect(() => {
    if (!cooling) return;
    const ticker = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(ticker);
  }, [cooling, offset]);

  const cooldownLeft = useCallback(
    (move) => {
      if (!battle || !battle.you) return 0;
      const readyAt =
        (battle.cooldowns && battle.cooldowns[moveKey(battle.you, move)]) || 0;
      return Math.max(0, readyAt - (now + offset));
    },
    [battle, now, offset],
  );

  const useMove = useCallback(
    async (index) => {
      if (!battle || battle.winner || !battle.yourTurn) return;
      const response = await emit("battle:move", { index });
      if (!response.ok && response.error !== "timeout") {
        notify(response.message || "That move did not go through.");
      }
    },
    [battle, notify],
  );

  const switchTo = useCallback(
    async (index) => {
      if (!battle || battle.winner || !battle.yourTurn) return;
      const response = await emit("battle:switch", { index });
      if (!response.ok && response.error !== "timeout") {
        notify(response.message || "That switch did not go through.");
      }
    },
    [battle, notify],
  );

  // The hit only exists to replay an animation - it lives here, not in the
  // server copy, so one player clearing it never steals the other's.
  const clearHit = useCallback((id) => {
    setHit((prev) => (prev && prev.id === id ? null : prev));
  }, []);

  const dismissError = useCallback(() => setError(null), []);

  const battleView = battle
    ? { ...battle, hit, cooldownLeft, useMove, switchTo, clearHit }
    : null;

  const opponent = lobby
    ? lobby.players.find((player) => player && player.side !== lobby.youAre) ||
      null
    : null;

  return {
    lobby,
    battle: battleView,
    opponent,
    connected,
    busy,
    error,
    notice,
    createRoom,
    startJoin,
    leaveRoom,
    submitTeam,
    setReady,
    dismissError,
    notify,
  };
}
