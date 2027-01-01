import { MAX_HP, prettify } from "./parts";
import useTilt from "../micro/useTilt";

/* --------------------------------------------------------- generic card */

// The card used everywhere a pokemon is listed: the picker grid and any
// other roster view.
export function PokemonCard({ pokemon, taken = false, disabled = false, onSelect }) {
  const tilt = useTilt();

  return (
    <button
      key={pokemon.id}
      type="button"
      className="picker-card"
      disabled={disabled || taken}
      onClick={() => onSelect(pokemon.id)}
      {...tilt}
    >
      <img src={pokemon.sprite} alt="" loading="lazy" />
      <span className="pokemon-id">#{pokemon.id}</span>
      <span className="picker-name">{prettify(pokemon.name)}</span>
      {taken && <span className="picker-taken">on team</span>}
    </button>
  );
}

/* -------------------------------------------------------- battle bench */

function BenchCard({ pokemon, hp, isActive, canSwitch, onSwitch, side }) {
  const fainted = hp <= 0;
  const label = isActive ? "active" : fainted ? "fainted" : "at rest";

  return (
    <button
      type="button"
      className={`bench-card bench-${side}${isActive ? " is-active" : ""}`}
      disabled={!canSwitch}
      onClick={onSwitch}
      title={canSwitch ? `Switch to ${pokemon.name}` : pokemon.name}
    >
      <img src={pokemon.sprite} alt="" loading="lazy" />
      <span className="bench-name">{prettify(pokemon.name)}</span>
      <span className={`bench-state${isActive ? " on" : ""}`}>{label}</span>
      {canSwitch && <span className="bench-cta">switch</span>}
    </button>
  );
}

// hp is a { pokemonId: currentHp } map so a benched (or fainted) member
// still shows the right state.
export function TeamRow({ team, activeIndex, side, canSwitch, onSwitch, hp = {} }) {
  return (
    <div className={`bench-row bench-row-${side}`}>
      {team.map((pokemon, index) => {
        // No entry yet means nobody has been hit - treat it as full HP.
        const current = hp[pokemon.id] ?? MAX_HP;

        return (
          <BenchCard
            key={pokemon.id}
            pokemon={pokemon}
            hp={current}
            side={side}
            isActive={index === activeIndex}
            canSwitch={canSwitch && index !== activeIndex && current > 0}
            onSwitch={() => onSwitch(index)}
          />
        );
      })}
    </div>
  );
}
