const axios = require("axios");

const POKEMON_API = process.env.POKEAPI;

const MAX_CONCURRENT_REQUESTS = 8;

const getPokemonList = async (offset, limit) => {
  const response = await axios.get(`${POKEMON_API}/pokemon`, {
    params: { offset, limit },
  });

  return response.data;
};

// PokeAPI ids are numbers (25) or kebab-case names (mr-mime, ho-oh).
// Reject anything else BEFORE it is concatenated into an upstream URL, so
// path traversal (../), query/fragment injection (?, #) or protocol tricks
// can never steer the server-side request anywhere unexpected.
const VALID_POKEMON_KEY = /^(?:\d{1,7}|[a-z0-9][a-z0-9-]{0,40})$/i;

const getPokemon = async (idOrName) => {
  const key = String(idOrName ?? "");

  if (!VALID_POKEMON_KEY.test(key)) {
    const error = new Error(`Rejected invalid pokemon key: ${key.slice(0, 40)}`);
    // Shape it like an axios 404 so every existing caller's catch block
    // (status === 404 -> user-facing "not found", else 500) keeps working.
    error.response = { status: 404 };
    throw error;
  }

  const response = await axios.get(`${POKEMON_API}/pokemon/${key}`);
  return response.data;
};

const idFromUrl = (url) => {
  const match = /\/pokemon\/(\d+)\/?$/.exec(url || "");
  return match ? Number(match[1]) : null;
};

// The whole roster comes back from a single request, so we cache it for the
// lifetime of the process instead of refetching it on every page load.
let allPokemonCache = null;

const getAllPokemon = async () => {
  if (allPokemonCache) return allPokemonCache;

  const list = await getPokemonList(0, 2000);

  allPokemonCache = list.results
    .map(({ name, url }) => ({ id: idFromUrl(url), name }))
    .filter((pokemon) => Number.isFinite(pokemon.id))
    .sort((a, b) => a.id - b.id);

  return allPokemonCache;
};

const SPRITE_URL = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon";

const spriteUrlFor = (id) => `${SPRITE_URL}/${id}.png`;

// PokeAPI has no "give me everything" endpoint, so we fan out one request
// per pokemon and cap the concurrency so we do not hammer the API.
const mapWithConcurrency = async (items, fn, limit = MAX_CONCURRENT_REQUESTS) => {
  const results = new Array(items.length);
  let cursor = 0;

  const worker = async () => {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await fn(items[index], index);
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => worker()),
  );

  return results;
};

const getPokemonListPage = async (offset, limit) => {
  const list = await getPokemonList(offset, limit);

  const pokemons = await mapWithConcurrency(list.results, async ({ name, url }) => {
    try {
      const raw = await getPokemon(name);
      return { url, raw };
    } catch (error) {
      console.log(`Failed loading pokemon "${name}"`, error.message);
      return { url, raw: null };
    }
  });

  return {
    count: list.count,
    results: pokemons,
  };
};

module.exports = {
  getPokemonList,
  getPokemon,
  getPokemonListPage,
  getAllPokemon,
  spriteUrlFor,
};
