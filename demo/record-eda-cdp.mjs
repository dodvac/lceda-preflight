// 真机录屏脚本：需要先用 --remote-debugging-port=9223 启动嘉立创EDA 并打开测试工程，且已导入本扩展。
// 通过 CDP 每帧 Page.captureScreenshot 抓取真实 Chromium 画面并按实际时间戳合成 eda-live.mp4 与 eda-timeline.json。
// 可选环境变量：DEMO_OUT（输出目录，默认 D:/plan-work/video-build）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, execSync } from 'node:child_process';

const REPO_ROOT = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const OUT_DIR = process.env.DEMO_OUT || path.join(REPO_ROOT, 'demo', '.build');
const FRAMES_DIR = OUT_DIR + '/frames';
fs.rmSync(FRAMES_DIR, { recursive: true, force: true });
fs.mkdirSync(FRAMES_DIR, { recursive: true });
const MP4 = OUT_DIR + '/eda-live.mp4';
const ff = process.env.FFMPEG || (fs.existsSync('D:/Loomy/resources/ffmpeg-static/ffmpeg.exe') ? 'D:/Loomy/resources/ffmpeg-static/ffmpeg.exe' : 'ffmpeg');

// 最大化 EDA 并置前
execSync(`powershell -NoProfile -Command "$sig='[DllImport(\\"user32.dll\\")] public static extern bool ShowWindowAsync(IntPtr hWnd, int n); [DllImport(\\"user32.dll\\")] public static extern bool SetForegroundWindow(IntPtr hWnd);'; Add-Type -MemberDefinition $sig -Name W -Namespace U; $p=Get-Process lceda-pro | Where-Object {$_.MainWindowHandle -ne 0} | Select-Object -First 1; [U.W]::ShowWindowAsync($p.MainWindowHandle,3)|Out-Null; Start-Sleep -Milliseconds 300; [U.W]::SetForegroundWindow($p.MainWindowHandle)|Out-Null"`, { stdio: 'ignore' });

const list = await fetch('http://127.0.0.1:9223/json/list').then((r) => r.json());
const page = list.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
let id = 1; const pend = new Map();
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
});
function send(method, params = {}) {
  const i = id++;
  return new Promise((res, rej) => {
    const timer = setTimeout(() => { if (pend.has(i)) { pend.delete(i); rej(new Error('timeout ' + method)); } }, 60000);
    pend.set(i, (m) => { clearTimeout(timer); (m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result)); });
    ws.send(JSON.stringify({ id: i, method, params }));
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function ev(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error('EXC ' + JSON.stringify(r.exceptionDetails).slice(0, 260));
  return r.result && r.result.value;
}
const D = `(function(){const f=[...document.querySelectorAll('iframe')].find(x=>{try{return x.contentDocument&&x.contentDocument.querySelector('.brand-text strong');}catch(e){return false;}});return f?f.contentDocument:null;})()`;

// 预清理（在已有扩展 iframe 中拿 eda）
await ev(`(async()=>{
  const f=[...document.querySelectorAll('iframe')].find(x=>{try{return x.contentWindow&&x.contentWindow.eda;}catch(e){return false;}});
  if(f){
    const E=f.contentWindow.eda;
    try{await E.sys_IFrame.closeIFrame('lceda-plan-panel');}catch(e){}
    const pcbs=await E.dmt_Pcb.getAllPcbsInfo();
    const orig=pcbs.find(p=>p.name==='PCB1');
    for(const p of pcbs){if(p.name!=='PCB1'){try{await E.dmt_Pcb.deletePcb(p.uuid);}catch(e){}}}
    const t=await E.dmt_EditorControl.openDocument(orig.uuid);
    await E.dmt_EditorControl.waitForDocumentReady(t);
    await new Promise(r=>setTimeout(r,800));
  }
  // 关掉标签栏残留的 PCB1_ 页签
  const tabs=[...document.querySelectorAll('div,li,span')].filter(e=>e.children.length>0 && e.childElementCount<=6 && /^\\*?PCB1_/.test(e.textContent.trim()) && e.textContent.trim().length<12);
  for(const t of tabs){
    const closeBtn=t.querySelector('[class*=close]') || [...t.querySelectorAll('span,svg,i')].find(x=>x.textContent==='×');
    if(closeBtn){closeBtn.dispatchEvent(new MouseEvent('click',{bubbles:true}));await new Promise(r=>setTimeout(r,200));}
  }
  await E__HIDE_MENUS_PLACEHOLDER;
  return 1;
})()`.replace('await E__HIDE_MENUS_PLACEHOLDER;', '')).catch((e) => console.log('preclean note:', e.message));

// 按 Esc 收起任何残留菜单，点击 PCB1 标签切回原板
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
await ev(`(()=>{const t=[...document.querySelectorAll('*')].find(e=>e.children.length===0&&e.textContent.trim()==='PCB1'&&e.getBoundingClientRect().y<140&&e.getBoundingClientRect().y>70);if(t){const r=t.getBoundingClientRect();t.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:r.x+r.width/2,clientY:r.y+r.height/2}));}return !!t;})()`);
await sleep(1500);

const frames = [];
let capturing = true, fIdx = 0;
const t0 = Date.now();
async function captureLoop() {
  while (capturing) {
    const t = (Date.now() - t0) / 1000;
    fIdx++;
    const file = `f-${String(fIdx).padStart(5, '0')}.jpg`;
    try {
      const r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 80, fromSurface: true });
      fs.writeFileSync(`${FRAMES_DIR}/${file}`, Buffer.from(r.data, 'base64'));
      frames.push({ file, t });
    } catch (e) {
      console.log('capture err:', e.message.slice(0, 80));
      await sleep(100);
    }
    await sleep(20);
  }
}
const loopP = captureLoop();
const elapsed = () => (Date.now() - t0) / 1000;

async function clickPanel(sel) {
  const r = await ev(`(()=>{const d=${D};const b=d&&d.querySelector(${JSON.stringify(sel)});if(!b)return 'notfound:'+${JSON.stringify(sel)};
    b.scrollIntoView({block:'nearest',behavior:'instant'});
    b.style.transition='outline .15s';b.style.outline='3px solid #fbbf24';b.style.outlineOffset='2px';
    setTimeout(()=>{try{b.style.outline='';}catch(e){}},1400);
    b.click();return 'ok';})()`);
  if (r !== 'ok') console.log('  clickPanel MISS:', r);
  return r;
}

async function menuOpenPanel() {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(300);
  await ev(`(()=>{const el=[...document.querySelectorAll('*')].find(e=>e.children.length===0&&e.textContent.trim()==='高级');if(el){el.click();return 'ok';}return 'nf';})()`);
  await sleep(800);
  await ev(`(()=>{const el=[...document.querySelectorAll('*')].find(e=>e.children.length===0&&e.textContent.trim()==='叠层与阻抗规划');if(el){['mouseover','mouseenter','mousemove'].forEach(t=>el.dispatchEvent(new MouseEvent(t,{bubbles:true})));return 'hover';}return 'nf-sub';})()`);
  await sleep(900);
  const r = await ev(`(()=>{const el=[...document.querySelectorAll('*')].find(e=>e.children.length===0&&/打开叠层与阻抗规划/.test(e.textContent.trim()));if(el){el.click();return 'clicked-open';}return 'nf-open';})()`);
  console.log('  menu open result:', r);
}

const segments = [];
let lastEnd = 0;
async function beat(text, fn, minDur) {
  const start = Math.max(elapsed(), lastEnd);
  console.log(`[${start.toFixed(1)}s] ${text.slice(0, 40)}`);
  const seg = { start, end: start + minDur, text };
  segments.push(seg);
  await sleep(Math.max(0, (start - elapsed()) * 1000));
  try { await fn(); } catch (e) { console.log('  step err:', e.message.slice(0, 150)); }
  const cur = elapsed();
  await sleep(Math.max(0, (Math.max(cur, start + minDur) - cur) * 1000));
  seg.end = (Date.now() - t0) / 1000;
  lastEnd = seg.end;
}

await beat('【操作演示】真实工程「四路TB6612电机」原 PCB1：2 层板，390 段走线。下面从菜单打开扩展。', async () => {
  await sleep(4000);
}, 5.5);

await beat('菜单路径：高级 → 叠层与阻抗规划 → 打开叠层与阻抗规划。', async () => {
  await menuOpenPanel();
  for (let i = 0; i < 20; i++) { await sleep(700); if (await ev(`(()=>{const d=${D};return d && d.querySelector('#footStatus').textContent.includes('走线');})()`)) break; }
  await sleep(2000);
}, 13);

await beat('自动读取真实叠层：Top 0.035mm、FR4 介质 1.51mm (εr4.5)、Bottom 0.035mm，合计 1.6mm；无需手工输入参数。', async () => {
  await clickPanel('#tabs .tab[data-view="plan"]');
  await sleep(1500);
}, 6);

await beat('工艺来源直读 EDA 内置嘉立创规则表（6 套）。当前 2 层板规则最小线宽 0.127mm。', async () => {
  await ev(`(()=>{const d=${D};const s=d.querySelector('#processSelect');s.style.outline='3px solid #fbbf24';setTimeout(()=>s.style.outline='',3500);return 1;})()`);
}, 5.5);

await beat('条件变化①：切换工艺来源为「多层板规则」，最小线宽下限立即从 0.127mm 变为 0.102mm。', async () => {
  await ev(`(()=>{const d=${D};const s=d.querySelector('#processSelect');const o=[...s.options].find(x=>x.textContent.includes('Multiple Layers'));s.value=o.value;s.dispatchEvent(new Event('change',{bubbles:true}));return 1;})()`);
}, 6);

await beat('切回 2 层板规则（最小线宽 0.127mm），看板层结构规划方案。', async () => {
  await ev(`(()=>{const d=${D};const s=d.querySelector('#processSelect');const o=[...s.options].find(x=>x.textContent.includes('Two Layers'));s.value=o.value;s.dispatchEvent(new Event('change',{bubbles:true}));return 1;})()`);
}, 4.5);

await beat('板层规划：2 层 1.6mm 板控 50Ω 线宽需 2.75mm 布不下；推荐 4 层 0.21mm PP：50Ω=14.1mil、90Ω 差分 10.6/6mil。', async () => {
  await clickPanel('#tabs .tab[data-view="plan"]');
  await sleep(1000);
  await ev(`(()=>{const d=${D};d.querySelector('#planWrap').scrollTop=240;return 1;})()`);
  await sleep(2500);
  await ev(`(()=>{const d=${D};d.querySelector('#planWrap').scrollTop=0;return 1;})()`);
}, 9);

await beat('条件变化②：单端目标从 50Ω 改为 70Ω 点「生成叠层方案」，线宽实时重算；随后改回 50Ω。', async () => {
  await ev(`(()=>{const d=${D};const inp=d.querySelector('#pfSingle');inp.value=70;inp.style.outline='3px solid #fbbf24';return 1;})()`);
  await sleep(1500);
  await clickPanel('#btnGenPlan');
  await sleep(4200);
  await ev(`(()=>{const d=${D};const inp=d.querySelector('#pfSingle');inp.value=50;inp.style.outline='';d.querySelector('#btnGenPlan').click();return 1;})()`);
  await sleep(2500);
}, 10.5);

await beat('线宽规划：实算每条走线阻抗。给网络 BO1 设目标 50Ω、BO2 设目标 60Ω，显示超差与建议线宽。', async () => {
  await clickPanel('#tabs .tab[data-view="impedance"]');
  await sleep(800);
  await ev(`(()=>{const d=${D};const s=d.querySelector('#targetNetSel');s.value='BO1';s.style.outline='3px solid #fbbf24';return 1;})()`);
  await sleep(700);
  await clickPanel('[data-preset="50"]');
  await sleep(1500);
  await ev(`(()=>{const d=${D};const s=d.querySelector('#targetNetSel');s.value='BO2';return 1;})()`);
  await sleep(500);
  await clickPanel('[data-preset="60"]');
  await ev(`(()=>{const d=${D};const s=d.querySelector('#targetNetSel');s.style.outline='';d.querySelector('#impWrap').scrollTop=0;return 1;})()`);
}, 10);

await beat('安全闭环：点击「在副本应用建议线宽并复验」——只复制原 PCB 到副本上改线宽，改完立即重读复验，原板不动。', async () => {
  await ev(`(()=>{const d=${D};d.querySelector('#applyScope').value='controlled';return 1;})()`);
  await clickPanel('#btnApplyWidth');
  for (let i = 0; i < 40; i++) {
    await sleep(1000);
    if (await ev(`(()=>{const d=${D};return d.querySelector('#impWrap').innerText.includes('副本应用与复验记录');})()`)) break;
  }
  await sleep(3500);
}, 22);

await beat('复验结果：BO1 由 84.7Ω / 108Ω 改为 50Ω，BO2 改为 60Ω，改后阻抗精准命中目标。', async () => {
  await ev(`(()=>{const d=${D};d.querySelector('#impWrap').scrollTop=60;return 1;})()`);
}, 6);

await beat('验证原板保护：点击「切回原 PCB 查看」，原 PCB1 仍是 2 层、线宽完全没改。', async () => {
  await clickPanel('#btnBackOrig');
  await sleep(5000);
}, 9);

const scrollP04Expr = `(function(){const d=${D};const w=d.querySelector('#procWrap');const items=[...w.querySelectorAll('*')].filter(e=>e.children.length>0&&e.innerText&&e.innerText.trim().startsWith('P04'));const card=items.sort((a,b)=>a.innerText.length-b.innerText.length)[0];if(card){const wr=w.getBoundingClientRect();const cr=card.getBoundingClientRect();w.scrollTop += (cr.top - wr.top) - 12;}return !!card;})()`;

await beat('工艺对账：10 项参数对照嘉立创规则。下方 P04 最小线宽 0.254mm（10mil）当前判定「通过」。', async () => {
  await clickPanel('#tabs .tab[data-view="process"]');
  await sleep(600);
  await ev(scrollP04Expr);
  await sleep(2500);
}, 6);

await beat('条件变化③：点击「收紧到 15mil (0.381mm)」，P04 立即变「不通过」，顶部药丸同步变为「有超工艺项」。', async () => {
  await clickPanel('[data-proc-preset="strict15"]');
  await sleep(1000);
  await ev(scrollP04Expr);
  await sleep(4500);
}, 8.5);

await beat('恢复默认后 P04 恢复「通过」（黄框处为「PCB 中定位」按钮，可跳转缩放到问题走线）。', async () => {
  await clickPanel('[data-proc-preset="reset"]');
  await sleep(1200);
  await ev(scrollP04Expr);
  await ev(`(()=>{const d=${D};const items=[...d.querySelectorAll('#procWrap *')].filter(e=>e.children.length>0&&e.innerText&&e.innerText.trim().startsWith('P04'));const card=items.sort((a,b)=>a.innerText.length-b.innerText.length)[0];if(card){const b=[...card.querySelectorAll('button')].find(x=>x.innerText.includes('定位'));if(b){b.style.outline='3px solid #fbbf24';setTimeout(()=>b.style.outline='',3500);}}return 1;})()`);
  await sleep(3500);
}, 6.5);

await beat('异常处理①：导入损坏的工艺 JSON 文件，顶部立即出现黄色中文警告横幅，不崩溃、不污染有效工艺参数。', async () => {
  await ev(`(()=>{const d=${D};d.querySelector('#procWrap').scrollTop=0;const inp=d.querySelector('#procFileInput');
    const dt=new DataTransfer();dt.items.add(new File(['{"minTraceMm":0.15, BROKEN_JSON'], 'broken-process.json', {type:'application/json'}));
    inp.files=dt.files;inp.dispatchEvent(new Event('change',{bubbles:true}));
    const bn=d.querySelector('#globalNotice');if(bn)bn.style.outline='3px solid #fbbf24';setTimeout(()=>{const b=d.querySelector('#globalNotice');if(b)b.style.outline='';},3500);
    return 1;})()`);
  await sleep(5500);
}, 9);

await beat('规划报告：自动汇总叠层、板层方案、走线线宽与工艺对账，支持一键复制 Markdown 或下载 .md。', async () => {
  await clickPanel('#tabs .tab[data-view="report"]');
  await sleep(2500);
}, 7);

capturing = false;
await loopP;
console.log('captured frames:', frames.length, 'over', elapsed().toFixed(1), 's');

// 生成 concat 列表并按精确时间戳合成 25fps 视频
let listTxt = '';
for (let i = 0; i < frames.length; i++) {
  const dur = i + 1 < frames.length ? Math.max(0.01, frames[i + 1].t - frames[i].t) : 0.6;
  listTxt += `file '${frames[i].file}'\nduration ${dur.toFixed(4)}\n`;
}
listTxt += `file '${frames[frames.length - 1].file}'\n`;
fs.writeFileSync(`${FRAMES_DIR}/concat.txt`, listTxt);
fs.writeFileSync(`${OUT_DIR}/eda-timeline.json`, JSON.stringify({ total: elapsed(), segments }, null, 2));

await new Promise((res, rej) => {
  const p = spawn(ff, ['-y', '-f', 'concat', '-safe', '0', '-i', `${FRAMES_DIR}/concat.txt`, '-vf', 'scale=1280:800,fps=25', '-c:v', 'libx264', '-preset', 'fast', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', MP4], { stdio: 'ignore' });
  p.on('exit', (c) => (c === 0 ? res() : rej(new Error('encode failed ' + c))));
});
console.log('encoded eda-live.mp4');

// 后清理副本
await ev(`(async()=>{
  const f=[...document.querySelectorAll('iframe')].find(x=>{try{return x.contentWindow&&x.contentWindow.eda;}catch(e){return false;}});
  if(f){
    const E=f.contentWindow.eda;
    try{await E.sys_IFrame.closeIFrame('lceda-plan-panel');}catch(e){}
    const pcbs=await E.dmt_Pcb.getAllPcbsInfo();
    for(const p of pcbs){if(p.name!=='PCB1'){try{await E.dmt_Pcb.deletePcb(p.uuid);}catch(e){}}}
    const orig=pcbs.find(p=>p.name==='PCB1');
    const t=await E.dmt_EditorControl.openDocument(orig.uuid);
    await E.dmt_EditorControl.waitForDocumentReady(t);
  }
  return 1;
})()`).catch((e) => console.log('postclean note:', e.message));
ws.close();
process.exit(0);
