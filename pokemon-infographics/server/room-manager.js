/* ==========================================================================
   Room management - who is in which room, are they ready, is the match live.

   Every room holds exactly two seats. A seat is claimed by a secret token so
   the same player can come back after a refresh or a dropped connection, and
   a seat is only released again while the match has not started yet.

   The manager never talks to sockets itself: it calls notify(roomId, opts)
   and the socket layer decides what to push.
   ========================================================================== */

const crypto = require("crypto");
const engine = require("./battle-engine");

// No I, O, 0 or 1 - a room code has to survive being read out loud.
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const ROOM_ID_LENGTH = 6;
const MAX_PLAYERS = 2;

// How long a dropped player keeps their seat before the match is decided
// without them (or their lobby seat is handed back).
const DISCONNECT_GRACE_MS = 60 * 1000;

// Rooms nobody has touched for this long get swept up.
const ROOM_IDLE_TTL_MS = 30 * 60 * 1000;

// A finished match stays visible long enough to read the result screen.
const OVER_TTL_MS = 2 * 60 * 1000;

const fail = (code, message) => {
  const error = new Error(message);
  error.code = code;
  return error;
};

// Constant-time string compare: seat tokens are secrets, and === can leak
// their bytes through response timing. Length is compared first (it is not
// secret - tokens are always the same length anyway).
const safeEqual = (a, b) => {
  const bufA = Buffer.from(String(a ?? ""), "utf8");
  const bufB = Buffer.from(String(b ?? ""), "utf8");

  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

const cleanName = (raw, fallback) => {
  const name = String(raw || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 24);
  return name || fallback;
};

const isSide = (side) => side === 0 || side === 1;

class RoomManager {
  constructor({ notify, graceMs, idleTtlMs } = {}) {
    this.rooms = new Map();
    this.notify = typeof notify === "function" ? notify : () => {};
    this.graceMs = Number.isFinite(graceMs) ? graceMs : DISCONNECT_GRACE_MS;
    this.idleTtlMs = Number.isFinite(idleTtlMs) ? idleTtlMs : ROOM_IDLE_TTL_MS;

    this.sweeper = setInterval(() => this.sweep(), 60 * 1000);
    if (this.sweeper.unref) this.sweeper.unref();
  }

  /* ------------------------------------------------------------ lookup */

  _room(roomId) {
    const id = String(roomId || "")
      .trim()
      .toUpperCase();
    return this.rooms.get(id) || null;
  }

  // Public lookup - normalises the id the same way joinRoom does.
  get(roomId) {
    return this._room(roomId);
  }

  _require(roomId) {
    const room = this._room(roomId);
    if (!room) throw fail("room-not-found", "That room no longer exists.");
    return room;
  }

  _player(room, side) {
    if (!isSide(side)) throw fail("bad-player", "Unknown player.");
    const player = room.players[side];
    if (!player) throw fail("bad-player", "That seat is empty.");
    return player;
  }

  _clearGrace(player) {
    if (player.graceTimer) {
      clearTimeout(player.graceTimer);
      player.graceTimer = null;
    }
  }

  _newRoomId() {
    for (let attempt = 0; attempt < 64; attempt += 1) {
      const bytes = crypto.randomBytes(ROOM_ID_LENGTH);
      let id = "";
      for (let i = 0; i < ROOM_ID_LENGTH; i += 1) {
        id += ALPHABET[bytes[i] % ALPHABET.length];
      }
      if (!this.rooms.has(id)) return id;
    }
    throw fail("server-full", "Could not open a room right now, try again.");
  }

  _newPlayer(side, name) {
    return {
      side,
      token: crypto.randomBytes(16).toString("hex"),
      name: cleanName(name, `Player ${side + 1}`),
      team: null,
      ready: false,
      connected: true,
      socketId: null,
      graceTimer: null,
      disconnectedAt: null,
      joinedAt: Date.now(),
    };
  }

  statusOf(room) {
    if (!room) return "closed";
    if (room.state) return room.state.winner !== null ? "over" : "playing";
    return room.players.filter(Boolean).length >= MAX_PLAYERS ? "open" : "waiting";
  }

  touch(room) {
    if (room) room.updatedAt = Date.now();
  }

  /* ------------------------------------------------------------- seats */

  createRoom(name) {
    const id = this._newRoomId();
    const player = this._newPlayer(0, name);
    const room = {
      id,
      players: [player, null],
      state: null,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    this.rooms.set(id, room);
    return { room, player };
  }

  // Joins by room id. Supplying the seat's token puts the same player back
  // where they were (refresh, new tab, dropped wifi) instead of filling the
  // other seat. A token that no longer matches anything means the session is
  // gone - never silently drop that player into somebody else's room.
  joinRoom({ roomId, name, token }) {
    const room = this._require(roomId);

    if (token) {
      const existing = room.players.find(
        (player) => player && safeEqual(player.token, token),
      );
      if (existing) {
        this._clearGrace(existing);
        existing.connected = true;
        existing.disconnectedAt = null;
        this.touch(room);
        return { room, player: existing, rejoin: true };
      }

      throw fail(
        "session-expired",
        "Your seat in that room is gone. Ask for a fresh invite link.",
      );
    }

    const free = room.players.findIndex((player) => !player);
    if (free === -1) {
      throw fail("room-full", "That room already has two players in it.");
    }

    const player = this._newPlayer(free, name);
    room.players[free] = player;
    this.touch(room);

    return { room, player, rejoin: false };
  }

  /* --------------------------------------------------------------- lobby */

  setTeam(roomId, side, team) {
    const room = this._require(roomId);
    if (room.state) {
      throw fail("match-started", "This match is already running.");
    }
    const player = this._player(room, side);

    const clean = engine.sanitizeTeam(team);
    if (!clean) {
      throw fail(
        "bad-team",
        `A team needs ${engine.TEAM_SIZE} different pokemon with a move set.`,
      );
    }

    player.team = clean;
    player.ready = false; // changing the team takes the ready flag back
    this.touch(room);
    return player;
  }

  setReady(roomId, side, ready) {
    const room = this._require(roomId);
    if (room.state) {
      throw fail("match-started", "This match is already running.");
    }
    const player = this._player(room, side);

    if (!player.team) {
      throw fail("team-required", "Confirm your team before readying up.");
    }

    player.ready = Boolean(ready);
    this.touch(room);
    return player;
  }

  bothReady(room) {
    return Boolean(
      room &&
        !room.state &&
        room.players.length === MAX_PLAYERS &&
        room.players.every((player) => player && player.team && player.ready),
    );
  }

  // Both players ready at different times - this only fires on the second one.
  tryStart(roomId) {
    const room = this._require(roomId);
    if (room.state || !this.bothReady(room)) return null;

    room.state = engine.createBattle(
      room.players[0].team,
      room.players[1].team,
    );
    this.touch(room);
    return room.state;
  }

  /* -------------------------------------------------------------- battle */

  _liveState(room, action) {
    if (!room.state) throw fail("not-playing", "This match has not started yet.");
    if (room.state.winner !== null) {
      throw fail("match-over", "This match is already over.");
    }
    const before = room.state;
    const next = action(before);
    if (next === before) throw fail("not-your-turn", "It is not your turn yet.");
    room.state = next;
    this.touch(room);
    this._armHitClear(next);
    return next;
  }

  // The hit event only exists to drive the animation; drop it once the
  // animation has had its time without waking anybody up.
  _armHitClear(state) {
    const id = state.hit && state.hit.id;
    if (!id) return;

    const timer = setTimeout(() => {
      if (state.hit && state.hit.id === id) state.hit = null;
    }, engine.HIT_MS);

    if (timer.unref) timer.unref();
  }

  applyMove(roomId, side, index) {
    const room = this._require(roomId);
    const slot = Number(index);
    if (!Number.isInteger(slot) || slot < 0) {
      throw fail("bad-move", "Pick a move first.");
    }

    return this._liveState(room, (state) => {
      // Reject an out-of-range slot outright rather than letting the engine
      // silently fall back to slot 0.
      const attacker = state.teams[side] && state.teams[side][state.active[side]];
      const slots = (attacker && attacker.moveSet) || [];
      if (!slots.some((move) => move.index === slot)) {
        throw fail("bad-move", "That move is not in this set.");
      }

      return engine.useMove(state, side, slot);
    });
  }

  applySwitch(roomId, side, index) {
    const room = this._require(roomId);
    const slot = Number(index);
    if (!Number.isInteger(slot) || slot < 0) {
      throw fail("bad-switch", "Pick a pokemon first.");
    }

    return this._liveState(room, (state) => engine.switchTo(state, side, slot));
  }

  /* -------------------------------------------------------- connection */

  markConnected(roomId, side, socketId) {
    const room = this._room(roomId);
    if (!room) return null;
    const player = room.players[side];
    if (!player) return null;

    this._clearGrace(player);
    player.connected = true;
    player.socketId = socketId || null;
    player.disconnectedAt = null;
    this.touch(room);
    return room;
  }

  markDisconnected(roomId, side, socketId) {
    const room = this._room(roomId);
    if (!room) return null;
    const player = room.players[side];
    if (!player) return null;

    // A newer connection already took the seat - this one is stale.
    if (socketId && player.socketId && player.socketId !== socketId) return room;

    player.connected = false;
    player.socketId = null;
    player.disconnectedAt = Date.now();
    this.touch(room);

    this._clearGrace(player);
    player.graceTimer = setTimeout(
      () => this._graceExpired(room.id, side),
      this.graceMs,
    );
    if (player.graceTimer.unref) player.graceTimer.unref();

    return room;
  }

  _graceExpired(roomId, side) {
    const room = this.rooms.get(roomId);
    if (!room) return;

    const player = room.players[side];
    if (!player || player.connected) return;
    player.graceTimer = null;

    if (room.state) {
      // Match in progress: the one who stayed wins, both gone is a draw.
      if (room.state.winner === null) {
        const other = room.players[side === 0 ? 1 : 0];
        const otherGone = !other || !other.connected;
        room.state = otherGone
          ? engine.declareDraw(room.state)
          : engine.forfeit(room.state, side);
        this.touch(room);
        this.notify(room.id, { battle: true, lobby: true });
        return;
      }

      // Match already finished - drop the empty seat so the room can close.
      room.players[side] = null;
      this.touch(room);
      if (!room.players.some(Boolean)) {
        this.deleteRoom(room.id);
        return;
      }
      this.notify(room.id, { lobby: true });
      return;
    }

    // Still in the lobby: hand the seat back.
    room.players[side] = null;
    this.touch(room);

    if (!room.players.some(Boolean)) {
      this.deleteRoom(room.id);
      return;
    }

    this.notify(room.id, { lobby: true });
  }

  /* --------------------------------------------------------------- leave */

  // Explicit leave. In the lobby the seat is released; once a match exists
  // the seat stays put (so the player cannot come back as somebody else) and
  // the match is settled by forfeit.
  leaveRoom(roomId, side) {
    const room = this._room(roomId);
    if (!room) return { room: null, ended: null };

    const player = room.players[side];
    if (!player) return { room, ended: null };

    this._clearGrace(player);
    let ended = null;

    if (room.state) {
      player.connected = false;
      player.socketId = null;
      player.disconnectedAt = Date.now();

      if (room.state.winner === null) {
        room.state = engine.forfeit(room.state, side);
        ended = room.state;
        this.touch(room);
        return { room, ended };
      }

      if (!room.players.some((p) => p && p.connected)) {
        this.deleteRoom(room.id);
        return { room: null, ended };
      }

      this.touch(room);
      return { room, ended };
    }

    room.players[side] = null;
    this.touch(room);

    if (!room.players.some(Boolean)) {
      this.deleteRoom(room.id);
      return { room: null, ended: null };
    }

    return { room, ended: null };
  }

  deleteRoom(roomId) {
    const room = this.rooms.get(roomId);
    if (!room) return false;
    for (const player of room.players) {
      if (player) this._clearGrace(player);
    }
    this.rooms.delete(room.id);
    // Tell whoever is still listening that this room is gone for good.
    this.notify(room.id, { closed: true });
    return true;
  }

  /* --------------------------------------------------------------- views */

  lobbyView(roomId, side) {
    const room = this._room(roomId);
    if (!room) return { roomId: String(roomId || ""), status: "closed" };

    const you = room.players[side] || null;

    return {
      roomId: room.id,
      status: this.statusOf(room),
      youAre: side,
      serverNow: Date.now(),
      players: room.players.map((player) =>
        player
          ? {
              side: player.side,
              name: player.name,
              connected: player.connected,
              ready: player.ready,
              hasTeam: Boolean(player.team),
            }
          : null,
      ),
      you: you
        ? {
            name: you.name,
            connected: you.connected,
            ready: you.ready,
            hasTeam: Boolean(you.team),
            team: you.team,
            token: you.token,
          }
        : null,
      notice: room.notice || null,
    };
  }

  /* --------------------------------------------------------------- sweep */

  sweep() {
    const now = Date.now();

    for (const room of [...this.rooms.values()]) {
      if (room.state && room.state.winner !== null) {
        if (now - (room.state.endedAt || room.updatedAt) > OVER_TTL_MS) {
          this.deleteRoom(room.id);
        }
        continue;
      }

      const idle = now - room.updatedAt > ROOM_IDLE_TTL_MS;
      const empty = !room.players.some(Boolean);

      if (idle || empty) this.deleteRoom(room.id);
    }
  }

  size() {
    return this.rooms.size;
  }
}

module.exports = {
  RoomManager,
  safeEqual,
  DISCONNECT_GRACE_MS,
  ROOM_IDLE_TTL_MS,
  OVER_TTL_MS,
  MAX_PLAYERS,
};
