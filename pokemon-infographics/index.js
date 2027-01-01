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
  THIRTY_DAYS,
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

  res.cookie(CHOICE_COOKIE, String(pokemon.id), { maxAge: THIRTY_DAYS });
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
  const message =
    status === 404
      ? `No pokemon found for "${error.config?.url || ""}"`
      : "Something went wrong";

  console.log("Request failed", error.message);

  res.status(status).json({ message });
});

const PORT = process.env.PORT || 3000;

// Socket.IO hangs off the raw http server, not the Express app, so the same
// port serves the build, the JSON API and the realtime rooms.
const server = http.createServer(app);

const io = new Server(server, {
  // A friend joining from another device on the network connects straight to
  // this origin; the Vite dev server proxies /socket.io instead.
  cors: { origin: "*", methods: ["GET", "POST"] },
  maxHttpBufferSize: 256 * 1024,
});

attachSocket(io);

server.listen(PORT, () => {
  console.log(`API     http://localhost:${PORT}/api`);
  console.log(`Views   http://localhost:${PORT}/pokemon`);
  console.log(`Socket  http://localhost:${PORT}/socket.io`);
});
