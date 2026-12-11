import { useInbox } from '../data/useInbox';

/** On the owner's Home: new messages and budget plans from their partner waiting for review. */
export default function InboxCard() {
  const items = useInbox();
  const waiting = (items ?? []).filter((x) => x.status === 'new' || (x.kind === 'budget' && (x.status === 'read' || x.status === 'partial')));
  if (!waiting.length) return null;
  const plans = waiting.filter((x) => x.kind === 'budget').length;
  const notes = waiting.length - plans;
  return (
    <a className="card inbox-card" href="#/inbox">
      <strong>From {waiting[0].fromName}</strong>
      <span className="muted small">
        {[plans && `${plans} budget plan${plans === 1 ? '' : 's'} to review`, notes && `${notes} new message${notes === 1 ? '' : 's'}`].filter(Boolean).join(' · ')}
      </span>
      <span aria-hidden className="chev">›</span>
    </a>
  );
}
