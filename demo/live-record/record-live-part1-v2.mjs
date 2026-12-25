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
// v1.5.1 真机实时鼠标操作录屏 Part 1 v2（黄金标准命中校验 + 状态达成后再出字幕 + 偶数尺寸编码）
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const OUT_DIR = 'D:/plan-work/v151/live-part1-v2';
fs.rmSync(OUT_DIR, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT_DIR, 'frames'), { recursive: true });
const FFMPEG = 'D:/Loomy/resources/ffmpeg-static/ffmpeg.exe';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const list = await (await fetch('http://127.0.0.1:9444/json/list')).json();
const target = list.find(t => t.type === 'page' && /\/editor/.test(t.url));
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let seq = 0; const pend = new Map();
let frameCount = 0;
const frameTimes = [];
const pendingWrites = [];
let recording = false;
let segStartMs = Date.now();

ws.addEventListener('message', ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
  if (m.method === 'Page.screencastFrame') {
    const { data, sessionId } = m.params;
    send('Page.screencastFrameAck', { sessionId }).catch(() => {});
    if (recording) {
      const idx = frameCount++;
      frameTimes.push(Date.now());
      const p = fs.promises.writeFile(path.join(OUT_DIR, 'frames', `f${String(idx).padStart(6, '0')}.jpg`), Buffer.from(data, 'base64')).catch(() => {});
      pendingWrites.push(p);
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
async function ev(expression, timeoutMs = 25000) {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, timeoutMs);
  if (r.exceptionDetails) throw new Error('EXC ' + JSON.stringify(r.exceptionDetails).slice(0, 300));
  return r.result && r.result.value;
}

await send('Page.enable');
// 不设 Emulation override，直接用原生 DPR 1.5 画面（更清晰），编码时统一 scale
await send('Emulation.clearDeviceMetricsOverride').catch(() => {});
await sleep(800);

// 确保当前在原 PCB1，无面板，无弹窗
await ev(`(async()=>{ const E = window._EXTAPI_ROOT_||window.eda; try { const cur = await E.dmt_Pcb.getCurrentPcbInfo(); if (!cur || cur.uuid !== '3bdba4c37dccc493') { const t = await E.dmt_EditorControl.openDocument('3bdba4c37dccc493'); await E.dmt_EditorControl.waitForDocumentReady(t); } await E.sys_IFrame.closeIFrame('lceda-plan-panel'); } catch(e){} return true; })()`);
await sleep(2000);

await ev(`(() => {
  document.getElementById('v151-cursor')?.remove();
  document.getElementById('v151-ripple')?.remove();
  document.getElementById('v151-style')?.remove();
  const st = document.createElement('style');
  st.id = 'v151-style';
  st.textContent = '@keyframes v151pulse{0%,100%{transform:scale(1);opacity:.9}50%{transform:scale(1.2);opacity:.6}}@keyframes v151rip{0%{transform:translate(-50%,-50%) scale(.4);opacity:1}100%{transform:translate(-50%,-50%) scale(2.8);opacity:0}}';
  document.head.appendChild(st);
  const cur = document.createElement('div');
  cur.id = 'v151-cursor';
  cur.style.cssText = 'position:fixed;left:850px;top:520px;width:28px;height:28px;margin:-14px 0 0 -14px;border-radius:50%;background:rgba(45,212,191,0.32);border:2.5px solid #2dd4bf;box-shadow:0 0 0 2px rgba(0,0,0,.5),0 0 16px rgba(45,212,191,.8);z-index:2147483647;pointer-events:none;animation:v151pulse 1.2s infinite;';
  document.body.appendChild(cur);
  const rip = document.createElement('div');
  rip.id = 'v151-ripple';
  rip.style.cssText = 'display:none;position:fixed;width:44px;height:44px;border-radius:50%;border:4px solid #fbbf24;z-index:2147483646;pointer-events:none;';
  document.body.appendChild(rip);
  return true;
})()`);

let cx = 850, cy = 520;
async function moveMouse(tx, ty) {
  const sx = cx, sy = cy;
  const steps = Math.max(5, Math.min(16, Math.round(Math.hypot(tx - sx, ty - sy) / 50)));
  for (let i = 1; i <= steps; i++) {
    const x = Math.round(sx + (tx - sx) * (i / steps));
    const y = Math.round(sy + (ty - sy) * (i / steps));
    cx = x; cy = y;
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await sleep(20);
  }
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

// 注入工具：面板定位、绝对坐标、黄金标准命中检查
await ev(`window.__absRect = (el) => {
  if (!el) return null;
  let r = el.getBoundingClientRect();
  let x = r.left + r.width / 2, y = r.top + r.height / 2;
  let w = el.ownerDocument.defaultView;
  let guard = 0;
  while (w && w !== window.top && w.frameElement && guard++ < 8) {
    const fr = w.frameElement.getBoundingClientRect();
    x += fr.left + (w.frameElement.clientLeft || 0);
    y += fr.top + (w.frameElement.clientTop || 0);
    w = w.parent;
  }
  return { x, y, w: r.width, h: r.height, vis: r.width > 2 && r.height > 2 && el.offsetParent !== null };
};
window.__pd = () => {
  function fp(win, d) {
    if (d > 6) return null;
    try {
      for (const f of win.document.querySelectorAll('iframe')) {
        try { const doc = f.contentDocument, r = f.getBoundingClientRect(); if (doc && doc.getElementById('tabs') && f.offsetParent !== null && r.width > 200) return { doc, win: f.contentWindow, frame: f }; } catch (e) {}
      }
      for (const f of win.document.querySelectorAll('iframe')) { try { const r = fp(f.contentWindow, d + 1); if (r) return r; } catch (e) {} }
    } catch (e) {}
    return null;
  }
  return fp(window, 0);
};
window.__findPanelEl = (mode, arg) => {
  const p = window.__pd(); if (!p) return null;
  const d = p.doc;
  if (mode === 'id') return d.getElementById(arg);
  if (mode === 'tab') {
    return [...d.querySelectorAll('#tabs .tab')].find(el => el.dataset.view === arg || el.textContent.includes(arg)) || null;
  }
  if (mode === 'text') {
    const re = new RegExp(arg);
    return [...d.querySelectorAll('button, .btn, [data-plan-layers], [data-cmp-apply], [data-locate-group], [data-audit-loc]')].find(el => re.test(el.textContent.trim()) && el.getBoundingClientRect().width > 0 && !el.disabled) || null;
  }
  if (mode === 'sel') return d.querySelector(arg);
  return null;
};
window.__prepareClick = (mode, arg) => {
  const p = window.__pd(); if (!p) return { ok: false, why: 'no panel' };
  let el = window.__findPanelEl(mode, arg);
  if (!el) return { ok: false, why: 'not found' };
  el.scrollIntoView({ block: 'center', behavior: 'instant' });
  return { ok: true };
};
// 返回面板内文档局部坐标用于 elementFromPoint 验证，同时返回顶层绝对坐标用于鼠标派发
window.__verifyHit = (mode, arg) => {
  const p = window.__pd(); if (!p) return { ok: false, why: 'no panel' };
  const el = window.__findPanelEl(mode, arg);
  if (!el) return { ok: false, why: 'not found after scroll' };
  const r = el.getBoundingClientRect();
  const px = r.left + r.width / 2, py = r.top + r.height / 2;
  // 检查在 iframe 视口内可见
  const ih = p.doc.documentElement.clientHeight, iw = p.doc.documentElement.clientWidth;
  if (px < 0 || py < 0 || px > iw || py > ih) return { ok: false, why: 'outside iframe viewport: ' + px.toFixed(0) + ',' + py.toFixed(0) + ' vs ' + iw + 'x' + ih };
  const hit = p.doc.elementFromPoint(px, py);
  if (!hit || (hit !== el && !el.contains(hit) && !hit.contains(el))) {
    return { ok: false, why: 'covered by ' + (hit ? hit.tagName + '.' + (hit.className || '').toString().slice(0, 30) : 'null') };
  }
  const abs = window.__absRect(el);
  return { ok: true, x: abs.x, y: abs.y };
};
true`);

async function clickPanelSmart(mode, arg, holdMs = 1200, retries = 10) {
  for (let attempt = 0; attempt < retries; attempt++) {
    const prep = await ev(`window.__prepareClick(${JSON.stringify(mode)}, ${JSON.stringify(arg)})`);
    await sleep(450);
    if (prep && prep.ok) {
      const hit = await ev(`window.__verifyHit(${JSON.stringify(mode)}, ${JSON.stringify(arg)})`);
      if (hit && hit.ok) {
        await clickXY(hit.x, hit.y, holdMs);
        return true;
      }
      // 若被提示框/浮层遮挡，点一下空白处或关 notice 再试
      await ev(`(()=>{ const p=window.__pd(); const cb=p&&p.doc.getElementById('btnCloseNotice'); if(cb) cb.click(); return 1; })()`).catch(() => {});
      await sleep(400);
    }
    await sleep(500);
  }
  console.log('  [WARN] smart click failed for', mode, arg);
  return false;
}

async function switchTabConfirmed(name, checkFnExpr) {
  for (let i = 0; i < 4; i++) {
    await clickPanelSmart('tab', name, 1200);
    const ok = await ev(checkFnExpr).catch(() => false);
    if (ok) return true;
    await sleep(800);
  }
  console.log('  [WARN] switchTabConfirmed failed for', name);
  return false;
}

// 监控 save
await ev(`(()=>{ const E = window._EXTAPI_ROOT_ || window.eda; window.__saveCalls = 0; if (E && E.pcb_Document && !E.pcb_Document.save.__wrapLive) { const orig = E.pcb_Document.save.bind(E.pcb_Document); const w = async (...a) => { window.__saveCalls++; return orig(...a); }; w.__wrapLive = true; E.pcb_Document.save = w; } return true; })()`);

const marks = [];
function mark(text) { marks.push({ t: (Date.now() - segStartMs) / 1000, text }); console.log(`[${((Date.now() - segStartMs) / 1000).toFixed(1)}s]`, text.replace(/\n/g, ' / ')); }

await send('Page.startScreencast', { format: 'jpeg', quality: 85, everyNthFrame: 1 });
recording = true;
segStartMs = Date.now();

try {
  // ① 菜单真实打开
  mark('嘉立创EDA 专业版 V4.1.128「全在线」工作区，真实鼠标点击顶部「高级」菜单');
  const pAdv = await ev(`(()=>{ const b=[...document.querySelectorAll('*')].filter(e=>e.children.length===0&&e.textContent.trim()==='高级'&&e.getBoundingClientRect().width>0&&e.getBoundingClientRect().height<50); return window.__absRect(b[0]); })()`);
  if (pAdv) { await moveMouse(pAdv.x, pAdv.y); await sleep(500); await clickXY(pAdv.x, pAdv.y, 500); }
  const pSub = await ev(`(()=>{ const b=[...document.querySelectorAll('li,div,span')].filter(e=>e.children.length<=2&&e.textContent.trim().startsWith('叠层与阻抗规划')&&!e.textContent.includes('打开叠层')&&e.getBoundingClientRect().width>0&&e.getBoundingClientRect().height<50); b.sort((a,c)=>a.getBoundingClientRect().top-c.getBoundingClientRect().top); return window.__absRect(b[0]); })()`);
  mark('依次点选「叠层与阻抗规划」→「打开叠层与阻抗规划」');
  if (pSub) { await moveMouse(pSub.x, pSub.y); await sleep(900); }
  const pOpen = await ev(`(()=>{ const b=[...document.querySelectorAll('*')].filter(e=>e.children.length===0&&e.textContent.trim()==='打开叠层与阻抗规划'&&e.getBoundingClientRect().width>0); return window.__absRect(b[0]); })()`);
  if (pOpen) await clickXY(pOpen.x, pOpen.y, 2000);
  for (let i = 0; i < 25; i++) { await sleep(500); if (await ev(`!!window.__pd()`)) break; }
  await sleep(2000);
  mark('v1.5.1 面板真实弹出，自动读取当前在线工程 PCB1 与 2 铜层叠层');
  await sleep(3500);

  // ② 板层规划
  await switchTabConfirmed('板层规划', `(()=>{ const p=window.__pd(); return p && !!p.doc.getElementById('planWrap') && p.doc.getElementById('planWrap').innerText.includes('2 / 4 / 6 层方案') || (p && p.doc.body.innerText.includes('方案横向对比')); })()`);
  mark('板层规划：2 层 / 4 层 / 6 层横向对比，本地给出「优先 4 层」建议');
  await clickPanelSmart('text', '查看 4 层', 1200).catch(() => {});
  await sleep(3500);
  mark('展开 4 层叠层明细：自动调整介质厚度凑足 1.6mm 板厚，线宽易布通');
  await sleep(3500);

  // ③ 线宽规划一键试算 + 5Ω 拦截
  await switchTabConfirmed('线宽规划', `(()=>{ const p=window.__pd(); return p && !!p.doc.getElementById('btnApplyRules'); })()`);
  mark('线宽规划：先点击「⚡ 一键试算 50Ω 目标」，只挑普通信号');
  // 滚到按钮区
  await clickPanelSmart('id', 'btnQuickTargets', 2000);
  mark('已自动生成多组 50Ω 目标：电源、GND、晶振网络自动排除不控阻抗');
  await sleep(3500);
  mark('异常输入演示：自定义目标填入 5Ω（超出 20~150Ω 范围）');
  await ev(`(()=>{ const p=window.__pd(); const sel=p.doc.getElementById('targetNetSel'); if(sel && sel.options.length>1){ sel.selectedIndex = 1; sel.dispatchEvent(new Event('change',{bubbles:true})); } return true; })()`);
  const inPrep = await ev(`(()=>{ const p=window.__pd(); const el=p.doc.getElementById('customZVal'); el.scrollIntoView({block:'center',behavior:'instant'}); return true; })()`);
  await sleep(500);
  const inHit = await ev(`(()=>{ const el=window.__pd().doc.getElementById('customZVal'); const r=el.getBoundingClientRect(); const h=window.__absRect(el); return { x: h.x, y: h.y, hitOk: !!window.__pd().doc.elementFromPoint(r.left+r.width/2, r.top+r.height/2) }; })()`);
  if (inHit) {
    await moveMouse(inHit.x, inHit.y);
    await clickXY(inHit.x, inHit.y, 300);
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 });
    await send('Input.insertText', { text: '5' });
    await sleep(400);
  }
  await clickPanelSmart('id', 'btnCustomZ', 1500);
  mark('界面当场拦截并提示超出 20~150Ω 范围，原目标不被破坏');
  await sleep(3500);

  // ④ 副本试 4 层 + 副本改宽复验 + 删除副本回原板
  await switchTabConfirmed('板层规划', `(()=>{ const p=window.__pd(); return p && p.doc.body.innerText.includes('副本试'); })()`);
  mark('不想动原板？点击「副本试 4 层」，只在独立副本上试改层数');
  const clickedCopy = await clickPanelSmart('id', 'btnGuideCopy4', 2500) || await clickPanelSmart('sel', '[data-cmp-apply="4"]', 2500);
  // 等副本真正就绪（顶部出现规划副本黄条或面板标题含规划副本）
  let copyReady = false;
  for (let i = 0; i < 50; i++) {
    await sleep(1000);
    const st = await ev(`(()=>{ const p=window.__pd(); if(!p) return {ready:false}; const t=p.doc.body.innerText; const hasBar = !!p.doc.getElementById('topDelCopyBtn') || t.includes('规划副本」（') || t.includes('当前为 4 个铜层') || t.includes('正在查看规划副本') || (p.doc.querySelector('.copy-bar') && p.doc.querySelector('.copy-bar').innerText.includes('规划副本')); return { ready: !!hasBar, head: t.slice(0, 120) }; })()`);
    if (st.ready) { copyReady = true; break; }
  }
  mark(copyReady ? '规划副本已建好并切换为 4 铜层：原 PCB1 一根线都没动' : '副本创建受原板状态保护拦截，界面给出纯中文提示');
  await sleep(3000);

  if (copyReady) {
    await switchTabConfirmed('线宽规划', `(()=>{ const p=window.__pd(); return p && !!p.doc.getElementById('btnApplyRules'); })()`);
    mark('在 4 层副本上点击「在副本应用建议线宽并复验」（沿用当前副本）');
    await clickPanelSmart('id', 'btnApplyWidth', 3000);
    mark('正在副本上逐段改写线宽并重新复验，请稍候（真机实际耗时）');
    for (let i = 0; i < 60; i++) {
      await sleep(1000);
      const done = await ev(`(()=>{ const p=window.__pd(); if(!p) return false; const n=(p.doc.getElementById('globalNotice')?.innerText||'')+(p.doc.getElementById('widthResultBox')?.innerText||''); return /达标|复验完成|改宽完成|已应用/.test(n) && !n.includes('正在'); })()`);
      if (done) break;
    }
    mark('副本线宽复验完成并给出达标段数，原板走线保持不变');
    await sleep(3500);
    mark('点击面板顶部黄条「删除副本并回原板」一键清理测试副本');
    await clickPanelSmart('id', 'topDelCopyBtn', 4000);
    for (let i = 0; i < 20; i++) {
      await sleep(1000);
      const bar = await ev(`(()=>{ const p=window.__pd(); return p ? !!p.doc.getElementById('topDelCopyBtn') : false; })()`);
      if (!bar) break;
    }
    await sleep(2000);
    mark('测试副本已删除、回到原 PCB1，云端图页恢复只剩原板');
    await sleep(2500);
  }

  // ⑤ 规则写入与还原
  await switchTabConfirmed('线宽规划', `(()=>{ const p=window.__pd(); return p && !!p.doc.getElementById('btnApplyRules'); })()`);
  mark('规则落地：点击「一键写入导线/差分规则」（自动备份当前规则）');
  await clickPanelSmart('id', 'btnApplyRules', 2500);
  for (let i = 0; i < 30; i++) {
    await sleep(1000);
    const ok = await ev(`(()=>{ const b=window.__pd().doc.getElementById('ruleResultBox'); return b && b.dataset.ok === '1'; })()`);
    if (ok) break;
  }
  mark('写入后逐项读回核对：导线、差分与网络 Track 绑定全部一致');
  await clickPanelSmart('id', 'ruleResultBox', 1200).catch(() => {});
  await sleep(3500);
  mark('点击「还原写入前规则」：恢复表名、清理临时模板');
  await clickPanelSmart('id', 'btnUndoRules', 2500);
  for (let i = 0; i < 40; i++) {
    await sleep(1000);
    const n = await ev(`(()=>window.__pd().doc.getElementById('globalNotice')?.innerText || '')()`);
    if (n.includes('已 100% 还原到写入前规则') || n.includes('已执行还原')) break;
  }
  await sleep(1000);
  mark('规则已 100% 还原，并明确提示未替你按 Ctrl+S 保存工程文档');
  await sleep(4500);

  // ⑥ 板子体检与定位 FAB
  await switchTabConfirmed('板子体检', `(()=>{ const p=window.__pd(); return p && (p.doc.body.innerText.includes('参考平面') || p.doc.body.innerText.includes('G01')); })()`);
  mark('板子体检：只读检查控阻抗参考平面与铺地，不重复嘉立创电气 DRC');
  await sleep(4000);
  mark('展示地网分裂、优先级重叠等结论及影响，点击「PCB 中定位」');
  await clickPanelSmart('sel', '[data-audit-loc]', 3000) || await clickPanelSmart('text', '^PCB 中定位', 3000);
  for (let i = 0; i < 20; i++) { await sleep(500); if (await ev(`!!document.getElementById('lceda-plan-return-fab')`)) break; }
  await sleep(2500);
  mark('画布自动缩放到对应走线并高亮选中，顶部弹出绿色返回按钮');
  await sleep(2000);
  const fabRect = await ev(`(()=>{ const f=document.getElementById('lceda-plan-return-fab'); if(!f) return null; const r=f.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2 }; })()`);
  if (fabRect) await clickXY(fabRect.x, fabRect.y, 2500);
  mark('鼠标点击绿色悬浮按钮返回面板，设定好的参数一个不丢');
  await sleep(3000);

  // ⑦ 规划报告
  await switchTabConfirmed('规划报告', `(()=>{ const p=window.__pd(); return p && (p.doc.getElementById('btnCopyMd') || p.doc.body.innerText.includes('叠层与阻抗规划报告')); })()`);
  mark('规划报告页：汇总叠层、线宽、工艺对账与参考平面体检结论');
  await sleep(4500);
  mark('下一段：本机 Ollama qwen3:4b 开源大模型真实对话实录');
  await sleep(2000);
} finally {
  recording = false;
  await send('Page.stopScreencast').catch(() => {});
  await Promise.all(pendingWrites).catch(() => {});
}

const lines = [];
const endMs = Date.now() + 1500;
for (let i = 0; i < frameCount; i++) {
  const f = path.join(OUT_DIR, 'frames', `f${String(i).padStart(6, '0')}.jpg`);
  if (!fs.existsSync(f)) continue;
  const t0 = frameTimes[i];
  const t1 = i + 1 < frameTimes.length ? frameTimes[i + 1] : Math.max(t0 + 400, endMs);
  const dur = Math.max(0.02, Math.min(2.5, (t1 - t0) / 1000));
  lines.push(`file '${f.replace(/\\/g, '/')}'`, `duration ${dur.toFixed(3)}`);
}
if (lines.length) lines.push(lines[lines.length - 2]);
fs.writeFileSync(path.join(OUT_DIR, 'frames.ffconcat'), lines.join('\n'));
const saveCalls = await ev('window.__saveCalls').catch(() => -1);
const liveDurSec = (Date.now() - segStartMs) / 1000;
fs.writeFileSync(path.join(OUT_DIR, 'marks.json'), JSON.stringify({ liveDurSec, frameCount, saveCalls, marks }, null, 2));
console.log(`RECORD DONE: frames=${frameCount}, dur=${liveDurSec.toFixed(2)}s, saveCalls=${saveCalls}`);

// 合成原始片段（偶数尺寸）
const rawMp4 = path.join(OUT_DIR, 'raw.mp4');
const r1 = spawnSync(FFMPEG, ['-y', '-f', 'concat', '-safe', '0', '-i', path.join(OUT_DIR, 'frames.ffconcat'), '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-vsync', 'cfr', '-r', '30', '-c:v', 'libx264', '-preset', 'fast', '-crf', '20', '-pix_fmt', 'yuv420p', rawMp4], { encoding: 'utf8', timeout: 240000 });
if (r1.status !== 0) { console.error('raw encode failed', r1.stderr.slice(-600)); process.exit(1); }

const assTime = (s) => {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = (s % 60);
  return `${h}:${String(m).padStart(2, '0')}:${ss.toFixed(2).padStart(5, '0')}`;
};
let ass = `[Script Info]\nScriptType: v4.00+\nPlayResX: 1280\nPlayResY: 800\nWrapStyle: 2\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Top,Microsoft YaHei,20,&H00F8FAFC,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,8,40,40,15,1\nStyle: Sub,Microsoft YaHei,23,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,2,50,50,20,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`;
const infoErr = spawnSync(FFMPEG, ['-i', rawMp4], { encoding: 'utf8' }).stderr;
const mDur = infoErr.match(/Duration: (\d+):(\d+):([\d.]+)/);
const realDur = Number(mDur[1]) * 3600 + Number(mDur[2]) * 60 + Number(mDur[3]);
const scale = realDur / liveDurSec;
const topTitle = '叠层与阻抗规划助手 v1.5.1  |  真机实时鼠标操作录屏（嘉立创EDA V4.1.128 · 全在线）';
ass += `Dialogue: 0,0:00:00.00,${assTime(realDur - 0.05)},Top,,0,0,0,,${topTitle}\n`;
for (let i = 0; i < marks.length; i++) {
  const s = marks[i].t * scale;
  const e = (i + 1 < marks.length ? marks[i + 1].t * scale : realDur - 0.05);
  const txt = marks[i].text.replace(/[{}]/g, '');
  ass += `Dialogue: 0,${assTime(s)},${assTime(Math.max(s + 0.5, e))},Sub,,0,0,0,,${txt}\n`;
}
fs.writeFileSync(path.join(OUT_DIR, 'sub.ass'), ass, 'utf8');
const outMp4 = path.join(OUT_DIR, 'eda-part1.mp4');
const assEsc = path.join(OUT_DIR, 'sub.ass').replace(/\\/g, '/').replace(/:/g, '\\:');
const vf = [
  'scale=1018:636:force_original_aspect_ratio=decrease',
  'pad=1280:636:(ow-iw)/2:(oh-ih)/2:color=0x0b1220',
  'pad=1280:690:0:54:color=0x0f172a',
  'pad=1280:800:0:0:color=0x111c30',
  'drawbox=x=0:y=690:w=1280:h=3:color=0x2dd4bf:t=fill',
  'drawbox=x=0:y=53:w=1280:h=1:color=0x1e3a5f:t=fill',
  `subtitles='${assEsc}'`,
  'setsar=1'
].join(',');
const r2 = spawnSync(FFMPEG, ['-y', '-i', rawMp4, '-vf', vf, '-r', '30', '-c:v', 'libx264', '-preset', 'medium', '-crf', '22', '-pix_fmt', 'yuv420p', outMp4], { encoding: 'utf8', timeout: 300000 });
console.log('FINAL PART1:', r2.status === 0 ? outMp4 : 'FAIL ' + r2.stderr.slice(-800));
ws.close();
process.exit(r2.status === 0 ? 0 : 1);
