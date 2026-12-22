// 统一分析管线：加载工程 → 提取原理图/PCB → 连通性 → 电气核算 → 规则 → 报告。
import { loadProject } from './project.js';
import { extractSchematic, extractPcb } from './extract.js';
import { buildConnectivity } from './connectivity.js';
import { analyzeElectrical } from './electrical.js';
import { runRules } from './rules.js';
import { buildReport } from './report.js';

export function analyzeProject(projectInput, { strict = false } = {}) {
  const project = loadProject(projectInput);
  const sch = extractSchematic(project);
  const pcb = extractPcb(project);
  const connectivity = buildConnectivity(sch);
  const electrical = analyzeElectrical({ sch, connectivity });
  const ruleRun = runRules({ project, sch, pcb, connectivity, electrical }, { strict });
  const report = buildReport({ project, sch, pcb, connectivity, electrical, ruleRun, strict });
  return { project, sch, pcb, connectivity, electrical, ruleRun, report };
}
