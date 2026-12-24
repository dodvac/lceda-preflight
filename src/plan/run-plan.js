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
  const failGroups = controlled.filter((g) => g.status === 'FAIL');
  const warnGroups = controlled.filter((g) => g.status === 'WARN');
  if (!controlled.length) {
    lines.push('当前未识别到需要控阻抗的网络（USB/以太网差分、50Ω 单端时钟/射频、CAN 等）；候选信号（RGMII/SCK 等）不会未经确认自动按控阻抗 FAIL 处理。');
  } else {
    controlled.slice(0, 8).forEach((g) => {
      const st = g.status === 'OK' ? '达标' : g.status === 'WARN' ? '接近边界' : '偏离目标';
      if (g.kind === 'diff') {
        const sMil = ((g.sRefMm || 0.1524) / 0.0254).toFixed(1);
        lines.push(`${g.displayNet || g.net}@${g.layerName}：单端 Z0=${g.z0 != null ? g.z0 + 'Ω' : '不可算'}，差分 Zdiff=${g.zDiff != null ? g.zDiff + 'Ω' : '不可算'}（当前间距按 ${sMil}mil 算），目标差分 ${g.targetDiff}Ω（${st}）；建议差分 w=${g.suggestMil != null ? g.suggestMil + 'mil' : '-'}、间距 s=${g.suggestSMil != null ? g.suggestSMil + 'mil' : '-'}（单线宽 ${g.suggestMm != null ? g.suggestMm + 'mm' : '-'}）。`);
      } else {
        lines.push(`${g.displayNet || g.net}@${g.layerName}：当前 Z0=${g.z0 != null ? g.z0 + 'Ω' : '不可算'}，目标 ${g.target}Ω，建议线宽 ${g.suggestMm != null ? g.suggestMm + 'mm（' + g.suggestMil + 'mil）' : '-'}（${st}）。`);
      }
    });
  }
  const plan4 = plans.find((p) => p.layers === 4 && p.boardMatch !== false) || plans.find((p) => p.layers === 4) || plans.find((p) => p.boardMatch !== false) || plans[0];
  if (plan4) {
    lines.push(`板层结构建议：${plan4.name}，单端 ${targetSingle}Ω 约 ${plan4.singleW.mil != null ? plan4.singleW.mil + 'mil' : '无解'}，差分 ${targetDiff}Ω 方案状态 ${plan4.diff.status}（${plan4.processName || ''}）。`);
  }
  const p04 = findCheck(checks, 'P04');
  const p09 = findCheck(checks, 'P09');
  const p08 = findCheck(checks, 'P08');
  if (p08 && p08.status !== 'OK') lines.push(`参考平面提醒：P08 ${p08.status} — ${p08.detail}`);
  if (p04 && p04.status !== 'OK') lines.push(`细线工艺提醒：P04 ${p04.status} — ${p04.detail}`);
  if (p09 && p09.status !== 'OK') lines.push(`工艺可实现性提醒：P09 ${p09.status} — ${p09.detail}`);
  if (failGroups.length) lines.push(`投板前必须处理：${failGroups.length} 组受控信号偏离目标或参考缺失，建议先在「板层规划 / 叠层方案」选定匹配叠层后按推荐线宽布线。`);
  else if (warnGroups.length) lines.push(`可继续优化：${warnGroups.length} 组受控信号接近工艺或阻抗边界，建议结合板厂阻抗能力微调。`);
  return lines;
}

export function formatPlanHuman(report) {
  const lines = [];
  lines.push('lceda-preflight plan — 叠层与阻抗规划摘要：' + (report.name || '未命名'));
  lines.push('状态: ' + report.status + '（应控 OK ' + report.summary.ok + ' / WARN ' + report.summary.warn + ' / FAIL ' + report.summary.fail + '）');
  if (report.fallbackStack) lines.push('[阻断提示] 未读取到真实叠层，当前未给出替代冒充结论。');
  lines.push('叠层: ' + report.stackup.coppers.length + ' 铜层，总厚约 ' + report.stackup.totalMm + ' mm，单位 ' + report.stackup.unit);
  lines.push('工艺: ' + report.process.name + '（最小线宽 ' + report.process.minTraceMm + ' mm，常规标准线宽 ' + report.process.standardTraceMm + ' mm）');
  lines.push('');
  lines.push('走线与阻抗核算（差分对按正负网络合并成组）：');
  report.analysis.groups.forEach((g) => {
    if (g.kind === 'diff') {
      const sMil = (g.sRefMm / 0.0254).toFixed(1);
      lines.push(`  [${g.status}] ${g.displayNet || g.net} @ ${g.layerName} | 线宽 ${g.widthMil}mil | Zdiff=${g.zDiff}Ω (间距 ${sMil}mil)，单端 Z0=${g.z0}Ω | 目标差分 ${g.targetDiff}Ω | 建议 w=${g.suggestMil}mil / s=${g.suggestSMil}mil`);
    } else if (g.kind === 'candidate') {
      lines.push(`  [候选] ${g.displayNet || g.net} @ ${g.layerName} | 线宽 ${g.widthMil}mil | Z0=${g.z0}Ω | 建议参考 ${g.target}Ω（线宽 ${g.suggestMil}mil，需确认后再控）`);
    } else {
      lines.push(`  [${g.status}] ${g.displayNet || g.net} @ ${g.layerName} | 线宽 ${g.widthMil}mil | Z0=${g.z0}Ω | 目标 ${g.target ? g.target + 'Ω' : '不控'} | 建议 ${g.suggestMil != null ? g.suggestMil + 'mil' : '-'}`);
    }
  });
  lines.push('');
  if (report.audit) {
    lines.push('板子体检（参考平面与铺地，共 ' + report.audit.items.length + ' 项）：');
    report.audit.items.forEach((it) => lines.push(`  [${it.level}] ${it.id} ${it.title}: ${it.detail}`));
    lines.push('');
  }
  lines.push('工艺对账：');
  report.checks.checks.forEach((c) => {
    lines.push(`  [${c.status}] ${c.id} ${c.title}: ${c.value}（要求 ${c.limit}）`);
  });
  if (report.baselineChecks) {
    const p08 = findCheck(report.baselineChecks, 'P08');
    const p04 = findCheck(report.baselineChecks, 'P04');
    const p09 = findCheck(report.baselineChecks, 'P09');
    if (p04 && p08 && p09) lines.push('基准工艺对比：基准 P04=' + p04.status + '，P08=' + p08.status + '，P09=' + p09.status);
  }
  return lines.join('\n');
}

export function evaluatePlan(input) {
  if (!input || typeof input !== 'object') {
    throw new InputError('PLAN_INVALID_INPUT', '输入 JSON 顶层必须是对象');
  }
  const C = getPlanCore();
  let stackRows = input.stackup;
  let stackup;
  let fallbackStack = false;
  const stackOpts = Object.assign({}, input.stackupOptions || {});
  if (Array.isArray(input.copperLayerIds) && !stackOpts.copperLayerIds) stackOpts.copperLayerIds = input.copperLayerIds;
  if (Array.isArray(stackRows)) {
    stackup = C.buildStackup(stackRows, stackOpts);
  } else if (stackRows && Array.isArray(stackRows.layers)) {
    stackup = C.buildStackup(stackRows.layers, stackOpts);
  } else {
    stackup = C.buildStackup([
      { layerId: 1, layerName: 'Top Layer', kind: 'copper', material: 'Copper', thickness: 1.378, zIndex: 1000 },
      { layerId: 3, layerName: 'FR4', kind: 'dielectric', material: 'FR4', thickness: 59.449, permittivity: 4.5, zIndex: 1001 },
      { layerId: 2, layerName: 'Bottom Layer', kind: 'copper', material: 'Copper', thickness: 1.378, zIndex: 1002 }
    ], stackOpts);
    fallbackStack = true;
  }
  if (input.fallbackStack === true || (input.stackupMeta && input.stackupMeta.fallback === true)) fallbackStack = true;

  const process = buildProcess(C, input);
  const traces = Array.isArray(input.traces) ? input.traces : [];
  const vias = Array.isArray(input.vias) ? input.vias : [];
  const overrides = input.overrides || {};
  const traceUnitOpt = input.traceUnit || input.unit;

  // 相邻参考平面真实覆盖计算（支持 pours/shapes 多边形或 rectMm；无铺铜输入时不硬判 P08 FAIL）
  const rawPours = Array.isArray(input.pours) ? input.pours : (Array.isArray(input.shapes) ? input.shapes : []);
  let refCoverage = null;
  let audit = null;
  const copperOrder = (Array.isArray(input.copperOrder) && input.copperOrder.length)
    ? input.copperOrder.map((c) => (typeof c === 'number' ? { layerId: c, name: c === 1 ? 'Top Layer' : c === 2 ? 'Bottom Layer' : 'Layer ' + c } : c))
    : (stackup.coppers || []).map((c) => ({ layerId: c.layerId, name: c.name, type: (input.layerTypes && input.layerTypes[c.layerId]) || null }));
  const layerNames = {};
  copperOrder.forEach((c) => { layerNames[c.layerId] = c.name || ('Layer ' + c.layerId); });

  if (rawPours.length || input.computeRefCoverage === true) {
    refCoverage = C.computeRefCoverage({
      copperOrder,
      shapes: rawPours,
      traces: traces.map((t) => ({
        net: t.net, layer: t.layerId != null ? t.layerId : t.layer,
        x: t.x, y: t.y, x1: t.x1, y1: t.y1, x2: t.x2, y2: t.y2
      })),
      coordUnit: input.traceCoordUnit || 'mm',
      pourCoordUnit: input.pourCoordUnit || 'mm',
      ySign: input.ySign != null ? input.ySign : 1
    });
  }

  const analysis = C.analyze(stackup, traces, { process, overrides, unit: traceUnitOpt, diffPairs: input.diffPairs, refCoverage });
  const scale = analysis.unit === 'mil' ? C.MIL_TO_MM : 1;
  const checks = C.processChecks(stackup, analysis, vias, scale, process, { refCoverage });
  const baseProcess = buildProcess(C, { processBase: input.processBase });
  // 基准工艺对照只还原工艺覆盖（processOverrides），保留相同阻抗目标覆盖 overrides 与相同参考平面几何数据（控制变量）
  const baselineAnalysis = C.analyze(stackup, traces, { process: baseProcess, overrides: overrides, unit: traceUnitOpt, diffPairs: input.diffPairs, refCoverage });
  const baselineChecks = C.processChecks(stackup, baselineAnalysis, vias, scale, baseProcess, { refCoverage });

  const targetSingle = Number(input.targetSingleZ0) > 0 ? Number(input.targetSingleZ0) : 50;
  const targetDiff = Number(input.targetDiffZ0) > 0 ? Number(input.targetDiffZ0) : 90;
  const planParams = {
    layers: input.plan && input.plan.layers ? Number(input.plan.layers) : (stackup.coppers.length >= 4 ? stackup.coppers.length : 4),
    targetSingleZ0: input.plan && input.plan.targetSingleZ0 ? Number(input.plan.targetSingleZ0) : targetSingle,
    targetDiffZ0: input.plan && input.plan.targetDiffZ0 ? Number(input.plan.targetDiffZ0) : targetDiff,
    process: process,
    processByLayers: input.processByLayers,
    processOverrides: input.processOverrides,
    boardMm: input.plan && input.plan.boardMm ? Number(input.plan.boardMm) : (input.boardMm ? Number(input.boardMm) : 1.6),
    copperOz: input.plan && input.plan.copperOz ? Number(input.plan.copperOz) : (input.copperOz ? Number(input.copperOz) : 1),
    er: input.plan && input.plan.er ? Number(input.plan.er) : undefined
  };
  const plans = planParams.layers === 2 || planParams.layers === 4 || planParams.layers === 6
    ? C.planStackups(planParams)
    : C.planStackups(Object.assign({}, planParams, { layers: 4 }));
  const compare = C.compareStackupOptions({
    targetSingleZ0: planParams.targetSingleZ0, targetDiffZ0: planParams.targetDiffZ0,
    process, processByLayers: input.processByLayers, processOverrides: input.processOverrides,
    boardMm: input.compareBoardMm != null ? Number(input.compareBoardMm) : 1.6,
    copperOz: planParams.copperOz
  });

  // 板子体检（参考平面与铺地）：与叠层规划共用同一份参考平面覆盖结果，避免口径漂移
  audit = C.boardAudit({
    pours: rawPours,
    shapes: rawPours,
    traces: traces.map((t) => ({
      net: t.net, layer: t.layerId != null ? t.layerId : t.layer,
      x: t.x, y: t.y, x1: t.x1, y1: t.y1, x2: t.x2, y2: t.y2
    })),
    copperOrder,
    copperLayers: copperOrder.map((c) => c.layerId),
    layerNames,
    controlledNets: Array.from(new Set((analysis.controlled || []).reduce((acc, g) => acc.concat(g.nets && g.nets.length ? g.nets : [g.net]), []))),
    process,
    refCoverage,
    incompleteStackup: !!stackup.incompleteStackup,
    traceCoordUnit: input.traceCoordUnit || 'mm'
  });

  const summary = {
    controlledCount: analysis.controlled.length,
    ok: analysis.controlled.filter((g) => g.status === 'OK').length,
    warn: analysis.controlled.filter((g) => g.status === 'WARN').length,
    fail: analysis.controlled.filter((g) => g.status === 'FAIL').length,
    groupCount: analysis.groups.length,
    candidateCount: (analysis.candidates || []).length,
    checkFail: checks.fail || 0,
    checkWarn: checks.warn || 0,
    checksStatus: checks.status,
    auditFail: audit ? audit.fail : 0,
    auditWarn: audit ? audit.warn : 0
  };
  const overallFail = summary.fail > 0 || checks.status === 'FAIL';
  const overallWarn = summary.warn > 0 || checks.status === 'WARN';
  const conclusion = buildConclusionLines(analysis, checks, plans, planParams.targetSingleZ0, planParams.targetDiffZ0);
  if (fallbackStack) conclusion.unshift('重要：未在输入中提供有效 PCB 叠层，当前使用占位参考叠层仅作结构示意，不能作为投板结论。');

  const baseMd = C.buildMarkdownReport({
    projectName: input.name || '当前 PCB 工程', processName: process.name || '-',
    targetSingle: planParams.targetSingleZ0, targetDiff: planParams.targetDiffZ0,
    model: stackup, stackup, process, analysis, checks, plans, compare, showAll: true, audit, fallbackStack
  });
  const markdown = baseMd +
    '\n## 5. 关键结论摘要\n\n' + conclusion.map((l) => '- ' + l).join('\n') + '\n';

  return {
    name: input.name || 'lceda-preflight 叠层与阻抗规划',
    version: '1.5.0',
    fallbackStack: fallbackStack,
    status: overallFail ? 'FAIL' : overallWarn ? 'WARN' : 'OK',
    summary,
    targetSingle: planParams.targetSingleZ0,
    targetDiff: planParams.targetDiffZ0,
    stackup: {
      unit: stackup.unit,
      totalMm: stackup.totalMm,
      coppers: stackup.coppers.map((c) => ({ layerId: c.layerId, name: c.name, mm: roundLocal(c.mm, 4) })),
      dielectrics: stackup.items.filter((l) => !l.copper && !l.mask && l.mm > 0).map((l) => ({ name: l.name, mm: roundLocal(l.mm, 4), er: l.er }))
    },
    process: Object.assign({}, process),
    diffPairs: input.diffPairs || [],
    analysis: {
      unit: analysis.unit, traceScale: analysis.traceScale, traceCount: analysis.traceCount,
      controlled: analysis.controlled, candidates: analysis.candidates || [], groups: analysis.groups
    },
    checks: Object.assign({}, checks),
    baselineChecks: Object.assign({}, baselineChecks),
    baselineProcess: Object.assign({}, baseProcess),
    refCoverage: refCoverage ? { byNetLayer: refCoverage.byNetLayer, byLayer: refCoverage.byLayer, meta: refCoverage.meta } : null,
    audit: audit ? { status: audit.status, fail: audit.fail, warn: audit.warn, ok: audit.ok, items: audit.items, summary: audit.summary } : null,
    plans, compare,
    conclusion,
    markdown
  };
}

function roundLocal(v, p) {
  const n = Number(v);
  if (!isFinite(n)) return n;
  const f = Math.pow(10, p == null ? 4 : p);
  return Math.round(n * f) / f;
}
