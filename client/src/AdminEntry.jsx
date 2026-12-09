import React, { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { defaultPreferences } from '../../shared/account-preferences.mjs';
import { accountRequest } from './account-api.mjs';
import { applyPreferences } from './account-state.js';
import AdminInkLogin from './AdminInkLogin.jsx';
import AdminStartup from './AdminStartup.jsx';
import { requestJson } from './api-client.mjs';
import { formatAdminTitle } from './page-title.mjs';

const tokenKey = 'math-admin-token';
const AdminApp = lazy(() => import('./AdminApp.jsx'));

export default function AdminEntry() {
  const [token, setToken] = useState(() => localStorage.getItem(tokenKey) || '');
  const [session, setSession] = useState(null);
  const [account, setAccount] = useState('admin');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const changeToken = useCallback((nextToken) => {
    setToken(nextToken);
    setSession(null);
    setPassword('');
    setError('');
    applyPreferences(defaultPreferences);
  }, []);

  const clearSession = useCallback(
    (activeToken, { message = '', switchAccount = false } = {}) => {
      if (localStorage.getItem(tokenKey) !== activeToken) return;
      localStorage.removeItem(tokenKey);
      changeToken('');
      if (switchAccount) setAccount('');
      setError(message);
    },
    [changeToken],
  );

  useEffect(() => {
    if (!session) document.title = formatAdminTitle();
  }, [session]);

  useEffect(() => {
    const sync = (event) => {
      if (event.key === tokenKey && event.newValue !== token) changeToken(event.newValue || '');
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [token, changeToken]);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    const isCurrent = () => !controller.signal.aborted && localStorage.getItem(tokenKey) === token;

    async function restoreSession() {
      try {
        await requestJson('admin/me', {
          token,
          signal: controller.signal,
          errorMessage: '操作失败',
        });
        if (!isCurrent()) return;
        const result = await accountRequest(token);
        if (!isCurrent()) return;
        applyPreferences(result.preferences);
        setSession(result);
      } catch (error) {
        if (isCurrent()) clearSession(token, { message: error.message });
      }
    }

    restoreSession();
    return () => controller.abort();
  }, [token, clearSession]);

  async function login(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await requestJson('admin/login', {
        method: 'POST',
        body: { account, password },
        errorMessage: '操作失败',
      });
      localStorage.setItem(tokenKey, result.token);
      changeToken(result.token);
    } catch (error) {
      setError(
        error.message === 'Failed to fetch' ? '无法连接后端，请确认服务已启动' : error.message,
      );
    } finally {
      setBusy(false);
    }
  }

  if (!token) {
    return (
      <AdminInkLogin
        account={account}
        password={password}
        onAccount={setAccount}
        onPassword={setPassword}
        onSubmit={login}
        error={error}
        busy={busy}
      />
    );
  }
  if (!session) return <AdminStartup />;
  return (
    <Suspense fallback={<AdminStartup />}>
      <AdminApp
        key={token}
        token={token}
        initialAccount={session}
        onSessionEnd={(options) => clearSession(token, options)}
      />
    </Suspense>
  );
}
