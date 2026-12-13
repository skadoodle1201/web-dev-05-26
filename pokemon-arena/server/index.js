import express from "express";
import cors from "cors";
import { Server } from "socket.io";
import { createServer } from "node:http";
import { selectRandomPokemon } from "./lib/pokemon/index.js";
import { attackPokemon, createMatch, setActivePokemon } from "./battle.js";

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
  socket.on("join-room", ({ roomName, match }) => {
    socket.join(roomName);
    console.log(`Socket ${socket.id} joined room ${roomName}`);

    socket.to(roomName).emit("notification", {
      match,
    });
  });

  socket.on("active", ({ user, pokemon, matchId }) => {
    const match = setActivePokemon(matchId, {
      playerId: user,
      pokemon: pokemon,
    });
    io.to(matchId).emit("team-update-active", {
      match,
      actionBy: user,
    });
  });
  socket.on("attack", ({ user, pokemon, matchId, move }) => {
    const { match, status, winner } = attackPokemon(matchId, {
      playerId: user,
      pokemon: pokemon,
      move,
    });
    if (status === "ENDED") {
      io.to(matchId).emit("ENDED", {
        match,
        actionBy: user,
        winner,
      });
    } else {
      io.to(matchId).emit("team-update-attack", {
        match,
        actionBy: user,
      });
    }
  });
});
