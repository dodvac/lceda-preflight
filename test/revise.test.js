// 改版工作流测试：需要本机安装嘉立创EDA专业版 4.1.70+ 的 lceda-pro CLI；不可用时自动跳过。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findLcedaCli } from '../src/cli-client.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const bin = path.join(root, 'bin', 'lceda-preflight.js');
const fixture = path.join(here, 'fixtures', 'case-05-real-eda', 'PreflightSample');

function cliAvailable() {
  const exe = findLcedaCli();
  if (!exe) return false;
  const res = spawnSync(exe, ['doctor'], { encoding: 'utf8', timeout: 15000, windowsHide: true });
  if (res.error || res.status !== 0) return false;
  try {
    const text = String(res.stdout || '').trim();
    const parsed = JSON.parse(text.slice(text.indexOf('{')));
    return parsed.ok === true && parsed.value && parsed.value.versionMatch !== false;
  } catch {
    return false;
  }
}

const available = cliAvailable();

test('revise：在副本上替换 R1 为 C21190 并复验，原工程不变', { skip: available ? false : '本机没有可用的 lceda-pro CLI' }, () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lceda-preflight-revise-'));
  const outDir = path.join(tmp, 'revised');
  const res = spawnSync(
    process.execPath,
    [bin, 'revise', fixture, '--ref', 'R1', '--to', 'C21190', '--out', outDir, '--json'],
    { encoding: 'utf8', timeout: 180000 }
  );
  try {
    assert.equal(res.status, 0, res.stderr || res.stdout);
    const report = JSON.parse(res.stdout);
    assert.equal(report.action, 'revise');
    assert.equal(report.refdes, 'R1');
    assert.equal(report.target.name, '0603WAF1001T5E');
    assert.equal(report.target.lcsc, 'C21190');
    assert.equal(report.plan.pinCompatible, true);
    assert.equal(report.plan.pinMapping.length, 2);
    assert.equal(report.original.unchanged, true);
    assert.notEqual(report.copyDir, fixture);
    // 副本里的器件确实被替换了
    const esch = fs.readFileSync(path.join(report.copyDir, 'sch', 'Schematic1', 'P1.esch2'), 'utf8');
    assert.match(esch, /0603WAF1001T5E\.1/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
