// 将 demo/cards/*.html 渲染为统一 1280×800 卡片 PNG（无头 Edge + CDP），供 assemble-video.mjs 合成演示视频。
// 可选环境变量：DEMO_OUT（输出目录，默认 demo/.build）
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const OUT = process.env.DEMO_OUT || path.join(REPO_ROOT, 'demo', '.build');
fs.mkdirSync(OUT, { recursive: true });
const edgeExe = process.env.EDGE_EXE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const edge = spawn(edgeExe, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
  '--user-data-dir=' + path.join(OUT, 'edge-profile-cards').replace(/\\/g, '/'),
  '--remote-debugging-port=9334', '--window-size=1280,800', 'about:blank'
], { stdio: 'ignore' });

let target = null;
for (let i = 0; i < 40; i++) {
  await sleep(300);
  try {
    const list = await fetch('http://127.0.0.1:9334/json/list').then((r) => r.json());
    target = list.find((t) => t.type === 'page');
    if (target) break;
  } catch (e) {}
}
if (!target) { console.error('edge not ready'); edge.kill(); process.exit(1); }

const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 1; const pend = new Map();
ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
function send(method, params = {}) { const i = id++; return new Promise((res) => { pend.set(i, (m) => res(m.result)); ws.send(JSON.stringify({ id: i, method, params })); }); }
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });

const names = ['card-intro', 'card-direction', 'card-scenario', 'card-goals', 'card-limits', 'card-repro'];
for (const name of names) {
  const html = fs.readFileSync(path.join(REPO_ROOT, 'demo', 'cards', `${name}.html`), 'utf8');
  await send('Runtime.evaluate', { expression: `document.open();document.write(${JSON.stringify(html)});document.close();` });
  await sleep(300);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(shot.data, 'base64'));
  console.log('rendered card:', name);
}
ws.close();
edge.kill();
process.exit(0);
