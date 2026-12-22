// 报告生成：统一输出 JSON 报告与人类可读文本报告。
import { isPlacedComponent } from './extract.js';

export function buildReport({ project, sch, pcb, connectivity, ruleRun, strict }) {
  const findings = ruleRun.findings;
  const failFindings = findings.filter((f) => f.severity === 'FAIL' || (strict && f.severity === 'WARN'));
  const warnFindings = findings.filter((f) => f.severity === 'WARN' && !strict);
  const passRules = ruleRun.ruleResults.filter((r) => r.status === 'PASS').length;
  const status = failFindings.length > 0 ? 'FAIL' : warnFindings.length > 0 ? 'WARN' : 'PASS';

  return {
    tool: 'lceda-preflight',
    version: '0.1.0',
    strict: Boolean(strict),
    project: {
      dir: project.dir,
      index: project.indexRel,
      fingerprint: project.fingerprint
    },
    summary: {
      status,
      fail: failFindings.length,
      warn: warnFindings.length,
      passRules,
      totalRules: ruleRun.ruleResults.length
    },
    stats: {
      schematicPages: sch.pages.length,
      schematicComponents: sch.components.filter(isPlacedComponent).length,
      schematicNetFlags: sch.netFlags.length,
      schematicNetLabels: sch.netLabels.length,
      pcbBoards: pcb.boards.length,
      pcbComponents: pcb.components.length,
      padNets: pcb.padNets.length,
      schematicNets: connectivity ? connectivity.nets.length : 0,
      parseErrors: project.parseErrors.length
    },
    findings,
    rules: ruleRun.ruleResults.map((r) => ({
      id: r.id,
      title: r.title,
      severity: r.severity,
      category: r.category,
      status: r.status,
      findings: r.findings
    }))
  };
}

export function formatHuman(report) {
  const lines = [];
  lines.push('lceda-preflight 投板前体检报告');
  lines.push('工程：' + report.project.dir);
  lines.push('索引：' + report.project.index);
  lines.push('指纹：' + report.project.fingerprint);
  lines.push(
    `解析：原理图 ${report.stats.schematicPages} 页 / 器件 ${report.stats.schematicComponents} 个 / 网络 ${report.stats.schematicNets} 个 / PCB ${report.stats.pcbBoards} 块 / PCB 器件 ${report.stats.pcbComponents} 个 / 解析错误 ${report.stats.parseErrors} 条`
  );
  lines.push(
    `结果：${report.summary.status}（失败 ${report.summary.fail}，警告 ${report.summary.warn}，通过规则 ${report.summary.passRules}/${report.summary.totalRules}）`
  );
  lines.push('');
  for (const rule of report.rules) {
    const tag = rule.status === 'PASS' ? 'PASS' : rule.status;
    lines.push(`[${tag}] ${rule.id} ${rule.title}`);
    for (const f of rule.findings) {
      const where = f.evidence && f.evidence.file
        ? `（${f.evidence.file}${f.evidence.line ? ':' + f.evidence.line : ''}）`
        : '';
      lines.push(`       - ${f.message}${where}`);
    }
  }
  return lines.join('\n');
}
