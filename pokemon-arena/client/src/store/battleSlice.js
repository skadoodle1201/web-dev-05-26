import { createSlice } from "@reduxjs/toolkit";

const battleSlice = createSlice({
  name: "battle",
  initialState: {
    current: {},
    opponent: {},
  },
  reducers: {
    setActive: (state, props) => {
      const payload = props.payload;
      const { user, pokemon } = payload;
      state[user].pokemon = pokemon;
      console.log(user, pokemon.name);
    },
  },
});

export const { setActive } = battleSlice.actions;
export default battleSlice.reducer;
