// "המוח" של רובוטי הבדיקה: מה לכתוב ומה לצייר, כמו שחקן אנושי.
// במילים: מגיבים למילים שקיבלו (לפעמים מצטטים אותן), בלי לחזור על משפט שכבר נכתב במשחק.
// בציור: מוצאים איפה הקווים שהגיעו מלמעלה יוצאים מהקצה, וממשיכים אותם לצורה הגיונית:
// זוג קווים צר הופך לצוואר וגוף, זוגות של רגליים ממשיכים לנעליים, קו בודד ממשיך כחבל או זנב.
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

function ellipse(cx, cy, rx, ry, a0 = 0, a1 = 360, step = 12) {
  const pts = [];
  for (let a = a0; a <= a1 + 0.01; a += step) pts.push([cx + rx * Math.cos(a * Math.PI / 180), cy + ry * Math.sin(a * Math.PI / 180)]);
  return pts;
}

// הקווים שהגיעו מלמעלה: איפה הם יוצאים מהקצה, באיזה צבע ועובי, ולאן הם נטו
function entries(tail) {
  if (!tail?.strokes?.length) return [];
  const s = tail.s, out = [];
  for (const [c, w, e, p] of tail.strokes) {
    if (e) continue;
    let bi = -1, by = -Infinity;
    for (let i = 0; i + 1 < p.length; i += 2) {
      const y = p[i + 1] - (H - s);
      if (y >= -w && y > by) { by = y; bi = i; }
    }
    if (bi < 0 || by < s * 0.5) continue; // רק קווים שבאמת יורדים אל הקצה
    const x = p[bi];
    // כיוון: לפי הנקודה הקודמת או הבאה בקו
    let dx = 0;
    const j = bi >= 2 ? bi - 2 : bi + 2 < p.length ? bi + 2 : -1;
    if (j >= 0) {
      const ddx = p[bi] - p[j], ddy = p[bi + 1] - p[j + 1];
      dx = Math.abs(ddy) > 2 ? clamp(ddx / Math.abs(ddy), -0.7, 0.7) : 0;
    }
    if (out.some((o) => Math.abs(o.x - x) < 12)) continue;
    out.push({ x, y: Math.min(by, s), c, w: clamp(w, 4, 24), dx });
  }
  return out.sort((a, b) => a.x - b.x).slice(0, 8);
}

function group(es) {
  const pairs = [], singles = [];
  for (let i = 0; i < es.length;) {
    const a = es[i], b = es[i + 1];
    if (b && b.x - a.x >= 18 && b.x - a.x <= 170) { pairs.push([a, b]); i += 2; } else { singles.push(a); i += 1; }
  }
  return { pairs, singles };
}

// ממשיך קו מנקודת הכניסה שלו עד (x1, y1), עם נטייה התחלתית בכיוון שהקו הגיע
const cont = (e, x1, y1, mid = []) => S(e.c, e.w, [[e.x, e.y - 3], [e.x + e.dx * 30, e.y + 30], ...mid, [x1, y1]]);

function shoe(xl, xr, y, dir, color, w) {
  const toe = dir > 0 ? xr + rnd(55, 80) : xl - rnd(55, 80);
  const heel = dir > 0 ? xl - 6 : xr + 6;
  const pts = dir > 0
    ? [[xr, y], [toe - 25, y + 6], [toe, y + 22], [toe - 4, y + 40], [heel, y + 40], [xl, y]]
    : [[xl, y], [toe + 25, y + 6], [toe, y + 22], [toe + 4, y + 40], [heel, y + 40], [xr, y]];
  return S(color, w, pts);
}

// לפעמים במקום נעל רגילה: גלגיליות
function footwear(out, xl, xr, y, dir, color, skates) {
  out.push(shoe(xl, xr, y, dir, color, 10));
  if (!skates) return;
  const x0 = Math.min(xl, xr) + (dir > 0 ? 0 : -50), x1 = Math.max(xl, xr) + (dir > 0 ? 50 : 0);
  for (const x of [x0 + 8, x1 - 8]) out.push(S(INK, 10, ellipse(x, y + 58, 14, 14, 0, 360, 30)));
}

const ground = (y) => S('#12a150', 10, [[rnd(30, 70), y], [300, y + rnd(-4, 4)], [rnd(530, 570), y]]);

// ראש (או צמרת) חדש בראש הדף, עם צוואר עד התחתית
function head(out) {
  const cx = rnd(240, 360), cy = rnd(400, 470), R = rnd(115, 150);
  const neck = rnd(22, 32);
  const v = Math.floor(Math.random() * 5);
  if (v === 4) { // עץ: צמרת וגזע
    const crown = [];
    for (let a = 0; a <= 360; a += 30) {
      const r1 = R * rnd(0.95, 1.2);
      crown.push([cx + r1 * Math.cos(a * Math.PI / 180), cy + r1 * 0.85 * Math.sin(a * Math.PI / 180)]);
    }
    crown[crown.length - 1] = crown[0];
    out.push(S('#12a150', 10, crown));
    for (let k = 0; k < 4; k++) {
      const ax = cx + (k - 1.5) * R * 0.38 + rnd(-10, 10), ay = cy + rnd(-R * .45, R * .35);
      out.push(S('#ff4632', 24, [[ax, ay], [ax + 1, ay + 1]], false));
    }
    out.push(S('#8b5e3c', 10, [[cx - neck - 6, cy + R * 0.7], [cx - neck, H + 8]]));
    out.push(S('#8b5e3c', 10, [[cx + neck + 6, cy + R * 0.7], [cx + neck, H + 8]]));
    return;
  }
  const bottom = v === 2 ? cy + R : cy + Math.sqrt(R * R - neck * neck);
  if (v === 2) { // רובוט
    out.push(S(INK, 10, [[cx - R, cy - R], [cx + R, cy - R], [cx + R, cy + R], [cx - R, cy + R], [cx - R, cy - R]]));
    out.push(S(INK, 10, [[cx, cy - R], [cx, cy - R - 60]]));
    out.push(S('#ff4632', 10, ellipse(cx, cy - R - 72, 12, 12, 0, 360, 30)));
    for (const ex of [cx - R * .45, cx + R * .45]) out.push(S('#2a4bd7', 10, [[ex - 22, cy - 35], [ex + 22, cy - 35], [ex + 22, cy + 5], [ex - 22, cy + 5], [ex - 22, cy - 35]]));
    out.push(S('#ff4632', 10, Array.from({ length: 7 }, (_, i) => [cx - R * .55 + i * R * .55 / 3, cy + R * .55 + (i % 2 ? -14 : 0)])));
  } else {
    out.push(S(INK, 10, ellipse(cx, cy, R, R)));
    const ey = cy - R * 0.15;
    if (v === 0) { // צילינדר ושפם
      out.push(S(INK, 10, [[cx - R * .95, cy - R * .85], [cx + R * .95, cy - R * .85]]));
      out.push(S(INK, 10, [[cx - R * .65, cy - R * .85], [cx - R * .6, cy - R * 2], [cx + R * .6, cy - R * 2], [cx + R * .65, cy - R * .85]]));
      out.push(S('#ff4632', 10, [[cx - R * .62, cy - R * 1.08], [cx + R * .62, cy - R * 1.08]]));
      out.push(S(INK, 10, [[cx, cy + R * .3], [cx - R * .25, cy + R * .45], [cx - R * .55, cy + R * .38], [cx - R * .6, cy + R * .22]]));
      out.push(S(INK, 10, [[cx, cy + R * .3], [cx + R * .25, cy + R * .45], [cx + R * .55, cy + R * .38], [cx + R * .6, cy + R * .22]]));
    } else if (v === 1) { // שיער קוצני ומשקפיים
      const hair = [];
      for (let i = 0; i <= 10; i++) { const a = (200 + i * 14) * Math.PI / 180, r1 = i % 2 ? R * 1.25 : R * 0.95; hair.push([cx + r1 * Math.cos(a), cy + r1 * Math.sin(a)]); }
      out.push(S('#8b5e3c', 10, hair));
      out.push(S(INK, 10, ellipse(cx - R * .38, ey, 30, 30)), S(INK, 10, ellipse(cx + R * .38, ey, 30, 30)));
      out.push(S(INK, 10, [[cx - R * .38 + 30, ey], [cx + R * .38 - 30, ey]]));
    } else { // חתול
      out.push(S(INK, 10, [[cx - R * .85, cy - R * .5], [cx - R * .7, cy - R * 1.35], [cx - R * .25, cy - R * .95]]));
      out.push(S(INK, 10, [[cx + R * .85, cy - R * .5], [cx + R * .7, cy - R * 1.35], [cx + R * .25, cy - R * .95]]));
      out.push(S('#e8368f', 10, ellipse(cx, cy + R * .12, 10, 7, 0, 360, 30)));
      for (const d of [-1, 1]) for (const k of [-1, 1]) out.push(S(INK, 4, [[cx + d * R * .2, cy + R * .2 + k * 8], [cx + d * R * .95, cy + R * .12 + k * 22]]));
    }
    if (v !== 1) for (const ex of [cx - R * .38, cx + R * .38]) out.push(S(INK, 12, [[ex, ey], [ex + 1, ey + 1]], false));
    out.push(S(INK, 10, ellipse(cx, cy + R * .35, R * .38, R * .22, 15, 165, 15)));
  }
  // צוואר שמתחיל להתרחב לכתפיים ממש בתחתית
  const flare = rnd(6, 22);
  out.push(S(INK, 10, [[cx - neck, bottom - 4], [cx - neck, H - 60], [cx - neck - flare, H + 8]]));
  out.push(S(INK, 10, [[cx + neck, bottom - 4], [cx + neck, H - 60], [cx + neck + flare, H + 8]]));
  if (v !== 2 && chance(0.5)) {
    const by = bottom + rnd(22, 34);
    out.push(S('#ff4632', 10, [[cx, by], [cx - 42, by - 24], [cx - 42, by + 24], [cx, by], [cx + 42, by - 24], [cx + 42, by + 24], [cx, by]]));
  }
}

// גוף מצוואר: כתפיים, ידיים, פרט קטן על הבגד, ותחילת רגליים עד התחתית (או רגליים ונעליים בסבב האחרון)
function torso(out, a, b, last) {
  const nw = b.x - a.x;
  const bw = clamp(nw * 1.9, 95, 165);
  const cx = clamp((a.x + b.x) / 2, bw + 70, W - bw - 70);
  const ys = Math.max(a.y, b.y) + rnd(25, 55);
  const sy = ys + rnd(35, 55);
  const wy = last ? rnd(390, 440) : rnd(560, 640);
  const c = a.c, w = a.w;
  out.push(cont(a, a.x + (cx - (a.x + b.x) / 2) * 0.3, ys));
  out.push(cont(b, b.x + (cx - (a.x + b.x) / 2) * 0.3, ys));
  const L = cx - bw, R = cx + bw;
  out.push(S(c, w, [[a.x + (cx - (a.x + b.x) / 2) * 0.3, ys], [L, sy], [L + rnd(-8, 12), wy], [R + rnd(-12, 8), wy], [R, sy], [b.x + (cx - (a.x + b.x) / 2) * 0.3, ys]]));
  // ידיים
  const pose = Math.floor(Math.random() * 3);
  for (const d of [-1, 1]) {
    const sx = d < 0 ? L : R;
    let pts;
    if (pose === 0 || (pose === 1 && d > 0)) pts = [[sx, sy + 5], [sx + d * rnd(35, 60), sy + rnd(110, 150)], [sx + d * rnd(40, 70), sy + rnd(200, 260)]];
    else if (pose === 1) pts = [[sx, sy + 5], [sx + d * rnd(60, 90), sy - rnd(40, 80)], [sx + d * rnd(70, 100), sy - rnd(110, 150)]];
    else pts = [[sx, sy + 5], [sx + d * rnd(70, 95), sy + rnd(90, 120)], [sx + d * 4, sy + rnd(170, 200)]];
    out.push(S(c, w, pts));
    const [hx, hy] = pts[pts.length - 1];
    if (pose !== 2) out.push(S(c, w, ellipse(hx, hy, 20, 20, 0, 360, 30)));
  }
  // פרט על הבגד
  const deco = Math.floor(Math.random() * 4);
  const span = { L: L - 30, R: R + 30, x: (a.x + b.x) / 2, ys };
  if (deco === 0) out.push(S('#ff4632', 10, [[cx, ys + 8], [cx - 18, ys + 45], [cx, ys + rnd(170, 230)], [cx + 18, ys + 45], [cx, ys + 8]]));
  else if (deco === 1) { const col = pick(['#2a4bd7', '#12a150', '#ff8a00', '#e8368f']); for (let y = sy + 50; y < wy - 20; y += rnd(55, 75)) out.push(S(col, 10, [[L + 12, y], [R - 12, y + rnd(-6, 6)]])); }
  else if (deco === 2) for (let y = sy + 60; y < wy - 30; y += 60) out.push(S(c, 12, [[cx, y], [cx + 1, y + 1]], false));
  else { const pts = []; for (let i = 0; i <= 10; i++) { const an = (-90 + i * 36) * Math.PI / 180, r1 = i % 2 ? 20 : 48; pts.push([cx + r1 * Math.cos(an), (sy + wy) / 2 + r1 * Math.sin(an)]); } out.push(S('#ffc400', 10, pts)); }
  // רגליים
  const lw = clamp(nw * 0.85, 34, 60), off = bw * 0.48;
  if (!last) {
    for (const d of [-1, 1]) for (const k of [-1, 1]) out.push(S(c, w, [[cx + d * off + k * lw / 2, wy], [cx + d * (off + rnd(0, 18)) + k * lw / 2, H + 8]]));
  } else {
    const ly = rnd(580, 630), col = pick(['#ff4632', '#8b5e3c', '#2a4bd7', INK]), skates = chance(0.3);
    for (const d of [-1, 1]) {
      const xl = cx + d * off - lw / 2, xr = cx + d * off + lw / 2;
      out.push(S(c, w, [[xl, wy], [xl + d * rnd(0, 14), ly]]), S(c, w, [[xr, wy], [xr + d * rnd(0, 14), ly]]));
      footwear(out, xl + d * 7, xr + d * 7, ly, d, col, skates);
    }
    out.push(ground(ly + (skates ? 90 : 70)));
  }
  return span;
}

// זוג קווים שכבר נראה כמו רגל: ממשיכים (עם טלאי או גרביים מפוספסים), ובסבב האחרון סוגרים בנעל
function leg(out, a, b, last, dir, skates) {
  const drift = rnd(-10, 10) + (a.dx + b.dx) * 25;
  if (!last) {
    const ky = rnd(330, 480);
    out.push(cont(a, a.x + drift, H + 8, [[a.x + drift * 0.5 - 6, ky]]));
    out.push(cont(b, b.x + drift, H + 8, [[b.x + drift * 0.5 + 6, ky]]));
    return ky;
  }
  const ly = rnd(430, 540);
  out.push(cont(a, a.x + drift, ly), cont(b, b.x + drift, ly));
  footwear(out, a.x + drift, b.x + drift, ly, dir, pick(['#ff4632', '#8b5e3c', '#2a4bd7']), skates);
  return ly + (skates ? 20 : 0);
}

function legDeco(out, pairs) {
  const kind = Math.floor(Math.random() * 3);
  const col = pick(['#2a4bd7', '#ff8a00', '#12a150', '#ff4632']);
  for (const [a, b] of pairs) {
    const ky = rnd(380, 460);
    if (kind === 0) out.push(S(col, 10, [[a.x + 6, ky - 25], [b.x - 6, ky - 25], [b.x - 6, ky + 25], [a.x + 6, ky + 25], [a.x + 6, ky - 25]]));
    else if (kind === 1) for (let y = 540; y < H - 120; y += 30) out.push(S(col, 10, [[a.x + 4, y], [b.x - 4, y + rnd(-3, 3)]]));
    else out.push(S(col, 10, [[a.x - 8, 300], [b.x + 8, 300]]), S(col, 10, [[a.x - 8, 330], [b.x + 8, 330]]));
  }
}

// כמה רגליים באמצע הציור? הופכים אותן לחיה: גוף גדול, זנב, ו-4 רגליים שממשיכות למטה
function beast(out, pairs) {
  const xs = pairs.flat().map((e) => e.x);
  const mid = clamp((Math.min(...xs) + Math.max(...xs)) / 2, 280, 320), half = Math.max(rnd(185, 205), (Math.max(...xs) - Math.min(...xs)) / 2 + 30);
  const L = Math.max(mid - half, 40), R = Math.min(mid + half, 525);
  const top = rnd(170, 220), bot = top + rnd(170, 220);
  for (const e of pairs.flat()) out.push(cont(e, e.x, top + 4));
  const c = pairs[0][0].c, w = pairs[0][0].w;
  out.push(S(c, w, [[L + 40, top], [R - 40, top], [R, top + 40], [R, bot - 40], [R - 40, bot], [L + 40, bot], [L, bot - 40], [L, top + 40], [L + 40, top]]));
  const tailSide = chance(0.5) ? 1 : -1, tx = tailSide > 0 ? R : L;
  out.push(S(c, w, [[tx, top + 50], [tx + tailSide * 50, top + 10], [tx + tailSide * 70, top + 40], [tx + tailSide * 55, top + 60]]));
  const spot = pick(['#8b5e3c', INK, '#ff8a00']);
  for (let k = 0; k < 3; k++) out.push(S(spot, 10, ellipse(L + (R - L) * (0.25 + k * 0.25) + rnd(-15, 15), (top + bot) / 2 + rnd(-30, 30), rnd(18, 30), rnd(14, 24), 0, 360, 30)));
  const lw = rnd(34, 46);
  for (const fx of [L + 30, L + 30 + lw + 30, R - 30 - lw * 2 - 30, R - 30 - lw]) {
    out.push(S(c, w, [[fx, bot - 2], [fx + rnd(-8, 8), H + 8]]), S(c, w, [[fx + lw, bot - 2], [fx + lw + rnd(-8, 8), H + 8]]));
  }
}

// קו בודד: חבל, זנב או מקל. ממשיך עד התחתית, ובסוף נגמר במשהו (כדור, כף יד, פרח)
function single(out, e, last) {
  const x1 = clamp(e.x + e.dx * 120 + rnd(-60, 60), 40, W - 40);
  if (!last) {
    const mx = (e.x + x1) / 2 + rnd(-50, 50), my = rnd(300, 500);
    out.push(cont(e, x1, H + 8, [[mx, my]]));
    // משהו שקשור לחבל: דגל או סרט
    if (chance(0.7)) {
      const d = mx > W / 2 ? -1 : 1, col = pick(['#ff4632', '#2a4bd7', '#ffc400', '#12a150']);
      if (chance(0.5)) out.push(S(col, 10, [[mx, my - 70], [mx + d * 90, my - 45], [mx, my - 20]]));
      else out.push(S(col, 10, [[mx, my], [mx - 30, my - 22], [mx - 30, my + 22], [mx, my], [mx + 30, my - 22], [mx + 30, my + 22], [mx, my]]));
    }
    return;
  }
  const y1 = rnd(380, 560);
  out.push(cont(e, x1, y1, [[(e.x + x1) / 2 + rnd(-40, 40), (e.y + y1) / 2]]));
  const end = Math.floor(Math.random() * 3);
  if (end === 0) out.push(S(pick(['#ff4632', '#2a4bd7', '#ffc400']), 10, ellipse(x1, y1 + 30, 30, 30)));
  else if (end === 1) for (let k = 0; k < 5; k++) { const an = (40 + k * 25) * Math.PI / 180; out.push(S(e.c, e.w, [[x1, y1], [x1 + 38 * Math.cos(an) * (k % 2 ? 1 : 0.8), y1 + 38 * Math.sin(an)]])); }
  else {
    for (let k = 0; k < 5; k++) { const an = k * 72 * Math.PI / 180; out.push(S('#e8368f', 10, ellipse(x1 + 22 * Math.cos(an), y1 + 22 * Math.sin(an), 14, 14, 0, 360, 40))); }
    out.push(S('#ffc400', 12, [[x1, y1], [x1 + 1, y1 + 1]], false));
  }
}

// שני קווים רחוקים: דפנות של משהו (בית, קופסה, שמלה של מכונה). ממשיכים ומוסיפים חלונות או פסים
function sides(out, a, b, last) {
  const yb = last ? rnd(480, 600) : H + 8;
  const da = rnd(-20, 20), db = rnd(-20, 20);
  out.push(cont(a, a.x + da, yb), cont(b, b.x + db, yb));
  const col = pick(['#2a4bd7', '#ff8a00', '#12a150']);
  for (let y = rnd(120, 180); y + 55 < Math.min(yb - 40, H - 110); y += rnd(110, 150)) {
    const ww = (b.x - a.x) * 0.22;
    for (const cx of [a.x + (b.x - a.x) * 0.3, a.x + (b.x - a.x) * 0.7]) out.push(S(col, 10, [[cx - ww / 2, y], [cx + ww / 2, y], [cx + ww / 2, y + 55], [cx - ww / 2, y + 55], [cx - ww / 2, y]]));
  }
  if (last) { out.push(S(a.c, a.w, [[a.x + da, yb], [b.x + db, yb]])); out.push(ground(yb + 30)); }
}

export function botDrawing({ tail, round, last }) {
  const out = [];
  const es = round === 0 ? [] : entries(tail);
  if (!es.length) { head(out); return out; }
  const { pairs, singles } = group(es);
  const legsLike = pairs.length >= 2 && pairs.every(([a, b]) => b.x - a.x <= 110);
  if (legsLike) {
    if (!last && pairs.length <= 3 && chance(0.4)) { beast(out, pairs); singles.forEach((e) => single(out, e, last)); return out; }
    const skates = chance(0.3);
    let low = 0;
    pairs.forEach(([a, b], i) => { const y = leg(out, a, b, last, i < pairs.length / 2 ? -1 : 1, skates); low = Math.max(low, y); });
    if (!last && chance(0.7)) legDeco(out, pairs);
    singles.forEach((e) => single(out, e, last));
    if (last) out.push(ground(low + 70));
    return out;
  }
  if (pairs.length) {
    // הזוג הכי "צווארי" הופך לגוף; השאר ממשיכים כרגליים או כחבלים
    const main = pairs.reduce((m, p) => (Math.abs(p[1].x - p[0].x - 60) < Math.abs(m[1].x - m[0].x - 60) ? p : m));
    const span = torso(out, main[0], main[1], last);
    // קווים שנופלים על הגוף נכנסים בו (מתחברים לכתפיים); השאר ממשיכים לבד
    const rest = [...pairs.filter((p) => p !== main).flat(), ...singles];
    for (const e of rest) {
      if (e.x > span.L && e.x < span.R) out.push(cont(e, span.x + (e.x - span.x) * 0.5, span.ys + 30));
      else single(out, e, last);
    }
    return out;
  }
  if (singles.length === 2 && singles[1].x - singles[0].x <= 420) { sides(out, singles[0], singles[1], last); return out; }
  singles.forEach((e) => single(out, e, last));
  return out;
}
