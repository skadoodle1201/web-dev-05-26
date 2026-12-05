import { useEffect, useState } from "react";
import { constants } from "../constants";
import PokemonCard from "./PokemonCard";
import { useDispatch, useSelector } from "react-redux";
import { setActive } from "../store/battleSlice";

const fetchPokemonList = async () => {
  const responseData = await fetch(`${constants.baseUrl}/pokemon`);
  const response = await responseData.json();
  const pokemonList = response.pokemonList;
  return pokemonList;
};
const PokemonList = ({ user }) => {
  const [pokemonList, setPokemonList] = useState([]);
  const activePokemon = useSelector((state) => {
    return state?.battle[user]?.pokemon;
  });
  const dispatch = useDispatch();

  useEffect(() => {
    const getPokemonList = async () => {
      const data = await fetchPokemonList();
      setPokemonList(data);
    };
    getPokemonList();
  }, []);

  const setCurrentPokemon = (pokemon) => {
    dispatch(setActive({ user, pokemon }));
  };
  return (
    <section className={`pokemon-list pokemon-list--${user}`}>
      <h2 className="pokemon-list__title">
        {user === "current" ? "Your Team" : "Opponent"}
      </h2>
      <div className="pokemon-list__cards">
        {pokemonList.map((pokemon, idx) => {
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
          <PokemonCard key={activePokemon.name} pokemon={activePokemon} />
        </div>
      )}
    </section>
  );
};

export default PokemonList;
