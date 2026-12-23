// `plan` 子命令实现：叠层识别、走线阻抗核算、工艺对账、板层结构规划与报告输出。
import fs from 'node:fs';
import path from 'node:path';
import { InputError } from '../project.js';
import { getPlanCore } from './load-core.js';

export function loadPlanInput(target) {
  if (!target || !String(target).trim()) {
    throw new InputError('PLAN_INPUT_REQUIRED', 'plan 需要提供输入 JSON 路径或包含 input.json 的案例目录');
  }
  const abs = path.resolve(String(target));
  if (!fs.existsSync(abs)) {
    throw new InputError('PLAN_INPUT_NOT_FOUND', '输入路径不存在：' + abs);
  }
  let stat;
  try {
    stat = fs.statSync(abs);
  } catch (err) {
    throw new InputError('PLAN_INPUT_READ_FAILED', '无法读取输入路径：' + abs + '（' + err.message + '）');
  }
  const file = stat.isDirectory() ? path.join(abs, 'input.json') : abs;
  if (!fs.existsSync(file)) {
    throw new InputError('PLAN_INPUT_NOT_FOUND', (stat.isDirectory() ? '案例目录内未找到 input.json：' : '输入文件不存在：') + file);
  }
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    throw new InputError('PLAN_INPUT_READ_FAILED', '读取输入 JSON 失败：' + file + '（' + err.message + '）');
  }
  let data;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    throw new InputError('PLAN_INVALID_JSON', '输入 JSON 格式非法（' + file + '）：' + err.message);
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new InputError('PLAN_INVALID_INPUT', '输入 JSON 顶层必须是对象：' + file);
  }
  if (data.stackup != null && !Array.isArray(data.stackup) && !Array.isArray(data.stackup.layers)) {
    throw new InputError('PLAN_INVALID_INPUT', '输入 JSON 的 stackup 必须是数组或 {layers:[...]} 结构');
  }
  return { data, file, baseDir: path.dirname(file) };
}

function buildProcess(C, input) {
  let base = C.DEFAULT_PROCESS;
  if (input.processBase && typeof input.processBase === 'object' && !Array.isArray(input.processBase)) {
    base = C.mergeProcess(C.DEFAULT_PROCESS, input.processBase);
  } else if (typeof input.processBase === 'string' && input.processBase.trim()) {
    base = C.mergeProcess(C.DEFAULT_PROCESS, { id: input.processBase.trim(), name: input.processBase.trim() });
  }
  return C.mergeProcess(base, input.processOverrides || {});
}

function findCheck(checksResult, id) {
  return (checksResult.checks || []).find((c) => c.id === id) || null;
}

function buildConclusionLines(analysis, checks, plans, targetSingle, targetDiff) {
  const lines = [];
  const controlled = analysis.controlled || [];
  const cnt = (s) => controlled.filter((g) => g.status === s).length;
  lines.push(`- 应控阻抗网络共 ${controlled.length} 组：OK ${cnt('OK')}、WARN ${cnt('WARN')}、FAIL ${cnt('FAIL')}（工艺容差内判 OK）。`);
  const badGroups = controlled.filter((g) => g.status === 'FAIL' || g.status === 'WARN');
  for (const g of badGroups.slice(0, 8)) {
    const kindText = g.kind === 'diff' ? `差分网络（目标差分 ${g.targetDiff}Ω，单端参考目标 ${g.target}Ω）` : `单端网络（目标 ${g.target}Ω）`;
    const zText = g.z0 == null ? '无可用阻抗（参考平面缺失）' : `单端阻抗 ${g.z0}Ω` + (g.kind === 'diff' && g.z0 > 120 ? '（> 120Ω，严重偏高）' : '');
    const sugText = g.suggestMm != null ? `建议单端线宽 ${g.suggestMm}mm（${g.suggestMil}mil，${g.suggestStatus}）` : '无法给出单端建议线宽';
    const diffText = g.diffBest ? `；差分参考方案 w=${g.diffBest.wMil}mil / s=${g.diffBest.sMil}mil（${g.diffBest.status}）` : '';
    lines.push(`- [${g.status}] ${g.net || '(无名)'} @ ${g.layerName}：识别为${kindText}，当前线宽 ${g.widthMm}mm（${g.widthMil}mil），${zText}，${sugText}${diffText}。`);
  }
  const plan4 = (plans || []).find((p) => p.layers === 4);
  if (plan4) {
    lines.push(`- 4 层规划推荐（layers=4 首项）：${plan4.name}，表层介质 ${plan4.hMm}mm，单端 ${targetSingle}Ω 需线宽 ${plan4.singleW.mm}mm（${plan4.singleW.mil}mil），单端 ${targetDiff}Ω 差分方案状态 ${plan4.diff.status}，综合状态 ${plan4.status}。`);
  }
  for (const id of ['P04', 'P08', 'P09']) {
    const c = findCheck(checks, id);
    if (c) lines.push(`- 工艺对账 ${c.id} ${c.title}：[${c.status}] 当前 ${c.value} / 要求 ${c.limit} — ${c.detail}。`);
  }
  return lines;
}

export function formatPlanHuman(report) {
  const { process, stackup, analysis, checks, plans } = report;
  const lines = [];
  lines.push('=== 叠层与阻抗规划摘要 ===');
  lines.push(`工程/案例：${report.name}`);
  lines.push(`工艺参数：${process.name}（minTrace=${process.minTraceMm}mm / standardTrace=${process.standardTraceMm}mm / minGap=${process.minGapMm}mm / minHole=${process.minHoleMm}mm，阻抗容差 ±${Math.round((process.impedanceTolerance || 0) * 100)}%）`);
  lines.push(`叠层：${stackup.coppers.length} 个铜层，板厚合计 ${stackup.totalMm}mm，铜厚约 ${stackup.copperOz}oz，最小介质 ${stackup.minDielectricMm == null ? '-' : stackup.minDielectricMm + 'mm'}（叠层原始单位 ${stackup.unit}）`);
  lines.push(`走线：共 ${analysis.traceCount} 条走线、${analysis.groups.length} 个分组；应控阻抗 ${analysis.controlled.length} 组（OK ${report.summary.ok} / WARN ${report.summary.warn} / FAIL ${report.summary.fail}），整体结论 ${report.status}。`);
  lines.push('');
  lines.push('--- 网络阻抗明细（最多前 10 组，FAIL/WARN 优先） ---');
  if (!analysis.groups.length) {
    lines.push('（无走线数据）');
  } else {
    for (const g of analysis.groups.slice(0, 10)) {
      const targetText = g.kind === 'diff' ? `差分 ${g.targetDiff}Ω` : g.target ? `${g.target}Ω` : '不控';
      const zText = g.z0 == null ? 'N/A' : g.z0 + 'Ω';
      const sugText = g.suggestMm != null ? `${g.suggestMm}mm/${g.suggestMil}mil(${g.suggestStatus})` : '-';
      lines.push(`${g.net || '(无名)'} @ ${g.layerName}：宽 ${g.widthMm}mm(${g.widthMil}mil) ×${g.count}，Z0=${zText}，目标 ${targetText}，建议 ${sugText}，状态 ${g.status}${g.kind === 'none' ? '' : '，结构 ' + (g.structureType || g.structureLabel)}`);
    }
  }
  lines.push('');
  lines.push('--- 板层结构规划推荐 Top 3 ---');
  for (const [i, pl] of plans.slice(0, 3).entries()) {
    lines.push(`Top ${i + 1}：${pl.name}（${pl.layers} 层，表层介质 ${pl.hMm}mm，εr=${pl.er}，总厚 ${pl.totalMm}mm）— ${pl.status}（score ${Number(pl.score).toFixed(2)}）`);
    lines.push(`  单端 ${report.targetSingle}Ω 线宽：${pl.singleW.mm != null ? pl.singleW.mm + 'mm (' + pl.singleW.mil + 'mil)' : '不可解'} [${pl.singleW.status}]；差分 ${report.targetDiff}Ω：${pl.diff.wMm != null ? 'w=' + pl.diff.wMm + 'mm / s=' + pl.diff.sMm + 'mm' : '不可解'} [${pl.diff.status}]`);
    if (pl.pros && pl.pros.length) lines.push(`  优点：${pl.pros.join('；')}`);
    if (pl.cons && pl.cons.length) lines.push(`  注意：${pl.cons.join('；')}`);
  }
  lines.push('');
  lines.push('--- 工艺对账 ---');
  for (const c of checks.checks) {
    if (['P04', 'P05', 'P08', 'P09'].includes(c.id) || c.status !== 'OK') {
      lines.push(`[${c.status}] ${c.id} ${c.title}：${c.value}（要求 ${c.limit}）— ${c.detail}`);
    }
  }
  lines.push(`工艺对账汇总：${checks.status}（FAIL ${checks.fail} 项，WARN ${checks.warn} 项），工艺表：${checks.profileUsed}`);
  if (report.baselineChecks) {
    const bp = findCheck(report.baselineChecks, 'P04');
    const bp8 = findCheck(report.baselineChecks, 'P08');
    const bp9 = findCheck(report.baselineChecks, 'P09');
    lines.push(`默认工艺对照（未应用 processOverrides 时）：P04=${bp ? bp.status : '-'}，P08=${bp8 ? bp8.status : '-'}，P09=${bp9 ? bp9.status : '-'}`);
  }
  return lines.join('\n');
}

export function evaluatePlan(input) {
  const C = getPlanCore();
  const process = buildProcess(C, input);
  const stackOpts = { ...(input.stackupOptions || {}) };
  if (Array.isArray(input.copperLayerIds) && !stackOpts.copperLayerIds) stackOpts.copperLayerIds = input.copperLayerIds;
  const stackup = C.buildStackup(input.stackup || [], stackOpts);
  const analysis = C.analyze(stackup, Array.isArray(input.traces) ? input.traces : [], {
    process,
    overrides: input.overrides || {},
    unit: input.traceUnit
  });
  const scale = analysis.unit === 'mil' ? C.MIL_TO_MM : 1;
  const vias = Array.isArray(input.vias) ? input.vias : [];
  const checks = C.processChecks(stackup, analysis, vias, scale, process);

  const planParams = { layers: 4, ...(input.plan && typeof input.plan === 'object' ? input.plan : {}), process };
  const plans = C.planStackups(planParams);
  const targetSingle = Number((input.plan && input.plan.targetSingleZ0) || input.targetSingleZ0 || 50);
  const targetDiff = Number((input.plan && input.plan.targetDiffZ0) || input.targetDiffZ0 || 90);

  const controlled = analysis.controlled || [];
  const summary = {
    controlledCount: controlled.length,
    ok: controlled.filter((g) => g.status === 'OK').length,
    warn: controlled.filter((g) => g.status === 'WARN').length,
    fail: controlled.filter((g) => g.status === 'FAIL').length,
    traceCount: analysis.traceCount,
    groupCount: analysis.groups.length,
    checkFail: checks.fail,
    checkWarn: checks.warn,
    checksStatus: checks.status
  };
  const overallFail = summary.fail > 0 || checks.status === 'FAIL';
  const overallWarn = summary.warn > 0 || checks.status === 'WARN';

  let baselineChecks = null;
  if (input.processOverrides && Object.keys(input.processOverrides).length > 0) {
    const baseProcess = buildProcess(C, { processBase: input.processBase });
    baselineChecks = C.processChecks(stackup, C.analyze(stackup, Array.isArray(input.traces) ? input.traces : [], {
      process: baseProcess,
      overrides: input.overrides || {},
      unit: input.traceUnit
    }), vias, scale, baseProcess);
  }

  const report = {
    name: input.name || '未命名工程',
    process,
    stackup,
    analysis,
    checks,
    baselineChecks,
    plans,
    targetSingle,
    targetDiff,
    summary,
    status: overallFail ? 'FAIL' : overallWarn ? 'WARN' : 'OK'
  };
  const compare = C.compareStackupOptions ? C.compareStackupOptions({ targetSingleZ0: targetSingle, targetDiffZ0: targetDiff, process, boardMm: 1.6 }) : null;
  const markdown = [
    C.buildMarkdownReport({
      projectName: report.name,
      time: new Date().toISOString(),
      processName: `${process.name}（minTrace=${process.minTraceMm}mm，standardTrace=${process.standardTraceMm}mm）`,
      stackup,
      plans,
      compare,
      targetSingle,
      targetDiff,
      analysis,
      checks,
      showAll: false
    }),
    '',
    '## 5. 关键结论摘要',
    '',
    ...buildConclusionLines(analysis, checks, plans, targetSingle, targetDiff),
    ''
  ].join('\n');
  report.markdown = markdown;
  return report;
}
