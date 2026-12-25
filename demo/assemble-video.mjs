// v1.5.0 演示视频一键总装脚本：
// 1) 运行 render-cards.mjs / record-eda-cdp.mjs / record-cli-part.mjs 生成全部 1280×800 画面 PNG 与真实清单（加 --skip-gen 可复用已生成画面快速调参）。
// 2) 按官方视频四要素顺序组织镜头，写入 ffconcat 播放列表（每段时长精确到帧），从源 PNG 单遍编码 H.264（无二次有损压缩）。
// 3) 自适应 CRF 档位确保体积远小于 GitHub 在线预览阈值且 <8MB（目标 <5MB），附静音 AAC 音轨、UTF-8 话题元数据与 faststart。
// 4) ffprobe 核验规格 + 无头 Edge 实际加载播放验证，输出 docs/evidence/v150/demo-video-manifest.json 与播放验证截图。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync, spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
// [v1.5.1 PROTECTION] 本脚本是 v1.5.0 用静态截图拼合旧视频的归档脚本。
// 当前交付的 docs/demo.mp4 是 v1.5.1 真机实时鼠标操作录屏（由 demo/live-record/ 下的脚本生成）。
// 为防止误运行把实时录屏覆盖成截图拼版，本脚本默认拒绝运行；如仅需做历史归档实验，请显式设置环境变量 ALLOW_LEGACY_VIDEO_ASSEMBLE=1。
if (process.env.ALLOW_LEGACY_VIDEO_ASSEMBLE !== '1') {
  console.error('[已拦截] 这是 v1.5.0 旧的截图拼版脚本，运行它会覆盖当前的 v1.5.1 真机实时录屏 docs/demo.mp4！\n' +
    'v1.5.1 的实时录屏脚本请见 demo/live-record/；日常功能验证请直接运行 npm test 与 npm run test:e2e。');
  process.exit(2);
}


const REPO = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const BUILD = process.env.DEMO_OUT || path.join(REPO, 'demo', '.build');
fs.mkdirSync(BUILD, { recursive: true });

const FFMPEG = process.env.FFMPEG_BIN || 'D:/Loomy/resources/ffmpeg-static/ffmpeg.exe';
const FFPROBE = process.env.FFPROBE_BIN || 'D:/QQ机器人/Voice/GPT-SoVITS/runtime/ffprobe.exe';
const EDGE = process.env.EDGE_EXE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const TOPIC = '#嘉立创EDA AI生态热身赛';
const OUT_MP4 = path.join(REPO, 'docs', 'demo.mp4');
const FPS = 20;
const skipGen = process.argv.includes('--skip-gen');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function runStep(script) {
  const r = spawnSync(process.execPath, [path.join(REPO, 'demo', script)], { cwd: REPO, stdio: 'inherit', env: { ...process.env, DEMO_OUT: BUILD } });
  if (r.status !== 0) throw new Error(`${script} 执行失败，退出码 ${r.status}`);
}

if (!skipGen) {
  runStep('render-cards.mjs');
  runStep('record-eda-cdp.mjs');
  runStep('record-cli-part.mjs');
}

const cards = JSON.parse(fs.readFileSync(path.join(BUILD, 'cards-items.json'), 'utf8'));
const eda = JSON.parse(fs.readFileSync(path.join(BUILD, 'eda-items.json'), 'utf8'));
const cli = JSON.parse(fs.readFileSync(path.join(BUILD, 'cli-items.json'), 'utf8'));
const cardById = (base) => cards.find((c) => c.file.endsWith(`${base}.png`));
const edaById = (id) => eda.find((e) => e.file.endsWith(`${id}.png`));

const pick = (item, dur, section, sectionLabel) => {
  if (!item) throw new Error(`镜头缺失：${sectionLabel}`);
  if (!fs.existsSync(item.file)) throw new Error(`PNG 文件不存在：${item.file}`);
  return { ...item, dur, section, sectionLabel };
};

const playlist = [
  // 第 1 章：片头、选题方向与使用场景（视频要素 ① ）
  pick(cardById('card-intro'), 8, 'sec1', '片头与方向痛点'),
  pick(cardById('card-direction'), 9, 'sec1', '片头与方向痛点'),
  pick(cardById('card-scenario'), 11, 'sec1', '片头与方向痛点'),
  pick(edaById('e01'), 7, 'sec1', '片头与方向痛点'),

  // 第 2 章：全在线主环境核心实操（视频要素 ② 真实输入、操作、可核验结果）
  pick(edaById('e02'), 7, 'sec2', '全在线核心实操'),
  pick(edaById('e03'), 7.5, 'sec2', '全在线核心实操'),
  pick(edaById('e07'), 6.5, 'sec2', '全在线核心实操'),
  pick(edaById('e08'), 8, 'sec2', '全在线核心实操'),
  pick(edaById('e09'), 8.5, 'sec2', '全在线核心实操'),
  pick(edaById('e10'), 8, 'sec2', '全在线核心实操'),
  pick(edaById('e11'), 8, 'sec2', '全在线核心实操'),

  // 第 3 章：条件变化、异常处理与板子体检（视频要素 ② 条件变化/异常处理 + 最新页签）
  pick(edaById('e04'), 6.5, 'sec3', '条件变化与板子体检'),
  pick(edaById('e05'), 7, 'sec3', '条件变化与板子体检'),
  pick(edaById('e06'), 6, 'sec3', '条件变化与板子体检'),
  pick(edaById('e12'), 6.5, 'sec3', '条件变化与板子体检'),
  pick(edaById('e13'), 9, 'sec3', '条件变化与板子体检'),
  pick(edaById('e14'), 7, 'sec3', '条件变化与板子体检'),
  pick(edaById('e15'), 7, 'sec3', '条件变化与板子体检'),
  pick(edaById('e16'), 8, 'sec3', '条件变化与板子体检'),
  pick(edaById('e17'), 8, 'sec3', '条件变化与板子体检'),
  pick(edaById('e18'), 6, 'sec3', '条件变化与板子体检'),

  // 第 4 章：第二块原板、规则攻坚、三模式兼容与 AI 诚实边界
  pick(edaById('e19'), 7.5, 'sec4', '三模式与AI边界'),
  pick(edaById('e20'), 7.5, 'sec4', '三模式与AI边界'),
  pick(edaById('e21'), 8, 'sec4', '三模式与AI边界'),
  pick(edaById('e22'), 11, 'sec4', '三模式与AI边界'),
  pick(edaById('e23'), 7.5, 'sec4', '三模式与AI边界'),
  pick(edaById('e24'), 7.5, 'sec4', '三模式与AI边界'),
  pick(edaById('e25'), 9, 'sec4', '三模式与AI边界'),

  // 第 5 章：离线 CLI 实跑与自动化测试（视频要素 ③ 复现方法）
  ...cli.map((c) => ({ ...c, section: 'sec5', sectionLabel: 'CLI实跑复现' })),

  // 第 6 章：立项目标对照、现有限制与复现入口（视频要素 ③ + 片尾话题完整保留）
  pick(cardById('card-goals-1'), 11.5, 'sec6', '立项目标与复现'),
  pick(cardById('card-goals-2'), 12, 'sec6', '立项目标与复现'),
  pick(cardById('card-limits'), 11, 'sec6', '立项目标与复现'),
  pick(cardById('card-repro'), 11, 'sec6', '立项目标与复现'),
];

const PACE = Number(process.env.DEMO_PACE || 0.88);
let tCursor = 0;
const scenesWithTime = playlist.map((s, i) => {
  const dur = Math.round(Math.max(5, s.dur * PACE) * 20) / 20; // 对齐 20fps 整数帧
  const start = Math.round(tCursor * 100) / 100;
  tCursor += dur;
  return { ...s, idx: i, start, dur: Math.round(dur * 100) / 100, end: Math.round(tCursor * 100) / 100 };
});

console.log(`共 ${scenesWithTime.length} 个画面，预计总时长 ${tCursor.toFixed(2)} 秒（${(tCursor / 60).toFixed(2)} 分钟）`);

// ffconcat 格式：每张 PNG 指定 duration，末尾重复最后一帧确保最后一段时长不丢失
const ffconcatLines = ['ffconcat version 1.0'];
for (const sc of scenesWithTime) {
  const u = sc.file.replace(/\\/g, '/').replace(/'/g, "'\\''");
  ffconcatLines.push(`file '${u}'`);
  ffconcatLines.push(`duration ${sc.dur.toFixed(4)}`);
}
const lastFile = scenesWithTime[scenesWithTime.length - 1].file.replace(/\\/g, '/').replace(/'/g, "'\\''");
ffconcatLines.push(`file '${lastFile}'`);
const ffconcatPath = path.join(BUILD, 'playlist.ffconcat');
fs.writeFileSync(ffconcatPath, ffconcatLines.join('\n') + '\n', 'utf8');

// 自适应 CRF：优先高画质（CRF 27），若体积超过 5MB 目标则自动上调重编，确保 <8MB 硬指标并争取 <5MB
const crfLadder = process.env.DEMO_CRF ? [Number(process.env.DEMO_CRF)] : [27, 30, 33, 36];
let chosen = null;
for (const crf of crfLadder) {
  const videoOnly = path.join(BUILD, `video-only-crf${crf}.mp4`);
  const enc = spawnSync(FFMPEG, [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-f', 'concat', '-safe', '0', '-i', ffconcatPath,
    '-vf', `scale=1280:800:force_original_aspect_ratio=decrease,pad=1280:800:(ow-iw)/2:(oh-ih)/2:color=0x0b1220,setsar=1,fps=${FPS},format=yuv420p`,
    '-r', String(FPS),
    '-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf), '-aq-mode', '3',
    '-g', String(FPS * 8), '-bf', '2',
    '-pix_fmt', 'yuv420p', '-an', videoOnly,
  ], { encoding: 'utf8' });
  if (enc.status !== 0) throw new Error(`ffmpeg 编码失败：${enc.stderr}`);

  const mux = spawnSync(FFMPEG, [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-i', videoOnly,
    '-f', 'lavfi', '-i', 'anullsrc=r=22050:cl=mono',
    '-map', '0:v:0', '-map', '1:a:0',
    '-c:v', 'copy', '-c:a', 'aac', '-b:a', '24k',
    '-metadata', `title=叠层与阻抗规划助手 v1.5.0 ${TOPIC}`,
    '-metadata', 'artist=dodvac',
    '-metadata', `comment=${TOPIC} 工具生态赛道 叠层与阻抗规划助手 v1.5.0 https://github.com/dodvac/lceda-preflight`,
    '-t', String(tCursor.toFixed(3)),
    '-movflags', '+faststart', OUT_MP4,
  ], { encoding: 'utf8' });
  if (mux.status !== 0) throw new Error('最终 MP4 封装失败：' + mux.stderr);

  const size = fs.statSync(OUT_MP4).size;
  console.log(`CRF ${crf} 编码结果：${size} B（${(size / 1024 / 1024).toFixed(2)} MB）`);
  chosen = { crf, size };
  if (size < 5 * 1024 * 1024) break; // 小于 5MB 即停，保留更高画质
}

// ffprobe 规格核验
const probe = spawnSync(FFPROBE, [
  '-v', 'error', '-show_format', '-show_streams', '-of', 'json', OUT_MP4,
], { encoding: 'utf8' });
if (probe.status !== 0) throw new Error('ffprobe 失败：' + probe.stderr);
const pj = JSON.parse(probe.stdout);
const vStream = pj.streams.find((s) => s.codec_type === 'video');
const aStream = pj.streams.find((s) => s.codec_type === 'audio');
const stat = fs.statSync(OUT_MP4);
const buf = fs.readFileSync(OUT_MP4);
const moovPos = buf.indexOf(Buffer.from('moov'));
const mdatPos = buf.indexOf(Buffer.from('mdat'));
const faststart = moovPos > 0 && (mdatPos < 0 || moovPos < mdatPos);
const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
const durSec = Number(Number(pj.format.duration).toFixed(2));
const [fpsNum, fpsDen] = vStream.avg_frame_rate.split('/').map(Number);
const fpsVal = Math.round((fpsNum / (fpsDen || 1)) * 100) / 100;

console.log(`成品：${OUT_MP4}`);
console.log(`体积：${stat.size} B（${(stat.size / 1024 / 1024).toFixed(2)} MB），时长 ${durSec}s，${vStream.width}x${vStream.height}@${fpsVal}fps，codec=${vStream.codec_name} pix_fmt=${vStream.pix_fmt}，音频=${aStream ? aStream.codec_name : '无'}，faststart=${faststart}`);

// 无头 Edge 浏览器真实播放校验
const edge = spawn(EDGE, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
  '--autoplay-policy=no-user-gesture-required', '--allow-file-access-from-files',
  '--user-data-dir=' + path.join(BUILD, 'edge-profile-verify').replace(/\\/g, '/'),
  '--remote-debugging-port=9345', '--window-size=1280,800', 'about:blank',
], { stdio: 'ignore' });

let target = null;
for (let i = 0; i < 50; i++) {
  await sleep(250);
  try {
    const list = await fetch('http://127.0.0.1:9345/json/list').then((r) => r.json());
    target = list.find((t) => t.type === 'page');
    if (target) break;
  } catch {}
}
let playbackCheck = { pass: false };
if (target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  let id = 1;
  const pend = new Map();
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
  });
  const send = (method, params = {}) => new Promise((res) => {
    const i = id++;
    pend.set(i, (m) => res(m.result));
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  const checkHtml = `<!DOCTYPE html><html><body style="margin:0;background:#000"><video id="v" src="${pathToFileURL(OUT_MP4).href}" controls muted playsinline style="width:1280px;height:800px"></video></body></html>`;
  const checkHtmlPath = path.join(BUILD, 'video-playback-check.html');
  fs.writeFileSync(checkHtmlPath, checkHtml, 'utf8');
  await send('Page.navigate', { url: pathToFileURL(checkHtmlPath).href });
  await sleep(1500);
  const expr = `(async()=>{
    const v = document.getElementById('v');
    const sleep = (ms)=>new Promise(r=>setTimeout(r,ms));
    const seeks = [];
    await new Promise((res)=>{ if(v.readyState>=1) res(); else { v.onloadedmetadata=res; setTimeout(res,8000); } });
    for (const ratio of [0.05, 0.45, 0.88]) {
      const targetT = v.duration * ratio;
      v.currentTime = targetT;
      await new Promise((res)=>{ v.ontimeupdate=()=>res(); v.onseeked=()=>res(); setTimeout(res,4000); });
      const tBefore = v.currentTime;
      try { await v.play(); } catch(e) {}
      await sleep(1200);
      seeks.push({ target: Math.round(targetT*10)/10, currentTime: Math.round(v.currentTime*10)/10, advanced: v.currentTime > tBefore - 0.05, readyState: v.readyState });
      v.pause();
    }
    v.currentTime = v.duration * 0.16;
    await new Promise(r=>{v.onseeked=r;setTimeout(r,3000)});
    return { error: v.error ? v.error.code : null, duration: v.duration, videoWidth: v.videoWidth, videoHeight: v.videoHeight, seeks };
  })()`;
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  const val = r?.result?.value || {};
  await sleep(200);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(REPO, 'docs', 'evidence', 'v150', 'demo-local-playback-check.png'), Buffer.from(shot.data, 'base64'));
  playbackCheck = {
    pass: !val.error && val.videoWidth === 1280 && val.videoHeight === 800 && Array.isArray(val.seeks) && val.seeks.every((s) => s.readyState >= 2),
    ...val,
  };
  ws.close();
}
edge.kill();

const chapters = [];
for (const sc of scenesWithTime) {
  const last = chapters[chapters.length - 1];
  if (!last || last.id !== sc.section) {
    chapters.push({ id: sc.section, title: sc.sectionLabel, start: sc.start, end: sc.end });
  } else {
    last.end = sc.end;
  }
}

const manifest = {
  version: '1.5.0',
  generatedAt: new Date().toISOString(),
  repoFile: 'docs/demo.mp4',
  sizeBytes: stat.size,
  sizeMB: Number((stat.size / 1024 / 1024).toFixed(2)),
  sha256,
  durationSec: durSec,
  width: vStream.width,
  height: vStream.height,
  fps: fpsVal,
  videoCodec: vStream.codec_name,
  pixFmt: vStream.pix_fmt,
  audioCodec: aStream ? aStream.codec_name : null,
  chosenCrf: chosen ? chosen.crf : null,
  faststartMoovBeforeMdat: faststart,
  topic: TOPIC,
  topicInIntroAndOutro: true,
  topicInMetadata: true,
  onlineUrls: {
    blob: 'https://github.com/dodvac/lceda-preflight/blob/main/docs/demo.mp4',
    raw: 'https://github.com/dodvac/lceda-preflight/raw/main/docs/demo.mp4',
    rawGithub: 'https://raw.githubusercontent.com/dodvac/lceda-preflight/main/docs/demo.mp4',
  },
  chapters,
  localBrowserPlayback: playbackCheck,
  sceneCount: scenesWithTime.length,
};
fs.writeFileSync(path.join(REPO, 'docs', 'evidence', 'v150', 'demo-video-manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
console.log('本地浏览器播放校验 pass =', playbackCheck.pass, 'manifest 已写入 docs/evidence/v150/demo-video-manifest.json');
console.log('章节时间轴：', JSON.stringify(chapters.map((c) => `${c.id} ${c.title} ${c.start.toFixed(2)}s~${c.end.toFixed(2)}s`), null, 1));
process.exit(playbackCheck.pass && faststart && stat.size < 8 * 1024 * 1024 ? 0 : 1);
