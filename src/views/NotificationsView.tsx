import { useEffect, useState } from 'react';
import { ALERT_TYPES, DEFAULT_NOTIFY_PREFS, type AlertType, type NotifyPrefs } from '../engine/alerts';
import { disablePush, enablePush, pushEnabledHere, pushSupport, saveNotifyPrefs, sendTestPush, watchNotifyPrefs, type PushSupport } from '../data/push';
import { useUserData } from '../data/userData';
import Fold from '../ui/Fold';

const hourLabel = (h: number) => (h === 0 ? 'Midnight' : h === 12 ? 'Noon' : `${h % 12} ${h < 12 ? 'am' : 'pm'}`);
const HOURS = Array.from({ length: 24 }, (_, h) => h);
const FAIL = "Couldn't save. Check your connection and try again.";

/** Push notifications: turn them on for this phone, pick which alerts, and quiet hours. Changes save right away. */
export default function NotificationsView() {
  // Her own phones and settings (selfUid); a partner doesn't get the owner's work or inbox alerts.
  const { selfUid: uid, partner } = useUserData();
  const kinds = ALERT_TYPES.filter((a) => !partner || !a.ownerOnly);
  const [prefs, setPrefs] = useState<NotifyPrefs>(DEFAULT_NOTIFY_PREFS);
  const [support, setSupport] = useState<PushSupport | null>(null);
  const [here, setHere] = useState(pushEnabledHere);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => watchNotifyPrefs(uid, setPrefs, (e) => console.error('notification settings', e)), [uid]);
  useEffect(() => {
    pushSupport().then(setSupport, () => setSupport('unsupported'));
  }, []);

  const blocked = 'Notification' in window && Notification.permission === 'denied';
  const save = (patch: Partial<NotifyPrefs>) => {
    setError('');
    setPrefs({ ...prefs, ...patch });
    saveNotifyPrefs(uid, patch).catch((e) => {
      console.error(e);
      setError(FAIL);
    });
  };
  const run = async (what: () => Promise<void>) => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await what();
    } catch (e) {
      console.error(e);
      setError(e instanceof Error && e.message ? `That didn't work: ${e.message}` : "That didn't work. Check your connection and try again.");
    } finally {
      setBusy(false);
      setHere(pushEnabledHere());
    }
  };
  const turnOn = () =>
    run(async () => {
      const ok = await enablePush(uid);
      setMessage(ok ? "Notifications are on for this phone. Send a test to see one." : 'Notifications stay off: permission wasn\'t given.');
    });
  const turnOff = () => run(async () => { await disablePush(uid); setMessage('Notifications are off for this phone.'); });
  const test = () =>
    run(async () => {
      const r = await sendTestPush();
      setMessage(r.sent ? `Test sent to ${r.sent} phone${r.sent === 1 ? '' : 's'}. It should arrive in a few seconds.` : 'No phone got it. Turn notifications off and on again here.');
    });
  const setType = (type: AlertType, on: boolean) => save({ off: on ? prefs.off.filter((t) => t !== type) : [...prefs.off, type] });
  const quiet = prefs.quietStart !== prefs.quietEnd;
  const onCount = kinds.filter((a) => !prefs.off.includes(a.type)).length;

  return (
    <>
      <Fold card title="This phone" summary={here ? 'On' : 'Off'}>
        {support === 'install-first' ? (
          <p className="muted">
            On iPhone and iPad, notifications work once Punchcard is on your Home Screen: tap Share, then Add to Home Screen, and open it from there.
          </p>
        ) : support === 'unsupported' ? (
          <p className="muted">This browser can't show notifications. Try Chrome or Safari, or the app on your phone's Home Screen.</p>
        ) : blocked ? (
          <p className="warn">Notifications are blocked for Punchcard. Allow them in your phone's settings for this app, then come back here.</p>
        ) : here ? (
          <>
            <p className="status saved">✓ On for this phone</p>
            <div className="row-buttons">
              <button onClick={test} disabled={busy}>Send a test</button>
              <button className="ghost" onClick={turnOff} disabled={busy}>Turn off on this phone</button>
            </div>
          </>
        ) : (
          <>
            <p className="muted small">Alerts come to this phone even when Punchcard is closed. Your phone will ask to allow them.</p>
            <button onClick={turnOn} disabled={busy || support === null}>{busy ? 'Turning on…' : 'Turn on notifications'}</button>
          </>
        )}
        {message && <p className="status saved">{message}</p>}
      </Fold>

      <Fold card title="Alerts" summary={`${onCount} of ${kinds.length} on`}>
        <p className="muted small">Each alert is sent once. They're checked every hour, and right after the morning bank refresh.</p>
        {kinds.map((a) => (
          <label className="check alert-type" key={a.type}>
            <input type="checkbox" checked={!prefs.off.includes(a.type)} onChange={(e) => setType(a.type, e.target.checked)} />
            <span>
              {a.label}
              <span className="muted small"> · {a.hint}</span>
            </span>
          </label>
        ))}
      </Fold>

      <Fold card title="Quiet hours" summary={quiet ? `${hourLabel(prefs.quietStart)} – ${hourLabel(prefs.quietEnd)}` : 'Off'}>
        <label className="check">
          <input type="checkbox" checked={quiet} onChange={(e) => save(e.target.checked ? { quietStart: 22, quietEnd: 7 } : { quietStart: 0, quietEnd: 0 })} />
          Hold alerts during these hours
        </label>
        {quiet && (
          <div className="row">
            <label>
              From
              <select value={prefs.quietStart} onChange={(e) => save({ quietStart: Number(e.target.value) })}>
                {HOURS.filter((h) => h !== prefs.quietEnd).map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
              </select>
            </label>
            <label>
              Until
              <select value={prefs.quietEnd} onChange={(e) => save({ quietEnd: Number(e.target.value) })}>
                {HOURS.filter((h) => h !== prefs.quietStart).map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
              </select>
            </label>
          </div>
        )}
        <p className="muted small">
          Anything due in quiet hours comes when they end. Sleeping after a night shift? Set them around your sleep. Times are {prefs.timeZone.replace(/_/g, ' ')} time.
        </p>
      </Fold>
      {error && <p className="warn">{error}</p>}
    </>
  );
}
