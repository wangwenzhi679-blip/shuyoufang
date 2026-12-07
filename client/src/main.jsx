import AdminStartup from './AdminStartup.jsx';
import React from 'react';
import { createRoot } from 'react-dom/client';
// 保留原有样式层叠顺序，学生端和管理端的业务代码按入口加载。
import './auth-field-hints.css';
import './chapter-image-editor.css';
import './course-cover.css';
import './settings-paper.css';
import './announcements.css';
import './learning-overview.css';
import './search.css';
import './review-rhythm.css';
import './review-schedules.css';
import './document-zoom.css';
import './study-page-hero.css';
import './learning-plans.css';
import './style.css';
import './wrong-question-notes.css';
import './wrong-review.css';
import './review-polish.css';
import './editorial-theme.css';
import './account.css';
import './ink-cover.css';
import './atelier-theme.css';
import './home-refinement.css';
import './course-shelf.css';
import './course-form.css';
import './assistant-workspace.css';
import './assistant-upgrade.css';
import './assistant-polish.css';
import './student-dialogs.css';
import './resource-library.css';
import './reading-layout.css';
import './answer-states.css';

const isAdminPage = /^\/admin(?:\/|$)/.test(window.location.pathname);
const root = createRoot(document.getElementById('root'));

async function start() {
  if (isAdminPage) root.render(<AdminStartup />);
  try {
    const App = isAdminPage
      ? (await import('./AdminApp.jsx')).default
      : (await import('./StudentApp.jsx')).App;
    root.render(<App />);
  } catch {
    root.render(
      <div className="loading-screen" role="alert">
        <p>页面加载失败，请重新加载。</p>
        <button type="button" onClick={() => window.location.reload()}>
          重新加载
        </button>
      </div>,
    );
  }
}

start();
