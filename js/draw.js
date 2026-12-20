// לוח ציור, חיתוך קצה תחתון, וחיבור כל הקטעים לציור אחד ארוך.
// ציור נשמר כקווים (וקטורים): [צבע, עובי, מחק?, [x0,y0,x1,y1,...]] בקואורדינטות של לוח 600x800.

export const W = 600;
export const H = 800;
// מה שעובר לשחקן הבא: מוצאים את הנקודה הכי נמוכה שציירו בה משהו (לא חייבים לצייר עד סוף הדף),
// ולוקחים משם למעלה בערך 20% מגובה הציור. הפס הזה מוצג בראש הלוח של הבא בתור.
const SHARE = 0.2;
const MIN_S = 40;
const LEGACY_S = 240; // משחקים ישנים: 30% קבוע מתחתית הדף
export const PEN = ['#1d1a16', '#ff4632', '#2a4bd7', '#12a150', '#ffc400', '#ff8a00', '#8b5e3c', '#e8368f'];
export const SIZES = [4, 10, 24];

const HEX = /^#[0-9a-f]{6}$/i;

// ציור שמגיע מהשרת הוא קלט לא מהימן: בונים אותו מחדש רק ממספרים וצבעים תקינים
export function parseStrokes(src) {
  let a;
  try { a = typeof src === 'string' ? JSON.parse(src || '[]') : src; } catch { return []; }
  if (!Array.isArray(a)) return [];
  const out = [];
  for (const s of a.slice(0, 3000)) {
    if (!Array.isArray(s) || s.length < 4 || !Array.isArray(s[3])) continue;
    const p = s[3], pts = [];
    for (let i = 0; i + 1 < p.length && i < 40000; i += 2) {
      const x = +p[i], y = +p[i + 1];
      if (Number.isFinite(x) && Number.isFinite(y)) pts.push(x, y);
    }
    if (pts.length < 2) continue;
    out.push([HEX.test(s[0]) ? s[0] : '#1d1a16', Math.min(Math.max(+s[1] || 4, 1), 80), s[2] ? 1 : 0, pts]);
  }
  return out;
}

export function drawStrokes(ctx, strokes, dy = 0) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const [c, w, e, p] of strokes) {
    ctx.globalCompositeOperation = e ? 'destination-out' : 'source-over';
    ctx.strokeStyle = c;
    ctx.fillStyle = c;
    ctx.lineWidth = w;
    if (p.length <= 2) {
      ctx.beginPath();
      ctx.arc(p[0], p[1] + dy, w / 2, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.beginPath();
    ctx.moveTo(p[0], p[1] + dy);
    for (let i = 2; i < p.length - 2; i += 2) {
      ctx.quadraticCurveTo(p[i], p[i + 1] + dy, (p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2 + dy);
    }
    ctx.lineTo(p[p.length - 2], p[p.length - 1] + dy);
    ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';
}

// גבולות הציור (בלי מחק): איפה מתחיל ואיפה נגמר, כולל עובי הקו
export function extent(strokes) {
  let top = Infinity, bottom = -Infinity;
  for (const [, w, e, p] of strokes) {
    if (e) continue;
    for (let i = 1; i < p.length; i += 2) {
      top = Math.min(top, p[i] - w / 2);
      bottom = Math.max(bottom, p[i] + w / 2);
    }
  }
  if (bottom < top) return null;
  return { top: Math.max(top, 0), bottom: Math.min(bottom, H) };
}

// הקצה שעובר הלאה: [s, b, ...קווים]. b: איפה הציור נגמר. s: כמה מעליו רואים.
// נשמרים רק הקווים שעוברים בפס הזה.
export function tailOf(strokes) {
  const ex = extent(strokes);
  if (!ex) return [MIN_S, MIN_S];
  const b = Math.round(Math.max(ex.bottom, MIN_S));
  const s = Math.round(Math.min(Math.max((ex.bottom - ex.top) * SHARE, MIN_S), b));
  const lo = b - s;
  return [s, b, ...strokes.filter(([, w, , p]) => {
    if (p.length <= 2) return p[1] + w >= lo && p[1] - w <= b;
    for (let i = 3; i < p.length; i += 2) {
      if (Math.max(p[i - 2], p[i]) + w >= lo && Math.min(p[i - 2], p[i]) - w <= b) return true;
    }
    return false;
  })];
}

// קורא קצה בכל הפורמטים: [s, b, ...] (עכשיו), [s, ...] (קצה מתחתית הדף), או רק קווים (הכי ישן)
export function readTail(src) {
  let a;
  try { a = typeof src === 'string' ? JSON.parse(src || '[]') : src; } catch { a = []; }
  if (!Array.isArray(a)) a = [];
  const n = +a[0], m = +a[1];
  let s = LEGACY_S, b = H;
  if (typeof a[0] === 'number' && n >= 10 && n <= 400) {
    s = Math.round(n);
    if (typeof a[1] === 'number' && m >= s && m <= H + 8) b = Math.round(m);
  }
  return { s, b, strokes: parseStrokes(a) };
}

export class Pad {
  constructor(canvas, { tail = null, strokes = [], onChange = () => {} } = {}) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.tail = tail;
    this.strokes = strokes;
    this.onChange = onChange;
    this.color = PEN[0];
    this.size = SIZES[1];
    this.eraser = false;
    this.cur = null;
    this.k = 1;
    this.layer = document.createElement('canvas');
    this.work = document.createElement('canvas');
    this.tailLayer = document.createElement('canvas');
    this.down = this.down.bind(this);
    this.move = this.move.bind(this);
    this.up = this.up.bind(this);
    canvas.addEventListener('pointerdown', this.down);
    canvas.addEventListener('pointermove', this.move);
    canvas.addEventListener('pointerup', this.up);
    canvas.addEventListener('pointercancel', this.up);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    this.resize(true);
  }

  destroy() {
    this.ro.disconnect();
    this.cv.removeEventListener('pointerdown', this.down);
    this.cv.removeEventListener('pointermove', this.move);
    this.cv.removeEventListener('pointerup', this.up);
    this.cv.removeEventListener('pointercancel', this.up);
  }

  resize(force) {
    // clientWidth ולא getBoundingClientRect: הלוח נכנס עם אנימציה (סיבוב והזזה), והרוחב האמיתי לא משתנה בה
    const cssW = this.cv.clientWidth;
    if (!cssW) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const w = Math.round(cssW * dpr), h = Math.round(w * H / W);
    if (!force && w === this.cv.width && h === this.cv.height) return;
    for (const c of [this.cv, this.layer, this.work, this.tailLayer]) { c.width = w; c.height = h; }
    this.k = w / W;
    const tc = this.tailLayer.getContext('2d');
    tc.setTransform(this.k, 0, 0, this.k, 0, 0);
    if (this.tail) {
      const { s, b, strokes } = this.tail;
      tc.save();
      tc.beginPath();
      tc.rect(0, 0, W, s);
      tc.clip();
      drawStrokes(tc, strokes, -(b - s));
      tc.restore();
    }
    this.commit();
  }

  commit() {
    const c = this.layer.getContext('2d');
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.layer.width, this.layer.height);
    c.setTransform(this.k, 0, 0, this.k, 0, 0);
    drawStrokes(c, this.strokes);
    this.paint();
  }

  paint() {
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, this.cv.width, this.cv.height);
    ctx.drawImage(this.tailLayer, 0, 0);
    if (this.cur) {
      const w = this.work.getContext('2d');
      w.setTransform(1, 0, 0, 1, 0, 0);
      w.clearRect(0, 0, this.work.width, this.work.height);
      w.drawImage(this.layer, 0, 0);
      w.setTransform(this.k, 0, 0, this.k, 0, 0);
      drawStrokes(w, [this.cur]);
      ctx.drawImage(this.work, 0, 0);
    } else {
      ctx.drawImage(this.layer, 0, 0);
    }
  }

  pt(e) {
    const r = this.cv.getBoundingClientRect();
    const x = (e.clientX - r.left) * W / r.width;
    const y = (e.clientY - r.top) * H / r.height;
    return [Math.round(Math.min(Math.max(x, -8), W + 8)), Math.round(Math.min(Math.max(y, -8), H + 8))];
  }

  down(e) {
    if (this.cur || e.button > 0) return;
    e.preventDefault();
    try { this.cv.setPointerCapture(e.pointerId); } catch { /* old browsers */ }
    this.pid = e.pointerId;
    const [x, y] = this.pt(e);
    this.cur = this.eraser
      ? ['#000000', Math.round(this.size * 2.2), 1, [x, y]]
      : [this.color, this.size, 0, [x, y]];
    this.paint();
  }

  move(e) {
    if (!this.cur || e.pointerId !== this.pid) return;
    const evs = (e.getCoalescedEvents && e.getCoalescedEvents()) || [];
    const p = this.cur[3];
    for (const ev of evs.length ? evs : [e]) {
      const [x, y] = this.pt(ev);
      const lx = p[p.length - 2], ly = p[p.length - 1];
      if ((x - lx) ** 2 + (y - ly) ** 2 >= 4) p.push(x, y);
    }
    this.paint();
  }

  up(e) {
    if (!this.cur || e.pointerId !== this.pid) return;
    this.strokes.push(this.cur);
    this.cur = null;
    this.commit();
    this.onChange();
  }

  undo() {
    if (!this.strokes.length) return;
    this.strokes.pop();
    this.commit();
    this.onChange();
  }

  clear() {
    this.strokes = [];
    this.commit();
    this.onChange();
  }
}

// מחבר את כל הקטעים של שרשרת אחת: כל קטע מתחיל בדיוק בגובה של הפס שהשחקן ראה מהקטע הקודם
// (strip: גובה הפס, end: איפה הציור הקודם נגמר). קטע שדילגו עליו לא תופס מקום,
// כי השחקן שאחריו ראה את הקצה של הקטע שלפניו.
const PAD = 36;
export function renderCombined(segments, scale = 1) {
  const live = segments.filter((s) => !s.skipped);
  const offsets = [0];
  for (let i = 1; i < live.length; i++) offsets.push(offsets[i - 1] + live[i - 1].end - live[i - 1].strip);
  // כמה מכל קטע מציגים כשהוא האחרון שנחשף: עד הסוף שלו, עם קצת אוויר
  const bottoms = live.map((s, i) => offsets[i] + Math.min(H, s.end + PAD));
  const totalH = live.length ? Math.max(...bottoms) : H;
  const cv = document.createElement('canvas');
  cv.width = Math.round(W * scale);
  cv.height = Math.round(totalH * scale);
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, cv.width, cv.height);
  const layer = document.createElement('canvas');
  layer.width = cv.width;
  layer.height = Math.round(H * scale);
  const lc = layer.getContext('2d');
  live.forEach((s, i) => {
    lc.setTransform(1, 0, 0, 1, 0, 0);
    lc.clearRect(0, 0, layer.width, layer.height);
    lc.setTransform(scale, 0, 0, scale, 0, 0);
    drawStrokes(lc, s.strokes);
    ctx.drawImage(layer, 0, Math.round(offsets[i] * scale));
  });
  return { canvas: cv, totalH, offsets, bottoms, live };
}
