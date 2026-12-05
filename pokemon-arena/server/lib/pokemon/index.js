import { getRandomPokemon } from "./pokemon-list.js";

const selectRandomPokemon = async (count = 3) => {
  let selectedPokemons = {};
  const pokemonCalls = [];
  for (let i = 0; i < count; i++) {
    pokemonCalls.push(getRandomPokemon());
  }

  const results = await Promise.allSettled(pokemonCalls);
  results.forEach((res) => {
    if (res.status == "fulfilled") {
      const response = res.value;
      selectedPokemons[response.id] = response.pokemon;
    }
  });
  if (selectedPokemons.size < count) {
    const afterDuplicate = selectRandomPokemon(
      count - Number(selectedPokemons.size),
    );
    selectedPokemons = { ...selectedPokemons, ...afterDuplicate };
  }
  return selectedPokemons;
};

export { selectRandomPokemon };
