import { rpc } from './api.js';
import { COLORS, OPENERS, WAIT_LINES, HINTS, MASCOT, avatarSVG } from './content.js';
import { loadBots, addBot, removeBots, forgetBots, botIds, botCount } from './bots.js';
import { Pad, PEN, SIZES, H, parseStrokes, tailOf, readTail, randomStrip, renderCombined } from './draw.js';

{
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or blocked */ } },
    del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
  };
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const words = (t) => t.trim().split(/\s+/).filter(Boolean);

  const G = {
    session: store.get('yk.session'),
    st: null,
    view: 'home',
    turnKey: '',
    prompt: null,
    pad: null,
    results: null,
    resultsGame: 0,
    shown: {},
    images: {},
    offset: 0,
    pollT: 0,
    autoKey: '',
    sending: false,
    stayInReveal: false,
    settingsAt: 0,
    staging: false,
    passing: false,
    lobbyIds: null,
    seen: {},
  };

  // ------------------------------------------------------------ basics

  const VIEWS = ['home', 'lobby', 'words', 'draw', 'wait', 'reveal'];
  function show(v) {
    if (G.view === v) return;
    G.view = v;
    for (const name of VIEWS) $('v-' + name).hidden = name !== v;
    $('bar').hidden = v === 'home';
    window.scrollTo(0, 0);
  }

  let toastT = 0;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.remove('show'), 2800);
  }

  function ask(text, ok = 'כן', cancel = 'ביטול') {
    return new Promise((resolve) => {
      $('m-text').textContent = text;
      $('m-ok').textContent = ok;
      $('m-cancel').textContent = cancel;
      $('modal').hidden = false;
      $('m-ok').focus();
      const done = (v) => {
        $('modal').hidden = true;
        $('m-ok').onclick = $('m-cancel').onclick = null;
        resolve(v);
      };
      $('m-ok').onclick = () => done(true);
      $('m-cancel').onclick = () => done(false);
    });
  }

  // ------------------------------------------------------------ transitions

  const REDUCED = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function restartAnim(el) {
    if (!el) return;
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
  }

  // מחליף תוכן רק כשהוא באמת השתנה, כדי שאנימציות לא ירוצו מחדש בכל עדכון מהשרת
  function setHTML(el, html) {
    if (el.__html === html) return;
    el.__html = html;
    el.innerHTML = html;
  }

  // מסך מעבר על כל המסך: ספירה לאחור, "סבב 2", או מסך הקטיפה של החשיפה.
  // atCover רץ כשהמסך מכוסה (שם מחליפים את התצוגה מתחת), atOpen כשהוא מתחיל להיפתח.
  async function stage(kind, { big = '', sub = '', steps = null } = {}, atCover, atOpen) {
    if (REDUCED) { atCover?.(); atOpen?.(); return; }
    const el = $('stage');
    G.staging = true;
    try {
      el.className = 'stage ' + kind;
      $('stage-big').textContent = steps ? steps[0] : big;
      $('stage-sub').textContent = sub;
      el.hidden = false;
      void el.offsetWidth;
      el.classList.add('in');
      await sleep(kind === 'reveal' ? 760 : 380);
      atCover?.();
      if (steps) {
        await sleep(510);
        for (let i = 1; i < steps.length; i++) {
          $('stage-big').textContent = steps[i];
          restartAnim($('stage-big'));
          await sleep(i === steps.length - 1 ? 840 : 510);
        }
      } else {
        await sleep(kind === 'reveal' ? 1550 : 1150);
      }
      el.classList.add('out');
      atOpen?.();
      await sleep(kind === 'reveal' ? 1080 : 540);
    } finally {
      el.hidden = true;
      el.className = 'stage';
      G.staging = false;
    }
    poll();
  }

  // הדף "עף" שמאלה, לשחקן הבא
  async function passPaper(el) {
    if (REDUCED || !el?.animate) return null;
    const a = el.animate([
      { transform: 'none' },
      { transform: 'translateX(24px) rotate(3deg)', offset: 0.2 },
      { transform: 'translateX(-125vw) rotate(-16deg)' },
    ], { duration: 760, easing: 'cubic-bezier(.5, 0, .75, .25)', fill: 'forwards' });
    try { await a.finished; } catch { /* cancelled */ }
    return a;
  }

  function confetti() {
    if (REDUCED) return;
    const cols = ['#ff4632', '#2a4bd7', '#12a150', '#ffc400', '#e8368f', '#00a6c7', '#ff8a00'];
    const r = Math.random;
    $('confetti').innerHTML = Array.from({ length: 80 }, () =>
      `<i style="left:${(r() * 100).toFixed(1)}%;background:${pick(cols)};--dx:${((r() - 0.5) * 40).toFixed(1)}vw;` +
      `--rot:${Math.round(r() * 1080 - 540)}deg;--d:${(r() * 0.65).toFixed(2)}s;--t:${(2.9 + r() * 2.1).toFixed(2)}s;--w:${6 + Math.round(r() * 7)}px"></i>`).join('');
    clearTimeout(confetti.t);
    confetti.t = setTimeout(() => { $('confetti').innerHTML = ''; }, 6200);
  }

  const sess = () => ({ p_code: G.session.code, p_token: G.session.token });
  const me = () => G.st?.players.find((p) => p.id === G.st.me);
  const seated = () => (G.st?.players || []).filter((p) => p.seat !== null);
  const serverNow = () => Date.now() + G.offset;
  const autoRounds = (mode, n) => Math.min(Math.max(n, 3), mode === 'draw' ? 6 : 8);
  const roomLink = (code) => `${location.origin}${location.pathname}?r=${code}`;

  function position(round, total) {
    if (round === 0) return 'first';
    return round >= total - 1 ? 'last' : 'mid';
  }

  // ------------------------------------------------------------ polling

  let inFlight = false, again = false;
  async function poll() {
    if (inFlight) { again = true; return; }
    clearTimeout(G.pollT);
    if (!G.session) return;
    inFlight = true;
    try {
      const st = await rpc('yk_state', sess());
      $('net').hidden = true;
      G.offset = Date.parse(st.now) - Date.now();
      G.st = st;
      await onState();
    } catch (e) {
      if (e.code === 'room_not_found' || e.code === 'not_in_room') {
        inFlight = false;
        leaveLocal(e.message);
        return;
      }
      if (e.code === 'network') $('net').hidden = false;
    } finally {
      inFlight = false;
    }
    if (!G.session) return;
    if (again) { again = false; poll(); return; }
    G.pollT = setTimeout(poll, document.hidden ? 5000 : 1500);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && G.session) poll(); });

  async function onState() {
    if (G.staging || G.passing) return; // מסך מעבר באמצע: הסקר הבא ימשיך מכאן
    const room = G.st.room;
    $('bar-code').textContent = 'חדר ' + room.code;
    if (room.status === 'lobby') {
      if (G.view === 'reveal' && G.stayInReveal) { $('newround').hidden = false; return; }
      G.turnKey = '';
      renderLobby();
      show('lobby');
      return;
    }
    $('newround').hidden = true;
    if (room.status === 'playing') return onPlaying(room);
    if (room.status === 'reveal') return onReveal(room);
  }

  // ------------------------------------------------------------ home

  function saveName() {
    const name = $('nm').value.trim();
    if (!name) { $('home-err').textContent = 'צריך שם, אפילו כינוי.'; $('nm').focus(); return null; }
    store.set('yk.name', name);
    return name;
  }

  function enterRoom(res) {
    G.session = { code: res.code, token: res.token };
    store.set('yk.session', G.session);
    loadBots(res.code);
    history.replaceState(null, '', '?r=' + res.code);
    G.turnKey = ''; G.resultsGame = 0; G.stayInReveal = false;
    poll();
  }

  async function createRoom() {
    $('home-err').textContent = '';
    const name = saveName();
    if (!name) return;
    $('b-create').disabled = true;
    try { enterRoom(await rpc('yk_create_room', { p_name: name, p_mode: 'words' })); }
    catch (e) { $('home-err').textContent = e.message; }
    finally { $('b-create').disabled = false; }
  }

  // משחק בדיקה: פותחים חדר ומוסיפים שני רובוטים שמשחקים מהטלפון הזה
  async function soloGame() {
    $('home-err').textContent = '';
    const name = $('nm').value.trim() || 'אני';
    store.set('yk.name', name);
    $('b-solo').disabled = true;
    try {
      const res = await rpc('yk_create_room', { p_name: name, p_mode: 'words' });
      enterRoom(res);
      await addBot(res.code);
      await addBot(res.code);
      poll();
    } catch (e) { $('home-err').textContent = e.message; }
    finally { $('b-solo').disabled = false; }
  }

  async function addTestPlayer() {
    $('l-bot').disabled = true;
    try { await addBot(G.session.code); poll(); } catch (e) { toast(e.message); }
    finally { $('l-bot').disabled = false; }
  }

  async function joinRoom(ev) {
    ev?.preventDefault();
    $('home-err').textContent = '';
    const code = $('jc').value.replace(/\D/g, '');
    if (code.length < 4) { $('home-err').textContent = 'קוד החדר הוא 4 ספרות.'; $('jc').focus(); return; }
    const name = saveName();
    if (!name) return;
    // כבר בחדר הזה מהמכשיר הזה? חוזרים אליו
    if (G.session?.code === code) { poll(); return; }
    $('b-join').disabled = true;
    try { enterRoom(await rpc('yk_join', { p_code: code, p_name: name })); }
    catch (e) { $('home-err').textContent = e.message; }
    finally { $('b-join').disabled = false; }
  }

  function leaveLocal(msg) {
    clearTimeout(G.pollT);
    store.del('yk.session');
    forgetBots();
    G.session = null; G.st = null; G.turnKey = ''; G.resultsGame = 0; G.stayInReveal = false; G.lobbyIds = null;
    if (G.pad) { G.pad.destroy(); G.pad = null; }
    history.replaceState(null, '', location.pathname);
    $('bar-timer').hidden = true;
    $('newround').hidden = true;
    show('home');
    if (msg) toast(msg);
  }

  async function leaveRoom() {
    const playing = G.st?.room.status === 'playing';
    const ok = await ask(playing ? 'לצאת באמצע המשחק? החברים ימשיכו בלעדיכם.' : 'לצאת מהחדר?', 'יציאה', 'נשארים');
    if (!ok) return;
    await removeBots();
    try { await rpc('yk_leave', sess()); } catch { /* leaving anyway */ }
    leaveLocal();
  }

  // ------------------------------------------------------------ lobby

  function playerLi(p, extra = '') {
    const tags = [];
    if (p.host) tags.push('מארח');
    if (p.id === G.st.me) tags.push('זה אתם');
    if (botIds().has(p.id)) tags.push('רובוט בדיקה');
    return `<li class="${p.online ? '' : 'off'} ${extra}">${avatarSVG(p.color, 38)}<span class="nm">${esc(p.name)}${tags.length ? `<small>${tags.join(' · ')}</small>` : ''}</span></li>`;
  }

  function renderLobby() {
    const room = G.st.room, m = me(), players = G.st.players;
    const n = players.length;
    if ($('l-code').dataset.code !== room.code) {
      $('l-code').dataset.code = room.code;
      $('l-code').innerHTML = [...room.code].map((d, i) => `<span style="--i:${i}">${esc(d)}</span>`).join('');
    }
    $('l-count').textContent = n === 1 ? 'רק אתם בינתיים' : `${n} שחקנים בחדר`;
    const prev = G.lobbyIds;
    setHTML($('l-players'), players.map((p) => playerLi(p, prev && !prev.has(p.id) ? 'new' : '')).join(''));
    G.lobbyIds = new Set(players.map((p) => p.id));
    const link = roomLink(room.code);
    $('l-wa').href = 'https://wa.me/?text=' + encodeURIComponent(`בואו לשחק "ימשיך כבודו"! קוד החדר: ${room.code}\n${link}`);

    const host = !!m?.host;
    $('l-hostnote').textContent = host ? '' : '(המארח בוחר)';
    // לא דורסים בחירה שהמארח עשה הרגע ועוד לא חזרה מהשרת
    if (!host || Date.now() - G.settingsAt > 2500) {
      for (const b of document.querySelectorAll('.mode-opt')) b.setAttribute('aria-pressed', String(b.dataset.mode === room.mode));
      fillRounds(room.mode, n, room.rounds);
      $('s-timer').value = String(room.timer);
    } else {
      fillRounds(currentMode(), n, +$('s-rounds').value);
    }
    for (const el of [...document.querySelectorAll('.mode-opt'), $('s-rounds'), $('s-timer')]) el.disabled = !host;

    $('l-start').hidden = !host;
    $('l-wait').hidden = host;
    $('l-bots').hidden = !host;
    $('l-bot').hidden = n >= 12;
    $('l-unbot').hidden = !botCount();
    $('l-start').disabled = n < 2;
    $('l-start').textContent = n < 2 ? 'מחכים לעוד שחקן לפחות...' : 'מתחילים!';
  }

  const currentMode = () => document.querySelector('.mode-opt[aria-pressed="true"]')?.dataset.mode || 'words';

  function fillRounds(mode, n, value) {
    const sel = $('s-rounds');
    const opts = [`<option value="0">אוטומטי (${autoRounds(mode, n)})</option>`];
    for (let i = 2; i <= 12; i++) opts.push(`<option value="${i}">${i}</option>`);
    const html = opts.join('');
    if (sel.dataset.html !== html) { sel.innerHTML = html; sel.dataset.html = html; }
    sel.value = String(value);
  }

  let settingsT = 0;
  function settingsChanged() {
    G.settingsAt = Date.now();
    clearTimeout(settingsT);
    settingsT = setTimeout(async () => {
      try {
        await rpc('yk_settings', { ...sess(), p_mode: currentMode(), p_rounds: +$('s-rounds').value, p_timer: +$('s-timer').value });
        G.settingsAt = Date.now();
      } catch (e) { toast(e.message); }
    }, 250);
  }

  async function startGame() {
    $('l-start').disabled = true;
    try {
      clearTimeout(settingsT);
      await rpc('yk_settings', { ...sess(), p_mode: currentMode(), p_rounds: +$('s-rounds').value, p_timer: +$('s-timer').value });
      await rpc('yk_start', sess());
      poll();
    } catch (e) { toast(e.message); $('l-start').disabled = false; }
  }

  async function copyText(text, msg) {
    try { await navigator.clipboard.writeText(text); toast(msg); }
    catch { toast('לא הצלחנו להעתיק. אפשר לסמן ולהעתיק ידנית.'); }
  }

  // ------------------------------------------------------------ turns

  async function onPlaying(room) {
    const m = me();
    if (!m || m.seat === null) { renderWait(true); show('wait'); return; }
    const key = room.game_no + ':' + room.round;
    if (G.turnKey !== key) {
      const pr = await rpc('yk_prompt', sess());
      if (!pr) return;
      const wasTyping = (G.view === 'words' && $('w-text').value.trim()) || (G.view === 'draw' && G.pad?.strokes.length);
      if (G.turnKey && wasTyping && !G.prompt?.submitted) toast('הזמן עבר, והתור עבר הלאה.');
      const animate = G.view !== 'home'; // חוזרים לחדר אחרי רענון? בלי מסך מעבר
      G.prompt = pr;
      G.turnKey = pr.game_no + ':' + pr.round;
      if (pr.submitted) { renderWait(); show('wait'); return; }
      if (!animate) { openTurn(room); return; }
      const draw = room.mode === 'draw';
      const atCover = () => { if (G.session) openTurn(room, true); };
      const atOpen = () => { if (G.session) enterTurn(room); };
      if (pr.round === 0) {
        stage('count', { steps: ['3', '2', '1', 'יאללה!'], sub: draw ? 'כל אחד מתחיל ציור משלו' : 'כל אחד פותח סיפור משלו' }, atCover, atOpen);
      } else {
        const last = pr.round >= room.total_rounds - 1;
        const sub = last
          ? (draw ? 'מסיימים את הציור. תנו לו רגליים!' : 'סוגרים את הסיפור. תנו לו סוף!')
          : `מתוך ${room.total_rounds}. קיבלתם ${draw ? 'ציור' : 'סיפור'} של מישהו אחר.`;
        stage('round', { big: last ? 'סבב אחרון!' : `סבב ${pr.round + 1}`, sub }, atCover, atOpen);
      }
      return;
    }
    if (m.done || G.prompt?.submitted) {
      if (G.view !== 'wait') renderWait();
      show('wait');
      updateWait();
    } else {
      updateDots();
    }
  }

  function openTurn(room, staged) {
    G.autoKey = '';
    if (room.mode === 'draw') { show('draw'); renderDraw(room); }
    else { renderWords(room); show('words'); $('w-text').focus({ preventScroll: true }); }
    updateDots();
    if (!staged) enterTurn(room);
  }

  // הדף נכנס מימין, ובמשחק מילים שלוש המילים מופיעות אחת אחת
  function enterTurn(room) {
    if (room.mode === 'draw') { restartAnim($('d-wrap')); return; }
    restartAnim($('w-paper'));
    const t = G.prompt?.tail;
    $('w-tail').innerHTML = t
      ? '<span class="w" style="--k:0">...</span>' + t.split(' ').map((x, k) => `<span class="w" style="--k:${k + 1}">${esc(x)}</span>`).join(' ')
      : '';
  }

  // מי סיים עכשיו (מאז העדכון הקודם באותו סבב), בשביל אנימציית ה"סיים"
  function freshDone(tag) {
    const key = G.turnKey;
    const ids = new Set(seated().filter((p) => p.done).map((p) => p.id));
    const prev = G.seen[tag]?.key === key ? G.seen[tag].ids : null;
    G.seen[tag] = { key, ids };
    return (p) => !!prev && ids.has(p.id) && !prev.has(p.id);
  }

  function updateDots() {
    const isNew = freshDone('dots');
    const html = seated().map((p) => `<i class="${p.done ? 'on' : ''}${isNew(p) ? ' just' : ''}" title="${esc(p.name)}"></i>`).join('');
    setHTML($('w-dots'), html);
    setHTML($('d-dots'), html);
  }

  const draftKey = () => `${G.session.code}:${G.turnKey}`;

  function renderWords(room) {
    const pr = G.prompt;
    const pos = position(pr.round, room.total_rounds);
    $('w-round').textContent = `סבב ${pr.round + 1} מתוך ${room.total_rounds}`;
    $('w-hint').textContent = HINTS.words[pos];
    const fresh = pr.round === 0 || !pr.tail;
    $('w-prev').hidden = fresh;
    $('w-start').hidden = !fresh;
    $('w-start-title').textContent = pr.round === 0 ? 'אתם פותחים סיפור!' : 'הקודם דילג, אז מתחילים מחדש!';
    $('w-tail').textContent = '';
    $('w-nextwrap').hidden = pos === 'last';
    const d = store.get('yk.draft');
    $('w-text').value = d?.key === draftKey() && typeof d.text === 'string' ? d.text : '';
    updateWordsMeta();
  }

  function updateWordsMeta() {
    const w = words($('w-text').value);
    $('w-count').textContent = w.length === 1 ? 'מילה אחת' : `${w.length} מילים`;
    $('w-next').textContent = w.length ? '...' + w.slice(-3).join(' ') : '...';
    $('w-send').disabled = w.length < 3;
    $('w-send').textContent = w.length < 3 ? `עוד ${3 - w.length} מילים לפחות` : 'ימשיך כבודו!';
  }

  async function sendWords(forced) {
    if (G.sending) return;
    let text = $('w-text').value.trim();
    if (!forced && words(text).length < 3) return;
    if (!text) text = '(שתיקה רועמת)';
    G.sending = true;
    $('w-send').disabled = true;
    try {
      await rpc('yk_submit', { ...sess(), p_content: text, p_tail: null });
      G.prompt.submitted = true;
      store.del('yk.draft');
      await handOff($('w-paper'));
    } catch (e) {
      toast(e.message);
      $('w-send').disabled = false;
    } finally {
      G.sending = false;
    }
  }

  // נשלח: הדף עף לשחקן הבא, ואז מסך ההמתנה
  async function handOff(paper) {
    G.passing = true;
    let anim = null;
    try { anim = await passPaper(paper); } finally { G.passing = false; }
    renderWait();
    show('wait');
    anim?.cancel();
    poll();
  }

  // ---- draw

  function buildTools() {
    $('d-colors').innerHTML = PEN.map((c, i) => `<button class="sw" type="button" data-c="${c}" aria-label="צבע ${i + 1}" aria-pressed="${i === 0}" style="background:${c}"></button>`).join('');
    $('d-sizes').innerHTML = SIZES.map((s, i) => `<button class="sz" type="button" data-s="${s}" aria-label="עובי ${i + 1}" aria-pressed="${i === 1}"><i style="width:${6 + i * 7}px;height:${6 + i * 7}px"></i></button>`).join('');
  }

  function syncTools() {
    const p = G.pad;
    if (!p) return;
    for (const b of document.querySelectorAll('.sw')) b.setAttribute('aria-pressed', String(!p.eraser && b.dataset.c === p.color));
    for (const b of document.querySelectorAll('.sz')) b.setAttribute('aria-pressed', String(+b.dataset.s === p.size));
    $('d-eraser').setAttribute('aria-pressed', String(p.eraser));
  }

  function renderDraw(room) {
    const pr = G.prompt;
    const pos = position(pr.round, room.total_rounds);
    $('d-round').textContent = `סבב ${pr.round + 1} מתוך ${room.total_rounds}`;
    const tail = pr.tail ? readTail(pr.tail) : null;
    const empty = pr.round > 0 && !tail?.strokes.length;
    $('d-hint').textContent = empty ? HINTS.draw.empty : HINTS.draw[pos];
    const d = store.get('yk.draft');
    const strokes = d?.key === draftKey() ? parseStrokes(d.strokes) : [];
    const prev = G.pad;
    if (prev) prev.destroy();
    G.pad = new Pad($('d-canvas'), {
      tail: tail?.strokes.length ? tail : null,
      strokes,
      onChange: () => store.set('yk.draft', { key: draftKey(), strokes: G.pad.strokes }),
    });
    if (prev) { G.pad.color = prev.color; G.pad.size = prev.size; }
    syncTools();
  }

  async function sendDraw(forced) {
    if (G.sending || !G.pad) return;
    const strokes = G.pad.strokes;
    if (!forced && !strokes.length) { toast('ציירו משהו קודם.'); return; }
    G.sending = true;
    $('d-send').disabled = true;
    try {
      await rpc('yk_submit', { ...sess(), p_content: JSON.stringify(strokes), p_tail: JSON.stringify(tailOf(strokes, randomStrip())) });
      G.prompt.submitted = true;
      store.del('yk.draft');
      await handOff($('d-wrap'));
    } catch (e) {
      toast(e.message);
    } finally {
      G.sending = false;
      $('d-send').disabled = false;
    }
  }

  // ---- timer

  setInterval(() => {
    const room = G.st?.room;
    const el = $('bar-timer');
    if (!room || room.status !== 'playing' || !room.timer || !room.round_started_at || !G.session) { el.hidden = true; return; }
    const left = Math.ceil((Date.parse(room.round_started_at) + room.timer * 1000 - serverNow()) / 1000);
    el.hidden = false;
    el.textContent = left > 0 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'הזמן נגמר';
    el.classList.toggle('low', left <= 10);
    const myTurn = (G.view === 'words' || G.view === 'draw') && G.prompt && !G.prompt.submitted;
    if (left <= 0 && myTurn && G.autoKey !== G.turnKey) {
      G.autoKey = G.turnKey;
      toast('הזמן נגמר! שולחים את מה שיש.');
      if (G.view === 'words') sendWords(true); else sendDraw(true);
    }
  }, 250);

  // ------------------------------------------------------------ wait

  let lineT = 0;
  function renderWait(spectator) {
    $('wt-title').textContent = spectator ? 'המשחק כבר רץ' : 'נשלח!';
    $('wt-line').textContent = spectator ? 'תיכנסו בסיבוב הבא. בינתיים, תהנו מהמתח.' : pick(WAIT_LINES);
    clearInterval(lineT);
    if (!spectator) lineT = setInterval(() => { if (G.view === 'wait') $('wt-line').textContent = pick(WAIT_LINES); }, 5000);
    updateWait();
  }

  function updateWait() {
    const room = G.st?.room;
    if (!room) return;
    const list = seated();
    const pending = list.filter((p) => !p.done);
    $('wt-status').textContent = pending.length
      ? `מחכים ל${pending.length === 1 ? '' : '-' + pending.length + ' '}${pending.length === 1 ? pending[0].name : 'שחקנים'}...`
      : 'כולם סיימו! עוד רגע...';
    const isNew = freshDone('wait');
    setHTML($('wt-players'), list.map((p) => playerLi(p, p.done ? 'done' + (isNew(p) ? ' just' : '') : '')
      .replace('</li>', `<span class="st">${p.done ? 'סיים' : 'עובד...'}</span></li>`)).join(''));
    const age = (serverNow() - Date.parse(room.round_started_at)) / 1000;
    const limit = (room.timer || 180) + 20;
    const m = me();
    $('wt-skip').hidden = !(pending.length && ((m?.host && age > 15) || age > limit));
  }

  async function skipStuck() {
    const ok = await ask('לדלג על מי שעוד לא סיים? הקטע שלהם יישאר ריק והמשחק ימשיך.', 'מדלגים', 'מחכים עוד');
    if (!ok) return;
    try { await rpc('yk_skip', sess()); poll(); } catch (e) { toast(e.message); }
  }

  // ------------------------------------------------------------ reveal

  async function onReveal(room) {
    if (G.resultsGame !== room.game_no) {
      const res = await rpc('yk_results', sess());
      G.results = res;
      G.resultsGame = room.game_no;
      G.shown = {};
      G.images = {};
      if (G.pad) { G.pad.destroy(); G.pad = null; }
      store.del('yk.draft');
      const atCover = () => {
        if (!G.session) return;
        $('r-list').innerHTML = '';
        show('reveal');
        G.stayInReveal = true;
        hostButtons();
      };
      const atOpen = () => { if (G.session) { renderReveal(true); confetti(); } };
      if (G.view === 'home') { atCover(); atOpen(); }
      else stage('reveal', { big: 'ו... הנה מה שיצא!', sub: res.mode === 'draw' ? 'כל הציורים, מחוברים' : 'כל הסיפורים, מההתחלה' }, atCover, atOpen);
      return;
    }
    if (G.view !== 'reveal') {
      renderReveal(true);
      show('reveal');
      G.stayInReveal = true;
    }
    hostButtons();
  }

  function hostButtons() {
    const host = !!me()?.host;
    $('r-again').hidden = !host;
    $('r-guest').hidden = host;
  }

  function renderReveal(enter) {
    const res = G.results;
    const chains = res.chains || [];
    $('r-sub').textContent = res.mode === 'draw'
      ? `${chains.length} ציורים. לחצו "ימשיך כבודו" כדי לחשוף עוד חלק, או על ציור כדי להגדיל.`
      : `${chains.length} סיפורים. קראו בקול, קטע אחרי קטע.`;
    for (const c of chains) if (!G.shown[c.chain]) G.shown[c.chain] = 1;
    if (res.mode === 'draw') {
      $('r-list').className = 'gallery';
      $('r-list').innerHTML = chains.map((c, i) => artCard(c, i, enter)).join('');
      chains.forEach((c) => paintArt(c));
    } else {
      $('r-list').className = 'stories';
      $('r-list').innerHTML = chains.map((c, i) => storyCard(c, i, enter ? 0 : Infinity, enter)).join('');
    }
    updateAllBtn();
  }

  function updateAllBtn() {
    const chains = G.results?.chains || [];
    $('r-all').hidden = chains.every((c) => G.shown[c.chain] >= c.entries.length);
  }

  // fresh: מאיזה קטע להתחיל אנימציית "הקלדה" (קטעים שנחשפו עכשיו). enter: הכרטיס נכנס בפעם הראשונה
  function storyCard(c, i, fresh = Infinity, enter = false) {
    const total = c.entries.length;
    const shown = Math.min(G.shown[c.chain], total);
    const visible = c.entries.slice(0, shown);
    const count = visible.slice(Math.min(fresh, shown)).reduce((n, e) => n + (e.skipped ? 1 : e.content.split(' ').length), 0);
    const step = Math.max(30, Math.min(95, Math.round(2200 / Math.max(count, 1))));
    let k = 0;
    const segs = visible.map((e, idx) => {
      const isFresh = idx >= fresh;
      const cls = isFresh ? ' fresh' : '';
      const style = `--pc:${COLORS[e.color % COLORS.length]}`;
      if (e.skipped) return `<span class="seg skip${cls}" style="${style};--k:${isFresh ? k++ : 0}">(התור של ${esc(e.player)} עבר הלאה)</span>`;
      const w = e.content.split(' ');
      const cut = idx === total - 1 ? w.length : Math.max(w.length - 3, 0);
      const k0 = k;
      const wrap = (arr) => arr.map((x) => (isFresh ? `<span class="w" style="--k:${k++}">${esc(x)}</span>` : esc(x))).join(' ');
      const head = wrap(w.slice(0, cut)), tail = wrap(w.slice(cut));
      return `<span class="seg${cls}" style="${style};--k:${isFresh ? k0 : 0}"><b class="who">${esc(e.player)}</b>${head}${head && tail ? ' ' : ''}${tail ? `<mark>${tail}</mark>` : ''}</span>`;
    }).join(' ');
    const more = shown < total;
    return `<article class="card story${enter ? ' enter' : ''}" data-chain="${c.chain}" style="--i:${i}">
      <h3>סיפור ${i + 1} <small>נפתח על ידי ${esc(c.entries[0]?.player)} · ${total} קטעים</small></h3>
      <p class="story-text" style="--step:${step}ms;--base:${enter ? i * 150 + 470 : 0}ms">${segs}</p>
      <div class="share-row">
        ${more ? `<button class="btn primary small" type="button" data-act="more">ימשיך כבודו (${shown}/${total})</button><button class="btn small" type="button" data-act="all">הכל</button>` : ''}
        <button class="btn small" type="button" data-act="copy">העתקת הסיפור</button>
      </div>
    </article>`;
  }

  function storyText(c, i) {
    return `סיפור ${i + 1} (ימשיך כבודו)\n` + c.entries.filter((e) => !e.skipped).map((e) => e.content).join(' ');
  }

  function combined(c) {
    if (!G.images[c.chain]) {
      const segs = c.entries.map((e) => ({ skipped: e.skipped, strokes: parseStrokes(e.content), strip: readTail(e.tail).s, e }));
      const out = renderCombined(segs, 1);
      out.url = out.canvas.toDataURL('image/png');
      G.images[c.chain] = out;
    }
    return G.images[c.chain];
  }

  function artCard(c, i, enter = false) {
    const shown = Math.min(G.shown[c.chain], c.entries.length);
    const more = shown < c.entries.length;
    const names = c.entries.slice(0, shown).map((e) => `<b class="who" style="--pc:${COLORS[e.color % COLORS.length]}">${esc(e.player)}${e.skipped ? ' (דילג)' : ''}</b>`).join('');
    return `<figure class="card art${enter ? ' enter' : ''}" data-chain="${c.chain}" style="--i:${i}">
      <h3>ציור ${i + 1}</h3>
      <div class="art-win" data-act="zoom"><img alt="ציור ${i + 1}"><div class="cut" ${more ? '' : 'hidden'}></div></div>
      <figcaption class="names">${names}</figcaption>
      <div class="share-row">
        ${more ? `<button class="btn primary small" type="button" data-act="more">ימשיך כבודו (${shown}/${c.entries.length})</button><button class="btn small" type="button" data-act="all">הכל</button>` : `<button class="btn small" type="button" data-act="zoom">הגדלה ושמירה</button>`}
      </div>
    </figure>`;
  }

  // גובה החלק הגלוי של ציור, עד הקטע האחרון שנחשף (ביחידות של הלוח)
  function visibleH(c, shown) {
    const n = c.entries.slice(0, shown).filter((e) => !e.skipped).length;
    return n ? combined(c).offsets[n - 1] + H : H;
  }

  // מציג רק את החלק העליון של הציור. from: הגובה הקודם, כדי "לגלול" את הציור למטה כמו מגילה
  function paintArt(c, from) {
    const el = document.querySelector(`.art[data-chain="${c.chain}"]`);
    if (!el) return;
    const img = combined(c);
    const vis = Math.min(visibleH(c, G.shown[c.chain]), img.totalH);
    const win = el.querySelector('.art-win');
    el.querySelector('img').src = img.url;
    win.style.aspectRatio = `600 / ${vis}`;
    if (from && from < vis && !REDUCED && win.animate) {
      const w = win.offsetWidth;
      win.animate([{ height: `${(w * from) / 600}px` }, { height: `${(w * vis) / 600}px` }],
        { duration: 1080, easing: 'cubic-bezier(.3, .7, .2, 1)' });
    }
  }

  // before: כמה קטעים היו גלויים קודם, כדי להנפיש רק את מה שנחשף עכשיו
  function rerenderChain(chainNo, before) {
    const chains = G.results.chains;
    const i = chains.findIndex((c) => c.chain === chainNo);
    const c = chains[i];
    const old = document.querySelector(`[data-chain="${chainNo}"]`);
    if (!old) return;
    if (G.results.mode === 'draw') {
      old.outerHTML = artCard(c, i);
      paintArt(c, visibleH(c, before));
    } else {
      old.outerHTML = storyCard(c, i, before);
    }
    updateAllBtn();
  }

  function onRevealClick(ev) {
    const btn = ev.target.closest('[data-act]');
    if (!btn) return;
    const card = btn.closest('[data-chain]');
    const chainNo = +card.dataset.chain;
    const chains = G.results.chains;
    const i = chains.findIndex((c) => c.chain === chainNo);
    const c = chains[i];
    const act = btn.dataset.act;
    if (act === 'more' || act === 'all') {
      const before = G.shown[chainNo];
      G.shown[chainNo] = act === 'all' ? c.entries.length : before + 1;
      rerenderChain(chainNo, before);
      document.querySelector(`[data-chain="${chainNo}"] [data-act="more"]`)?.focus({ preventScroll: true });
    } else if (act === 'copy') {
      copyText(storyText(c, i), 'הסיפור הועתק. עכשיו להדביק בקבוצה!');
    } else if (act === 'zoom') {
      if (G.shown[chainNo] < c.entries.length) {
        const before = G.shown[chainNo];
        G.shown[chainNo] = c.entries.length;
        rerenderChain(chainNo, before);
      }
      const img = combined(c);
      $('lb-img').src = img.url;
      $('lb-save').href = img.url;
      $('lb-save').download = `yamshich-kvodo-${G.st.room.code}-${i + 1}.png`;
      $('lightbox').hidden = false;
    }
  }

  async function playAgain() {
    $('r-again').disabled = true;
    try {
      await rpc('yk_restart', sess());
      G.stayInReveal = false;
      poll();
    } catch (e) { toast(e.message); }
    finally { $('r-again').disabled = false; }
  }

  // ------------------------------------------------------------ wiring

  function bind() {
    $('b-create').addEventListener('click', createRoom);
    $('b-solo').addEventListener('click', soloGame);
    $('l-bot').addEventListener('click', addTestPlayer);
    $('l-unbot').addEventListener('click', async () => { await removeBots(); poll(); });
    $('f-home').addEventListener('submit', joinRoom);
    $('jc').addEventListener('input', () => { $('jc').value = $('jc').value.replace(/\D/g, '').slice(0, 6); });
    $('bar-leave').addEventListener('click', leaveRoom);

    $('l-copy').addEventListener('click', () => copyText(roomLink(G.st.room.code), 'הקישור הועתק. שלחו לחברים!'));
    for (const b of document.querySelectorAll('.mode-opt')) {
      b.addEventListener('click', () => {
        for (const o of document.querySelectorAll('.mode-opt')) o.setAttribute('aria-pressed', String(o === b));
        fillRounds(b.dataset.mode, G.st.players.length, +$('s-rounds').value);
        settingsChanged();
      });
    }
    $('s-rounds').addEventListener('change', settingsChanged);
    $('s-timer').addEventListener('change', settingsChanged);
    $('l-start').addEventListener('click', startGame);

    $('w-text').addEventListener('input', () => {
      updateWordsMeta();
      store.set('yk.draft', { key: draftKey(), text: $('w-text').value });
    });
    $('w-opener').addEventListener('click', () => {
      let o = pick(OPENERS);
      if (o === $('w-text').value) o = pick(OPENERS);
      $('w-text').value = o;
      $('w-text').dispatchEvent(new Event('input'));
    });
    $('w-send').addEventListener('click', () => sendWords(false));

    buildTools();
    $('d-colors').addEventListener('click', (e) => {
      const b = e.target.closest('.sw');
      if (!b || !G.pad) return;
      G.pad.color = b.dataset.c;
      G.pad.eraser = false;
      syncTools();
    });
    $('d-sizes').addEventListener('click', (e) => {
      const b = e.target.closest('.sz');
      if (!b || !G.pad) return;
      G.pad.size = +b.dataset.s;
      syncTools();
    });
    $('d-eraser').addEventListener('click', () => { if (G.pad) { G.pad.eraser = !G.pad.eraser; syncTools(); } });
    $('d-undo').addEventListener('click', () => G.pad?.undo());
    $('d-clear').addEventListener('click', async () => {
      if (G.pad?.strokes.length && await ask('למחוק את כל הציור?', 'מוחקים', 'ביטול')) G.pad.clear();
    });
    $('d-send').addEventListener('click', () => sendDraw(false));

    $('wt-skip').addEventListener('click', skipStuck);

    $('r-list').addEventListener('click', onRevealClick);
    $('r-all').addEventListener('click', () => {
      for (const c of G.results.chains) {
        const before = G.shown[c.chain];
        if (before >= c.entries.length) continue;
        G.shown[c.chain] = c.entries.length;
        rerenderChain(c.chain, before);
      }
    });
    $('r-again').addEventListener('click', playAgain);
    $('r-tolobby').addEventListener('click', () => {
      G.stayInReveal = false;
      $('newround').hidden = true;
      poll();
    });
    $('lb-close').addEventListener('click', () => { $('lightbox').hidden = true; });
    $('lightbox').addEventListener('click', (e) => { if (e.target === $('lightbox') || e.target.classList.contains('lb-img')) $('lightbox').hidden = true; });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (!$('lightbox').hidden) $('lightbox').hidden = true;
      else if (!$('modal').hidden) $('m-cancel').click();
    });
  }

  function init() {
    for (const el of document.querySelectorAll('[data-mascot]')) el.innerHTML = MASCOT;
    for (const el of document.querySelectorAll('.prev-face svg, .wait-face svg, .stage-face svg')) el.setAttribute('aria-hidden', 'true');
    $('nm').value = store.get('yk.name') || '';
    const fromUrl = (new URLSearchParams(location.search).get('r') || location.hash.slice(1)).replace(/\D/g, '').slice(0, 6);
    if (fromUrl) $('jc').value = fromUrl;
    bind();
    if (G.session && (!fromUrl || fromUrl === G.session.code)) {
      toast('חוזרים לחדר...');
      loadBots(G.session.code);
      poll();
    } else {
      G.session = null; // נשמר באחסון עד שמצטרפים לחדר אחר
      if (fromUrl) ($('nm').value ? $('b-join') : $('nm')).focus({ preventScroll: true });
    }
  }

  init();
}
