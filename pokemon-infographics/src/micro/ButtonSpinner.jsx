// Indeterminate progress spinner for busy buttons (micro-interaction 7).
//
// We never fake a percentage - there is no real progress data for these
// requests - so this is a pure indeterminate ring. It is aria-hidden:
// the button's own text ("Saving...", label change) is what screen
// readers announce, and the button is disabled while busy.
export default function ButtonSpinner() {
  return (
    <span className="btn-spinner" aria-hidden="true">
      <svg viewBox="0 0 24 24" focusable="false">
        <circle className="btn-spinner-track" cx="12" cy="12" r="9" />
        <circle className="btn-spinner-head" cx="12" cy="12" r="9" />
      </svg>
    </span>
  );
}
