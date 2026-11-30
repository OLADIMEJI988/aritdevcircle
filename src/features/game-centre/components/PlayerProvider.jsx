import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { gameApi } from '../api';
import { PlayerContext } from '../hooks';

/** Holds the signed-in member (from the backend). Never invents a user. */
export default function PlayerProvider({ children }) {
  const [player, setPlayer] = useState(gameApi.hasToken() ? undefined : null);
  const [authError, setAuthError] = useState(null);

  useEffect(() => {
    if (!gameApi.hasToken()) return undefined;
    let alive = true;
    gameApi.me()
      .then((u) => alive && setPlayer(u))
      .catch((e) => { if (!alive) return; if (e.code === 'NETWORK' || e.code === 'NOT_CONFIGURED') { setAuthError(e); setPlayer(null); } else setPlayer(null); });
    return () => { alive = false; };
  }, []);

  const signIn = useCallback(async (input) => { const u = await gameApi.login(input); setPlayer(u); return u; }, []);
  const register = useCallback(async (input) => { const u = await gameApi.register(input); setPlayer(u); return u; }, []);
  const signOut = useCallback(() => { gameApi.logout(); setPlayer(null); }, []);
  const updateProfile = useCallback(async (input) => { const u = await gameApi.updateProfile(input); setPlayer(u); return u; }, []);

  const value = useMemo(() => ({ player, authError, signIn, register, signOut, updateProfile }), [player, authError, signIn, register, signOut, updateProfile]);
  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
}
