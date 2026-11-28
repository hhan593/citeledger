/**
 * 登录页背景：档案馆票据漂移（零依赖 canvas）。
 * 世界语言来自台账票据夹：牛皮票据片（装订虚线 + 台账行线 + 朱砂编号戳）
 * 缓缓上浮、轻微摇摆，带鼠标视差；隐藏页签时暂停，prefers-reduced-motion 时只画一帧。
 */
import { useEffect, useRef } from 'react';

interface Slip {
  x: number;
  y: number;
  w: number;
  h: number;
  rot: number;
  rotSpeed: number;
  speed: number;
  phase: number;
  depth: number; // 视差深度（越大随鼠标位移越多）
  alpha: number;
  no: number; // 编号戳
}

const KRAFT = '232,223,201';
const INK = '43,35,24';
const CINNABAR = '160,58,42';

export function SlipDrift() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    let width = 0;
    let height = 0;
    let slips: Slip[] = [];
    const mouse = { x: 0, y: 0, tx: 0, ty: 0 };

    const rand = (a: number, b: number): number => a + Math.random() * (b - a);

    const makeSlip = (initial: boolean): Slip => ({
      x: rand(-40, width + 40),
      y: initial ? rand(0, height) : height + rand(30, 120),
      w: rand(64, 116),
      h: rand(42, 74),
      rot: rand(-0.22, 0.22),
      rotSpeed: rand(-0.0012, 0.0012),
      speed: rand(0.12, 0.32),
      phase: rand(0, Math.PI * 2),
      depth: rand(5, 18),
      alpha: rand(0.16, 0.42),
      no: Math.floor(rand(1, 98)),
    });

    const resize = (): void => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.max(10, Math.min(16, Math.round((width * height) / 85000)));
      slips = Array.from({ length: count }, () => makeSlip(true));
    };

    const drawSlip = (s: Slip, px: number, py: number): void => {
      ctx.save();
      ctx.translate(s.x + px, s.y + py);
      ctx.rotate(s.rot);
      ctx.globalAlpha = s.alpha;
      // 牛皮片体
      ctx.fillStyle = `rgba(${KRAFT},1)`;
      ctx.strokeStyle = `rgba(${INK},0.16)`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(-s.w / 2, -s.h / 2, s.w, s.h, [0, 3, 3, 0]);
      ctx.fill();
      ctx.stroke();
      // 左缘装订虚线
      ctx.strokeStyle = `rgba(${INK},0.3)`;
      ctx.setLineDash([2.5, 2.5]);
      ctx.beginPath();
      ctx.moveTo(-s.w / 2 + 6, -s.h / 2 + 4);
      ctx.lineTo(-s.w / 2 + 6, s.h / 2 - 4);
      ctx.stroke();
      ctx.setLineDash([]);
      // 台账行线
      ctx.strokeStyle = `rgba(${INK},0.1)`;
      for (let ly = -s.h / 2 + 18; ly < s.h / 2 - 8; ly += 12) {
        ctx.beginPath();
        ctx.moveTo(-s.w / 2 + 12, ly);
        ctx.lineTo(s.w / 2 - 8, ly);
        ctx.stroke();
      }
      // 朱砂编号戳（右上角，微旋）
      ctx.translate(s.w / 2 - 13, -s.h / 2 + 11);
      ctx.rotate(0.09);
      ctx.strokeStyle = `rgba(${CINNABAR},0.75)`;
      ctx.strokeRect(-8, -6, 16, 12);
      ctx.fillStyle = `rgba(${CINNABAR},0.8)`;
      ctx.font = '600 7px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`№${String(s.no).padStart(2, '0')}`, 0, 0.5);
      ctx.restore();
    };

    const frame = (t: number): void => {
      // 视差缓动
      mouse.x += (mouse.tx - mouse.x) * 0.04;
      mouse.y += (mouse.ty - mouse.y) * 0.04;
      ctx.clearRect(0, 0, width, height);
      for (const s of slips) {
        s.y -= s.speed;
        s.x += Math.sin(t * 0.00035 + s.phase) * 0.14;
        s.rot += s.rotSpeed;
        if (s.y < -s.h - 60) slips[slips.indexOf(s)] = makeSlip(false);
        drawSlip(s, (mouse.x / width) * s.depth * 2, (mouse.y / height) * s.depth * 2);
      }
      raf = requestAnimationFrame(frame);
    };

    const onMouse = (e: MouseEvent): void => {
      mouse.tx = e.clientX - width / 2;
      mouse.ty = e.clientY - height / 2;
    };

    resize();
    if (reduced) {
      // 只画一帧静态票据，不动
      for (const s of slips) drawSlip(s, 0, 0);
    } else {
      raf = requestAnimationFrame(frame);
      window.addEventListener('mousemove', onMouse, { passive: true });
    }
    const onResize = (): void => {
      resize();
      if (reduced) {
        ctx.clearRect(0, 0, width, height);
        for (const s of slips) drawSlip(s, 0, 0);
      }
    };
    window.addEventListener('resize', onResize);
    const onVisibility = (): void => {
      if (reduced) return;
      cancelAnimationFrame(raf);
      if (!document.hidden) raf = requestAnimationFrame(frame);
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('mousemove', onMouse);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return <canvas ref={canvasRef} className="login-canvas" aria-hidden="true" />;
}
