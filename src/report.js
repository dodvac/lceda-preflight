// 报告生成：统一输出 JSON 报告与人类可读文本报告。
import { isPlacedComponent } from './extract.js';

export function buildReport({ project, sch, pcb, connectivity, electrical, ruleRun, strict }) {
  const findings = ruleRun.findings;
  const failFindings = findings.filter((f) => f.severity === 'FAIL' || (strict && f.severity === 'WARN'));
  const warnFindings = findings.filter((f) => f.severity === 'WARN' && !strict);
  const passRules = ruleRun.ruleResults.filter((r) => r.status === 'PASS').length;
  const status = failFindings.length > 0 ? 'FAIL' : warnFindings.length > 0 ? 'WARN' : 'PASS';

  return {
    tool: 'lceda-preflight',
    version: '0.2.0',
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
    electrical: electrical
      ? {
          leds: electrical.leds,
          resistors: electrical.resistors,
          limits: electrical.limits
        }
      : { leds: [], resistors: [], limits: null },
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

/** Markdown 报告：用于工作台导出与文档留档 */
export function formatMarkdown(report) {
  const lines = [];
  lines.push('# lceda-preflight 投板前体检报告');
  lines.push('');
  lines.push(`- 工程：\`${report.project.dir}\``);
  lines.push(`- 索引：\`${report.project.index}\``);
  lines.push(`- 指纹：\`${report.project.fingerprint}\``);
  lines.push(`- 工具版本：${report.version}`);
  lines.push(`- 结果：**${report.summary.status}**（失败 ${report.summary.fail}，警告 ${report.summary.warn}，通过规则 ${report.summary.passRules}/${report.summary.totalRules}）`);
  lines.push('');
  lines.push('## 解析统计');
  lines.push('');
  lines.push('| 项目 | 数量 |');
  lines.push('| --- | --- |');
  lines.push(`| 原理图页 | ${report.stats.schematicPages} |`);
  lines.push(`| 原理图器件 | ${report.stats.schematicComponents} |`);
  lines.push(`| 原理图网络 | ${report.stats.schematicNets} |`);
  lines.push(`| 网络标识 / 网络标签 | ${report.stats.schematicNetFlags} / ${report.stats.schematicNetLabels} |`);
  lines.push(`| PCB 板 / 器件 | ${report.stats.pcbBoards} / ${report.stats.pcbComponents} |`);
  lines.push(`| 焊盘网络 | ${report.stats.padNets} |`);
  lines.push(`| 解析错误 | ${report.stats.parseErrors} |`);
  lines.push('');
  if (report.electrical && report.electrical.leds && report.electrical.leds.length > 0) {
    lines.push('## 电气核算');
    lines.push('');
    lines.push('| LED | 限流电阻 | 电源 | 电流 | 电阻功耗 | 结论 |');
    lines.push('| --- | --- | --- | --- | --- | --- |');
    for (const led of report.electrical.leds) {
      const current = led.currentMa === null ? '—' : `${led.currentMa.toFixed(2)}mA`;
      const power = led.powerMw === null ? '—' : `${led.powerMw}mW / ${led.ratedPowerW * 1000}mW`;
      lines.push(`| ${led.refdes} | ${led.resistorRefdes || '—'}（${led.resistorValue || '—'}） | ${led.supplyNet || '—'} ${led.supplyV === null ? '' : led.supplyV + 'V'} | ${current} | ${power} | ${led.status} |`);
    }
    lines.push('');
  }
  lines.push('## 规则结果');
  lines.push('');
  for (const rule of report.rules) {
    lines.push(`### [${rule.status}] ${rule.id} ${rule.title}`);
    lines.push('');
    lines.push(`级别：${rule.severity} · 分类：${rule.category}`);
    lines.push('');
    if (rule.findings.length === 0) {
      lines.push('无问题。');
    } else {
      for (const f of rule.findings) {
        const where = f.evidence && f.evidence.file
          ? `（\`${f.evidence.file}${f.evidence.line ? ':' + f.evidence.line : ''}\`）`
          : '';
        lines.push(`- [${f.severity}] ${f.message}${where}`);
      }
    }
    lines.push('');
  }
  return lines.join('\n').trimEnd();
}
