// Who is signed in, and what they may do. Shows the login screen until there is a session.

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, type ReactNode, useContext, useEffect } from 'react';
import type { Me } from '#contracts/auth.ts';
import type { Permission } from '#contracts/permissions.ts';
import { LoginPage } from '../layout/login-page.tsx';
import { Splash } from '../layout/splash.tsx';
import { api, SESSION_EXPIRED } from './api.ts';

type Session = { me: Me; can: (...permissions: Permission[]) => boolean; logout: () => Promise<void> };
const SessionContext = createContext<Session | null>(null);
const ME = ['/auth/me', {}];

export function SessionProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const me = useQuery({
    queryKey: ME,
    queryFn: () => api.get<Me>('/auth/me'),
    retry: false,
    staleTime: Infinity,
  });
  useEffect(() => {
    const expired = () => qc.setQueryData(ME, null);
    window.addEventListener(SESSION_EXPIRED, expired);
    return () => window.removeEventListener(SESSION_EXPIRED, expired);
  }, [qc]);

  if (me.isPending) return <Splash />;
  if (!me.data) return <LoginPage onLogin={(m) => qc.setQueryData(ME, m)} />;
  const user = me.data;
  const granted = new Set(user.permissions);
  const session: Session = {
    me: user,
    can: (...permissions) => permissions.every((p) => granted.has(p)),
    logout: async () => {
      await api.post('/auth/logout').catch(() => undefined);
      // A fresh start: no cached data, register state or page of the previous user survives.
      // (Clearing the query cache in place would leave the screen subscribed to a dropped query.)
      location.replace('/');
    },
  };
  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error('useSession needs <SessionProvider>');
  return s;
}

/** Renders children only for users holding the permission. */
export function Can({ perm, children }: { perm: Permission; children: ReactNode }) {
  return useSession().can(perm) ? children : null;
}
