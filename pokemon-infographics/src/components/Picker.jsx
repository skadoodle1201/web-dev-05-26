import PokemonList from "./PokemonList";

// Dialog shell around the searchable roster list.
export default function Picker({
  title,
  roster,
  onSelect,
  onClose,
  disabledIds = [],
}) {
  return (
    <div className="picker-backdrop" onClick={onClose}>
      <div
        className="picker"
        role="dialog"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
      >
        <PokemonList
          title={title}
          roster={roster}
          onSelect={onSelect}
          onClose={onClose}
          disabledIds={disabledIds}
        />
      </div>
    </div>
  );
}
