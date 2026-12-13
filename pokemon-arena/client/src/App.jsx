import { useState } from "react";
import "./App.css";
import PokemonList from "./components/PokemonList";
import { constants } from "./constants";
import { useDispatch, useSelector } from "react-redux";
import { setActive, setAttack, setMatch } from "./store/battleSlice";
import { socket } from "./socket";
import ResultModal from "./components/ResultModal";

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
  const matchId = useSelector((state) => state.battle.matchId);
  const current = useSelector((state) => state.battle.current);
  const opponent = useSelector((state) => state.battle.opponent);

  const joinMatch = async () => {
    if (!user) {
      return;
    }
    const { match, matchId } = await fetchMatchDetails(user);

    socket.emit("join-room", { roomName: matchId, match });
    socket.on("notification", ({ match }) => {
      dispatch(
        setMatch({
          matchId,
          match,
          user,
        }),
      );
    });
    dispatch(
      setMatch({
        matchId,
        match,
        user,
      }),
    );

    socket.on("team-update-active", ({ match, actionBy }) => {
      dispatch(
        setActive({
          match,
          actionBy,
          currentUser: user,
        }),
      );
    });

    socket.on("team-update-attack", ({ match, actionBy }) => {
      dispatch(
        setAttack({
          match,
          actionBy,
          currentUser: user,
        }),
      );
    });

    socket.on("ENDED", ({ match, actionBy, winner }) => {
      dispatch(
        setAttack({
          match,
          actionBy,
          currentUser: user,
          winner,
          status: "ENDED",
        }),
      );
    });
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

      {matchId && (
        <>
          {current && <PokemonList view="current" />}
          <div className="arena-vs">VS</div>
          {opponent && <PokemonList view="opponent" />}
        </>
      )}
      <ResultModal />
    </div>
  );
}

export default App;
