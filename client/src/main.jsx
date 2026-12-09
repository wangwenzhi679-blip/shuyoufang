import AdminStartup from './AdminStartup.jsx';
import RecoveryBoundary, { PageLoadError } from './RecoveryBoundary.jsx';
import React from 'react';
import { createRoot } from 'react-dom/client';
// 仅在首屏加载全局基础样式；登录页、学生工作区和管理端样式按入口拆包加载。
import './base.css';

const isAdminPage = /^\/admin(?:\/|$)/.test(window.location.pathname);
const root = createRoot(document.getElementById('root'));

async function start() {
  if (isAdminPage) root.render(<AdminStartup />);
  try {
    const App = isAdminPage
      ? (await import('./AdminEntry.jsx')).default
      : (await import('./StudentApp.jsx')).App;
    root.render(
      <RecoveryBoundary>
        <App />
      </RecoveryBoundary>,
    );
  } catch {
    root.render(<PageLoadError />);
  }
}

start();
