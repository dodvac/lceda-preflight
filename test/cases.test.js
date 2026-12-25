// 端到端案例与 `plan` CLI 契约测试：真实子进程调用 bin/lceda-preflight.js。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const bin = path.join(root, 'bin', 'lceda-preflight.js');
const casesDir = path.join(root, 'cases');

function runCli(args, opts = {}) {
  return spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8', cwd: root, ...opts });
}

test('cases/run-cases.mjs 顺序执行三个案例全部符合预期，退出码 0；help/--help/version 入口正常', () => {
  for (const flag of ['help', '--help', '-h']) {
    const h = runCli([flag]);
    assert.equal(h.status, 0, flag + ' 应返回退出码 0：' + h.stderr);
    assert.ok(h.stdout.includes('lceda-preflight 1.5.1') && h.stdout.includes('plan'), h.stdout.slice(0, 80));
  }
  const v = runCli(['version']);
  assert.equal(v.status, 0);
  assert.ok(v.stdout.trim().includes('1.5.1'), v.stdout);
  const out = execFileSync(process.execPath, [path.join(casesDir, 'run-cases.mjs')], {
    cwd: root,
    encoding: 'utf8',
    env: process.env
  });
  assert.ok(out.includes('3/3 个案例与预期匹配'), out);
  assert.ok(out.includes('全部通过'), out);
  for (const dir of ['case-1-4layer-usb', 'case-2-2layer-mismatch', 'case-3-process-change']) {
    assert.ok(out.includes(dir), '输出缺少案例目录 ' + dir);
  }
});

test('案例目录与 input.json 文件路径两种方式均可作为 plan 入参，默认退出码 0', () => {
  const caseDir = path.join(casesDir, 'case-2-2layer-mismatch');
  const r1 = runCli(['plan', caseDir, '--json']);
  assert.equal(r1.status, 0, r1.stderr);
  const r2 = runCli(['plan', path.join(caseDir, 'input.json'), '--json']);
  assert.equal(r2.status, 0, r2.stderr);
  const j1 = JSON.parse(r1.stdout);
  const j2 = JSON.parse(r2.stdout);
  assert.equal(j1.analysis.groups.length, j2.analysis.groups.length);
  assert.equal(j1.status, 'FAIL');
});

test('--markdown 输出 Markdown 报告，--out 写入 Markdown 文件且不影响退出码', () => {
  const caseDir = path.join(casesDir, 'case-2-2layer-mismatch');
  const rMd = runCli(['plan', caseDir, '--markdown']);
  assert.equal(rMd.status, 0, rMd.stderr);
  assert.ok(rMd.stdout.startsWith('# 叠层与阻抗规划报告'), rMd.stdout.slice(0, 80));
  assert.ok(rMd.stdout.includes('USB_DP'));

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lceda-plan-out-'));
  try {
    const outFile = path.join(tmpDir, 'nested', 'report.md');
    const rOut = runCli(['plan', caseDir, '--out', outFile, '--json']);
    assert.equal(rOut.status, 0, rOut.stderr);
    const written = fs.readFileSync(outFile, 'utf8');
    assert.ok(written.includes('# 叠层与阻抗规划报告'));
    assert.ok(written.includes('130.1'));
    const j = JSON.parse(rOut.stdout);
    assert.equal(j.status, 'FAIL');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('--json-out 直接写 UTF-8 JSON 文件，避免 PowerShell > 重定向 UTF-16 编码问题，且不污染 stdout', () => {
  const caseDir = path.join(casesDir, 'case-1-4layer-usb');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lceda-json-out-'));
  try {
    const jsonFile = path.join(tmpDir, 'nested', 'result.json');
    const r = runCli(['plan', caseDir, '--json-out', jsonFile]);
    assert.equal(r.status, 0, r.stderr);
    const raw = fs.readFileSync(jsonFile, 'utf8');
    const parsed = JSON.parse(raw);
    assert.equal(parsed.version, '1.5.1');
    assert.equal(parsed.status, 'OK');
    assert.equal(parsed.analysis.controlled.length, 2);
    assert.ok(r.stdout.includes('Zdiff=90.18'), '人类可读输出应明确打印差分阻抗 Zdiff 而不是把单端 Z0 当差分阻抗：' + r.stdout.slice(0, 400));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('结论为 FAIL 时默认返回 0，加 --strict 返回 1', () => {
  const caseDir = path.join(casesDir, 'case-2-2layer-mismatch');
  const normal = runCli(['plan', caseDir]);
  assert.equal(normal.status, 0, normal.stderr);
  assert.ok(normal.stdout.includes('叠层与阻抗规划摘要'));

  const strict = runCli(['plan', caseDir, '--strict']);
  assert.equal(strict.status, 1, strict.stderr);

  const case1Strict = runCli(['plan', path.join(casesDir, 'case-1-4layer-usb'), '--json', '--strict']);
  // 案例 1 差分按差分阻抗口径达标、工艺对账全 OK，综合结论 OK，--strict 返回 0；案例 3 综合 FAIL，--strict 返回 1
  assert.equal(case1Strict.status, 0, case1Strict.stderr);
  const case3Strict = runCli(['plan', path.join(casesDir, 'case-3-process-change'), '--json', '--strict']);
  assert.equal(case3Strict.status, 1, case3Strict.stderr);
});

test('输入文件不存在、目录缺少 input.json、JSON 非法均返回 2 且 stderr 为中文错误', () => {
  const missing = runCli(['plan', path.join(casesDir, 'no-such-case-dir')]);
  assert.equal(missing.status, 2);
  assert.ok(missing.stderr.includes('输入错误') && missing.stderr.includes('不存在'), missing.stderr);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lceda-plan-bad-'));
  try {
    const emptyDir = path.join(tmpDir, 'empty');
    fs.mkdirSync(emptyDir);
    const rEmpty = runCli(['plan', emptyDir]);
    assert.equal(rEmpty.status, 2);
    assert.ok(rEmpty.stderr.includes('input.json'), rEmpty.stderr);

    const badJson = path.join(tmpDir, 'bad.json');
    fs.writeFileSync(badJson, '{ "stackup": [ broken', 'utf8');
    const rBad = runCli(['plan', badJson]);
    assert.equal(rBad.status, 2);
    assert.ok(rBad.stderr.includes('JSON') && rBad.stderr.includes('非法'), rBad.stderr);

    const rNoArg = runCli(['plan']);
    assert.equal(rNoArg.status, 2);
    assert.ok(rNoArg.stderr.includes('输入错误'), rNoArg.stderr);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('原有 help/version/rules 命令不受新增 plan 子命令影响', () => {
  const help = runCli(['help']);
  assert.equal(help.status, 0);
  assert.ok(help.stdout.includes('lceda-preflight plan'));

  const version = runCli(['version']);
  assert.equal(version.status, 0);
  assert.equal(version.stdout.trim(), '1.5.1');

  const rules = runCli(['rules']);
  assert.equal(rules.status, 0);
  assert.ok(rules.stdout.length > 0);
});
