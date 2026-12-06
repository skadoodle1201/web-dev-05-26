import { io } from "socket.io-client";
import { constants } from "./constants";
const socket = io(constants.baseUrl);

export { socket };
