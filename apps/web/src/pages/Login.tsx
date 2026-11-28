import { useEffect, useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { SlipDrift } from '../components/SlipDrift';

/** 品牌盖章入场：CiteLedger 逐字盖到登记簿上 */
function StampTitle() {
  const letters = 'CiteLedger'.split('');
  return (
    <h1 className="login-hero-title" aria-label="CiteLedger">
      {letters.map((ch, i) => (
        <span key={i} className="stamp-letter" style={{ animationDelay: `${180 + i * 70}ms` }} aria-hidden="true">
          {ch}
        </span>
      ))}
    </h1>
  );
}

/** 演示票据：用真实语料里的三条制度原文，展示产品的签名能力（引用溯源） */
const DEMO_SLIPS = [
  {
    no: 1,
    title: '研发部技术规范',
    path: '部门规范 > 1. 代码评审',
    quote: '所有合并请求必须经过代码评审，至少一名高级工程师批准后方可合并。',
    date: '2026-11-28',
  },
  {
    no: 2,
    title: '信息安全红线',
    path: '公司制度 > 数据外发',
    quote: '向外部发送客户信息、源代码或财务数据的文件，必须走数据外发审批流程。',
    date: '2026-11-28',
  },
  {
    no: 3,
    title: '员工手册',
    path: '全员制度 > 试用期考核',
    quote: '试用期考核不通过的，延长试用期或依法解除劳动合同。',
    date: '2026-11-28',
  },
];

export default function Login() {
  const { login, me } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // 盖章被拒：报错时卡片抖动，动画结束后摘掉 class 以便下次触发
  const [shake, setShake] = useState(false);

  useEffect(() => {
    if (!shake) return;
    const timer = setTimeout(() => setShake(false), 420);
    return () => clearTimeout(timer);
  }, [shake]);

  if (me) {
    navigate('/', { replace: true });
    return null;
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await login(email.trim(), password);
      navigate((location.state as { from?: string } | null)?.from ?? '/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败');
      setShake(true); // 盖章被拒
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-stage">
      <SlipDrift />
      <div className="login-grid">
        <section className="login-hero">
          <div className="login-hero-mark" aria-hidden="true">
            C
          </div>
          <StampTitle />
          <p className="login-hero-sub">制度问题，有据可答。</p>
          <p className="login-hero-desc">
            每条回答都贴着编号票据——点一下，就翻回登记簿里的原文与版本。
          </p>
          <div className="login-slips" aria-hidden="true">
            {DEMO_SLIPS.map((s, i) => (
              <div key={s.no} className={`demo-slip demo-slip-${i + 1}`}>
                <div className="demo-slip-head">
                  <span className="demo-slip-no">{s.no}</span>
                  <span className="demo-slip-title">《{s.title}》</span>
                </div>
                <div className="demo-slip-path">{s.path}</div>
                <div className="demo-slip-quote">{s.quote}</div>
              </div>
            ))}
          </div>
        </section>

        <section className={`login-card card${shake ? ' shake' : ''}`}>
          <h1 className="login-title">登录知识库</h1>
          <p className="login-sub">按部门隔离权限，回答带引用溯源</p>
          <form className="login-form" onSubmit={submit}>
            <div>
              <label className="field-label" htmlFor="email">邮箱</label>
              <input
                id="email"
                className="input"
                type="email"
                autoComplete="username"
                placeholder="alice@a-dept.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="field-label" htmlFor="password">密码</label>
              <input
                id="password"
                className="input"
                type="password"
                autoComplete="current-password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
            {error && <div className="login-error">{error}</div>}
            <button className="btn btn-primary btn-seal" type="submit" disabled={busy}>
              {busy ? '盖章中…' : '登录'}
            </button>
          </form>
          {import.meta.env.DEV && (
            <div className="login-hint">
              种子账号（pnpm seed 生成，密码 <code>Passw0rd!123</code>）：
              <br />
              <code>alice@a-dept.com</code> 研发部成员 · <code>admin@nestkb.local</code> 管理员
              <br />
              <code>bob@b-dept.com</code> / <code>carol@b-dept.com</code> 人事部成员
            </div>
          )}
        </section>
      </div>
      <footer className="login-foot">CiteLedger · Enterprise Knowledge Base</footer>
    </div>
  );
}
