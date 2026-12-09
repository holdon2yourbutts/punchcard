import { useEffect, useRef, useState } from 'react';
import { setOpenChat } from '../data/advisorChats';
import { useMoney } from '../data/useMoney';
import { useUserData } from '../data/userData';
import AdvisorCard from './AdvisorCard';
import ErrorBoundary from './ErrorBoundary';

/** The chat, mounted only while the panel is open (it works out the money snapshot Claude reads). */
function Chat({ onClose }: { onClose: () => void }) {
  const mp = useMoney();
  return <AdvisorCard mp={mp} onClose={onClose} />;
}

/** "Ask Claude" on every page: a button that opens the chat as a panel from the bottom. */
export default function ClaudeSheet() {
  const { uid } = useUserData();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <>
      <button type="button" className="fab" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <span aria-hidden>✦</span> Ask Claude
      </button>
      <dialog
        ref={ref}
        className="sheet"
        aria-label="Ask Claude"
        onClose={() => setOpen(false)}
        // A tap on the dimmed backdrop (outside the panel) closes it.
        onClick={(e) => {
          if (e.target === e.currentTarget) setOpen(false);
        }}
      >
        {open && (
          <ErrorBoundary name="Ask Claude" resetLabel="Start a new chat" onReset={() => setOpenChat(uid, null)}>
            <Chat onClose={() => setOpen(false)} />
          </ErrorBoundary>
        )}
      </dialog>
    </>
  );
}
