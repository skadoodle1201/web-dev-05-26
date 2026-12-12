import { selectRandomPokemon } from "./lib/pokemon/index.js";
import { v4 as uuidv4 } from "uuid";

const matchState = {};
const matchPendingState = {};

//p1, p2 will be unique id's generated when user wants to play
export const createMatch = async (p) => {
  let pendingMatch = null;

  for (const matchPending in matchPendingState) {
    pendingMatch = {
      matchId: matchPending,
      match: matchPendingState[matchPending],
    };
    delete matchPendingState[matchPending];
    break;
  }

  if (pendingMatch) {
    const playerBTeam = await selectRandomPokemon();
    const match = pendingMatch.match;
    match[p] = {};
    match[p].team = playerBTeam;
    match.players.push(p);
    match.turn = p;
    matchState[pendingMatch.matchId] = match;

    return {
      matchId: pendingMatch.matchId,
      match: match,
    };
  } else {
    const match = {
      [p]: {},
      players: [],
    };
    //player a team selection
    const playerATeam = await selectRandomPokemon();
    match[p].team = playerATeam;

    const matchId = uuidv4();
    match.matchId = matchId;
    match.players.push(p);
    matchPendingState[matchId] = match;

    return {
      matchId,
      match,
    };
  }
};

// passes the turn to the other player and returns the new turn's player id
export const switchTurn = (matchId) => {
  const match = matchState[matchId];
  if (!match) {
    throw new Error("No match found");
  }

  const [p1, p2] = match.players;
  match.turn = match.turn === p1 ? p2 : p1;
  return match.turn;
};

export const setActivePokemon = (matchId, { playerId, pokemon }) => {
  const match = matchState[matchId];
  if (!match) {
    throw new Error("No match found");
  }

  if (match.turn != playerId) {
    throw new Error("Invalid Turn");
  }

  const playerTeam = match[playerId].team;
  if (!playerTeam) {
    throw new Error("No Team Found");
  }

  const pokemonId = pokemon.id;

  for (const pokemon in playerTeam) {
    if (playerTeam[pokemon].active && playerTeam[pokemon].hp != 0) {
      throw new Error("You Can't Switch");
    } else {
      playerTeam[pokemon].active = false;
    }
  }

  if (playerTeam[pokemonId] && playerTeam[pokemonId].hp > 0)
    playerTeam[pokemonId].active = true;
  else throw new Error("You Can't Switch active hp lower then 0");

  match[playerId].team = playerTeam;
  matchState[matchId] = match;
  switchTurn(matchId);
  return matchState[matchId];
};
