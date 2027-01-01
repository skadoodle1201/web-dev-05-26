import { useEffect, useMemo, useState } from "react";
import useSearchExpand from "../micro/useSearchExpand";
import { PokemonCard } from "./PokemonCard";

// The searchable roster list. It owns the query and renders the dialog
// head (title + search + close) so Picker only has to wrap it.
export default function PokemonList({
  title,
  roster,
  onSelect,
  onClose,
  disabledIds = [],
}) {
  const [query, setQuery] = useState("");
  // autoFocus on the field means it is focused on mount -> start expanded.
  const { expanded, expand, inputProps } = useSearchExpand({
    initialExpanded: true,
  });

  useEffect(() => {
    const onKey = (event) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const blocked = useMemo(() => new Set(disabledIds), [disabledIds]);

  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return roster;

    return roster.filter(
      (entry) =>
        entry.name.includes(needle) || String(entry.id).includes(needle),
    );
  }, [roster, query]);

  return (
    <>
      <div className="picker-head">
        <h2>{title}</h2>
        <input
          autoFocus
          type="search"
          className={expanded ? "search-field" : "search-field is-compact"}
          placeholder={`Search ${roster.length} pokemons...`}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            // Typing into a collapsed field widens it immediately.
            if (event.target.value) expand();
          }}
          {...inputProps}
        />
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Close
        </button>
      </div>

      <p className="hint picker-count">
        {matches.length} of {roster.length}
        {blocked.size > 0 && ` · ${blocked.size} already on a team`}
      </p>

      <div className="picker-grid">
        {matches.map((entry) => (
          <PokemonCard
            key={entry.id}
            pokemon={entry}
            taken={blocked.has(entry.id)}
            onSelect={onSelect}
          />
        ))}
      </div>

      {matches.length === 0 && <p className="empty-text">Nothing matches.</p>}
    </>
  );
}
