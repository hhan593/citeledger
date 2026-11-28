import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { SendHorizontal } from 'lucide-react';
import { api, apiStream, setTokenOverride, UNAUTHORIZED_EVENT } from '../lib/api';
import { parseSseStream } from '../lib/sse';
import type { CitationDto } from '../lib/types';

interface EmbedMessage {
  role: 'user' | 'assistant';
  content: string;
  citations?: CitationDto[];
  meta?: string;
  streaming?: boolean;
}

/**
 * 嵌入问答页（/kb/embed，ROADMAP 方向 B）：
 * 供 embed.js 的 iframe 加载——无侧栏/导航/会话管理，URL hash 携带共享密钥换票。
 * 令牌走内存覆盖（不落 localStorage），会话为一次性（每次加载新建「嵌入问答」会话）。
 */
export default function EmbedChat() {
  const location = useLocation();
  const [messages, setMessages] = useState<EmbedMessage[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [authState, setAuthState] = useState<'pending' | 'ready' | 'failed'>('pending');
  const convIdRef = useRef<string | null>(null);
  const busyRef = useRef(false);
  const exchangedRef = useRef(false); // StrictMode 双挂载防重：换票只需一次
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef(input);
  inputRef.current = input;

  // 换票：URL hash #s=<共享密钥>（fragment 不进服务端日志；升级路径见 ROADMAP）
  useEffect(() => {
    if (exchangedRef.current) return;
    exchangedRef.current = true;
    const secret = new URLSearchParams(location.hash.replace(/^#/, '')).get('s');
    if (!secret) {
      setAuthState('failed');
      setError('缺少嵌入凭据（URL 需携带 #s=<密钥>）');
      return;
    }
    void (async () => {
      try {
        const tokens = await api<{ accessToken: string; refreshToken: string }>('/auth/embed', {
          body: { secret },
          retry: false,
        });
        setTokenOverride(tokens);
        setAuthState('ready');
      } catch (err) {
        exchangedRef.current = false; // 失败允许重试（宿主可重新拉起）
        setAuthState('failed');
        setError(err instanceof Error ? err.message : '嵌入凭据无效');
      }
    })();
    // 关闭浮窗与过期通知由宿主 embed.js 监听 postMessage
    return undefined;
  }, [location.hash]);

  // 流中断/401 时通知宿主收起（token 失效等场景）
  useEffect(() => {
    const onUnauthorized = (): void => window.parent.postMessage({ type: 'citeledger-expired' }, '*');
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, []);

  const stick = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distance < 120) el.scrollTo({ top: el.scrollHeight });
  }, []);

  useEffect(() => {
    stick();
  }, [messages, stick]);

  const send = async (): Promise<void> => {
    const question = inputRef.current.trim();
    if (!question || busyRef.current || authState !== 'ready') return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setInput('');
    setMessages((m) => [...m, { role: 'user', content: question }, { role: 'assistant', content: '', streaming: true }]);
    try {
      if (!convIdRef.current) {
        const conv = await api<{ id: string }>('/qa/conversations', { body: { title: '嵌入问答' } });
        convIdRef.current = conv.id;
      }
      const res = await apiStream(`/qa/conversations/${convIdRef.current}/messages`, { question, mode: 'rag' });
      let citations: CitationDto[] | undefined;
      let meta = '';
      for await (const ev of parseSseStream(res)) {
        if (ev.event === 'delta') {
          setMessages((m) => {
            const next = [...m];
            next[next.length - 1] = { ...next[next.length - 1], content: next[next.length - 1].content + ev.data.text };
            return next;
          });
        } else if (ev.event === 'citations') {
          citations = ev.data.citations;
        } else if (ev.event === 'done') {
          meta = `检索完成 · ${(ev.data.latencyMs / 1000).toFixed(1)}s`;
        } else if (ev.event === 'error') {
          throw new Error(ev.data.message);
        }
      }
      setMessages((m) => {
        const next = [...m];
        next[next.length - 1] = { ...next[next.length - 1], content: next[next.length - 1].content || '（无回答内容）', citations, meta, streaming: false };
        return next;
      });
    } catch (err) {
      // 错误就地落在回答槽位里（嵌入页没有独立横幅的空间）
      const message = err instanceof Error ? err.message : '请求失败';
      setMessages((m) => {
        const next = [...m];
        const last = next[next.length - 1];
        next[next.length - 1] = last.content
          ? { ...last, streaming: false }
          : { ...last, content: message, streaming: false };
        return next;
      });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <div className="embed-root">
      <header className="embed-head">
        <span className="embed-brand-mark" aria-hidden="true">C</span>
        <span className="embed-brand">CiteLedger</span>
        <button className="embed-close" title="收起" aria-label="收起" onClick={() => window.parent.postMessage({ type: 'citeledger-close' }, '*')}>
          ✕
        </button>
      </header>

      <div className="embed-scroll" ref={scrollRef}>
        {authState === 'failed' && <div className="embed-hint">{error}</div>}
        {authState === 'pending' && <div className="embed-hint">正在连接…</div>}
        {messages.length === 0 && authState === 'ready' && (
          <div className="embed-hint">
            问一个制度问题，回答带引用出处。
            <br />
            <span style={{ fontSize: 12 }}>来自 CiteLedger 知识库 · 按部门权限过滤</span>
          </div>
        )}
        <div className="embed-msgs">
          {messages.map((m, i) => (
            <div key={i} className={`embed-msg embed-msg-${m.role}`}>
              {m.role === 'user' ? (
                <div className="msg-user-bubble">{m.content}</div>
              ) : (
                <>
                  <div className="embed-answer">{m.content}</div>
                  {m.streaming && <span className="stream-cursor" />}
                  {m.citations && m.citations.length > 0 && (
                    <div className="citations">
                      {m.citations.map((c) => (
                        <div key={c.no} className="citation-card">
                          <span className="citation-stamp" title={`引用版本 v${c.versionNo}`}>v{c.versionNo}</span>
                          <div className="citation-head">
                            <span className="citation-no">{c.no}</span>
                            <span className="citation-title">《{c.title}》</span>
                          </div>
                          <div className="citation-path">{c.headingPath || '（无章节）'}</div>
                          <div className="citation-quote" style={{ marginTop: 4 }}>{c.quote}</div>
                        </div>
                      ))}
                    </div>
                  )}
                  {m.meta && <div className="embed-meta">{m.meta}</div>}
                </>
              )}
            </div>
          ))}
        </div>
      </div>

      <div className="embed-inputbar">
        <div className="embed-inputbox">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
            placeholder={authState === 'ready' ? '问点什么…（Enter 发送）' : '…'}
            disabled={authState !== 'ready' || busy}
            aria-label="问题输入框"
          />
          <button
            className="embed-send"
            onClick={() => void send()}
            disabled={busy || authState !== 'ready' || !input.trim()}
            aria-label="发送"
          >
            <SendHorizontal style={{ width: 15, height: 15 }} />
          </button>
        </div>
        {error && <div className="embed-error">{error}</div>}
      </div>
    </div>
  );
}
