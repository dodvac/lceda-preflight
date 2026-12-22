// 工作台服务测试：启动本地 HTTP 服务，验证状态接口、报告导出与参数校验。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startWorkbench } from '../src/workbench.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtureReal = path.join(here, 'fixtures', 'case-05-real-eda', 'PreflightSample');
const fixtureLed = path.join(here, 'fixtures', 'case-06-led-overcurrent', 'Board');

test('workbench：提供状态、报告导出与改版参数校验', async () => {
  const wb = await startWorkbench({ projects: [fixtureReal, fixtureLed], port: 0, open: false });
  try {
    const health = await fetch(wb.url + 'api/health').then((r) => r.json());
    assert.equal(health.ok, true);
    assert.equal(health.projects, 2);

    const state0 = await fetch(wb.url + 'api/state?p=0').then((r) => r.json());
    assert.equal(state0.current.index, 0);
    assert.equal(state0.current.view.schematic.pages.length, 2);
    const page = state0.current.view.schematic.pages[0];
    assert.equal(page.components.length, 2);
    assert.ok(page.components.every((c) => c.pins.length > 0), '真实工程器件应有引脚坐标');
    assert.ok(page.viewBox.w > 0 && page.viewBox.h > 0);
    assert.ok(state0.current.view.nets.length >= 3);
    assert.equal(state0.current.report.summary.status, 'FAIL');

    const state1 = await fetch(wb.url + 'api/state?p=1').then((r) => r.json());
    const elec = state1.current.view.electrical;
    assert.equal(elec.leds.length, 1);
    assert.equal(elec.leds[0].currentMa, 30);
    assert.equal(elec.leds[0].currentStatus, 'FAIL');
    const board = state1.current.view.pcb.boards[0];
    assert.ok(board.outline.length >= 4);
    assert.equal(board.components.length, 2);

    const md = await fetch(wb.url + 'api/report?p=1&format=md').then((r) => r.text());
    assert.match(md, /# lceda-preflight 投板前体检报告/);
    assert.match(md, /E001/);
    assert.match(md, /30\.00mA/);

    const bad = await fetch(wb.url + 'api/revise', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ project: 0 })
    });
    assert.equal(bad.status, 400);
    const badJson = await bad.json();
    assert.equal(badJson.ok, false);
    assert.equal(badJson.error.code, 'ARGS_MISSING');
  } finally {
    await new Promise((resolve) => wb.server.close(resolve));
  }
});
