import PokemonList from "./PokemonList";

// Dialog shell around the searchable roster list.
//
// `origin` is the viewport point of the element that opened the dialog
// ({x, y}). The panel scales out from that point instead of always from
// the screen center, so the menu feels attached to its trigger. When
// origin is null the CSS default (center) applies.
export default function Picker({
  title,
  roster,
  onSelect,
  onClose,
  disabledIds = [],
  origin = null,
}) {
  return (
    <div className="picker-backdrop" onClick={onClose}>
      <div
        className="picker"
        role="dialog"
        aria-label={title}
        style={
          origin
            ? { transformOrigin: `${origin.x}px ${origin.y}px` }
            : undefined
        }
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
