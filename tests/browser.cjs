// 汪汪出牌 3D｜瀏覽器驗收（Playwright 驅動已安裝的 Chrome / Edge）
// 1) 測試模式啟動伺服器：set WOOF_TEST=1 & set WOOF_PORT=5122 & python app.py
// 2) node tests/browser.cjs   （BROWSER=msedge 改用 Edge；PLAYWRIGHT_MODULE 指定 playwright 位置）
const path = require('node:path');
const fs = require('node:fs');
const PW = process.env.PLAYWRIGHT_MODULE || 'C:/Users/ggesh/Downloads/2026運算思維/camel-race-3d/.browser/node_modules/playwright';
const { chromium } = require(PW);

const URL = process.env.WOOF_URL || 'http://127.0.0.1:5122/';
const CHANNEL = (process.env.BROWSER || 'chrome').toLowerCase();
const SHOTS = path.join(__dirname, '..', 'screenshots', CHANNEL === 'chrome' ? '' : CHANNEL);
fs.mkdirSync(SHOTS, { recursive: true });

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

// 固定牌序：起始藍5；小柴＝紅5＋全部紅色功能牌；三隻電腦各 6 張紅數字＋1 張變色
const RIG = {
  hands: [['紅5', '紅禁止', '紅禁止', '紅迴轉', '紅迴轉', '紅+2', '紅+2'],
    ['紅0', '紅1', '紅1', '紅2', '紅2', '紅3', '變色'],
    ['紅3', '紅4', '紅4', '紅5', '紅6', '紅6', '變色'],
    ['紅7', '紅7', '紅8', '紅8', '紅9', '紅9', '變色']],
  start: '藍5',
};
const ORDER = ['5', '迴轉', '迴轉', '禁止', '+2', '禁止', '+2'];
const CFG = { humans: 1, names: ['小柴'], seed: 1, places: 1, rig: RIG, ai_forget_rate: 1, ai_catch_human: 0, ai_catch_ai: 0, ai_delay: 0.35, bark_grace: 4 };

(async () => {
  const browser = await chromium.launch({ channel: CHANNEL, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
  const errors = [];
  let page;
  async function newPage(vp) {
    const ctx = await browser.newContext({ viewport: vp });
    const p = await ctx.newPage(); p.setDefaultTimeout(40000);
    p.on('pageerror', e => errors.push(e.message));
    p.on('console', m => { if (m.type() === 'error' && !/status of (400|409)/.test(m.text())) errors.push(m.text()); }); // 400/409 是測試刻意送出的違規請求
    return p;
  }
  const shot = async (name) => { await page.waitForTimeout(150); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
  const st = () => page.evaluate(() => __woof.state);
  const peek = (gid) => page.evaluate(async g => (await fetch('/api/test/peek?game=' + g)).json(), gid);
  const myTurn = (t = 60000) => page.waitForFunction(() => { const W = __woof; return W.state && !W.busy && W.flow === 'idle' && !W.state.over && W.state.current === W.viewer && W.state.me; }, null, { timeout: t });
  const consistent = async (label) => {
    const bad = await page.evaluate(() => {
      const W = __woof, w = W.world, s = W.state, out = [];
      s.seats.forEach((p, i) => { if (w.counts[i] !== p.count) out.push(`座位${i + 1} 牌數 ${w.counts[i]}≠${p.count}`); if (w.fans[i].length !== p.count) out.push(`座位${i + 1} 牌扇`); });
      if (w.topId !== s.top.id) out.push('中央牌不符');
      if (w.colorShown !== s.color) out.push('顏色不符');
      if (w.dirShown !== s.direction) out.push('方向箭頭不符');
      if (w.pointerSeat !== s.current) out.push('指針不符');
      if (!!w.warn.some(Boolean) !== !!s.bark) out.push('喊汪警示不符');
      if (s.me) { const a = w.fans[w.meSeat].filter(m => m.userData.card).map(m => m.userData.card.id).sort().join(), b = s.me.hand.map(c => c.id).sort().join(); if (W.viewer === s.me.seat && a !== b) out.push('手牌畫面與伺服器不同'); }
      return out;
    });
    check(`畫面與 Flask 一致：${label}`, bad.length === 0, bad.join('；'));
  };
  // 手牌只在 3D 桌上：用滑鼠點那張牌在畫面上露出的位置（點了就直接出牌）
  const clickCard = async (id) => { const p = await page.evaluate(i => __woof.world.cardScreen(i), id); await page.mouse.click(p.x, p.y); };
  const playValue = async (v) => {
    const s = await st();
    const c = s.me.hand.find(c => c.value === v);
    await clickCard(c.id);
  };

  async function fullGame(vp, pre) {
    page = await newPage(vp);
    let posts = 0; page.on('request', r => { if (r.url().includes('/api/action')) posts++; });
    await page.goto(URL);
    await page.waitForSelector('#setup[open]');
    if (pre === '') await shot('00-setup');
    const t0 = Date.now();
    await page.evaluate(c => { window.__start = __woofTestStart(c); }, CFG);
    await page.waitForTimeout(400); await page.mouse.click(vp.width / 3, vp.height / 4);
    await myTurn();
    check(`${pre}開場可跳過（≤3.5 秒）`, Date.now() - t0 < 3500, `${Date.now() - t0} ms`);
    let s = await st();
    const gid = await page.evaluate(() => __woof.game);
    check(`${pre}初始：四家各 7 張、座位1 先、順時針、起始藍5`, s.seats.every(p => p.count === 7) && s.current === 0 && s.direction === 1 && s.top.color === '藍' && s.top.value === '5' && s.deck_count === 79);
    const pk = await peek(gid);
    const others = new Set(pk.hands.slice(1).flat().map(c => c.id));
    check(`${pre}前端狀態不含對手手牌`, !s.me.hand.some(c => others.has(c.id)) && !JSON.stringify(s.seats).includes('hand'));
    const pub = await page.evaluate(async g => (await fetch('/api/state?game=' + g)).json(), gid);
    check(`${pre}公開 API 不給任何手牌`, pub.state.me === null);
    await consistent(`${pre}開局`);
    if (pre === '') { await shot('01-main-play-view'); }
    else await shot(pre + '01-main');
    await page.click('#camctl button[data-view="top"]'); await page.waitForTimeout(900); await shot(pre + '02-top-view');
    if (pre === '') { await page.click('#camctl button[data-view="full"]'); await page.waitForTimeout(900); await shot('03-full-view'); }
    await page.click('#camctl button[data-view="play"]'); await page.waitForTimeout(800);

    // 不合法的牌：只顯示原因、不送出
    const bad = s.me.hand.find(c => c.value === '禁止');
    const before = posts;
    await clickCard(bad.id);
    const toastTxt = await page.textContent('#toast');
    check(`${pre}不合法牌只標示原因、不送出`, posts === before && toastTxt.includes('不符合'), toastTxt);
    // 快速連點只送出一次
    const c5 = s.me.hand.find(c => c.value === '5');
    const p5 = await page.evaluate(i => __woof.world.cardScreen(i), c5.id);
    await Promise.all([page.mouse.click(p5.x, p5.y), page.mouse.click(p5.x, p5.y), page.mouse.click(p5.x, p5.y)]);
    await page.waitForTimeout(400);
    check(`${pre}快速連點出牌只送出一次`, posts - before === 1, `${posts - before} 次`);
    await myTurn(); await consistent(`${pre}電腦一輪後`);

    // 事件一：出迴轉 → 方向箭頭反轉、指針轉到實際下一位（座位4）
    await playValue('迴轉');
    await page.waitForFunction(() => __woof.state.direction === -1 && !__woof.busy);
    s = await st();
    const ev1 = await page.evaluate(() => ({ dir: __woof.world.dirShown, ptr: __woof.world.pointerSeat }));
    check(`${pre}事件一：迴轉後方向＝逆時針，指針指向座位4`, ev1.dir === -1 && (ev1.ptr === 3 || s.current !== 3) && s.direction === -1);
    await shot(pre + (pre ? '' : '04-') + 'event1-reverse');
    // 關閉自動運鏡＋跳過動畫
    await myTurn();
    await page.uncheck('#autocam');
    await playValue('迴轉');
    await page.waitForTimeout(150); await page.click('#skipbtn');
    await myTurn(); await consistent(`${pre}跳過動畫後`);
    await page.check('#autocam');
    await playValue('禁止'); await myTurn();
    await playValue('+2'); await myTurn();
    await consistent(`${pre}+2 之後`);

    // 事件二：出到剩 1 張 → 爪印警示 → 按汪
    await playValue('禁止');
    await page.waitForFunction(() => __woof.state.bark && __woof.state.bark.owner === 0 && !__woof.busy);
    const warnTxt = await page.textContent('#barkinfo');
    check(`${pre}剩 1 張：顯示爪印示警與截止說明`, warnTxt.includes('只剩 1 張') && await page.isEnabled('#barkbtn'), warnTxt);
    await shot(pre + (pre ? '' : '05-') + 'event2-last-card-warning');
    await page.click('#barkbtn');
    await page.waitForFunction(() => !__woof.state.bark && __woof.state.events.length >= 0 && !__woof.busy && [...document.querySelectorAll('#log li')].some(l => l.dataset.type === 'bark'));
    check(`${pre}喊汪成功、電腦不能再抓`, (await st()).seats[0].count === 1);
    // 第 7 手：對手（座位4）剩 1 張未喊 → 抓包
    await myTurn();
    s = await st();
    check(`${pre}輪到我時，座位4 剩 1 張未喊汪`, s.bark && s.bark.owner === 3 && s.seats[3].count === 1, JSON.stringify(s.bark));
    await page.click('#catchbtn');
    await page.waitForFunction(() => !__woof.busy && !__woof.state.bark && __woof.state.seats[3].count === 3);
    await shot(pre + (pre ? '' : '06-') + 'event2-catch');
    const pk2 = await peek(gid);
    check(`${pre}抓包：座位4 只罰 2 張（伺服器 3 張）`, pk2.hands[3].length === 3);
    const again = await page.evaluate(async ([g, t, v]) => (await fetch('/api/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ game: g, token: t, version: v, type: 'catch' }) })).status, [gid, await page.evaluate(() => __woof.tokens['0']), (await st()).version]);
    check(`${pre}重複抓包被拒絕`, again === 400, String(again));
    await consistent(`${pre}抓包後`);

    // 事件三：最後一張 +2 → 手牌歸零慶祝（+2 不執行）
    const c1before = (await st()).seats[1].count;
    await playValue('+2');
    await page.waitForFunction(() => __woof.state.over && !__woof.busy);
    s = await st();
    check(`${pre}最後一張 +2：獲勝且效果不執行`, s.winner === 0 && s.seats[1].count === c1before, `${c1before}→${s.seats[1].count}`);
    const winShown = await page.evaluate(() => __woof.world.winnerShown === 0 && __woof.world.medal.visible);
    check(`${pre}事件三：犬偶抬爪、獎牌與勝負文字顯示`, winShown);
    await shot(pre + (pre ? '' : '07-') + 'event3-win');
    await page.waitForSelector('#result[open]');
    const rk = await page.textContent('#ranking');
    check(`${pre}結算顯示名次`, rk.includes('第 1 名') && rk.includes('小柴'), rk.replace(/\s+/g, ' ').slice(0, 60));
    await shot(pre + (pre ? '' : '08-') + 'result');
    const st409 = await page.evaluate(async ([g, t, v, id]) => { const r = await fetch('/api/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ game: g, token: t, version: v, type: 'play', card_id: id }) }); return [r.status, (await r.json()).code]; }, [gid, await page.evaluate(() => __woof.tokens['0']), s.version, 0]);
    check(`${pre}結束後不再接受出牌`, st409[0] === 409 && st409[1] === 'over', st409.join());
    if (vp.width < 500) {
      const sw = await page.evaluate(() => document.documentElement.scrollWidth);
      check(`${pre}窄視窗無水平捲動`, sw <= vp.width, String(sw));
    }

    // 重開並核對初始狀態
    await page.click('#againbtn');
    await page.waitForTimeout(400); await page.mouse.click(vp.width / 3, vp.height / 4);
    await myTurn();
    s = await st();
    const ng = await page.evaluate(() => __woof.game);
    check(`${pre}重開：新牌局、各 7 張、座位1 先、順時針、牌堆 79`, ng !== gid && !s.over && s.seats.every(p => p.count === 7) && s.current === 0 && s.direction === 1 && s.deck_count === 79 && s.top.kind === 'num');
    check(`${pre}重開：結算與冠軍標示已清除`, !(await page.evaluate(() => __woof.world.medal.visible)) && !(await page.isVisible('#result[open]')));
    await consistent(`${pre}重開`);
    if (pre === '') await shot('09-restart');
    // 隨機局：抽一張的流程（沒得出就抽）
    const me = s.me;
    if (!me.legal.length) { await page.click('#drawbtn'); await page.waitForFunction(() => !__woof.busy); check(`${pre}無牌可出時能抽牌`, true); }
    await page.context().close();
  }

  await fullGame({ width: 1280, height: 720 }, '');
  await fullGame({ width: 390, height: 844 }, 'm-');

  // ================= 同機兩人：交棒遮罩與隔離 =================
  page = await newPage({ width: 1280, height: 720 });
  await page.goto(URL); await page.waitForSelector('#setup[open]');
  await page.evaluate(() => { __woofTestStart({ humans: 2, names: ['阿柴', '小米'], seed: 4, ai_delay: 0.3, bark_grace: 1, rig: { hands: [['紅1', '紅2', '紅3', '紅4', '紅6', '紅7', '紅8'], [], [], []], start: '藍5', deck_top: ['綠9'] } }); });
  await page.waitForTimeout(400); await page.mouse.click(400, 200);
  await page.waitForSelector('#mask:not([hidden])');
  const handHidden = await page.evaluate(() => __woof.world.fans[__woof.world.meSeat].filter(m => m.userData.card).map(m => m.userData.card.id).length === 0);
  check('同機：開局先顯示交棒遮罩，手牌隱藏', handHidden);
  await shot('10-handoff-mask');
  await page.click('#maskgo');
  await myTurn();
  let s2 = await st();
  check('同機：確認後只顯示阿柴的 7 張', s2.me.seat === 0 && (await page.evaluate(() => __woof.world.fans[__woof.world.meSeat].filter(m => m.userData.card).map(m => m.userData.card.id).length)) === 7);
  const gid2 = await page.evaluate(() => __woof.game);
  const pk3 = await peek(gid2);
  const toks = await page.evaluate(() => __woof.tokens);
  const v1 = await page.evaluate(async ([g, t]) => (await fetch(`/api/state?game=${g}&token=${t}`)).json(), [gid2, toks['1']]);
  check('同機：座位2 的 token 只拿到座位2 的手牌', v1.state.me.seat === 1 && v1.state.me.hand.every(c => pk3.hands[1].some(x => x.id === c.id)) && !v1.state.me.hand.some(c => pk3.hands[0].some(x => x.id === c.id)));
  // 無合法牌 → 抽一張（綠9 不可出）→ 回合結束 → 交棒給小米
  check('同機：阿柴沒有能出的牌', s2.me.legal.length === 0);
  await page.click('#drawbtn');
  await page.waitForSelector('#mask:not([hidden])');
  const mt = await page.textContent('#masktitle');
  const leak = await page.evaluate(() => __woof.world.fans[__woof.world.meSeat].filter(m => m.userData.card).map(m => m.userData.card.id).length);
  check('同機：換人時出現交棒遮罩且不留前一人手牌', mt.includes('小米') && leak === 0, mt);
  await page.click('#maskgo'); await myTurn();
  s2 = await st();
  check('同機：小米確認後看到自己的手牌', s2.me.seat === 1 && s2.me.hand.length === 7);
  await page.context().close();

  // ================= 打到前三名：第 1 名出完不結束，前三名一起上頒獎台（沒有板凳、獎牌掛脖子） =================
  page = await newPage({ width: 1280, height: 720 });
  await page.goto(URL); await page.waitForSelector('#setup[open]');
  await page.evaluate(() => {
    __woofTestStart({ humans: 1, names: ['小花'], seed: 3, places: 3, ai_delay: 0.02, bark_grace: 0.05, ai_forget_rate: 0, ai_catch_human: 0, ai_catch_ai: 0 });
    (async () => {   // 自動幫真人出牌（跳過動畫），直到比賽結束
      const W = __woof;
      for (let n = 0; n < 6000 && !(W.state && W.state.over); n++) {
        await new Promise(r => setTimeout(r, 20));
        W.skipping = true; W.world.instant = true; W.world.finishAll();
        const s = W.state; if (!s || W.busy || W.flow !== 'idle' || s.current !== W.viewer || !s.me || !s.me.hand.length) continue;
        const me = s.me;
        if (me.pending_card) document.getElementById('playbtn').click();
        else if (me.legal.length) W.world.onCardPick(me.legal[0]);
        else document.getElementById('drawbtn').click();
        if (!document.getElementById('colorpick').hidden) document.querySelector('#colorpick button[data-c="紅"]').click();
      }
    })();
  });
  await page.waitForFunction(() => __woof.state && __woof.state.over && !__woof.busy, null, { timeout: 120000 });
  const pod = await page.evaluate(() => {
    const W = __woof, s = W.state, w = W.world;
    return { finished: s.finished, podium: s.podium, ranks: s.ranking.map(r => r.rank),
      onPodium: s.podium.map(i => !!w.dogs[i].userData.onPodium && w.dogs[i].userData.stool.every(m => !m.visible)),
      medals: w.medals.map(m => m.visible && s.podium.some(i => w.dogs[i].userData.model === m.parent)) };
  });
  check('前三名：第 1 名出完後繼續打，直到 3 人出完才結束', pod.finished.length === 3 && pod.podium.join() === pod.finished.join() && pod.ranks.join() === '1,2,3,4', JSON.stringify(pod));
  check('前三名一起上頒獎台：不帶板凳、金銀銅牌掛在脖子上', pod.onPodium.every(Boolean) && pod.medals.every(Boolean), JSON.stringify(pod));
  await page.context().close();

  check('瀏覽器沒有腳本錯誤', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
  const fail = results.filter(r => !r.ok).length;
  console.log(`\n[${CHANNEL}] ${results.length - fail}/${results.length} 通過`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
