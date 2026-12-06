import { createSlice } from "@reduxjs/toolkit";

const battleSlice = createSlice({
  name: "battle",
  initialState: {
    match: {},
    matchId: "",
  },
  reducers: {
    setMatch: (state, { payload }) => {
      state.match = payload.match;
      state.matchId = payload.matchId;
      console.log(payload.match, payload.matchId, "herere");
    },
    setActive: (state, props) => {
      const payload = props.payload;
      const { user, pokemon } = payload;
      state[user].pokemon = pokemon;
    },

    attack: (state, { payload }) => {
      const { user, move } = payload;
      console.log(user, move);
      const effectedUser = user === "current" ? "opponent" : "current";
      state[effectedUser].pokemon.hp -= move.power;
    },
  },
});

export const { setActive, attack, setMatch } = battleSlice.actions;
export default battleSlice.reducer;
