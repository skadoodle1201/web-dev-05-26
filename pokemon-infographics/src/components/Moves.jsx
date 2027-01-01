import { useEffect, useMemo, useState } from "react";
import * as api from "../api";
import useMagnetic from "../micro/useMagnetic";
import ButtonSpinner from "../micro/ButtonSpinner";
import { prettify } from "./parts";

// Every pokemon gets at most 3 moves.
export const MAX_MOVES = 3;

// Filler move used when the player picks fewer than 3 moves.
export const TACKLE = { id: 33, name: "tackle" };

// power(i)    = i < 1 ? 10 : 15 * 2 ** (i - 1)
// accuracy(i) = i < 1 ? 100 : 100 - 15 * 2 ** (i - 1)
// i is the final slot index, so slot 0 is always Tackle's 10 / 100.
export const statsForIndex = (i) => ({
  power: i < 1 ? 10 : 15 * 2 ** (i - 1),
  accuracy: i < 1 ? 100 : 100 - 15 * 2 ** (i - 1),
});

export const buildSlots = (pickedIds, availableMoves) => {
  const byId = new Map(availableMoves.map((move) => [move.id, move]));

  const picked = [];
  for (const rawId of pickedIds) {
    if (picked.length >= MAX_MOVES) break;
    const move = byId.get(Number(rawId));
    if (move && !picked.some((existing) => existing.id === move.id)) {
      picked.push(move);
    }
  }

  const slots = picked.length < MAX_MOVES ? [TACKLE, ...picked] : picked;

  return slots.map((slot, i) => ({ ...slot, index: i, ...statsForIndex(i) }));
};

/* --------------------------------------------------------------- display */

// Read-only view of a move set - used inside the move editor.
export function MoveSlots({ slots }) {
  return (
    <ol className="move-slots">
      {slots.map((move) => (
        <li key={`${move.index}-${move.id}`} className="move-slot">
          <span className="move-slot-index">slot {move.index}</span>
          <span className="move-name">{prettify(move.name)}</span>
          <span className="move-stats">
            {move.power} power &middot; {move.accuracy}% acc
          </span>
        </li>
      ))}
    </ol>
  );
}

/* --------------------------------------------------------------- editor */

export function MoveEditor({ pokemon, onSaved, onError }) {
  const [draft, setDraft] = useState(pokemon.pickedIds);
  const [saving, setSaving] = useState(false);
  const magneticSave = useMagnetic();

  useEffect(() => {
    setDraft(pokemon.pickedIds);
  }, [pokemon.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const slots = useMemo(
    () => buildSlots(draft, pokemon.availableMoves),
    [draft, pokemon.availableMoves],
  );

  const toggle = (id) => {
    setDraft((current) => {
      if (current.includes(id)) return current.filter((value) => value !== id);
      if (current.length >= MAX_MOVES) return current;
      return [...current, id];
    });
  };

  const save = async () => {
    setSaving(true);
    try {
      const result = await api.chooseMoves(pokemon.id, draft);
      onSaved(result.pokemon);
    } catch (error) {
      onError(error.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="move-editor">
      <div className="move-editor-head">
        <h3>
          Moves <span className="hint">up to {MAX_MOVES}</span>
        </h3>
        <span className="hint">
          {draft.length} / {MAX_MOVES}
        </span>
      </div>

      <MoveSlots slots={slots} />

      <p className="hint-block">
        Pick fewer than {MAX_MOVES} and {TACKLE.name} takes slot 0 (10 power,
        100 accuracy).
      </p>

      <ul className="move-picker">
        {pokemon.availableMoves.map((move) => {
          const active = draft.includes(move.id);
          const full = draft.length >= MAX_MOVES && !active;

          return (
            <li key={move.id}>
              <button
                type="button"
                className={`move-chip${active ? " active" : ""}`}
                disabled={full}
                onClick={() => toggle(move.id)}
              >
                {prettify(move.name)}
              </button>
            </li>
          );
        })}
      </ul>

      <div className="move-actions">
        <button
          type="button"
          className={`btn btn-primary${saving ? " is-busy" : ""}`}
          onClick={save}
          disabled={saving}
          {...magneticSave}
        >
          {saving && <ButtonSpinner />}
          {saving ? "Saving..." : "Save moves"}
        </button>
      </div>
    </div>
  );
}
