const service = require("./pokemon.service");
const { toPokemon } = require("./pokemon.mapper");
const { buildMoveSet, DEFAULT_IDS, TACKLE } = require("./move-set");

const getPokemonListPage = async (offset, limit) => {
  const page = await service.getPokemonListPage(offset, limit);

  const pokemons = page.results
    .filter(({ raw }) => raw)
    .map(({ raw }) => toPokemon(raw));

  return {
    pokemons,
    count: page.count,
    offset,
    limit,
    nextOffset: offset + limit < page.count ? offset + limit : null,
    previousOffset: offset > 0 ? Math.max(offset - limit, 0) : null,
  };
};

// selectedMoveIds === null  -> player never picked, fall back to the first 3
// selectedMoveIds === []    -> player cleared them, so Tackle is all they get
const getPokemon = async (idOrName, selectedMoveIds = null) => {
  const raw = await service.getPokemon(idOrName);
  const pokemon = toPokemon(raw);

  const pickedIds =
    selectedMoveIds === null ? DEFAULT_IDS(pokemon.availableMoves) : selectedMoveIds;

  const moveSet = buildMoveSet(pickedIds, pokemon.availableMoves);

  return {
    ...pokemon,
    moveSet,
    // Exactly what the checkboxes should show back, Tackle excluded.
    pickedIds: moveSet
      .filter((move) => move.id !== TACKLE.id)
      .map((move) => move.id),
  };
};

// Everything from the roster cache, no per-pokemon API calls.
const getAllPokemonList = async () => {
  const all = await service.getAllPokemon();

  return {
    count: all.length,
    pokemons: all.map((pokemon) => ({
      ...pokemon,
      sprite: service.spriteUrlFor(pokemon.id),
    })),
  };
};

const findPokemonById = async (id) => {
  const all = await service.getAllPokemon();
  return all.find((pokemon) => pokemon.id === Number(id)) || null;
};

module.exports = {
  getPokemonListPage,
  getPokemon,
  getAllPokemonList,
  findPokemonById,
};
