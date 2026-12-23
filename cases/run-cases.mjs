// 端到端运行 cases/ 下三个叠层与阻抗规划案例：真实调用 CLI --json，按 expected.json 核对断言。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const BIN = path.join(ROOT, 'bin', 'lceda-preflight.js');
const CASE_DIRS = ['case-1-4layer-usb', 'case-2-2layer-mismatch', 'case-3-process-change'];

function getByPath(obj, expr) {
  const tokens = [];
  const re = /([^.\[\]]+)|\[([^\]]+)\]/g;
  let m;
  while ((m = re.exec(String(expr))) !== null) {
    tokens.push(m[1] !== undefined ? { key: m[1] } : { filter: m[2] });
  }
  let cur = obj;
  for (const tok of tokens) {
    if (cur == null) return undefined;
    if (tok.key !== undefined) {
      cur = cur[tok.key];
    } else {
      if (!Array.isArray(cur)) return undefined;
      const conds = tok.filter.split('&').map((pair) => {
        const idx = pair.indexOf('=');
        return [pair.slice(0, idx).trim(), pair.slice(idx + 1).trim()];
      });
      cur = cur.find((item) => item && conds.every(([k, v]) => String(item[k]) === v));
    }
  }
  return cur;
}

function checkAssertion(report, a) {
  const actual = getByPath(report, a.path);
  const op = a.op || '===';
  let ok = false;
  switch (op) {
    case '===': case '==': case 'eq': ok = actual === a.value; break;
    case '!==': case '!=': case 'ne': ok = actual !== a.value; break;
    case '>': case 'gt': ok = Number(actual) > Number(a.value); break;
    case '>=': case 'gte': ok = Number(actual) >= Number(a.value); break;
    case '<': case 'lt': ok = Number(actual) < Number(a.value); break;
    case '<=': case 'lte': ok = Number(actual) <= Number(a.value); break;
    case 'between': ok = Number(actual) >= Number(a.value[0]) && Number(actual) <= Number(a.value[1]); break;
    case 'contains': ok = actual != null && typeof actual.includes === 'function' && actual.includes(a.value); break;
    case 'notContains': ok = actual != null && typeof actual.includes === 'function' && !actual.includes(a.value); break;
    case 'exists': ok = actual !== undefined && actual !== null; break;
    case 'truthy': ok = Boolean(actual); break;
    case 'falsy': ok = !actual; break;
    case 'closeTo': {
      const tol = a.tolerance != null ? Number(a.tolerance) : 0.01;
      ok = actual != null && Number.isFinite(Number(actual)) && Math.abs(Number(actual) - Number(a.value)) <= tol;
      break;
    }
    default:
      return { ok: false, desc: `${a.path} ${op} ${JSON.stringify(a.value)}（未知操作符 ${op}）` };
  }
  const show = (v) => {
    const s = JSON.stringify(v);
    return s && s.length > 80 ? s.slice(0, 40) + `…(长度${s.length})` : s;
  };
  const desc = `${a.path} ${op} ${show(a.value)}（实际 ${show(actual)}）`;
  return { ok, desc };
}

function findGroup(report, net, layerId) {
  return report.analysis.groups.find((g) => g.net === net && (layerId === undefined || g.layerId === layerId));
}

function findCheck(checks, id) {
  return (checks && checks.checks ? checks.checks : []).find((c) => c.id === id) || null;
}

const CUSTOM_CHECKS = {
  controlledSuggestMeetsProcessOrExplicit(report) {
    const minTrace = report.process.minTraceMm;
    const bad = report.analysis.controlled.filter((g) => !(g.suggestMm == null || g.suggestMm >= minTrace || g.suggestStatus === 'FAIL'));
    return {
      ok: bad.length === 0,
      desc: `所有 controlled 建议线宽 ≥ 工艺下限 ${minTrace}mm 或建议状态明确标 FAIL（不满足项：${bad.map((g) => g.net).join(',') || '无'}）`
    };
  },
  usbDiffPairFeasibleOn4L(report) {
    const dp = findGroup(report, 'USB_DP');
    const dm = findGroup(report, 'USB_DM');
    const okOne = (g) => g && g.kind === 'diff' && g.diffBest && g.diffBest.feasible === true && Math.abs(g.diffBest.zDiff - 90) <= 2;
    const ok = Boolean(okOne(dp) && okOne(dm));
    return {
      ok,
      desc: `USB_DP/USB_DM 均识别为 90Ω 差分且给出工艺可行差分方案（DP w=${dp && dp.diffBest ? dp.diffBest.wMil : '-'}mil/s=${dp && dp.diffBest ? dp.diffBest.sMil : '-'}mil zDiff=${dp && dp.diffBest ? dp.diffBest.zDiff : '-'}Ω）`
    };
  },
  case2FourLayerAndMarkdown(report) {
    const p4 = report.plans.find((p) => p.layers === 4);
    const g = findGroup(report, 'USB_DP');
    const md = report.markdown || '';
    const ok = Boolean(
      p4 && p4.singleW && p4.singleW.mm < 0.6 &&
      g && g.kind === 'diff' && g.z0 > 120 && g.status === 'FAIL' &&
      md.includes(String(g.z0)) && md.includes(String(p4.singleW.mm)) && md.includes('差分 90Ω') && md.includes('FAIL')
    );
    return {
      ok,
      desc: `4 层首项规划 singleW.mm=${p4 ? p4.singleW.mm : '-'}（<0.6）且 Markdown 同步包含 z0=${g ? g.z0 : '-'}Ω 与建议线宽结论`
    };
  },
  case3NotAllPassAndProcessSensitive(report) {
    const p09Now = findCheck(report.checks, 'P09');
    const p09Base = findCheck(report.baselineChecks, 'P09');
    const p08Now = findCheck(report.checks, 'P08');
    const rf = findGroup(report, 'RF_85');
    const ok = Boolean(
      report.process.minTraceMm === 1.5 &&
      p09Now && p09Now.status === 'FAIL' &&
      p09Base && p09Base.status === 'OK' &&
      p08Now && p08Now.status === 'FAIL' &&
      rf && rf.suggestMm < 1.5 && rf.suggestStatus === 'FAIL' &&
      report.summary.fail > 0 && report.summary.ok === 0 && report.status === 'FAIL'
    );
    return {
      ok,
      desc: `工艺下限 1.5mm 使 P09 由 OK 变 FAIL（建议线宽 ${rf ? rf.suggestMm : '-'}mm 低于 1.5mm），参考平面 P08 同为 FAIL，未误判全过`
    };
  }
};

export function runAllCases() {
  const results = [];
  for (const dirName of CASE_DIRS) {
    const caseDir = path.join(HERE, dirName);
    const input = JSON.parse(fs.readFileSync(path.join(caseDir, 'input.json'), 'utf8'));
    const expected = JSON.parse(fs.readFileSync(path.join(caseDir, 'expected.json'), 'utf8'));
    const res = spawnSync(process.execPath, [BIN, 'plan', caseDir, '--json'], {
      cwd: ROOT,
      encoding: 'utf8',
      env: process.env
    });
    const checksLog = [];
    let report = null;
    let parseError = null;

    const expectExit = expected.expectExitCode != null ? expected.expectExitCode : 0;
    const exitOk = !res.error && res.status === expectExit;
    checksLog.push({
      ok: exitOk,
      desc: `CLI 退出码为 ${expectExit}（实际 ${res.status}${res.error ? '，错误 ' + res.error.message : ''}）`
    });

    if (!res.error) {
      try {
        report = JSON.parse(res.stdout);
      } catch (err) {
        parseError = err.message;
      }
    }
    checksLog.push({ ok: report !== null, desc: `--json 输出可解析为 JSON${parseError ? '（解析失败：' + parseError + '）' : ''}` });

    if (report) {
      for (const a of expected.assertions || []) checksLog.push(checkAssertion(report, a));
      for (const key of expected.custom || []) {
        const fn = CUSTOM_CHECKS[key];
        if (!fn) checksLog.push({ ok: false, desc: `未知自定义断言：${key}` });
        else checksLog.push(fn(report));
      }
    }

    const failed = checksLog.filter((c) => !c.ok);
    const passed = failed.length === 0;
    results.push({ dirName, input, expected, report, checksLog, passed, stderr: res.stderr });

    console.log(`\n[案例] ${dirName} — ${input.name || ''}`);
    console.log(`预期核对：${passed ? '【符合预期】' : '【不符合预期】'}（通过 ${checksLog.length - failed.length}/${checksLog.length} 项断言）`);
    if (report) {
      console.log(`关键数值：铜层 ${report.stackup.coppers.length} 层，板厚 ${report.stackup.totalMm}mm；应控网络 ${report.summary.controlledCount} 组（OK ${report.summary.ok} / WARN ${report.summary.warn} / FAIL ${report.summary.fail}）；工艺对账 ${report.checks.status}（FAIL ${report.checks.fail} / WARN ${report.checks.warn}）；综合结论 ${report.status}`);
    }
    for (const item of checksLog) {
      console.log(`  ${item.ok ? '[符合]' : '[不符]'} ${item.desc}`);
    }
    if (!passed && res.stderr) {
      console.log('CLI stderr：' + res.stderr.trim());
    }
  }
  return results;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const results = runAllCases();
  const allPassed = results.every((r) => r.passed);
  console.log(`\n汇总：${results.filter((r) => r.passed).length}/${results.length} 个案例与预期匹配，总体结果：${allPassed ? '全部通过' : '存在不符'}`);
  process.exitCode = allPassed ? 0 : 1;
}
