// 将 demo/cards/*.html 渲染为 1280×800 卡片 PNG（无头 Edge + CDP），供 assemble-video.mjs 合成 v1.5.0 演示视频。
// 输出目录：demo/.build/cards/（已被 .gitignore 忽略）；同时将片头卡导出为 docs/demo-cover.png 封面。
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO_ROOT = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const BUILD = process.env.DEMO_OUT || path.join(REPO_ROOT, 'demo', '.build');
const OUT = path.join(BUILD, 'cards');
fs.mkdirSync(OUT, { recursive: true });
const edgeExe = process.env.EDGE_EXE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const edge = spawn(edgeExe, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
  '--allow-file-access-from-files',
  '--user-data-dir=' + path.join(BUILD, 'edge-profile-cards').replace(/\\/g, '/'),
  '--remote-debugging-port=9341', '--window-size=1280,800', 'about:blank',
], { stdio: 'ignore' });

let target = null;
for (let i = 0; i < 50; i++) {
  await sleep(250);
  try {
    const list = await fetch('http://127.0.0.1:9341/json/list').then((r) => r.json());
    target = list.find((t) => t.type === 'page');
    if (target) break;
  } catch {}
}
if (!target) { edge.kill(); console.error('Edge headless 未就绪'); process.exit(1); }

const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 1;
const pend = new Map();
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
});
function send(method, params = {}) {
  const i = id++;
  return new Promise((res, rej) => {
    pend.set(i, (m) => (m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result)));
    ws.send(JSON.stringify({ id: i, method, params }));
  });
}
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });

async function renderHtml(htmlPath, outPng, beforeEval) {
  await send('Page.navigate', { url: pathToFileURL(htmlPath).href });
  for (let i = 0; i < 30; i++) {
    await sleep(100);
    const r = await send('Runtime.evaluate', { expression: 'document.readyState', returnByValue: true });
    if (r?.result?.value === 'complete') break;
  }
  if (beforeEval) await send('Runtime.evaluate', { expression: beforeEval, returnByValue: true });
  await send('Runtime.evaluate', { expression: 'document.fonts ? document.fonts.ready.then(()=>true) : true', awaitPromise: true, returnByValue: true });
  await sleep(150);
  // 检查 1280×800 画布无纵向溢出，防止卡片底边裁切
  const dim = await send('Runtime.evaluate', {
    expression: 'JSON.stringify({sw:document.documentElement.scrollWidth,sh:document.documentElement.scrollHeight,bw:document.body.scrollWidth,bh:document.body.scrollHeight})',
    returnByValue: true,
  });
  const d = JSON.parse(dim.result.value);
  if (d.sh > 800 || d.bh > 800) {
    console.warn('WARN 卡片高度超出 800：', path.basename(htmlPath), d);
  }
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(outPng, Buffer.from(shot.data, 'base64'));
  console.log('rendered card:', path.basename(outPng), 'scrollH=', d.sh);
}

const cardsDir = path.join(REPO_ROOT, 'demo', 'cards');
const single = [
  ['card-intro', 'card-intro.png', 7.5, '片头', '片头展示版本 v1.5.0、赛道选题与完整参赛话题 #嘉立创EDA AI生态热身赛。'],
  ['card-direction', 'card-direction.png', 9, '片头', '官方参考方向对齐与对比：不重复造 DRC，补齐画线前规划与参考平面几何检查。'],
  ['card-scenario', 'card-scenario.png', 10.5, '场景痛点', '目标用户与三大痛点：2层/4层拿不准、手填规则与误判、跨分割断回流DRC不报。'],
];
const items = [];
for (const [base, file, dur, chapter, note] of single) {
  const outPng = path.join(OUT, file);
  await renderHtml(path.join(cardsDir, `${base}.html`), outPng);
  items.push({ file: outPng, dur, chapter, title: base, caption: note });
}

// card-goals.html 内含 #page1 与 #page2 两个立项目标页
const goalsHtml = path.join(cardsDir, 'card-goals.html');
await send('Page.navigate', { url: pathToFileURL(goalsHtml).href });
await sleep(500);
for (const [pageId, outName, dur] of [['page1', 'card-goals-1.png', 11.5], ['page2', 'card-goals-2.png', 12]]) {
  await send('Runtime.evaluate', {
    expression: `document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));document.getElementById('${pageId}').classList.add('active');true`,
    returnByValue: true,
  });
  await sleep(180);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  const outPng = path.join(OUT, outName);
  fs.writeFileSync(outPng, Buffer.from(shot.data, 'base64'));
  console.log('rendered card:', outName);
  items.push({ file: outPng, dur, chapter: '目标对照', title: outName, caption: `立项目标对照 ${outName}` });
}

for (const [base, file, dur, chapter, note] of [
  ['card-limits', 'card-limits.png', 11, '目标对照', '诚实列出 8 项现有限制与工程边界：公式近似、介质估算、差分 API 限制、商业付费云端大模型 API 未实测等。'],
  ['card-repro', 'card-repro.png', 11, '目标对照', '给出安装步骤、CLI 复现命令、在线观看链接与完整参赛话题 #嘉立创EDA AI生态热身赛。'],
]) {
  const outPng = path.join(OUT, file);
  await renderHtml(path.join(cardsDir, `${base}.html`), outPng);
  items.push({ file: outPng, dur, chapter, title: base, caption: note });
}

// 片头卡同时导出为仓库 docs/demo-cover.png 封面
fs.copyFileSync(path.join(OUT, 'card-intro.png'), path.join(REPO_ROOT, 'docs', 'demo-cover.png'));
fs.writeFileSync(path.join(BUILD, 'cards-items.json'), JSON.stringify(items, null, 2), 'utf8');

ws.close();
edge.kill();
process.exit(0);
