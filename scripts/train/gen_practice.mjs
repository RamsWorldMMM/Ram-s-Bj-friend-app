// Training pictures of the PRACTICE GAME's cards, labelled exactly from the page:
// every full card's two corner indices (.corner) and every mini card's index
// (.mini-rank), with its code. Two kinds:
//   game  — real rounds played by the chart: decision points, results, betting
//   scene — made-up tables: the game's own cards at random sizes, angles, hands
// Writes OUT/<kind>-NNNN.png and OUT/labels.jsonl ({f, w, h, boxes:[{code,x,y,w,h}]}).
import { createRequire } from 'node:module';
import { mkdirSync, appendFileSync } from 'node:fs';
const require = createRequire(process.argv[2] + '/package.json');
const { chromium } = require('playwright-core');
const OUT = process.argv[3]; const GAME = Number(process.argv[4] || 300); const SCENES = Number(process.argv[5] || 300);
const SEED = Number(process.argv[6] || 1);
mkdirSync(OUT, { recursive: true });
let rs = SEED * 9301 + 49297; const rnd = () => ((rs = (rs * 9301 + 49297) % 233280) / 233280);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const SIZES = [[1280, 800], [1366, 768], [1440, 900], [1536, 864], [1920, 1080], [1024, 768], [1280, 720], [412, 860], [390, 844]];

const LABEL = (SUIT) => {
  const out = [];
  const add = (el, code) => { const b = el.getBoundingClientRect();
    if (b.width < 2 || b.height < 2 || b.right < 0 || b.bottom < 0 || b.left > innerWidth || b.top > innerHeight) return;
    if (getComputedStyle(el).visibility === 'hidden') return;
    out.push({ code, x: b.left, y: b.top, w: b.width, h: b.height }); };
  document.querySelectorAll('.playing-card:not(.back)').forEach((c) => {
    if (!c.offsetParent && getComputedStyle(c).position !== 'fixed') return;
    const [r, s] = (c.getAttribute('aria-label') || '').split(' '); if (!SUIT[s]) return;
    c.querySelectorAll('.corner').forEach((k) => add(k, r + SUIT[s]));
  });
  document.querySelectorAll('.mini-card').forEach((c) => {
    if (!c.offsetParent) return;
    const [r, s] = (c.getAttribute('aria-label') || '').split(' '); if (!SUIT[s]) return;
    const k = c.querySelector('.mini-rank'); if (k) add(k, r + SUIT[s]);
  });
  return out;
};
const SUIT = { '♠': 'S', '♥': 'H', '♦': 'D', '♣': 'C' };
let n = 0;
async function shot(page, kind) {
  const [w, h] = await page.evaluate(() => [innerWidth, innerHeight]);
  const boxes = await page.evaluate(LABEL, SUIT);
  if (!boxes.length) return;
  const f = `${OUT}/${kind}-${SEED}-${String(n++).padStart(5, '0')}.png`;
  await page.screenshot({ path: f });
  appendFileSync(`${OUT}/labels.jsonl`, JSON.stringify({ f, w, h, boxes }) + '\n');
}

async function open(size) {
  const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] }, baseURL: 'http://127.0.0.1:8787' });
  const page = await ctx.newPage();
  await page.goto('/');
  await page.waitForSelector('#cloudOfflineBtn', { state: 'visible', timeout: 20000 });
  await page.click('#cloudOfflineBtn');
  await page.waitForFunction(() => typeof state !== 'undefined' && typeof window.BJF_ROUND_RESUMES === 'function' && !document.getElementById('bjfInPlayCover'), null, { timeout: 20000 });
  await page.evaluate(() => { document.getElementById('startBankroll').value = '100000000'; window.resetSession();
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Later' && x.offsetParent); if (b) b.click(); });
  return { ctx, page };
}

// ---------------------------------------------------------------- real rounds
let made = 0;
while (made < GAME) {
  const { ctx, page } = await open(pick(SIZES));
  for (let r = 0; r < 12 && made < GAME; r++) {
    await page.evaluate(() => { if (state.phase === 'complete') document.getElementById('returnToBettingBtn').click(); });
    await page.waitForFunction(() => state.phase === 'ready', null, { timeout: 10000 }).catch(() => {});
    if (await page.evaluate(() => state.shoeEnded)) { await page.evaluate(() => window.resetSession()); }
    if (rnd() < 0.3) { await page.waitForTimeout(150); await shot(page, 'bet'); made++; }    // the betting screen, "previous" row
    const boxes = pick([1, 2, 2, 2, 3]);
    await page.evaluate((boxes) => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Later' && x.offsetParent); if (b) b.click();
      document.getElementById('boxCount').value = String(boxes); window.buildWagerCards();
      for (let i = 0; i < boxes; i++) applyBet(i, { main: 400, pairs: 0, trilux: 0, super: 0 }); updateExposure(); document.getElementById('dealBtn').click(); }, boxes);
    await page.waitForFunction(() => state.phase !== 'ready', null, { timeout: 5000 }).catch(() => {});
    for (let k = 0; k < 14; k++) {
      await page.waitForFunction(() => state.phase !== 'player' || (!actionLocked && !document.body.classList.contains('revealing')
        && !!document.querySelector('.action-grid button[data-action]:not([disabled])')), null, { timeout: 15000 }).catch(() => {});
      if (!(await page.evaluate(() => state.phase === 'player'))) break;
      if (rnd() < 0.15) await page.evaluate((y) => window.scrollBy(0, y), Math.round((rnd() - 0.5) * 300));
      await shot(page, 'game'); made++;
      const a = await page.evaluate(() => { const h = state.boxes[state.activeBox].hands[state.activeHand];
        let a = recommendedAction(h.cards, state.dealer[0], h);
        if (Math.random() < 0.25) a = ['H', 'S', 'D', 'P'][Math.floor(Math.random() * 4)];
        const ok = (x) => !!document.querySelector(`.action-grid button[data-action="${x}"]:not([disabled])`);
        return ok(a) ? a : (ok('H') ? 'H' : 'S'); });
      await page.$eval(`.action-grid button[data-action="${a}"]:not([disabled])`, (b) => b.click()).catch(() => {});
    }
    await page.waitForFunction(() => state.phase === 'complete', null, { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(400);
    await shot(page, 'done'); made++;                                   // the results screen
  }
  await ctx.close();
  console.log('game snapshots', made);
}

// ------------------------------------------------------------ made-up tables
const BG = ['linear-gradient(160deg,#0f5c3a,#06331f)', 'linear-gradient(160deg,#126b45,#0a3d27)', '#f2f5f3', '#ffffff', '#e9eeeb',
  'linear-gradient(160deg,#1b3a5c,#0c1d30)', '#20262b', 'radial-gradient(circle at 40% 30%,#167a4e,#05301d)'];
const TEXT = ['Hard 16 · Main £400 · In play', 'Soft 18 · Main £700 · Complete', 'Hit', 'Stand', 'Double', 'Split', 'Box 1', 'Box 2',
  'Dealer', '£1,500', 'PLAYING BOX 1 · HAND 1', 'Bust', 'Won — dealer bust', 'Round complete', '£400', '304 cards · Ready', 'Choose your action.'];
const { ctx, page } = await open([1280, 800]);
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'], SUITS = ['♠', '♥', '♦', '♣'];
for (let i = 0; i < SCENES; i++) {
  const [W, H] = pick(SIZES.slice(0, 7));
  await page.setViewportSize({ width: W, height: H });
  const spec = { bg: pick(BG), hands: [], texts: [] };
  const handsN = 1 + Math.floor(rnd() * 4);
  for (let h = 0; h < handsN; h++) {
    const cw = 34 + rnd() * 90, n = 1 + Math.floor(rnd() * 5), step = cw * (0.25 + rnd() * 0.95), drop = rnd() < 0.3 ? cw * rnd() * 0.3 : 0;
    const x = rnd() * (W - cw * 2), y = rnd() * (H - cw * 1.6), rot = (rnd() - 0.5) * 24, mini = rnd() < 0.12;
    spec.hands.push({ cw, x, y, rot, mini, cards: Array.from({ length: n }, (_, k) => ({ r: pick(RANKS), s: pick(SUITS), dx: k * step, dy: k * drop, rot: (rnd() - 0.5) * 8 })) });
  }
  for (let t = 0; t < Math.floor(rnd() * 6); t++) spec.texts.push({ t: pick(TEXT), x: rnd() * W * 0.8, y: rnd() * H * 0.9, s: 11 + rnd() * 22 });
  await page.evaluate((spec) => {
    let el = document.getElementById('__scene'); if (el) el.remove();
    el = document.createElement('div'); el.id = '__scene';
    el.style.cssText = `position:fixed;inset:0;z-index:2147483000;background:${spec.bg};overflow:hidden`;
    spec.texts.forEach((t) => { const d = document.createElement('div'); d.textContent = t.t;
      d.style.cssText = `position:absolute;left:${t.x}px;top:${t.y}px;font:600 ${t.s}px Inter,system-ui,sans-serif;color:${Math.random() < 0.5 ? '#fff' : '#16221c'}`; el.appendChild(d); });
    spec.hands.forEach((h) => {
      const hand = document.createElement('div');
      hand.style.cssText = `position:absolute;left:${h.x}px;top:${h.y}px;transform:rotate(${h.rot}deg);transform-origin:0 0`;
      h.cards.forEach((c) => {
        const w = document.createElement('div');
        w.innerHTML = h.mini ? miniCardHTML(c) : cardHTML(c);
        const card = w.firstElementChild;
        const scale = h.cw / (h.mini ? 28 : 68);
        w.style.cssText = `position:absolute;left:${c.dx}px;top:${c.dy}px;transform:rotate(${c.rot}deg) scale(${scale});transform-origin:0 0`;
        card.style.margin = '0';
        hand.appendChild(w);
      });
      el.appendChild(hand);
    });
    document.body.appendChild(el);
  }, spec);
  await page.waitForTimeout(30);
  // Only what is not covered by a later card counts: a corner under another card is not visible.
  const boxes = await page.evaluate((SUIT) => {
    const out = [], scene = document.getElementById('__scene');
    const all = [...scene.querySelectorAll('.playing-card, .mini-card')];
    all.forEach((c) => {
      const [r, s] = c.getAttribute('aria-label').split(' ');
      c.querySelectorAll(c.classList.contains('mini-card') ? '.mini-rank' : '.corner').forEach((k) => {
        const b = k.getBoundingClientRect();
        const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
        if (!top || !c.contains(top)) return;
        if (b.right < 2 || b.bottom < 2 || b.left > innerWidth - 2 || b.top > innerHeight - 2) return;
        out.push({ code: r + SUIT[s], x: b.left, y: b.top, w: b.width, h: b.height });
      });
    });
    return out;
  }, SUIT);
  if (!boxes.length) continue;
  const f = `${OUT}/scene-${SEED}-${String(n++).padStart(5, '0')}.png`;
  await page.screenshot({ path: f });
  appendFileSync(`${OUT}/labels.jsonl`, JSON.stringify({ f, w: W, h: H, boxes }) + '\n');
  if (i % 50 === 49) console.log('scenes', i + 1);
}
await ctx.close();
await browser.close();
console.log('done', n);
