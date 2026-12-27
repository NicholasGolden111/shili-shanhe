// Recursive-free browser smoke test: drives a real Chrome over the DevTools Protocol.
// Usage: node _src/smoke.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const PAGE_URL = pathToFileURL(join(ROOT, 'index.html')).href;
const SHOTS = join(ROOT, '_screenshots');
mkdirSync(SHOTS, { recursive: true });
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
if (!CHROME) throw new Error('No Chrome or Edge found');
const PORT = 9347;
const profileDir = mkdtempSync(join(tmpdir(), 'shili-smoke-'));
const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
  '--disable-extensions', '--disable-background-networking', '--disable-features=Translate,MediaRouter',
  '--allow-file-access-from-files', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profileDir}`,
  '--window-size=1440,960', 'about:blank'
], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let cdp;
const errors = [];
const consoleErrors = [];
async function waitHttp() {
  for (let i = 0; i < 80; i += 1) {
    try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`); if (r.ok) return await r.json(); } catch (e) { /* not ready */ }
    await sleep(150);
  }
  throw new Error('Chrome DevTools endpoint did not start');
}
class CDP {
  constructor(url) {
    this.next = 1; this.pending = new Map(); this.listeners = new Map();
    this.ws = new WebSocket(url);
    this.opened = new Promise((res, rej) => { this.ws.addEventListener('open', res, { once: true }); this.ws.addEventListener('error', rej, { once: true }); });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id) {
        const p = this.pending.get(msg.id); if (!p) return;
        this.pending.delete(msg.id); msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result);
      } else if (msg.method) { for (const fn of this.listeners.get(msg.method) || []) fn(msg.params); }
    });
  }
  async send(method, params = {}) {
    await this.opened;
    const id = this.next++; const promise = new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
    this.ws.send(JSON.stringify({ id, method, params })); return promise;
  }
  on(method, fn) { if (!this.listeners.has(method)) this.listeners.set(method, []); this.listeners.get(method).push(fn); }
}
async function js(expression) {
  const r = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(`JS exception: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}\nExpr: ${expression.slice(0, 300)}`);
  return r.result.value;
}
async function waitFor(expression, label, timeout = 6000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try { if (await js(expression)) return; } catch (e) { /* page may be mid-render */ }
    await sleep(70);
  }
  const diag = await js(`({title:document.title, modalHidden:document.querySelector('#modalLayer')?.hidden, phase:window.__SHILI__?.game?.phase, view:window.__SHILI__?.ui?.view, text:document.body.innerText.slice(0,500)})`).catch(() => null);
  throw new Error(`Timeout waiting for ${label}: ${expression}\nDiag: ${JSON.stringify(diag)}\nErrors: ${errors.join(' | ')}`);
}
async function click(sel) {
  return js(`(()=>{const e=document.querySelector(${JSON.stringify(sel)}); if(!e) throw new Error('missing ${sel}'); e.click(); return true;})()`);
}
async function fill(sel, value) {
  return js(`(()=>{const e=document.querySelector(${JSON.stringify(sel)}); if(!e) throw new Error('missing ${sel}'); e.value=${JSON.stringify(value)}; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true})); return e.value;})()`);
}
async function shot(name, fullPage = false) {
  let clip;
  if (fullPage) {
    const m = await cdp.send('Page.getLayoutMetrics');
    clip = { x: 0, y: 0, width: m.cssContentSize.width, height: Math.min(m.cssContentSize.height, 2400), scale: 1 };
  }
  const p = await cdp.send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip } : {}) });
  writeFileSync(join(SHOTS, name), Buffer.from(p.data, 'base64'));
  console.log('  screenshot', name);
}
async function viewport(width, height, mobile = false) {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await sleep(450);
}
async function addProfileNameInModal(name, grade) {
  await waitFor(`!document.querySelector('#modalLayer').hidden && !!document.querySelector('#profileForm')`, 'profile modal');
  await fill('#profileName', name);
  await fill('#profileGrade', String(grade));
  await js(`document.querySelector('#profileForm').requestSubmit()`);
  await waitFor(`document.querySelector('#modalLayer').hidden && __SHILI__.db.profiles.some(p=>p.name===${JSON.stringify(name)})`, `profile ${name} saved`);
}
async function answerCorrect(seconds, punctuation = '，') {
  const state = await js(`({ans:__SHILI__.game.current.question.answers[0], phase:__SHILI__.game.phase})`);
  assert.equal(state.phase, 'question', 'answerCorrect must start in question phase');
  await js(`__SHILI__.game.deadline = performance.now() + ${seconds * 1000}`);
  await fill('#answerInput', state.ans + punctuation);
  await sleep(80);
  const writing = await js(`({paper:document.querySelector('#paperWriting').textContent, cls:document.querySelector('#gameStage').classList.contains('is-writing')})`);
  assert.ok(writing.paper.startsWith(state.ans), 'paper mirrors the input text');
  assert.equal(writing.cls, true, 'student writing state activates');
  await click('#submitBtn');
  await waitFor(`__SHILI__.game.phase === 'feedback'`, 'feedback after submit');
  return js(`({title:document.querySelector('#verdictTitle')?.textContent, roundScore:__SHILI__.game.rounds[__SHILI__.game.roundIndex]?.score, total:__SHILI__.game.totalScore, answer:__SHILI__.game.current.question.answers[0], content:document.querySelector('#verdictContent')?.innerText})`);
}
async function nextRound() {
  await sleep(330);
  await click('#nextRoundBtn');
  await waitFor(`__SHILI__.game.phase === 'question' || __SHILI__.game.phase === 'result'`, 'next round or result');
}

try {
  const version = await waitHttp();
  console.log('Browser:', version.Browser);
  const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
  cdp = new CDP(target.webSocketDebuggerUrl);
  await cdp.send('Runtime.enable'); await cdp.send('Page.enable'); await cdp.send('Log.enable');
  cdp.on('Runtime.exceptionThrown', (p) => errors.push(p.exceptionDetails.exception?.description || p.exceptionDetails.text));
  cdp.on('Log.entryAdded', (p) => { if (p.entry.level === 'error') consoleErrors.push(p.entry.text); });
  cdp.on('Runtime.consoleAPICalled', (p) => { if (p.type === 'error' || p.type === 'assert') consoleErrors.push(p.args.map((a) => a.value || a.description).join(' ')); });
  await cdp.send('Page.navigate', { url: PAGE_URL });
  await waitFor(`document.readyState === 'complete' && !!window.__SHILI__`, 'app boot');
  await viewport(1440, 960, false);
  await waitFor(`!document.querySelector('#modalLayer').hidden && !!document.querySelector('#profileForm')`, 'onboarding modal');
  assert.equal(await js(`document.querySelector('#modalLayer').getAttribute('aria-hidden')`), null, 'modal has no stray aria-hidden');
  await shot('01-onboarding.png');
  await addProfileNameInModal('小诗童', 4);
  assert.equal(await js(`__SHILI__.db.profiles.length`), 1);
  assert.equal(await js(`__SHILI__.ui.view`), 'home');
  await sleep(500);
  await shot('02-home-desktop.png');
  console.log('✓ onboarding + home');

  // Music: a click on the music button enables and unlocks the Web Audio ensemble.
  const musicBefore = await js(`({settings:__SHILI__.db.settings.music,label:document.querySelector('#musicLabel').textContent,state:__SHILI__.audio.state()})`);
  console.log('  audio before click:', JSON.stringify(musicBefore));
  await click('#musicBtn'); await sleep(700);
  const audio = await js(`__SHILI__.audio.state()`);
  const musicUi = await js(`({label:document.querySelector('#musicLabel').textContent, cls:document.querySelector('#musicBtn').className, pressed:document.querySelector('#musicBtn').getAttribute('aria-pressed'), muted:__SHILI__.db.settings.music})`);
  console.log('  audio after click:', JSON.stringify(audio), musicUi);
  assert.equal(audio.enabled, true, 'music controller is enabled');
  assert.equal(audio.running, true, 'music ensemble is running after a click');
  assert.ok(audio.notesScheduled > 0, 'music phrases schedule actual notes');
  assert.ok(musicUi.cls.includes('is-on'), 'music button lights up while playing');
  assert.equal(musicUi.label, '丝竹和鸣');
  // Toggling pauses the music, toggling again resumes it.
  await click('#musicBtn'); await sleep(350);
  assert.equal((await js(`__SHILI__.audio.state()`)).running, false, 'music pauses');
  assert.equal(await js(`document.querySelector('#musicBtn').classList.contains('is-waiting')`), false, 'paused button has no on/waiting highlight');
  await click('#musicBtn'); await sleep(700);
  assert.equal((await js(`__SHILI__.audio.state()`)).running, true, 'music resumes');

  // Randomness / pool checks.
  const poolStats = await js(`(()=>{const out={};for(let g=1;g<=6;g++){out[g]=__SHILI__.allPoems().filter(p=>p.grade===g).length;}const runs=[];for(let i=0;i<4;i++){runs.push(__SHILI__.buildRunQuestions({grade:0,term:'all'}).map(r=>r.question.poemId).join(','));}return {out,runs,unique:new Set(runs).size,count:__SHILI__.allPoems().length};})()`);
  console.log('  pools:', poolStats.out, 'draws:', poolStats.runs);
  assert.equal(poolStats.count, 113);
  assert.equal(poolStats.unique > 1, true, 'random draws differ');

  // ---------- Run 1: score tiers + hint ----------
  await click('#startBtn');
  await waitFor(`__SHILI__.game.phase === 'question' && __SHILI__.ui.view === 'game'`, 'first game start');
  await sleep(400);
  await shot('03-game-desktop.png');
  const plan1 = [[46, true, 250], [28, false, 220], [15, false, 160], [5, false, 100], [44, false, 300]];
  let total1 = 0;
  for (let i = 0; i < plan1.length; i += 1) {
    const [sec, hint, expected] = plan1[i];
    if (hint) {
      await js(`__SHILI__.game.deadline = performance.now() + ${sec * 1000}`);
      await click('#hintBtn');
      await sleep(120);
      assert.equal(await js(`document.querySelector('#promptHint').hidden`), false, 'hint becomes visible');
      assert.equal(await js(`document.querySelector('#hintBtn').disabled`), true, 'hint can only be used once');
    }
    const fb = await answerCorrect(sec, i === 0 ? '。' : '，');
    assert.ok(fb.title && !fb.title.includes('时间到') && !fb.title.includes('只差'), `correct feedback on round ${i + 1}: ${fb.title}`);
    assert.equal(fb.roundScore, expected, `score tier for round ${i + 1}`);
    total1 += expected;
    assert.equal(fb.total, total1);
    const usedSeconds = await js(`__SHILI__.game.current.secondsUsed`);
    assert.ok(usedSeconds >= 0 && usedSeconds <= 60, `used seconds stay within one round (${usedSeconds})`);
    assert.ok(await js(`document.querySelector('#verdictContent').innerText.includes('用时 ${usedSeconds.toFixed(1)} 秒')`), 'verdict displays used seconds, not milliseconds');
    assert.ok(await js(`document.querySelector('#verdictContent').innerText.includes('限时 60 秒')`), 'verdict displays the round limit');
    if (i === 0) await shot('04-correct-verdict.png');
    await nextRound();
  }
  await waitFor(`__SHILI__.game.phase === 'result' && !document.querySelector('#resultLayer').hidden`, 'run 1 result');
  await sleep(500);
  await shot('05-result-desktop.png');
  const res1 = await js(`(()=>{const p=__SHILI__.db.profiles[0];const s=__SHILI__.profileSummary(p);return {title:document.querySelector('#resultTitle').textContent, total:__SHILI__.game.totalScore, records:s.runs, best:s.bestScore, last:s.records.at(-1).score, resultText:document.querySelector('#resultContent').innerText.slice(0,500)};})()`);
  console.log('  run1 result:', res1.title, res1.total, res1.last, res1.best);
  assert.equal(res1.total, 1030); assert.equal(res1.records, 1); assert.equal(res1.best, 1030); assert.equal(res1.last, 1030);
  assert.equal(res1.title, '一程诗路，满袖清香');

  // ---------- Run 2: timeout + wrong answer + improved? (worse than best) ----------
  await click('#resultAgain');
  await waitFor(`__SHILI__.game.phase === 'question' && document.querySelector('#resultLayer').hidden`, 'run 2 start');
  // Round 1 timeout (let the rAF clock notice an expired deadline).
  await js(`__SHILI__.game.deadline = performance.now() - 5`);
  await waitFor(`__SHILI__.game.phase === 'feedback'`, 'automatic timeout');
  const timeoutInfo = await js(`({title:document.querySelector('#verdictTitle').textContent,score:__SHILI__.game.rounds[__SHILI__.game.roundIndex].score})`);
  assert.ok(timeoutInfo.title.includes('时间到'), 'timeout shows 时间到');
  assert.equal(timeoutInfo.score, 0);
  await nextRound();
  // Round 2 wrong answer.
  await js(`__SHILI__.game.deadline = performance.now() + 25000`);
  await fill('#answerInput', '这是错误答案');
  await click('#submitBtn');
  await waitFor(`__SHILI__.game.phase === 'feedback'`, 'wrong-answer feedback');
  const wrongInfo = await js(`({title:document.querySelector('#verdictTitle').textContent,score:__SHILI__.game.rounds[__SHILI__.game.roundIndex].score,text:document.querySelector('#verdictContent').innerText})`);
  assert.ok(wrongInfo.title.includes('只差'), 'wrong answer feedback');
  assert.equal(wrongInfo.score, 0);
  await shot('06-wrong-verdict.png');
  await nextRound();
  // Rounds 3-5 correct quickly.
  for (let i = 0; i < 3; i += 1) {
    const fb = await answerCorrect(46);
    assert.equal(fb.roundScore, 300);
    await nextRound();
  }
  await waitFor(`__SHILI__.game.phase === 'result'`, 'run 2 result');
  const res2 = await js(`(()=>{const p=__SHILI__.db.profiles[0];const s=__SHILI__.profileSummary(p);return {total:__SHILI__.game.totalScore, records:s.runs,best:s.bestScore,last:s.records.at(-1).score,newBest:__SHILI__.game.lastResult.newBest};})()`);
  console.log('  run2 result:', res2);
  assert.equal(res2.total, 900); assert.equal(res2.records, 2); assert.equal(res2.best, 1030); assert.equal(res2.last, 900); assert.equal(res2.newBest, false);

  // ---------- Add second profile from top bar while on result screen ----------
  await fill('#profileSelect', '__new__');
  await addProfileNameInModal('小诗仙', 5);
  await sleep(200);
  assert.equal(await js(`__SHILI__.db.profiles.length`), 2);
  assert.equal(await js(`__SHILI__.activeProfile().name`), '小诗仙');
  assert.equal(await js(`__SHILI__.ui.view`), 'game');
  await click('.nav-btn[data-nav="home"]');
  await waitFor(`__SHILI__.ui.view === 'home' && document.querySelector('#view-home').classList.contains('active')`, 'home after result');
  assert.equal(await js(`document.querySelector('#resultLayer').hidden`), true, 'old result layer hidden after leaving game');
  await click('#startBtn');
  await waitFor(`__SHILI__.game.phase === 'question' && __SHILI__.ui.view === 'game'`, 'run 3 start');
  await sleep(350);
  await shot('07-game-student2.png');
  for (let i = 0; i < 5; i += 1) {
    const fb = await answerCorrect(46);
    assert.equal(fb.roundScore, 300, 'fast answer scores 300');
    await nextRound();
  }
  await waitFor(`__SHILI__.game.phase === 'result'`, 'run 3 result');
  const res3 = await js(`(()=>{const s=__SHILI__.profileSummary(__SHILI__.activeProfile());return {title:document.querySelector('#resultTitle').textContent,total:__SHILI__.game.totalScore,records:s.runs,best:s.bestScore,newBest:__SHILI__.game.lastResult.newBest};})()`);
  console.log('  run3 result:', res3);
  assert.equal(res3.total, 1500); assert.equal(res3.title, '五关全胜，诗才卓然'); assert.equal(res3.records, 1); assert.equal(res3.best, 1500); assert.equal(res3.newBest, true);
  await sleep(400);
  await shot('08-result-perfect.png');

  // Leaderboard.
  await click('#resultArchive');
  await waitFor(`__SHILI__.ui.view === 'archive'`, 'archive view');
  await sleep(300);
  const archive = await js(`(()=>{const rows=[...document.querySelectorAll('#leaderboard tbody tr, #leaderboard .leader-row')].map(tr=>tr.innerText.replace(/\\s+/g,' ').trim());return {rows, cards:document.querySelectorAll('#profileCards .profile-card').length, profileCount:document.querySelector('#profileCount').textContent, html:document.querySelector('#leaderboard').innerText.slice(0,600)};})()`);
  console.log('  leaderboard:', archive.rows.length ? archive.rows : archive.html);
  assert.equal(archive.cards, 2); assert.equal(archive.rows.length >= 2, true);
  assert.ok(archive.rows[0].includes('小诗仙') && archive.rows[0].includes('1500'), 'first rank is 小诗仙 1500');
  assert.ok(archive.rows[1].includes('小诗童') && archive.rows[1].includes('1030'), 'second rank is 小诗童 1030');
  await shot('09-archive-desktop.png', true);

  // Preview.
  await click('.nav-btn[data-nav="preview"]');
  await waitFor(`__SHILI__.ui.view === 'preview'`, 'preview view');
  await click('#gradeTabs [data-preview-grade="4"]');
  await sleep(250);
  const prev = await js(`(()=>{const cards=[...document.querySelectorAll('#poemGrid .poem-card')];return {grade:__SHILI__.ui.preview.grade,count:cards.length,expected:__SHILI__.allPoems().filter(p=>p.grade===4).length,stat:document.querySelector('#previewStat').innerText.replace(/\\s+/g,' '),meta:document.querySelector('#previewMeta').innerText.replace(/\\s+/g,' ')};})()`);
  console.log('  preview grade 4:', prev.count, prev.expected);
  assert.equal(prev.grade, 4); assert.equal(prev.count, prev.expected); assert.ok(prev.count >= 18);
  const glossInfo = await js(`(()=>{const cards=[...document.querySelectorAll('#poemGrid .poem-card')];const glosses=cards.map(c=>c.querySelector('.poem-gloss'));return {total:cards.length,withGloss:glosses.filter(g=>g && !g.classList.contains('is-missing')).length,missing:glosses.filter(g=>!g).length,sample:glosses.find(g=>g && !g.classList.contains('is-missing'))?.innerText||''};})()`);
  console.log('  preview translations on cards:', glossInfo.withGloss, '/', glossInfo.total, '|', glossInfo.sample.slice(0, 44));
  assert.equal(glossInfo.withGloss, prev.count, 'every preview card shows a translation gloss');
  assert.equal(glossInfo.missing, 0);
  assert.ok(glossInfo.sample.length > 12, 'translation gloss has readable text');
  await shot('10-preview-desktop.png', true);
  // Meaning-based search also works.
  await fill('#previewSearch', '将士至今还没有回来');
  await sleep(220);
  const transSearch = await js(`(()=>{const cards=[...document.querySelectorAll('#poemGrid .poem-card')];return {count:cards.length,titles:cards.map(c=>c.querySelector('.poem-card-title')?.textContent||c.innerText.slice(0,30)).slice(0,10)};})()`);
  console.log('  preview search by translation:', transSearch);
  assert.ok(transSearch.titles.includes('出塞'), 'translation text is searchable');
  await fill('#previewSearch', '出塞');
  await sleep(200);
  const searchInfo = await js(`(()=>{const cards=[...document.querySelectorAll('#poemGrid .poem-card')];return {count:cards.length,titles:cards.map(c=>c.querySelector('.poem-card-title')?.textContent||c.innerText.slice(0,30)).slice(0,10)};})()`);
  console.log('  preview search 出塞:', searchInfo);
  assert.ok(searchInfo.count >= 1, 'search finds 出塞 poems');
  await click('#poemGrid .poem-card');
  await waitFor(`!document.querySelector('#modalLayer').hidden`, 'poem reader modal');
  const readerTitle = await js(`document.querySelector('#modalLayer .modal-card').innerText.split('\\n').filter(Boolean).slice(0,4)`);
  console.log('  reader:', readerTitle);
  const readerMeaning = await js(`(()=>{const m=document.querySelector('#modalLayer .reader-modal');if(!m)return {error:'reader modal missing'};const t=m.querySelector('.reader-translation');const n=m.querySelector('.reader-notes');const box=m.querySelector('.reader-meaning');const hintEl=m.querySelector('.meaning-hint');return {translation:t?t.innerText:'',notes:n?n.innerText:'',hasBox:!!box,hint:hintEl?hintEl.textContent:'',boxScroll:m.scrollHeight,boxClient:m.clientHeight};})()`);
  console.log('  reader meaning:', { translation: readerMeaning.translation.slice(0, 34), notes: readerMeaning.notes.slice(0, 28), hint: readerMeaning.hint });
  assert.equal(readerMeaning.hasBox, true, 'reader has a dedicated meaning block');
  assert.ok(readerMeaning.translation.includes('依旧是秦汉时期'), 'reader displays the full translation');
  assert.ok(readerMeaning.notes.includes('乐府旧题'), 'reader displays word notes');
  await sleep(450);
  await shot('11-reader.png');
  await click('#modalLayer .modal-close');
  await waitFor(`document.querySelector('#modalLayer').hidden`, 'reader closed');
  await fill('#previewSearch', '');

  // Import (batch dedupe + single).
  await click('.nav-btn[data-nav="import"]');
  await waitFor(`__SHILI__.ui.view === 'import'`, 'import view');
  await click('.import-tab[data-import-tab="batch"]');
  await sleep(150);
  const batch = ['小池新晴｜测试生｜今｜四年级下册', '春水初生绿，', '小荷才露尖。', '译：春水刚刚涨起，小荷才露尖尖角。', '注：新晴：雨后天刚放晴。', '', '小池新晴｜测试生｜今｜四年级下册', '春水初生绿，', '小荷才露尖。', '', '山窗听雨｜测试生｜今｜四年级上册', '一夜窗前雨，', '清晨满院花。'].join('\n');
  await fill('#batchText', batch);
  await js(`document.querySelector('#batchForm').requestSubmit()`);
  await waitFor(`__SHILI__.db.customPoems.length === 2`, 'batch import additions');
  const batchRes = await js(`({text:document.querySelector('#importResult').innerText.replace(/\\s+/g,' '),custom:__SHILI__.db.customPoems.map(p=>p.title),translation:__SHILI__.db.customPoems[0].translation,notes:__SHILI__.db.customPoems[0].notes,resultHidden:document.querySelector('#importResult').hidden})`);
  console.log('  batch import:', batchRes.custom, '|', batchRes.text.slice(0,120));
  assert.deepEqual(batchRes.custom, ['小池新晴', '山窗听雨']); assert.equal(batchRes.resultHidden, false);
  assert.ok(/1/.test(batchRes.text), 'duplicate feedback shown');
  assert.equal(batchRes.translation, '春水刚刚涨起，小荷才露尖尖角。', 'batch translation is stored');
  assert.equal(batchRes.notes, '新晴：雨后天刚放晴。', 'batch notes are stored');
  // Single import
  await click('.import-tab[data-import-tab="single"]');
  await fill('#singleTitle', '春山小咏');
  await fill('#singleAuthor', '测试生');
  await fill('#singleDynasty', '今');
  await fill('#singleGradeTerm', '4|下');
  await fill('#singleText', '雨后青山碧，\n风前野花香。');
  await fill('#singleMeaning', '雨后的青山格外碧绿，风送来野花的清香。');
  await js(`document.querySelector('#singleForm').requestSubmit()`);
  await waitFor(`__SHILI__.db.customPoems.length === 3`, 'single import addition');
  await sleep(200);
  const customInfo = await js(`({titles:__SHILI__.db.customPoems.map(p=>p.title),translation:__SHILI__.db.customPoems.find(p=>p.title==='春山小咏')?.translation||'',count:document.querySelector('#customCount').textContent,stored:JSON.parse(localStorage.getItem('shili_shanhe_v1')||'{}').customPoems?.length})`);
  console.log('  after single import:', customInfo);
  assert.equal(customInfo.titles.includes('春山小咏'), true); assert.equal(customInfo.count, '3'); assert.equal(customInfo.stored, 3);
  assert.equal(customInfo.translation, '雨后的青山格外碧绿，风送来野花的清香。', 'single translation is stored');
  await shot('12-import-desktop.png');
  // New poems flow into preview for their grade.
  await click('.nav-btn[data-nav="preview"]');
  await click('#gradeTabs [data-preview-grade="4"]');
  await sleep(250);
  const newCount = await js(`document.querySelectorAll('#poemGrid .poem-card').length`);
  assert.ok(newCount >= prev.expected + 3, 'custom grade-4 poems appear in preview');
  await fill('#previewSearch', '春山小咏');
  await sleep(220);
  const newGloss = await js(`document.querySelector('#poemGrid .poem-card .poem-gloss')?.innerText||''`);
  console.log('  custom poem gloss:', newGloss);
  assert.ok(newGloss.includes('雨后的青山格外碧绿'), 'new poem translation appears on its preview card');
  await click('#poemGrid .poem-card');
  await waitFor(`!document.querySelector('#modalLayer').hidden`, 'custom poem reader modal');
  const customReader = await js(`document.querySelector('#modalLayer .reader-translation')?.innerText||''`);
  assert.equal(customReader, '雨后的青山格外碧绿，风送来野花的清香。', 'new poem translation appears in the reader');
  await click('#modalLayer .modal-close');
  await waitFor(`document.querySelector('#modalLayer').hidden`, 'custom reader closed');
  await fill('#previewSearch', '');
  // Reload: persistence check.
  await cdp.send('Page.reload', { ignoreCache: true });
  await waitFor(`document.readyState === 'complete' && !!window.__SHILI__`, 'reload boot');
  await sleep(300);
  const persisted = await js(`({profiles:__SHILI__.db.profiles.map(p=>{const s=__SHILI__.profileSummary(p);return {name:p.name,best:s.bestScore,runs:s.runs};}),active:__SHILI__.activeProfile()?.name,custom:__SHILI__.db.customPoems.length,modal:!document.querySelector('#modalLayer').hidden})`);
  console.log('  persisted after reload:', persisted);
  assert.equal(persisted.profiles.length, 2); assert.equal(persisted.custom, 3); assert.equal(persisted.modal, false);
  assert.equal(persisted.profiles.find(p=>p.name==='小诗童').best, 1030);
  assert.equal(persisted.profiles.find(p=>p.name==='小诗童').runs, 2);
  assert.equal(await js(`__SHILI__.db.customPoems.find(p=>p.title==='春山小咏')?.translation`), '雨后的青山格外碧绿，风送来野花的清香。', 'translations survive reload');

  // ---------- Flexible round time: validation, presets, scoring and recording ----------
  await click('.nav-btn[data-nav="home"]');
  await waitFor(`__SHILI__.ui.view === 'home'`, 'home for time settings');
  await sleep(350);
  const initialTime = await js(`({setting:__SHILI__.db.settings.roundSeconds,current:document.querySelector('#timeCurrent').textContent,teaser:document.querySelector('#scoreTeaser').innerText.replace(/\\s+/g,' '),active:document.querySelector('#timePresets .time-chip.active')?.dataset.roundSeconds||'',input:document.querySelector('#customRoundSeconds').value,presets:document.querySelectorAll('#timePresets .time-chip').length})`);
  console.log('  initial time setting:', initialTime);
  assert.equal(initialTime.setting, 60); assert.equal(initialTime.input, '60'); assert.equal(initialTime.presets, 5);
  assert.ok(initialTime.current.includes('60 秒'));
  assert.ok(initialTime.teaser.includes('20 秒内') && initialTime.teaser.includes('36 秒内') && initialTime.teaser.includes('50 秒内'), '60s tier preview follows the limit');
  await fill('#customRoundSeconds', '10');
  await click('#applyCustomTime');
  await sleep(180);
  const invalidTime = await js(`({setting:__SHILI__.db.settings.roundSeconds,invalid:document.querySelector('#customRoundSeconds').classList.contains('is-invalid'),toast:document.querySelector('#toast').textContent,focus:document.activeElement.id})`);
  console.log('  invalid time attempt:', invalidTime);
  assert.equal(invalidTime.setting, 60, 'invalid time is not saved');
  assert.equal(invalidTime.invalid, true, 'invalid input is highlighted');
  assert.ok(invalidTime.toast.includes('15 到 300'), 'invalid time explanation names the allowed range');
  await fill('#customRoundSeconds', '270');
  await click('#applyCustomTime');
  await sleep(220);
  const validTime = await js(`({setting:__SHILI__.db.settings.roundSeconds,current:document.querySelector('#timeCurrent').textContent,teaser:document.querySelector('#scoreTeaser').innerText.replace(/\\s+/g,' '),active:[...document.querySelectorAll('#timePresets .time-chip.active')].map(b=>b.dataset.roundSeconds),input:document.querySelector('#customRoundSeconds').value,stored:JSON.parse(localStorage.getItem('shili_shanhe_v1')||'{}').settings?.roundSeconds})`);
  console.log('  custom 270 seconds:', validTime);
  assert.equal(validTime.setting, 270); assert.equal(validTime.input, '270'); assert.equal(validTime.stored, 270);
  assert.equal(validTime.active.length, 0, 'no preset is marked active for a custom value');
  assert.ok(validTime.current.includes('270 秒') && validTime.teaser.includes('90 秒内'), 'UI and tiers follow a custom value');
  await click('#timePresets [data-round-seconds="30"]');
  await sleep(220);
  const thirtyTime = await js(`({setting:__SHILI__.db.settings.roundSeconds,current:document.querySelector('#timeCurrent').textContent,teaser:document.querySelector('#scoreTeaser').innerText.replace(/\\s+/g,' '),active:document.querySelector('#timePresets .time-chip.active')?.dataset.roundSeconds||'',input:document.querySelector('#customRoundSeconds').value})`);
  console.log('  30 second preset:', thirtyTime);
  assert.equal(thirtyTime.setting, 30); assert.equal(thirtyTime.active, '30'); assert.equal(thirtyTime.input, '30');
  assert.ok(thirtyTime.current.includes('30 秒') && thirtyTime.teaser.includes('10 秒内') && thirtyTime.teaser.includes('18 秒内') && thirtyTime.teaser.includes('25 秒内'), '30s tiers are recalculated');
  await shot('22-home-time-30sec.png');
  await click('#startBtn');
  await waitFor(`__SHILI__.game.phase === 'question' && __SHILI__.ui.view === 'game'`, '30-second game start');
  await sleep(350);
  const shortGame = await js(`({seconds:__SHILI__.game.roundSeconds,ms:__SHILI__.game.roundMs,hud:document.querySelector('#hudScope').textContent,timer:document.querySelector('#timerText').textContent})`);
  console.log('  30-second game:', shortGame);
  assert.equal(shortGame.seconds, 30); assert.equal(shortGame.ms, 30000);
  assert.ok(shortGame.hud.includes('每关 30 秒'), 'game HUD shows the selected limit');
  assert.ok(parseFloat(shortGame.timer) <= 30, 'timer starts from the selected limit');
  await shot('23-game-30sec.png');
  for (let i = 0; i < 5; i += 1) {
    const fb = await answerCorrect(26); // used 4s <= 10s, fastest tier at 30s
    assert.equal(fb.roundScore, 300, 'fast answer scores 300 at a 30-second limit');
    const used = await js(`__SHILI__.game.current.secondsUsed`);
    assert.ok(await js(`document.querySelector('#verdictContent').innerText.includes('限时 30 秒')`), 'verdict shows the 30-second limit');
    await nextRound();
  }
  await waitFor(`__SHILI__.game.phase === 'result'`, '30-second run result');
  await sleep(350);
  const res30 = await js(`(()=>{const p=__SHILI__.activeProfile();const all=__SHILI__.profileSummary(p);const s=__SHILI__.profileSummary(p,30);return {title:document.querySelector('#resultTitle').textContent,total:__SHILI__.game.totalScore,newBest:__SHILI__.game.lastResult.newBest,allRuns:all.runs,allBest:all.bestScore,filteredRuns:s.runs,filteredBest:s.bestScore,filteredSeconds:s.bestSeconds,resultText:document.querySelector('#resultLayer .result-inner').innerText,recordSeconds:__SHILI__.db.records.at(-1).roundSeconds};})()`);
  console.log('  30-second result:', { title: res30.title, total: res30.total, newBest: res30.newBest, allRuns: res30.allRuns, filteredRuns: res30.filteredRuns, filteredBest: res30.filteredBest, filteredSeconds: res30.filteredSeconds, recordSeconds: res30.recordSeconds });
  assert.equal(res30.total, 1500); assert.equal(res30.title, '五关全胜，诗才卓然'); assert.equal(res30.newBest, true, 'first run at a new limit can set its own record');
  assert.equal(res30.allRuns, 2); assert.equal(res30.allBest, 1500);
  assert.equal(res30.filteredRuns, 1); assert.equal(res30.filteredBest, 1500); assert.equal(res30.filteredSeconds, 30);
  assert.equal(res30.recordSeconds, 30);
  assert.ok(res30.resultText.includes('每关 30 秒'), 'result notes show the selected limit');
  await shot('24-result-30sec.png');
  // Leaderboard can be compared within a chosen limit.
  await click('#resultArchive');
  await waitFor(`__SHILI__.ui.view === 'archive'`, 'archive after 30-second run');
  await sleep(350);
  const boardBefore = await js(`(()=>{const rows=[...document.querySelectorAll('#leaderboard tbody tr')].map(tr=>tr.innerText.replace(/\\s+/g,' ').trim());return {chips:[...document.querySelectorAll('#boardFilter [data-board-seconds]')].map(b=>b.dataset.boardSeconds),active:document.querySelector('#boardFilter .active')?.dataset.boardSeconds||'',note:document.querySelector('#boardRoundNote').textContent,rows,cards:document.querySelectorAll('#profileCards .profile-card').length};})()`);
  console.log('  leaderboard before filter:', { chips: boardBefore.chips, active: boardBefore.active, note: boardBefore.note, rows: boardBefore.rows });
  assert.deepEqual(boardBefore.chips, ['30', '60']);
  assert.equal(boardBefore.active, '60'); assert.equal(boardBefore.cards, 2);
  await click('#boardFilter [data-board-seconds="30"]');
  await sleep(250);
  const board30 = await js(`(()=>{const rows=[...document.querySelectorAll('#leaderboard tbody tr')].map(tr=>tr.innerText.replace(/\\s+/g,' ').trim());return {active:document.querySelector('#boardFilter .active')?.dataset.boardSeconds||'',note:document.querySelector('#boardRoundNote').textContent,rows,cards:document.querySelectorAll('#profileCards .profile-card').length,customCount:document.querySelectorAll('#profileCards .profile-card').length};})()`);
  console.log('  leaderboard filtered to 30s:', { active: board30.active, note: board30.note, rows: board30.rows });
  assert.equal(board30.active, '30'); assert.equal(board30.cards, 2, 'all profiles remain visible when filtering the board');
  assert.ok(board30.note.includes('每关 30 秒'));
  assert.equal(board30.rows.length, 2, 'students without a run at this limit remain listed without a rank');
  assert.ok(board30.rows[0].includes('小诗仙') && board30.rows[0].includes('1500'));
  assert.ok(board30.rows[1].includes('小诗童') && board30.rows[1].includes('—'), 'student without a 30-second run shows a dash');
  await shot('25-archive-30sec.png', true);
  await click('#boardFilter [data-board-seconds="60"]');
  await sleep(250);
  const board60 = await js(`(()=>{const rows=[...document.querySelectorAll('#leaderboard tbody tr')].map(tr=>tr.innerText.replace(/\\s+/g,' ').trim());return {active:document.querySelector('#boardFilter .active')?.dataset.boardSeconds||'',note:document.querySelector('#boardRoundNote').textContent,rows};})()`);
  console.log('  leaderboard back to 60s:', { active: board60.active, note: board60.note, rows: board60.rows });
  assert.equal(board60.active, '60'); assert.ok(board60.note.includes('每关 60 秒'));
  assert.equal(board60.rows.length, 2);
  assert.ok(board60.rows[0].includes('小诗仙') && board60.rows[0].includes('1500'));
  assert.ok(board60.rows[1].includes('小诗童') && board60.rows[1].includes('1030'));

  // ---------- Mobile viewport checks ----------
  await viewport(390, 844, true);
  await click('.nav-btn[data-nav="home"]');
  await sleep(500);
  await shot('13-home-mobile.png', true);
  const mHome = await js(`({innerWidth:innerWidth,scrollWidth:document.documentElement.scrollWidth,bodyWidth:document.body.scrollWidth,topbar:document.querySelector('#topbar').getBoundingClientRect().toJSON(),hero:document.querySelector('.hero-copy').getBoundingClientRect().toJSON(),panel:document.querySelector('.home-panel').getBoundingClientRect().toJSON(),start:document.querySelector('#startBtn').getBoundingClientRect().toJSON()})`);
  console.log('  mobile home layout:', {w:mHome.innerWidth,scroll:mHome.scrollWidth,body:mHome.bodyWidth});
  assert.ok(mHome.scrollWidth <= mHome.innerWidth + 1, `mobile home has no horizontal overflow (${mHome.scrollWidth} > ${mHome.innerWidth})`);
  assert.ok(mHome.start.width > 100, 'start button visible width');
  await js(`window.scrollTo(0, document.documentElement.scrollHeight)`);
  await sleep(250);
  await shot('13b-home-mobile-bottom.png');
  const homeScrolled = await js(`(()=>{const r=document.querySelector('.home-panel').getBoundingClientRect();return {scrollY:window.scrollY,panelBottom:r.bottom,innerHeight,foot:document.querySelector('.home-footnote').getBoundingClientRect().bottom};})()`);
  console.log('  mobile home bottom:', homeScrolled);
  assert.ok(homeScrolled.scrollY > 0 && homeScrolled.panelBottom <= homeScrolled.innerHeight + 1, 'mobile home scrolls to reveal the full scroll panel');
  await js(`window.scrollTo(0,0)`); await sleep(150);
  await click('#startBtn');
  await waitFor(`__SHILI__.game.phase === 'question'`, 'mobile game start');
  await sleep(500);
  await shot('14-game-mobile.png', true);
  const mGame = await js(`(()=>{const r=(sel)=>{const e=document.querySelector(sel);if(!e)return null;const b=e.getBoundingClientRect();return {x:Math.round(b.x),y:Math.round(b.y),w:Math.round(b.width),h:Math.round(b.height),bottom:Math.round(b.bottom)}};return {innerWidth,scrollWidth:document.documentElement.scrollWidth,stage:r('#gameStage'),prompt:r('#promptScroll'),poet:r('#poetWrap'),student:r('#studentWrap'),desk:r('#desk'),dock:r('#answerDock'),input:r('#answerInput'),submit:r('#submitBtn'),hint:r('#hintBtn')};})()`);
  console.log('  mobile game layout:', JSON.stringify(mGame));
  assert.ok(mGame.scrollWidth <= mGame.innerWidth + 1, 'mobile game has no horizontal overflow');
  // Check that the three zones are stacked and desk spans between characters.
  assert.ok(mGame.prompt.bottom <= mGame.dock.y + 1, 'prompt is above the answer dock on mobile');
  assert.ok(mGame.input.w > 100 && mGame.submit.w > 40, 'answer controls fit');
  // Answer on mobile as well.
  const mfb = await answerCorrect(26);
  assert.equal(mfb.roundScore, 300);
  await sleep(350);
  await shot('15-verdict-mobile.png', true);
  // finish mobile run quickly (already round 1 done, four left)
  for (let i = 0; i < 4; i += 1) { await nextRound(); const fb = await answerCorrect(26); assert.equal(fb.roundScore, 300); }
  await nextRound();
  await waitFor(`__SHILI__.game.phase === 'result'`, 'mobile result');
  await sleep(450);
  await shot('16-result-mobile.png', true);
  const mResult = await js(`({scrollWidth:document.documentElement.scrollWidth,innerWidth,title:document.querySelector('#resultTitle').textContent})`);
  console.log('  mobile result:', mResult);
  assert.ok(mResult.scrollWidth <= mResult.innerWidth + 1, 'mobile result has no horizontal overflow');
  // archive on mobile
  await click('#resultArchive');
  await waitFor(`__SHILI__.ui.view === 'archive'`, 'mobile archive');
  await sleep(350);
  await shot('17-archive-mobile.png', true);
  const mArchive = await js(`({scrollWidth:document.documentElement.scrollWidth,innerWidth})`);
  console.log('  mobile archive width:', mArchive);
  assert.ok(mArchive.scrollWidth <= mArchive.innerWidth + 1, 'mobile archive has no horizontal overflow');
  const mA = await js(`(()=>{const v=document.querySelector('#view-archive');const r=(e)=>Math.round(e.getBoundingClientRect().right);return {viewClient:v.clientWidth,viewScroll:v.scrollWidth,h2:document.querySelector('#view-archive .page-head h2').getBoundingClientRect().toJSON(),profiles:r(document.querySelector('.profiles-panel')),board:r(document.querySelector('.board-panel')),boardClient:document.querySelector('#leaderboard').clientWidth,boardScroll:document.querySelector('#leaderboard').scrollWidth,innerWidth};})()`);
  console.log('  mobile archive panel geometry:', {viewClient:mA.viewClient,viewScroll:mA.viewScroll,profiles:mA.profiles,board:mA.board,boardClient:mA.boardClient,boardScroll:mA.boardScroll,innerWidth:mA.innerWidth,h2Height:Math.round(mA.h2.height)});
  assert.ok(mA.viewScroll <= mA.viewClient + 1, 'archive viewport has no horizontal overflow');
  assert.ok(mA.profiles <= mA.innerWidth && mA.board <= mA.innerWidth, 'archive panels fit inside the phone viewport');
  assert.ok(mA.h2.height < 50, 'archive heading fits on one balanced line');
  assert.ok(mA.boardScroll > mA.boardClient, 'leaderboard scrolls horizontally inside its own panel');
  await js(`document.querySelector('#leaderboard').scrollLeft = 9999`); await sleep(200);
  await shot('17b-archive-mobile-board-end.png');
  // Mobile preview and import must fit their own scroll containers.
  await click('.nav-btn[data-nav="preview"]');
  await waitFor(`__SHILI__.ui.view === 'preview'`, 'mobile preview');
  await sleep(350);
  await shot('18-preview-mobile.png');
  const mPrev = await js(`(()=>{const v=document.querySelector('#view-preview');const p=document.querySelector('.preview-panel').getBoundingClientRect();return {viewClient:v.clientWidth,viewScroll:v.scrollWidth,panelRight:Math.round(p.right),panelLeft:Math.round(p.left),innerWidth,gradeTabsOverflow:document.querySelector('.grade-tabs').scrollWidth>document.querySelector('.grade-tabs').clientWidth};})()`);
  console.log('  mobile preview geometry:', mPrev);
  assert.ok(mPrev.viewScroll <= mPrev.viewClient + 1 && mPrev.panelRight <= mPrev.innerWidth && mPrev.panelLeft >= -1, 'preview fits mobile viewport');
  await click('.nav-btn[data-nav="import"]');
  await waitFor(`__SHILI__.ui.view === 'import'`, 'mobile import');
  await sleep(300);
  await shot('19-import-mobile.png');
  const mImp = await js(`(()=>{const v=document.querySelector('#view-import');const main=document.querySelector('#view-import .import-panel').getBoundingClientRect();const guide=document.querySelector('#view-import .import-guide').getBoundingClientRect();return {viewClient:v.clientWidth,viewScroll:v.scrollWidth,mainRight:Math.round(main.right),guideRight:Math.round(guide.right),mainLeft:Math.round(main.left),innerWidth};})()`);
  console.log('  mobile import geometry:', mImp);
  assert.ok(mImp.viewScroll <= mImp.viewClient + 1 && mImp.mainRight <= mImp.innerWidth && mImp.guideRight <= mImp.innerWidth, 'import fits mobile viewport');

  // ---------- Short laptop viewport (1366x768) ----------
  await viewport(1366, 768, false);
  await click('.nav-btn[data-nav="home"]');
  await sleep(450);
  await shot('20-home-1366x768.png');
  const lapHome = await js(`(()=>{const p=document.querySelector('.home-panel').getBoundingClientRect();const s=document.querySelector('#startBtn').getBoundingClientRect();return {panelTop:Math.round(p.top),panelBottom:Math.round(p.bottom),startTop:Math.round(s.top),startBottom:Math.round(s.bottom),innerHeight,scrollHeight:document.documentElement.scrollHeight};})()`);
  console.log('  laptop home layout:', lapHome);
  assert.ok(lapHome.startBottom <= lapHome.innerHeight, 'start button visible without scrolling on a short laptop');
  await click('#startBtn');
  await waitFor(`__SHILI__.game.phase === 'question'`, 'laptop game start');
  await sleep(450);
  await shot('21-game-1366x768.png');
  const lapGame = await js(`(()=>{const r=(s)=>{const b=document.querySelector(s).getBoundingClientRect();return {top:Math.round(b.top),bottom:Math.round(b.bottom),left:Math.round(b.left),right:Math.round(b.right)}};return {prompt:r('#promptScroll'),poet:r('#poetWrap'),student:r('#studentWrap'),desk:r('.desk'),dock:r('#answerDock'),innerHeight};})()`);
  console.log('  laptop game layout:', lapGame);
  assert.ok(lapGame.prompt.bottom < lapGame.desk.top, 'prompt clears the desk on a short laptop');
  assert.ok(lapGame.dock.top >= lapGame.desk.bottom - 2, 'answer dock sits below the desk on a short laptop');

  await sleep(300);
  console.log('Runtime exceptions:', errors.length, errors);
  console.log('Console errors:', consoleErrors.length, consoleErrors);
  if (errors.length) throw new Error('Uncaught runtime errors: ' + errors.join(' | '));
  if (consoleErrors.length) throw new Error('Console errors: ' + consoleErrors.join(' | '));
  console.log('\nALL SMOKE CHECKS PASSED');
} catch (error) {
  console.error('\nSMOKE TEST FAILED:', error.stack || error);
  try { console.error('Runtime:', errors); console.error('Console:', consoleErrors); } catch (e) { /* noop */ }
  process.exitCode = 1;
} finally {
  try { if (cdp) cdp.ws.close(); } catch (e) { /* noop */ }
  try { chrome.kill(); } catch (e) { /* noop */ }
  await sleep(500);
  try { rmSync(profileDir, { recursive: true, force: true }); } catch (e) { /* Windows may still hold a lock */ }
}
