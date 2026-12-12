import { useMemo } from "react";
import PokemonCard from "./PokemonCard";
import { useSelector } from "react-redux";
import { userAction } from "../socket";
// import { attack, setActive } from "../store/battleSlice";

const PokemonList = ({ view }) => {
  const side = useSelector((state) => state.battle[view]);
  const turn = useSelector((state) => state.battle.turn);
  const matchId = useSelector((state) => state.battle.matchId);

  const name = side?.name;
  const team = side?.team;

  const pokemonList = useMemo(() => (team ? Object.values(team) : []), [team]);
  const isMyTurn = turn === name;
  // The opponent's side is never playable by the viewer.
  const isDisabled = view === "opponent" || !isMyTurn;
  const [activePokemon] = pokemonList.filter((p) => {
    return p.active === true;
  });

  console.log(activePokemon);
  // const setCurrentPokemon = (pokemon) => {
  //   dispatch(setActive({ user, pokemon }));
  // };
  // const attackOpponent = (move) => {
  //   dispatch(attack({ user, move }));
  // };

  return (
    <section
      className={`pokemon-list pokemon-list--${view} ${
        isDisabled ? "pokemon-list--disabled" : ""
      } ${isMyTurn ? "pokemon-list--turn" : ""}`}
      aria-disabled={isDisabled}
    >
      <h2 className="pokemon-list__title">{name}</h2>
      <div className={`pokemon-list__cards`}>
        {pokemonList &&
          pokemonList.map((pokemon, idx) => {
            return (
              <PokemonCard
                key={pokemon.name ?? idx}
                pokemon={pokemon}
                setActive={() => {
                  userAction(name, {
                    type: "active",
                    pokemonDetails: pokemon,
                    matchId: matchId,
                  });
                }}
              />
            );
          })}
      </div>
      {activePokemon && (
        <div className="pokemon-list__active">
          <PokemonCard
            key={activePokemon.name}
            pokemon={activePokemon}
            attackOpponent={() => {}}
          />
        </div>
      )}
    </section>
  );
};

export default PokemonList;
