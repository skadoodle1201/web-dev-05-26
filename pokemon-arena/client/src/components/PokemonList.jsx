import { useEffect, useState } from "react";
import { constants } from "../constants";
import PokemonCard from "./PokemonCard";

const fetchPokemonList = async () => {
  const responseData = await fetch(`${constants.baseUrl}/pokemon`);
  const response = await responseData.json();
  const pokemonList = response.pokemonList;
  return pokemonList;
};
const PokemonList = () => {
  const [pokemonList, setPokemonList] = useState([]);

  useEffect(() => {
    const getPokemonList = async () => {
      const data = await fetchPokemonList();

      setPokemonList(data);
    };
    getPokemonList();
  }, []);
  return (
    <div>
      {pokemonList.map((pokemon) => {
        return <PokemonCard pokemon={pokemon} />;
      })}
    </div>
  );
};

export default PokemonList;
