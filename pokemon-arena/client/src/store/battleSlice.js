import { createSlice } from "@reduxjs/toolkit";

export const whoIsOpponent = (match, user) => {
  if (!match && match.players) {
    return null;
  }

  const [p1, p2] = match.players;
  const opponent = user === p1 ? p2 : p1;
  return opponent;
};

const battleSlice = createSlice({
  name: "battle",
  initialState: {
    matchId: "",
    current: null,
    opponent: null,
    turn: null,
  },
  reducers: {
    setMatch: (state, { payload }) => {
      const match = payload.match;
      state.matchId = payload.matchId;
      state.turn = match.turn;
      const currentUser = payload.user;
      state.current = {
        team: match[currentUser].team,
        name: currentUser,
      };
      const opponentName = whoIsOpponent(match, currentUser);
      if (opponentName) {
        state.opponent = {
          team: match[opponentName].team,
          name: opponentName,
        };
      }
    },
    setActive: (state, { payload }) => {
      const { match, actionBy, currentUser } = payload;
      state.turn = match.turn;

      const selectedPokemon = Object.values(match[actionBy].team).filter(
        (pokemon) => {
          return pokemon.active === true;
        },
      );
      if (currentUser === actionBy) {
        state.current.team = match[actionBy].team;
        state.current.pokemon = selectedPokemon;
      } else {
        state.opponent.team = match[actionBy].team;
        state.opponent.pokemon = selectedPokemon;
      }
    },

    // attack: (state, { payload }) => {
    //   const { user, move } = payload;
    //   console.log(user, move);
    //   const effectedUser = user === "current" ? "opponent" : "current";
    //   state[effectedUser].pokemon.hp -= move.power;
    // },
  },
});

export const { setMatch, setActive } = battleSlice.actions;
export default battleSlice.reducer;
