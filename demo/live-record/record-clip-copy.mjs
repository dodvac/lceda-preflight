/**
 * 本脚本是作者录制交付版演示视频 docs/demo.mp4 时实际运行的完整脚本（未删减逻辑）。
 * 录制原理：在开启 --remote-debugging-port=9444 的独立嘉立创EDA 测试实例中，通过 CDP
 * Input.dispatchMouseEvent 派发真实鼠标移动/按下/抬起事件驱动界面，同时 startScreencast
 * 实时采集 EDA 原生界面帧，并以真实时钟打点字幕。
 * 复现前提（仅用于作者复现视频，评委验证功能无需运行本脚本，直接用安装包与 CLI 即可）：
 * 1. 安装 Node.js 24、配置 ffmpeg 静态可执行文件路径 FFMPEG、并修改脚本内 WORK / 输出目录为你本机路径；
 * 2. 按你本机登录工程名修改脚本内的 projectName；安装 .eext 并通过官方 RPC 开启 isAllowExternalInteractions；
 * 3. AI 片段需本机先启动 Ollama 并拉取 qwen3:4b。
 * 注意：脚本包含规则写入/还原、副本创建/删除等实测动作，仅在专用测试实例中运行，切勿对着未保存的生产工程直接跑。
 */
// 片段 2B：重开干净原板后的完整副本试改流程（真实鼠标操作）
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const OUT_DIR = 'D:/plan-work/v151/clip-copy';
fs.rmSync(OUT_DIR, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT_DIR, 'frames'), { recursive: true });
const FFMPEG = 'D:/Loomy/resources/ffmpeg-static/ffmpeg.exe';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const list = await (await fetch('http://127.0.0.1:9444/json/list')).json();
const target = list.find(t => t.type === 'page' && /\/editor/.test(t.url));
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let seq = 0; const pend = new Map();
let frameCount = 0; const frameTimes = []; const pendingWrites = [];
let recording = false; let segStartMs = Date.now();

ws.addEventListener('message', ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
  if (m.method === 'Page.screencastFrame') {
    const { data, sessionId } = m.params;
    send('Page.screencastFrameAck', { sessionId }).catch(() => {});
    if (recording) {
      const idx = frameCount++; frameTimes.push(Date.now());
      pendingWrites.push(fs.promises.writeFile(path.join(OUT_DIR, 'frames', `f${String(idx).padStart(6, '0')}.jpg`), Buffer.from(data, 'base64')).catch(() => {}));
    }
  }
});
function send(method, params = {}, timeoutMs = 30000) {
  const id = ++seq;
  return new Promise((res, rej) => {
    const tm = setTimeout(() => { pend.delete(id); rej(new Error('timeout ' + method)); }, timeoutMs);
    pend.set(id, m => { clearTimeout(tm); m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result); });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function ev(expression, timeoutMs = 30000) {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, timeoutMs);
  if (r.exceptionDetails) throw new Error('EXC ' + JSON.stringify(r.exceptionDetails).slice(0, 300));
  return r.result && r.result.value;
}

await send('Page.enable');
await ev(`window.__absRect = (el) => {
  if (!el) return null;
  let r = el.getBoundingClientRect();
  let x = r.left + r.width / 2, y = r.top + r.height / 2;
  let w = el.ownerDocument.defaultView, g = 0;
  while (w && w !== window.top && w.frameElement && g++ < 8) {
    const fr = w.frameElement.getBoundingClientRect();
    x += fr.left + (w.frameElement.clientLeft || 0); y += fr.top + (w.frameElement.clientTop || 0); w = w.parent;
  }
  return { x, y, w: r.width, h: r.height, vis: r.width > 2 && r.height > 2 && el.offsetParent !== null };
};
window.__pd = () => {
  function fp(win, d) {
    if (d > 6) return null;
    try {
      for (const f of win.document.querySelectorAll('iframe')) {
        try { const doc = f.contentDocument, r = f.getBoundingClientRect(); if (doc && doc.getElementById('tabs') && f.offsetParent !== null && r.width > 200) return { doc, win: f.contentWindow }; } catch (e) {}
      }
      for (const f of win.document.querySelectorAll('iframe')) { try { const r = fp(f.contentWindow, d + 1); if (r) return r; } catch (e) {} }
    } catch (e) {}
    return null;
  }
  return fp(window, 0);
};
window.__findPanelEl = (mode, arg) => {
  const p = window.__pd(); if (!p) return null; const d = p.doc;
  if (mode === 'id') return d.getElementById(arg);
  if (mode === 'tab') return [...d.querySelectorAll('#tabs .tab')].find(el => el.dataset.view === arg || el.textContent.includes(arg)) || null;
  if (mode === 'text') { const re = new RegExp(arg); return [...d.querySelectorAll('button, .btn, [data-plan-layers], [data-cmp-apply]')].find(el => re.test(el.textContent.trim()) && el.getBoundingClientRect().width > 0 && !el.disabled) || null; }
  if (mode === 'sel') return d.querySelector(arg);
  return null;
};
window.__verifyHit = (mode, arg) => {
  const p = window.__pd(); if (!p) return { ok: false };
  const el = window.__findPanelEl(mode, arg); if (!el) return { ok: false };
  const r = el.getBoundingClientRect(), px = r.left + r.width / 2, py = r.top + r.height / 2;
  const ih = p.doc.documentElement.clientHeight, iw = p.doc.documentElement.clientWidth;
  if (px < 0 || py < 0 || px > iw || py > ih) return { ok: false, why: 'out' };
  const hit = p.doc.elementFromPoint(px, py);
  if (!hit || (hit !== el && !el.contains(hit) && !hit.contains(el))) return { ok: false, why: 'covered:' + (hit ? hit.tagName : 'null') };
  const abs = window.__absRect(el);
  return { ok: true, x: abs.x, y: abs.y };
};
window.__prep = (mode, arg) => { const el = window.__findPanelEl(mode, arg); if (el) el.scrollIntoView({ block: 'center', behavior: 'instant' }); return !!el; };
window.__cleanSaveModal = () => {
  const all = [...document.querySelectorAll('button, .ant-btn, [role=button]')].filter(b => b.getBoundingClientRect().width > 0 && b.offsetParent !== null);
  for (const b of all) {
    if (!b.closest('[role=dialog], [class*=modal], [class*=Modal], .ant-modal')) continue;
    const txt = (b.innerText || '').trim();
    let box = b; for (let i = 0; i < 6 && box.parentElement; i++) { box = box.parentElement; if ((box.innerText || '').length > 20) break; }
    if (/保存.*(工程|文档|修改|更改|PCB)|需要保存后进行/.test((box.innerText || '').slice(0, 200)) && /^(否|不保存|取消)$/.test(txt)) { b.click(); return true; }
  }
  return false;
};
true`);

// 录前准备：确认当前在干净原板 PCB1、面板已打开并完成初始化，切到板层规划页
await ev(`(async()=>{ const E=window._EXTAPI_ROOT_||window.eda; const cur=await E.dmt_Pcb.getCurrentPcbInfo(); if(!cur || cur.uuid!=='3bdba4c37dccc493'){ const t=await E.dmt_EditorControl.openDocument('3bdba4c37dccc493'); await E.dmt_EditorControl.waitForDocumentReady(t); } return true; })()`);
await ev(`(()=>{ const p=window.__pd(); if(p){ const t=[...p.doc.querySelectorAll('#tabs .tab')].find(x=>x.textContent.includes('板层规划')); if(t) t.click(); } return true; })()`);
await sleep(3000);

// 视觉鼠标光标（注意重新打开文档后 DOM 还在顶层，直接加）
await ev(`(() => {
  document.getElementById('v151-cursor')?.remove(); document.getElementById('v151-ripple')?.remove(); document.getElementById('v151-style')?.remove();
  const st = document.createElement('style'); st.id = 'v151-style';
  st.textContent = '@keyframes v151pulse{0%,100%{transform:scale(1);opacity:.9}50%{transform:scale(1.2);opacity:.6}}@keyframes v151rip{0%{transform:translate(-50%,-50%) scale(.4);opacity:1}100%{transform:translate(-50%,-50%) scale(2.8);opacity:0}}';
  document.head.appendChild(st);
  const cur = document.createElement('div'); cur.id = 'v151-cursor';
  cur.style.cssText = 'position:fixed;left:850px;top:520px;width:28px;height:28px;margin:-14px 0 0 -14px;border-radius:50%;background:rgba(45,212,191,0.32);border:2.5px solid #2dd4bf;box-shadow:0 0 0 2px rgba(0,0,0,.5),0 0 16px rgba(45,212,191,.8);z-index:2147483647;pointer-events:none;animation:v151pulse 1.2s infinite;';
  document.body.appendChild(cur);
  const rip = document.createElement('div'); rip.id = 'v151-ripple';
  rip.style.cssText = 'display:none;position:fixed;width:44px;height:44px;border-radius:50%;border:4px solid #fbbf24;z-index:2147483646;pointer-events:none;';
  document.body.appendChild(rip);
  return true;
})()`);
let cx = 850, cy = 520;
async function moveMouse(tx, ty) {
  const sx = cx, sy = cy, steps = Math.max(5, Math.min(16, Math.round(Math.hypot(tx - sx, ty - sy) / 50)));
  for (let i = 1; i <= steps; i++) { const x = Math.round(sx + (tx - sx) * (i / steps)), y = Math.round(sy + (ty - sy) * (i / steps)); cx = x; cy = y; await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); await sleep(18); }
  await ev(`(()=>{const c=document.getElementById('v151-cursor'); if(c){c.style.left='${tx}px';c.style.top='${ty}px';} return 1;})()`).catch(() => {});
}
async function clickXY(x, y, holdMs = 800) {
  await moveMouse(x, y);
  await ev(`(()=>{const r=document.getElementById('v151-ripple'); if(r){r.style.left='${x}px';r.style.top='${y}px';r.style.display='block';r.style.animation='none';void r.offsetWidth;r.style.animation='v151rip .75s ease-out forwards';} return 1;})()`).catch(() => {});
  await sleep(200);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await sleep(80);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(holdMs);
}
async function clickPanelSmart(mode, arg, holdMs = 1200, retries = 10) {
  for (let a = 0; a < retries; a++) {
    await ev(`window.__prep(${JSON.stringify(mode)}, ${JSON.stringify(arg)})`);
    await sleep(400);
    const hit = await ev(`window.__verifyHit(${JSON.stringify(mode)}, ${JSON.stringify(arg)})`);
    if (hit && hit.ok) { await clickXY(hit.x, hit.y, holdMs); return true; }
    await sleep(400);
  }
  console.log('WARN smart click failed', mode, arg);
  return false;
}
async function switchTabConfirmed(name, checkExpr) {
  for (let i = 0; i < 4; i++) {
    await clickPanelSmart('tab', name, 1200);
    if (await ev(checkExpr).catch(() => false)) return true;
    await sleep(800);
  }
  return false;
}

await ev(`(()=>{ const E = window._EXTAPI_ROOT_ || window.eda; window.__saveCalls = 0; if (E && E.pcb_Document && !E.pcb_Document.save.__wrapLive) { const orig = E.pcb_Document.save.bind(E.pcb_Document); const w = async (...a) => { window.__saveCalls++; return orig(...a); }; w.__wrapLive = true; E.pcb_Document.save = w; } return true; })()`);
const marks = [];
function mark(text) { marks.push({ t: (Date.now() - segStartMs) / 1000, text }); console.log(`[${((Date.now() - segStartMs) / 1000).toFixed(1)}s]`, text.replace(/\n/g, ' / ')); }

await send('Page.startScreencast', { format: 'jpeg', quality: 85, everyNthFrame: 1 });
recording = true; segStartMs = Date.now();

let success = false;
try {
  mark('刚从云端重新拉取的干净原板 PCB1（无未保存修改），点击「副本试 4 层」');
  await clickPanelSmart('sel', '[data-cmp-apply="4"]', 2500);
  let copyReady = false;
  for (let i = 0; i < 35; i++) {
    await sleep(1000);
    await ev('window.__cleanSaveModal()'); // 若弹保存框，继续自动点【否】守护
    const ok = await ev(`(()=>{ const p=window.__pd(); if(!p) return false; return !!p.doc.getElementById('topDelCopyBtn') || (p.doc.querySelector('.copy-bar') && p.doc.querySelector('.copy-bar').innerText.includes('规划副本')); })()`);
    if (ok) { copyReady = true; break; }
  }
  if (copyReady) {
    mark('规划副本已创建并切换为 4 铜层，黄条提示原 PCB1 未改动');
    await sleep(4000);
    await switchTabConfirmed('线宽规划', `(()=>{ const p=window.__pd(); return p && !!p.doc.getElementById('btnApplyWidth'); })()`);
    mark('在 4 层副本上点击「在副本应用建议线宽并复验」');
    await clickPanelSmart('id', 'btnApplyWidth', 3000);
    mark('正在副本逐段改写线宽并复验（真机实际操作）');
    let done = false;
    for (let i = 0; i < 55; i++) {
      await sleep(1000);
      const st = await ev(`(()=>{ const p=window.__pd(); if(!p) return {done:false}; const n=(p.doc.getElementById('globalNotice')?.innerText||''); return { done: /达标|复验|完成|已写入|已改/.test(n) && !p.doc.getElementById('btnApplyWidth')?.disabled, notice: n.slice(0,120) }; })()`);
      if (st.done) { done = true; break; }
    }
    mark(done ? '副本线宽复验完成：改写后段数达标，原板走线分毫未动' : '副本改宽已执行，面板显示当前复验结果');
    await sleep(4000);
    mark('点击顶部黄条「删除副本并回原板」清理测试副本');
    await clickPanelSmart('id', 'topDelCopyBtn', 3500);
    for (let i = 0; i < 25; i++) {
      await sleep(1000);
      const bar = await ev(`(()=>{ const p=window.__pd(); return p ? !!p.doc.getElementById('topDelCopyBtn') : false; })()`);
      if (!bar) break;
    }
    const pcbsNow = await ev(`(async()=>{ const E=window._EXTAPI_ROOT_||window.eda; const l=await E.dmt_Pcb.getAllPcbsInfo()||[]; return l.map(p=>p.name); })()`);
    success = Array.isArray(pcbsNow) && pcbsNow.length === 1 && pcbsNow[0] === 'PCB1';
    mark(success ? '副本已彻底删除并回到原 PCB1，云端图页只剩原板' : '已切回原板（如副本未自动删除可在工程树右键删除）');
    await sleep(3500);
  } else {
    mark('原板带未保存状态触发保护：自动点【否】不保存，并提示先自行保存');
    await sleep(4000);
  }
} finally {
  recording = false;
  await send('Page.stopScreencast').catch(() => {});
  await Promise.all(pendingWrites).catch(() => {});
}

const lines = [];
for (let i = 0; i < frameCount; i++) {
  const f = path.join(OUT_DIR, 'frames', `f${String(i).padStart(6, '0')}.jpg`);
  if (!fs.existsSync(f)) continue;
  const t0 = frameTimes[i], t1 = i + 1 < frameTimes.length ? frameTimes[i + 1] : t0 + 400;
  const dur = Math.max(0.02, Math.min(2.0, (t1 - t0) / 1000));
  lines.push(`file '${f.replace(/\\/g, '/')}'`, `duration ${dur.toFixed(3)}`);
}
if (lines.length) lines.push(lines[lines.length - 2]);
fs.writeFileSync(path.join(OUT_DIR, 'frames.ffconcat'), lines.join('\n'));
const saveCalls = await ev('window.__saveCalls').catch(() => -1);
const liveDurSec = (Date.now() - segStartMs) / 1000;
fs.writeFileSync(path.join(OUT_DIR, 'marks.json'), JSON.stringify({ liveDurSec, frameCount, saveCalls, success, marks }, null, 2));
console.log(`CLIP COPY DONE: frames=${frameCount}, dur=${liveDurSec.toFixed(2)}s, saveCalls=${saveCalls}, success=${success}`);

if (!success) { ws.close(); process.exit(2); }

const rawMp4 = path.join(OUT_DIR, 'raw.mp4');
const r1 = spawnSync(FFMPEG, ['-y', '-f', 'concat', '-safe', '0', '-i', path.join(OUT_DIR, 'frames.ffconcat'), '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-vsync', 'cfr', '-r', '30', '-c:v', 'libx264', '-preset', 'fast', '-crf', '20', '-pix_fmt', 'yuv420p', rawMp4], { encoding: 'utf8', timeout: 240000 });
if (r1.status !== 0) { console.error('raw fail', r1.stderr.slice(-500)); process.exit(1); }

const assTime = (s) => { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = (s % 60); return `${h}:${String(m).padStart(2, '0')}:${ss.toFixed(2).padStart(5, '0')}`; };
const mDur = spawnSync(FFMPEG, ['-i', rawMp4], { encoding: 'utf8' }).stderr.match(/Duration: (\d+):(\d+):([\d.]+)/);
const realDur = Number(mDur[1]) * 3600 + Number(mDur[2]) * 60 + Number(mDur[3]);
const scale = realDur / liveDurSec;
let ass = `[Script Info]\nScriptType: v4.00+\nPlayResX: 1280\nPlayResY: 800\nWrapStyle: 2\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Top,Microsoft YaHei,20,&H00F8FAFC,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,8,40,40,15,1\nStyle: Sub,Microsoft YaHei,23,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,2,50,50,20,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`;
ass += `Dialogue: 0,0:00:00.00,${assTime(realDur - 0.05)},Top,,0,0,0,,独立副本试改：层数与线宽只写副本，原板零改动（真机实时录屏）\n`;
for (let i = 0; i < marks.length; i++) {
  const s = marks[i].t * scale, e = (i + 1 < marks.length ? marks[i + 1].t * scale : realDur - 0.05);
  ass += `Dialogue: 0,${assTime(s)},${assTime(Math.max(s + 0.5, e))},Sub,,0,0,0,,${marks[i].text}\n`;
}
fs.writeFileSync(path.join(OUT_DIR, 'sub.ass'), ass, 'utf8');
const outMp4 = path.join(OUT_DIR, 'clip-copy.mp4');
const assEsc = path.join(OUT_DIR, 'sub.ass').replace(/\\/g, '/').replace(/:/g, '\\:');
const vf = ['scale=1018:636:force_original_aspect_ratio=decrease', 'pad=1280:636:(ow-iw)/2:(oh-ih)/2:color=0x0b1220', 'pad=1280:690:0:54:color=0x0f172a', 'pad=1280:800:0:0:color=0x111c30', 'drawbox=x=0:y=690:w=1280:h=3:color=0x2dd4bf:t=fill', 'drawbox=x=0:y=53:w=1280:h=1:color=0x1e3a5f:t=fill', `subtitles='${assEsc}'`, 'setsar=1'].join(',');
const r2 = spawnSync(FFMPEG, ['-y', '-i', rawMp4, '-vf', vf, '-r', '30', '-c:v', 'libx264', '-preset', 'medium', '-crf', '22', '-pix_fmt', 'yuv420p', outMp4], { encoding: 'utf8', timeout: 300000 });
console.log('FINAL CLIP COPY:', r2.status === 0 ? outMp4 : 'FAIL');
ws.close(); process.exit(r2.status === 0 ? 0 : 1);
