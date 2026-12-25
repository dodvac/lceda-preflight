// 可选联网集成测试（默认 npm test 不运行）：
// 真实调用本机安装的嘉立创官方 lceda-pro CLI，连接立创商城器件库把 R1 替换为 C21190 并复验。
// 运行方式：npm run test:revise-integration
// 前置条件：本机已安装嘉立创EDA 官方 CLI（lceda-pro），且当前网络可访问立创商城器件库。
// 不放入默认 node --test 的原因：避免评委电脑未装官方 CLI、未登录或商城网络抖动时，离线单测出现偶发失败。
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
const fixture = path.join(root, 'test', 'fixtures', 'case-05-real-eda', 'PreflightSample');

const exe = findLcedaCli();
if (!exe) {
  console.error('[SKIP] 本机未找到可用的 lceda-pro CLI，联网集成测试跳过。');
  process.exit(0);
}
const doc = spawnSync(exe, ['doctor'], { encoding: 'utf8', timeout: 15000, windowsHide: true });
if (doc.status !== 0) {
  console.error('[FAIL] lceda-pro doctor 未通过：' + (doc.stderr || doc.stdout));
  process.exit(1);
}

console.log('开始联网集成测试：revise 在副本上替换 R1 为 C21190 并复验（原工程保持不变）…');
const t0 = Date.now();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lceda-preflight-revise-int-'));
const outDir = path.join(tmp, 'revised');
try {
  const res = spawnSync(
    process.execPath,
    [bin, 'revise', fixture, '--ref', 'R1', '--to', 'C21190', '--out', outDir, '--json'],
    { encoding: 'utf8', timeout: 180000 }
  );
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
  const esch = fs.readFileSync(path.join(report.copyDir, 'sch', 'Schematic1', 'P1.esch2'), 'utf8');
  assert.match(esch, /0603WAF1001T5E\.1/);
  console.log(`[PASS] 联网集成测试通过（耗时 ${Date.now() - t0}ms）：R1 → ${report.target.name} (${report.target.lcsc})，引脚兼容、原工程未修改。`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
