const STAT_NAME_TO_KEY = {
  hp: "hp",
  attack: "attack",
  defense: "defense",
  "special-attack": "specialAttack",
  "special-defense": "specialDefense",
  speed: "speed",
};

// Weights from the plan:
// baseScore = hp*.20 + attack*.20 + defense*.15 + specialAttack*.20 + specialDefense*.15 + speed*.10
const BASE_SCORE_WEIGHTS = {
  hp: 0.2,
  attack: 0.2,
  defense: 0.15,
  specialAttack: 0.2,
  specialDefense: 0.15,
  speed: 0.1,
};

const EMPTY_STATS = {
  hp: 0,
  attack: 0,
  defense: 0,
  specialAttack: 0,
  specialDefense: 0,
  speed: 0,
};

const extractStats = (rawStats = []) => {
  const stats = { ...EMPTY_STATS };

  rawStats.forEach(({ stat, base_stat }) => {
    const key = STAT_NAME_TO_KEY[stat.name];
    if (key) stats[key] = base_stat;
  });

  return stats;
};

const calculateBaseScore = (stats) => {
  const score = Object.entries(BASE_SCORE_WEIGHTS).reduce(
    (total, [key, weight]) => total + (stats[key] || 0) * weight,
    0,
  );

  return Math.round(score * 100) / 100;
};

const idFromUrl = (url) => {
  const match = /\/move\/(\d+)\/?$/.exec(url || "");
  return match ? Number(match[1]) : null;
};

// Every move the species can learn, in the order PokeAPI lists them.
const extractMoves = (rawMoves = []) =>
  rawMoves
    .map(({ move }) => ({ id: idFromUrl(move.url), name: move.name }))
    .filter((move) => Number.isFinite(move.id));

const getSprite = (sprites = {}) =>
  sprites.other?.["official-artwork"]?.front_default ||
  sprites.other?.home?.front_default ||
  sprites.front_default ||
  null;

const toPokemon = (raw) => {
  const stats = extractStats(raw.stats);

  return {
    id: raw.id,
    name: raw.name,
    height: raw.height,
    weight: raw.weight,
    sprite: getSprite(raw.sprites),
    types: raw.types
      .map(({ slot, type }) => ({ slot, name: type.name }))
      .sort((a, b) => a.slot - b.slot),
    stats,
    baseScore: calculateBaseScore(stats),
    availableMoves: extractMoves(raw.moves),
  };
};

module.exports = {
  toPokemon,
  extractStats,
  calculateBaseScore,
  extractMoves,
  BASE_SCORE_WEIGHTS,
};
