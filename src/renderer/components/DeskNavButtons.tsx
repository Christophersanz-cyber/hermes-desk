import { BackIcon, ForwardIcon } from "../icons";

export function DeskNavButtons({
  canBack,
  canForward,
  onBack,
  onForward,
}: {
  canBack: boolean;
  canForward: boolean;
  onBack: () => void;
  onForward: () => void;
}) {
  return (
    <div className="desk-nav-buttons" role="group" aria-label="Page history">
      <button
        type="button"
        className="icon-btn desk-nav-btn"
        aria-label="Back"
        title="Back (Alt+Left)"
        disabled={!canBack}
        onClick={onBack}
      >
        <BackIcon size={18} />
      </button>
      <button
        type="button"
        className="icon-btn desk-nav-btn"
        aria-label="Forward"
        title="Forward (Alt+Right)"
        disabled={!canForward}
        onClick={onForward}
      >
        <ForwardIcon size={18} />
      </button>
    </div>
  );
}
