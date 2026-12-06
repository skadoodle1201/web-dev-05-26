import { useEffect, useState } from "react";
import "./App.css";
import PokemonList from "./components/PokemonList";
import { constants } from "./constants";
import { useDispatch } from "react-redux";
import { setMatch } from "./store/battleSlice";
import { socket } from "./socket";

const fetchMatchDetails = async (p) => {
  const responseData = await fetch(`${constants.baseUrl}/play/?id=${p}`);
  const response = await responseData.json();
  const matchId = response.matchId;
  const match = response.match;
  return {
    matchId,
    match,
  };
};

function App() {
  const [user, setUser] = useState("");
  const dispatch = useDispatch();

  const joinMatch = async () => {
    if (!user) {
      return;
    }
    const { match, matchId } = await fetchMatchDetails(user);

    socket.emit("join-room", matchId);
    socket.on("user-joined", (message) => {
      console.log(message);
    });
    dispatch(
      setMatch({
        matchId,
        match,
      }),
    );
  };

  return (
    <div className="arena">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          joinMatch();
        }}
      >
        <input
          type="text"
          onChange={(e) => {
            setUser(e.target.value);
          }}
        />
        <button>Join Room</button>
      </form>

      {/* {user && (
        <>
          <PokemonList user={user} />
          <div className="arena-vs">VS</div>
          <PokemonList user={user === "p1" ? "p2" : "p1"} />
        </>
      )} */}
    </div>
  );
}

export default App;
