const express = require("express");

const { sameSiteGuard } = require("./security");

const {
  getPokemon,
  getAllPokemonList,
  findPokemonById,
} = require("./pokemon.controller");

const { MAX_MOVES, TACKLE } = require("./move-set");

const {
  CHOICE_COOKIE,
  THIRTY_DAYS,
  readSelectedMoveIds,
  writeMoveSelections,
  readMoveSelections,
  getChosenPokemon,
} = require("./cookies");

const router = express.Router();

const notFound = (res, message) => res.status(404).json({ message });

// GET /api/pokemon?q=char -> the whole roster (the client filters it).
router.get("/pokemon", async (_req, res, next) => {
  try {
    const { pokemons, count } = await getAllPokemonList();
    res.json({ count, pokemons });
  } catch (error) {
    next(error);
  }
});

// GET /api/pokemon/6 -> stats, types, base score, moves and the active move set.
router.get("/pokemon/:id", async (req, res, next) => {
  try {
    const pokemon = await getPokemon(
      req.params.id,
      readSelectedMoveIds(req, req.params.id),
    );

    res.json({
      pokemon,
      maxMoves: MAX_MOVES,
      tackle: TACKLE,
    });
  } catch (error) {
    if (error.response?.status === 404) {
      return notFound(res, `No pokemon found for "${req.params.id}"`);
    }
    next(error);
  }
});

// GET /api/me -> the pokemon the player is playing with, move set included.
router.get("/me", async (req, res, next) => {
  try {
    const chosen = await getChosenPokemon(req);
    if (!chosen) return res.json({ pokemon: null });

    const pokemon = await getPokemon(chosen.id, readSelectedMoveIds(req, chosen.id));

    res.json({ pokemon });
  } catch (error) {
    next(error);
  }
});

// POST /api/choose { id } -> remember who the player is playing with.
router.post("/choose", sameSiteGuard, async (req, res, next) => {
  try {
    const pokemon = await findPokemonById(req.body?.id);
    if (!pokemon) return notFound(res, `No pokemon found for "${req.body?.id}"`);

    res.cookie(CHOICE_COOKIE, String(pokemon.id), { maxAge: THIRTY_DAYS });
    res.json({ ok: true, id: pokemon.id, name: pokemon.name });
  } catch (error) {
    next(error);
  }
});

// POST /api/choose-moves { pokemon, moves } -> at most MAX_MOVES, order matters.
router.post("/choose-moves", sameSiteGuard, async (req, res, next) => {
  try {
    const { pokemon: pokemonId, moves } = req.body || {};

    const rosterEntry = await findPokemonById(pokemonId);
    if (!rosterEntry) return notFound(res, `No pokemon found for "${pokemonId}"`);

    const { availableMoves } = await getPokemon(rosterEntry.id, null);
    const validIds = new Set(availableMoves.map((move) => move.id));

    const picked = (Array.isArray(moves) ? moves : [])
      .map((value) => Number(value))
      .filter((id) => validIds.has(id));

    const selections = readMoveSelections(req) || {};
    selections[rosterEntry.id] = [...new Set(picked)].slice(0, MAX_MOVES);
    writeMoveSelections(res, selections);

    const pokemon = await getPokemon(rosterEntry.id, selections[rosterEntry.id]);

    res.json({ ok: true, pokemon });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
