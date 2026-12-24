import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getPlanCore } from '../src/plan/load-core.js';

const C = getPlanCore();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const ORDER_2L = [
  { layerId: 1, name: 'Top Layer', type: 'SIGNAL' },
  { layerId: 2, name: 'Bottom Layer', type: 'SIGNAL' }
];

test('v1.5.0-geometry-1. 同一父 Pour 被隔离出的多个铜岛互不判重叠；不同父覆铜真实重叠仍报 G05 WARN', () => {
  // 同一个 Pour（pourId = p-gnd）被两条走线切成左右两块互不相交甚至相邻的铜岛，绝不能自己跟自己报「GND 与 GND 重叠」
  const samePourIslands = [
    { net: 'GND', layer: 1, fillKind: 'solid', priority: 29, pourId: 'p-gnd', rectMm: [0, 0, 30, 50] },
    { net: 'GND', layer: 1, fillKind: 'solid', priority: 29, pourId: 'p-gnd', rectMm: [30, 0, 60, 50] }, // 边缘相接（坐标 30 共边）
    { net: 'GND', layer: 1, fillKind: 'solid', priority: 29, pourId: 'p-gnd', rectMm: [10, 10, 25, 25] } // 同父碎片
  ];
  const r1 = C.boardAudit({ shapes: samePourIslands, pours: [{ net: 'GND', layer: 1, pourPriority: 29 }], traces: [], copperOrder: ORDER_2L, drc: { realTime: true } });
  assert.equal(r1.items.find((i) => i.id === 'G05').level, 'OK', '同一父覆铜铜岛不应触发 G05：' + r1.items.find((i) => i.id === 'G05').detail);

  // 两个不同父覆铜在同一层真实重叠（跨父 pourId 不同）→ 仍准确报警告，且仅报告一次不重复刷屏
  const crossPour = [
    { net: 'GND', layer: 1, fillKind: 'solid', priority: 29, pourId: 'p-A', rectMm: [0, 0, 30, 30] },
    { net: 'GND', layer: 1, fillKind: 'solid', priority: 29, pourId: 'p-A', rectMm: [1, 1, 25, 25] },
    { net: 'GND', layer: 1, fillKind: 'solid', priority: 29, pourId: 'p-B', rectMm: [20, 20, 40, 40] }
  ];
  const r2 = C.boardAudit({ shapes: crossPour, pours: [{ net: 'GND', layer: 1 }, { net: 'GND', layer: 1 }], traces: [], copperOrder: ORDER_2L, drc: { realTime: true } });
  const g05 = r2.items.find((i) => i.id === 'G05');
  assert.equal(g05.level, 'WARN');
  assert.equal((g05.detail.match(/Top Layer/g) || []).length, 1, '跨父重叠按层与网络聚合去重只出现一次：' + g05.detail);
});

test('v1.5.0-geometry-2. poursPerLayer 网络名去重、按父覆铜框计数并保留铜区片段统计（修复 330 个 GND 刷屏）', () => {
  const shapes = [];
  for (let i = 0; i < 80; i++) shapes.push({ net: 'GND', layer: 1, fillKind: 'solid', pourId: 'p1', rectMm: [i * 2, 0, i * 2 + 1, 5] });
  shapes.push({ net: '3V3', layer: 1, fillKind: 'solid', pourId: 'p2', rectMm: [0, 20, 10, 30] });
  const r = C.boardAudit({
    shapes, pours: [{ net: 'GND', layer: 1 }, { net: '3V3', layer: 1 }], traces: [], copperOrder: ORDER_2L, drc: { realTime: true }
  });
  const top = r.summary.poursPerLayer.find((x) => x.layer === 1);
  assert.ok(top, 'Top 层汇总应存在');
  assert.deepEqual(Array.from(top.nets), ['GND', '3V3'], '每层网络列表去重');
  assert.equal(top.count, 2, '覆铜块数等于该层父 Pour 覆铜框数（2 块），不是铜岛碎片数 81');
  assert.equal(top.copperIslands, 81, '同时保留真实铜区片段数供 title 展示');
});

test('v1.5.0-geometry-3. 网格铜线段线宽按父 Pour mm 值核查 G07：0.2mm 通过、低于 0.127mm 时准确告警', () => {
  const ok = C.boardAudit({
    shapes: [{ net: 'GND', layer: 2, fillKind: 'hatch', pourId: 'g1' }],
    gridStrokeWidthsMm: [0.2, 0.2],
    pours: [{ net: 'GND', layer: 2 }], traces: [], copperOrder: ORDER_2L, process: C.DEFAULT_PROCESS, drc: { realTime: true }
  });
  assert.equal(ok.items.find((i) => i.id === 'G07').level, 'OK', '0.2mm 网格线宽应高于默认 0.127mm 下限');
  const bad = C.boardAudit({
    shapes: [{ net: 'GND', layer: 2, fillKind: 'hatch', pourId: 'g1', lineWidthMm: 0.2 }],
    gridStrokeWidthsMm: [0.1],
    pours: [{ net: 'GND', layer: 2 }], traces: [], copperOrder: ORDER_2L, process: C.DEFAULT_PROCESS, drc: { realTime: true }
  });
  assert.equal(bad.items.find((i) => i.id === 'G07').level, 'WARN', '混入 0.1mm 细网格线宽应触发 G07 WARN');
});

test('v1.5.0-geometry-4. 分类标签细分：晶振、调试、低速控制、电源地与未识别普通信号各有准确解释', () => {
  assert.equal(C.classifyNet('OSCL2').tag, 'crystal');
  assert.equal(C.classifyNet('SWCLK').tag, 'debug');
  assert.equal(C.classifyNet('MDIO').tag, 'lowspeed_ctrl');
  assert.equal(C.classifyNet('VDD_3V3'), null);
  const pw = C.classifyNet('PWMA');
  assert.ok(pw && pw.kind === 'none' && pw.target == null && pw.tag === 'pwm_ctrl', 'PWMA 归为 PWM 控制标签但绝不自动判 50Ω 控阻');
  assert.equal(C.classifyNet('AO1').tag, 'power_out');
  assert.equal(C.classifyNet('AO1').kind, 'none');
  assert.equal(C.classifyNet('BO2').target, null);
  assert.equal(C.classifyNet('STBY').tag, 'pwm_ctrl');
  assert.equal(C.classifyNet('GPIO_12'), null, '普通数字信号不误分类');
  const appSrc = fs.readFileSync(path.join(root, 'extension/iframe/app.js'), 'utf8');
  assert.ok(appSrc.includes('不控·晶振/时钟源'), '下拉标签区分晶振');
  assert.ok(appSrc.includes('不控·功率/驱动输出'), '下拉标签区分功率/驱动输出');
  assert.ok(appSrc.includes('不控·PWM/调速控制信号'), '下拉标签区分 PWM 控制');
  assert.ok(appSrc.includes('电源/地·默认不控'), '下拉标签区分电源地');
  assert.ok(appSrc.includes('普通信号·未设目标（不强行控阻）'), '普通信号不笼统写「晶振/低速/电源」');
});

test('v1.5.0-geometry-5. 面板源码几何安全锁：跳过 pf.fill===false 网格线段、Pour mm 线宽不乘 MIL、带一键试算按钮', () => {
  const appSrc = fs.readFileSync(path.join(root, 'extension/iframe/app.js'), 'utf8');
  assert.ok(appSrc.includes('pf.fill === false'), 'Poured 采集中显式识别并跳过 pf.fill===false 网格线段');
  assert.ok(appSrc.includes('id="btnQuickTargets"'), '规则卡提供一键试算 50Ω 目标按钮');
  assert.ok(!appSrc.includes('lineWidthMm: C.round(pq.lineWidth * MIL, 4)'), '父 Pour 线宽已是 mm 不再乘 MIL');
  assert.ok(appSrc.includes('class="audit-kv"'), '体检摘要用独立 KPI 卡片避免网格错位');
});
