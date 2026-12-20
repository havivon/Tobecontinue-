// שחקני בדיקה: משחק לבד מול "רובוטים" שרצים בטלפון של המארח.
// כל רובוט הוא שחקן רגיל בחדר (הצטרף עם yk_join ויש לו טוקן משלו). הדף שומר אותם מחוברים,
// ובכל תור שולח בשמם המשך מצחיק לסיפור או ציור שממשיך את הקווים שקיבלו.
import { rpc } from './api.js';
import { OPENERS, BOT_LINES, BOT_ENDINGS } from './content.js';
import { W, H, PEN, readTail, tailOf, randomStrip } from './draw.js';

const NAMES = ['בוטי', 'רובי', 'ביפי', 'צ׳יפי', 'זומבי', 'טוסטר', 'מברג', 'פיקסל', 'בורג', 'קפקף', 'מיקסר'];
const KEY = 'yk.bots';
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const rnd = (a, b) => a + Math.random() * (b - a);

let state = { code: null, list: [] }; // list: [{ id, name, token }]
let loopT = 0;
const due = {}; // token -> { key, at }

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage blocked */ }
}

export function loadBots(code) {
  stop();
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    state = s && s.code === code && Array.isArray(s.list) ? s : { code, list: [] };
  } catch { state = { code, list: [] }; }
  if (state.list.length) start();
}

export const botIds = () => new Set(state.list.map((b) => b.id));
export const botCount = () => state.list.length;

export async function addBot(code) {
  if (state.code !== code) state = { code, list: [] };
  const used = new Set(state.list.map((b) => b.name));
  const name = NAMES.find((n) => !used.has(n)) || 'בוט ' + (state.list.length + 1);
  const res = await rpc('yk_join', { p_code: code, p_name: name });
  const st = await rpc('yk_state', { p_code: code, p_token: res.token });
  state.list.push({ id: st.me, name, token: res.token });
  save();
  start();
}

// מוציא את כל הרובוטים מהחדר (ביציאה, או בכפתור בלובי)
export async function removeBots() {
  const { code, list } = state;
  stop();
  state = { code, list: [] };
  save();
  await Promise.all(list.map((b) => rpc('yk_leave', { p_code: code, p_token: b.token }).catch(() => {})));
}

export function forgetBots() {
  stop();
  state = { code: null, list: [] };
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}

let running = false;
function start() {
  if (!loopT && !running) loopT = setTimeout(tick, 400);
}

function stop() {
  clearTimeout(loopT);
  loopT = 0;
}

async function tick() {
  loopT = 0;
  running = true;
  const code = state.code;
  for (const b of [...state.list]) {
    try { await act(code, b); } catch (e) {
      if (e.code === 'not_in_room' || e.code === 'room_not_found') {
        state.list = state.list.filter((x) => x !== b);
        save();
      }
    }
  }
  running = false;
  if (state.list.length && state.code === code && !loopT) loopT = setTimeout(tick, 2000);
}

async function act(code, b) {
  const s = { p_code: code, p_token: b.token };
  const st = await rpc('yk_state', s); // גם שומר את הרובוט "מחובר"
  if (st.room.status !== 'playing') return;
  const pr = await rpc('yk_prompt', s);
  if (!pr || pr.submitted) return;
  const key = pr.game_no + ':' + pr.round;
  const d = due[b.token];
  // קצת "מחשבה" לפני כל תור, כדי שיהיה מה לראות במסך ההמתנה
  if (!d || d.key !== key) { due[b.token] = { key, at: Date.now() + rnd(2500, 6500) }; return; }
  if (Date.now() < d.at) return;
  const last = pr.round >= st.room.total_rounds - 1;
  if (st.room.mode === 'words') {
    const text = pr.round === 0 ? pick(OPENERS) : pick(last ? BOT_ENDINGS : BOT_LINES);
    await rpc('yk_submit', { ...s, p_content: text, p_tail: null });
  } else {
    const strokes = doodle(pr.tail ? readTail(pr.tail) : null, last);
    await rpc('yk_submit', { ...s, p_content: JSON.stringify(strokes), p_tail: JSON.stringify(tailOf(strokes, randomStrip())) });
  }
  delete due[b.token];
}

// ------------------------------------------------------------ ציור של רובוט

const r = Math.round;
const line = (color, w, pts) => [color, w, 0, pts.flat().map(r)];

function wobble(x0, y0, x1, y1, n = 8, amp = 18) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push([x0 + (x1 - x0) * t + (i && i < n ? rnd(-amp, amp) : 0), y0 + (y1 - y0) * t]);
  }
  return pts;
}

function ellipse(cx, cy, rx, ry) {
  const pts = [];
  for (let a = 0; a <= 360; a += 15) pts.push([cx + rx * Math.cos(a * Math.PI / 180), cy + ry * Math.sin(a * Math.PI / 180)]);
  return pts;
}

// צורה מצחיקה באמצע הדף
function shape(cx, cy) {
  const c = pick(PEN), k = rnd(0.8, 1.3);
  const out = [];
  switch (Math.floor(Math.random() * 4)) {
    case 0: { // פרצוף
      out.push(line(c, 10, ellipse(cx, cy, 90 * k, 80 * k)));
      out.push(line('#1d1a16', 10, ellipse(cx - 30 * k, cy - 15 * k, 8, 8)), line('#1d1a16', 10, ellipse(cx + 30 * k, cy - 15 * k, 8, 8)));
      const smile = [];
      for (let a = 20; a <= 160; a += 20) smile.push([cx + 45 * k * Math.cos(a * Math.PI / 180), cy + 15 * k + 30 * k * Math.sin(a * Math.PI / 180)]);
      out.push(line('#1d1a16', 10, smile));
      break;
    }
    case 1: { // כוכב
      const pts = [];
      for (let i = 0; i <= 10; i++) { const a = (-90 + i * 36) * Math.PI / 180, rr = (i % 2 ? 40 : 95) * k; pts.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a)]); }
      out.push(line(c, 10, pts));
      break;
    }
    case 2: // זיגזג
      out.push(line(c, 10, Array.from({ length: 9 }, (_, i) => [cx - 140 + i * 35, cy + (i % 2 ? -45 : 45) * k])));
      break;
    default: // ספירלה
      out.push(line(c, 10, Array.from({ length: 40 }, (_, i) => { const a = i * 0.45, rr = 6 + i * 2.6 * k; return [cx + rr * Math.cos(a), cy + rr * Math.sin(a)]; })));
  }
  return out;
}

function doodle(tail, last) {
  const out = [];
  const s = tail?.s || 0;
  const ends = [];
  // ממשיכים כל קו שהגיע מלמעלה: מהנקודה הכי נמוכה שלו בקצה, למטה
  for (const [c, w, e, p] of tail?.strokes || []) {
    if (e) continue;
    let best = null;
    for (let i = 0; i + 1 < p.length; i += 2) {
      const y = p[i + 1] - (H - s);
      if (y >= 0 && y <= s && (!best || y > best[1])) best = [p[i], y];
    }
    if (best && ends.length < 6) ends.push([best[0], best[1], c, Math.min(w, 24)]);
  }
  const bottom = last ? rnd(520, 700) : H + 10;
  for (const [x, y, c, w] of ends) {
    const x1 = Math.min(Math.max(x + rnd(-60, 60), 20), W - 20);
    out.push(line(c, w, wobble(x, y, x1, last ? rnd(380, 620) : bottom)));
  }
  out.push(...shape(rnd(200, 400), rnd(280, 460)));
  if (!last) {
    // לפחות שני קווים שיורדים עד הסוף, כדי שלבא בתור יהיה ממה להמשיך
    const c = pick(PEN);
    for (const x of ends.length ? [] : [rnd(180, 260), rnd(340, 420)]) out.push(line(c, 10, wobble(x, rnd(150, 300), x + rnd(-40, 40), bottom)));
  } else {
    out.push(line('#12a150', 10, [[60, bottom + 30], [540, bottom + 30]]));
  }
  return out;
}
