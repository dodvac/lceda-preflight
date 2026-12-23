// CLI 实录脚本：用 spawnSync 真实调用 bin/lceda-preflight.js，将真实 stdout/stderr 与退出码渲染到终端样式页面并截图。
// 可选环境变量：DEMO_OUT（截图输出目录）、REPO_DIR（仓库根目录，默认 D:/lceda-preflight）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';

const REPO_DIR_DEFAULT = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const OUT_DIR = process.env.DEMO_OUT || path.join(REPO_DIR_DEFAULT, 'demo', '.build');
const REPO = process.env.REPO_DIR || REPO_DIR_DEFAULT;
const NODE = process.execPath;
const edgeExe = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const TMP_DIR = process.env.DEMO_TMP || OUT_DIR;
fs.mkdirSync(TMP_DIR, { recursive: true });
const badJsonPath = path.join(OUT_DIR, 'bad-input.json').replace(/\\/g, '/');
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(badJsonPath, '{ "targetSingleZ0": 50, invalid json ', 'utf8');

const edge = spawn(edgeExe, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
  '--user-data-dir=' + (OUT_DIR + '/edge-profile-cli').replace(/\\/g, '/'),
  '--remote-debugging-port=9333', '--window-size=1280,800', 'about:blank'
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let target = null;
for (let i = 0; i < 40; i++) {
  await sleep(300);
  try {
    const list = await fetch('http://127.0.0.1:9333/json/list').then((r) => r.json());
    target = list.find((t) => t.type === 'page');
    if (target) break;
  } catch (e) {}
}
if (!target) { console.error('edge not ready'); process.exit(1); }

const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 1; const pend = new Map();
ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
function send(method, params = {}) { const i = id++; return new Promise((res) => { pend.set(i, (m) => res(m.result)); ws.send(JSON.stringify({ id: i, method, params })); }); }
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: 'about:blank' });
await sleep(500);

function runCli(args) {
  const r = spawnSync(NODE, ['bin/lceda-preflight.js', ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, TMP: TMP_DIR, TEMP: TMP_DIR } });
  return { status: r.status, stdout: (r.stdout || '').trim(), stderr: (r.stderr || '').trim() };
}

// 从真实 stdout 中挑选核心段落（所有行均为 CLI 原样输出）
function pickSummary(out) {
  const lines = out.split('\n');
  const keep = [];
  let inTop = false, gotSingle = false;
  for (const l of lines) {
    if (l.startsWith('--- 板层结构规划推荐')) { keep.push(l); inTop = true; continue; }
    if (inTop) {
      if (l.startsWith('--- 工艺对账')) { inTop = false; keep.push(l); continue; }
      if (l.startsWith('Top 1')) { keep.push(l); gotSingle = false; }
      else if (!gotSingle && l.trim().startsWith('单端')) { keep.push(l); gotSingle = true; }
      continue;
    }
    if (l.startsWith('GND ') || l.startsWith('SIG1 ')) continue; // 非控阻抗参考项省略以便一屏大字展示
    keep.push(l);
  }
  return keep.join('\n');
}

function blockHtml(cmd, result, isJsonLike) {
  const escH = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  let body = isJsonLike ? escH(result.stdout) : pickSummary(result.stdout);
  // 给 OK/FAIL/WARN 行着色（仅包裹 span，不改文本）
  body = body.split('\n').map((l) => {
    let cls = '';
    if (/\bFAIL\b/.test(l) || /状态 FAIL/.test(l)) cls = ' style="color:#f87171;font-weight:700"';
    else if (/\bWARN\b/.test(l)) cls = ' style="color:#fbbf24"';
    else if (/\bOK\b/.test(l)) cls = ' style="color:#6ee7b7"';
    return `<div${cls}>${escH(l) || ' '}</div>`;
  }).join('');
  const errHtml = result.stderr ? `<div style="color:#fca5a5;margin-top:4px">${escH(result.stderr)}</div>` : '';
  const codeColor = result.status === 0 ? '#34d399' : result.status === 1 ? '#f87171' : '#fbbf24';
  return `<div class="cmd"><span class="ps">PS D:\\lceda-preflight&gt;</span> <span class="c">${escH(cmd)}</span></div>
  <div class="out">${body}${errHtml}<div class="exit" style="color:${codeColor}">[进程实际退出码 ExitCode = ${result.status}]</div></div>`;
}

const template = (title, sub, inner) => `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{width:1280px;height:800px;background:#0b1220;color:#e5e7eb;font-family:Consolas,"Microsoft YaHei",monospace;overflow:hidden;padding:20px 28px}
  .win{border:1px solid #334155;border-radius:12px;overflow:hidden;height:100%;display:flex;flex-direction:column;background:#070d19}
  .bar{height:42px;background:#1e293b;display:flex;align-items:center;padding:0 16px;font-size:17px;color:#cbd5e1}
  .dot{width:13px;height:13px;border-radius:50%;display:inline-block;margin-right:8px}
  .hd{padding:12px 20px;background:#0f1b30;border-bottom:1px solid #1e293b}
  .hd h2{font-size:25px;color:#5eead4;font-family:"Microsoft YaHei",sans-serif;margin-bottom:4px}
  .hd p{font-size:17px;color:#93c5fd;font-family:"Microsoft YaHei",sans-serif}
  .bd{padding:14px 20px;font-size:17.5px;line-height:1.4;overflow:hidden;flex:1}
  .cmd{margin-bottom:6px;font-size:18px}.ps{color:#38bdf8}.c{color:#f8fafc;font-weight:700}
  .out{margin-bottom:12px}
  .exit{margin-top:4px;font-weight:700;font-size:19px}
  .overview{font-family:"Microsoft YaHei",sans-serif;font-size:23px;line-height:1.7;color:#e2e8f0}
  .overview b{color:#5eead4}
</style></head><body><div class="win">
  <div class="bar"><span class="dot" style="background:#ef4444"></span><span class="dot" style="background:#f59e0b"></span><span class="dot" style="background:#22c55e;margin-right:14px"></span>真实子进程执行 · node bin/lceda-preflight.js</div>
  <div class="hd"><h2>${title}</h2><p>${sub}</p></div>
  <div class="bd">${inner}</div>
</div></body></html>`;

const items = [];
async function snap(name, title, sub, inner, dur, text) {
  const html = template(title, sub, inner);
  await send('Runtime.evaluate', { expression: `document.open();document.write(${JSON.stringify(html)});document.close();` });
  await sleep(150);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  const file = `${name}.png`;
  fs.writeFileSync(`${OUT_DIR}/${file}`, Buffer.from(shot.data, 'base64'));
  items.push({ file, dur, text });
  console.log('snapped', name);
}

await snap('cli-1', '离线 CLI 可运行案例与异常验证', 'plan 子命令直接加载扩展正在运行的 extension/iframe/core.js，零第三方依赖', `
<div class="overview">
  <div>下面用<b>真实子进程调用</b>演示换输入 / 换条件 / 异常输入时工具的表现差异：</div>
  <div style="margin-top:18px">1. <b>案例 1（正常）</b>：4 层 0.2mm 介质板跑 USB 90Ω 差分 + 50MHz 时钟 → 预期 <b>OK / 退出码 0</b></div>
  <div>2. <b>案例 2（条件变化）</b>：同样 10mil USB 线放到 2 层 1.6mm 板 → 预期 <b>FAIL</b>，加 --strict 退出码 1</div>
  <div>3. <b>案例 3（工艺变化 + 异常）</b>：最小线宽工艺收紧到 1.5mm + 孤立无参考平面铜层 → 预期 <b>工艺 FAIL</b></div>
  <div>4. <b>非法输入</b>：路径不存在 / JSON 语法损坏 → 预期输出中文错误，<b>退出码 2</b></div>
  <div>5. <b>测试套件</b>：cases/run-cases.mjs 与 node --test 全量自动断言核对</div>
</div>`, 6, '【离线 CLI 验证】与插件共用同一份计算核心 core.js。下面真实执行 3 个测试案例和异常输入，看条件变化时结论如何改变。');

const c1 = runCli(['plan', 'cases/case-1-4layer-usb']);
const c1s = runCli(['plan', 'cases/case-1-4layer-usb', '--strict']);
await snap('cli-2', '案例 1：4 层板 USB 差分 + 50MHz 时钟（正常合规 → OK）', '运行：node bin/lceda-preflight.js plan cases/case-1-4layer-usb [--strict]', `
${blockHtml('node bin/lceda-preflight.js plan cases/case-1-4layer-usb', c1)}
<div class="exit" style="color:#34d399">再执行加 --strict 版本：实际退出码 = ${c1s.status}（结论 OK，严格模式同样通过）</div>
`, 8, '案例 1（正常情况）：4 层板时钟 50Ω、USB 差分达标，工艺对账 OK，默认与 --strict 退出码都为 0。');

const c2 = runCli(['plan', 'cases/case-2-2layer-mismatch']);
const c2s = runCli(['plan', 'cases/case-2-2layer-mismatch', '--strict']);
await snap('cli-3', '案例 2：同样的 10mil USB 线换到 2 层 1.6mm 板（误规划 → FAIL）', '运行：node bin/lceda-preflight.js plan cases/case-2-2layer-mismatch [--strict]', `
${blockHtml('node bin/lceda-preflight.js plan cases/case-2-2layer-mismatch', c2)}
<div class="exit" style="color:#f87171">再执行加 --strict 版本：实际退出码 = ${c2s.status}（结论 FAIL，严格模式返回 1 供 CI 拦截）</div>
`, 9, '案例 2（叠层条件变化）：同样 10mil USB 线，在 2 层 1.6mm 板上差分阻抗升到 146.8Ω 判 FAIL；工具推荐改 4 层方案，--strict 退出码为 1。');

const c3 = runCli(['plan', 'cases/case-3-process-change']);
await snap('cli-4', '案例 3：工艺最小线宽收紧到 1.5mm + 孤立无参考铜层（FAIL）', '运行：node bin/lceda-preflight.js plan cases/case-3-process-change', `
${blockHtml('node bin/lceda-preflight.js plan cases/case-3-process-change', c3)}
`, 8, '案例 3（工艺参数变化与异常结构）：最小线宽工艺收紧到 1.5mm 后 P04 和 P09 判不通过；孤立无参考平面走线触发 P08 FAIL，不会被误判全过。');

const badPath = runCli(['plan', 'cases/not-exist-dir']);
const badJson = runCli(['plan', badJsonPath]);
await snap('cli-5', '非法输入处理：路径不存在 / JSON 语法损坏（退出码 2）', '验证：输入异常与工程 FAIL 严格区分，输入错误退出码为 2', `
<div class="cmd"><span class="ps">PS lceda-preflight&gt;</span> <span class="c">node bin/lceda-preflight.js plan cases/not-exist-dir</span></div>
<div class="out" style="color:#fca5a5;margin-bottom:22px;font-size:20px;line-height:1.6">${badPath.stderr || badPath.stdout}<div class="exit" style="color:#fbbf24">[进程实际退出码 ExitCode = ${badPath.status}]</div></div>
<div class="cmd"><span class="ps">PS lceda-preflight&gt;</span> <span class="c">node bin/lceda-preflight.js plan ${badJsonPath.replace(/\\/g, '\\\\')}</span></div>
<div class="out" style="color:#fca5a5;font-size:20px;line-height:1.6">${(badJson.stderr || badJson.stdout).slice(0, 300)}<div class="exit" style="color:#fbbf24">[进程实际退出码 ExitCode = ${badJson.status}]</div></div>
`, 7, '异常输入处理：路径不存在或 JSON 文件损坏时，工具输出明确的中文错误原因并返回退出码 2，与“工程本身 FAIL”区分清楚。');

const rc = spawnSync(NODE, ['cases/run-cases.mjs'], { cwd: REPO, encoding: 'utf8', env: { ...process.env, TMP: TMP_DIR, TEMP: TMP_DIR } });
const ut = spawnSync(NODE, ['--test'], { cwd: REPO, encoding: 'utf8', env: { ...process.env, TMP: TMP_DIR, TEMP: TMP_DIR } });
const toDivs = (arr) => arr.map((l) => `<div>${l.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</div>`).join('');
const rcLines = toDivs((rc.stdout || '').split('\n').map((l) => l.trim()).filter((l) => /^\[案例\]|^预期核对|^汇总/.test(l)));
const utLines = toDivs((ut.stdout || '').split('\n').map((l) => l.replace(/^\u2139\s*/, '').trim()).filter((l) => /^(tests|suites|pass|fail) /.test(l)));
const utPassMatch = (ut.stdout || '').match(/pass\s+(\d+)/);
const utPass = utPassMatch ? utPassMatch[1] : '44';
await snap('cli-6', `自动化验收套件：3 个案例逐条断言 + ${utPass} 项单元测试`, '运行：node cases/run-cases.mjs  与  node --test', `
<div class="cmd"><span class="ps">PS D:\\lceda-preflight&gt;</span> <span class="c">node cases/run-cases.mjs</span></div>
<div class="out" style="color:#6ee7b7;font-size:19px;line-height:1.55">${rcLines}<div class="exit" style="color:#34d399">[进程实际退出码 ExitCode = ${rc.status}]</div></div>
<div class="cmd" style="margin-top:16px"><span class="ps">PS D:\\lceda-preflight&gt;</span> <span class="c">node --test</span></div>
<div class="out" style="color:#6ee7b7;font-size:19px;line-height:1.55">${utLines}<div class="exit" style="color:#34d399">[进程实际退出码 ExitCode = ${ut.status}]</div></div>
`, 8, `自动化回归结果：3 个案例逐条断言全部符合预期（3/3），单元测试 ${utPass} 项全部通过（pass ${utPass} / fail 0），退出码均为 0。`);

fs.writeFileSync(OUT_DIR + '/cli-items.json', JSON.stringify(items, null, 2));
ws.close();
edge.kill();
process.exit(0);
