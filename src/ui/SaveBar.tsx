import { createPortal } from 'react-dom';

/**
 * Save and Undo for a page you edit before saving. While there are unsaved changes the buttons float just above the
 * tab bar (in place of the Ask Claude button), so there's no scrolling to the bottom to save. Afterwards only the
 * result shows, where the bar was.
 */
export default function SaveBar({
  dirty,
  onSave,
  onUndo,
  problem,
  saving = false,
  message = '',
}: {
  dirty: boolean;
  onSave: () => void;
  onUndo?: () => void;
  /** Why it can't be saved yet; Save is disabled while there is one. */
  problem?: string | false;
  saving?: boolean;
  /** The result of the last save: "Saved.", "Saved on this device…" or "Couldn't save…". */
  message?: string;
}) {
  const failed = message.startsWith("Couldn't");
  if (!dirty && !saving) {
    if (!message) return null;
    return <p className={failed ? 'warn' : 'status saved'}>{failed ? message : `✓ ${message}`}</p>;
  }
  return createPortal(
    <div className="save-bar" role="region" aria-label="Unsaved changes">
      {problem ? <p className="warn">{problem}</p> : failed ? <p className="warn">{message}</p> : <p className="muted small">Unsaved changes</p>}
      <div className="row-buttons">
        <button onClick={onSave} disabled={!!problem || saving}>{saving ? 'Saving…' : 'Save'}</button>
        {onUndo && !saving && <button className="ghost" onClick={onUndo}>Undo changes</button>}
      </div>
    </div>,
    document.body,
  );
}
