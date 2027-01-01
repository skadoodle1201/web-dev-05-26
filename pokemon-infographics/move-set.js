// Every pokemon gets at most 3 moves.
const MAX_MOVES = 3;

// Filler move used when the player picks fewer than 3 moves.
const TACKLE = { id: 33, name: "tackle" };

// power(i)    = i < 1 ? 10 : 15 * 2 ** (i - 1)
// accuracy(i) = i < 1 ? 100 : 100 - 15 * 2 ** (i - 1)
//
// i is the final slot index in the move set, so:
//   slot 0 -> 10 power / 100 accuracy  (Tackle)
//   slot 1 -> 15 power /  85 accuracy
//   slot 2 -> 30 power /  70 accuracy
// Capping at 3 slots is what keeps accuracy from going negative.
const statsForIndex = (i) => ({
  power: i < 1 ? 10 : 15 * 2 ** (i - 1),
  accuracy: i < 1 ? 100 : 100 - 15 * 2 ** (i - 1),
});

// pickedIds are kept in the order the player selected them, because the slot
// a move lands in decides how strong it is.
const buildMoveSet = (pickedIds, availableMoves = []) => {
  const byId = new Map(availableMoves.map((move) => [move.id, move]));

  const picked = [];
  for (const rawId of pickedIds || []) {
    if (picked.length >= MAX_MOVES) break;

    const move = byId.get(Number(rawId));
    if (move && !picked.some((existing) => existing.id === move.id)) {
      picked.push(move);
    }
  }

  // Fewer than 3 picked -> Tackle takes slot 0 and the picked moves shift right.
  const slots = picked.length < MAX_MOVES ? [TACKLE, ...picked] : picked;

  return slots.map((slot, i) => ({
    ...slot,
    index: i,
    ...statsForIndex(i),
  }));
};

// Used when the player has never picked moves for this pokemon.
const defaultMoveSet = (availableMoves = []) =>
  buildMoveSet(
    availableMoves.slice(0, MAX_MOVES).map((move) => move.id),
    availableMoves,
  );

const DEFAULT_IDS = (availableMoves = []) =>
  availableMoves.slice(0, MAX_MOVES).map((move) => move.id);

module.exports = {
  MAX_MOVES,
  TACKLE,
  statsForIndex,
  buildMoveSet,
  defaultMoveSet,
  DEFAULT_IDS,
};
