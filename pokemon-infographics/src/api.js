const request = async (url, options = {}) => {
  const response = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });

  const body = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(body?.message || `Request failed (${response.status})`);
  }

  return body;
};

export const fetchRoster = () => request("/api/pokemon");

export const fetchPokemon = (id) => request(`/api/pokemon/${id}`);

// The pokemon the player chose, including its move set.
export const fetchMe = () => request("/api/me");

export const choosePokemon = (id) =>
  request("/api/choose", {
    method: "POST",
    body: JSON.stringify({ id }),
  });

export const chooseMoves = (pokemonId, moves) =>
  request("/api/choose-moves", {
    method: "POST",
    body: JSON.stringify({ pokemon: pokemonId, moves }),
  });
