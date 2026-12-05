const PokemonCard = ({ pokemon, setActive }) => {
  const moves = pokemon.moves;
  return (
    <div className="pokemon-card">
      <img
        className="pokemon-card__image"
        src={pokemon.image}
        alt={pokemon.name}
      />
      <h3 className="pokemon-card__name">{pokemon.name}</h3>
      <p className="pokemon-card__hp">HP {pokemon.hp}</p>
      <div className="pokemon-card__moves">
        {moves.map((move, idx) => {
          return (
            <button
              className="pokemon-card__move"
              key={idx}
              onClick={() => {
                console.log(move.power, move.accuracy);
              }}
            >
              {move.name}
            </button>
          );
        })}
      </div>
      {setActive && (
        <div className="pokemon-card__actions">
          <button
            className="pokemon-card__select"
            onClick={() => {
              setActive(pokemon);
            }}
          >
            Set Active
          </button>
        </div>
      )}
    </div>
  );
};

export default PokemonCard;
