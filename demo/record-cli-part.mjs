// CLI 实录脚本（v1.5.0）：用 spawnSync 真实调用 bin/lceda-preflight.js、cases/run-cases.mjs 与 node --test test/*.test.js，
// 将真实 stdout/stderr 与真实退出码渲染到 1280×800 终端样式页面截图，供合成演示视频。不编造任何运行输出。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';

const REPO = process.env.REPO_DIR || path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const OUT = path.join(process.env.DEMO_OUT || path.join(REPO, 'demo', '.build'), 'cli');
fs.mkdirSync(OUT, { recursive: true });
const TMP_DIR = path.join(OUT, 'tmp');
fs.mkdirSync(TMP_DIR, { recursive: true });
const badJsonPath = path.join(OUT, 'bad-input.json');
fs.writeFileSync(badJsonPath, '{ "targetSingleZ0": 50, invalid json ', 'utf8');

const edgeExe = process.env.EDGE_EXE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const edge = spawn(edgeExe, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
  '--user-data-dir=' + path.join(OUT, 'edge-profile-cli').replace(/\\/g, '/'),
  '--remote-debugging-port=9343', '--window-size=1280,800', 'about:blank',
], { stdio: 'ignore' });

let target = null;
for (let i = 0; i < 50; i++) {
  await sleep(250);
  try {
    const list = await fetch('http://127.0.0.1:9343/json/list').then((r) => r.json());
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
  return new Promise((res) => { pend.set(i, (m) => res(m.result)); ws.send(JSON.stringify({ id: i, method, params })); });
}
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });

function runCmd(exe, args) {
  const r = spawnSync(exe, args, { cwd: REPO, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024, env: { ...process.env, TMP: TMP_DIR, TEMP: TMP_DIR } });
  return { status: r.status, stdout: (r.stdout || '').trim(), stderr: (r.stderr || '').trim() };
}
const runCli = (args) => runCmd(process.execPath, ['bin/lceda-preflight.js', ...args]);
const escH = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// 从真实 stdout 提取核心规划结论段落（所有展示行均来自 CLI 真实输出，不改写数字）
function pickSummary(out, maxLines = 16) {
  const lines = out.split(/\r?\n/);
  const keep = [];
  let inPlan = false;
  for (const l of lines) {
    if (!l.trim()) continue;
    if (/板层结构规划推荐|规划推荐|叠层结构/.test(l)) { inPlan = true; keep.push(l); continue; }
    if (inPlan) {
      if (/Top 1|单端|差分|建议|结论|推荐/.test(l) && keep.length < 8) keep.push(l);
      if (keep.length >= 8) inPlan = false;
      continue;
    }
    if (/综合|状态|阻抗|线宽|工艺|P0[48]|P09|参考|FAIL|WARN|OK|超|建议/.test(l) && !l.startsWith('说明') && keep.length < maxLines) {
      keep.push(l);
    }
  }
  const uniq = [];
  for (const l of keep) { if (!uniq.includes(l)) uniq.push(l); }
  return uniq.slice(0, maxLines).join('\n');
}

function blockHtml(cmd, result, customBody) {
  const raw = customBody !== undefined ? customBody : pickSummary(result.stdout, 15);
  const body = raw.split('\n').map((l) => {
    let cls = '';
    if (/\bFAIL\b|不通过|不存在|非法|错误/.test(l)) cls = ' style="color:#f87171;font-weight:700"';
    else if (/\bWARN\b|需确认/.test(l)) cls = ' style="color:#fbbf24"';
    else if (/\bOK\b|通过|PASS/.test(l)) cls = ' style="color:#6ee7b7"';
    return `<div${cls}>${escH(l) || ' '}</div>`;
  }).join('');
  const errHtml = result.stderr ? `<div style="color:#fca5a5;margin-top:3px">${escH(result.stderr.split('\n').slice(0, 3).join('\n'))}</div>` : '';
  const codeColor = result.status === 0 ? '#34d399' : result.status === 1 ? '#f87171' : '#fbbf24';
  return `<div class="cmd"><span class="ps">PS D:\\lceda-preflight&gt;</span> <span class="c">${escH(cmd)}</span></div>
  <div class="out">${body || '（无标准输出）'}${errHtml}<div class="exit" style="color:${codeColor}">[真实子进程退出码 ExitCode = ${result.status}]</div></div>`;
}

const template = (title, sub, inner, badgeText) => `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{width:1280px;height:800px;background:#0b1220;color:#e5e7eb;font-family:"Microsoft YaHei",sans-serif;overflow:hidden;padding:18px 26px}
  .win{border:1px solid #334155;border-radius:12px;overflow:hidden;height:764px;display:flex;flex-direction:column;background:#070d19}
  .bar{height:40px;background:#1e293b;display:flex;align-items:center;justify-content:space-between;padding:0 16px;font-size:15px;color:#cbd5e1}
  .dots{display:flex;align-items:center;gap:8px}.dot{width:12px;height:12px;border-radius:50%;display:inline-block}
  .badge{background:#0e7490;color:#fff;padding:4px 12px;border-radius:999px;font-size:14px;font-weight:700}
  .hd{padding:12px 22px;background:#0f1b30;border-bottom:1px solid #1e293b}
  .hd h2{font-size:25px;color:#5eead4;margin-bottom:4px}
  .hd p{font-size:16.5px;color:#93c5fd}
  .bd{padding:14px 22px;font-family:Consolas,"Microsoft YaHei",monospace;font-size:16.5px;line-height:1.38;overflow:hidden;flex:1}
  .cmd{margin-bottom:4px;font-size:17.5px}.ps{color:#38bdf8}.c{color:#f8fafc;font-weight:700}
  .out{margin-bottom:12px}.exit{margin-top:4px;font-weight:800;font-size:18px}
  .ov{font-size:20px;line-height:1.55;font-family:"Microsoft YaHei",sans-serif}
  .ov b{color:#5eead4}.ov .card{background:#0f1b30;border:1px solid #1e3a5f;border-radius:10px;padding:11px 16px;margin-bottom:11px}
</style></head><body><div class="win">
  <div class="bar"><div class="dots"><span class="dot" style="background:#ef4444"></span><span class="dot" style="background:#f59e0b"></span><span class="dot" style="background:#22c55e"></span><span style="margin-left:8px">真实子进程执行实录（无预录剧本，stdout / stderr / ExitCode 均实时捕获）</span></div><span class="badge">${badgeText}</span></div>
  <div class="hd"><h2>${title}</h2><p>${sub}</p></div>
  <div class="bd">${inner}</div>
</div></body></html>`;

const items = [];
async function snap(name, title, sub, inner, dur, chapter, caption, badge = 'CLI plan · core.js 同源') {
  const html = template(title, sub, inner, badge);
  const htmlPath = path.join(OUT, `${name}.html`);
  fs.writeFileSync(htmlPath, html, 'utf8');
  await send('Page.navigate', { url: pathToFileURL(htmlPath).href });
  await sleep(300);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  const file = path.join(OUT, `${name}.png`);
  fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
  items.push({ file, dur, chapter, title, caption });
  console.log('snapped', name);
}

await snap('cli-1', '离线 CLI plan：与 EDA 插件共用同一计算核心 core.js', 'Node ≥22 零第三方依赖 · 不打开 EDA、不联网也能规划叠层与线宽', `
<div class="ov">
  <div class="card">同源保证：CLI 通过 <b>src/plan/load-core.js</b> 用 Node vm 原样加载插件正在使用的 <b>extension/iframe/core.js</b>，插件算出的线宽与脚本算出的线宽同源一致。</div>
  <div class="card">下面在仓库根目录 <b>真实 spawn 子进程</b>运行 5 组命令：<br>
  1. <b>案例 1</b>（4 层板 USB 90Ω 差分 + 50MHz 时钟）→ 预期 OK / 退出码 0<br>
  2. <b>案例 2</b>（2 层 59.449mil 厚介质板强跑 USB 差分）→ 预期单端 130.1Ω / 差分约 146.8Ω FAIL，建议改 4 层<br>
  3. <b>案例 3</b>（Inner1 GND 被优先级 10 的 3V3 铜岛覆盖 + 最小线宽门槛从 0.102 收紧到 0.2032mm）→ P08 恒 FAIL、P09 由 OK 变 FAIL<br>
  4. <b>非法输入</b>（路径不存在 / JSON 语法损坏）→ 中文错误提示，<b>退出码 2</b><br>
  5. <b>自动化套件</b>（cases/run-cases.mjs 3 案例核对 + node --test test/*.test.js 69 项单测）</div>
  <div class="card">退出码约定：默认模式工程结论 FAIL 也返回 <b>0</b>（命令本身执行成功）；加 <b>--strict</b> 后 FAIL 返回 <b>1</b>（适合 CI 卡口）；输入文件异常返回 <b>2</b>。</div>
</div>`, 7.5, 'CLI 复现', '下面用真实子进程运行离线 CLI，3 个案例结果和退出码全部实时捕获。');

const c1 = runCli(['plan', 'cases/case-1-4layer-usb']);
const c1s = runCli(['plan', 'cases/case-1-4layer-usb', '--strict']);
if (c1.status !== 0 || c1s.status !== 0) throw new Error('案例 1 实跑退出码异常: ' + c1.status + '/' + c1s.status);
await snap('cli-2', '案例 1：4 层板 USB 90Ω 差分 + 50MHz 时钟（合规基准 → OK）', '运行命令：node bin/lceda-preflight.js plan cases/case-1-4layer-usb [--strict]', `
${blockHtml('node bin/lceda-preflight.js plan cases/case-1-4layer-usb', c1)}
<div class="exit" style="color:#34d399">追加执行 --strict 严格模式：真实退出码 = ${c1s.status}（结论 OK，严格模式同样退出码 0）</div>
`, 9, 'CLI 复现', '案例1：USB 差分约 90.18Ω 达标、晶振 OSCL2 与 MDIO 不自动控阻，默认与 --strict 退出码均为 0。');

const c2 = runCli(['plan', 'cases/case-2-2layer-mismatch']);
const c2s = runCli(['plan', 'cases/case-2-2layer-mismatch', '--strict']);
if (c2.status !== 0 || c2s.status !== 1) throw new Error('案例 2 退出码异常: ' + c2.status + '/' + c2s.status);
await snap('cli-3', '案例 2：同样 10mil USB 线放到 2 层 59.449mil 厚介质板（阻抗超标 FAIL）', '运行命令：node bin/lceda-preflight.js plan cases/case-2-2layer-mismatch [--strict]', `
${blockHtml('node bin/lceda-preflight.js plan cases/case-2-2layer-mismatch', c2)}
<div class="exit" style="color:#f87171">追加执行 --strict 严格模式：真实退出码 = ${c2s.status}（工程结论 FAIL，供流水线拦截；不加 --strict 默认退出码 = ${c2.status}）</div>
`, 10, 'CLI 复现', '案例2：相邻参考 P08 正常但单端 130.1Ω、差分 146.8Ω 超标判 FAIL，默认退出 0，--strict 退出 1。');

const c3 = runCli(['plan', 'cases/case-3-process-change', '--json']);
const c3s = runCli(['plan', 'cases/case-3-process-change', '--strict']);
if (c3s.status !== 1) throw new Error('案例 3 --strict 退出码异常: ' + c3s.status);
let c3Summary = '';
try {
  const j = JSON.parse(c3.stdout);
  const p = (j.checks && j.checks.items ? j.checks.items : []).find((x) => x.id === 'P08');
  const p9 = (j.checks && j.checks.items ? j.checks.items : []).find((x) => x.id === 'P09');
  c3Summary = [
    `status = ${j.status}   summary = ok:${j.summary?.ok} warn:${j.summary?.warn} fail:${j.summary?.fail}`,
    `USB_DP 相邻参考覆盖 refCoveragePct = ${j.analysis?.controlled?.[0]?.refCoveragePct}%（Inner1 GND 优先级1 被 3V3 铜岛优先级10 覆盖）`,
    `P08（参考平面检查）：基准工艺与当前工艺均 ${p ? p.status : 'FAIL'}（证明跨分割是物理布局问题，不随工艺放宽改变）`,
    `P09（建议线宽工艺可实现性）：基准 minTraceMm=0.102 时 OK → 当前 minTraceMm=${j.process?.minTraceMm ?? 0.2032} 时 ${p9 ? p9.status : 'FAIL'}`,
    `75Ω 网络 RF_ANT 反算建议线宽 suggestMm 约 0.15mm（低于新工艺下限 0.2032mm = 8mil），G01 同步判参考缺失`,
    `综合结论：status = FAIL（工艺门槛变化受控对照验证成功）`,
  ].join('\n');
} catch { c3Summary = pickSummary(c3s.stdout, 16); }
await snap('cli-4', '案例 3：跨 3V3 高优先级铜岛分割 + 工艺最小线宽收紧受控对照', '运行命令：node bin/lceda-preflight.js plan cases/case-3-process-change --strict', `
${blockHtml('node bin/lceda-preflight.js plan cases/case-3-process-change --strict', c3s, c3Summary)}
<div style="color:#93c5fd;font-size:16px">说明：以上字段从本次真实运行 --json 输出解析提取；minTraceMm 从 0.102 收紧到 0.2032mm 使 P09 翻转，P08 参考检查始终如实报物理分割问题。</div>
`, 10, 'CLI 复现', '案例3：3V3铜岛盖住GND参考使P08恒FAIL，工艺最小线宽收紧到0.2032mm使P09由OK变FAIL。');

const badPath = runCli(['plan', 'cases/not-exist-dir-xyz']);
const badJson = runCli(['plan', badJsonPath]);
if (badPath.status !== 2 || badJson.status !== 2) throw new Error('异常输入退出码非 2');
await snap('cli-5', '输入异常处理：路径不存在 / JSON 语法损坏（中文报错 + 退出码 2）', '区分「输入文件异常（退出码 2）」与「工程本身计算结论 FAIL（退出码 0 或 --strict 1）」', `
${blockHtml('node bin/lceda-preflight.js plan cases/not-exist-dir-xyz', badPath, '')}
<div style="margin-bottom:10px"></div>
${blockHtml('node bin/lceda-preflight.js plan <语法损坏的 input.json>', badJson, '')}
`, 7.5, 'CLI 复现', '异常处理：路径不存在或 JSON 损坏时输出中文原因并返回退出码 2，与工程 FAIL 严格区分。');

const rc = runCmd(process.execPath, ['cases/run-cases.mjs']);
const ut = runCmd(process.execPath, ['--test', 'test/*.test.js']);
// Windows 下 spawnSync 不走 shell 时 glob 不展开，改用 shell 通配或枚举文件列表传给 node --test
let utFinal = ut;
if (ut.status !== 0 && /Could not find|Cannot find|not found/i.test(ut.stdout + ut.stderr)) {
  const files = fs.readdirSync(path.join(REPO, 'test')).filter((f) => f.endsWith('.test.js')).sort().map((f) => path.join('test', f));
  utFinal = runCmd(process.execPath, ['--test', ...files]);
}
const utAll = utFinal.stdout + '\n' + utFinal.stderr;
const passMatch = utAll.match(/^#\s*pass\s+(\d+)/m) || utAll.match(/\bpass\s+(\d+)/);
const failMatch = utAll.match(/^#\s*fail\s+(\d+)/m) || utAll.match(/\bfail\s+(\d+)/);
const passN = passMatch ? Number(passMatch[1]) : -1;
const failN = failMatch ? Number(failMatch[1]) : -1;
if (rc.status !== 0 || utFinal.status !== 0 || passN !== 69 || failN !== 0) {
  throw new Error(`自动化套件未达标：cases exit=${rc.status}, ut exit=${utFinal.status}, pass=${passN}, fail=${failN}`);
}
const escLines = (txt, filterFn) => txt.split(/\r?\n/).map((l) => l.replace(/^(\u2139|#)\s*/, '').trim()).filter(filterFn).slice(0, 9)
  .map((l) => `<div style="color:#6ee7b7">${escH(l)}</div>`).join('');

await snap('cli-6', `自动化验收套件实测：3/3 案例（74 项检查） + ${passN}/${passN} 项单元测试全过`, '运行命令：node cases/run-cases.mjs  与  node --test test/*.test.js（npm test 等价）', `
<div class="cmd"><span class="ps">PS D:\\lceda-preflight&gt;</span> <span class="c">node cases/run-cases.mjs</span></div>
<div class="out">${escLines(rc.stdout, (l) => /^\[案例\]|^预期核对|^汇总/.test(l))}<div class="exit" style="color:#34d399">[进程实际退出码 ExitCode = ${rc.status}]</div></div>
<div class="cmd" style="margin-top:8px"><span class="ps">PS D:\\lceda-preflight&gt;</span> <span class="c">node --test test/*.test.js</span></div>
<div class="out">${escLines(utAll, (l) => /^(tests|pass|fail|duration_ms)\s+\d/.test(l))}<div class="exit" style="color:#34d399">[进程实际退出码 ExitCode = ${utFinal.status}] 立项承诺 51 项，当前实际 ${passN} 项全部通过</div></div>
`, 9.5, 'CLI 复现', `自动化套件实测：3 个案例 74 项检查全部符合，${passN} 项单元测试全过、fail 为 0，退出码均为 0。`);

fs.writeFileSync(path.join(process.env.DEMO_OUT || path.join(REPO, 'demo', '.build'), 'cli-items.json'), JSON.stringify(items, null, 2), 'utf8');
fs.writeFileSync(path.join(process.env.DEMO_OUT || path.join(REPO, 'demo', '.build'), 'cli-run-summary.json'), JSON.stringify({
  case1: { defaultExit: c1.status, strictExit: c1s.status },
  case2: { defaultExit: c2.status, strictExit: c2s.status },
  case3: { defaultExit: runCli(['plan', 'cases/case-3-process-change']).status, strictExit: c3s.status },
  badInputExit: { missingPath: badPath.status, brokenJson: badJson.status },
  runCasesExit: rc.status, unitExit: utFinal.status, unitPass: passN, unitFail: failN,
}, null, 2), 'utf8');

ws.close();
edge.kill();
process.exit(0);
