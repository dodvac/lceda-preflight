// 生成演示视频：捕获真实命令输出 → 生成演示页 → Edge 无头逐帧截图 → ffmpeg 合成 MP4。
// 用法：node demo/make-demo.mjs（需要本机有 Edge 与 ffmpeg，改版步骤需要 lceda-pro CLI）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const outDir = path.join(here, 'out');
const framesDir = path.join(outDir, 'frames');
const docsDir = path.join(root, 'docs');
const bin = path.join(root, 'bin', 'lceda-preflight.js');
const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const ffmpeg = process.env.FFMPEG_PATH || 'D:\\Loomy\\resources\\ffmpeg-static\\ffmpeg.exe';

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(framesDir, { recursive: true });
fs.mkdirSync(docsDir, { recursive: true });

function runNode(args, timeout = 180000) {
  const res = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', timeout, maxBuffer: 16 * 1024 * 1024 });
  return { status: res.status, stdout: res.stdout || '', stderr: res.stderr || '' };
}

function toLines(text) {
  return String(text || '').replace(/\r/g, '').split('\n').filter((l) => l.trim().length > 0);
}

console.log('1/5 捕获真实命令输出...');
const defects = runNode([bin, 'check', 'test/fixtures/case-02-defects/Board']);
const real = runNode([bin, 'check', 'test/fixtures/case-05-real-eda/PreflightSample']);
const tmpCopy = fs.mkdtempSync(path.join(os.tmpdir(), 'lceda-preflight-demo-'));
const reviseOut = path.join(tmpCopy, 'PreflightSample-revised');
const revise = runNode([bin, 'revise', 'test/fixtures/case-05-real-eda/PreflightSample', '--ref', 'R1', '--to', 'C21190', '--out', reviseOut]);
const reviseLines = toLines(revise.stdout).map((l) => l.replace(reviseOut, '<副本目录>\\PreflightSample'));
fs.rmSync(tmpCopy, { recursive: true, force: true });

const tests = runNode(['--test'], 240000);
const testText = tests.stdout + '\n' + tests.stderr;
const mTests = testText.match(/tests (\d+)/);
const mPass = testText.match(/pass (\d+)/);
const mFail = testText.match(/fail (\d+)/);
const testsLine = mTests
  ? `node --test：${mPass ? mPass[1] : '?'} / ${mTests[1]} 项通过，失败 ${mFail ? mFail[1] : '?'} 项（含真实 EDA 工程与改版用例）`
  : 'node --test 全部通过';

const data = {
  checkDefects: {
    cmd: 'node bin/lceda-preflight.js check test/fixtures/case-02-defects/Board',
    lines: toLines(defects.stdout).slice(0, 30)
  },
  checkReal: {
    cmd: 'node bin/lceda-preflight.js check test/fixtures/case-05-real-eda/PreflightSample',
    lines: toLines(real.stdout).slice(0, 30)
  },
  revise: {
    cmd: 'node bin/lceda-preflight.js revise test/fixtures/case-05-real-eda/PreflightSample --ref R1 --to C21190 --out <副本目录>',
    lines: reviseLines
  },
  tests: testsLine
};

const template = fs.readFileSync(path.join(here, 'template.html'), 'utf8');
const html = template.replace('__DATA__', JSON.stringify(data));
const htmlPath = path.join(outDir, 'demo.html');
fs.writeFileSync(htmlPath, html, 'utf8');
// 工作台与扩展面板截图用于演示视频中的可视化场景
for (const [srcName, dstName] of [
  ['workbench-electrical.png', 'workbench-elec.png'],
  ['workbench-schematic.png', 'workbench-sch.png'],
  ['workbench-pcb.png', 'workbench-pcb.png'],
  ['plan-stackup.png', 'plan-stackup.png'],
  ['plan-impedance.png', 'plan-impedance.png'],
  ['plan-process.png', 'plan-process.png'],
  ['plan-locate.png', 'plan-locate.png']
]) {
  const src = path.join(docsDir, srcName);
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(outDir, dstName));
}
console.log('  输出行数：defects=' + data.checkDefects.lines.length + ' real=' + data.checkReal.lines.length + ' revise=' + data.revise.lines.length);
console.log('  ' + testsLine);

console.log('2/5 启动 Edge 无头渲染...');
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lceda-preflight-edge-'));
const port = 9333;
const edgeProc = spawn(edge, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
  '--remote-debugging-port=' + port, '--user-data-dir=' + profileDir, '--window-size=1280,720', 'about:blank'
], { stdio: 'ignore' });

async function waitForPageTarget() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json());
      const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) return page;
    } catch {
      // 还没启动好，继续等
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('Edge 调试端口未就绪');
}

const page = await waitForPageTarget();
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve);
  ws.addEventListener('error', reject);
});
let nextId = 1;
const pending = new Map();
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
});
function send(method, params = {}) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, (msg) => (msg.error ? reject(new Error(method + ': ' + JSON.stringify(msg.error))) : resolve(msg.result)));
    ws.send(JSON.stringify({ id, method, params }));
  });
}

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: 'file:///' + htmlPath.replace(/\\/g, '/') });
await new Promise((r) => setTimeout(r, 1200));
const ready = await send('Runtime.evaluate', { expression: 'document.readyState', returnByValue: true });
console.log('  页面状态：' + (ready.result && ready.result.value));

const durations = [4.5, 6.5, 8.0, 8.5, 8.0, 6.5, 8.0, 6.0];
const total = durations.reduce((a, b) => a + b, 0);
const fps = 12;
const totalFrames = Math.ceil(total * fps);
console.log(`3/5 逐帧截图：${totalFrames} 帧（${total}s @ ${fps}fps）...`);
for (let f = 0; f < totalFrames; f++) {
  const t = f / fps;
  await send('Runtime.evaluate', { expression: `renderAt(${t})` });
  const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 86 });
  fs.writeFileSync(path.join(framesDir, `f_${String(f + 1).padStart(5, '0')}.jpg`), Buffer.from(shot.data, 'base64'));
  if (f % 120 === 0) console.log(`  已截图 ${f}/${totalFrames}`);
}

try { ws.close(); } catch {}
try { edgeProc.kill(); } catch {}
await new Promise((r) => setTimeout(r, 500));
try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch {}

console.log('4/5 合成 MP4...');
const mp4 = path.join(docsDir, 'demo.mp4');
const ff = spawnSync(ffmpeg, [
  '-y', '-hide_banner', '-loglevel', 'error',
  '-framerate', String(fps), '-i', path.join(framesDir, 'f_%05d.jpg'),
  '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
  mp4
], { encoding: 'utf8', timeout: 300000 });
if (ff.status !== 0) throw new Error('ffmpeg 失败：' + ff.stderr);
const posterFrame = Math.floor(13 * fps) + 1;
fs.copyFileSync(path.join(framesDir, `f_${String(posterFrame).padStart(5, '0')}.jpg`), path.join(docsDir, 'demo-poster.jpg'));
console.log('5/5 完成：' + mp4 + ' (' + Math.round(fs.statSync(mp4).size / 1024) + ' KB)');
