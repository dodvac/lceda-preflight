// 命令行调度：解析参数、执行命令、返回退出码（0=通过，1=存在失败项，2=输入/运行异常）。
import fs from 'node:fs';
import path from 'node:path';
import { loadProject, InputError } from './project.js';
import { extractSchematic, extractPcb } from './extract.js';
import { runRules, RULES } from './rules.js';
import { buildConnectivity } from './connectivity.js';
import { buildReport, formatHuman } from './report.js';

const VERSION = '0.1.0';

function helpText() {
  return `lceda-preflight ${VERSION} — 嘉立创EDA 投板前工程体检与改版工具

用法：
  lceda-preflight check <工程目录或.eprj3文件> [--json] [--out <文件>] [--strict]
  lceda-preflight rules
  lceda-preflight version
  lceda-preflight help

命令：
  check    体检一个 .eprj3 工程（只读，不修改源文件）
           --json     输出 JSON 报告
           --out FILE 把报告写入指定文件
           --strict   把 WARN 也当作失败（退出码 1）
  rules    列出全部体检规则
  version  显示版本
  help     显示本帮助

退出码：
  0  体检通过（无 FAIL）
  1  体检存在 FAIL（或 --strict 下的 WARN）
  2  输入异常（路径不存在、不是工程、缺少索引等）
`;
}

function parseArgs(argv) {
  const opts = { command: '', positional: [], json: false, strict: false, out: null };
  const rest = [...argv];
  if (rest.length === 0) {
    opts.command = 'help';
    return opts;
  }
  opts.command = rest.shift();
  while (rest.length > 0) {
    const a = rest.shift();
    if (a === '--json') opts.json = true;
    else if (a === '--strict') opts.strict = true;
    else if (a === '--out') opts.out = rest.shift() || '';
    else if (a === '--help' || a === '-h') opts.command = 'help';
    else if (a.startsWith('--')) {
      throw new InputError('UNKNOWN_OPTION', '未知选项：' + a);
    } else {
      opts.positional.push(a);
    }
  }
  return opts;
}

function runCheck(target, opts) {
  const project = loadProject(target);
  const sch = extractSchematic(project);
  const pcb = extractPcb(project);
  const connectivity = buildConnectivity(sch);
  const ruleRun = runRules({ project, sch, pcb, connectivity }, { strict: opts.strict });
  const report = buildReport({ project, sch, pcb, connectivity, ruleRun, strict: opts.strict });
  const text = opts.json ? JSON.stringify(report, null, 2) : formatHuman(report);
  if (opts.out) {
    fs.mkdirSync(path.dirname(path.resolve(opts.out)), { recursive: true });
    fs.writeFileSync(path.resolve(opts.out), text + '\n', 'utf8');
  }
  process.stdout.write(text + '\n');
  return report.summary.status === 'FAIL' ? 1 : 0;
}

export async function main(argv) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    process.stderr.write('[输入错误] ' + err.message + '\n');
    return 2;
  }

  try {
    switch (opts.command) {
      case 'help':
        process.stdout.write(helpText());
        return 0;
      case 'version':
        process.stdout.write(VERSION + '\n');
        return 0;
      case 'rules':
        for (const r of RULES) {
          process.stdout.write(`${r.id}  [${r.severity}]  ${r.category}  ${r.title}\n`);
        }
        return 0;
      case 'check': {
        if (opts.positional.length === 0) {
          process.stderr.write('[输入错误] check 需要提供工程路径\n');
          return 2;
        }
        return runCheck(opts.positional[0], opts);
      }
      default:
        process.stderr.write('[输入错误] 未知命令：' + opts.command + '\n');
        process.stderr.write(helpText());
        return 2;
    }
  } catch (err) {
    if (err instanceof InputError) {
      process.stderr.write(`[输入错误] ${err.code}: ${err.message}\n`);
      return 2;
    }
    process.stderr.write('[运行异常] ' + (err && err.stack ? err.stack : String(err)) + '\n');
    return 2;
  }
}
