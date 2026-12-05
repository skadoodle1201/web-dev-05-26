const PokemonCard = ({ pokemon }) => {
  console.log(pokemon.sprites);
  return (
    <div>
      <img src={pokemon.sprites.front_shiny} />
      <h3>{pokemon.name}</h3>
    </div>
  );
};

export default PokemonCard;
