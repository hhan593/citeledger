import { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { BookOpenText, MessageSquareText, LogOut, ScrollText, FlaskConical, Gauge, Link2 } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { api } from '../lib/api';

const NAV = [
  { to: '/', label: '知识库问答', icon: MessageSquareText },
  { to: '/documents', label: '文档管理', icon: BookOpenText },
];

const ADMIN_NAV = [
  { to: '/admin/usage', label: '成本看板', icon: Gauge },
  { to: '/admin/retrieval', label: '检索调试', icon: ScrollText },
  { to: '/admin/eval', label: '评估回归', icon: FlaskConical },
];

export function Layout() {
  const { me, logout, refreshMe } = useAuth();
  const navigate = useNavigate();
  const [quotaPct, setQuotaPct] = useState(0);
  // 飞书绑定对话框：点开后才签发绑定码（10 分钟一次性）
  const [bindCode, setBindCode] = useState<{ code: string; expiresInSec: number } | null>(null);
  const [bindBusy, setBindBusy] = useState(false);
  const [bindError, setBindError] = useState<string | null>(null);

  useEffect(() => {
    if (!me) return;
    const used = me.department.quotaMonth - me.department.quotaRemaining;
    setQuotaPct(me.department.quotaMonth > 0 ? Math.min(100, (used / me.department.quotaMonth) * 100) : 0);
    // 问答后配额变化：路由切换时轻量刷新
    const timer = setInterval(() => void refreshMe(), 30_000);
    return () => clearInterval(timer);
  }, [me, refreshMe]);

  const openBindDialog = async (): Promise<void> => {
    setBindBusy(true);
    setBindError(null);
    try {
      setBindCode(await api<{ code: string; expiresInSec: number }>('/integrations/bindcode', { method: 'POST', body: {} }));
    } catch (err) {
      setBindError(err instanceof Error ? err.message : '获取绑定码失败');
    } finally {
      setBindBusy(false);
    }
  };

  if (!me) return null;
  const used = me.department.quotaMonth - me.department.quotaRemaining;

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">C</div>
          <div>
            <div className="brand-name">CiteLedger</div>
            <div className="brand-sub">企业知识库问答</div>
          </div>
        </div>

        <nav>
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'} className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}>
              <n.icon />
              <span>{n.label}</span>
            </NavLink>
          ))}
          {me.role === 'admin' && (
            <>
              <div className="nav-label">管理端</div>
              {ADMIN_NAV.map((n) => (
                <NavLink key={n.to} to={n.to} end={n.to === '/'} className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}>
                  <n.icon />
                  <span>{n.label}</span>
                </NavLink>
              ))}
            </>
          )}
        </nav>

        <div className="sidebar-foot">
          <div className="quota-line">
            <span>本月已用（元）</span>
            <span className="num">{used.toFixed(2)} / {me.department.quotaMonth.toFixed(0)}</span>
          </div>
          <div className="quota-bar">
            <div style={{ width: `${quotaPct}%` }} />
          </div>
          <div className="user-line">
            <div className="user-avatar">{me.email[0].toUpperCase()}</div>
            <div>
              <div className="user-name">{me.email.split('@')[0]}</div>
              <div className="user-dept">
                {me.department.name} · {me.role === 'admin' ? '管理员' : '成员'}
              </div>
            </div>
            <button
              className="logout-btn"
              title="飞书绑定"
              aria-label="飞书绑定"
              disabled={bindBusy}
              onClick={() => void openBindDialog()}
            >
              <Link2 />
            </button>
            <button
              className="logout-btn"
              title="退出登录"
              onClick={() => {
                logout();
                navigate('/login');
              }}
            >
              <LogOut />
            </button>
          </div>
        </div>
      </aside>
      <main className="main">
        <Outlet />
      </main>

      {bindCode && (
        <div className="overlay" onClick={() => setBindCode(null)}>
          <div className="dialog" role="dialog" aria-modal="true" aria-label="飞书绑定" onClick={(e) => e.stopPropagation()}>
            <div className="dialog-title">飞书绑定</div>
            <div className="dialog-message">
              把下面的绑定码发给飞书里的 CiteLedger 机器人（发送「绑定 {bindCode.code}」），即完成账号关联。
            </div>
            <div className="bind-code">{bindCode.code}</div>
            <div className="field-hint" style={{ textAlign: 'center' }}>
              10 分钟内有效 · 一次性 · 重发即作废旧码
            </div>
            <div className="dialog-foot">
              <button className="btn btn-primary" onClick={() => setBindCode(null)}>完成</button>
            </div>
          </div>
        </div>
      )}
      {bindError && (
        <div className="overlay" onClick={() => setBindError(null)}>
          <div className="dialog" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="dialog-title">获取绑定码失败</div>
            <div className="dialog-message">{bindError}</div>
            <div className="dialog-foot">
              <button className="btn btn-secondary" onClick={() => void openBindDialog()}>重试</button>
              <button className="btn btn-primary" onClick={() => setBindError(null)}>关闭</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
