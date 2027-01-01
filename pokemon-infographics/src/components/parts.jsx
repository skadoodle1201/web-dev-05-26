export const TEAM_SIZE = 3;

// Every battle starts from the same pool of HP - a percentage-friendly 100.
export const MAX_HP = 100;

export const prettify = (value) => value.replace(/-/g, " ");

export const STAT_ROWS = [
  ["hp", "hp"],
  ["attack", "attack"],
  ["defense", "defense"],
  ["specialAttack", "sp. atk"],
  ["specialDefense", "sp. def"],
  ["speed", "speed"],
];

/* ------------------------------------------------------------------ atoms */

export function TypeBadges({ types }) {
  return (
    <div className="types">
      {types.map((type) => (
        <span key={type.name} className={`type type-${type.name}`}>
          {type.name}
        </span>
      ))}
    </div>
  );
}

export function StatBars({ stats }) {
  return (
    <ul className="stats">
      {STAT_ROWS.map(([key, label]) => (
        <li key={key} className="stat">
          <span className="stat-label">{label}</span>
          <span className="stat-bar">
            <span
              className="stat-fill"
              style={{ width: `${Math.min((stats[key] / 255) * 100, 100)}%` }}
            />
          </span>
          <span className="stat-value">{stats[key]}</span>
        </li>
      ))}
    </ul>
  );
}

export function HpBar({ current, max, side = "you" }) {
  const safeMax = max || 1;
  const pct = Math.max(0, Math.min((current / safeMax) * 100, 100));
  const tone = pct > 50 ? "good" : pct > 20 ? "mid" : "low";

  return (
    <div className={`hp hp-${side}`}>
      <div className="hp-head">
        <span>HP</span>
        <span className="hp-numbers">
          {current} / {safeMax}
        </span>
      </div>
      <div className="hp-track">
        <span className={`hp-fill hp-${tone}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
