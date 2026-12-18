import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const MESSAGES = {
  room_not_found: 'לא מצאנו חדר עם הקוד הזה. בדקו את הספרות.',
  not_in_room: 'כבר לא נמצאים בחדר הזה.',
  game_started: 'המשחק בחדר הזה כבר התחיל. בקשו מהמארח לפתוח סיבוב חדש ונסו שוב.',
  room_full: 'החדר מלא: עד 12 שחקנים.',
  bad_name: 'צריך שם, אפילו כינוי.',
  need_players: 'צריך לפחות 2 שחקנים בחדר.',
  not_host: 'רק המארח יכול לעשות את זה.',
  busy: 'יש עומס רגעי. נסו שוב בעוד דקה.',
  network: 'אין חיבור לשרת. בדקו את האינטרנט ונסו שוב.',
  too_long: 'זה ארוך מדי. נסו לקצר.',
  empty: 'צריך לכתוב משהו.',
  too_early: 'עוד מוקדם לדלג. תנו להם עוד רגע.',
  bad_drawing: 'הציור לא נשמר. נסו שוב.',
  bad_settings: 'ההגדרה הזאת לא אפשרית.',
};

export class ApiError extends Error {
  constructor(code) {
    super(MESSAGES[code] || 'המשחק התקדם בינתיים, או שמשהו השתבש. נסו שוב.');
    this.code = code;
  }
}

export async function rpc(fn, args) {
  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
    });
  } catch {
    throw new ApiError('network');
  }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* not json */ }
  if (!res.ok) throw new ApiError(data?.message || `http_${res.status}`);
  return data;
}
