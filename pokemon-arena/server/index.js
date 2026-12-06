import express from "express";
import cors from "cors";
import { Server } from "socket.io";
import { createServer } from "node:http";
import { selectRandomPokemon } from "./lib/pokemon/index.js";
import { createMatch } from "./battle.js";

const app = express();

app.use(cors()); //allows all the origins by default

app.use(express.json());

app.get("/pokemon", async (req, res) => {
  const pokemonSelection = await selectRandomPokemon();
  res.json({
    pokemonList: Object.values(pokemonSelection),
  });
});

app.get("/play", async (req, res) => {
  const playerId = req.query.id;
  const { matchId, match } = await createMatch(playerId);
  return res.json({
    matchId,
    match,
  });
});

const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: "*", // Replace with your client's URL
    methods: ["GET", "POST"],
  },
});

httpServer.listen(3000, () => {
  console.log("listening on port 3000");
});

io.on("connection", (socket) => {
  // Listen for the client's request to join a room
  socket.on("join-room", (roomName) => {
    socket.join(roomName);
    console.log(`Socket ${socket.id} joined room ${roomName}`);

    // Send an event to everyone in the room (including the sender)
    io.to(roomName).emit("user-joined", `${socket.id} has joined the room.`);

    // OR send to everyone in the room EXCEPT the sender
    socket.to(roomName).emit("notification", "A new user joined.");
  });
});
