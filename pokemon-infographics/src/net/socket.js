/* ==========================================================================
   The one Socket.IO connection the app shares.

   Everything multiplayer funnels through here: the socket itself, the secret
   room token kept in sessionStorage (per tab, so two tabs are two players)
   and the display name kept in localStorage.
   ========================================================================== */

import { io } from "socket.io-client";

const SESSION_KEY = "mp.session";
const NAME_KEY = "mp.name";

let socket = null;

// Same origin in every environment - the Express server owns /socket.io in
// production and the Vite dev server proxies it.
export function getSocket() {
  if (socket) return socket;

  socket = io({
    autoConnect: false,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 400,
    reconnectionDelayMax: 5000,
    timeout: 8000,
  });

  return socket;
}

export function connectSocket() {
  const instance = getSocket();
  if (!instance.connected) instance.connect();
  return instance;
}

export function isSocketReady() {
  return Boolean(socket && socket.connected);
}

/* ------------------------------------------------------------- session */

export function readSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && parsed.roomId && parsed.token ? parsed : null;
  } catch {
    return null;
  }
}

export function writeSession(session) {
  try {
    if (session) sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else sessionStorage.removeItem(SESSION_KEY);
  } catch {
    /* private mode - the room simply will not survive a refresh */
  }
}

export function clearSession() {
  writeSession(null);
}

export function readName() {
  try {
    return localStorage.getItem(NAME_KEY) || "";
  } catch {
    return "";
  }
}

export function writeName(name) {
  try {
    localStorage.setItem(NAME_KEY, String(name || "").slice(0, 24));
  } catch {
    /* ignore */
  }
}

/* --------------------------------------------------------------- emit */

// Fire an event and wait for the server's answer. A dropped connection must
// never hang the UI, so every call carries its own timeout.
export function emit(event, payload = {}) {
  return new Promise((resolve) => {
    const instance = getSocket();

    const done = (error, response) => {
      if (error) {
        resolve({
          ok: false,
          error: "timeout",
          message: "The server did not answer - check your connection.",
        });
        return;
      }
      resolve(response || { ok: false, error: "empty", message: "No response." });
    };

    try {
      instance.timeout(6000).emit(event, payload, done);
    } catch {
      done(new Error("socket unavailable"));
    }
  });
}

/* ---------------------------------------------------------------- misc */

export function inviteUrlFor(roomId) {
  const { origin, pathname } = window.location;
  return `${origin}${pathname}?room=${encodeURIComponent(roomId)}`;
}

export function roomIdFromLocation() {
  try {
    const value = new URLSearchParams(window.location.search).get("room");
    return value ? value.trim().toUpperCase() : null;
  } catch {
    return null;
  }
}
