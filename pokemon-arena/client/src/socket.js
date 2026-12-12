import { io } from "socket.io-client";
import { constants } from "./constants";
const socket = io(constants.baseUrl);

const userAction = async (user, action) => {
  console.log("herher");
  socket.emit(action.type, {
    pokemon: action.pokemonDetails,
    user,
    matchId: action.matchId,
  });
};
export { socket, userAction };
