// 嘉立创EDA专业版 CLI 客户端封装：定位可执行文件、打开/关闭会话、执行 JavaScript。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const CANDIDATES = [
  process.env.LCEDA_CLI_PATH,
  'D:\\嘉立创3.2\\lceda-pro\\lceda-pro.exe',
  path.join(os.homedir(), 'AppData', 'Local', 'Programs', 'lceda-pro', 'lceda-pro.exe'),
  'C:\\Program Files\\lceda-pro\\lceda-pro.exe'
].filter(Boolean);

export class CliError extends Error {
  constructor(code, message, detail) {
    super(message);
    this.name = 'CliError';
    this.code = code;
    this.detail = detail;
  }
}

/** 找到 lceda-pro 可执行文件；找不到时返回 null */
export function findLcedaCli() {
  for (const c of CANDIDATES) {
    if (fs.existsSync(c)) return c;
  }
  const where = spawnSync('where', ['lceda-pro'], { encoding: 'utf8' });
  if (where.status === 0) {
    const first = where.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0];
    if (first && fs.existsSync(first)) return first;
  }
  return null;
}

function parseJsonOutput(stdout) {
  const text = String(stdout || '').trim();
  if (!text) return null;
  const start = text.indexOf('{');
  if (start < 0) return null;
  try {
    return JSON.parse(text.slice(start));
  } catch {
    return null;
  }
}

export class LcedaCli {
  constructor(exePath) {
    this.exe = exePath || findLcedaCli();
    if (!this.exe) {
      throw new CliError('CLI_NOT_FOUND', '找不到 lceda-pro 可执行文件，可用环境变量 LCEDA_CLI_PATH 指定');
    }
  }

  run(args, { timeout = 120000 } = {}) {
    const res = spawnSync(this.exe, args, {
      encoding: 'utf8',
      timeout,
      maxBuffer: 32 * 1024 * 1024,
      windowsHide: true
    });
    if (res.error) {
      throw new CliError('CLI_SPAWN_FAILED', '调用 lceda-pro 失败：' + res.error.message);
    }
    const parsed = parseJsonOutput(res.stdout);
    if (res.status !== 0 || (parsed && parsed.ok === false)) {
      const msg = parsed && parsed.error ? JSON.stringify(parsed.error) : (res.stderr || res.stdout || '').slice(0, 500);
      throw new CliError('CLI_COMMAND_FAILED', `lceda-pro ${args[0]} 执行失败：${msg}`, parsed);
    }
    return parsed;
  }

  doctor() {
    return this.run(['doctor'], { timeout: 30000 });
  }

  /** 以无窗口方式打开工程，返回会话 id */
  openProject(projectFile) {
    const parsed = this.run(['open', '--path', projectFile, '--headless', 'true'], { timeout: 120000 });
    const sessionId = parsed && parsed.value && parsed.value.sessionId;
    if (!sessionId) {
      throw new CliError('CLI_OPEN_FAILED', '打开工程后未返回 sessionId', parsed);
    }
    return sessionId;
  }

  closeSession(sessionId) {
    try {
      this.run(['session', 'close', '--session', sessionId, '--destroy'], { timeout: 30000 });
    } catch {
      // 关闭失败不影响主流程结果
    }
  }

  /** 在指定会话里执行一段 JavaScript，返回 value */
  invoke(sessionId, code, { timeout = 90000 } = {}) {
    const tmpFile = path.join(os.tmpdir(), `lceda-preflight-${process.pid}-${Date.now()}.js`);
    fs.writeFileSync(tmpFile, code, 'utf8');
    try {
      const parsed = this.run(['invoke', '--session', sessionId, '--code-file', tmpFile, '--timeout', String(timeout)], {
        timeout: timeout + 30000
      });
      if (parsed && parsed.ok === true) return parsed.value;
      throw new CliError('CLI_INVOKE_FAILED', '编辑器脚本执行失败', parsed);
    } finally {
      try {
        fs.unlinkSync(tmpFile);
      } catch {
        // 临时文件清理失败可忽略
      }
    }
  }
}
