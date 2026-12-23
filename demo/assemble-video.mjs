// 将卡片 PNG、EDA 桌面实操录屏 eda-live.mp4、CLI 终端截图按顺序拼接并烧录字幕，合成 1280×800 演示视频。
// 所有片段统一规范化为 1280×800 (SAR=1, 30fps) 后再拼接，字幕只在底部使用一个清晰的深色半透明框，绝不叠框。
// 可选环境变量：DEMO_OUT（素材目录，默认 demo/.build）
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const WORK = process.env.DEMO_OUT || path.join(REPO_ROOT, 'demo', '.build');
const FFMPEG = process.env.FFMPEG_BIN || 'D:/Loomy/resources/ffmpeg-static/ffmpeg.exe';

const NORM = 'scale=1280:800:force_original_aspect_ratio=decrease,pad=1280:800:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=30';

function assEscapePath(p) {
  return p.replace(/\\/g, '/').replace(/:/g, '\\:');
}
function fmtTime(t) {
  const ms = Math.max(0, Math.round(t * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const cs = Math.floor((ms % 1000) / 10);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}
const cleanTxt = (s) => String(s).replace(/\{/g, '（').replace(/\}/g, '）').replace(/\r?\n/g, ' ');

function assFile(events) {
  return `[Script Info]
ScriptType: v4.00+
PlayResX: 1280
PlayResY: 800
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Bottom,Microsoft YaHei,22,&H00FFFFFF,&H000000FF,&H30101826,&H00000000,-1,0,0,0,100,100,0.3,0,3,10,0,2,40,40,18,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events.join('\n')}
`;
}
const tagPrefix = (tag, body) => `{\\c&H00D4EA5E&}${cleanTxt(tag)}{\\c&H00FFFFFF&} ${cleanTxt(body)}`;

function mp4FromPng(pngPath, dur, outPath) {
  const r = spawnSync(FFMPEG, ['-y', '-loop', '1', '-framerate', '30', '-t', String(dur), '-i', pngPath, '-vf', NORM, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', outPath], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error('PNG 转 mp4 失败：' + pngPath + '\n' + r.stderr.slice(-800));
}

// EDA 15 个节拍的标签与精准正文（正文严格对应画面真实行为）
const edaSpecs = [
  { tag: '【演示 1】在线工程与菜单入口', line: '在线工程全在线 PCB1（2铜层1549走线）；菜单「高级→叠层与阻抗规划→打开」' },
  { tag: '【演示 2】直读嘉立创板厂工艺规则', line: '切多层板规则线宽 0.102/间距 0.102，切回 2 层规则变回 0.127/0.102，工艺差异真实可读' },
  { tag: '【演示 3】2/4/6 层板层结构', line: '9 行方案并排比：2 层 50Ω 需 64.5mil 难布；4 层 14.1mil、差分 10.6/6mil 优先' },
  { tag: '【演示 4】目标阻抗实时重算', line: '目标单端阻抗 50Ω→60Ω 即改即算、无需点按钮重算，随后改回 50Ω' },
  { tag: '【演示 5】走线线宽与电源排除', line: '给时钟网络 OSCL2 设 50Ω；电源 USB+5V 自动排除，不误判为 90Ω 差分' },
  { tag: '【演示 6】定位划线与一键返回', line: '点「PCB 中定位」：目标线宽组走线在画布高亮选中，点顶部绿色悬浮按钮一键回面板' },
  { tag: '【演示 7】原板保护：副本试 4 层', line: '自动创建「PCB1_规划副本」并设为 4 铜层，常驻黄条可切回原板或删除副本' },
  { tag: '【演示 8】副本叠加改线宽复验', line: '在现有 4 层副本写建议线宽：复用同一副本保持 4 铜层、全部达标，原板不动' },
  { tag: '【演示 9】副本清理回原板', line: '点「删除副本并回原板」：副本真正删除，干净回到 2 层原板 PCB1' },
  { tag: '【演示 10】一键写入 EDA 规则', line: '生成 Plan_ 规则并绑定网络，从 EDA 读回全部「✓ 已生效」，不改走线' },
  { tag: '【演示 11】一键还原 EDA 规则', line: '规则配置与网络绑定 100% 恢复原状，无 Plan_ 规则残留' },
  { tag: '【演示 12】工艺收紧到 15mil', line: '最小线宽变 0.381mm，P04 立即变「不通过」，右上药丸变「有超工艺项」' },
  { tag: '【演示 13】损坏 JSON 异常拦截', line: '导入语法错误工艺 JSON 弹纯中文黄色警告，原有参数不被污染、不崩溃' },
  { tag: '【演示 14】自动汇总规划报告', line: '叠层/方案/线宽/10项对账一键汇总成 Markdown，支持复制与下载 .md' },
  { tag: '【演示 15】可选 AI 助手', line: '默认纯本地零联网；「生成6层」自动跳结果页用本地模拟接口演示协议（不耗真实额度）' }
];

const introSpecs = [
  { file: 'card-intro.png', dur: 6 },
  { file: 'card-direction.png', dur: 10 },
  { file: 'card-scenario.png', dur: 13 }
];
const endSpecs = [
  { file: 'card-goals.png', dur: 12 },
  { file: 'card-limits.png', dur: 13 },
  { file: 'card-repro.png', dur: 12 }
];
const cliItems = JSON.parse(fs.readFileSync(path.join(WORK, 'cli-items.json'), 'utf8'));
const edaTimeline = JSON.parse(fs.readFileSync(path.join(WORK, 'eda-timeline.json'), 'utf8'));

const finalClips = [];

// 1. 片头 3 卡
for (const s of introSpecs) {
  const out = path.join(WORK, `v1416-${s.file.replace('.png', '')}.mp4`);
  mp4FromPng(path.join(WORK, s.file), s.dur, out);
  finalClips.push(out);
}

// 2. EDA 段：规范化到 1280×800 + 烧录单框字幕
const probeEda = spawnSync(FFMPEG, ['-i', path.join(WORK, 'eda-live.mp4')], { encoding: 'utf8' });
const dm = (probeEda.stderr || '').match(/Duration: (\d+):(\d+):(\d+\.\d+)/);
const edaRealDur = dm ? Number(dm[1]) * 3600 + Number(dm[2]) * 60 + Number(dm[3]) : (edaTimeline[edaTimeline.length - 1].end || 165);
const lastSegEnd = edaTimeline[edaTimeline.length - 1].end || edaRealDur;
const edaScale = edaRealDur / lastSegEnd;
console.log('edaRealDur=', edaRealDur, 'lastSegEnd=', lastSegEnd, 'scale=', edaScale.toFixed(4));

const edaAssEvents = [];
for (let i = 0; i < Math.min(edaTimeline.length, edaSpecs.length); i++) {
  const s = edaTimeline[i].start * edaScale;
  const e = Math.min(edaRealDur, edaTimeline[i].end * edaScale);
  if (e <= s) continue;
  edaAssEvents.push(`Dialogue: 0,${fmtTime(s)},${fmtTime(e)},Bottom,,0,0,0,,${tagPrefix(edaSpecs[i].tag, edaSpecs[i].line)}`);
}
const edaAssPath = path.join(WORK, 'eda-v1416.ass');
fs.writeFileSync(edaAssPath, assFile(edaAssEvents), 'utf8');

const edaBurned = path.join(WORK, 'eda-v1416-sub.mp4');
{
  const r = spawnSync(FFMPEG, ['-y', '-i', path.join(WORK, 'eda-live.mp4'), '-vf', `${NORM},subtitles='${assEscapePath(edaAssPath)}'`, '-r', '30', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', edaBurned], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error('EDA 字幕烧录失败：\n' + r.stderr.slice(-1500));
}
finalClips.push(edaBurned);

// 3. CLI 段（共用单框字幕样式）
for (let i = 0; i < cliItems.length; i++) {
  const it = cliItems[i];
  const base = it.file.replace('.png', '');
  const rawMp4 = path.join(WORK, `${base}-raw.mp4`);
  mp4FromPng(path.join(WORK, it.file), it.dur, rawMp4);
  const assPath = path.join(WORK, `${base}.ass`);
  fs.writeFileSync(assPath, assFile([`Dialogue: 0,0:00:00.00,${fmtTime(it.dur)},Bottom,,0,0,0,,${tagPrefix(`【离线 CLI ${i + 1}/${cliItems.length}】`, it.text)}`]), 'utf8');
  const burned = path.join(WORK, `${base}-sub.mp4`);
  const r = spawnSync(FFMPEG, ['-y', '-i', rawMp4, '-vf', `subtitles='${assEscapePath(assPath)}'`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', burned], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error('CLI 字幕烧录失败：\n' + r.stderr.slice(-800));
  finalClips.push(burned);
}

// 4. 完成情况与限制 3 卡
for (const s of endSpecs) {
  const out = path.join(WORK, `v1416-${s.file.replace('.png', '')}.mp4`);
  mp4FromPng(path.join(WORK, s.file), s.dur, out);
  finalClips.push(out);
}

// 5. 最终无损流拼接（所有片段同为 1280×800 / h264 yuv420p / 30fps）
const concatFile = path.join(WORK, 'concat-v1416.txt');
fs.writeFileSync(concatFile, finalClips.map((p) => `file '${p.replace(/\\/g, '/')}'`).join('\n') + '\n', 'utf8');
const outMp4 = path.join(REPO_ROOT, 'docs', 'demo.mp4');
{
  const r = spawnSync(FFMPEG, ['-y', '-f', 'concat', '-safe', '0', '-i', concatFile, '-c', 'copy', '-movflags', '+faststart', outMp4], { encoding: 'utf8' });
  if (r.status !== 0) {
    console.error('concat -c copy 失败，改重编码：', r.stderr.slice(-500));
    const r2 = spawnSync(FFMPEG, ['-y', '-f', 'concat', '-safe', '0', '-i', concatFile, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', '30', '-movflags', '+faststart', outMp4], { encoding: 'utf8' });
    if (r2.status !== 0) throw new Error('最终视频合成失败：\n' + r2.stderr.slice(-1500));
  }
}

// 封面用无损片头卡片
fs.copyFileSync(path.join(WORK, 'card-intro.png'), path.join(REPO_ROOT, 'docs', 'demo-cover.png'));
const probeFinal = spawnSync(FFMPEG, ['-i', outMp4], { encoding: 'utf8' });
console.log('FINAL VIDEO INFO:\n' + (probeFinal.stderr || '').split('\n').filter((l) => /Duration:|Stream/.test(l)).join('\n'));
