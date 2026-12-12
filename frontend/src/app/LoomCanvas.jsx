/**
 * A handloom that weaves the AgriByte leaf. The shuttle crosses the warp once
 * per pass, laying `ROWS_PER_PASS` rows from the hem up, so the leaf grows from
 * its stem. One rAF clock drives shuttle, weft and beater, which keeps them in
 * step. Once woven, light sweeps the cloth until the component unmounts.
 * Decorative only: the caller provides the accessible status text.
 */
import { useEffect, useRef } from 'react';

const CELL = 7;
const COLS = 40;
const ROWS = 42;
const ROWS_PER_PASS = 3;
const PASS_MS = 165;
const PASSES = ROWS / ROWS_PER_PASS;

const SIDE = 64; // room for the shuttle to leave the cloth
const WARP = 84; // unwoven warp above the cloth
const FRINGE = 18;
const CLOTH_W = COLS * CELL;
const CLOTH_H = ROWS * CELL;
const WIDTH = CLOTH_W + SIDE * 2;
const HEIGHT = WARP + CLOTH_H + FRINGE;

/** Time to weave the whole cloth. */
export const WEAVE_MS = PASSES * PASS_MS;

const CREAM = ['#F8E8E6', '#DDC4C0'];
const ZARI = ['#F2A93B', '#C9821F'];

/** Read an accent triplet ("142 31 69") from the live theme. */
function themeColour(name, fallback) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return `rgb(${(value || fallback).split(/\s+/).join(',')})`;
}

/** Sample the logo geometry (48-unit viewBox, see LogoMark) into thread colours. */
function createPattern(ctx, ground) {
  const leaf = new Path2D('M11 37C11 19 19 11 37 11C37 29 29 37 11 37Z');
  // Branches run longer than in the logo so they stay distinct at thread resolution.
  const midrib = new Path2D('M15 33L33 15');
  const branches = new Path2D('M20 28V19M27 21H34');
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const cells = Array.from({ length: ROWS }, (_, row) =>
    Array.from({ length: COLS }, (_unused, col) => {
      if (row >= ROWS - 3 || row === 1 || col === 1 || col === COLS - 2) return ZARI;
      const x = col + 3;
      const y = row + 6;
      if (x >= 8 && x < 14 && y >= 34.5 && y < 40.5) return ZARI; // the "byte"
      if (x >= 37 || !ctx.isPointInPath(leaf, x, y)) return ground;
      ctx.lineWidth = 1.6;
      if (ctx.isPointInStroke(midrib, x, y)) return ground;
      ctx.lineWidth = 1;
      return ctx.isPointInStroke(branches, x, y) ? ground : CREAM;
    }),
  );
  ctx.restore();
  return cells;
}

/** Draw the finished cloth once; frames only copy the woven part of it. */
function createCloth(pattern, scale) {
  const cloth = document.createElement('canvas');
  cloth.width = CLOTH_W * scale;
  cloth.height = CLOTH_H * scale;
  const ctx = cloth.getContext('2d');
  ctx.scale(scale, scale);
  ctx.fillStyle = '#120C0B';
  ctx.fillRect(0, 0, CLOTH_W, CLOTH_H);
  pattern.forEach((cells, row) => cells.forEach(([light, dark], col) => {
    const weftOnTop = (row + col) % 2 === 0;
    ctx.fillStyle = weftOnTop ? light : dark;
    if (weftOnTop) ctx.fillRect(col * CELL, row * CELL + 0.75, CELL, CELL - 1.5);
    else ctx.fillRect(col * CELL + 0.75, row * CELL, CELL - 1.5, CELL);
  }));
  return cloth;
}

function drawShuttle(ctx, x, y) {
  ctx.fillStyle = '#E3B57A';
  ctx.beginPath();
  ctx.moveTo(x - 27, y);
  ctx.quadraticCurveTo(x - 13, y - 8, x, y - 8);
  ctx.quadraticCurveTo(x + 13, y - 8, x + 27, y);
  ctx.quadraticCurveTo(x + 13, y + 8, x, y + 8);
  ctx.quadraticCurveTo(x - 13, y + 8, x - 27, y);
  ctx.fill();
  ctx.fillStyle = '#4A2A1C';
  ctx.fillRect(x - 12, y - 3.5, 24, 7);
  ctx.fillStyle = CREAM[0];
  ctx.fillRect(x - 8, y - 2, 16, 4);
}

/** @param {{still?: boolean}} props `still` draws the finished cloth without motion */
export function LoomCanvas({ still = false }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext?.('2d');
    if (!ctx || typeof Path2D === 'undefined') return undefined; // no canvas: text status remains

    const scale = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = WIDTH * scale;
    canvas.height = HEIGHT * scale;
    const ground = [themeColour('--accent-700', '142 31 69'), themeColour('--accent-900', '110 21 51')];
    const cloth = createCloth(createPattern(ctx, ground), scale);

    function copyCloth(x, y, w, h) {
      if (w <= 0 || h <= 0) return;
      ctx.drawImage(cloth, x * scale, y * scale, w * scale, h * scale, SIDE + x, WARP + y, w, h);
    }

    function draw(elapsed) {
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.clearRect(0, 0, WIDTH, HEIGHT);

      const weaving = elapsed < WEAVE_MS;
      const pass = weaving ? Math.floor(elapsed / PASS_MS) : PASSES;
      const t = weaving ? (elapsed % PASS_MS) / PASS_MS : 0;
      const travel = (1 - Math.cos(Math.PI * t)) / 2;
      const fell = CLOTH_H - pass * ROWS_PER_PASS * CELL; // top edge of finished rows

      // Warp: alternate threads lift on every pass, fading out towards the top.
      const fade = ctx.createLinearGradient(0, 0, 0, WARP);
      fade.addColorStop(0, 'rgba(248,232,230,0)');
      fade.addColorStop(1, 'rgba(248,232,230,.75)');
      ctx.strokeStyle = fade;
      ctx.lineWidth = 1;
      for (let col = 0; col < COLS; col += 1) {
        const x = SIDE + (col + 0.5) * CELL;
        ctx.globalAlpha = (col + pass) % 2 === 0 ? 0.8 : 0.35;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, WARP + fell);
        ctx.stroke();
      }
      ctx.globalAlpha = 0.7;
      ctx.strokeStyle = ZARI[0];
      for (let col = 0; col < COLS; col += 2) {
        const x = SIDE + (col + 1) * CELL;
        ctx.beginPath();
        ctx.moveTo(x, WARP + CLOTH_H);
        ctx.lineTo(x, HEIGHT - (col % 4 === 0 ? 0 : 5));
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      copyCloth(0, fell, CLOTH_W, CLOTH_H - fell);

      if (weaving) {
        const bandH = ROWS_PER_PASS * CELL;
        const top = fell - bandH;
        const leftToRight = pass % 2 === 0;
        const progress = leftToRight ? travel : 1 - travel;
        const shuttleX = progress * (CLOTH_W + SIDE) - SIDE / 2;
        const edge = Math.min(CLOTH_W, Math.max(0, shuttleX));
        if (leftToRight) copyCloth(0, top, edge, bandH);
        else copyCloth(edge, top, CLOTH_W - edge, bandH);

        // Beater: swings down onto the fresh rows between passes.
        const beat = Math.abs(Math.cos(Math.PI * t)) ** 6;
        ctx.fillStyle = '#B98A5A';
        ctx.fillRect(SIDE - 14, WARP + top - 34 + beat * 26, CLOTH_W + 28, 5);

        drawShuttle(ctx, SIDE + shuttleX, WARP + top + bandH / 2);
      } else if (!still) {
        const sweep = ((elapsed - WEAVE_MS) % 1500) / 1500;
        const x = SIDE - 120 + sweep * (CLOTH_W + 240);
        const light = ctx.createLinearGradient(x - 60, 0, x + 60, 40);
        light.addColorStop(0, 'rgba(255,236,200,0)');
        light.addColorStop(0.5, 'rgba(255,236,200,.38)');
        light.addColorStop(1, 'rgba(255,236,200,0)');
        ctx.fillStyle = light;
        ctx.fillRect(SIDE, WARP, CLOTH_W, CLOTH_H);
      }
    }

    if (still) {
      draw(WEAVE_MS);
      return undefined;
    }
    let frame;
    let start;
    const tick = (now) => {
      start ??= now;
      draw(now - start);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [still]);

  return <canvas ref={canvasRef} aria-hidden="true" className="h-auto max-h-[58vh] w-auto max-w-full" style={{ aspectRatio: `${WIDTH} / ${HEIGHT}` }} width={WIDTH} height={HEIGHT} />;
}

export default LoomCanvas;
