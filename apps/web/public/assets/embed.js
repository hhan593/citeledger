/**
 * CiteLedger 嵌入脚本（ROADMAP 方向 B）——零依赖 IIFE。
 *
 * 用法（内部门户页面）：
 *   <script src="https://<citeledger-host>/assets/embed.js"
 *           data-server="https://<citeledger-host>"
 *           data-secret="<EMBED_JWT_SECRET>" async></script>
 *
 * 行为：右下角浮出「问一问」气泡 → 点开加载 /kb/embed#s=<secret> 的 iframe；
 * iframe 内通过 postMessage 通知收起（citeledger-close）与令牌过期（citeledger-expired）。
 * 安全提示：secret 会出现在宿主页面的 DOM 属性里，仅适合内网/演示形态；
 * 生产升级路径见 docs/ROADMAP.md（门户后端签发短时 JWT）。
 */
(function () {
  'use strict';

  var script = document.currentScript;
  if (!script) return;
  var server = (script.getAttribute('data-server') || new URL(script.src).origin).replace(/\/$/, '');
  var secret = script.getAttribute('data-secret') || '';
  if (!secret) {
    console.warn('[CiteLedger] embed.js 缺少 data-secret，未启动');
    return;
  }

  var opened = false;
  var host = null; // Shadow DOM 宿主（气泡按钮）
  var frame = null; // 问答 iframe

  function ensureFrame() {
    if (frame) return frame;
    frame = document.createElement('iframe');
    frame.src = server + '/kb/embed#s=' + encodeURIComponent(secret);
    frame.setAttribute('title', 'CiteLedger 问答');
    frame.setAttribute('allow', 'clipboard-write');
    frame.style.cssText =
      'position:fixed;right:20px;bottom:96px;width:420px;max-width:calc(100vw - 40px);height:600px;max-height:calc(100vh - 120px);' +
      'border:1px solid rgba(43,35,24,0.18);border-radius:12px;box-shadow:0 12px 40px rgba(43,35,24,0.22);' +
      'background:#f5f1e6;z-index:2147483000;display:none;';
    document.body.appendChild(frame);
    return frame;
  }

  function setOpen(next) {
    opened = next;
    var f = ensureFrame();
    f.style.display = next ? 'block' : 'none';
    if (host) host.style.display = next ? 'none' : 'block';
  }

  // 监听 iframe 内部事件：收起 / 令牌过期（过期时重置 iframe，下次打开重新换票）
  window.addEventListener('message', function (e) {
    if (e.origin !== server) return;
    var type = e.data && e.data.type;
    if (type === 'citeledger-close') setOpen(false);
    if (type === 'citeledger-expired' && frame) {
      frame.remove();
      frame = null;
      setOpen(false);
    }
  });

  function mountButton() {
    host = document.createElement('div');
    host.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:2147483000;';
    var root = host.attachShadow({ mode: 'open' });

    var btn = document.createElement('button');
    btn.setAttribute('aria-label', '问一问 CiteLedger');
    btn.style.cssText =
      'display:flex;align-items:center;gap:8px;border:none;cursor:pointer;' +
      'background:#a03a2a;color:#f7f2e6;font:600 14px/1 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;' +
      'padding:13px 18px;border-radius:9999px;box-shadow:0 6px 20px rgba(43,35,24,0.3);' +
      'transition:transform 150ms ease-out,background 150ms ease-out;';
    btn.innerHTML =
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>' +
      '<span>问一问</span>';
    btn.addEventListener('mouseenter', function () {
      btn.style.background = '#8a2f22';
      btn.style.transform = 'translateY(-2px)';
    });
    btn.addEventListener('mouseleave', function () {
      btn.style.background = '#a03a2a';
      btn.style.transform = 'translateY(0)';
    });
    btn.addEventListener('click', function () {
      setOpen(!opened);
    });
    root.appendChild(btn);
    document.body.appendChild(host);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountButton);
  } else {
    mountButton();
  }
})();
