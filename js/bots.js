// שחקני בדיקה: משחק לבד מול "רובוטים" שרצים בטלפון של המארח.
// כל רובוט הוא שחקן רגיל בחדר (הצטרף עם yk_join ויש לו טוקן משלו). הדף שומר אותם מחוברים,
// ובכל תור "חושב" כמה שניות ושולח בשמם המשך לסיפור, או ציור שממשיך את הקווים שקיבלו (botbrain.js).
import { rpc } from './api.js';
import { readTail, tailOf, randomStrip } from './draw.js';
import { botText, botDrawing, thinkMs } from './botbrain.js';

const NAMES = ['בוטי', 'רובי', 'ביפי', 'צ׳יפי', 'זומבי', 'טוסטר', 'מברג', 'פיקסל', 'בורג', 'קפקף', 'מיקסר'];
const KEY = 'yk.bots';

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
  // מכינים את התשובה מראש, ו"חושבים" זמן שמתאים לה (כמו אדם שכותב או מצייר), כדי שיהיה מה לראות במסך ההמתנה
  if (!d || d.key !== key) {
    const last = pr.round >= st.room.total_rounds - 1;
    let body;
    if (st.room.mode === 'words') {
      const text = botText({ round: pr.round, last, tail: pr.tail, gameKey: code + ':' + pr.game_no });
      body = { p_content: text, p_tail: null };
    } else {
      const strokes = botDrawing({ tail: pr.tail ? readTail(pr.tail) : null, round: pr.round, last });
      body = { p_content: JSON.stringify(strokes), p_tail: JSON.stringify(tailOf(strokes, randomStrip())) };
    }
    due[b.token] = { key, body, at: Date.now() + thinkMs(st.room.mode, body.p_content) };
    return;
  }
  if (Date.now() < d.at) return;
  await rpc('yk_submit', { ...s, ...d.body });
  delete due[b.token];
}
