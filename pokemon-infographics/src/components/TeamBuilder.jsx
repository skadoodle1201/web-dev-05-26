import { prettify, TEAM_SIZE, TypeBadges } from "./parts";
import useMagnetic from "../micro/useMagnetic";
import useTilt from "../micro/useTilt";
import ButtonSpinner from "../micro/ButtonSpinner";

function Slot({ member, index, side, selected, onSelect, onRemove }) {
  const tilt = useTilt();

  if (!member) {
    return (
      <div className={`team-slot team-slot-empty team-slot-${side}`}>
        <span className="slot-number">{index + 1}</span>
        <span className="slot-plus">+</span>
        <span className="slot-hint">empty</span>
      </div>
    );
  }

  return (
    <div
      className={`team-slot team-slot-filled team-slot-${side}${
        selected ? " is-selected" : ""
      }`}
      onClick={() => onSelect(member.id)}
      role="button"
      tabIndex={0}
      onKeyDown={(event) => event.key === "Enter" && onSelect(member.id)}
      {...tilt}
    >
      <button
        type="button"
        className="slot-remove"
        aria-label={`Remove ${member.name}`}
        onClick={(event) => {
          event.stopPropagation();
          onRemove(member.id);
        }}
      >
        &times;
      </button>

      <span className="slot-number">{index + 1}</span>
      <img src={member.sprite} alt={member.name} loading="lazy" />
      <span className="slot-name">{prettify(member.name)}</span>
      <TypeBadges types={member.types} />
      <span className="slot-score">base {member.baseScore}</span>
    </div>
  );
}

export default function TeamBuilder({
  stepLabel,
  title,
  subtitle,
  side,
  team,
  roster,
  onOpenPicker,
  onRemove,
  onRandom,
  onBack,
  backLabel,
  onContinue,
  continueLabel,
  continueBusy = false,
  selectedId,
  onSelectMember,
  editor,
}) {
  const filled = team.length;
  const complete = filled === TEAM_SIZE;
  const selected = team.find((member) => member.id === selectedId) || null;
  const magneticContinue = useMagnetic();

  const slots = Array.from({ length: TEAM_SIZE }, (_, index) => ({
    member: team[index] || null,
    index,
  }));

  return (
    <div className="builder">
      <header className="builder-head">
        <p className="step-label">{stepLabel}</p>
        <h1>{title}</h1>
        <span className="slash-rule" />
        <p className="builder-sub">{subtitle}</p>

        <div className="progress" aria-label={`${filled} of ${TEAM_SIZE} picked`}>
          {/* micro-interaction 3: a pill glides to the newest filled dot.
              Position is pure CSS: dots are 9px wide with an 8px gap, so
              each step is exactly 17px. */}
          <span
            className={`progress-pill${filled > 0 ? " on" : ""}`}
            style={{ "--pill": Math.max(filled - 1, 0) }}
            aria-hidden="true"
          />
          {Array.from({ length: TEAM_SIZE }, (_, i) => (
            <span
              key={i}
              className={`progress-dot${i < filled ? " on" : ""}`}
            />
          ))}
          <span className="progress-text">
            {filled} / {TEAM_SIZE}
          </span>
        </div>
      </header>

      <div className={`team-grid team-grid-${side}`}>
        {slots.map(({ member, index }) => (
          <Slot
            key={index}
            member={member}
            index={index}
            side={side}
            selected={member && member.id === selectedId}
            onSelect={onSelectMember}
            onRemove={onRemove}
          />
        ))}
      </div>

      <div className="builder-actions">
        <button
          type="button"
          className="btn btn-ghost"
          onClick={onOpenPicker}
          disabled={complete}
        >
          Pick a pokemon
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={onRandom}
          disabled={complete}
        >
          Random {TEAM_SIZE}
        </button>
      </div>

      {selected && <section className="builder-editor">{editor}</section>}

      <footer className="builder-foot">
        <button
          type="button"
          className="btn btn-ghost"
          onClick={onBack}
          disabled={!backLabel}
        >
          {backLabel || "Back"}
        </button>

        <button
          type="button"
          className={`btn btn-primary btn-lg${
            continueBusy ? " is-busy" : ""
          }`}
          onClick={onContinue}
          disabled={!complete || continueBusy}
          {...magneticContinue}
        >
          {continueBusy && <ButtonSpinner />}
          {continueBusy
            ? "Working..."
            : complete
              ? continueLabel
              : `Pick ${TEAM_SIZE - filled} more`}
        </button>
      </footer>

      <p className="hint builder-note">
        {roster.length} pokemons available.
      </p>
    </div>
  );
}
