// 改版工作流：复制工程副本 → 通过 lceda-pro CLI 替换器件 → 离线复验并输出前后对比。
import fs from 'node:fs';
import path from 'node:path';
import { loadProject, InputError } from './project.js';
import { extractSchematic, extractPcb, isPlacedComponent } from './extract.js';
import { buildConnectivity } from './connectivity.js';
import { runRules } from './rules.js';
import { buildReport, formatHuman } from './report.js';
import { LcedaCli, CliError } from './cli-client.js';

const LCSC_RE = /^C\d+$/i;

function analyze(projectInput, strict) {
  const project = loadProject(projectInput);
  const sch = extractSchematic(project);
  const pcb = extractPcb(project);
  const connectivity = buildConnectivity(sch);
  const ruleRun = runRules({ project, sch, pcb, connectivity }, { strict });
  const report = buildReport({ project, sch, pcb, connectivity, ruleRun, strict });
  return { project, sch, pcb, connectivity, report };
}

function uniqueCopyDir(baseDir) {
  if (!fs.existsSync(baseDir)) return baseDir;
  for (let i = 2; i < 100; i++) {
    const candidate = `${baseDir}-${i}`;
    if (!fs.existsSync(candidate)) return candidate;
  }
  throw new InputError('OUT_EXISTS', '副本目录已存在：' + baseDir);
}

function findingKey(f) {
  return `${f.ruleId}|${f.message}`;
}

function diffFindings(beforeFindings, afterFindings) {
  const beforeSet = new Set(beforeFindings.map(findingKey));
  const afterSet = new Set(afterFindings.map(findingKey));
  return {
    removed: beforeFindings.filter((f) => !afterSet.has(findingKey(f))),
    added: afterFindings.filter((f) => !beforeSet.has(findingKey(f)))
  };
}

function summarizeComponent(comp) {
  if (!comp) return null;
  return {
    designator: comp.designator,
    partId: comp.partId,
    value: comp.value,
    name: comp.name,
    supplierPart: comp.supplierPart,
    footprint: comp.footprint,
    deviceName: comp.deviceName
  };
}

function buildInvokeCode({ primitiveId, schematicName, pageName, target }) {
  const t = JSON.stringify(target);
  return `
let p = null;
for (let i = 0; i < 40; i++) {
  p = await eda.dmt_Project.getCurrentProjectInfo();
  if (p && p.data && p.data.length > 0) break;
  await new Promise((r) => setTimeout(r, 250));
}
if (!p || !p.data || p.data.length === 0) return { ok: false, error: 'PROJECT_NOT_READY' };
const ctx = { projectId: p.uuid, schematicName: ${JSON.stringify(schematicName)}, pageName: ${JSON.stringify(pageName)} };
const primitiveId = ${JSON.stringify(primitiveId)};
const target = ${t};
const oldGeo = await eda.sch_SourcePin.getGeometry({ ...ctx, primitiveId });
let dev = null;
try {
  if (/^C\\d+$/i.test(target)) {
    dev = await eda.lib_Device.getByLcscIds(target.toUpperCase());
  } else {
    const arr = await eda.lib_Device.search(target, undefined, undefined, undefined, 10, 1);
    if (Array.isArray(arr)) dev = arr.find((d) => d && d.name === target) || arr[0] || null;
    else dev = arr;
  }
} catch (e) {
  return { ok: false, error: 'DEVICE_LOOKUP_FAILED', message: String(e && e.message ? e.message : e) };
}
if (!dev || !dev.name) return { ok: false, error: 'DEVICE_NOT_FOUND', target };
const rep = await eda.sch_SourcePrimitiveComponent.replace({ ...ctx, primitiveId, libraryUuid: dev.libraryUuid, name: dev.name });
if (!rep || !rep.ok) return { ok: false, error: 'REPLACE_FAILED', rep };
await new Promise((r) => setTimeout(r, 800));
const ready = await eda.sch_SourceDocument.waitForPersistReady({ projectId: ctx.projectId, timeoutMs: 30000 });
const newGeo = await eda.sch_SourcePin.getGeometry({ ...ctx, primitiveId });
const props = dev.otherProperty || {};
return {
  ok: true,
  target: {
    name: dev.name,
    lcsc: props['Supplier Part'] || (/^C\\d+$/i.test(target) ? target.toUpperCase() : ''),
    manufacturer: props['Manufacturer'] || dev.manufacturer || '',
    manufacturerPart: props['Manufacturer Part'] || dev.manufacturerId || '',
    footprintName: dev.footprintName || props['Supplier Footprint'] || props['Footprint'] || ''
  },
  oldPins: oldGeo && oldGeo.ok ? oldGeo.value : [],
  newPins: newGeo && newGeo.ok ? newGeo.value : [],
  ready
};
`;
}

export function reviseProject({ projectInput, refdes, target, outDir, strict = false }) {
  if (!refdes) throw new InputError('REFDES_MISSING', '缺少 --ref 位号参数');
  if (!target) throw new InputError('TARGET_MISSING', '缺少 --to 目标器件参数（立创编号或器件名）');

  const before = analyze(projectInput, strict);
  const comp = before.sch.components.find((c) => isPlacedComponent(c) && c.designator === refdes);
  if (!comp) {
    throw new InputError('REFDES_NOT_FOUND', `原理图中找不到位号 ${refdes}`);
  }

  // 从源文件路径推导所属原理图与图页名称：sch/<schematic>/<page>.esch2
  const relParts = comp.file.split('/');
  if (relParts.length < 3 || relParts[0] !== 'sch') {
    throw new InputError('PAGE_PATH_UNSUPPORTED', '无法从路径推导原理图/图页名称：' + comp.file);
  }
  const schematicName = relParts[1];
  const pageName = path.basename(relParts[relParts.length - 1], '.esch2');

  const defaultOut = path.join(path.dirname(before.project.dir), path.basename(before.project.dir) + '-revised');
  const copyDir = uniqueCopyDir(outDir ? path.resolve(outDir) : defaultOut);
  fs.cpSync(before.project.dir, copyDir, { recursive: true });
  const copyIndexFile = path.join(copyDir, path.basename(before.project.indexFile));

  const cli = new LcedaCli();
  const doctor = cli.doctor();
  if (!doctor || doctor.ok !== true || !doctor.value || doctor.value.versionMatch === false) {
    throw new CliError('CLI_DOCTOR_FAILED', 'lceda-pro doctor 检查未通过', doctor);
  }

  const sessionId = cli.openProject(copyIndexFile);
  let invoked;
  try {
    invoked = cli.invoke(sessionId, buildInvokeCode({ primitiveId: comp.id, schematicName, pageName, target }), { timeout: 90000 });
  } finally {
    cli.closeSession(sessionId);
  }
  if (!invoked || invoked.ok !== true) {
    throw new CliError('REVISE_FAILED', '改版执行失败：' + JSON.stringify(invoked), invoked);
  }

  // 复验副本（离线只读）
  const after = analyze(copyDir, strict);

  // 确认原工程没有被修改
  const originalAfter = loadProject(projectInput);
  const originalUnchanged = originalAfter.fingerprint === before.project.fingerprint;

  const oldPins = Array.isArray(invoked.oldPins) ? invoked.oldPins : [];
  const newPins = Array.isArray(invoked.newPins) ? invoked.newPins : [];
  const oldNumbers = oldPins.map((p) => String(p.pinNumber));
  const newNumbers = newPins.map((p) => String(p.pinNumber));
  const newSet = new Set(newNumbers);
  const oldSet = new Set(oldNumbers);
  const pinMapping = oldPins.map((p) => ({
    pinNumber: String(p.pinNumber),
    pinName: p.pinName || '',
    x: p.x,
    y: p.y,
    mappedTo: newSet.has(String(p.pinNumber)) ? String(p.pinNumber) : null
  }));
  const removedPins = oldNumbers.filter((n) => !newSet.has(n));
  const addedPins = newNumbers.filter((n) => !oldSet.has(n));
  const pinCompatible = removedPins.length === 0 && addedPins.length === 0;

  const afterComp = after.sch.components.find((c) => isPlacedComponent(c) && c.designator === refdes);
  const findingsDiff = diffFindings(before.report.findings, after.report.findings);
  const newFails = findingsDiff.added.filter((f) => f.severity === 'FAIL' || (strict && f.severity === 'WARN'));

  const result = {
    tool: 'lceda-preflight',
    version: '0.1.0',
    action: 'revise',
    refdes,
    target: invoked.target,
    copyDir,
    original: {
      dir: before.project.dir,
      fingerprintBefore: before.project.fingerprint,
      fingerprintAfter: originalAfter.fingerprint,
      unchanged: originalUnchanged
    },
    plan: {
      from: summarizeComponent(comp),
      to: invoked.target,
      pinMapping,
      pinCompatible,
      removedPins,
      addedPins
    },
    before: {
      status: before.report.summary.status,
      fail: before.report.summary.fail,
      warn: before.report.summary.warn
    },
    after: {
      status: after.report.summary.status,
      fail: after.report.summary.fail,
      warn: after.report.summary.warn
    },
    diff: {
      removedFindings: findingsDiff.removed,
      addedFindings: findingsDiff.added,
      componentBefore: summarizeComponent(comp),
      componentAfter: summarizeComponent(afterComp)
    },
    reports: { before: before.report, after: after.report }
  };

  const ok = originalUnchanged && pinCompatible && newFails.length === 0;
  return { result, exitCode: ok ? 0 : 1 };
}

export function formatReviseHuman(result) {
  const lines = [];
  lines.push('lceda-preflight 改版报告');
  lines.push(`工程副本：${result.copyDir}`);
  lines.push(`原工程：${result.original.dir}（未修改：${result.original.unchanged ? '是' : '否'}）`);
  lines.push(`改版对象：${result.refdes}`);
  lines.push(`替换料：${result.target.name}${result.target.lcsc ? '（' + result.target.lcsc + '）' : ''}`);
  if (result.target.manufacturer || result.target.footprintName) {
    lines.push(`厂商/封装：${result.target.manufacturer || '-'} / ${result.target.footprintName || '-'}`);
  }
  lines.push(`引脚映射：${result.plan.pinMapping.length} 个引脚，兼容：${result.plan.pinCompatible ? '是' : '否'}`);
  for (const m of result.plan.pinMapping) {
    lines.push(`  - 引脚 ${m.pinNumber}${m.pinName ? '(' + m.pinName + ')' : ''} @ (${m.x},${m.y}) -> ${m.mappedTo === null ? '无对应引脚' : '引脚 ' + m.mappedTo}`);
  }
  if (!result.plan.pinCompatible) {
    lines.push(`  移除引脚：${result.plan.removedPins.join(', ') || '无'}；新增引脚：${result.plan.addedPins.join(', ') || '无'}`);
  }
  lines.push(`改版前：${result.before.status}（失败 ${result.before.fail}，警告 ${result.before.warn}）`);
  lines.push(`改版后：${result.after.status}（失败 ${result.after.fail}，警告 ${result.after.warn}）`);
  if (result.diff.componentBefore || result.diff.componentAfter) {
    const b = result.diff.componentBefore || {};
    const a = result.diff.componentAfter || {};
    lines.push(`器件属性：${b.value || b.name || b.partId || '-'} -> ${a.value || a.name || a.partId || '-'}`);
  }
  lines.push(`已消除问题：${result.diff.removedFindings.length} 条；新增问题：${result.diff.addedFindings.length} 条`);
  for (const f of result.diff.addedFindings) {
    lines.push(`  + [${f.severity}] ${f.ruleId} ${f.message}`);
  }
  for (const f of result.diff.removedFindings) {
    lines.push(`  - [${f.severity}] ${f.ruleId} ${f.message}`);
  }
  return lines.join('\n');
}
