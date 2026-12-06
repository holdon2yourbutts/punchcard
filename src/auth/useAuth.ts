import { createContext, useContext } from 'react';
import type { User } from 'firebase/auth';

export interface AuthState {
  /** undefined while Firebase restores the session, null when signed out. */
  user: User | null | undefined;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
}

export const AuthContext = createContext<AuthState | null>(null);

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
