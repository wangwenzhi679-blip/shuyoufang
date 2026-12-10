import AuthScreen from './AuthScreen.jsx';
import { requestJson as request, subscribeToUnauthorized } from './api-client.mjs';
import { applyPreferences } from './account-state.js';
import AnnouncementBanner from './AnnouncementBanner.jsx';
import { DEFAULT_TITLE } from './page-title.mjs';
import { useEffect, useRef, useState } from 'react';

export function loadSavedUser() {
  try {
    const savedUser = JSON.parse(localStorage.user || 'null');
    if (savedUser) {
      delete savedUser.grade;
      localStorage.user = JSON.stringify(savedUser);
    }
    return savedUser;
  } catch {
    localStorage.removeItem('user');
    return null;
  }
}

export function App() {
  const [mode, setMode] = useState('login');
  const [message, setMessage] = useState('');
  const [token, setToken] = useState(localStorage.token || '');
  const sessionToken = useRef(token);
  const [user, setUser] = useState(loadSavedUser);
  const [dashboard, setDashboard] = useState(null);
  const [Workspace, setWorkspace] = useState(null);
  const [loading, setLoading] = useState(Boolean(localStorage.token));
  const [pendingEmail, setPendingEmail] = useState('');

  const clearSession = (message = '') => {
    if (localStorage.getItem('token') === sessionToken.current) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
    }
    sessionToken.current = '';
    sessionStorage.removeItem('math-auth-active-view');
    sessionStorage.removeItem('math-auth-active-course');
    sessionStorage.removeItem('math-auth-active-chapter');
    setToken('');
    setUser(null);
    setDashboard(null);
    setLoading(false);
    setMode('login');
    setMessage(message);
    sessionStorage.removeItem('math-auth-view-owner');
    applyPreferences({});
    window.history.replaceState({}, '', window.location.pathname);
  };
  const logout = async (mode = 'logout', alreadyRevoked = false, message = '') => {
    const activeToken = sessionToken.current;
    if (!alreadyRevoked) {
      try {
        await request('auth/logout', { token: activeToken, method: 'POST' });
      } catch (e) {
        if (e.status !== 401) throw e;
      }
    }
    if (sessionToken.current === activeToken)
      clearSession(message || (mode === 'switch' ? '请登录其他账号' : ''));
  };
  const updateUser = (value) => {
    if (sessionToken.current !== token) return;
    setUser(value);
    setDashboard(value);
    localStorage.user = JSON.stringify(value);
  };
  const loadDashboard = async (activeToken) => {
    setLoading(true);
    try {
      const data = await request('auth/me', { token: activeToken });
      if (sessionToken.current !== activeToken) return;
      const { AccountWorkspace } = await import('./workspace-pre-styles.js')
        .then(() => import('./AccountWorkspace.jsx'))
        .catch(() => {
          throw new Error('学习空间加载失败，请刷新页面后重试。');
        });
      if (sessionToken.current !== activeToken) return;
      setWorkspace(() => AccountWorkspace);
      setDashboard(data);
      setUser(data);
      localStorage.user = JSON.stringify(data);
    } catch (error) {
      if (sessionToken.current !== activeToken) return;
      if (error.status === 401) clearSession('登录已失效，请重新登录。');
      else setMessage(error.message);
    } finally {
      if (sessionToken.current === activeToken) setLoading(false);
    }
  };
  useEffect(() => {
    let live = true;
    let checkingToken = '';
    const unsubscribe = subscribeToUnauthorized(async (requestToken) => {
      if (requestToken !== sessionToken.current || checkingToken === requestToken) return;
      checkingToken = requestToken;
      // 某些业务接口也会返回 401，以会话接口的响应为准。
      try {
        await request('auth/me', { token: requestToken });
      } catch (error) {
        if (live && error.status === 401 && sessionToken.current === requestToken)
          clearSession('登录已失效，请重新登录。');
      } finally {
        if (checkingToken === requestToken) checkingToken = '';
      }
    });
    const sync = (event) => {
      if (event.key === 'token' && sessionToken.current && event.newValue !== sessionToken.current)
        clearSession('登录状态已变化，请重新登录');
    };
    window.addEventListener('storage', sync);
    if (sessionToken.current) loadDashboard(sessionToken.current);
    return () => {
      live = false;
      unsubscribe();
      window.removeEventListener('storage', sync);
    };
  }, []);

  const openSession = async ({ token: newToken, user: signedInUser }) => {
    sessionToken.current = newToken;
    localStorage.token = newToken;
    localStorage.user = JSON.stringify(signedInUser);
    setToken(newToken);
    setUser(signedInUser);
    setMessage('登录成功，正在打开你的学习空间。');
    await loadDashboard(newToken);
  };

  const submitAuth = async (values) => {
    if (mode === 'login') {
      try {
        const data = await request('auth/login', { method: 'POST', body: values });
        await openSession(data);
      } catch (error) {
        if (error?.data?.needsEmailVerification) {
          setPendingEmail(error.data.email || '');
          setMode('verify');
          setMessage('该账号尚未完成邮箱验证，请输入验证码或点击“重发验证码”。');
          return;
        }
        throw error;
      }
      return;
    }
    if (mode === 'register') {
      const { confirmPassword, ...registerData } = values;
      if (registerData.password !== confirmPassword) throw new Error('两次输入的密码不一致');
      try {
        const data = await request('auth/register', { method: 'POST', body: registerData });
        setPendingEmail(data.email || registerData.email);
        setMode('verify');
        setMessage(
          data.mailDeliveryFailed
            ? data.message || '账号已创建，但验证邮件发送失败，请稍后重发验证码。'
            : '验证码已发送，请到邮箱查收。',
        );
      } catch (error) {
        if (error?.data?.needsEmailVerification) {
          setPendingEmail(error.data.email || registerData.email);
          setMode('verify');
          setMessage(error.message);
          return;
        }
        throw error;
      }
      return;
    }
    if (mode === 'verify') {
      await request('auth/verify-email', {
        method: 'POST',
        body: { email: values.email || pendingEmail, code: values.code },
      });
      setMode('login');
      setMessage('邮箱验证成功，请使用账号密码登录。');
      return;
    }
    if (mode === 'loginCodeRequest') {
      await request('auth/send-login-code', { method: 'POST', body: { email: values.email } });
      setPendingEmail(values.email);
      setMode('loginCode');
      setMessage('验证码已发送，请查看邮箱。');
      return;
    }
    if (mode === 'loginCode') {
      const data = await request('auth/login-code', {
        method: 'POST',
        body: { email: values.email || pendingEmail, code: values.code },
      });
      await openSession(data);
      return;
    }
    if (mode === 'forgot') {
      await request('auth/forgot-password', { method: 'POST', body: { email: values.email } });
      setPendingEmail(values.email);
      setMode('reset');
      setMessage('如果邮箱已绑定并完成验证，验证码已发送。');
      return;
    }
    if (values.password !== values.confirmPassword) throw new Error('两次输入的密码不一致');
    await request('auth/reset-password', {
      method: 'POST',
      body: { email: values.email || pendingEmail, code: values.code, password: values.password },
    });
    setMode('login');
    setMessage('密码已重置，请登录。');
  };

  const requestLoginCode = async (email) => {
    if (!email) throw new Error('请先填写邮箱');
    await request('auth/send-login-code', { method: 'POST', body: { email } });
    setPendingEmail(email);
    setMessage('验证码已发送，请查看邮箱。');
  };

  const resendVerificationCode = async (email) => {
    if (!email) throw new Error('请先填写邮箱');
    const data = await request('auth/resend-verification', { method: 'POST', body: { email } });
    setPendingEmail(email);
    setMessage(data.message || '验证码已重新发送，请查看邮箱。');
  };

  useEffect(() => {
    if (!(user && dashboard && Workspace)) document.title = DEFAULT_TITLE;
  }, [user, dashboard, Workspace]);

  if (token && loading && !dashboard)
    return (
      <div className="loading-screen" role="status">
        <img
          className="loading-screen-logo"
          src="/assets/brand/shuyoufang-icon-192.png"
          alt="数有方"
          width="68"
          height="68"
        />
        <p>正在打开学习空间…</p>
      </div>
    );
  if (user && dashboard && Workspace)
    return <Workspace token={token} user={user} logout={logout} onUser={updateUser} />;
  return (
    <>
      <AnnouncementBanner placement="login" />
      <AuthScreen
        mode={mode}
        pendingEmail={pendingEmail}
        setMode={(next) => {
          setMode(next);
          setMessage('');
        }}
        message={message}
        submit={submitAuth}
        requestLoginCode={requestLoginCode}
        resendVerificationCode={resendVerificationCode}
      />
    </>
  );
}
