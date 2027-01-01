/* ==========================================================================
   Socket.IO layer - the only place that talks to sockets.

   The room manager owns the rules, this file owns the wiring: it binds a
   socket to a seat, validates incoming intents, lets the server mutate the
   single shared state and then pushes each player their own view of it.

   Events
     client -> server   room:create | room:join | room:leave
                        team:submit | ready:set
                        battle:move | battle:switch
     server -> client   room:state | room:taken | battle:start | battle:state
   ========================================================================== */

const engine = require("./battle-engine");
const { RoomManager, safeEqual } = require("./room-manager");

const ok = (data = {}) => ({ ok: true, ...data });

const toAck = (error) => ({
  ok: false,
  error: (error && error.code) || "error",
  message: (error && error.message) || "Something went wrong.",
});

const fail = (code, message) => {
  const error = new Error(message);
  error.code = code;
  return error;
};

function attachSocket(io, options = {}) {
  // `${roomId}:${side}` -> socket. Seats are unique, so this doubles as the
  // duplicate-connection guard.
  const bindings = new Map();

  const manager = new RoomManager({ ...options, notify: onNotify });

  const forRoom = (roomId, run) => {
    for (const socket of bindings.values()) {
      if (socket.data.roomId === roomId) run(socket);
    }
  };

  const sendLobby = (socket) => {
    const { roomId, side } = socket.data;
    if (roomId == null || side == null) return;
    socket.emit("room:state", manager.lobbyView(roomId, side));
  };

  const sendBattle = (socket, event = "battle:state") => {
    const { roomId, side } = socket.data;
    const room = manager.get(roomId);
    if (!room || !room.state) return;
    socket.emit(event, { battle: engine.project(room.state, side) });
  };

  const pushLobby = (roomId) => {
    if (roomId) forRoom(roomId, sendLobby);
  };

  const pushBattle = (roomId, event = "battle:state") => {
    if (roomId) forRoom(roomId, (socket) => sendBattle(socket, event));
  };

  // The manager calls this whenever a room changed for everybody in it.
  function onNotify(roomId, opts = {}) {
    pushLobby(roomId);
    if (opts.battle) pushBattle(roomId);
  }

  const bind = (socket, roomId, side, token) => {
    const key = `${roomId}:${side}`;

    manager.markConnected(roomId, side, socket.id);
    const previous = bindings.get(key);
    bindings.set(key, socket);

    socket.data.roomId = roomId;
    socket.data.side = side;
    socket.data.token = token || null;
    socket.join(roomId);

    // Refresh / duplicate tab: the new socket takes the seat first, then the
    // old one is told why it lost it and dropped. Its disconnect handler
    // sees a different socket id in the seat and backs off, so the seat is
    // never marked as abandoned.
    if (previous && previous.id !== socket.id) {
      previous.emit("room:taken", {
        message: "This room is already open in another tab or device.",
      });
      previous.disconnect(true);
    }
  };

  const unbind = (socket) => {
    const { roomId, side } = socket.data;
    if (roomId == null || side == null) return null;

    const key = `${roomId}:${side}`;
    if (bindings.get(key) === socket) bindings.delete(key);
    socket.leave(roomId);
    socket.data.roomId = null;
    socket.data.side = null;
    socket.data.token = null;
    return roomId;
  };

  // Give up the seat this socket is holding, if any. Unbinding happens
  // first so the leaving player never receives their own room's "closed"
  // broadcast on the way out.
  const releaseSeat = (socket) => {
    const { roomId, side } = socket.data;
    if (roomId == null || side == null) return null;

    unbind(socket);
    const { ended } = manager.leaveRoom(roomId, side);
    return { roomId, ended };
  };

  const announce = (released) => {
    if (!released) return;
    pushLobby(released.roomId);
    if (released.ended) pushBattle(released.roomId);
  };

  const seatOf = (socket) => {
    const { roomId, side } = socket.data;
    if (roomId == null || side == null) {
      throw fail("no-room", "You are not in a room.");
    }
    return { roomId, side };
  };

  io.on("connection", (socket) => {
    socket.data.roomId = null;
    socket.data.side = null;
    socket.data.token = null;

    /* ---------------------------------------------------------- lobby */

    socket.on("room:create", (payload = {}, ack = () => {}) => {
      try {
        const name = String(payload.name || "").trim();
        if (!name) throw fail("name-required", "Enter a display name first.");

        announce(releaseSeat(socket));

        const { room, player } = manager.createRoom(name);
        bind(socket, room.id, player.side, player.token);

        ack(ok({ roomId: room.id, side: player.side, token: player.token }));
        pushLobby(room.id);
      } catch (error) {
        ack(toAck(error));
      }
    });

    // Joining with a token is a rejoin (refresh, reconnect, second tab of
    // the same browser session); joining without one claims a free seat.
    socket.on("room:join", (payload = {}, ack = () => {}) => {
      try {
        const desired = String(payload.roomId || "")
          .trim()
          .toUpperCase();
        if (!desired) throw fail("bad-room", "Enter a room code first.");

        // Same socket asking for the room it already sits in: answer again
        // instead of freeing the seat it is standing on (double click, or a
        // reconnect racing the original join).
        if (socket.data.roomId === desired) {
          const room = manager.get(desired);
          const seated = room && room.players[socket.data.side];
          if (seated && safeEqual(seated.token, socket.data.token)) {
            ack(
              ok({
                roomId: desired,
                side: socket.data.side,
                token: socket.data.token,
                rejoin: true,
                name: seated.name,
              }),
            );
            pushLobby(desired);
            pushBattle(desired);
            return;
          }
        }

        // A seat in some other room must be given up first.
        announce(releaseSeat(socket));

        const { room, player, rejoin } = manager.joinRoom({
          roomId: desired,
          name: payload.name,
          token: payload.token,
        });

        bind(socket, room.id, player.side, player.token);

        ack(
          ok({
            roomId: room.id,
            side: player.side,
            token: player.token,
            rejoin: Boolean(rejoin),
            name: player.name,
          }),
        );

        pushLobby(room.id);
        pushBattle(room.id);
      } catch (error) {
        ack(toAck(error));
      }
    });

    socket.on("room:leave", (_payload = {}, ack = () => {}) => {
      try {
        const released = releaseSeat(socket);
        ack(ok({ left: Boolean(released) }));
        announce(released);
      } catch (error) {
        ack(toAck(error));
      }
    });

    /* ----------------------------------------------------------- team */

    socket.on("team:submit", (payload = {}, ack = () => {}) => {
      try {
        const { roomId, side } = seatOf(socket);
        manager.setTeam(roomId, side, payload.team);
        ack(ok());
        pushLobby(roomId);
      } catch (error) {
        ack(toAck(error));
      }
    });

    socket.on("ready:set", (payload = {}, ack = () => {}) => {
      try {
        const { roomId, side } = seatOf(socket);
        manager.setReady(roomId, side, payload.ready);

        const started = manager.tryStart(roomId);
        ack(ok({ started: Boolean(started) }));

        if (started) {
          // Both players get the same starting frame at the same moment.
          pushLobby(roomId);
          pushBattle(roomId, "battle:start");
        } else {
          pushLobby(roomId);
        }
      } catch (error) {
        ack(toAck(error));
      }
    });

    /* --------------------------------------------------------- battle */

    socket.on("battle:move", (payload = {}, ack = () => {}) => {
      try {
        const { roomId, side } = seatOf(socket);
        manager.applyMove(roomId, side, payload.index);
        ack(ok());
        pushBattle(roomId);
      } catch (error) {
        ack(toAck(error));
      }
    });

    socket.on("battle:switch", (payload = {}, ack = () => {}) => {
      try {
        const { roomId, side } = seatOf(socket);
        manager.applySwitch(roomId, side, payload.index);
        ack(ok());
        pushBattle(roomId);
      } catch (error) {
        ack(toAck(error));
      }
    });

    /* --------------------------------------------------- disconnection */

    socket.on("disconnect", () => {
      const { roomId, side } = socket.data;
      if (roomId == null || side == null) return;

      const key = `${roomId}:${side}`;
      if (bindings.get(key) === socket) bindings.delete(key);

      // A newer connection already took the seat - this one is stale and
      // must not start the abandonment clock.
      manager.markDisconnected(roomId, side, socket.id);
      pushLobby(roomId);
    });
  });

  return { manager, bindings };
}

module.exports = attachSocket;
