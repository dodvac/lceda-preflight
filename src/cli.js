// 命令行调度：解析参数、执行命令、返回退出码（0=通过，1=存在失败项，2=输入/运行异常）。
import fs from 'node:fs';
import path from 'node:path';
import { InputError } from './project.js';
import { analyzeProject } from './analyze.js';
import { RULES } from './rules.js';
import { formatHuman } from './report.js';
import { reviseProject, formatReviseHuman } from './revise.js';
import { CliError } from './cli-client.js';
import { startWorkbench } from './workbench.js';
import { loadPlanInput, evaluatePlan, formatPlanHuman } from './plan/run-plan.js';

const VERSION = '1.5.0';

function helpText() {
  return `lceda-preflight ${VERSION} — 嘉立创EDA 叠层与阻抗规划助手（附离线工程体检与副本改版联动）

用法：
  lceda-preflight plan <输入JSON路径或案例目录> [--json] [--markdown] [--out <报告.md>] [--json-out <数据.json>] [--strict]
  lceda-preflight check <工程目录或.eprj3文件> [--json] [--out <文件>] [--strict]
  lceda-preflight workbench <工程目录或.eprj3文件> [更多工程...] [--port 4173] [--no-open] [--strict]
  lceda-preflight revise <工程目录或.eprj3文件> --ref <位号> --to <C编号或器件名> [--out <副本目录>] [--json] [--strict]
  lceda-preflight rules
  lceda-preflight version
  lceda-preflight help

命令：
  check     体检一个 .eprj3 工程（只读，不修改源文件）
            --json     输出 JSON 报告
            --out FILE 把报告写入指定文件
            --strict   把 WARN 也当作失败（退出码 1）
  workbench 启动本地可视化工作台（浏览器查看原理图/PCB 预览、规则定位、电气核算与改版）
            --port N   监听端口（默认 4173，被占用时自动换下一个）
            --no-open  不自动打开浏览器
            --strict   把 WARN 也当作失败
  revise    在工程副本上通过 lceda-pro CLI 替换器件并复验（原工程保持不变）
            --ref REF  要替换的器件位号，例如 R1
            --to TARGET 替换料：立创编号（如 C21190）或库内器件名
            --out DIR  副本输出目录（默认 <工程名>-revised）
  plan      叠层识别、走线阻抗核算、板层结构规划与板厂工艺参数对账
            --json      输出完整结构化 JSON（含 Markdown 报告字段）
            --markdown  输出 Markdown 报告到标准输出
            --out FILE  将 Markdown 报告写入指定文件（不影响标准输出格式）
            --json-out FILE  将 UTF-8 JSON 报告直接写入文件（避免 PowerShell > 重定向成 UTF-16）
            --strict    结论为 FAIL 时返回退出码 1（默认仅分析结论 FAIL 也返回 0）
  rules     列出全部体检规则
  version   显示版本
  help      显示本帮助

退出码：
  0  体检通过 / 改版成功且引脚兼容、未引入新失败
  1  体检存在 FAIL / 改版引脚不兼容或引入新失败
  2  输入异常或 CLI 调用失败
`;
}

function parseArgs(argv) {
  const opts = { command: '', positional: [], json: false, markdown: false, strict: false, out: null, jsonOut: null, ref: null, to: null, port: null, noOpen: false };
  const rest = [...argv];
  if (rest.length === 0) {
    opts.command = 'help';
    return opts;
  }
  opts.command = rest.shift();
  while (rest.length > 0) {
    const a = rest.shift();
    if (a === '--json') opts.json = true;
    else if (a === '--markdown') opts.markdown = true;
    else if (a === '--strict') opts.strict = true;
    else if (a === '--no-open') opts.noOpen = true;
    else if (a === '--out') opts.out = rest.shift() || '';
    else if (a === '--json-out') opts.jsonOut = rest.shift() || '';
    else if (a === '--ref') opts.ref = rest.shift() || '';
    else if (a === '--to') opts.to = rest.shift() || '';
    else if (a === '--port') opts.port = Number(rest.shift() || 0);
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
  const { report } = analyzeProject(target, { strict: opts.strict });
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

  if (opts.command === '--help' || opts.command === '-h') opts.command = 'help';
  if (opts.command === '--version') opts.command = 'version';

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
      case 'workbench': {
        if (opts.positional.length === 0) {
          process.stderr.write('[输入错误] workbench 需要提供至少一个工程路径\n');
          return 2;
        }
        const wb = await startWorkbench({
          projects: opts.positional,
          port: opts.port || undefined,
          open: !opts.noOpen,
          strict: opts.strict
        });
        process.stdout.write(wb.url + '\n');
        return await wb.waitForClose();
      }
      case 'revise': {
        if (opts.positional.length === 0) {
          process.stderr.write('[输入错误] revise 需要提供工程路径\n');
          return 2;
        }
        const { result, exitCode } = reviseProject({
          projectInput: opts.positional[0],
          refdes: opts.ref,
          target: opts.to,
          outDir: opts.out,
          strict: opts.strict
        });
        const text = opts.json ? JSON.stringify(result, null, 2) : formatReviseHuman(result);
        process.stdout.write(text + '\n');
        return exitCode;
      }
      case 'plan': {
        if (opts.positional.length === 0) {
          process.stderr.write('[输入错误] plan 需要提供输入 JSON 路径或案例目录\n');
          return 2;
        }
        const { data } = loadPlanInput(opts.positional[0]);
        const report = evaluatePlan(data);
        if (opts.out) {
          fs.mkdirSync(path.dirname(path.resolve(opts.out)), { recursive: true });
          fs.writeFileSync(path.resolve(opts.out), report.markdown + '\n', 'utf8');
        }
        if (opts.jsonOut) {
          fs.mkdirSync(path.dirname(path.resolve(opts.jsonOut)), { recursive: true });
          fs.writeFileSync(path.resolve(opts.jsonOut), JSON.stringify(report, null, 2) + '\n', 'utf8');
        }
        const text = opts.markdown ? report.markdown : opts.json ? JSON.stringify(report, null, 2) : formatPlanHuman(report);
        process.stdout.write(text + '\n');
        if (opts.strict && report.status === 'FAIL') return 1;
        return 0;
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
    if (err instanceof CliError) {
      process.stderr.write(`[CLI 错误] ${err.code}: ${err.message}\n`);
      return 2;
    }
    process.stderr.write('[运行异常] ' + (err && err.stack ? err.stack : String(err)) + '\n');
    return 2;
  }
}
