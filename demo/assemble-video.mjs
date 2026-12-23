import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// 合成脚本：把卡片 PNG、EDA 实机录像 eda-live.mp4、CLI 实录截图编码为统一规格片段，生成 ASS 字幕并烧录合成 docs/demo.mp4。
// 可选环境变量：DEMO_OUT（中间产物目录）、FFMPEG（ffmpeg 可执行文件路径）
import { fileURLToPath } from 'node:url';
const REPO_ROOT = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const OUT = process.env.DEMO_OUT || path.join(REPO_ROOT, 'demo', '.build');
const SEG = OUT + '/segs';
fs.mkdirSync(SEG, { recursive: true });
const ff = process.env.FFMPEG || (fs.existsSync('D:/Loomy/resources/ffmpeg-static/ffmpeg.exe') ? 'D:/Loomy/resources/ffmpeg-static/ffmpeg.exe' : 'ffmpeg');
const FINAL = path.join(REPO_ROOT, 'docs', 'demo.mp4');
const COVER = path.join(REPO_ROOT, 'docs', 'demo-cover.png');

function runFf(args, cwd = OUT) {
  const r = spawnSync(ff, args, { cwd, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
  if (r.status !== 0) throw new Error('ffmpeg failed: ' + (r.stderr || '').slice(-1200));
  return r.stderr || '';
}

function durationOf(file, cwd = OUT) {
  const r = spawnSync(ff, ['-hide_banner', '-i', file], { cwd, encoding: 'utf8' });
  const m = (r.stderr || '').match(/Duration:\s*(\d+):(\d+):([\d.]+)/);
  if (!m) throw new Error('no duration for ' + file);
  return (+m[1]) * 3600 + (+m[2]) * 60 + parseFloat(m[3]);
}

// 片段定义
const edaTl = JSON.parse(fs.readFileSync(OUT + '/eda-timeline.json', 'utf8'));
const cliItems = JSON.parse(fs.readFileSync(OUT + '/cli-items.json', 'utf8'));

const steps = [];
// 1. 片头
steps.push({ kind: 'png', file: OUT + '/card-intro.png', dur: 7.5, tag: null, subs: [
  { s: 0.3, e: 7.2, t: '叠层与阻抗规划助手 — 嘉立创EDA AI生态热身赛（工具生态赛道），v1.2.8 实机演示' }
]});
// 2. 使用场景
steps.push({ kind: 'png', file: OUT + '/card-scenario.png', dur: 15, tag: null, subs: [
  { s: 0.2, e: 7.8, t: '【一、使用场景】面向画 USB/时钟/射频等控阻抗信号的工程师：打样前做板层选型与线宽规划' },
  { s: 7.8, e: 14.8, t: '痛点：EDA 自带阻抗工具要手输参数、普通版无 DFM、2 层板控阻抗布不下、改原图怕改坏' }
]});
// 3. EDA 真机
steps.push({ kind: 'mp4', file: OUT + '/eda-live.mp4', tag: '【二、操作演示】嘉立创EDA 4.1.128 实机操作', subs: edaTl.segments.map((x, i) => ({ s: x.start, e: x.end, t: x.text })) });

// 4. CLI 离线（每张图一个片段，保持时长与字幕严格对应）
cliItems.forEach((it, i) => {
  steps.push({ kind: 'png', file: OUT + '/' + it.file, dur: it.dur, tag: '【二、操作演示】离线 CLI 与异常验证', subs: [
    { s: 0.1, e: Math.max(1, it.dur - 0.1), t: it.text }
  ]});
});

// 5. 完成情况 3 卡
steps.push({ kind: 'png', file: OUT + '/card-goals.png', dur: 15, tag: null, subs: [
  { s: 0.2, e: 15, t: '【三、完成情况 1/3】对照立项目标 G1–G8 均已实现，核心指标均经真机与 CLI 实测验证' }
]});
steps.push({ kind: 'png', file: OUT + '/card-limits.png', dur: 15, tag: null, subs: [
  { s: 0.2, e: 15, t: '【三、完成情况 2/3】现有限制如实说明：近似公式精度、介质厚度 API 限制、差分间距与 DFM 边界' }
]});
steps.push({ kind: 'png', file: OUT + '/card-repro.png', dur: 16, tag: null, subs: [
  { s: 0.2, e: 10, t: '【三、完成情况 3/3】复现方法：导入 release 中的 .eext 真机操作，或 Node 一条命令跑完测试与案例' },
  { s: 10, e: 15.8, t: '仓库地址 github.com/dodvac/lceda-preflight · 感谢观看 #嘉立创EDA AI生态热身赛' }
]});

// 编码统一片段
const encoded = [];
steps.forEach((st, i) => {
  const outName = `seg-${String(i).padStart(2, '0')}.mp4`;
  const outPath = path.join(SEG, outName);
  if (st.kind === 'png') {
    runFf(['-y', '-loop', '1', '-framerate', '25', '-t', String(st.dur), '-i', st.file, '-vf', 'scale=1280:800', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', '25', '-an', outPath]);
  } else {
    runFf(['-y', '-i', st.file, '-vf', 'scale=1280:800,fps=25', '-c:v', 'libx264', '-preset', 'fast', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', '25', '-an', outPath]);
  }
  const realDur = durationOf(outName, SEG);
  console.log(`seg ${i}: ${realDur.toFixed(2)}s (${st.kind})`);
  encoded.push({ ...st, outName, realDur });
});

// 生成 ASS 字幕
function assTime(sec) {
  sec = Math.max(0, sec);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = (sec % 60).toFixed(2).padStart(5, '0');
  return `${h}:${String(m).padStart(2, '0')}:${s}`;
}
function wrapText(text, maxLen = 38) {
  // 按中文宽度粗略折行：超过 maxLen 时在标点或空格处断行
  if (text.length <= maxLen + 6) return text;
  const lines = [];
  let cur = '';
  for (const ch of text) {
    cur += ch;
    if (cur.length >= maxLen && /[，。；、：）) 】\]】]/.test(ch)) {
      lines.push(cur.trim()); cur = '';
    } else if (cur.length >= maxLen + 12) {
      lines.push(cur.trim()); cur = '';
    }
  }
  if (cur.trim()) lines.push(cur.trim());
  return lines.join('\\N');
}
function assEsc(t) { return t.replace(/\{/g, '(').replace(/\}/g, ')'); }

let ass = `[Script Info]
ScriptType: v4.00+
PlayResX: 1280
PlayResY: 800
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Bottom,Microsoft YaHei,23,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,2.2,0,2,40,40,20,1
Style: TopTag,Microsoft YaHei,20,&H00F8FAFC,&H000000FF,&H120B1220,&H120B1220,-1,0,0,0,100,100,0,0,3,9,0,7,16,14,14,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

let offset = 0;
for (const seg of encoded) {
  if (seg.tag) {
    ass += `Dialogue: 1,${assTime(offset + 0.1)},${assTime(offset + seg.realDur - 0.1)},TopTag,,0,0,0,,${assEsc(seg.tag)}\n`;
  }
  for (const sb of seg.subs) {
    const s = Math.max(0, Math.min(sb.s, seg.realDur - 0.5));
    const e = Math.min(seg.realDur - 0.05, Math.max(sb.e, s + 1.0));
    ass += `Dialogue: 2,${assTime(offset + s)},${assTime(offset + e)},Bottom,,0,0,0,,${assEsc(wrapText(sb.t))}\n`;
  }
  offset += seg.realDur;
}
fs.writeFileSync(OUT + '/subs.ass', ass, 'utf8');

const concatTxt = encoded.map((e) => `file '${e.outName}'`).join('\n') + '\n';
fs.writeFileSync(path.join(SEG, 'concat-seg.txt'), concatTxt);

console.log('assembling final video, expected duration:', offset.toFixed(1), 's');
const r = spawnSync(ff, ['-y', '-f', 'concat', '-safe', '0', '-i', path.join(SEG, 'concat-seg.txt'), '-vf', 'drawbox=x=0:y=696:w=1280:h=104:color=0x070d18@0.86:t=fill,ass=subs.ass', '-c:v', 'libx264', '-preset', 'medium', '-crf', '21', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', FINAL], { cwd: OUT, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
if (r.status !== 0) { console.error(r.stderr.slice(-2000)); process.exit(1); }

// 封面
runFf(['-y', '-ss', '2', '-i', FINAL, '-frames:v', '1', COVER]);
const finalDur = durationOf(FINAL);
console.log('FINAL VIDEO:', FINAL, 'duration =', finalDur.toFixed(2), 's, size =', (fs.statSync(FINAL).size / 1024 / 1024).toFixed(2), 'MB');
