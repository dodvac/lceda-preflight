import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { reviseProject } from '../src/revise.js';
import { InputError } from '../src/project.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = path.join(here, 'fixtures', 'case-05-real-eda', 'PreflightSample');

// 纯离线单测：只验证 revise 在进入外部 lceda-pro CLI 与联网拉器件之前的本地参数/位号保护，
// 不 spawn 官方 CLI、不访问商城网络（原联网替换 R1->C21190 集成测试已移至 integration-tests/revise-cli-integration.mjs）
test('revise：在进入外部 CLI 前拦截缺参与不存在的位号，不联网、不生成副本、不改原工程', () => {
  assert.throws(() => reviseProject({ projectInput: fixture, refdes: '', target: 'C21190' }),
    (e) => e instanceof InputError && e.code === 'REFDES_MISSING');
  assert.throws(() => reviseProject({ projectInput: fixture, refdes: 'R1', target: '' }),
    (e) => e instanceof InputError && e.code === 'TARGET_MISSING');
  const tmpOut = path.join(here, '.tmp-revise-should-not-exist-' + process.pid);
  assert.equal(fs.existsSync(tmpOut), false);
  assert.throws(() => reviseProject({ projectInput: fixture, refdes: 'R99999_NOT_EXIST', target: 'C21190', outDir: tmpOut }),
    (e) => e instanceof InputError && e.code === 'REFDES_NOT_FOUND');
  assert.equal(fs.existsSync(tmpOut), false, '参数拦截在复制工程与调用 CLI 前完成，未生成副本目录');
  assert.equal(fs.existsSync(fixture + '-revised'), false, '未在默认位置生成任何工程副本目录');
});
