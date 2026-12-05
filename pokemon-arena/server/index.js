import express from "express";
import cors from "cors";
import { Server } from "socket.io";
import { createServer } from "node:http";
import { selectRandomPokemon } from "./lib/pokemon/index.js";

const app = express();

app.use(cors()); //allows all the origins by default

app.use(express.json());

app.get("/pokemon", async (req, res) => {
  const pokemonSelection = await selectRandomPokemon();
  res.json({
    pokemonList: Object.values(pokemonSelection),
  });
});

const httpServer = createServer(app);
const io = new Server(httpServer);

httpServer.listen(3000, () => {
  console.log("listening on port 3000");
});
