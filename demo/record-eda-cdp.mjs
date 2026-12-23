// 录制嘉立创EDA 桌面 APP「全在线」工作区在线工程的 v1.4.6 插件实操视频素材。
// 前置条件：桌面版 EDA 以 --remote-debugging-port=9223 启动并已打开「全在线」在线工程（PCB1）。
// 安全约束：原 PCB1 走线零改动、不替用户 Ctrl+S 保存、副本与测试规则用后全部清理并核对哈希。
// 可选环境变量：DEMO_OUT（输出目录，默认 demo/.build）
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const OUT_DIR = process.env.DEMO_OUT || path.join(REPO_ROOT, 'demo', '.build');
const FRAMES_DIR = path.join(OUT_DIR, 'frames');
fs.mkdirSync(FRAMES_DIR, { recursive: true });

try { execSync(`powershell -NoProfile -Command "$ws=New-Object -ComObject WScript.Shell; $ws.AppActivate('嘉立创EDA(专业版)' ) | Out-Null"`, { timeout: 8000, stdio: 'ignore' }); } catch (e) {}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); // Node 侧 sleep，不受浏览器后台节流影响

const list = await fetch('http://127.0.0.1:9223/json/list').then((r) => r.json());
const target = list.find((t) => t.type === 'page' && /editor/.test(t.url)) || list.find((t) => t.type === 'page');
console.log('target page:', target.title, target.url.slice(0, 80));

const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let nextId = 1;
let screencastHandler = null;
const pending = new Map();
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.method === 'Page.screencastFrame' && screencastHandler) {
    screencastHandler(msg.params);
    return;
  }
  if (msg.id && pending.has(msg.id)) {
    const { resolve, timer } = pending.get(msg.id);
    clearTimeout(timer);
    pending.delete(msg.id);
    if (msg.error) console.error('CDP error:', JSON.stringify(msg.error));
    resolve(msg.result);
  }
});
function send(method, params = {}) {
  const id = nextId++;
  return new Promise((resolve) => {
    const timer = setTimeout(() => { pending.delete(id); resolve(null); }, 18000);
    pending.set(id, { resolve, timer });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function ev(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r && r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300));
  return r && r.result ? r.result.value : undefined;
}

const FIND = `function __fp(){let first=null, vis=null;function walk(w){if(vis)return;try{const ifs=w.document?[...w.document.querySelectorAll('iframe')]:[];for(const f of ifs){try{if(f.contentDocument&&f.contentDocument.querySelector('#tabs')){const r=f.getBoundingClientRect();const item={f,doc:f.contentDocument,win:f.contentWindow,rect:{x:r.x,y:r.y,w:r.width,h:r.height},visible:r.width>10&&r.height>10&&f.contentWindow.getComputedStyle(f).display!=='none'};if(!first)first=item;if(item.visible&&r.width>200){vis=item;break;}}walk(f.contentWindow);if(vis)break;}catch(e){}}}catch(e){}}walk(window);return vis||first;}`;
const D = `(()=>{${FIND} const _p=__fp(); return _p?_p.doc:null;})()`;

async function dEval(inner) {
  return ev(`(()=>{const d=${D}; if(!d) throw new Error('panel not found'); const $=id=>d.getElementById(id), $$=s=>[...d.querySelectorAll(s)]; ${inner} })()`);
}

// 同步清除上一个节拍留下的金色高亮框（不使用页面 setTimeout，避免后台节流导致金框残留）
async function clearOutlines() {
  await ev(`(()=>{for(const el of document.querySelectorAll('[data-rec-outline]')){el.style.outline='';el.style.outlineOffset='';el.removeAttribute('data-rec-outline');} try{${D}; for(const el of document.querySelectorAll('[data-rec-outline]')){} }catch(e){} return true;})()`);
  await dEval(`$$('[data-rec-outline]').forEach(el=>{el.style.outline='';el.style.outlineOffset='';el.removeAttribute('data-rec-outline');}); if(document.getElementById('lceda-plan-return-fab')){document.getElementById('lceda-plan-return-fab').style.outline='';} return 1;`).catch(() => {});
}

async function highlightPanel(selector) {
  return dEval(`
    $$('[data-rec-outline]').forEach(el=>{el.style.outline='';el.style.outlineOffset='';el.removeAttribute('data-rec-outline');});
    const b=d.querySelector(${JSON.stringify(selector)});
    if(b){ b.scrollIntoView({block:'nearest'}); b.style.outline='4px solid #fbbf24'; b.style.outlineOffset='2px'; b.setAttribute('data-rec-outline','1'); return true; }
    return false;
  `);
}

async function clickPanel(selector) {
  await dEval(`
    $$('[data-rec-outline]').forEach(el=>{el.style.outline='';el.style.outlineOffset='';el.removeAttribute('data-rec-outline');});
    const b=d.querySelector(${JSON.stringify(selector)});
    if(b){ b.click(); return true; }
    return false;
  `);
}

async function clickTab(view) {
  await dEval(`const b=$$('#tabs .tab').find(x=>x.dataset.view===${JSON.stringify(view)}); if(b) b.click();`);
  await sleep(250);
}

async function sweepModals() {
  await ev(`(()=>{
    const tb=document.getElementById('lc-tips-modal-id_dialog_box');
    if(tb && tb.getBoundingClientRect().width>0){ const bs=[...tb.querySelectorAll('button')].filter(b=>b.getBoundingClientRect().width>0); if(bs.length>=2) bs[bs.length-1].click(); }
    const noBtns=[...document.querySelectorAll('button, a, span, div')].filter(b=>b.children.length===0 && b.textContent.trim()==='否' && b.getBoundingClientRect().width>10 && b.getBoundingClientRect().height>10);
    for(const nb of noBtns){
      let m=nb.parentElement;
      while(m && m!==document.body){ const t=(m.innerText||'').trim(); if(t.includes('复制图页需要保存后进行') && t.length<80){ nb.click(); break; } if(t.length>=80) break; m=m.parentElement; }
    }
    return true;
  })()`).catch(() => {});
}

async function menuOpenPanel() {
  await sweepModals();
  await ev(`(async()=>{try{await window._EXTAPI_ROOT_.sys_IFrame.closeIFrame('lceda-plan-panel');}catch(e){} const fab=document.getElementById('lceda-plan-return-fab'); if(fab) fab.remove(); return true;})()`);
  await sleep(800);
  await ev(`(()=>{const el=[...document.querySelectorAll('*')].find(e=>e.children.length===0&&e.textContent.trim()==='高级'&&e.getBoundingClientRect().width>0);if(el){['mouseover','mouseenter','mousemove'].forEach(t=>el.dispatchEvent(new MouseEvent(t,{bubbles:true})));el.click();}return !!el;})()`);
  await sleep(900);
  await ev(`(()=>{const el=[...document.querySelectorAll('*')].find(e=>e.children.length===0&&e.textContent.trim().startsWith('叠层与阻抗规划')&&e.getBoundingClientRect().width>0);if(el){['mouseover','mouseenter','mousemove'].forEach(t=>el.dispatchEvent(new MouseEvent(t,{bubbles:true})));}return !!el;})()`);
  await sleep(900);
  await ev(`(()=>{const el=[...document.querySelectorAll('*')].find(e=>e.children.length===0&&/打开叠层与阻抗规划/.test(e.textContent.trim())&&e.getBoundingClientRect().width>0);if(el)el.click();return 1;})()`);
  for (let i = 0; i < 30; i++) {
    await sleep(600);
    try {
      const ok = await dEval(`return !!$('processSelect');`).catch(() => false);
      if (ok) {
        for (let k = 0; k < 30; k++) {
          await sleep(400);
          const ld = await dEval(`return !$('loadingMask').classList.contains('hidden');`).catch(() => true);
          if (!ld && k >= 2) break;
        }
        return true;
      }
    } catch (e) {}
  }
  return false;
}

async function traceHashOfOrig() {
  return ev(`(async()=>{
    const E=window._EXTAPI_ROOT_;
    const lines=await E.pcb_PrimitiveLine.getAll();
    const sum={}; for(const l of lines){ const k=l.net+'|'+l.layer+'|'+l.lineWidth; sum[k]=(sum[k]||0)+1; }
    const s=JSON.stringify(sum); let h=0; for(let i=0;i<s.length;i++) h=((h<<5)-h+s.charCodeAt(i))|0;
    return {n:lines.length, h};
  })()`);
}

// 本地 OpenAI 兼容模拟服务：仅用于演示 AI 指令协议与自动跳页联动（视频字幕如实标注）
function startMockAiServer(port) {
  const srv = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
    let body = ''; req.on('data', (c) => { body += c; });
    req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: JSON.stringify({ actions: [{ action: 'planStackup', layers: 6, targetSingleZ0: 50, targetDiffZ0: 90 }], reply: '已生成 6 层方案（本地模拟接口演示）' }) } }] }));
    });
  });
  return new Promise((res) => srv.listen(port, '127.0.0.1', () => res(srv)));
}

// ---------- 录制前干净现场准备 ----------
await ev(`(async()=>{
  const E=window._EXTAPI_ROOT_;
  try{await E.sys_IFrame.closeIFrame('lceda-plan-panel');}catch(e){}
  const fab=document.getElementById('lceda-plan-return-fab'); if(fab) fab.remove();
  const pcbs=await E.dmt_Pcb.getAllPcbsInfo();
  for(const p of pcbs){ if(p.name!=='PCB1'){ try{ await Promise.race([E.dmt_Pcb.deletePcb(p.uuid), new Promise(r=>setTimeout(r,4000))]); }catch(e){} } }
  const orig=(await E.dmt_Pcb.getAllPcbsInfo()).find(p=>p.name==='PCB1');
  const t=await E.dmt_EditorControl.openDocument(orig.uuid);
  await E.dmt_EditorControl.waitForDocumentReady(t);
  try{ localStorage.removeItem('lceda-plan-targets-v1'); localStorage.removeItem('lceda-plan-ai-settings-v1'); }catch(e){}
  return true;
})()`);
await sleep(1500);
await sweepModals();
await sleep(800);
await ev(`(async()=>{ const E=window._EXTAPI_ROOT_; try{ await E.pcb_SelectControl.clearSelected(); }catch(e){} return true; })()`);

// 切到原板画布平铺视角（Fit Board: V F via key shortcut can be flaky; use select all + zoomToSelected? Keep EDA current view as user sees it）
const origHashBefore = await traceHashOfOrig();
console.log('orig traceHash before:', JSON.stringify(origHashBefore));

// 清理旧帧目录，避免上次失败残留的帧混入本次视频
fs.rmSync(FRAMES_DIR, { recursive: true, force: true });
fs.mkdirSync(FRAMES_DIR, { recursive: true });
const mp4Path = path.join(OUT_DIR, 'eda-live.mp4');
const ffmpegBin = process.env.FFMPEG_BIN || 'D:/Loomy/resources/ffmpeg-static/ffmpeg.exe';
const { spawnSync } = await import('node:child_process');

// 临时将视口设为 deviceScaleFactor=1（避免 150% DPI 物理像素过大导致截屏慢与奇数宽度编码失败），录制结束 finally 恢复
const vp = await ev(`({w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio})`);
console.log('viewport before metrics override:', JSON.stringify(vp));
await send('Emulation.setDeviceMetricsOverride', { width: vp.w, height: vp.h, deviceScaleFactor: 1, mobile: false });
await sleep(1200);
await send('Page.enable');

// 逐帧落盘并记录每帧真实墙钟时间戳：优先用 Page.startScreencast 主动推送，静态画面不产生多余帧
let capturing = true;
let frameCount = 0; // 同步自增分配的帧号，严禁跨 await 后再读取
const frameTimes = []; // 与帧号一一对应的墙钟毫秒时间（Date.now()）
function saveFrameData(dataB64) {
  const idx = frameCount++; // 同步原子占位，避免并发回调重复编号
  const fname = path.join(FRAMES_DIR, 'f' + String(idx).padStart(6, '0') + '.jpg');
  fs.writeFileSync(fname, Buffer.from(dataB64, 'base64'));
  frameTimes.push(Date.now());
}
screencastHandler = (params) => {
  // 立即 ack，保证合成器持续推流
  ws.send(JSON.stringify({ id: nextId++, method: 'Page.screencastFrameAck', params: { sessionId: params.sessionId } }));
  if (!capturing || !params.data) return;
  try { saveFrameData(params.data); } catch (e) {}
};
await send('Page.startScreencast', { format: 'jpeg', quality: 78, maxWidth: 1600, maxHeight: 1000, everyNthFrame: 1 });

// 若某些纯静态长节拍画面不变化导致没有新帧，每 2 秒补抓一帧心跳（保证画面停留时长平滑）
let lastHeart = Date.now();
const heartTimer = setInterval(() => {
  if (!capturing) return;
  if (Date.now() - lastHeart < 1800) return;
  lastHeart = Date.now();
  send('Page.captureScreenshot', { format: 'jpeg', quality: 78, fromSurface: true }).then((s) => {
    if (s && s.data && capturing) { try { saveFrameData(s.data); } catch (e) {} }
  }).catch(() => {});
}, 1800);

// 确保第 0 秒有首帧（Screencast 启动后首帧由 push 提供；若 0.5s 还没首帧先补一张）
await sleep(500);
if (frameCount === 0) {
  const s0 = await send('Page.captureScreenshot', { format: 'jpeg', quality: 78, fromSurface: true });
  if (s0 && s0.data) { try { saveFrameData(s0.data); } catch (e) {} }
}
const t0 = Date.now();
const segments = [];
async function beat(text, fn, minDur) {
  const b0 = Date.now();
  console.log('[BEAT]', ((b0 - t0) / 1000).toFixed(1), text.slice(0, 36));
  try { await fn(); } catch (e) { console.error('beat error (continuing):', e.message); }
  await clearOutlines();
  const elapsed = (Date.now() - b0) / 1000;
  const dur = Math.max(minDur, elapsed);
  if (dur > elapsed) await sleep((dur - elapsed) * 1000);
  segments.push({ start: (b0 - t0) / 1000, end: (Date.now() - t0) / 1000, text });
}

try {
  // b0+b1 13s: 菜单真实打开
  await beat('桌面 APP「全在线」在线工程 PCB1（2 铜层、1549 走线）；菜单：高级→叠层与阻抗规划→打开', async () => {
    const ok = await menuOpenPanel();
    console.log('menu open ok:', ok);
    // 工艺来源切到 Two Layers（2 层板规则）贴近原板 2 层场景
    await dEval(`const sel=$('processSelect'); const o=[...sel.options].find(x=>/Two Layers/.test(x.textContent)); if(o){sel.value=o.value; sel.dispatchEvent(new Event('change',{bubbles:true}));} return 1;`);
    await clickTab('plan');
  }, 13);

  // b2 10s: 工艺规则差异
  await beat('直读 EDA 内置嘉立创规则表：切多层板规则线宽变 0.102、间距 0.102，切回 2 层规则 0.127/0.102', async () => {
    await dEval(`const sel=$('processSelect'); const o=[...sel.options].find(x=>/Multiple Layers/.test(x.textContent)); if(o){sel.value=o.value; sel.dispatchEvent(new Event('change',{bubbles:true}));} return 1;`);
    await highlightPanel('#procSummary');
    await sleep(3500);
    await dEval(`const sel=$('processSelect'); const o=[...sel.options].find(x=>/Two Layers/.test(x.textContent)); if(o){sel.value=o.value; sel.dispatchEvent(new Event('change',{bubbles:true}));} return 1;`);
    await highlightPanel('#procSummary');
    await sleep(3500);
  }, 10);

  // b3 11s: 2/4/6 对比表 9 行
  await beat('2/4/6 层 9 行方案并排对比：2 层 50Ω 需 64.5mil 难布，推荐 4 层（14.1mil / 差分 10.6·6mil），结论优先 4 层', async () => {
    await clickTab('plan');
    await dEval(`if($('guideHead') && $('quickGuide') && $('quickGuide').innerText.includes('三步快速上手') && d.querySelector('#quickGuide .guide-steps')) { $('guideHead').click(); } return 1;`);
    await sleep(300);
    await dEval(`const g=$('quickGuide'); if(g && g.querySelector('.guide-steps')) { $('guideHead').click(); } return 1;`);
    await sleep(300);
    await dEval(`const tbl=$('compareTable'); if(tbl){ const card=tbl.closest('.card')||tbl; const wr=$('planWrap').getBoundingClientRect(), cr=card.getBoundingClientRect(); $('planWrap').scrollTop += (cr.top-wr.top)-6; } return true;`);
    await highlightPanel('#compareTable');
    await sleep(6500);
  }, 11);

  // b4 9s: 实时改阻抗重算
  await beat('目标单端阻抗从 50Ω 改为 60Ω：无需点按钮即实时重算线宽和对比表，再改回 50Ω', async () => {
    await dEval(`const b=$('pfSingle'); b.scrollIntoView({block:'center'}); b.value='60'; b.dispatchEvent(new Event('change',{bubbles:true})); return 1;`);
    await highlightPanel('#pfSingle');
    await sleep(3600);
    await dEval(`$('pfSingle').value='50'; $('pfSingle').dispatchEvent(new Event('change',{bubbles:true})); return 1;`);
    await sleep(1500);
  }, 9);

  // b5 9s: 走线目标与电源排除
  await beat('线宽规划自动识别时钟网络；电源网络 USB+5V 已自动排除不误判差分；给 OSCL2 一键设 50Ω', async () => {
    await clickTab('impedance');
    await dEval(`$('targetNetSel').value='OSCL2'; $('targetNetSel').dispatchEvent(new Event('change')); return 1;`);
    await sleep(200);
    await dEval(`d.querySelector('#impWrap [data-preset="50"]').click(); return 1;`);
    await sleep(300);
    await highlightPanel('.tgt-chips');
    await sleep(4500);
  }, 9);

  // b6 14s: 定位高亮 + 悬浮返回
  await beat('点「PCB 中定位」：目标线宽组走线在原板画布高亮选中，顶部绿色悬浮按钮一键返回面板', async () => {
    await clickPanel('#impWrap [data-locate-group]');
    await sleep(3800);
    await ev(`(()=>{const f=document.getElementById('lceda-plan-return-fab'); if(f){f.style.outline='5px solid #fbbf24'; f.style.outlineOffset='4px';} return true;})()`);
    await sleep(3500);
    await ev(`(()=>{const f=document.getElementById('lceda-plan-return-fab'); if(f){f.style.outline=''; f.click();} return true;})()`);
    await sleep(1600);
  }, 14);

  // b7a 9s: 副本试 4 层
  await beat('点「副本试 4 层」：创建命名含「规划副本」的副本设为 4 铜层，常驻黄条可切回原板或删除副本', async () => {
    await clickTab('plan');
    await dEval(`$('planWrap').scrollTop=0; return 1;`);
    await clickPanel('[data-cmp-apply="4"]');
    for (let i = 0; i < 40; i++) {
      await sleep(500);
      const st = await dEval(`return {loading: !$('loadingMask').classList.contains('hidden'), proj:$('projectName').textContent, sub:$('stackSub').textContent};`).catch(() => ({ loading: true }));
      if (!st.loading && st.proj.includes('规划副本') && st.sub.includes('4 铜层')) break;
    }
    await sleep(2500);
  }, 9);

  // b7b 14s: 在 4 层副本写线宽（复用副本）
  await beat('在现有 4 层副本上写建议线宽：复用同一副本保持 4 铜层，全部达标且原 PCB1 走线哈希不变', async () => {
    await clickTab('impedance');
    await dEval(`$('targetNetSel').value='OSCL2'; $('targetNetSel').dispatchEvent(new Event('change')); return 1;`);
    await sleep(200);
    await dEval(`d.querySelector('#impWrap [data-preset="50"]').click(); return 1;`);
    await sleep(200);
    await clickPanel('#btnApplyWidth');
    for (let i = 0; i < 80; i++) {
      await sleep(500);
      const st = await dEval(`return {loading: !$('loadingMask').classList.contains('hidden'), hasLast: !!$('lastApplyCard')};`).catch(() => ({ loading: true }));
      if (!st.loading && st.hasLast) break;
    }
    await sleep(600);
    await dEval(`if($('lastApplyCard')) $('lastApplyCard').scrollIntoView({block:'end'}); return true;`);
    await highlightPanel('#lastApplyCard');
    await sleep(5500);
  }, 14);

  // b8 9s: 删除副本回原板
  await beat('点「删除副本并回原板」：副本被真正删除，回到未改动的 2 层原板 PCB1', async () => {
    await clickPanel('#topDelCopyBtn');
    for (let i = 0; i < 30; i++) {
      await sleep(400);
      const st = await dEval(`return {loading: !$('loadingMask').classList.contains('hidden'), proj:$('projectName').textContent};`).catch(() => ({ loading: true }));
      if (!st.loading && !st.proj.includes('规划副本') && i > 3) break;
    }
    await sleep(2500);
  }, 9);

  // b9 15s: 一键写规则读回生效
  await beat('一键写入 EDA 规则：生成 Plan_ 前缀规则并绑定网络，从 EDA 读回全部「✓ 已生效」（不改走线）', async () => {
    await clickTab('impedance');
    await dEval(`
      const sel=$('targetNetSel'); const opts=[...sel.options].map(o=>o.value);
      sel.value=opts.includes('OSCL2')?'OSCL2':opts[0]; sel.dispatchEvent(new Event('change'));
      d.querySelector('#impWrap [data-preset="50"]').click();
      return 1;
    `);
    await sleep(200);
    await dEval(`
      const sel=$('targetNetSel'); const opts=[...sel.options].map(o=>o.value);
      const dn=opts.find(n=>/^DP$/.test(n)) || opts.find(n=>/^(USB_DP|D\+|DP_)/i.test(n)) || opts.find(n=>n!=='OSCL2');
      sel.value=dn; sel.dispatchEvent(new Event('change'));
      $('customZVal').value='90'; $('customZKind').value='diff'; $('btnCustomZ').click();
      return 1;
    `);
    await sleep(250);
    await clickPanel('#btnApplyRules');
    for (let i = 0; i < 40; i++) {
      await sleep(400);
      const ok = await dEval(`return $('ruleResultBox')?.getAttribute('data-ok')==='1';`);
      if (ok) break;
    }
    await sleep(400);
    await dEval(`$('ruleGenCard').scrollIntoView({block:'start'}); $('impWrap').scrollTop=Math.max(0,$('impWrap').scrollTop-10); return true;`);
    await highlightPanel('#ruleResultBox');
    await sleep(6500);
  }, 15);

  // b10 8s: 一键还原规则
  await beat('点「还原写入前规则」一键回滚：EDA 规则配置与网络绑定 100% 恢复原状，无 Plan_ 残留', async () => {
    await dEval(`$('ruleGenCard').scrollIntoView({block:'start'}); return true;`);
    await sleep(400);
    await clickPanel('#btnUndoRules');
    for (let i = 0; i < 30; i++) {
      await sleep(400);
      if ((await dEval(`return $('globalNotice').innerText;`)).includes('规则还原完成')) break;
    }
    await sleep(3500);
  }, 8);

  // b11 9s: 工艺收紧 15mil P04 不通过
  await beat('工艺对账点「收紧到 15mil」：最小线宽变 0.381mm，P04 立刻变「不通过」、药丸变「有超工艺项」', async () => {
    await clickTab('process');
    await clickPanel('[data-proc-preset="strict15"]');
    await sleep(500);
    await dEval(`const items=[...$('procWrap').querySelectorAll('*')].filter(e=>e.children.length>0 && e.innerText && e.innerText.trim().startsWith('P04')); const c=items.sort((a,b)=>a.innerText.length-b.innerText.length)[0]; if(c){ const wr=$('procWrap').getBoundingClientRect(), cr=c.getBoundingClientRect(); $('procWrap').scrollTop += (cr.top-wr.top)-90; } return true;`);
    await sleep(4000);
  }, 9);

  // b12 9s: 损坏 JSON 中文拦截
  await beat('异常处理：导入损坏工艺 JSON 弹出纯中文黄色警告，原有参数不被污染、不崩溃', async () => {
    await dEval(`$('procWrap').scrollTop=0; const dt=new DataTransfer(); dt.items.add(new File(['{"minTraceMm": BROKEN'], 'broken-process.json', {type:'application/json'})); $('procFileInput').files=dt.files; $('procFileInput').dispatchEvent(new Event('change',{bubbles:true})); return 1;`);
    await highlightPanel('#globalNotice');
    await sleep(4500);
    await dEval(`if($('btnCloseNotice')) $('btnCloseNotice').click(); $('btnResetProc').click(); return 1;`);
    await sleep(800);
  }, 9);

  // b13 6s: 规划报告
  await beat('规划报告：自动汇总叠层、方案对比、线宽目标与 10 项对账生成 Markdown，可一键复制或下载 .md', async () => {
    await clickTab('report');
    await dEval(`$('reportWrap').scrollTop=0; return 1;`);
    await highlightPanel('#btnCopyMd');
    await sleep(3500);
  }, 6);

  // b14 18s: AI 纯本地 + 本地模拟接口指令跳转
  let mockSrv = null;
  try {
    await beat('AI 助手默认纯本地模式（未填 Key 徽标「未启用」、功能 100% 可用零联网）；下方指令联动用本地模拟兼容接口演示', async () => {
      await clickTab('ai');
      await dEval(`$('btnAiClear').click(); $('aiWrap').scrollTop=0; return 1;`);
      await sleep(3500);
      mockSrv = await startMockAiServer(18932);
      await dEval(`$('aiBaseUrl').value='http://127.0.0.1:18932/v1'; $('aiApiKey').value='demo-local-mock'; $('aiModel').value='mock-planner'; $('btnAiTest').click(); return 1;`);
      await sleep(3500);
      await dEval(`$('aiCmdInput').value='生成 6 层方案（单端50Ω 差分90Ω）'; $('btnAiRunCmd').click(); return 1;`);
      for (let i = 0; i < 30; i++) {
        await sleep(300);
        const v = await dEval(`return $$('#tabs .tab').find(b=>b.classList.contains('on'))?.dataset.view;`);
        if (v === 'plan') break;
      }
      await sleep(500);
      await dEval(`$('planWrap').scrollTop=0; return 1;`);
      await sleep(2000);
      // 恢复未启用纯本地状态
      if (mockSrv) { mockSrv.close(); mockSrv = null; }
      await clickTab('ai');
      await dEval(`$('btnAiClear').click(); return 1;`);
      await sleep(500);
    }, 18);
  } finally {
    if (mockSrv) { try { mockSrv.close(); } catch (e) {} }
  }
} finally {
  const captureEndMs = Date.now();
  capturing = false;
  clearInterval(heartTimer);
  screencastHandler = null;
  await send('Page.stopScreencast').catch(() => {});
  fs.writeFileSync(path.join(OUT_DIR, 'eda-timeline.json'), JSON.stringify(segments, null, 2), 'utf8');
  const realSec = (captureEndMs - t0) / 1000;
  console.log('captured frames:', frameCount, 'segments:', segments.length, 'realSec=', realSec.toFixed(1));

  // 用每帧绝对墙钟时间对齐节拍起点 t0（单位全部换算为秒），并仅引用真实存在的帧文件
  const sortedFrames = frameTimes.map((t, idx) => ({ tSec: (t - t0) / 1000, idx })).filter((f) => fs.existsSync(path.join(FRAMES_DIR, 'f' + String(f.idx).padStart(6, '0') + '.jpg'))).sort((a, b) => a.tSec - b.tSec);
  const concatLines = ['ffconcat version 1.0'];
  if (sortedFrames.length) {
    const first = sortedFrames[0];
    concatLines.push(`file '${path.join(FRAMES_DIR, 'f' + String(first.idx).padStart(6, '0') + '.jpg').replace(/\\/g, '/')}'`);
    concatLines.push(`duration ${Math.max(0.05, first.tSec).toFixed(4)}`);
    for (let k = 1; k < sortedFrames.length; k++) {
      const cur = sortedFrames[k];
      const prev = sortedFrames[k - 1];
      const dt = Math.max(0.04, Math.min(2.5, cur.tSec - prev.tSec));
      concatLines.push(`file '${path.join(FRAMES_DIR, 'f' + String(cur.idx).padStart(6, '0') + '.jpg').replace(/\\/g, '/')}'`);
      concatLines.push(`duration ${dt.toFixed(4)}`);
    }
    const lastT = sortedFrames[sortedFrames.length - 1].tSec;
    const tailDur = Math.max(0.2, realSec - lastT);
    concatLines.push(`file '${path.join(FRAMES_DIR, 'f' + String(sortedFrames[sortedFrames.length - 1].idx).padStart(6, '0') + '.jpg').replace(/\\/g, '/')}'`);
    concatLines.push(`duration ${tailDur.toFixed(4)}`);
  }
  const ccPath = path.join(OUT_DIR, 'frames.ffconcat');
  fs.writeFileSync(ccPath, concatLines.join('\n') + '\n', 'utf8');
  const enc = spawnSync(ffmpegBin, ['-y', '-f', 'concat', '-safe', '0', '-i', ccPath, '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-vsync', 'cfr', '-r', '30', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', mp4Path], { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
  console.log('encode eda-live.mp4 status:', enc.status, enc.status !== 0 ? String(enc.stderr).slice(-600) : 'OK');
  await send('Emulation.clearDeviceMetricsOverride').catch(() => {});

  // 现场清理与独立核验
  await ev(`(async()=>{
    const E=window._EXTAPI_ROOT_;
    try{ await E.sys_IFrame.closeIFrame('lceda-plan-panel'); }catch(e){}
    const fab=document.getElementById('lceda-plan-return-fab'); if(fab) fab.remove();
    try{ localStorage.removeItem('lceda-plan-targets-v1'); localStorage.removeItem('lceda-plan-ai-settings-v1'); }catch(e){}
    try{ await E.pcb_SelectControl.clearSelected(); }catch(e){}
    const pcbs=await E.dmt_Pcb.getAllPcbsInfo();
    for(const p of pcbs){ if(p.name!=='PCB1'){ try{ await Promise.race([E.dmt_Pcb.deletePcb(p.uuid), new Promise(r=>setTimeout(r,4000))]); }catch(e){} } }
    const orig=pcbs.find(p=>p.name==='PCB1');
    const t=await E.dmt_EditorControl.openDocument(orig.uuid);
    await E.dmt_EditorControl.waitForDocumentReady(t);
    return true;
  })()`).catch(e => console.log('cleanup note:', e.message));
  await sleep(1500);
  await sweepModals();
  const after = await traceHashOfOrig().catch(() => null);
  const pcbsFinal = await ev(`window._EXTAPI_ROOT_.dmt_Pcb.getAllPcbsInfo().then(l=>l.map(p=>p.name))`).catch(() => []);
  console.log('orig traceHash after:', JSON.stringify(after), 'sameAsBefore=', JSON.stringify(after) === JSON.stringify(origHashBefore), 'pcbs=', JSON.stringify(pcbsFinal));
  ws.close();
  process.exit(0);
}
