// "המוח" של רובוטי הבדיקה: מה לכתוב ומה לצייר, כמו שחקן אנושי.
// במילים: מגיבים למילים שקיבלו (לפעמים מצטטים אותן), בלי לחזור על משפט שכבר נכתב במשחק.
// בציור: מסתכלים על הסוף של הציור הקודם (הפס בראש הדף) וממשיכים ממנו משהו הגיוני, ולא רק דמות:
// קווים פתוחים ממשיכים (צוואר לגוף, גבעול לעציץ, דפנות לבניין, אקווריום או מכונית),
// ותחתית סגורה מקבלת משהו שעומד מתחתיה או תלוי ממנה (גלגלים, שולחן, ים, קפיץ, עכביש).
// לא חייבים להגיע לסוף הדף: הבא בתור רואה את הסוף של מה שציירנו.
import { OPENERS, BOT_LINES, BOT_ENDINGS, BOT_ECHO, BOT_ECHO_END } from './content.js';
import { W, H } from './draw.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const chance = (p) => Math.random() < p;
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const clamp = (v, a, b) => Math.min(Math.max(v, a), b);

// ------------------------------------------------------------ כתיבה

let usedKey = '', used = new Set();

function fresh(list, key) {
  if (usedKey !== key) { usedKey = key; used = new Set(); }
  const left = list.filter((t) => !used.has(t));
  const t = pick(left.length ? left : list);
  used.add(t);
  return t;
}

// tail: שלוש המילים שהרובוט רואה. gameKey: כדי לא לחזור על אותו משפט באותו משחק
export function botText({ round, last, tail, gameKey }) {
  if (round === 0 || !tail) return fresh(OPENERS, gameKey);
  const t = String(tail || '').replace(/^[.…\s]+/, '').replace(/[.,!?…:;"׳״\s]+$/, '').trim();
  const echo = t && chance(0.5);
  if (last) {
    return echo ? fresh(BOT_ECHO_END, gameKey).replace('{t}', t) : fresh(BOT_ENDINGS, gameKey);
  }
  let text = echo ? fresh(BOT_ECHO, gameKey).replace('{t}', t) : fresh(BOT_LINES, gameKey);
  if (!echo && chance(0.3)) text += pick(['!', '...', '.']);
  return text;
}

// זמן "כתיבה": כמו אדם, לפי האורך
export const thinkMs = (mode, text) =>
  mode === 'words' ? 2500 + Math.min((text || '').length * 60, 5000) + rnd(0, 2000) : rnd(6000, 10000);

// ------------------------------------------------------------ ציור

const INK = '#1d1a16';
const BRIGHT = ['#ff4632', '#2a4bd7', '#12a150', '#ffc400', '#ff8a00', '#e8368f'];
const TAU = Math.PI * 2;

// בוחר אפשרות לפי משקל: [[משקל, פונקציה], ...]
function choose(opts) {
  let r = Math.random() * opts.reduce((n, [w]) => n + w, 0);
  for (const [w, f] of opts) { r -= w; if (r <= 0) return f; }
  return opts[opts.length - 1][1];
}

// קו "ביד": נקודות צפופות עם רעד קטן וחלק, כמו אצבע על מסך
function hand(pts, amp = 1.8) {
  const out = [];
  let ox = 0, oy = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i];
    out.push([x0 + ox, y0 + oy]);
    if (i === pts.length - 1) break;
    const [x1, y1] = pts[i + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 14));
    for (let k = 1; k < n; k++) {
      ox = clamp(ox + rnd(-amp, amp) * 0.6, -amp * 2, amp * 2);
      oy = clamp(oy + rnd(-amp, amp) * 0.6, -amp * 2, amp * 2);
      out.push([x0 + (x1 - x0) * k / n + ox, y0 + (y1 - y0) * k / n + oy]);
    }
  }
  return out;
}

const S = (color, w, pts, smooth = true) => [color, w, 0, (smooth ? hand(pts) : pts).flat().map((v) => Math.round(clamp(v, -8, Math.max(W, H) + 8)))];
const dot = (c, x, y, w = 12) => S(c, w, [[x, y], [x + 1, y + 1]], false);
const box = (c, w, x0, y0, x1, y1) => S(c, w, [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]);
const circle = (c, w, cx, cy, r) => S(c, w, ellipse(cx, cy, r, r, 0, 360, r > 40 ? 12 : 24));
const ground = (y, x0 = rnd(30, 70), x1 = rnd(530, 570)) => S('#12a150', 10, [[x0, y], [(x0 + x1) / 2, y + rnd(-4, 4)], [x1, y]]);

function ellipse(cx, cy, rx, ry, a0 = 0, a1 = 360, step = 12) {
  const pts = [];
  for (let a = a0; a <= a1 + 0.01; a += step) pts.push([cx + rx * Math.cos(a * Math.PI / 180), cy + ry * Math.sin(a * Math.PI / 180)]);
  return pts;
}

// קו גלי מ-(x0,y0) ל-(x1,y1): הגלים בניצב לכיוון הקו
function wave(x0, y0, x1, y1, amp = 14, n = 6) {
  const len = Math.hypot(x1 - x0, y1 - y0) || 1, nx = -(y1 - y0) / len, ny = (x1 - x0) / len;
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, o = i && i < n ? (i % 2 ? amp : -amp) : 0;
    pts.push([x0 + (x1 - x0) * t + nx * o, y0 + (y1 - y0) * t + ny * o]);
  }
  return pts;
}

// ממשיך קו מנקודת הקצה שלו עד (x1, y1), עם נטייה התחלתית בכיוון שהקו הגיע
const cont = (e, x1, y1, mid = []) => S(e.c, e.w, [[e.x, e.y - 3], [e.x + e.dx * 24, e.y + 24], ...mid, [x1, y1]]);

// ---------------------------------------------- מה רואים בפס שקיבלנו
// הפס הוא הסוף של הציור הקודם: התחתית שלו היא הנקודה הכי נמוכה שציירו.
// ends: קווים שיורדים ונגמרים פתוחים (צריך להמשיך אותם). bases: תחתית סגורה (משהו עומד או תלוי ממנה).
function look(tail) {
  const ends = [], bases = [];
  if (!tail?.strokes?.length) return { ends, bases };
  const s = tail.s, off = tail.b - s;
  for (const [c, w0, e, p] of tail.strokes) {
    if (e) continue;
    const w = clamp(w0, 4, 24), n = p.length;
    let bi = -1, by = -Infinity;
    for (let i = 0; i + 1 < n; i += 2) { const y = p[i + 1] - off; if (y <= s + w && y > by) { by = y; bi = i; } }
    if (bi < 0 || by < s * 0.45) continue;
    let len = 0;
    for (let i = 2; i + 1 < n; i += 2) len += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
    let steep = false, dx = 0;
    if ((bi === 0 || bi === n - 2) && n >= 4 && len >= 45) { // קווים קצרצרים (טיפות, קישוטים) הם לא קווים להמשיך
      const dir = bi === 0 ? 2 : -2;
      let j = bi;
      while (j + dir >= 0 && j + dir <= n - 2 && Math.hypot(p[j] - p[bi], p[j + 1] - p[bi + 1]) < 26) j += dir;
      const ddx = p[bi] - p[j], ddy = p[bi + 1] - p[j + 1];
      steep = ddy > 4 && ddy >= Math.abs(ddx) * 0.6;
      dx = steep ? clamp(ddx / ddy, -0.7, 0.7) : 0;
    }
    if (steep) {
      const x = p[bi];
      if (!ends.some((o) => Math.abs(o.x - x) < 12)) ends.push({ x, y: Math.min(by, s), dx, c, w });
    } else {
      let x0 = Infinity, x1 = -Infinity;
      for (let i = 0; i + 1 < n; i += 2) if (p[i + 1] - off >= by - 14) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); }
      if (len >= 30 || n <= 2) bases.push({ x0, x1, y: Math.min(by, s), c, w, ground: c === '#12a150' && x1 - x0 >= 300 });
    }
  }
  ends.sort((a, b) => a.x - b.x);
  bases.sort((a, b) => a.x0 - b.x0);
  const merged = [];
  for (const b of bases) {
    const m = merged[merged.length - 1];
    if (m && b.x0 <= m.x1 + 24) { m.x1 = Math.max(m.x1, b.x1); m.y = Math.max(m.y, b.y); m.ground = m.ground || b.ground; } else merged.push({ ...b });
  }
  return { ends: ends.slice(0, 8), bases: merged };
}

function group(es) {
  const pairs = [], singles = [];
  for (let i = 0; i < es.length;) {
    const a = es[i], b = es[i + 1];
    if (b && b.x - a.x >= 18 && b.x - a.x <= 170) { pairs.push([a, b]); i += 2; } else { singles.push(a); i += 1; }
  }
  return { pairs, singles };
}

// ---------------------------------------------- התחלה: משהו שלם, שנגמר איפה שבא לו

function head(out) {
  const cx = rnd(230, 370), cy = rnd(190, 260), R = rnd(95, 125);
  const neck = rnd(22, 32);
  const v = Math.floor(Math.random() * 4);
  const bottom = v === 2 ? cy + R : cy + Math.sqrt(R * R - neck * neck);
  if (v === 2) { // רובוט
    out.push(box(INK, 10, cx - R, cy - R, cx + R, cy + R));
    out.push(S(INK, 10, [[cx, cy - R], [cx, cy - R - 50]]), circle('#ff4632', 10, cx, cy - R - 62, 12));
    for (const ex of [cx - R * .45, cx + R * .45]) out.push(box('#2a4bd7', 10, ex - 20, cy - 32, ex + 20, cy + 4));
    out.push(S('#ff4632', 10, Array.from({ length: 7 }, (_, i) => [cx - R * .55 + i * R * .55 / 3, cy + R * .55 + (i % 2 ? -12 : 0)])));
  } else {
    out.push(S(INK, 10, ellipse(cx, cy, R, R)));
    const ey = cy - R * 0.15;
    if (v === 0) { // צילינדר ושפם
      out.push(S(INK, 10, [[cx - R * .95, cy - R * .85], [cx + R * .95, cy - R * .85]]));
      out.push(S(INK, 10, [[cx - R * .65, cy - R * .85], [cx - R * .6, cy - R * 1.7], [cx + R * .6, cy - R * 1.7], [cx + R * .65, cy - R * .85]]));
      out.push(S('#ff4632', 10, [[cx - R * .62, cy - R * 1.05], [cx + R * .62, cy - R * 1.05]]));
      for (const d of [-1, 1]) out.push(S(INK, 10, [[cx, cy + R * .3], [cx + d * R * .25, cy + R * .45], [cx + d * R * .55, cy + R * .38], [cx + d * R * .6, cy + R * .22]]));
    } else if (v === 1) { // שיער קוצני ומשקפיים
      const hair = [];
      for (let i = 0; i <= 10; i++) { const a = (200 + i * 14) * Math.PI / 180, r1 = i % 2 ? R * 1.25 : R * 0.95; hair.push([cx + r1 * Math.cos(a), cy + r1 * Math.sin(a)]); }
      out.push(S('#8b5e3c', 10, hair));
      out.push(circle(INK, 10, cx - R * .38, ey, 28), circle(INK, 10, cx + R * .38, ey, 28));
      out.push(S(INK, 10, [[cx - R * .38 + 28, ey], [cx + R * .38 - 28, ey]]));
    } else { // חתול
      for (const d of [-1, 1]) out.push(S(INK, 10, [[cx + d * R * .85, cy - R * .5], [cx + d * R * .7, cy - R * 1.35], [cx + d * R * .25, cy - R * .95]]));
      out.push(S('#e8368f', 10, ellipse(cx, cy + R * .12, 10, 7, 0, 360, 30)));
      for (const d of [-1, 1]) for (const k of [-1, 1]) out.push(S(INK, 4, [[cx + d * R * .2, cy + R * .2 + k * 8], [cx + d * R * .95, cy + R * .12 + k * 22]]));
    }
    if (v !== 1) for (const ex of [cx - R * .38, cx + R * .38]) out.push(dot(INK, ex, ey));
    out.push(S(INK, 10, ellipse(cx, cy + R * .35, R * .38, R * .22, 15, 165, 15)));
  }
  const yb = bottom + rnd(70, 150), flare = rnd(4, 16);
  for (const d of [-1, 1]) out.push(S(INK, 10, [[cx + d * neck, bottom - 4], [cx + d * neck, yb - 30], [cx + d * (neck + flare), yb]]));
}

function balloons(out) {
  const n = 1 + Math.floor(Math.random() * 3), hx = rnd(240, 360), hy = rnd(430, 560);
  for (let i = 0; i < n; i++) {
    const bx = hx + (i - (n - 1) / 2) * rnd(95, 120) + rnd(-15, 15), by = rnd(150, 230), c = pick(BRIGHT);
    out.push(S(c, 10, ellipse(bx, by, 55, 68)));
    out.push(S(c, 10, [[bx - 9, by + 80], [bx, by + 68], [bx + 9, by + 80], [bx - 9, by + 80]]));
    out.push(dot('#fff', bx - 22, by - 30, 10));
    out.push(S(INK, 4, [[bx, by + 80], [(bx + hx) / 2 + rnd(-15, 15), (by + hy) / 2], [hx, hy]]));
  }
  if (chance(0.6)) out.push(S(INK, 4, [[hx, hy], [hx + rnd(-20, 20), hy + rnd(60, 110)]]));
}

function house(out) {
  const cx = rnd(250, 350), hw = rnd(120, 165), top = rnd(70, 130), eave = top + rnd(130, 170);
  const c = pick(['#ff4632', '#8b5e3c']);
  out.push(S(c, 10, [[cx - hw - 25, eave], [cx, top], [cx + hw + 25, eave], [cx - hw - 25, eave]]));
  out.push(box(INK, 10, cx + hw * .45, top + 40, cx + hw * .7, top + 85));
  for (let k = 0; k < 3; k++) out.push(S('#a9a9a9', 6, ellipse(cx + hw * .58 + k * 14, top + 20 - k * 30, 14 + k * 4, 10 + k * 3)));
  const yb = eave + rnd(150, 230);
  for (const d of [-1, 1]) out.push(S(INK, 10, [[cx + d * hw, eave], [cx + d * hw, yb]]));
  out.push(box('#2a4bd7', 10, cx - 45, eave + 35, cx + 45, eave + 105), S('#2a4bd7', 6, [[cx, eave + 35], [cx, eave + 105]]));
}

function rocket(out) {
  const cx = rnd(250, 350), hw = rnd(48, 62), top = rnd(60, 110), sh = top + rnd(140, 170);
  out.push(S('#ff4632', 10, [[cx - hw, sh], [cx - hw * .6, top + 50], [cx, top], [cx + hw * .6, top + 50], [cx + hw, sh], [cx - hw, sh]]));
  const yb = sh + rnd(160, 240);
  for (const d of [-1, 1]) out.push(S(INK, 10, [[cx + d * hw, sh], [cx + d * hw, yb]]));
  out.push(circle('#2a4bd7', 10, cx, sh + 60, 24));
  out.push(S('#ffc400', 10, [[cx - hw, sh + 110], [cx + hw, sh + 110]]));
}

function iceCream(out) {
  const cx = rnd(250, 350), r = rnd(70, 90), cy = rnd(170, 230), c = pick(['#e8368f', '#8b5e3c', '#12a150']);
  const scoop = [];
  for (let a = 180; a <= 360; a += 10) scoop.push([cx + r * Math.cos(a * Math.PI / 180), cy + r * Math.sin(a * Math.PI / 180)]);
  for (let i = 0; i <= 6; i++) scoop.push([cx + r - i * r / 3, cy + 10 + (i % 2 ? 16 : 0)]);
  out.push(S(c, 10, scoop));
  out.push(circle('#ff4632', 10, cx + rnd(-10, 10), cy - r - 12, 14), S('#12a150', 4, [[cx, cy - r - 24], [cx + 14, cy - r - 46]]));
  for (let k = 0; k < 5; k++) out.push(dot(pick(BRIGHT), cx + rnd(-r * .6, r * .6), cy - rnd(10, r * .7), 8));
  const yb = cy + 10 + rnd(150, 210), nb = rnd(18, 26);
  for (const d of [-1, 1]) out.push(S('#ff8a00', 10, [[cx + d * (r - 6), cy + 12], [cx + d * nb, yb]]));
  for (let k = 1; k <= 3; k++) out.push(S('#ff8a00', 4, [[cx - r + 20 + k * 25, cy + 20], [cx - r + 40 + k * 22, cy + 90]]));
}

function mushroom(out) {
  const cx = rnd(250, 350), r = rnd(120, 150), cy = rnd(230, 270);
  out.push(S('#ff4632', 10, [...ellipse(cx, cy, r, r * .8, 180, 360), [cx - r, cy]]));
  for (let k = 0; k < 4; k++) out.push(circle('#ffffff', 10, cx + (k - 1.5) * r * .42, cy - rnd(25, r * .55), rnd(10, 16)));
  out.push(circle(INK, 10, cx + (0.5 - 1.5) * r * .42, cy - 40, 16));
  const sw = rnd(32, 44), yb = cy + rnd(140, 220);
  for (const d of [-1, 1]) out.push(S(INK, 10, [[cx + d * sw, cy], [cx + d * (sw + 6), yb]]));
  out.push(dot(INK, cx - 12, cy + 40), dot(INK, cx + 12, cy + 40), S(INK, 6, ellipse(cx, cy + 58, 14, 8, 20, 160, 20)));
}

function sun(out) {
  const cx = rnd(250, 350), cy = rnd(200, 260), r = rnd(70, 90);
  out.push(circle('#ffc400', 12, cx, cy, r));
  out.push(dot(INK, cx - 25, cy - 15), dot(INK, cx + 25, cy - 15), S(INK, 6, ellipse(cx, cy + 12, 30, 18, 20, 160, 20)));
  for (let a = 0; a < 360; a += 45) {
    const t = a * Math.PI / 180, len = a === 90 ? rnd(110, 160) : rnd(50, 75);
    out.push(S('#ff8a00', 10, [[cx + (r + 18) * Math.cos(t), cy + (r + 18) * Math.sin(t)], [cx + (r + 18 + len) * Math.cos(t), cy + (r + 18 + len) * Math.sin(t)]]));
  }
}

function cloudRain(out) {
  const cx = rnd(260, 340), cy = rnd(170, 220), w = rnd(150, 190);
  const pts = [];
  const bumps = [[-w, 0, 50], [-w * .5, -45, 65], [w * .1, -60, 70], [w * .65, -30, 60], [w, 5, 45]];
  for (const [dx, dy, r] of bumps) pts.push(...ellipse(cx + dx, cy + dy, r, r * .8, 150, 390, 20));
  pts.push([cx - w, cy + 30]);
  out.push(S('#2a4bd7', 10, [[cx - w, cy + 30], ...pts.filter((p) => p[1] < cy + 30), [cx + w, cy + 30], [cx - w, cy + 30]]));
  const n = 3 + Math.floor(Math.random() * 3);
  for (let i = 0; i < n; i++) {
    const x = cx - w * .7 + i * (w * 1.4) / (n - 1), y0 = cy + 60 + rnd(0, 30);
    out.push(S('#2a4bd7', 6, [[x, y0], [x - 8, y0 + rnd(70, 140)]]));
  }
}

function flower(out) {
  const cx = rnd(240, 360), cy = rnd(170, 230), c = pick(['#e8368f', '#ff4632', '#2a4bd7', '#ff8a00']);
  for (let k = 0; k < 6; k++) { const t = k * TAU / 6; out.push(S(c, 10, ellipse(cx + 48 * Math.cos(t), cy + 48 * Math.sin(t), 30, 30, 0, 360, 30))); }
  out.push(circle('#ffc400', 12, cx, cy, 24));
  const yb = cy + rnd(220, 330);
  out.push(S('#12a150', 10, [[cx, cy + 80], [cx + rnd(-15, 15), (cy + yb) / 2], [cx + rnd(-10, 10), yb]]));
  const ly = cy + rnd(130, 170);
  out.push(S('#12a150', 10, [[cx, ly], [cx + 50, ly - 30], [cx + 75, ly - 10], [cx + 30, ly + 15], [cx, ly]]));
}

function jellyfish(out) {
  const cx = rnd(250, 350), cy = rnd(200, 250), r = rnd(110, 135), c = pick(['#e8368f', '#2a4bd7', '#12a150']);
  out.push(S(c, 10, [...ellipse(cx, cy, r, r * .75, 180, 360), ...wave(cx + r, cy, cx - r, cy, 8, 8)]));
  out.push(dot(INK, cx - 30, cy - 30), dot(INK, cx + 30, cy - 30), S(INK, 6, ellipse(cx, cy - 10, 20, 12, 20, 160, 30)));
  const n = 4 + Math.floor(Math.random() * 2);
  for (let i = 0; i < n; i++) {
    const x = cx - r * .75 + i * (r * 1.5) / (n - 1);
    out.push(S(c, 6, wave(x, cy + 8, x + rnd(-20, 20), cy + rnd(170, 260), 12, 6)));
  }
}

function starter(out) {
  choose([[3, head], [2, balloons], [2, house], [1.5, rocket], [1.5, iceCream], [1.5, mushroom], [1, sun], [1.5, cloudRain], [1.5, flower], [1.5, jellyfish]])(out);
}

// ---------------------------------------------- המשך מזוג קווים צר (צוואר, גבעול עבה, גזע...)

// גוף: כתפיים, ידיים, פרט על הבגד, ורגליים (בסבב האחרון עם נעליים)
function torso(out, a, b, last) {
  const nw = b.x - a.x;
  const bw = clamp(nw * 1.9, 90, 150);
  const cx = clamp((a.x + b.x) / 2, bw + 70, W - bw - 70), shift = (cx - (a.x + b.x) / 2) * 0.3;
  const ys = Math.max(a.y, b.y) + rnd(20, 45), sy = ys + rnd(30, 45), wy = sy + rnd(190, 250);
  const c = a.c, w = a.w;
  out.push(cont(a, a.x + shift, ys), cont(b, b.x + shift, ys));
  const L = cx - bw, R = cx + bw;
  out.push(S(c, w, [[a.x + shift, ys], [L, sy], [L + rnd(-8, 12), wy], [R + rnd(-12, 8), wy], [R, sy], [b.x + shift, ys]]));
  const pose = Math.floor(Math.random() * 3);
  for (const d of [-1, 1]) {
    const sx = d < 0 ? L : R;
    let pts;
    if (pose === 0 || (pose === 1 && d > 0)) pts = [[sx, sy + 5], [sx + d * rnd(35, 55), sy + rnd(90, 120)], [sx + d * rnd(40, 65), sy + rnd(170, 210)]];
    else if (pose === 1) pts = [[sx, sy + 5], [sx + d * rnd(55, 80), sy - rnd(30, 60)], [sx + d * rnd(65, 90), sy - rnd(90, 120)]];
    else pts = [[sx, sy + 5], [sx + d * rnd(60, 85), sy + rnd(80, 100)], [sx + d * 4, sy + rnd(150, 170)]];
    out.push(S(c, w, pts));
    const [hx, hy] = pts[pts.length - 1];
    if (pose !== 2) out.push(circle(c, w, hx, hy, 18));
  }
  const deco = Math.floor(Math.random() * 3);
  if (deco === 0) out.push(S('#ff4632', 10, [[cx, ys + 8], [cx - 16, ys + 40], [cx, ys + rnd(140, 180)], [cx + 16, ys + 40], [cx, ys + 8]]));
  else if (deco === 1) { const col = pick(BRIGHT); for (let y = sy + 45; y < wy - 20; y += rnd(45, 60)) out.push(S(col, 10, [[L + 12, y], [R - 12, y + rnd(-5, 5)]])); }
  else for (let y = sy + 50; y < wy - 25; y += 50) out.push(dot(c, cx, y));
  const lw = clamp(nw * 0.85, 32, 54), off = bw * 0.48, ly = wy + rnd(150, 230);
  const skates = last && chance(0.3), col = pick(['#ff4632', '#8b5e3c', '#2a4bd7', INK]);
  for (const d of [-1, 1]) {
    const xl = cx + d * off - lw / 2, xr = cx + d * off + lw / 2, k = d * rnd(0, 12);
    out.push(S(c, w, [[xl, wy], [xl + k, ly]]), S(c, w, [[xr, wy], [xr + k, ly]]));
    if (last) footwear(out, xl + k, xr + k, ly, d, col, skates);
  }
  if (last) out.push(ground(ly + (skates ? 90 : 70)));
  return { L: L - 30, R: R + 30, x: (a.x + b.x) / 2, ys };
}

function rocketBody(out, a, b, last) {
  const y0 = Math.max(a.y, b.y), yb = y0 + rnd(200, 280), cx = (a.x + b.x) / 2, hw = (b.x - a.x) / 2;
  out.push(cont(a, a.x, yb), cont(b, b.x, yb), S(a.c, a.w, [[a.x, yb], [b.x, yb]]));
  out.push(circle('#2a4bd7', 10, cx, y0 + 70, clamp(hw * 0.5, 12, 30)));
  for (const [e, d] of [[a, -1], [b, 1]]) out.push(S('#ff4632', 10, [[e.x, yb - 90], [e.x + d * 55, yb + 10], [e.x, yb]]));
  for (let k = -1; k <= 1; k++) out.push(S(k ? '#ff8a00' : '#ff4632', 10, [[cx + k * hw * .5, yb + 8], [cx + k * hw * .6 - 8, yb + 40], [cx + k * hw * .5 + 6, yb + 70], [cx + k * hw * .55, yb + rnd(95, 130)]]));
  if (last) for (let k = 0; k < 3; k++) out.push(S('#a9a9a9', 6, ellipse(cx + (k - 1) * 70, yb + 160, 45, 28)));
}

function vase(out, a, b, last) {
  const y0 = Math.max(a.y, b.y), cx = (a.x + b.x) / 2, hw = (b.x - a.x) / 2;
  const bw = clamp(hw * 2.6, 80, 170), y1 = y0 + rnd(30, 60), yb = y1 + rnd(200, 270);
  for (const [e, d] of [[a, -1], [b, 1]]) out.push(cont(e, e.x, y1, []), S(e.c, e.w, [[e.x, y1], [cx + d * bw, y1 + 90], [cx + d * bw * .95, yb - 60], [cx + d * bw * .6, yb]]));
  out.push(S(a.c, a.w, [[cx - bw * .6, yb], [cx + bw * .6, yb]]));
  const col = pick(BRIGHT);
  out.push(S(col, 10, wave(cx - bw * .85, y1 + 125, cx + bw * .85, y1 + 125, 10, 8)));
  out.push(S(col, 10, [[cx - bw * .85, y1 + 160], [cx + bw * .85, y1 + 160]]));
  if (last) out.push(S('#8b5e3c', 10, [[cx - bw - 90, yb + 4], [cx + bw + 90, yb + 4]]));
}

function trunk(out, a, b, last) {
  const y0 = Math.max(a.y, b.y), yb = y0 + rnd(220, 320), cx = (a.x + b.x) / 2;
  out.push(cont(a, a.x - 6, yb), cont(b, b.x + 6, yb));
  const by = y0 + rnd(60, 110), d = chance(0.5) ? 1 : -1, ex = d > 0 ? b.x : a.x;
  out.push(S(a.c, a.w, [[ex, by], [ex + d * 90, by - 40]]), S(a.c, a.w, [[ex, by + 30], [ex + d * 90, by - 10]]));
  out.push(S('#12a150', 10, ellipse(ex + d * 115, by - 30, 32, 22)));
  out.push(S(INK, 10, ellipse(cx, y0 + 150, 16, 22)));
  if (chance(0.5)) { out.push(dot('#8b5e3c', cx - 6, y0 + 150, 8)); }
  for (const k of [-1, 1]) out.push(S(a.c, a.w, [[k < 0 ? a.x - 6 : b.x + 6, yb], [cx + k * rnd(80, 110), yb + rnd(25, 40)]]));
  out.push(S(a.c, a.w, [[cx, yb], [cx + rnd(-10, 10), yb + 45]]));
  if (last || chance(0.5)) out.push(ground(yb + 10));
}

// ---------------------------------------------- המשך משני קווים רחוקים (קירות, דפנות)

function building(out, a, b, last) {
  const y0 = Math.max(a.y, b.y), yb = Math.min(y0 + rnd(260, 380), 760);
  out.push(cont(a, a.x, yb), cont(b, b.x, yb), S(a.c, a.w, [[a.x, yb], [b.x, yb]]));
  const col = pick(['#2a4bd7', '#ff8a00', '#12a150']), ww = (b.x - a.x) * 0.18;
  for (let y = y0 + 40; y + 50 < yb - 110; y += rnd(90, 120)) for (const t of [0.28, 0.72]) {
    const x = a.x + (b.x - a.x) * t;
    out.push(box(col, 10, x - ww / 2, y, x + ww / 2, y + 48));
  }
  const cx = (a.x + b.x) / 2;
  out.push(S('#8b5e3c', 10, [[cx - 30, yb], [cx - 30, yb - 95], [cx + 30, yb - 95], [cx + 30, yb]]), dot(INK, cx + 16, yb - 48, 10));
  if (last || chance(0.6)) out.push(ground(yb + 4));
}

function gift(out, a, b, last) {
  const y0 = Math.max(a.y, b.y), yb = y0 + rnd(150, 230), cx = (a.x + b.x) / 2, col = pick(BRIGHT);
  out.push(cont(a, a.x, yb), cont(b, b.x, yb), S(a.c, a.w, [[a.x, yb], [b.x, yb]]));
  out.push(S(col, 12, [[cx, y0 + 6], [cx, yb]]), S(col, 12, [[a.x, (y0 + yb) / 2], [b.x, (y0 + yb) / 2]]));
  out.push(S(col, 10, [[cx, y0 + 20], [cx - 45, y0 + 50], [cx - 40, y0 + 6], [cx, y0 + 20], [cx + 45, y0 + 50], [cx + 40, y0 + 6], [cx, y0 + 20]]));
  if (last) out.push(S('#8b5e3c', 10, [[a.x - 80, yb + 4], [b.x + 80, yb + 4]]));
}

function aquarium(out, a, b, last) {
  const y0 = Math.max(a.y, b.y), yb = y0 + rnd(200, 280);
  out.push(cont(a, a.x, yb), cont(b, b.x, yb), S(a.c, a.w, [[a.x, yb], [b.x, yb]]));
  out.push(S('#2a4bd7', 6, wave(a.x + 8, y0 + 30, b.x - 8, y0 + 30, 6, 10)));
  const n = (b.x - a.x) > 220 ? 2 : 1;
  for (let i = 0; i < n; i++) {
    const fx = a.x + (b.x - a.x) * (i + 1) / (n + 1), fy = y0 + rnd(90, yb - y0 - 70), d = chance(0.5) ? 1 : -1, c = pick(['#ff8a00', '#ff4632', '#ffc400']);
    out.push(S(c, 10, ellipse(fx, fy, 34, 20)), S(c, 10, [[fx - d * 34, fy], [fx - d * 58, fy - 18], [fx - d * 58, fy + 18], [fx - d * 34, fy]]), dot(INK, fx + d * 16, fy - 5, 8));
    for (let k = 0; k < 3; k++) out.push(circle('#2a4bd7', 4, fx + d * (44 + k * 6), fy - 30 - k * 26, 6 + k * 2));
  }
  out.push(S('#12a150', 10, wave(a.x + 30, yb, a.x + 36, yb - 80, 8, 4)), S('#ffc400', 10, wave(a.x + 10, yb - 10, b.x - 10, yb - 10, 5, 12)));
  if (last) out.push(S('#8b5e3c', 10, [[a.x - 60, yb + 4], [b.x + 60, yb + 4]]));
}

function car(out, a, b, last) {
  const y0 = Math.max(a.y, b.y), y1 = y0 + rnd(30, 60), yb = y1 + rnd(90, 120);
  const L = clamp(a.x - rnd(80, 110), 20, a.x), R = clamp(b.x + rnd(80, 110), b.x, W - 20), c = pick(['#ff4632', '#2a4bd7', '#12a150']);
  out.push(cont(a, a.x - 10, y1), cont(b, b.x + 10, y1));
  out.push(S(c, 10, [[a.x - 10, y1], [L + 20, y1], [L, y1 + 30], [L, yb], [R, yb], [R, y1 + 30], [R - 20, y1], [b.x + 10, y1]]));
  for (const x of [L + (R - L) * .22, R - (R - L) * .22]) out.push(circle(INK, 12, x, yb + 6, 34), dot('#a9a9a9', x, yb + 6, 16));
  out.push(dot('#ffc400', R - 12, y1 + 45, 18));
  if (last || chance(0.5)) out.push(ground(yb + 42));
}

function cup(out, a, b, last) {
  const y0 = Math.max(a.y, b.y), yb = y0 + rnd(150, 210), inset = (b.x - a.x) * 0.1;
  out.push(cont(a, a.x + inset, yb), cont(b, b.x - inset, yb), S(a.c, a.w, [[a.x + inset, yb], [b.x - inset, yb]]));
  const hy = y0 + (yb - y0) * .3;
  out.push(S(a.c, a.w, [[b.x - inset * .3, hy], [b.x + 50, hy + 10], [b.x + 50, hy + 70], [b.x - inset * .6, hy + 80]]));
  const col = pick(BRIGHT);
  out.push(S(col, 10, ellipse((a.x + b.x) / 2, (y0 + yb) / 2, 26, 26, 0, 360, 30)));
  out.push(S(a.c, a.w, [[a.x - 50, yb + 14], [b.x + 50, yb + 14]]));
  if (last) out.push(S('#8b5e3c', 10, [[40, yb + 40], [560, yb + 40]]));
}

// ---------------------------------------------- המשך מכמה זוגות צרים (רגליים)

function shoe(xl, xr, y, dir, color, w) {
  const toe = dir > 0 ? xr + rnd(50, 75) : xl - rnd(50, 75);
  const heel = dir > 0 ? xl - 6 : xr + 6;
  const pts = dir > 0
    ? [[xr, y], [toe - 25, y + 6], [toe, y + 22], [toe - 4, y + 38], [heel, y + 38], [xl, y]]
    : [[xl, y], [toe + 25, y + 6], [toe, y + 22], [toe + 4, y + 38], [heel, y + 38], [xr, y]];
  return S(color, w, pts);
}

function footwear(out, xl, xr, y, dir, color, skates) {
  out.push(shoe(xl, xr, y, dir, color, 10));
  if (!skates) return;
  const x0 = Math.min(xl, xr) + (dir > 0 ? 0 : -50), x1 = Math.max(xl, xr) + (dir > 0 ? 50 : 0);
  for (const x of [x0 + 8, x1 - 8]) out.push(circle(INK, 10, x, y + 56, 13));
}

function legs(out, pairs, last) {
  const skates = chance(0.3), col = pick(['#ff4632', '#8b5e3c', '#2a4bd7']);
  let low = 0;
  const deco = last ? -1 : Math.floor(Math.random() * 3);
  pairs.forEach(([a, b], i) => {
    const drift = rnd(-10, 10) + (a.dx + b.dx) * 20, y0 = Math.max(a.y, b.y);
    const ly = y0 + (last ? rnd(160, 260) : rnd(200, 320)), ky = y0 + (ly - y0) * 0.5;
    out.push(cont(a, a.x + drift, ly, [[a.x + drift * .5 - 6, ky]]), cont(b, b.x + drift, ly, [[b.x + drift * .5 + 6, ky]]));
    if (last) footwear(out, a.x + drift, b.x + drift, ly, i < pairs.length / 2 ? -1 : 1, col, skates);
    else if (deco === 0) out.push(box(pick(BRIGHT), 10, a.x + drift * .5 + 4, ky - 22, b.x + drift * .5 - 4, ky + 22));
    else if (deco === 1) for (let y = ly - 80; y < ly - 8; y += 24) out.push(S('#ff4632', 8, [[a.x + drift + 3, y], [b.x + drift - 3, y]]));
    low = Math.max(low, ly + (skates ? 20 : 0));
  });
  if (last) out.push(ground(low + 70));
}

// כמה רגליים? אולי זו חיה: גוף גדול עם כתמים וזנב, ו-4 רגליים קצרות
function beast(out, pairs, last) {
  const xs = pairs.flat().map((e) => e.x), y0 = Math.max(...pairs.flat().map((e) => e.y));
  const mid = clamp((Math.min(...xs) + Math.max(...xs)) / 2, 280, 320), half = Math.max(rnd(185, 205), (Math.max(...xs) - Math.min(...xs)) / 2 + 30);
  const L = Math.max(mid - half, 40), R = Math.min(mid + half, 525);
  const top = y0 + rnd(50, 90), bot = top + rnd(150, 200);
  for (const e of pairs.flat()) out.push(cont(e, e.x, top + 4));
  const c = pairs[0][0].c, w = pairs[0][0].w;
  out.push(S(c, w, [[L + 40, top], [R - 40, top], [R, top + 40], [R, bot - 40], [R - 40, bot], [L + 40, bot], [L, bot - 40], [L, top + 40], [L + 40, top]]));
  const side = chance(0.5) ? 1 : -1, tx = side > 0 ? R : L;
  out.push(S(c, w, [[tx, top + 50], [tx + side * 45, top + 10], [tx + side * 65, top + 40], [tx + side * 50, top + 60]]));
  const spot = pick(['#8b5e3c', INK, '#ff8a00']);
  for (let k = 0; k < 3; k++) out.push(S(spot, 10, ellipse(L + (R - L) * (0.25 + k * 0.25) + rnd(-15, 15), (top + bot) / 2 + rnd(-25, 25), rnd(18, 28), rnd(14, 22), 0, 360, 30)));
  const lw = rnd(32, 42), ly = bot + rnd(110, 160);
  for (const fx of [L + 30, L + 30 + lw + 30, R - 30 - lw * 2 - 30, R - 30 - lw]) {
    out.push(S(c, w, [[fx, bot - 2], [fx, ly]]), S(c, w, [[fx + lw, bot - 2], [fx + lw, ly]]));
    if (last) out.push(S(INK, 12, [[fx - 4, ly], [fx + lw + 4, ly]]));
  }
  if (last) out.push(ground(ly + 20));
}

// ---------------------------------------------- המשך מקו בודד

function plant(out, e, last) {
  const yb = e.y + rnd(170, 260), x1 = clamp(e.x + rnd(-20, 20), 80, W - 80);
  out.push(cont(e, x1, yb, [[(e.x + x1) / 2 + rnd(-20, 20), (e.y + yb) / 2]]));
  for (let k = 0; k < 2; k++) {
    const ly = e.y + 50 + k * 60, d = k % 2 ? 1 : -1, lx = e.x + (x1 - e.x) * (ly - e.y) / (yb - e.y);
    out.push(S('#12a150', 10, [[lx, ly], [lx + d * 45, ly - 28], [lx + d * 70, ly - 8], [lx + d * 28, ly + 14], [lx, ly]]));
  }
  const pw = rnd(60, 80), col = pick(['#ff8a00', '#8b5e3c', '#ff4632']);
  out.push(S(col, 10, [[x1 - pw - 10, yb], [x1 + pw + 10, yb], [x1 + pw - 8, yb + 120], [x1 - pw + 8, yb + 120], [x1 - pw - 10, yb]]));
  out.push(S(col, 10, [[x1 - pw - 10, yb + 24], [x1 + pw + 10, yb + 24]]));
  if (last) out.push(S('#8b5e3c', 10, [[x1 - pw - 100, yb + 124], [x1 + pw + 100, yb + 124]]));
}

function fishing(out, e, last) {
  const yb = e.y + rnd(220, 340);
  out.push(cont(e, e.x, yb));
  out.push(S('#a9a9a9', 6, [[e.x, yb], [e.x, yb + 30], [e.x - 14, yb + 38], [e.x - 22, yb + 22]]));
  const d = e.x > W / 2 ? -1 : 1, fx = e.x + d * 90, fy = yb + 30, c = pick(['#ff8a00', '#2a4bd7', '#12a150']);
  out.push(S(c, 10, ellipse(fx, fy, 50, 28)), S(c, 10, [[fx + d * 50, fy], [fx + d * 82, fy - 24], [fx + d * 82, fy + 24], [fx + d * 50, fy]]));
  out.push(dot(INK, fx - d * 26, fy - 8), S(INK, 6, ellipse(fx - d * 44, fy + 6, 8, 6, 0, 360, 40)));
  if (last) out.push(S('#2a4bd7', 6, wave(40, yb - 60, 560, yb - 60, 8, 14)));
}

function bucket(out, e, last) {
  const yb = e.y + rnd(170, 260), bw = rnd(60, 80), col = pick(['#2a4bd7', '#ff4632', '#12a150']);
  out.push(cont(e, e.x, yb));
  out.push(S(INK, 6, ellipse(e.x, yb + 50, bw, 50, 200, 340, 10)));
  out.push(S(col, 10, [[e.x - bw, yb + 50], [e.x + bw, yb + 50], [e.x + bw * .75, yb + 150], [e.x - bw * .75, yb + 150], [e.x - bw, yb + 50]]));
  for (let k = 0; k < 3; k++) out.push(S('#2a4bd7', 6, [[e.x - 30 + k * 30, yb + 165], [e.x - 34 + k * 30, yb + 190]]));
  if (last) out.push(S('#2a4bd7', 6, ellipse(e.x, yb + 215, 90, 14)));
}

function yoyo(out, e, last) {
  const yb = e.y + rnd(200, 320);
  out.push(cont(e, e.x + rnd(-10, 10), yb));
  const c = pick(BRIGHT);
  out.push(circle(c, 12, e.x, yb + 42, 42), S(c, 6, Array.from({ length: 24 }, (_, i) => { const t = i * 0.55, r = 4 + i * 1.3; return [e.x + r * Math.cos(t), yb + 42 + r * Math.sin(t)]; })));
  if (last) out.push(S(INK, 6, [[e.x + 60, yb + 30], [e.x + 90, yb + 20]]), S(INK, 6, [[e.x + 60, yb + 50], [e.x + 92, yb + 56]]));
}

function plug(out, e, last) {
  const yb = e.y + rnd(220, 320), x1 = clamp(e.x + rnd(-80, 80), 70, W - 70);
  out.push(cont(e, x1, yb, [[(e.x + x1) / 2 + rnd(-60, 60), e.y + (yb - e.y) * .4], [(e.x + x1) / 2 + rnd(-60, 60), e.y + (yb - e.y) * .75]]));
  out.push(box(INK, 10, x1 - 30, yb, x1 + 30, yb + 60));
  for (const d of [-1, 1]) out.push(S('#a9a9a9', 10, [[x1 + d * 14, yb + 62], [x1 + d * 14, yb + 115]]));
  if (last) out.push(box(INK, 10, x1 - 60, yb + 125, x1 + 60, yb + 215), dot(INK, x1 - 14, yb + 170, 14), dot(INK, x1 + 14, yb + 170, 14));
}

function ribbonLine(out, e, last) {
  const yb = e.y + rnd(220, 340), x1 = clamp(e.x + rnd(-60, 60), 50, W - 50);
  const mx = (e.x + x1) / 2 + rnd(-40, 40), my = e.y + (yb - e.y) * .5;
  out.push(cont(e, x1, yb, [[mx, my]]));
  const d = mx > W / 2 ? -1 : 1;
  out.push(S(pick(BRIGHT), 10, [[mx, my - 70], [mx + d * 90, my - 45], [mx, my - 20]]));
  if (last) out.push(circle(pick(BRIGHT), 10, x1, yb + 30, 30));
}

function single(out, e, last) {
  choose([[2.5, plant], [2, fishing], [1.5, bucket], [1.5, yoyo], [1.5, plug], [1, ribbonLine]])(out, e, last);
}

// ---------------------------------------------- המשך מהרבה קווים

function puddle(out, es, last) {
  let low = 0;
  for (const e of es) {
    const ye = e.y + rnd(120, 200);
    out.push(cont(e, e.x + e.dx * 40, ye));
    out.push(S('#2a4bd7', 8, [[e.x + e.dx * 40, ye + 30], [e.x + e.dx * 40 - 5, ye + 55]]));
    low = Math.max(low, ye + 55);
  }
  const x0 = es[0].x, x1 = es[es.length - 1].x, cx = (x0 + x1) / 2;
  out.push(S('#2a4bd7', 8, ellipse(cx, low + 60, (x1 - x0) / 2 + 60, 26)));
  out.push(S('#ffc400', 10, [[cx - 40, low + 50], [cx - 45, low + 20], [cx - 25, low + 5], [cx - 5, low + 15], [cx + 35, low + 15], [cx + 40, low + 50], [cx - 40, low + 50]]));
  out.push(S('#ff8a00', 8, [[cx - 25, low + 12], [cx - 45, low + 18]]), dot(INK, cx - 24, low + 2, 8));
}

function curls(out, es, last) {
  for (const e of es) {
    const ye = e.y + rnd(150, 260), x1 = e.x + e.dx * 40 + rnd(-20, 20), d = chance(0.5) ? 1 : -1;
    out.push(S(e.c, e.w, [...hand(wave(e.x, e.y - 3, x1, ye, 12, 6), 0.5), ...ellipse(x1 + d * 18, ye, 18, 18, d > 0 ? 180 : 0, d > 0 ? 480 : 300, 30)], false));
  }
  if (last) out.push(ground(Math.max(...es.map((e) => e.y)) + 300));
}

function bouquet(out, es, last) {
  const cx = clamp(es.reduce((n, e) => n + e.x, 0) / es.length, 120, W - 120), y0 = Math.max(...es.map((e) => e.y)), ty = y0 + rnd(150, 210);
  for (const e of es) out.push(cont(e, cx + (e.x - cx) * 0.15, ty));
  const col = pick(['#e8368f', '#2a4bd7', '#ff8a00']);
  out.push(S(col, 10, [[cx - 80, y0 + 60], [cx + 80, y0 + 60], [cx + 12, ty + 110], [cx - 12, ty + 110], [cx - 80, y0 + 60]]));
  out.push(S('#ff4632', 10, [[cx, ty], [cx - 40, ty - 22], [cx - 40, ty + 22], [cx, ty], [cx + 40, ty - 22], [cx + 40, ty + 22], [cx, ty]]));
  if (last) out.push(S('#8b5e3c', 10, [[cx - 160, ty + 118], [cx + 160, ty + 118]]));
}

function many(out, es, last) {
  choose([[1, puddle], [1, curls], [1, bouquet]])(out, es, last);
}

// ---------------------------------------------- המשך מתחתית סגורה: מה עומד מתחת, או מה תלוי ממנה

function fromBase(out, bases, last) {
  const b = bases.reduce((m, x) => (x.x1 - x.x0 > m.x1 - m.x0 ? x : m));
  const w = b.x1 - b.x0, cx = (b.x0 + b.x1) / 2, y = b.y;
  if (b.ground) { underground(out, y); return; } // מתחת לאדמה לא שמים גלגלים
  if (w >= 150) {
    choose([
      [1, () => { // גלגלים
        for (const x of [b.x0 + w * .2, b.x1 - w * .2]) out.push(circle(INK, 12, x, y + 40, 36), dot('#a9a9a9', x, y + 40, 16));
        out.push(ground(y + 80));
      }],
      [1, () => { // רגליים של שולחן
        const ly = y + rnd(160, 240);
        for (const x of [b.x0 + 20, b.x1 - 20]) out.push(S(b.c, b.w, [[x, y], [x, ly]]), S(INK, 12, [[x - 16, ly], [x + 16, ly]]));
        if (last || chance(0.5)) out.push(ground(ly + 6));
      }],
      [1, () => { // סירה על הים
        for (let k = 0; k < 3; k++) out.push(S('#2a4bd7', 8, wave(30, y + 30 + k * 50, 570, y + 30 + k * 50, 10, 14)));
        const fx = rnd(120, 480), fy = y + 200;
        out.push(S('#ff8a00', 10, ellipse(fx, fy, 36, 20)), S('#ff8a00', 10, [[fx + 36, fy], [fx + 60, fy - 18], [fx + 60, fy + 18], [fx + 36, fy]]), dot(INK, fx - 18, fy - 5, 8));
      }],
      [1, () => { // דשא, ופרח שצומח למעלה
        const gy = y + 12;
        out.push(ground(gy, 30, 570));
        for (let k = 0; k < 9; k++) { const x = 50 + k * 62 + rnd(-10, 10); out.push(S('#12a150', 6, [[x, gy], [x + rnd(-8, 8), gy - rnd(18, 32)]])); }
        underground(out, gy);
      }],
    ])();
    return;
  }
  choose([
    [1, () => { // עמוד ובסיס
      out.push(S(b.c, b.w, [[cx - 20, y], [cx - 26, y + 140], [cx + 26, y + 140], [cx + 20, y]]));
      out.push(S(b.c, b.w, [[cx - 80, y + 140], [cx + 80, y + 140], [cx + 70, y + 175], [cx - 70, y + 175], [cx - 80, y + 140]]));
    }],
    [1, () => { // קפיץ
      out.push(S('#a9a9a9', 8, Array.from({ length: 9 }, (_, i) => [cx + (i % 2 ? 40 : -40) * (i && i < 8 ? 1 : 0), y + i * 22])));
      out.push(S(INK, 12, [[cx - 90, y + 180], [cx + 90, y + 180]]));
      out.push(S(INK, 6, [[cx + 60, y + 40], [cx + 90, y + 30]]), S(INK, 6, [[cx - 60, y + 40], [cx - 90, y + 30]]));
    }],
    [1, () => { // עכביש תלוי על חוט
      const ly = y + rnd(140, 220);
      out.push(S(INK, 4, [[cx, y], [cx, ly]]), circle(INK, 12, cx, ly + 28, 28));
      for (const d of [-1, 1]) for (let k = 0; k < 3; k++) out.push(S(INK, 6, [[cx + d * 26, ly + 18 + k * 12], [cx + d * 60, ly + k * 18], [cx + d * 72, ly + 30 + k * 18]]));
      out.push(dot('#ffffff', cx - 10, ly + 22, 10), dot('#ffffff', cx + 10, ly + 22, 10));
    }],
    [1, () => { // טיפות לשלולית
      for (let k = 0; k < 3; k++) { const yy = y + 30 + k * 50; out.push(S('#2a4bd7', 8, [[cx + (k - 1) * 6, yy], [cx + (k - 1) * 6 - 4, yy + 22]])); }
      out.push(S('#2a4bd7', 8, ellipse(cx, y + 200, 80, 18)));
    }],
    [1, () => { // חד-אופן
      const fy = y + rnd(60, 90);
      for (const d of [-1, 1]) out.push(S(INK, 8, [[cx + d * 10, y], [cx + d * 10, fy + 70]]));
      out.push(circle(INK, 12, cx, fy + 70, 60), dot('#a9a9a9', cx, fy + 70, 16));
      out.push(ground(fy + 132));
    }],
  ])();
}

// מתחת לקו אדמה: גזר, תולעת, שורשים או תיבת אוצר
function underground(out, gy) {
  choose([
    [1, () => {
      const x = rnd(120, 480);
      for (let k = -1; k <= 1; k++) out.push(S('#12a150', 8, [[x, gy], [x + k * 22, gy - 40]]));
      out.push(S('#ff8a00', 12, [[x - 30, gy + 4], [x + 30, gy + 4], [x + 4, gy + rnd(150, 200)], [x - 30, gy + 4]]));
    }],
    [1, () => {
      const x = rnd(140, 400), yy = gy + rnd(70, 120);
      out.push(S('#e8368f', 12, wave(x, yy, x + 160, yy, 12, 8)), dot(INK, x + 156, yy - 6, 8));
      for (let k = 0; k < 3; k++) out.push(S('#8b5e3c', 10, [[x - 40 + k * 90, gy + 20 + k * 10], [x - 30 + k * 90, gy + 24 + k * 10]], false));
    }],
    [1, () => {
      const x = rnd(140, 460), yy = gy + rnd(90, 140);
      out.push(box('#8b5e3c', 10, x - 60, yy, x + 60, yy + 70), S('#8b5e3c', 10, ellipse(x, yy, 60, 30, 180, 360, 20)));
      out.push(box('#ffc400', 10, x - 10, yy - 6, x + 10, yy + 18));
      for (let k = 0; k < 3; k++) out.push(dot('#ffc400', x - 30 + k * 30, yy - 24, 12));
    }],
  ])();
}

// ---------------------------------------------- הבוט מצייר

export function botDrawing({ tail, round, last }) {
  const out = [];
  const { ends, bases } = round === 0 ? { ends: [], bases: [] } : look(tail);
  if (ends.length) fromEnds(out, ends, last);
  else if (bases.length) fromBase(out, bases, last);
  else starter(out);
  return out;
}

function fromEnds(out, ends, last) {
  const { pairs, singles } = group(ends);
  const narrow = (p) => p[1].x - p[0].x <= 110;
  if (pairs.length >= 2 && pairs.every(narrow)) {
    (!last && pairs.length <= 3 && chance(0.35) ? beast : legs)(out, pairs, last);
    singles.forEach((e) => single(out, e, last));
    return;
  }
  if (pairs.length) {
    const main = pairs.reduce((m, p) => (Math.abs(p[1].x - p[0].x - 60) < Math.abs(m[1].x - m[0].x - 60) ? p : m));
    const [a, b] = main;
    let span = { L: a.x - 20, R: b.x + 20, x: (a.x + b.x) / 2, ys: Math.max(a.y, b.y) + 40 };
    if (narrow(main)) {
      const f = choose([[3, torso], [1.5, rocketBody], [1.5, vase], [2, trunk]]);
      span = f(out, a, b, last) || span;
    } else choose([[1, building], [1, gift], [1, aquarium], [1, car], [1, cup]])(out, a, b, last);
    // קווים אחרים שנופלים על הצורה נכנסים בה; השאר ממשיכים לבד
    for (const e of [...pairs.filter((p) => p !== main).flat(), ...singles]) {
      if (e.x > span.L && e.x < span.R) out.push(cont(e, span.x + (e.x - span.x) * 0.5, span.ys + 30));
      else single(out, e, last);
    }
    return;
  }
  if (singles.length === 2 && singles[1].x - singles[0].x <= 420) {
    choose([[1, building], [1, gift], [1, aquarium], [1, car], [1, cup]])(out, singles[0], singles[1], last);
    return;
  }
  if (singles.length >= 3) { many(out, singles, last); return; }
  singles.forEach((e) => single(out, e, last));
}
