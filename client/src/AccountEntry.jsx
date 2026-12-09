import React from 'react';
import { Settings } from 'lucide-react';

export function AccountEntry({ user, onProfile, onSettings }) {
  return (
    <div className="account-entry">
      <button className="account-identity" onClick={onProfile} aria-label="打开个人资料">
        <span className="account-avatar">
          {user.avatar ? <img src={user.avatar} alt="" /> : user.nickname?.slice(0, 1)}
        </span>
        <strong>{user.nickname}</strong>
      </button>
      <button className="account-gear" onClick={onSettings} title="设置" aria-label="打开设置">
        <Settings size={18} />
      </button>
    </div>
  );
}
