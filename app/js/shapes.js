// Dessin des annotations. Coordonnées de 0 à 1 dans l'image : même rendu à l'écran et à l'export.
const px = (p, W, H) => [p[0] * W, p[1] * H];
const FONT = '"Segoe UI", -apple-system, "Helvetica Neue", Arial, sans-serif';
export const fontPx = (s, H) => (s.width * 6 + 14) * (H / 720);

export function drawShape(c, s, W, H) {
  const k = H / 720;
  const lw = Math.max(1, s.width * k);
  c.save();
  c.strokeStyle = s.color;
  c.fillStyle = s.color;
  c.lineWidth = lw;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.shadowColor = 'rgba(0,0,0,.6)';
  c.shadowBlur = 4 * k;
  if (s.type === 'pen') {
    c.beginPath();
    s.pts.forEach((p, i) => { const [x, y] = px(p, W, H); if (i) c.lineTo(x, y); else c.moveTo(x, y); });
    c.stroke();
  } else if (s.type === 'text') {
    c.font = `700 ${fontPx(s, H)}px ${FONT}`;
    c.textBaseline = 'top';
    c.lineWidth = Math.max(2, 5 * k);
    c.strokeStyle = 'rgba(0,0,0,.75)';
    c.shadowBlur = 0;
    const [x, y] = px(s.a, W, H);
    s.text.split('\n').forEach((l, i) => { const yy = y + i * fontPx(s, H) * 1.2; c.strokeText(l, x, yy); c.fillText(l, x, yy); });
  } else {
    const [x1, y1] = px(s.a, W, H);
    const [x2, y2] = px(s.b, W, H);
    const ang = Math.atan2(y2 - y1, x2 - x1);
    c.beginPath();
    if (s.type === 'ellipse') c.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.abs(x2 - x1) / 2, Math.abs(y2 - y1) / 2, 0, 0, Math.PI * 2);
    else if (s.type === 'rect' || s.type === 'zone') c.rect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
    else {
      const head = s.type.startsWith('arrow') ? Math.min(lw * 3 + 8 * k, Math.hypot(x2 - x1, y2 - y1)) : 0;
      if (s.type === 'arrowDash') c.setLineDash([lw * 2.6, lw * 2.4]);
      c.moveTo(x1, y1);
      c.lineTo(x2 - Math.cos(ang) * head * 0.8, y2 - Math.sin(ang) * head * 0.8);
      c.stroke();
      c.setLineDash([]);
      c.beginPath();
      if (head) {
        c.moveTo(x2, y2);
        c.lineTo(x2 - head * Math.cos(ang - 0.5), y2 - head * Math.sin(ang - 0.5));
        c.lineTo(x2 - head * Math.cos(ang + 0.5), y2 - head * Math.sin(ang + 0.5));
        c.closePath();
        c.fill();
        c.restore();
        return;
      }
      if (s.type === 'tbar') {
        const L = lw * 3 + 8 * k;
        c.moveTo(x2 + Math.sin(ang) * L, y2 - Math.cos(ang) * L);
        c.lineTo(x2 - Math.sin(ang) * L, y2 + Math.cos(ang) * L);
      }
    }
    if (s.type === 'zone') { c.save(); c.globalAlpha = 0.28; c.shadowBlur = 0; c.fill(); c.restore(); }
    c.stroke();
  }
  c.restore();
}

export function bounds(c, s, W, H) {
  let pts;
  if (s.type === 'pen') pts = s.pts.map((p) => px(p, W, H));
  else if (s.type === 'text') {
    c.save();
    c.font = `700 ${fontPx(s, H)}px ${FONT}`;
    const lines = s.text.split('\n');
    const w = Math.max(...lines.map((l) => c.measureText(l).width));
    c.restore();
    const [x, y] = px(s.a, W, H);
    pts = [[x, y], [x + w, y + lines.length * fontPx(s, H) * 1.2]];
  } else pts = [px(s.a, W, H), px(s.b, W, H)];
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return { x: Math.min(...xs), y: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) };
}
const segDist = (p, a, b) => {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l = dx * dx + dy * dy;
  const t = l ? Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
};
export function hit(c, s, x, y, W, H, tol) {
  const p = [x, y];
  if (s.type === 'pen') return s.pts.some((q, i) => i && segDist(p, px(s.pts[i - 1], W, H), px(q, W, H)) < tol);
  const b = bounds(c, s, W, H);
  const inBox = x > b.x - tol && x < b.x2 + tol && y > b.y - tol && y < b.y2 + tol;
  if (['text', 'zone', 'ellipse', 'rect'].includes(s.type)) return inBox;
  return segDist(p, px(s.a, W, H), px(s.b, W, H)) < tol;
}
export function moveShape(s, dx, dy) {
  if (s.pts) s.pts = s.pts.map((p) => [p[0] + dx, p[1] + dy]);
  if (s.a) s.a = [s.a[0] + dx, s.a[1] + dy];
  if (s.b) s.b = [s.b[0] + dx, s.b[1] + dy];
}

/** Bandeau du titre du clip, en bas à gauche. */
function drawTitle(c, text, color, W, H) {
  const f = H * 0.034;
  c.font = `600 ${f}px ${FONT}`;
  while (text.length > 4 && c.measureText(text).width > W * 0.8) text = `${text.slice(0, -2).trimEnd()}…`;
  const w = c.measureText(text).width;
  const x = H * 0.04;
  const y = H * 0.9;
  c.fillStyle = 'rgba(18,21,23,.82)';
  c.fillRect(x, y, w + f * 1.8, f * 1.8);
  c.fillStyle = color;
  c.fillRect(x, y, f * 0.35, f * 1.8);
  c.fillStyle = '#fff';
  c.textBaseline = 'middle';
  c.fillText(text, x + f, y + f * 0.92);
}
export async function toPng(W, H, { shapes = [], title, color }) {
  const cv = new OffscreenCanvas(W, H);
  const c = cv.getContext('2d');
  for (const s of shapes) drawShape(c, s, W, H);
  if (title) drawTitle(c, title, color, W, H);
  return new Uint8Array(await (await cv.convertToBlob({ type: 'image/png' })).arrayBuffer());
}
