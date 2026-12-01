// 汪汪出牌 3D｜前端控制：API、事件演出佇列、HUD、手牌、交棒遮罩
import { World, SEAT_MARKS, DOG_CHOICES } from './scene.js';
import { faceURL, cardName, COLOR_HEX, COLOR_NAME } from './cards.js';

const $ = (s) => document.querySelector(s);
const G = {
  game: null, tokens: {}, humanSeats: [], state: null, lastSeq: 0, viewer: null, busy: false, flow: 'setup',
  sel: null, color: null, queue: Promise.resolve(), autoCam: true, view: 'play', aiTimer: null, barkUntil: 0,
  skipping: false, resultShown: false, test: false, epoch: 0,
};
window.__woof = G;
const world = new World($('#stage'));
G.world = world;

// ---------------- API ----------------
async function api(path, body) {
  const opt = body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  const r = await fetch(path, opt);
  let data = {};
  try { data = await r.json(); } catch { data = { ok: false, error: '伺服器沒有回應' }; }
  return { status: r.status, data };
}
const tokenOf = (seat) => (seat == null ? null : G.tokens[String(seat)] || null);
const isHuman = (seat) => G.humanSeats.includes(seat);
const seatName = (seat) => (G.state ? `${SEAT_MARKS[seat]} ${G.state.seats[seat].name}` : '');

// ---------------- 音效（照 A 組 汪汪_UNO_3D.html：瀏覽器即時產生的短「嗶」聲，不用音效檔） ----------------
// 出牌 520Hz、喊汪 780Hz、錯牌 180Hz、自己抽牌 400Hz、抓包 220Hz；三角波、約 0.2 秒
let audioCtx = null;
G.soundOn = (() => { try { return localStorage.getItem('woof-sound') !== 'off'; } catch { return true; } })();
function beep(f) {
  if (!G.soundOn || G.skipping) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain(), t = audioCtx.currentTime;
    o.frequency.value = f; o.type = 'triangle';
    g.gain.setValueAtTime(0.08, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.connect(g); g.connect(audioCtx.destination); o.start(); o.stop(t + 0.2);
  } catch { /* 瀏覽器不支援就安靜 */ }
}
G.beep = beep;
function renderSoundBtn() { const b = $('#sndbtn'); if (!b) return; b.textContent = G.soundOn ? '🎵 音效開' : '💤 音效關'; b.setAttribute('aria-pressed', String(G.soundOn)); }
$('#sndbtn').addEventListener('click', () => {
  G.soundOn = !G.soundOn; renderSoundBtn();
  try { localStorage.setItem('woof-sound', G.soundOn ? 'on' : 'off'); } catch { /* 存不了就算了 */ }
  if (G.soundOn) beep(520);
});
renderSoundBtn();

function toast(msg, info = false) {
  const t = $('#toast'); t.textContent = msg; t.className = info ? 'info' : ''; t.hidden = false;
  clearTimeout(toast.h); toast.h = setTimeout(() => { t.hidden = true; }, 2600);
}

// ---------------- 開局 ----------------
async function startGame(body, test = false, restart = false) {
  G.epoch++; clearTimeout(G.aiTimer); G.busy = true; G.flow = 'loading';
  const r = restart ? await api('/api/restart', { game: G.game }) : await api(test ? '/api/test/new' : '/api/new', body);
  if (!r.data.ok) { toast(r.data.error || '開局失敗'); G.busy = false; return; }
  Object.assign(G, { game: r.data.game, tokens: r.data.tokens, humanSeats: Object.keys(r.data.tokens).map(Number), lastSeq: 0, sel: null, color: null, resultShown: false, test });
  G.viewer = G.humanSeats.length === 1 ? G.humanSeats[0] : null;
  $('#result').open && $('#result').close();
  $('#log').innerHTML = '';
  world.winnerShown = -1; world.setWinner(null); world.clearTags();
  world.setDogStyles(G.dogStyles || []);
  G.state = r.data.state; world.sync(G.state); renderUI();
  // 開場：全景緩推到行動區（≤ 3 秒，可跳過）
  G.flow = 'intro'; $('#introhint').hidden = false;
  await world.intro();
  $('#introhint').hidden = true;
  world.setView(G.view, true);
  G.busy = false; G.flow = 'idle';
  await refresh(true);
}

async function refresh(instant = false) {
  if (!G.game) return;
  const ep = G.epoch;
  const tok = tokenOf(G.viewer);
  const r = await api(`/api/state?game=${G.game}&since=${G.lastSeq}${tok ? '&token=' + tok : ''}`);
  if (ep !== G.epoch) return;
  if (!r.data.ok) { toast(r.data.error || '同步失敗'); return; }
  return handle(r.data.state, instant);
}

function handle(state, instant = false) {
  const ep = G.epoch;
  G.queue = G.queue.then(() => (ep === G.epoch ? apply(state, instant) : null)).catch(e => { console.error(e); G.busy = false; });
  return G.queue;
}

// ---------------- 事件演出（依伺服器事件順序） ----------------
async function apply(state, instant) {
  const evs = state.events.filter(e => e.seq > G.lastSeq);
  G.busy = true; G.flow = 'anim'; renderControls();
  world.instant = instant || G.skipping;
  let focused = false;
  for (const ev of evs) {
    log(ev); eventTags(ev);
    if (!(instant || G.skipping)) {
      try { focused = (await playEvent(ev)) || focused; } catch (e) { console.error(e); }
    }
    G.lastSeq = ev.seq;
  }
  world.instant = false; G.skipping = false;
  if (focused && G.autoCam) await world.setView(G.view, false, 0.4);
  if (state.last_seq > G.lastSeq) G.lastSeq = state.last_seq;
  G.state = state;
  world.sync(state);
  G.busy = false; G.flow = state.over ? 'over' : 'idle';
  if (state.bark) G.barkUntil = performance.now() + state.bark.ms_left;
  afterState();
  renderUI();
}

// 結果標籤：留在犬偶旁，方便檢查（跳過動畫時也會套用）
function eventTags(ev) {
  const t = { skip: ['被跳過', '#fff4df'], penalty: [`罰抽 +${ev.n}・跳過`, '#ffe3c4'], catch: [`被抓包 +${ev.n}`, '#ffd9d2'], bark: ['已喊汪 ✔', '#fff1b8'] }[ev.type];
  if (t) world.setTag(ev.seat, t[0], t[1]);
  if (ev.type === 'play') world.clearTag(ev.seat);
  if (ev.type === 'finish') world.setTag(ev.seat, `${['🥇', '🥈', '🥉'][ev.place - 1] || ''} 第 ${ev.place} 名`, '#ffe08a');   // 出完的狗先在座位上等，最後一起上台
  if (ev.type === 'win') world.clearTags();
}

async function playEvent(ev) {
  const cam = G.autoCam;
  switch (ev.type) {
    case 'play': {
      beep(520);
      if (cam) world.focus(world.slotPoint(), 6.5, 0.4);
      await world.flyCard(ev.card, ev.seat);
      world.setTop(ev.card); world.setColor(ev.color); world.setFan(ev.seat, Math.max(0, world.counts[ev.seat] - 1));
      return cam;
    }
    case 'skip': await world.skipFx(ev.seat); return false;
    case 'reverse': await world.setDirection(ev.direction); return false;
    case 'penalty': await Promise.all([world.drawTo(ev.seat, ev.n), world.bubble(ev.seat, `+${ev.n} 張`, '#ffe3c4')]); return false;
    case 'draw': if (ev.seat === G.viewer) beep(400); await world.drawTo(ev.seat, ev.n); return false;
    case 'turn': await world.setPointer(ev.seat); return false;
    case 'last_card':
      if (cam) world.focus(world.seatPoint(ev.seat), 5.5, 0.4);
      world.setWarn(ev.seat, true); await world.bubble(ev.seat, '剩 1 張！', '#ffd54a'); return cam;
    case 'bark':
      beep(780);
      world.setWarn(ev.seat, false);
      if (cam) world.focus(world.seatPoint(ev.seat), 5.5, 0.4);
      await Promise.all([world.ringBell(1), world.bubble(ev.seat, '汪！')]); return cam;
    case 'catch':
      beep(220);
      world.setWarn(ev.seat, false);
      if (cam) world.focus(world.seatPoint(ev.seat), 6, 0.4);
      await Promise.all([world.ringBell(1.6), world.bubble(ev.by, '抓包！', '#ffd9d2')]);
      await world.drawTo(ev.seat, ev.n); return cam;
    case 'window_closed': world.setWarn(ev.seat, false); return false;
    case 'finish':   // 出完牌：在自己座位上開心一下，等到前三名都出爐再一起上台
      await world.bubble(ev.seat, `第 ${ev.place} 名！`, '#ffe08a'); return false;
    case 'win': {    // 前三名一起跳上頒獎台，獎牌掛脖子
      const podium = ev.podium && ev.podium.length ? ev.podium : [ev.seat];
      if (cam) world.focus(world.podiumTop(), 7, 0.5);
      await world.celebrate(podium); world.setPodium(podium); return cam;
    }
    default: return false;
  }
}

function log(ev) {
  if (!ev.text) return;
  const li = document.createElement('li'); li.textContent = ev.text; li.dataset.type = ev.type;
  const ol = $('#log'); ol.appendChild(li); while (ol.children.length > 60) ol.firstChild.remove(); ol.scrollTop = ol.scrollHeight;
}

// ---------------- 狀態之後：交棒、電腦、結算 ----------------
function afterState() {
  const s = G.state;
  clearTimeout(G.aiTimer);
  if (s.over) {
    hideMask();
    if (!G.resultShown) { G.resultShown = true; setTimeout(showResult, G.test ? 600 : 1300); }
    return;
  }
  const cur = s.current;
  if (G.humanSeats.length > 1) {
    if (isHuman(cur)) { if (G.viewer !== cur) { G.viewer = null; showMask(cur); } }
    else { G.viewer = null; hideMask(); }
  }
  if (!isHuman(cur)) {
    const ep = G.epoch;
    G.aiTimer = setTimeout(() => aiStep(ep), Math.max(80, s.ai_wait_ms || 0));
  }
}

async function aiStep(ep) {
  if (ep !== G.epoch || G.busy) { if (ep === G.epoch) G.aiTimer = setTimeout(() => aiStep(ep), 150); return; }
  const tok = tokenOf(G.viewer);
  const r = await api('/api/ai_step', { game: G.game, version: G.state.version, token: tok, since: G.lastSeq });
  if (ep !== G.epoch) return;
  if (r.data.wait_ms) { G.aiTimer = setTimeout(() => aiStep(ep), Math.max(60, r.data.wait_ms)); return; }
  if (!r.data.ok) { await refresh(); return; }
  await handle(r.data.state);
}

function showMask(seat) {
  G.flow = 'mask';
  $('#masktitle').textContent = `請把裝置交給 ${seatName(seat)}`;
  $('#mask').hidden = false; document.body.classList.add('masked');
  $('#mask .maskcard').appendChild($('#barkpanel'));
  $('#maskgo').dataset.seat = seat; setTimeout(() => $('#maskgo').focus(), 50);
}
function hideMask() {
  if ($('#mask').hidden) return;
  $('#mask').hidden = true; document.body.classList.remove('masked');
  $('#seats').after($('#barkpanel'));
}
$('#maskgo').addEventListener('click', async () => {
  const seat = Number($('#maskgo').dataset.seat);
  if (G.state && G.state.current === seat) { G.viewer = seat; hideMask(); await refresh(true); }
});

function showResult() {
  const s = G.state; if (!s || !s.over) return;
  $('#resulttitle').textContent = `🏅 ${seatName(s.winner)} 獲勝！`;
  $('#ranking').innerHTML = s.ranking.map(r => `<li class="${r.rank === 1 ? 'win' : ''}">第 ${r.rank} 名　${SEAT_MARKS[r.seat]} ${r.name}　剩 ${r.left} 張</li>`).join('');
  $('#result').showModal();
}

// ---------------- 動作 ----------------
async function act(type, extra = {}, seat = G.viewer) {
  if (G.busy || !G.state || G.state.over && type !== 'restart') return;
  const tok = tokenOf(seat); if (!tok) return;
  // 送出到畫面同步完成前都保持 busy：否則中間空檔會被當成「還是輪到我、手牌沒變」，快速點擊會點到舊手牌
  G.busy = true; G.flow = 'sync'; renderControls();
  const done = () => { if (G.flow === 'sync') { G.busy = false; G.flow = G.state && G.state.over ? 'over' : 'idle'; renderUI(); } };
  const r = await api('/api/action', Object.assign({ game: G.game, token: tok, version: G.state.version, action_id: crypto.randomUUID ? crypto.randomUUID() : String(Math.random()), type }, extra));
  if (!r.data.ok) {
    toast(r.data.code === 'stale' ? '畫面已和伺服器重新同步' : r.data.error, r.data.code === 'stale');
    world.instant = false;
    await refresh(true); done();
    return false;
  }
  G.sel = null; G.color = null;
  await refresh(); done();
  return true;
}

function selectedCard() {
  const me = G.state && G.state.me; if (!me || G.sel == null) return null;
  return me.hand.find(c => c.id === G.sel) || null;
}
function myTurn() { const s = G.state; return s && s.me && !s.over && s.current === s.me.seat && G.viewer === s.me.seat; }

function playSelected() {
  const c = selectedCard(); if (!c || !myTurn() || G.busy) return;
  if (!G.state.me.legal.includes(c.id)) { toast('這張牌的顏色或數字不符合規則！'); return; }
  if (c.color === '黑' && !G.color) { toast('請先選擇顏色', true); return; }
  const pending = G.state.me.pending_card;
  if (pending) act('play_drawn', { color: G.color });
  else act('play', { card_id: c.id, color: G.color });
}
function catcherSeat() {
  const b = G.state && G.state.bark; if (!b || G.state.over) return null;
  if (G.viewer != null && G.viewer !== b.owner) return G.viewer;
  return G.humanSeats.find(s => s !== b.owner) ?? null;
}

$('#playbtn').addEventListener('click', () => { const me = G.state && G.state.me; if (me && me.pending_card) pickCard(me.pending_card.id); });
$('#drawbtn').addEventListener('click', () => { if (myTurn()) act('draw'); });
$('#keepbtn').addEventListener('click', () => { if (myTurn()) act('keep'); });
$('#barkbtn').addEventListener('click', () => { const b = G.state && G.state.bark; if (b && tokenOf(b.owner)) act('bark', {}, b.owner); });
$('#catchbtn').addEventListener('click', () => { const s = catcherSeat(); if (s != null) act('catch', {}, s); });
$('#colorpick').addEventListener('click', e => { const b = e.target.closest('button[data-c]'); if (!b) return; G.color = b.dataset.c; playSelected(); });
$('#cancelpick').addEventListener('click', () => { G.sel = null; G.color = null; renderHand(); renderControls(); });
world.onCardPick = (id) => pickCard(id);   // 點 3D 桌上自己的牌＝直接出牌
world.onDeckPick = () => { if (!$('#drawbtn').hidden && !$('#drawbtn').disabled) $('#drawbtn').click(); };   // 點中央牌堆＝抽牌
world.attachOverlay($('#tablectl'));
function pickCard(id) {
  const me = G.state && G.state.me; if (!me || G.busy) return;
  if (!myTurn()) { toast(G.state.over ? '本局已結束' : '還沒輪到你'); return; }
  if (me.pending_card && id !== me.pending_card.id) { toast('抽牌後只能決定剛抽到的那張', true); return; }
  if (!me.legal.includes(id)) { toast('這張牌的顏色或數字不符合規則！'); beep(180); G.sel = null; renderHand(); return; }
  const c = me.hand.find(x => x.id === id);
  G.sel = id; G.color = null;
  if (c && c.color === '黑') { renderHand(); renderControls(); return; }   // 變色／+4：先在桌子中間選顏色
  playSelected();
}
$('#skipbtn').addEventListener('click', skipAnim);
function skipAnim() { G.skipping = true; world.instant = true; world.finishAll(); }

// ---------------- 介面 ----------------
function renderUI() { renderHud(); renderSeats(); renderHand(); renderControls(); }

function renderHud() {
  const s = G.state; if (!s) return;
  $('#turnname').textContent = s.over ? `🏅 ${seatName(s.winner)} 第 1 名` : `輪到 ${seatName(s.current)}`;
  let phase;
  if (s.over) phase = '本局結束：可再來一局';
  else if (s.pending_seat != null) phase = '抽到能出的牌：打出或留著';
  else if (!isHuman(s.current)) phase = '電腦狗狗思考中…';
  else if (G.viewer !== s.current) phase = '等待交棒';
  else phase = '選一張亮框的牌出，或抽一張';
  $('#phase').textContent = `第 ${s.turn_no} 手｜${phase}`;
  $('#colorchip').style.background = COLOR_HEX[s.color] || '#fff';
  $('#colortxt').textContent = COLOR_NAME[s.color] || s.color;
  $('#dirtxt').textContent = s.direction === 1 ? '順時針 ↻' : '逆時針 ↺';
  $('#deckn').textContent = s.deck_count;
}

function renderSeats() {
  const s = G.state; if (!s) return;
  $('#seats').innerHTML = s.seats.map(p => {
    const st = [];
    st.push(p.human ? '真人' : '電腦');
    st.push(p.style === 'prick' ? '立耳犬' : '垂耳犬');
    if (s.bark && s.bark.owner === p.seat) st.push('⚠ 剩 1 張未喊汪');
    const place = (s.finished || []).indexOf(p.seat) + 1;
    if (place) st.push(`${['🥇', '🥈', '🥉'][place - 1] || '🏅'} 第 ${place} 名`);
    if (!s.over && s.current === p.seat) st.push('▶ 行動中');
    return `<div class="seat ${s.current === p.seat && !s.over ? 'cur' : ''} ${p.count === 1 ? 'one' : ''}" data-seat="${p.seat}">
      <span class="mk">${SEAT_MARKS[p.seat]}</span><span class="nm">${esc(p.name)}</span><span class="ct" data-count="${p.count}">${p.count} 張</span>
      <span class="st">${st.join('・')}</span></div>`;
  }).join('');
}
const esc = (t) => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// 手牌只畫在 3D 桌上（主角面前），這裡把伺服器給的手牌／可出的牌／選取狀態交給場景
function renderHand() {
  const s = G.state;
  const me = s && s.me && s.me.seat === G.viewer ? s.me : null;
  world.setMine(me ? me.seat : (G.humanSeats.length === 1 ? G.humanSeats[0] : null), me ? me.hand : null, me && myTurn() ? (me.pending_card ? [me.pending_card.id] : me.legal) : [], G.sel);
}

function renderControls() {
  const s = G.state; if (!s) return;
  const me = s.me && s.me.seat === G.viewer ? s.me : null;
  const turn = myTurn() && !G.busy;
  const c = selectedCard();
  const pending = me && me.pending_card;
  const picking = !!(c && c.color === '黑' && turn);
  $('#colorpick').hidden = !picking;
  // 抽到能出的牌：中間出現「打出／留著」；打出的若是變色牌，同樣先選顏色
  $('#playbtn').hidden = !pending || picking; $('#playbtn').disabled = !turn;
  $('#drawbtn').hidden = !(myTurn() && !pending && me.can.includes('draw')) || picking; $('#drawbtn').disabled = !turn;
  $('#keepbtn').hidden = !pending || picking; $('#keepbtn').disabled = !turn;
  let hint;
  if (s.over) hint = '本局結束，按「再來一局」重開。';
  else if (!me) hint = isHuman(s.current) ? '等待交棒…' : '電腦行動中，可隨時按「抓包！」抓沒喊汪的狗狗。';
  else if (!me.hand.length) hint = `你出完牌了，第 ${(s.finished || []).indexOf(me.seat) + 1} 名！等其他狗狗分出第 2、3 名後一起上頒獎台。`;
  else if (!myTurn()) hint = '還沒輪到你。';
  else if (picking) hint = `${cardName(c)}：要指定哪個顏色？`;
  else if (pending) hint = '抽到能出的牌！要打出，還是留著？';
  else if (!me.legal.length) hint = '沒有能出的牌：點牌堆抽一張。';
  else if (c) hint = `已選 ${cardName(c)}，按 Enter 出牌，或直接點它。`;
  else hint = `點一張亮起來的牌出牌（${me.legal.length} 張可出），或抽一張。`;
  $('#hint').textContent = hint;
  // 喊汪面板
  const b = s.bark;
  const canBark = !!(b && tokenOf(b.owner)) && !G.busy;
  const cs = catcherSeat();
  $('#barkbtn').disabled = !canBark;
  $('#catchbtn').disabled = !(b && cs != null) || G.busy;
  $('#barkpanel').classList.toggle('alert', !!b);
  updateBarkInfo();
}

function updateBarkInfo() {
  const s = G.state; if (!s) return;
  const b = s.bark;
  if (!b) { $('#barkinfo').textContent = s.over ? '本局結束' : '剩一張時要按「汪！」；看到有人沒喊就按「抓包！」'; return; }
  const left = Math.max(0, (G.barkUntil - performance.now()) / 1000);
  const who = seatName(b.owner);
  const ai = !isHuman(s.current);
  const tail = ai ? (left > 0 ? `電腦 ${left.toFixed(1)} 秒後行動並截止` : '電腦行動時截止') : `截止：${seatName(s.current)} 出牌或抽牌時`;
  $('#barkinfo').textContent = tokenOf(b.owner) ? `🐾 ${who} 只剩 1 張！快按「汪！」（${tail}）` : `🐾 ${who} 剩 1 張還沒喊汪！可以抓包（${tail}）`;
}
setInterval(() => { if (G.state && G.state.bark) updateBarkInfo(); }, 200);

// ---------------- 鏡頭、設定 ----------------
document.querySelectorAll('#camctl button').forEach(b => b.addEventListener('click', () => setView(b.dataset.view)));
function setView(v) { G.view = v; document.querySelectorAll('#camctl button').forEach(x => x.classList.toggle('on', x.dataset.view === v)); world.setView(v); }
$('#autocam').addEventListener('change', e => { G.autoCam = e.target.checked; });
$('#speed').addEventListener('change', e => { world.speed = Number(e.target.value); });
$('#lowperf').addEventListener('change', e => world.setLowPerf(e.target.checked));
$('#stage').addEventListener('pointerdown', () => { if (G.flow === 'intro') world.skipCam(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && G.game) { skipAnim(); refresh(true); } });

$('#rulesbtn').addEventListener('click', () => $('#rules').showModal());
$('#rules2').addEventListener('click', () => $('#rules').showModal());
$('#notesbtn').addEventListener('click', async () => {
  const r = await api('/api/rules');
  $('#notesver').textContent = '規則版本：' + r.data.version;
  $('#notestable tbody').innerHTML = r.data.notes.map(n => `<tr><td>${esc(n.item)}</td><td>${esc(n.adopt)}</td><td>${esc(n.basis)}</td></tr>`).join('');
  $('#notes').showModal();
});
$('#newbtn').addEventListener('click', () => $('#setup').showModal());
$('#setup2').addEventListener('click', () => { $('#result').close(); $('#setup').showModal(); });
$('#againbtn').addEventListener('click', () => { $('#result').close(); startGame(null, G.test, true); });
$('#viewbtn').addEventListener('click', () => { $('#result').close(); setView('play'); });

function renderNames() {
  const n = Number(document.querySelector('input[name=humans]:checked').value);
  const box = $('#nameinputs'); const old = [...box.querySelectorAll('input')].map(i => i.value);
  box.innerHTML = Array.from({ length: n }, (_, i) => `<label>${SEAT_MARKS[i]} 座位 ${i + 1}<input maxlength="10" value="${esc(old[i] || '玩家' + (i + 1))}"></label>`).join('');
}
document.querySelectorAll('input[name=humans]').forEach(r => r.addEventListener('change', renderNames));
renderNames();
// ---- 狗狗造型：每個座位選「3D 小狗」或使用者提供的圖片狗狗（記在這台瀏覽器） ----
function loadDogStyles() { try { const v = JSON.parse(localStorage.getItem('woof-dogs') || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } }
G.dogStyles = loadDogStyles();
function dogPreview(el, id) {
  const d = DOG_CHOICES.find(x => x.id === id);
  clearInterval(el._t);
  if (!d) { el.style.backgroundImage = ''; el.textContent = '3D'; return; }
  el.textContent = '';
  el.style.backgroundImage = `url(/static/dogs/${d.file})`;
  el.style.backgroundSize = `${d.frames * 100}% 100%`;
  let f = 0; const show = () => { el.style.backgroundPosition = `${d.frames > 1 ? (f / (d.frames - 1)) * 100 : 0}% 0`; f = (f + 1) % d.frames; };
  show(); el._t = setInterval(show, d.dur * 1000);
}
function renderDogRows() {
  const box = $('#dogrows'); if (!box) return;
  const opts = [['', '3D 小狗（原本）'], ...DOG_CHOICES.map(d => [d.id, d.name])];
  box.innerHTML = [0, 1, 2, 3].map(i => `<label class="dogrow">${SEAT_MARKS[i]} 座位 ${i + 1}<select data-seat="${i}">${opts.map(([v, t]) => `<option value="${v}" ${(G.dogStyles[i] || '') === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select><span class="dogprev" aria-hidden="true"></span></label>`).join('');
  box.querySelectorAll('select').forEach(sel => { const pv = sel.nextElementSibling; dogPreview(pv, sel.value); sel.addEventListener('change', () => dogPreview(pv, sel.value)); });
}
renderDogRows();
$('#setupform').addEventListener('submit', (e) => {
  G.dogStyles = [...document.querySelectorAll('#dogrows select')].map(s => s.value || null);
  try { localStorage.setItem('woof-dogs', JSON.stringify(G.dogStyles)); } catch { /* 無痕模式等存不了就算了 */ }
  const n = Number(document.querySelector('input[name=humans]:checked').value);
  const names = [...$('#nameinputs').querySelectorAll('input')].map(i => i.value.trim());
  setTimeout(() => startGame({ humans: n, names }), 0);
});
$('#setup').showModal();

// ---------------- 鍵盤 ----------------
document.addEventListener('keydown', (e) => {
  if (G.flow === 'intro') { world.skipCam(); return; }
  if (document.querySelector('dialog[open]') || e.target.matches('input, select')) return;
  const k = e.key.toLowerCase();
  const me = G.state && G.state.me;
  if (k === ' ' || k === 'escape') { e.preventDefault(); skipAnim(); return; }
  if (k === 'm') { $('#sndbtn').click(); return; }
  if (k === 'v') { const order = ['play', 'top', 'full']; setView(order[(order.indexOf(G.view) + 1) % 3]); return; }
  if (k === 'w') { $('#barkbtn').disabled || $('#barkbtn').click(); return; }
  if (k === 'c') { $('#catchbtn').disabled || $('#catchbtn').click(); return; }
  if (!myTurn()) return;
  if (k === 'd') { $('#drawbtn').disabled || $('#drawbtn').click(); return; }
  if (['1', '2', '3', '4'].includes(k) && !$('#colorpick').hidden) { G.color = ['紅', '黃', '藍', '綠'][Number(k) - 1]; playSelected(); return; }
  if (k === 'arrowleft' || k === 'arrowright') {
    const ids = me.pending_card ? [me.pending_card.id] : me.legal; if (!ids.length) return;
    const i = ids.indexOf(G.sel); G.sel = ids[(i + (k === 'arrowright' ? 1 : -1) + ids.length) % ids.length]; G.color = null;
    renderHand(); renderControls(); e.preventDefault(); return;
  }
  if (k === 'enter' && !(e.target.closest && e.target.closest('button'))) {
    e.preventDefault();
    if (me.pending_card) { if (!$('#playbtn').hidden) $('#playbtn').click(); }
    else if (G.sel != null && $('#colorpick').hidden) pickCard(G.sel);
  }
});

// 測試用：固定牌序開局（僅 WOOF_TEST=1 時伺服器才接受）
window.__woofTestStart = (cfg) => { $('#setup').open && $('#setup').close(); return startGame(cfg, true); };
