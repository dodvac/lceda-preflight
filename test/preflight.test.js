// 可运行测试案例：覆盖合规工程、缺陷工程、异常输入、记录损坏、严格模式与只读性。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const bin = path.join(root, 'bin', 'lceda-preflight.js');
const fixtures = path.join(here, 'fixtures');

function runCli(args) {
  return spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8' });
}

function listFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(p));
    else out.push(p);
  }
  return out.sort();
}

function hashDir(dir) {
  const h = crypto.createHash('sha256');
  for (const f of listFiles(dir)) {
    h.update(path.relative(dir, f));
    h.update('\0');
    h.update(fs.readFileSync(f));
    h.update('\n');
  }
  return h.digest('hex');
}

test('case-01 合规工程：退出码 0，无失败项', () => {
  const dir = path.join(fixtures, 'case-01-ok', 'Board');
  const res = runCli(['check', dir, '--json']);
  assert.equal(res.status, 0, res.stderr);
  const report = JSON.parse(res.stdout);
  assert.equal(report.summary.status, 'PASS');
  assert.equal(report.summary.fail, 0);
  assert.equal(report.findings.length, 0);
  assert.equal(report.stats.schematicComponents, 1);
  assert.equal(report.stats.pcbComponents, 1);
});

test('case-02 缺陷工程：退出码 1，命中预期规则', () => {
  const dir = path.join(fixtures, 'case-02-defects', 'Board');
  const res = runCli(['check', dir, '--json']);
  assert.equal(res.status, 1, res.stderr);
  const report = JSON.parse(res.stdout);
  assert.equal(report.summary.status, 'FAIL');
  const ids = new Set(report.findings.map((f) => f.ruleId));
  for (const expected of ['B001', 'B002', 'B003', 'B004', 'P002', 'X001']) {
    assert.ok(ids.has(expected), `应命中规则 ${expected}，实际：${[...ids].join(',')}`);
  }
});

test('case-03 异常输入：缺少工程索引，退出码 2', () => {
  const dir = path.join(fixtures, 'case-03-missing-index');
  const res = runCli(['check', dir]);
  assert.equal(res.status, 2);
  assert.match(res.stderr, /PROJECT_INDEX_MISSING/);
});

test('case-04 记录损坏：退出码 1，命中 S002', () => {
  const dir = path.join(fixtures, 'case-04-bad-record', 'Board');
  const res = runCli(['check', dir, '--json']);
  assert.equal(res.status, 1, res.stderr);
  const report = JSON.parse(res.stdout);
  const ids = new Set(report.findings.map((f) => f.ruleId));
  assert.ok(ids.has('S002'));
});

test('case-05 真实嘉立创EDA工程：能解析真实格式并命中预期规则', () => {
  const dir = path.join(fixtures, 'case-05-real-eda', 'PreflightSample');
  const res = runCli(['check', dir, '--json']);
  assert.equal(res.status, 1, res.stderr);
  const report = JSON.parse(res.stdout);
  assert.equal(report.stats.schematicPages, 2);
  assert.equal(report.stats.schematicComponents, 2);
  assert.ok(report.stats.schematicNets >= 2, '应识别出原理图网络');
  const ids = new Set(report.findings.map((f) => f.ruleId));
  for (const expected of ['B004', 'P001', 'X001']) {
    assert.ok(ids.has(expected), `应命中规则 ${expected}，实际：${[...ids].join(',')}`);
  }
  for (const id of ['W001', 'W002', 'W003', 'W004']) {
    assert.ok(!ids.has(id), `连接性规则 ${id} 不应命中`);
  }
});

test('case-06 LED 过流工程：命中 E001/E002 并给出电流与功耗核算', () => {
  const dir = path.join(fixtures, 'case-06-led-overcurrent', 'Board');
  const res = runCli(['check', dir, '--json']);
  assert.equal(res.status, 1, res.stderr);
  const report = JSON.parse(res.stdout);
  const ids = new Set(report.findings.map((f) => f.ruleId));
  assert.ok(ids.has('E001'), '应命中 E001 LED 限流核算');
  assert.ok(ids.has('E002'), '应命中 E002 电阻功率核算');
  assert.equal(report.electrical.leds.length, 1);
  const led = report.electrical.leds[0];
  assert.equal(led.refdes, 'LED1');
  assert.equal(led.resistorRefdes, 'R1');
  assert.equal(led.supplyV, 5);
  assert.equal(led.forwardV, 2);
  assert.equal(led.resistance, 100);
  assert.equal(led.currentMa, 30);
  assert.equal(led.currentStatus, 'FAIL');
  assert.equal(led.powerMw, 90);
  assert.equal(led.ratedPowerW, 0.1);
  assert.equal(led.powerStatus, 'WARN');
});

test('体检只读：运行前后工程目录哈希一致', () => {
  const dir = path.join(fixtures, 'case-02-defects', 'Board');
  const before = hashDir(dir);
  runCli(['check', dir]);
  const after = hashDir(dir);
  assert.equal(before, after);
});

test('--strict：只有 WARN 时默认通过，严格模式退出码 1', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lceda-preflight-'));
  const proj = path.join(tmp, 'Board');
  fs.mkdirSync(path.join(proj, 'sch', 'Main'), { recursive: true });
  fs.mkdirSync(path.join(proj, 'pcb'), { recursive: true });
  fs.writeFileSync(path.join(proj, 'Board.eprj3'), JSON.stringify({ name: 'Board', version: '3.0' }));
  fs.writeFileSync(
    path.join(proj, 'sch', 'Main', 'P1.esch2'),
    [
      '{"type":"DOCHEAD","ticket":1,"id":"h1"}||{"docType":"SCH_PAGE","uuid":"page1"}|',
      '{"type":"COMPONENT","ticket":10,"id":"c1"}||{"partId":"R.1","x":100,"y":100,"rotation":0,"isMirror":false,"attrs":{"DeviceName":"R","FootprintName":"R0603"},"zIndex":1}|',
      '{"type":"ATTR","ticket":11,"id":"a1"}||{"parentId":"c1","key":"Designator","value":"R1"}|',
      '{"type":"ATTR","ticket":12,"id":"a2"}||{"parentId":"c1","key":"Value","value":"1k"}|',
      '{"type":"ATTR","ticket":13,"id":"a3"}||{"parentId":"c1","key":"FootprintName","value":"R0603"}|'
    ].join('\n') + '\n'
  );
  fs.writeFileSync(
    path.join(proj, 'pcb', 'Board.epcb2'),
    [
      '{"type":"DOCHEAD","ticket":1,"id":"h1"}||{"docType":"PCB","uuid":"pcb1"}|',
      '{"type":"COMPONENT","ticket":10,"id":"pc1"}||{"x":200,"y":-200,"angle":0,"layerId":1,"attrs":{},"zIndex":-1}|',
      '{"type":"ATTR","ticket":11,"id":"pa1"}||{"parentId":"pc1","key":"Designator","value":"R1"}|',
      '{"type":"POLY","ticket":12,"id":"poly1"}||{"layerId":11,"width":10,"path":[40,-340,"L",400,-340,400,-120,40,-120,40,-340]}|'
    ].join('\n') + '\n'
  );
  const normal = runCli(['check', proj, '--json']);
  assert.equal(normal.status, 0, normal.stderr);
  const normalReport = JSON.parse(normal.stdout);
  assert.equal(normalReport.summary.status, 'WARN');
  const strict = runCli(['check', proj, '--json', '--strict']);
  assert.equal(strict.status, 1, strict.stderr);
  const strictReport = JSON.parse(strict.stdout);
  assert.equal(strictReport.summary.status, 'FAIL');
  fs.rmSync(tmp, { recursive: true, force: true });
});
