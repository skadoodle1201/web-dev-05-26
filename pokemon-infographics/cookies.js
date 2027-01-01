const { findPokemonById } = require("./pokemon.controller");

const CHOICE_COOKIE = "my_pokemon";
const MOVES_COOKIE = "my_moves";
const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;

// Shared flags for every cookie this app writes:
// - httpOnly: no script can read them (nothing in the client does).
// - sameSite=lax: cookies are not sent on cross-site sub-requests, which
//   closes the bulk of CSRF; the Sec-Fetch-Site guard covers top-level
//   navigations too.
// - secure: only once the site actually runs behind https (Vercel/custom
//   domain); sending Secure over plain http localhost would break dev.
const cookieOptions = () => ({
  maxAge: THIRTY_DAYS,
  httpOnly: true,
  sameSite: "lax",
  secure: String(process.env.DOMAIN || "").startsWith("https://"),
});

const readCookie = (req, name) => {
  const header = req.headers.cookie;
  if (!header) return null;

  for (const part of header.split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return decodeURIComponent(value.join("="));
  }

  return null;
};

// { "6": [5, 7, 9], "25": [...] } - the moves picked for each pokemon.
const readMoveSelections = (req) => {
  const raw = readCookie(req, MOVES_COOKIE);
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
};

const writeMoveSelections = (res, selections) => {
  res.cookie(MOVES_COOKIE, JSON.stringify(selections), cookieOptions());
};

// null  -> the player has never picked, so the caller applies its default
// []    -> the player cleared their picks, so Tackle is all they get
const readSelectedMoveIds = (req, pokemonId) => {
  const selections = readMoveSelections(req);
  if (!selections) return null;

  const key = String(pokemonId);
  return Object.prototype.hasOwnProperty.call(selections, key)
    ? selections[key]
    : null;
};

// Resolves the pokemon the player picked, if there is one.
const getChosenPokemon = async (req) => {
  const id = readCookie(req, CHOICE_COOKIE);
  if (!id) return null;

  try {
    return await findPokemonById(id);
  } catch {
    return null;
  }
};

module.exports = {
  CHOICE_COOKIE,
  MOVES_COOKIE,
  THIRTY_DAYS,
  cookieOptions,
  readCookie,
  readMoveSelections,
  writeMoveSelections,
  readSelectedMoveIds,
  getChosenPokemon,
};
