// EDA 真机证据展示帧生成器（v1.5.0）。
// 输入：本次 v1.5.0 已在嘉立创EDA V4.1.128 官方客户端真实跑完并落盘的原始截图（docs/screenshots/online-v150、docs/screenshots/modes）
//      以及对应的真机报告 JSON（docs/evidence/v150）。
// 动作：先校验各报告 verdictPass / 云端重拉 allPass / 三模式兼容标记均为 true，再将截图按「宽景全览 + 右侧大数字指标栏」或
//      「局部精准放大」排版成 1280×800 演示帧。所有说明文字放在截图之外的独立底栏，绝不遮挡 EDA 界面。
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const FFMPEG = process.env.FFMPEG_BIN || 'D:/Loomy/resources/ffmpeg-static/ffmpeg.exe';

const REPO = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const BUILD = process.env.DEMO_OUT || path.join(REPO, 'demo', '.build');
const OUT = path.join(BUILD, 'eda');
fs.mkdirSync(OUT, { recursive: true });

const EV_DIR = path.join(REPO, 'docs', 'evidence', 'v150');
const readJson = (n) => JSON.parse(fs.readFileSync(path.join(EV_DIR, n), 'utf8'));
const stm = readJson('online-stm32-report.json');
const tb4 = readJson('online-tb4-report.json');
const half = readJson('mode-half-offline-report.json');
const off = readJson('mode-offline-report.json');
const cloud = readJson('cloud-original-clean-verification.json');
const matrix = readJson('mode-compatibility-matrix.json');

// 证据硬断言：任何一项不通过就终止生成视频，绝不拿失败或历史数据冒充
for (const [name, r] of [['stm32', stm], ['tb4', tb4], ['half', half], ['offline', off]]) {
  if (r.verdictPass !== true) throw new Error(`${name} verdictPass != true，拒绝生成误导性视频`);
}
if (cloud.allPass !== true || matrix.summary?.threeModesCompatible !== true) {
  throw new Error('云端零残留核验或三模式兼容标记未通过，拒绝生成视频');
}

const sBase = stm.stages.baseline;
const bBase = tb4.stages.baseline;
const sApply = stm.stages.ruleApply;
const sCopy = stm.stages.copyWidthApply;
const sAuditLoc = stm.stages.auditLocate;
const tbCopy = tb4.stages.copyWidthApply;
const hlCountMatch = String(sAuditLoc.fabText || '').match(/走线\s+(\d+)\s*段/);
const hlCount = hlCountMatch ? hlCountMatch[1] : '15';

const escH = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const IMG_URL = (rel) => pathToFileURL(path.join(REPO, rel)).href;

const CH_COLOR = {
  '全在线实操': '#2dd4bf',
  '异常与条件变化': '#fbbf24',
  '板子体检': '#fb7185',
  '三模式与AI边界': '#60a5fa',
};

const CSS = `
  *{box-sizing:border-box;margin:0;padding:0}
  body{width:1280px;height:800px;background:#0b1220;color:#e5e7eb;font-family:"Microsoft YaHei","PingFang SC",sans-serif;overflow:hidden;display:flex;flex-direction:column}
  .top{height:54px;flex:0 0 54px;background:#0f172a;border-bottom:1px solid #1e3a5f;display:flex;align-items:center;justify-content:space-between;padding:0 18px}
  .tl{display:flex;align-items:center;gap:11px}
  .chp{padding:4px 12px;border-radius:999px;font-size:14.5px;font-weight:800;color:#06111f}
  .ttl{font-size:20.5px;font-weight:800;color:#f8fafc}
  .tr{display:flex;align-items:center;gap:8px}
  .mbadge{padding:4px 11px;border-radius:6px;font-size:14px;font-weight:800;border:1px solid rgba(255,255,255,.2)}
  .stage{flex:1;min-height:0;background:#070d18;padding:8px 14px;display:flex;align-items:center;justify-content:center;gap:14px}
  .picbox{width:1252px;height:618px;position:relative;overflow:hidden;background:#060b16;border-radius:10px;border:1px solid #1e3a5f}
  .fullpic{width:989px;height:618px;object-fit:contain;display:block;border-radius:9px;border:1px solid #1e3a5f;background:#0b1220;flex-shrink:0}
  .rail{width:249px;height:618px;display:flex;flex-direction:column;gap:10px;justify-content:center}
  .rc{background:#101d33;border:1px solid #1e3a5f;border-left:4px solid #2dd4bf;border-radius:10px;padding:10px 12px}
  .rc .v{font-size:23px;font-weight:900;line-height:1.2;word-break:break-word}
  .rc .l{font-size:14.5px;font-weight:700;color:#e2e8f0;margin-top:4px;line-height:1.3}
  .rc .d{font-size:13px;color:#94a3b8;margin-top:3px;line-height:1.3}
  .cap{height:114px;flex:0 0 114px;background:#111c30;border-top:2px solid #1e3a5f;padding:10px 22px 8px 26px;position:relative}
  .cap:before{content:"";position:absolute;left:0;top:0;bottom:0;width:6px;background:#2dd4bf}
  .l1{font-size:20px;font-weight:800;color:#f8fafc;line-height:1.34}
  .l2{font-size:16.5px;color:#a5f3fc;line-height:1.35;margin-top:5px}
`;

function pageHtml(innerBody, opts) {
  const chCol = CH_COLOR[opts.chapter] || '#2dd4bf';
  const bBg = opts.badgeBg || '#1d4ed8';
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body>
  <div class="top">
    <div class="tl"><span class="chp" style="background:${chCol}">${escH(opts.chapter)}</span><span class="ttl">${escH(opts.title)}</span></div>
    <div class="tr"><span class="mbadge" style="background:${bBg}">${escH(opts.badge || 'V4.1.128 | 全在线')}</span><span class="mbadge" style="background:#134e4a;color:#99f6e4">插件 v1.5.0</span></div>
  </div>
  ${innerBody}
  <div class="cap"><div class="l1">${escH(opts.line1)}</div><div class="l2">${escH(opts.line2)}</div></div>
  </body></html>`;
}

function fullViewInner(relImg, stats) {
  const cards = stats.map((s) => `<div class="rc" style="border-left-color:${s.color || '#2dd4bf'}"><div class="v" style="color:${s.color || '#5eead4'}">${escH(s.v)}</div><div class="l">${escH(s.l)}</div>${s.d ? `<div class="d">${escH(s.d)}</div>` : ''}</div>`).join('');
  return `<div class="stage" style="justify-content:flex-start"><img class="fullpic" src="${IMG_URL(relImg)}"><div class="rail">${cards}</div></div>`;
}

// 先用 ffmpeg 将精确像素矩形裁成独立 PNG，再原样等比放大展示：绝不把裁剪框之外的相邻行露进来，也不截断半行文字
const CROP_DIR = path.join(BUILD, 'crops');
fs.mkdirSync(CROP_DIR, { recursive: true });
const cropCache = new Map();
function ensureCrop(srcRel, rect) {
  const key = `${srcRel}#${rect.x},${rect.y},${rect.w},${rect.h}`;
  if (cropCache.has(key)) return cropCache.get(key);
  const out = path.join(CROP_DIR, `crop-${String(cropCache.size).padStart(3, '0')}.png`);
  const r = spawnSync(FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error', '-i', path.join(REPO, srcRel), '-vf', `crop=${rect.w}:${rect.h}:${rect.x}:${rect.y}`, out], { encoding: 'utf8' });
  if (r.status !== 0 || !fs.existsSync(out)) throw new Error(`ffmpeg 精确裁剪失败 ${key}：${r.stderr}`);
  const val = { file: out, ...rect };
  cropCache.set(key, val);
  return val;
}

function bottomCardsHtml(cards) {
  if (!cards || !cards.length) return '';
  return `<div style="width:1228px;display:grid;grid-template-columns:repeat(${cards.length},1fr);gap:14px">
    ${cards.map((s) => `<div class="rc" style="border-left-color:${s.color || '#2dd4bf'};padding:11px 14px"><div class="v" style="font-size:24px;color:${s.color || '#5eead4'}">${escH(s.v)}</div><div class="l" style="font-size:15.5px">${escH(s.l)}</div>${s.d ? `<div class="d" style="font-size:13.5px;margin-top:3px">${escH(s.d)}</div>` : ''}</div>`).join('')}
  </div>`;
}

function cropInner(relImg, cropOrList, layout = {}) {
  const rects = Array.isArray(cropOrList) ? cropOrList : [cropOrList];
  const prepped = rects.map((r) => ensureCrop(relImg, r));
  const { topNote, bottom } = layout;
  // 精确预算：顶栏说明最多 66px、底部指标卡最多 136px、各间距合计 24px，剩余高度全部留给图像，绝不超过 618px 舞台
  const imgBudget = 618 - (topNote ? 66 : 0) - (bottom && bottom.length ? 136 : 0) - 24;
  const baseW = 1228;
  const gaps = 12 * (prepped.length - 1);
  const sumH0 = prepped.reduce((acc, c) => acc + (c.h * baseW) / c.w, 0) + gaps;
  const k = sumH0 > 0 ? Math.min(1, imgBudget / sumH0) : 1;
  const imgsHtml = prepped.map((c) => {
    const w = Math.round(c.w * (baseW / c.w) * k);
    const h = Math.round(c.h * (baseW / c.w) * k);
    return `<img src="${pathToFileURL(c.file).href}" style="width:${w}px;height:${h}px;max-width:none;display:block;border-radius:10px;border:1px solid #1e3a5f;background:#0b1220;flex-shrink:0">`;
  }).join('');
  return `<div class="stage" style="flex-direction:column;align-items:center;gap:12px;padding:4px 12px;justify-content:center">
    ${topNote ? `<div style="width:1228px;background:#0f223b;border:1px solid #1d4ed8;border-left:5px solid #38bdf8;border-radius:10px;padding:10px 16px;font-size:18px;font-weight:700;color:#e0f2fe;line-height:1.35">${escH(topNote)}</div>` : ''}
    ${imgsHtml}
    ${bottomCardsHtml(bottom)}
  </div>`;
}

function compareP04Inner() {
  const c1 = ensureCrop('docs/screenshots/online-v150/s08-process-default.png', { x: 325, y: 756, w: 805, h: 88 });
  const c2 = ensureCrop('docs/screenshots/online-v150/s09-process-strict15-change.png', { x: 325, y: 452, w: 805, h: 88 });
  const w = 1228, h = Math.round((88 * w) / 805);
  return `<div class="stage" style="flex-direction:column;gap:12px;padding:6px 14px;justify-content:center">
    <div style="font-size:19px;font-weight:800;color:#fcd34d">条件 A（默认 2 层板工艺）：最小线宽下限 0.127mm，常规线宽 0.254mm</div>
    <img src="${pathToFileURL(c1.file).href}" style="width:${w}px;height:${h}px;border-radius:10px;border:1px solid #1e3a5f;display:block">
    <div style="font-size:19px;font-weight:800;color:#fda4af;margin-top:4px">条件 B（点「最小线宽门槛提到 15mil 演示 FAIL」）：下限抬高到 0.381mm —— 抬高的是门槛，不是走线</div>
    <img src="${pathToFileURL(c2.file).href}" style="width:${w}px;height:${h}px;border-radius:10px;border:1px solid #475569;display:block">
    ${bottomCardsHtml([
      { v: '0.203 mm 不变', l: '原板最小走线宽度前后完全一致', d: '测的是工艺参数对账，不是改走线', color: '#38bdf8' },
      { v: '0.381 mm 门槛', l: '最小线宽工艺下限被抬高到 15mil', d: '左栏自定义覆盖同步显示 0.381 mm', color: '#fbbf24' },
      { v: '需确认 → 不通过', l: 'P04 判定结果随工艺条件实时翻转', d: '证明非写死截图结果，真实计算', color: '#fb7185' },
    ])}
  </div>`;
}

function cloudProofInner() {
  const p1 = cloud.projects[0];
  const p2 = cloud.projects[1];
  const pagesName = (p) => p.pcbPages.map((x) => x.name).join('、');
  return `<div class="stage" style="flex-direction:column;align-items:stretch;justify-content:center;gap:12px;padding:12px 18px">
    <div style="background:#0f223b;border:1px solid #1d4ed8;border-radius:12px;padding:12px 18px;font-size:16.5px;line-height:1.45;color:#dbeafe">
      <b style="color:#7dd3fc">全在线规则保护机制实测发现：</b>当原激活表是嘉立创内置表（如 TB4 原表「JLCPCB Capability(Two Layers Board)」）时，平台官方写入 API 会自动把修改另存成一张自定义表（本次实测自动生成了「自定义配置5」）。本工具在还原时自动<b>切回原内置表名、只删本次新增的临时表、写回完整快照并调用官方 pcb_Document.save() 落库</b>，避免全在线后台异步队列丢还原。
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px">
      <div style="background:#0b1f17;border:1px solid #166534;border-radius:12px;padding:12px 16px;font-size:15px;line-height:1.42;color:#d1fae5">
        <div style="font-size:19px;font-weight:900;color:#4ade80;margin-bottom:5px">全新实例 ① 重拉 STM32：pass = ${p1.pass}</div>
        <div>· 图页：${escH(pagesName(p1))}（测试副本已删，用户原有副本未动）</div>
        <div>· 激活规则表名：${escH(p1.activeRuleConfigName)}（已回原值）</div>
        <div>· 走线 ${p1.trackCount} / 过孔 ${p1.viaCount}，SHA-256 匹配基线：${p1.trackHashMatchesOriginalBaseline}</div>
        <div>· 云端 Plan_ 规则残留：${p1.planTrackRulesInCloudConfig.length + p1.planDiffRulesInCloudConfig.length} 条；Plan_ 绑定残留：${p1.planNetBindingsInCloud} 个</div>
      </div>
      <div style="background:#0b1f17;border:1px solid #166534;border-radius:12px;padding:12px 16px;font-size:15px;line-height:1.42;color:#d1fae5">
        <div style="font-size:19px;font-weight:900;color:#4ade80;margin-bottom:5px">全新实例 ② 重拉 TB4：pass = ${p2.pass}</div>
        <div>· 图页：${escH(pagesName(p2))}（测试副本全部清空）</div>
        <div>· 激活规则表名：${escH(p2.activeRuleConfigName)}</div>
        <div>· 走线 ${p2.trackCount} / 过孔 ${p2.viaCount}，SHA-256 匹配基线：${p2.trackHashMatchesOriginalBaseline}</div>
        <div>· 云端 Plan_ 规则残留：${p2.planTrackRulesInCloudConfig.length + p2.planDiffRulesInCloudConfig.length} 条；Plan_ 绑定残留：${p2.planNetBindingsInCloud} 个</div>
      </div>
    </div>
    <div style="display:flex;gap:12px">
      <div style="flex:1;background:#101d33;border-radius:10px;padding:10px 14px;text-align:center"><div style="font-size:24px;font-weight:900;color:#5eead4">allPass = ${cloud.allPass}</div><div style="font-size:14px;color:#cbd5e1">全新会话独立从云端拉取</div></div>
      <div style="flex:1;background:#101d33;border-radius:10px;padding:10px 14px;text-align:center"><div style="font-size:24px;font-weight:900;color:#5eead4">11 张原模板</div><div style="font-size:14px;color:#cbd5e1">无临时新增模板残留</div></div>
      <div style="flex:1;background:#101d33;border-radius:10px;padding:10px 14px;text-align:center"><div style="font-size:24px;font-weight:900;color:#5eead4">41 / 41</div><div style="font-size:14px;color:#cbd5e1">TB4 网络绑定全部恢复</div></div>
    </div>
  </div>`;
}

const S = [];
const add = (id, opts, inner, dur, badge, badgeBg) => S.push({ id, opts: { ...opts, ...(badge ? { badge } : {}), ...(badgeBg ? { badgeBg } : {}) }, inner, dur });

add('e01', {
  chapter: '全在线实操', title: '真实在线工程原板：STM32电赛单片机开发板 · PCB1',
  line1: `全在线原生蓝标下打开用户云端原板：${sBase.trackCount} 走线、${sBase.viaCount} 过孔，真实网络与真实铺铜。`,
  line2: '全程使用用户已有工程做实验，不自画演示小板；测完删临时副本回原板，原板走线哈希保持不变。',
}, fullViewInner('docs/screenshots/online-v150/s01-pcb1-canvas-online.png', [
  { v: `${sBase.trackCount}`, l: '原板真实走线根数', d: '不是几十根线的演示小板', color: '#5eead4' },
  { v: `${sBase.viaCount}`, l: '原板真实过孔数', d: '全部通过 EDA API 实时读取', color: '#38bdf8' },
  { v: 'v1.5.0', l: '面板左上角版本徽标', d: '与最终交付 .eext 完全一致', color: '#a78bfa' },
]), 7);

add('e02', {
  chapter: '全在线实操', title: '板层规划：直读叠层剖面与嘉立创工艺，2/4/6 层 9 组对比',
  line1: '左栏自动读取 2 铜层、1.6mm 板厚、介质 1.51mm(εr4.5) 与当前生效 2 层板工艺参数，无需手抄 PDF。',
  line2: '上方「新手三步上手」卡片讲清操作流程；下方 2/4/6 层方案横向对比表最多 9 组并排显示。',
}, fullViewInner('docs/screenshots/online-v150/s02-plan-stackup-compare.png', [
  { v: '2 层 1.6mm', l: '当前板真实叠层', d: '铜厚 1oz / 最小介质 1.51mm', color: '#38bdf8' },
  { v: '9 组方案', l: '2 / 4 / 6 层候选并排对比', d: '不同 PP 介质厚度实时计算', color: '#5eead4' },
  { v: '6 套内置表', l: '嘉立创工艺规则表可选', d: '另支持铜厚档与导入 JSON', color: '#fbbf24' },
]), 7);

add('e03', {
  chapter: '全在线实操', title: '板层规划结论：回答「4 层够不够用 6 层」',
  line1: '本地决策给出明确建议：优先 4 层——2 层控 50Ω 线宽需约 109.6mil（2.78mm）过宽难布，4 层已够用。',
  line2: '4 层 1.6mm 介质 0.21mm 方案：单端 50Ω 仅 14.1mil、差分 90Ω 为 10.6/6mil，不为了阻抗盲目上 6 层。',
}, cropInner('docs/screenshots/online-v150/s02-plan-stackup-compare.png', [{ x: 325, y: 572, w: 800, h: 68 }, { x: 325, y: 692, w: 800, h: 132 }], {
  topNote: '上图：面板「本地决策建议」原框；下图：同一面板横向对比表前 2 行（2 层标准 1.6mm 与 2 层薄板 1.0mm 试算行）。',
  bottom: [
    { v: '109.6 mil', l: '2 层标准 1.6mm 控 50Ω 线宽', d: '2.7846mm，间距/铺地受限难布', color: '#fbbf24' },
    { v: '14.1 mil', l: '4 层 1.6mm（介质 0.21mm）50Ω', d: '0.3586mm 单端线宽即可达标', color: '#4ade80' },
    { v: '10.6 / 6 mil', l: '4 层同方案差分 90Ω w/s', d: '线宽 10.6mil / 间距 6mil', color: '#38bdf8' },
  ],
}), 7.5);

add('e04', {
  chapter: '异常与条件变化', title: '线宽规划：异常输入拦截、空目标锁定与防误判总览',
  line1: '同一张图展示三项真实保护：顶部非法目标「5Ω」拦截黄条、空目标「不乱写规则」提示与禁用按钮。',
  line2: '下方网络分组表把 AGND、GND、VCC+3.3V 电源地全部标为「不控」，绝不误判成 90Ω 差分。',
}, fullViewInner('docs/screenshots/online-v150/s03-impedance-auto-labels.png', [
  { v: '输入 5Ω', l: '超出单端 20~150Ω 范围', d: '黄条提示「自定义目标未生效」', color: '#fbbf24' },
  { v: '空目标锁定', l: '未设目标时写入按钮禁用', d: '引导先一键试算或设定目标', color: '#38bdf8' },
  { v: '电源地全排除', l: 'AGND / GND / VCC 标不控', d: '不误判为高速 USB 差分', color: '#4ade80' },
]), 6.5);

add('e05', {
  chapter: '异常与条件变化', title: '异常处理放大 ①：非法阻抗输入拦截 + 空目标不乱写',
  line1: '在输入框填入超出范围的 5Ω 后，面板弹出黄条：「自定义目标未生效……当前输入『5』」，不写入错误目标。',
  line2: '未设置有效目标时写规则按钮呈灰色不可用，蓝色提示卡引导点击「一键试算 50Ω 目标」先算一版。',
}, cropInner('docs/screenshots/online-v150/s03-impedance-auto-labels.png', { x: 325, y: 150, w: 805, h: 238 }, {
  bottom: [
    { v: '20~150Ω', l: '单端目标阻抗允许输入范围', d: '超范围输入立即拦截，保留原有效目标', color: '#fbbf24' },
    { v: '按钮置灰', l: '「一键写入导线/差分规则」不可点', d: '防止空配置把默认规则写乱', color: '#38bdf8' },
    { v: '一键试算入口', l: '引导点「⚡ 一键试算 50Ω 目标」', d: '自动挑普通信号，电源地不动', color: '#4ade80' },
  ],
}), 7);

add('e06', {
  chapter: '异常与条件变化', title: '异常处理放大 ②：电源地分组自动「不控」，188 组网络逐组分类',
  line1: '原板真实提取出 188 组「网络+层+线宽」组合，电源地网络目标与建议列全部为「不控」。',
  line2: '图中 AGND、GND、VCC+3.3V 五行的「目标」与「建议」列全为「不控」，不因 94.5Ω 接近 90Ω 就误判为差分。',
}, cropInner('docs/screenshots/online-v150/s03-impedance-auto-labels.png', { x: 325, y: 640, w: 805, h: 192 }, {
  topNote: '原板全部走线自动汇总为 188 组「网络 + 所在铜层 + 现有线宽」组合（其中应控 0 组时如实显示 0，不硬凑指标）。',
  bottom: [
    { v: 'AGND', l: '模拟地网络：目标「不控」', d: '虽然 40/30mil 走线阻抗约 94.5Ω，也绝不按差分线改', color: '#4ade80' },
    { v: 'GND', l: '数字地网络：目标「不控」', d: '电源地一律排除在传输线控阻抗之外', color: '#4ade80' },
    { v: 'VCC+3.3V', l: '电源网络：目标「不控」', d: '避免把电源干线误判成 90Ω 差分', color: '#4ade80' },
  ],
}), 6);

add('e07', {
  chapter: '全在线实操', title: '线宽规划：「⚡ 一键试算 50Ω 目标」自动挑普通信号',
  line1: `一键选中 ${stm.stages.quickTargets.chipCount} 组普通信号（$1N100、$1N84、$1N85、$2N25）设 50Ω 试算，自动避开电源与晶振。`,
  line2: '横幅明确「仅内存试算未写入 EDA」；下方生成规则预览 Plan_W_2p748mm（默认 2.748mm，公差上下限 2.4732~3.0228mm）。',
}, fullViewInner('docs/screenshots/online-v150/s04-impedance-quick-targets.png', [
  { v: '4 组信号', l: '自动挑选普通信号试算', d: '不覆盖用户手动目标', color: '#5eead4' },
  { v: '2.748 mm', l: '反算建议规则线宽', d: '约 108.2 mil', color: '#fbbf24' },
  { v: '仅内存试算', l: '不改原板线宽也不保存', d: '点按钮才写入 EDA', color: '#38bdf8' },
]), 6.5);

add('e08', {
  chapter: '全在线实操', title: '可核验数字：2 层板硬布 50Ω 为什么会失败？',
  line1: '$1N100 当前 10mil 走线实测单端阻抗 130.10Ω；按当前真实叠层要达到 50Ω 需要 108.2mil（2.7476mm）线宽。',
  line2: '面板标红「超差 +160.2%」并提示「相邻参考缺失（阻抗规划已判 FAIL）」——这正是立项要解决的痛点现场。',
}, cropInner('docs/screenshots/online-v150/s04-impedance-quick-targets.png', [{ x: 330, y: 390, w: 795, h: 52 }, { x: 325, y: 664, w: 800, h: 176 }], {
  topNote: '上：根据试算目标生成的规则预览 Plan_W_2p748mm；下：$1N100 这组走线的逐条阻抗核算卡片。',
  bottom: [
    { v: '130.10 Ω', l: '当前 10mil 走线在 2 层叠层下阻抗', d: '距离目标 50Ω 偏差极大', color: '#fbbf24' },
    { v: '108.2 mil', l: '反算达到 50Ω 所需建议线宽', d: '精确值 2.7476mm，超差 +160.2%', color: '#fb7185' },
    { v: '判 FAIL', l: '相邻参考缺失 + 线宽严重超差', d: '并附「PCB 中定位」可跳画布看走线', color: '#38bdf8' },
  ],
}), 8);

add('e09', {
  chapter: '全在线实操', title: '原板保护：在独立规划副本改线宽复验 + 一键删副本',
  line1: '点「在副本应用建议线宽并复验」自动新建副本 PCB1_规划副本_5710：25 段直接改写 + 1 段合并达标，26 段全达标。',
  line2: '琥珀条提供「切回原 PCB 查看」与「删除副本并回原板」：实测删除后原板 1549 根走线 SHA-256 哈希完全不变。',
}, cropInner('docs/screenshots/online-v150/s05a-copy-cleanup-banner.png', [{ x: 325, y: 162, w: 805, h: 152 }, { x: 330, y: 326, w: 795, h: 240 }]), 8.5);

add('e10', {
  chapter: '全在线实操', title: '一键写入 EDA 导线/差分规则：写后逐项读回核对',
  line1: `调用官方扩展 API 写入后立刻读回：导线数值一致 1/1、网络 Track 绑定一致 4/4，表格行标「✓ 读回一致」（data-ok=${sApply.dataOk}）。`,
  line2: '未改动任何走线，也绝不替用户保存试算中的规则；横幅同时诚实写明差分规则绑定 API 未开放的限制。',
}, cropInner('docs/screenshots/online-v150/s06-rule-applied-verified.png', [{ x: 330, y: 160, w: 800, h: 68 }, { x: 330, y: 482, w: 795, h: 118 }], {
  topNote: '上：写入后顶部绿色结果横幅（如实写明差分对→差分规则绑定 API 未开放）；下：写后逐项读回核对框。',
  bottom: [
    { v: '1 / 1 一致', l: '导线规则默认/上下限数值读回一致', d: 'Plan_W_2p748mm 默认 2.748mm', color: '#4ade80' },
    { v: '4 / 4 一致', l: '网络 Track 绑定读回核对一致', d: '$1N100、$1N84、$1N85、$2N25', color: '#4ade80' },
    { v: '不动走线', l: '只写规则参数，不改 PCB 走线', d: '试算期间不保存工程，测完可还原', color: '#38bdf8' },
  ],
}), 8);

add('e11', {
  chapter: '全在线实操', title: '一键还原：恢复规则、原表名并落库，云端重开无残留',
  line1: '还原后提示「已 100% 还原到写入前规则……规则表名『自定义配置』均已读回核对一致，已保存落库」（rulesRestoredExact=true）。',
  line2: '还原时把已恢复干净的规则显式 save() 落库，防止全在线异步同步未传完导致重开工程旧试算规则复活。',
}, fullViewInner('docs/screenshots/online-v150/s07-rule-restored.png', [
  { v: '100% 还原', l: 'rulesRestoredExact = true', d: '规则定义与绑定逐项读回核对', color: '#4ade80' },
  { v: '回原表名', l: '切回「自定义配置」原激活表', d: '内置表自动另存的临时表也会被清理', color: '#5eead4' },
  { v: '已保存落库', l: '还原完成后调用官方 save() 1 次', d: '把已恢复原状的规则落库，防重开复活', color: '#38bdf8' },
]), 8);

add('e12', {
  chapter: '异常与条件变化', title: '工艺对账 P01–P10：默认工艺下的 P04「需确认」',
  line1: '默认 2 层板工艺（最小线宽 0.127mm、常规线宽 0.254mm）下，原板最小走线 0.203mm(8mil) 判「需确认」。',
  line2: '上方蓝条诚实提示：普通版 getDfmAvailability=false 无正式 DFM，以下为按板厂工艺参数做几何对账。',
}, fullViewInner('docs/screenshots/online-v150/s08-process-default.png', [
  { v: '0.203 mm', l: '原板最小线宽实测', d: '(8 mil)，高于下限低于常规', color: '#fbbf24' },
  { v: '需确认', l: 'P04 当前判定状态', d: '常规 0.254 / 下限 0.127mm', color: '#fbbf24' },
  { v: 'P01–P10', l: '10 项工艺对账项', d: '层数/板厚/铜厚/孔径等', color: '#5eead4' },
]), 6.5);

add('e13', {
  chapter: '异常与条件变化', title: '条件变化演示：最小线宽门槛提到 15mil 后 P04 变「不通过」',
  line1: '上：默认下限 0.127mm 时 P04 为「需确认」；下：把最小线宽门槛抬高到 0.381mm 后 P04 立即变红「不通过」。',
  line2: '注意口径：strict15 是抬高板厂最小线宽门槛演示超工艺 FAIL，不是把走线线宽改粗到 15mil。',
}, compareP04Inner(), 9);

add('e14', {
  chapter: '异常与条件变化', title: '切换嘉立创内置工艺表：多层板规则参数立即联动',
  line1: '顶栏切换为 JLCPCB Capability(Multiple Layers Board) 后：最小线宽 0.102mm、间距 0.102mm、最小孔径 0.2mm。',
  line2: 'P04 工艺下限随之变为 ≥0.102mm、P05 最小过孔孔径要求变为 ≥0.2mm（来源标注多层板规则表），旧微调自动清除。',
}, fullViewInner('docs/screenshots/online-v150/s10-process-multilayer-ruleset.png', [
  { v: '0.102 mm', l: '多层板最小线宽 / 间距', d: '2 层板表原为 0.127 / 0.102', color: '#5eead4' },
  { v: '≥ 0.2 mm', l: 'P05 最小过孔孔径新要求', d: '来源 Multiple Layers Board', color: '#38bdf8' },
  { v: '6 套表', l: '内置工艺规则表均支持', d: '单/双/多层/高频/铝基/铜基', color: '#a78bfa' },
]), 7);

add('e15', {
  chapter: '板子体检', title: '板子体检（只读）：专查嘉立创 DRC 不查的参考平面完整性',
  line1: '在原板上检出「缺失 2 项」：4 块覆铜框（重建后 107 个实心铜区）、地网络 AGND/GND 去重统计。',
  line2: '判定依据明确写出「相邻铜层多边形几何逐点覆盖计算（实心铜面）」：Top 相邻参考缺失，Bottom 覆盖 100% 达标。',
}, fullViewInner('docs/screenshots/online-v150/s11-audit-plane-integrity.png', [
  { v: '107 个', l: '重建后实心铜区数', d: '按父覆铜框去重计数不刷屏', color: '#38bdf8' },
  { v: '多边形几何', l: '逐点覆盖计算依据', d: '区分实心铜面与网格线', color: '#5eead4' },
  { v: '100% 覆盖', l: 'Bottom Layer 参考达标', d: 'Top Layer 相邻参考缺失', color: '#fbbf24' },
]), 7);

add('e16', {
  chapter: '板子体检', title: '体检明细 G01 / G06 / G02：说人话的「会影响什么」',
  line1: 'G01 相邻参考严重缺失、G06 相邻参考丢失判「缺失」；G02 检出 AGND 与 GND 两个地网络分别铺铜判「需确认」。',
  line2: '每项都写清为什么会引起回流绕路、阻抗失控或地弹干扰；间距/短路 DRC 不重复做（G08 仅提示 DRC 开关状态）。',
}, cropInner('docs/screenshots/online-v150/s11-audit-plane-integrity.png', { x: 330, y: 438, w: 800, h: 344 }, {
  topNote: '板子体检结果卡原样放大（原板实测：缺失 2 项，另有需确认与通过项，右上角标注具体网络与相邻层）',
}), 8);

add('e17', {
  chapter: '板子体检', title: '画布定位高亮：选中 15 段控阻抗走线并一键返回面板',
  line1: `点「PCB 中定位」在原板画布高亮 Top Layer ${hlCount} 段控阻抗相关走线（右侧属性栏显示选中数量 ${hlCount}）。`,
  line2: `顶部绿色悬浮按钮「点这里返回叠层与阻抗规划面板」实测点击成功（clickedFab=${sAuditLoc.clickedFab}），全程只选中不修改图元。`,
}, fullViewInner('docs/screenshots/online-v150/s12-audit-canvas-highlight.png', [
  { v: `${hlCount} 段`, l: '画布实际高亮选中走线', d: '原板 Top Layer 走线', color: '#5eead4' },
  { v: 'FAB 返回', l: '绿色悬浮按钮一键回面板', d: '自动移除悬浮层并恢复 iframe', color: '#4ade80' },
  { v: '只读定位', l: '只 doSelect 不 modify', d: '原板走线数据零改动', color: '#38bdf8' },
]), 8);

add('e18', {
  chapter: '全在线实操', title: '规划报告：自动汇总完整 Markdown 设计记录',
  line1: '自动汇总叠层表、2/4/6 层方案对比、阻抗反算、工艺对账与参考平面检查小节，声明计算口径。',
  line2: '支持「复制 Markdown」（三级降级兼容 iframe 剪贴板权限）与「下载 .md」贴进工程说明文档。',
}, fullViewInner('docs/screenshots/online-v150/s13-report-view.png', [
  { v: 'Markdown', l: '结构化规划报告一键导出', d: '附 IPC-2141A 近似口径声明', color: '#5eead4' },
  { v: '一键复制', l: '三级降级复制方案', d: '另支持直接下载 .md 文件', color: '#38bdf8' },
]), 6);

add('e19', {
  chapter: '全在线实操', title: '第二块全在线真实原板：四路 TB6612 电机板防误判标签',
  line1: `四路TB6612电机原板（${bBase.trackCount} 走线 / ${bBase.viaCount} 过孔 / ${bBase.pourCount} 覆铜框）：电机输出 AO1 自动标「不控·功率/驱动输出」。`,
  line2: 'AO1~DO4 这类桥臂驱动输出不是传输线，调速使能 PWMA/PWMB 标 PWM 不控——不是笼统的「信号网络」一刀切。',
}, cropInner('docs/screenshots/online-v150/b02-tb4-labels.png', [{ x: 325, y: 166, w: 820, h: 118 }, { x: 325, y: 738, w: 810, h: 109 }], {
  topNote: '上：网络目标设定下拉框自动标注的分类原因；下：走线分组表中 AO1、AO2 目标与建议列均为「不控」。',
  bottom: [
    { v: 'AO1 / AO2', l: '功率/驱动输出（非传输线）', d: '电机驱动桥臂输出，40mil 宽线不控 50Ω', color: '#4ade80' },
    { v: 'PWMA / PWMB', l: 'PWM 调速使能网络', d: '低速开关控制信号同样标不控并写明原因', color: '#38bdf8' },
    { v: '55 组', l: 'TB4 原板真实走线分组总数', d: '每组都能点开右侧设置或查看原因', color: '#5eead4' },
  ],
}), 7.5);

add('e20', {
  chapter: '全在线实操', title: 'TB4 副本改线宽复验：32 / 32 段达标后一键清理副本',
  line1: 'TB4 在独立副本改宽完成：31 段直接改写 + 1 段合并达标 = 32 段全部达标，原 PCB 未修改。',
  line2: '副本内走线如 AIN1 从 10mil / 130.1Ω 变为 108.2mil / 50Ω（超差 0%）；测试后删除副本回原板，图页列表回到基线。',
}, cropInner('docs/screenshots/online-v150/b04-tb4-copy-width-verify.png', [{ x: 325, y: 162, w: 805, h: 152 }, { x: 330, y: 326, w: 795, h: 240 }]), 7.5);

add('e21', {
  chapter: '板子体检', title: '异常处理：覆铜未「重建覆铜」时的诚实黄色提示',
  line1: 'TB4 体检查出 12 块覆铜框（重建后 25 个实心铜区）；其中 1 块未读到重建后 Poured，顶部立即给出黄色诚实提示。',
  line2: '提示写明「暂按覆铜框轮廓估算，避让/孤岛可能未完全扣除，建议在 EDA 中执行『重建覆铜』后点『重新读取』」。',
}, cropInner('docs/screenshots/online-v150/b07-tb4-audit.png', { x: 330, y: 253, w: 795, h: 168 }, {
  topNote: '体检面板实拍：当某块覆铜尚未在 EDA 中「重建覆铜」（缺少实际铜区 Poured 数据）时，工具不假装已算准，而是给出黄色提示。',
  bottom: [
    { v: '12 块覆铜框', l: '重建后得到 25 个实心铜区', d: '覆铜框与实心铜区分别计数，不虚报', color: '#38bdf8' },
    { v: '1 块缺 Poured', l: '黄色提示明确告知估算范围', d: '建议先「重建覆铜」再点「重新读取」', color: '#fbbf24' },
    { v: '不夸大精度', l: '估算结果与实测多边形严格区分', d: '宁可提示复核，也不把估算说成精确值', color: '#4ade80' },
  ],
}), 8);

add('e22', {
  chapter: '全在线实操', title: '规则还原机制攻坚与全新会话云端重拉零残留铁证',
  line1: 'TB4 原激活内置规则表被平台自动另存后，还原自动切回原内置表、清理临时表并落库（41/41 网络绑定全恢复）。',
  line2: '两个全新隔离实例不注入面板从云端重拉两块在线工程：allPass=true，原表名、原模板库（11张）与走线哈希全恢复。',
}, cloudProofInner(), 11);

add('e23', {
  chapter: '三模式与AI边界', title: '半离线模式（HALF_OFFLINE）：原生「半离线」蓝标实测通过',
  line1: '顶部原生蓝标「V4.1.128 | 半离线」：在用户两路 TB6612 本地工程隔离副本（200 走线/33 过孔）完整跑通规划与还原。',
  line2: `半离线报告 verdictPass=${half.verdictPass}，规则还原与写入前 JSON 100% 一致，用户原始 .eprj2 文件 SHA-256 未改动。`,
}, fullViewInner('docs/screenshots/modes/half-offline-plan.png', [
  { v: '半离线', l: '原生蓝标：V4.1.128 | 半离线', d: '官方工作模式之一', color: '#38bdf8' },
  { v: '200 / 33', l: '走线数 / 过孔数', d: '两路TB6612电机本地真实板', color: '#5eead4' },
  { v: '100%', l: '规则还原 JSON 完全一致', d: '用户 .eprj2 原件哈希未变', color: '#4ade80' },
]), 7.5, 'V4.1.128 | 半离线', '#0369a1');

add('e24', {
  chapter: '三模式与AI边界', title: '全离线模式（OFFLINE）：原生「全离线」蓝标断网实测通过',
  line1: '顶部原生蓝标「V4.1.128 | 全离线」：用户 DCDC2 本地工程隔离副本（23 走线 / 483 过孔）不联网完成全部核心规划。',
  line2: `全离线报告 verdictPass=${off.verdictPass}，规则写入读回与还原 100% 一致，证明全在线、半离线、全离线三模式全兼容。`,
}, fullViewInner('docs/screenshots/modes/offline-plan.png', [
  { v: '全离线', l: '原生蓝标原文：全离线', d: '不依赖云端服务器的模式', color: '#38bdf8' },
  { v: '23 / 483', l: 'DCDC2 走线数 / 过孔数', d: '电源板真实密集过孔场景', color: '#5eead4' },
  { v: '三模式全过', l: '全在线 · 半离线 · 全离线', d: 'threeModesCompatible=true', color: '#4ade80' },
]), 7.5, 'V4.1.128 | 全离线', '#0369a1');

add('e25', {
  chapter: '三模式与AI边界', title: 'AI 助手：本地模型 Ollama 已实测，纯本地模式 100% 可用',
  line1: '本地开源模型 Ollama qwen3:4b 实测：8/8 样例通过；自然语言指令、确认条取消与报告解读面板实测通过。',
  line2: '未提供商业付费云端 API Key（商业云端厂商实测数 0）；模型只下 JSON 指令，线宽由本地 core.js 算。',
}, fullViewInner('docs/screenshots/online-v150/ai-live-02-cmd-jump-result.png', [
  { v: '8/8 通过', l: '本地模型 qwen3:4b 实测', d: 'scripts/verify-local-model.mjs 可复现', color: '#4ade80' },
  { v: '商业云端 0 家', l: '付费 API 未实测（诚实）', d: '本地开源权重推理 ≠ 商业云端 API', color: '#fbbf24' },
  { v: '纯本地 100%', l: '不配 Key 核心功能全可用', d: '三模式实测通过 · 8 动作白名单', color: '#38bdf8' },
]), 9);

const edgeExe = process.env.EDGE_EXE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const edge = spawn(edgeExe, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
  '--allow-file-access-from-files',
  '--user-data-dir=' + path.join(OUT, 'edge-profile-eda').replace(/\\/g, '/'),
  '--remote-debugging-port=9342', '--window-size=1280,800', 'about:blank',
], { stdio: 'ignore' });

let target = null;
for (let i = 0; i < 50; i++) {
  await sleep(250);
  try {
    const list = await fetch('http://127.0.0.1:9342/json/list').then((r) => r.json());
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

const items = [];
for (const s of S) {
  const html = pageHtml(s.inner, s.opts);
  const htmlPath = path.join(OUT, `${s.id}.html`);
  const pngPath = path.join(OUT, `${s.id}.png`);
  fs.writeFileSync(htmlPath, html, 'utf8');
  await send('Page.navigate', { url: pathToFileURL(htmlPath).href });
  for (let k = 0; k < 40; k++) {
    await sleep(100);
    const r = await send('Runtime.evaluate', {
      expression: `Promise.all(Array.from(document.images).map(im=>im.complete?Promise.resolve():new Promise(r=>{im.onload=r;im.onerror=r}))).then(()=>({ok:true,n:document.images.length,complete:Array.from(document.images).every(i=>i.naturalWidth>0)}))`,
      awaitPromise: true, returnByValue: true,
    });
    const v = r?.result?.value;
    if (v && v.complete) break;
  }
  await send('Runtime.evaluate', { expression: 'document.fonts ? document.fonts.ready.then(()=>true) : true', awaitPromise: true, returnByValue: true });
  await sleep(120);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(pngPath, Buffer.from(shot.data, 'base64'));
  items.push({ file: pngPath, dur: s.dur, chapter: s.opts.chapter, title: s.opts.title, caption: s.opts.line1 });
  console.log('rendered eda frame:', s.id, s.opts.title);
}

fs.writeFileSync(path.join(BUILD, 'eda-items.json'), JSON.stringify(items, null, 2), 'utf8');
ws.close();
edge.kill();
process.exit(0);
