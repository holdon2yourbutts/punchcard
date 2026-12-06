import { useState } from 'react';
import { useAuth } from './useAuth';

const CANCELLED = ['auth/popup-closed-by-user', 'auth/cancelled-popup-request'];

export default function SignIn() {
  const { signIn } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const go = async () => {
    setBusy(true);
    setError('');
    try {
      await signIn();
    } catch (e) {
      const code = (e as { code?: string }).code ?? '';
      if (!CANCELLED.includes(code)) setError(`Sign-in failed${code ? ` (${code})` : ''}. Try again.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="center">
      <h1>Punchcard</h1>
      <p className="muted">Log your hours and see what you'll be paid.</p>
      <button onClick={go} disabled={busy}>{busy ? 'Signing in…' : 'Sign in with Google'}</button>
      {error && <p className="warn">{error}</p>}
    </main>
  );
}
