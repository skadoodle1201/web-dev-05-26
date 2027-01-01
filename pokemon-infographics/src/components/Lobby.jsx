import { useState } from "react";
import { inviteUrlFor, readName, writeName } from "../net/socket";
import useSquash from "../micro/useSquash";
import useMagnetic from "../micro/useMagnetic";
import useHoldToConfirm from "../micro/useHoldToConfirm";
import { prettify } from "./parts";

/* One half of the room: who they are, are they connected, is their team in,
   are they ready. */
function Seat({ player, isYou, side }) {
  if (!player) {
    return (
      <li className="seat seat-empty">
        <span className="seat-slot">Player {side + 1}</span>
        <span className="seat-name">open seat</span>
        <span className="seat-flag off">waiting</span>
      </li>
    );
  }

  const classes = ["seat"];
  if (isYou) classes.push("seat-you");
  if (!player.connected) classes.push("seat-off");
  if (player.ready) classes.push("seat-ready");

  return (
    <li className={classes.join(" ")}>
      <span className="seat-slot">{isYou ? "You" : "Opponent"}</span>
      <span className="seat-name">{player.name}</span>
      <span className="seat-flags">
        <span className={`seat-flag ${player.connected ? "on" : "off"}`}>
          {player.connected ? "connected" : "offline"}
        </span>
        <span className={`seat-flag ${player.hasTeam ? "on" : "off"}`}>
          {player.hasTeam ? "team set" : "no team"}
        </span>
        <span className={`seat-flag ${player.ready ? "ready" : "off"}`}>
          {player.ready ? "ready" : "not ready"}
        </span>
      </span>
    </li>
  );
}

/* The multiplayer lobby: create or join a room, then wait for the opponent,
   lock in a team and ready up. The game itself starts the moment both
   players are ready - the server decides that, not this component. */
export default function Lobby({
  mp,
  onBuildTeam,
  onExit,
  inviteRoom = null,
}) {
  const { lobby, error, notice, connected, busy } = mp;
  const [name, setName] = useState(() => readName() || "");
  const [code, setCode] = useState(inviteRoom || "");
  const [copied, setCopied] = useState(false);

  const inRoom = Boolean(lobby && lobby.roomId && lobby.status !== "closed");
  const you = inRoom ? lobby.you : null;
  const opponent = inRoom
    ? lobby.players.find((player) => player && player.side !== lobby.youAre) ||
      null
    : null;

  const inviteUrl = inRoom ? inviteUrlFor(lobby.roomId) : "";

  // Toggle squash: fires once per ready-state flip. Must be called before
  // the early return below (hooks run unconditionally).
  const squashing = useSquash(Boolean(you && you.ready));
  // Magnetic lean for the primary CTAs (mouse only, capped at 6px).
  const magneticCreate = useMagnetic();
  const magneticTeamCta = useMagnetic();
  // Hold-to-confirm on the destructive "Leave room" action. Declared
  // here (before the early return below) so hooks always run; the
  // callback reads the latest props via confirmRef inside the hook.
  const leaveHold = useHoldToConfirm(async () => {
    await mp.leaveRoom();
    onExit();
  });

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      mp.notify("Copy the link from the address bar above.");
    }
  };

  const errorBanner = error ? (
    <p className="error-banner" onClick={mp.dismissError}>
      {error} <span className="hint">(click to dismiss)</span>
    </p>
  ) : null;

  const noticeLine = notice ? (
    <p className="lobby-notice">{notice}</p>
  ) : null;

  /* ------------------------------------------------------------ home */

  if (!inRoom) {
    return (
      <section className="lobby">
        <header className="lobby-head">
          <p className="step-label">Multiplayer</p>
          <h1>Play with friends</h1>
          <span className="slash-rule" />
          <p className="lobby-sub">
            Open a private room and share the link, or drop in with a room
            code. Two players per room, each with their own team.
          </p>
        </header>

        {errorBanner}
        {noticeLine}

        {!connected && (
          <p className="lobby-status is-waiting">
            Connecting to the server…
          </p>
        )}

        <div className="lobby-field">
          <label htmlFor="mp-name">Display name</label>
          <input
            id="mp-name"
            className="field"
            type="text"
            maxLength={24}
            autoComplete="off"
            placeholder="Trainer"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              writeName(event.target.value);
            }}
          />
        </div>

        <div className="lobby-actions">
          <button
            type="button"
            className="btn btn-primary btn-lg"
            disabled={busy || !connected || !name.trim()}
            onClick={() => mp.createRoom(name)}
            {...magneticCreate}
          >
            Create room
          </button>

          <div className="lobby-join">
            <input
              className="field field-code"
              type="text"
              maxLength={6}
              autoComplete="off"
              spellCheck={false}
              placeholder="ROOM CODE"
              aria-label="Room code"
              value={code}
              onChange={(event) =>
                setCode(event.target.value.toUpperCase().trim())
              }
              onKeyDown={(event) => {
                if (event.key === "Enter" && code.length >= 4) {
                  mp.startJoin(code, null);
                }
              }}
            />
            <button
              type="button"
              className="btn"
              disabled={busy || !connected || code.length < 4}
              onClick={() => mp.startJoin(code, null)}
            >
              Join
            </button>
          </div>
        </div>

        <p className="hint lobby-note">
          Your name and room token stay in this browser only - refresh as much
          as you like and you keep your seat.
        </p>

        <div className="lobby-foot">
          <button type="button" className="btn btn-ghost" onClick={onExit}>
            &larr; Back
          </button>
        </div>
      </section>
    );
  }

  /* ----------------------------------------------------------- room */

  const youHaveTeam = Boolean(you && you.hasTeam);
  const canReady =
    youHaveTeam && Boolean(opponent) && opponent.connected && you.connected;
  const waitingForTeam = you && !you.hasTeam;

  let statusLine = null;
  if (!opponent) {
    // The empty seat can be either side - the creator may have walked out
    // before player 2 ever arrived, so never claim a seat number blindly.
    statusLine = (
      <p className="lobby-status is-waiting">
        {lobby.youAre === 0
          ? "Waiting for player 2 to join the room…"
          : "Your opponent left the room - waiting for them to come back…"}
      </p>
    );
  } else if (!opponent.connected) {
    statusLine = (
      <p className="lobby-status is-waiting">
        {opponent.name} disconnected - waiting for them to come back…
      </p>
    );
  } else if (!opponent.ready) {
    statusLine = (
      <p className="lobby-status">
        {opponent.name} is connected but not ready yet.
      </p>
    );
  }

  return (
    <section className="lobby">
      <header className="lobby-head">
        <p className="step-label">Room {lobby.roomId}</p>
        <h1>{opponent ? "Both players in" : "Waiting room"}</h1>
        <span className="slash-rule" />
        <p className="lobby-sub">
          Send this link to your friend - it puts them straight into this room.
        </p>
      </header>

      {errorBanner}
      {noticeLine}
      {statusLine}

      <div className="invite">
        <div className="invite-text">
          <span className="invite-label">Invitation link</span>
          <code className="invite-url">{inviteUrl}</code>
        </div>
        <button type="button" className="btn" onClick={copyLink}>
          {copied ? "Copied" : "Copy link"}
        </button>
      </div>

      <ul className="seat-list">
        {lobby.players.map((player, index) => (
          <Seat
            key={player ? `seat-${player.side}` : `empty-${index}`}
            player={player}
            side={player ? player.side : index}
            isYou={Boolean(player && player.side === lobby.youAre)}
          />
        ))}
      </ul>

      {youHaveTeam ? (
        <div className="team-locked">
          <div>
            <span className="invite-label">Your team</span>
            <p className="team-locked-names">
              {you.team.map((pokemon) => prettify(pokemon.name)).join(" / ")}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={onBuildTeam}
          >
            Change team
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="btn btn-primary btn-lg lobby-team-cta"
          onClick={onBuildTeam}
          disabled={busy}
          {...magneticTeamCta}
        >
          {waitingForTeam ? "Set up your team" : "Set up your team"}
        </button>
      )}

      <button
        type="button"
        className={`btn btn-lg lobby-ready${you && you.ready ? " is-ready" : ""}${
          squashing ? " is-squash" : ""
        }`}
        disabled={!canReady && !(you && you.ready)}
        onClick={() => mp.setReady(!(you && you.ready))}
      >
        {you && you.ready
          ? "Ready - click to cancel"
          : youHaveTeam
            ? "I'm ready"
            : "Confirm your team first"}
      </button>

      <div className="lobby-foot">
        <button
          type="button"
          className={`btn btn-ghost holdable${
            leaveHold.holding ? " is-holding" : ""
          }${leaveHold.armed ? " is-armed" : ""}`}
          {...leaveHold.holdProps}
        >
          {leaveHold.armed ? "← Click again to leave" : "← Leave room"}
        </button>
      </div>
    </section>
  );
}
