import React from 'react';

export function PageLoadError() {
  return (
    <div className="loading-screen" role="alert">
      <p>页面加载失败，请重新加载。</p>
      <button type="button" onClick={() => window.location.reload()}>
        重新加载
      </button>
    </div>
  );
}

export default class RecoveryBoundary extends React.Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    const { children, label, allowReload } = this.props;
    if (!this.state.failed) return children;
    if (!label) return <PageLoadError />;
    return (
      <div className="reading-state" role="alert">
        <p>{label}暂时无法打开。</p>
        <button type="button" onClick={() => this.setState({ failed: false })}>
          重试
        </button>
        {allowReload && (
          <button className="outline-button" type="button" onClick={() => window.location.reload()}>
            重新加载页面
          </button>
        )}
      </div>
    );
  }
}
