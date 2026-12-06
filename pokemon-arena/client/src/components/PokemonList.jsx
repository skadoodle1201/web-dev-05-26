import PokemonCard from "./PokemonCard";
import { useDispatch, useSelector } from "react-redux";
import { attack, setActive } from "../store/battleSlice";

const PokemonList = ({ user }) => {
  const dispatch = useDispatch();

  const pokemonList = useSelector((state) => {
    if (state?.battle?.match?.[user]?.team)
      return Object.values(state?.battle?.match[user].team);
  });

  const activePokemon = pokemonList.filter((p) => {
    return p.active === true;
  });
  const setCurrentPokemon = (pokemon) => {
    dispatch(setActive({ user, pokemon }));
  };
  const attackOpponent = (move) => {
    dispatch(attack({ user, move }));
  };

  return (
    <section className={`pokemon-list pokemon-list--${user}`}>
      <h2 className="pokemon-list__title">{user}</h2>
      <div className="pokemon-list__cards">
        {pokemonList &&
          pokemonList.map((pokemon, idx) => {
            return (
              <PokemonCard
                key={pokemon.name ?? idx}
                pokemon={pokemon}
                setActive={setCurrentPokemon}
              />
            );
          })}
      </div>
      {activePokemon && (
        <div className="pokemon-list__active">
          <PokemonCard
            key={activePokemon.name}
            pokemon={activePokemon}
            attackOpponent={attackOpponent}
          />
        </div>
      )}
    </section>
  );
};

export default PokemonList;
