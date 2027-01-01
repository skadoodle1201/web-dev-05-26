require("dotenv").config();

const http = require("http");
const express = require("express");
const { Server } = require("socket.io");

const apiRouter = require("./api");

const {
  getPokemon,
  getAllPokemonList,
  findPokemonById,
} = require("./pokemon.controller");

const {
  CHOICE_COOKIE,
  cookieOptions,
  readSelectedMoveIds,
  readMoveSelections,
  writeMoveSelections,
  getChosenPokemon,
} = require("./cookies");

const { MAX_MOVES, TACKLE, statsForIndex } = require("./move-set");

// The room / battle socket layer - owns every WebSocket the app speaks.
const attachSocket = require("./server/socket");

const { securityHeaders, createTracker, rateLimit, sameSiteGuard } = require("./security");

const app = express();

app.set("view engine", "ejs");

// Behind a proxy (Vercel) req.ip and req.secure are only right when Express
// trusts the first proxy hop - needed for rate limiting and HSTS.
if (process.env.TRUST_PROXY) app.set("trust proxy", 1);

// Do not advertise the framework.
app.disable("x-powered-by");

// Hardened response headers on every route (CSP, nosniff, framing, ...).
app.use(securityHeaders);

// Two tiers: a generous floor for everything (page loads pull a handful of
// assets) and a tighter one for /api, which proxies PokeAPI and must not be
// usable as a free upstream-relay.
const floorLimit = rateLimit(
  createTracker({ windowMs: 60_000, max: 600 }),
  { message: "Too many requests, slow down." },
);
const apiLimit = rateLimit(
  createTracker({ windowMs: 60_000, max: 120 }),
  { message: "Too many API requests, slow down." },
);

app.use(floorLimit);

app.use(express.json({ limit: "32kb" }));

// The React build is what "/" serves; public/ keeps the legacy styles for
// the server rendered views.
app.use(express.static("public"));
app.use(express.static("dist"));

// ---------------------------------------------------------------------------
// JSON API - consumed by the React app (src/App.jsx)
// ---------------------------------------------------------------------------
app.use("/api", apiLimit, apiRouter);

// ---------------------------------------------------------------------------
// Server rendered views
// ---------------------------------------------------------------------------
app.get("/", (_req, res) => {
  res.redirect("/pokemon");
});

// Pick (or clear) the pokemon the player wants to play with.
// sameSiteGuard: this route mutates cookies, so a cross-site link must not
// be able to trigger it with the victim's ambient credentials.
app.get("/choose", sameSiteGuard, async (req, res) => {
  const { id, clear } = req.query;

  if (clear !== undefined) {
    res.clearCookie(CHOICE_COOKIE);
    return res.redirect("/pokemon");
  }

  const pokemon = await findPokemonById(id);
  if (!pokemon) {
    return res.status(404).render("error", {
      message: `No pokemon found for "${id}"`,
    });
  }

  res.cookie(CHOICE_COOKIE, String(pokemon.id), cookieOptions());
  return res.redirect(`/pokemon?id=${pokemon.id}`);
});

// Pick the moves (max 3) for a pokemon. Order matters: the slot a move lands
// in decides its power and accuracy. Fewer than 3 -> Tackle fills slot 0.
app.get("/choose-moves", sameSiteGuard, async (req, res) => {
  const { pokemon: pokemonId, moves, clear } = req.query;

  const rosterEntry = await findPokemonById(pokemonId);
  if (!rosterEntry) {
    return res.status(404).render("error", {
      message: `No pokemon found for "${pokemonId}"`,
    });
  }

  const selections = readMoveSelections(req) || {};

  if (clear !== undefined) {
    delete selections[rosterEntry.id];
  } else {
    const { availableMoves } = await getPokemon(rosterEntry.id, null);
    const validIds = new Set(availableMoves.map((move) => move.id));

    const picked = String(moves || "")
      .split(",")
      .map((value) => Number(value.trim()))
      .filter((id) => validIds.has(id));

    selections[rosterEntry.id] = [...new Set(picked)].slice(0, MAX_MOVES);
  }

  writeMoveSelections(res, selections);

  return res.redirect(`/pokemon?id=${rosterEntry.id}`);
});

// 1. List Pokemons -> GET /pokemon
//    One Pokemon  -> GET /pokemon?id=<pokemon_id>
app.get("/pokemon", async (req, res) => {
  try {
    const { id } = req.query;
    const chosen = await getChosenPokemon(req);

    if (id) {
      const pokemon = await getPokemon(id, readSelectedMoveIds(req, id));

      return res.render("pokemon-detail", {
        pokemon,
        chosen,
        maxMoves: MAX_MOVES,
        statsForIndex,
        tackle: TACKLE,
      });
    }

    const { pokemons, count } = await getAllPokemonList();

    return res.render("pokemon", { pokemons, count, chosen });
  } catch (error) {
    const status = error.response?.status === 404 ? 404 : 500;
    const message =
      status === 404
        ? `No pokemon found for "${req.query.id}"`
        : "Failed loading pokemons";

    console.log("Failed Getting Pokemon", error.message);

    return res.status(status).render("error", { message });
  }
});

// eslint-disable-next-line no-unused-vars
app.use((error, _req, res, _next) => {
  const status = error.response?.status === 404 ? 404 : 500;
  // Never echo the upstream URL or request details back to the client -
  // that is internal topology, not user-facing information. In development
  // the message goes to the console only; production logs stay generic too.
  const message = status === 404 ? "Not found." : "Something went wrong";

  if (process.env.NODE_ENV === "production") {
    console.error(`[${status}] ${error.message}`);
  } else {
    console.error("Request failed", error.message);
  }

  res.status(status).json({ message });
});

const PORT = process.env.PORT || 3000;

// Socket.IO hangs off the raw http server, not the Express app, so the same
// port serves the build, the JSON API and the realtime rooms.
const server = http.createServer(app);

/* ---------------------------------------------------------- socket CORS */

// The page is served from this same origin, so browser handshakes normally
// carry an Origin equal to our own host. Anything else must be explicitly
// allowed: ALLOWED_ORIGINS (comma separated) plus the DOMAIN env var.
// No Origin header (curl, native clients, server-side) is allowed through -
// CORS is a browser mechanism and cannot apply there.
const extraOrigins = new Set(
  [
    ...(process.env.ALLOWED_ORIGINS || "").split(","),
    process.env.DOMAIN || "",
  ]
    .map((value) => value.trim().replace(/\/+$/, ""))
    .filter(Boolean),
);

const socketOriginAllowed = (origin, handshake) => {
  if (!origin) return true;
  if (extraOrigins.has(origin)) return true;

  try {
    const fromOrigin = new URL(origin);

    // Same host, any scheme/port: covers LAN play (http://192.168.x.x:3000
    // served and consumed on the same box) without hardcoding addresses.
    const host = String(handshake.headers.host || "");
    if (fromOrigin.host === host) return true;

    // Loopback origins are always fine: a remote attacker's page can never
    // be served from localhost. This is also how the Vite dev server reaches
    // us (Origin localhost:5173 -> proxied handshake Host localhost:3000).
    if (["localhost", "127.0.0.1", "[::1]"].includes(fromOrigin.hostname)) {
      return true;
    }
  } catch {
    return false;
  }

  return false;
};

const io = new Server(server, {
  // Enforcement happens in the io.use() gate below (it also has the
  // handshake headers); cors here only negotiates the actual response
  // headers for requests that gate allows.
  cors: {
    origin: (origin, callback) => callback(null, true),
    methods: ["GET", "POST"],
  },
  maxHttpBufferSize: 256 * 1024,
});

// Per-IP connection limiter so nobody can open thousands of sockets and
// exhaust the room manager. Generous enough for real players + reconnects.
const socketConnects = createTracker({ windowMs: 60_000, max: 60 });

io.use((socket, next) => {
  const origin = socket.handshake.headers.origin;

  if (!socketOriginAllowed(origin, socket.handshake)) {
    return next(new Error("Origin not allowed."));
  }

  const ip = socket.handshake.address || "unknown";
  const { allowed, retryAfterMs } = socketConnects.check(ip);
  if (!allowed) {
    return next(
      new Error(`Too many connections, retry in ${Math.ceil(retryAfterMs / 1000)}s.`),
    );
  }

  return next();
});

attachSocket(io);

server.listen(PORT, () => {
  console.log(`API     http://localhost:${PORT}/api`);
  console.log(`Views   http://localhost:${PORT}/pokemon`);
  console.log(`Socket  http://localhost:${PORT}/socket.io`);
});
