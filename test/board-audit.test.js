import test from 'node:test';
import assert from 'node:assert/strict';
import { getPlanCore } from '../src/plan/load-core.js';

const C = getPlanCore();

const pour = (net, layer, extra = {}) => Object.assign({
  net, layer, pourName: 'P', pourFillMethod: 'solid', pourPriority: 0, preserveSilos: false, lineWidth: 0.2
}, extra);

// 真实板子：2 层，Top/Bottom 各一块 AGND(优先级0) + 一块 GND(优先级1)，全部实心、不留孤岛
const REAL_POURS = [
  pour('AGND', 1), pour('AGND', 2),
  pour('GND', 1, { pourPriority: 1 }), pour('GND', 2, { pourPriority: 1 })
];
const LAYER_NAMES_2 = { 1: 'Top Layer', 2: 'Bottom Layer' };

test('v1.4.7-1. 地网络识别：地类网络认得准，电源与信号不被误判', () => {
  ['GND', 'AGND', 'DGND', 'PGND', 'GND_1', 'VSS', '0V', 'EARTH', 'GNDA'].forEach((n) => {
    assert.equal(C.isGroundNet(n), true, n + ' 应识别为地网络');
  });
  ['USB+5V', 'VCC+3.3V', 'VCCA+3.3V', 'OSCL2', 'USB_DP', 'RST', 'PE15', ''].forEach((n) => {
    assert.equal(C.isGroundNet(n), false, n + ' 不应识别为地网络');
  });
});

test('v1.4.7-2. 真实 2 层板（GND+AGND 分开铺）：无参考平面缺失，但报多地与同层优先级重叠', () => {
  const r = C.boardAudit({
    pours: REAL_POURS,
    traces: [{ net: 'USB_DP', layer: 1, lineWidth: 10 }, { net: 'OSCL2', layer: 2, lineWidth: 8 }],
    copperLayers: [1, 2],
    layerNames: LAYER_NAMES_2,
    controlledNets: ['USB_DP', 'OSCL2'],
    drc: { realTime: true },
    process: C.DEFAULT_PROCESS
  });
  // 两层都有地覆铜 → 参考平面不缺
  assert.equal(r.items.find((i) => i.id === 'G01').level, 'OK');
  // 但有两个独立地网络，必须提示
  const g02 = r.items.find((i) => i.id === 'G02');
  assert.equal(g02.level, 'WARN');
  assert.match(g02.detail, /AGND/);
  assert.match(g02.detail, /GND/);
  // 同层不同优先级地覆铜重叠，必须提示
  const g05 = r.items.find((i) => i.id === 'G05');
  assert.equal(g05.level, 'WARN');
  assert.match(g05.detail, /优先级/);
  // 没有 FAIL，整体只到 WARN
  assert.equal(r.fail, 0);
  assert.equal(r.status, 'WARN');
  // 每项都要带上「会影响什么」，不能只有结论
  r.items.filter((i) => i.level !== 'OK').forEach((i) => {
    assert.ok(i.impact && i.impact.length > 10, i.id + ' 必须写清影响');
  });
});

test('v1.4.7-3. 4 层板内层有控阻抗线却没铺地：判 FAIL 并指出具体内层', () => {
  const r = C.boardAudit({
    pours: [pour('GND', 1), pour('GND', 4)],
    traces: [{ net: 'USB_DP', layer: 2, lineWidth: 8 }, { net: 'USB_DP', layer: 3, lineWidth: 8 }],
    copperLayers: [1, 2, 3, 4],
    layerNames: { 1: 'Top Layer', 2: 'Inner Layer 1', 3: 'Inner Layer 2', 4: 'Bottom Layer' },
    controlledNets: ['USB_DP'],
    drc: { realTime: true },
    process: C.DEFAULT_PROCESS
  });
  const g01 = r.items.find((i) => i.id === 'G01');
  assert.equal(g01.level, 'FAIL');
  assert.match(g01.detail, /Inner Layer 1/);
  assert.match(g01.detail, /Inner Layer 2/);
  // 跨层换层后参考平面缺失也必须 FAIL
  const g06 = r.items.find((i) => i.id === 'G06');
  assert.equal(g06.level, 'FAIL');
  // 地网分层覆盖缺口要单独提示
  assert.equal(r.items.find((i) => i.id === 'G09').level, 'WARN');
  assert.equal(r.status, 'FAIL');
});

test('v1.4.7-4. 网格铜 / 保留孤岛 / 网格线宽不足：全部给出告警而不是放过', () => {
  const r = C.boardAudit({
    pours: [pour('GND', 1, { pourFillMethod: 'hatch', preserveSilos: true, lineWidth: 0.1 })],
    traces: [{ net: 'OSCL2', layer: 1, lineWidth: 8 }, { net: 'OSCL2', layer: 2, lineWidth: 8 }],
    copperLayers: [1, 2],
    controlledNets: ['OSCL2'],
    drc: { realTime: true },
    process: C.DEFAULT_PROCESS
  });
  assert.equal(r.items.find((i) => i.id === 'G03').level, 'WARN'); // 网格填充
  assert.equal(r.items.find((i) => i.id === 'G04').level, 'WARN'); // 保留孤岛
  assert.equal(r.items.find((i) => i.id === 'G07').level, 'WARN'); // 网格线宽低于工艺下限
  assert.equal(r.items.find((i) => i.id === 'G01').level, 'FAIL'); // 第 2 层有控阻抗线但无地
  assert.equal(C.pourFillKind({ pourFillMethod: 'Hatch' }), 'hatch');
  assert.equal(C.pourFillKind({ pourFillMethod: 'solid' }), 'solid');
});

test('v1.4.7-5. 健康板子（单地网、实心、每层都铺、不保留孤岛）应全部 OK', () => {
  const r = C.boardAudit({
    pours: [pour('GND', 1), pour('GND', 2)],
    traces: [{ net: 'USB_DP', layer: 1, lineWidth: 10 }, { net: 'OSCL2', layer: 1, lineWidth: 8 }],
    copperLayers: [1, 2],
    layerNames: LAYER_NAMES_2,
    controlledNets: ['USB_DP', 'OSCL2'],
    drc: { realTime: true },
    process: C.DEFAULT_PROCESS
  });
  assert.equal(r.fail, 0);
  assert.equal(r.warn, 0);
  assert.equal(r.status, 'OK');
});

test('v1.4.7-6. 整板没有地覆铜 / 实时 DRC 关闭 / 无控阻抗网络：都要如实指出', () => {
  const noGround = C.boardAudit({
    pours: [pour('VCC+3.3V', 1)],
    traces: [{ net: 'OSCL2', layer: 2, lineWidth: 8 }],
    copperLayers: [1, 2],
    controlledNets: ['OSCL2'],
    drc: { realTime: false },
    process: C.DEFAULT_PROCESS
  });
  assert.equal(noGround.items.find((i) => i.id === 'G02').level, 'FAIL'); // 没有地覆铜
  assert.equal(noGround.items.find((i) => i.id === 'G01').level, 'FAIL'); // 控阻抗层没参考平面
  assert.equal(noGround.items.find((i) => i.id === 'G08').level, 'WARN'); // 实时 DRC 未开启

  const noCtrl = C.boardAudit({
    pours: [pour('GND', 1), pour('GND', 2)],
    traces: [{ net: 'GND', layer: 1, lineWidth: 12 }],
    copperLayers: [1, 2],
    controlledNets: [],
    drc: { realTime: true },
    process: C.DEFAULT_PROCESS
  });
  assert.equal(noCtrl.items.find((i) => i.id === 'G01').level, 'WARN'); // 未识别到控阻抗网络
});

test('v1.4.7-7. 版本号与面板挂载检查：四处版本一致，面板含板子体检入口', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const ext = JSON.parse(fs.readFileSync(path.join(root, 'extension/extension.json'), 'utf8'));
  const appSrc = fs.readFileSync(path.join(root, 'extension/iframe/app.js'), 'utf8');
  const htmlSrc = fs.readFileSync(path.join(root, 'extension/iframe/index.html'), 'utf8');
  assert.equal(pkg.version, ext.version);
  assert.ok(htmlSrc.includes('data-view="audit"'), '面板必须有「板子体检」页签');
  assert.ok(htmlSrc.includes('id="auditWrap"'), '面板必须有体检内容容器');
  assert.ok(appSrc.includes('renderAuditView'), '必须有体检渲染函数');
  assert.ok(appSrc.includes('boardAudit'), '必须调用 boardAudit');
  assert.ok(appSrc.includes('pcb_PrimitivePour.getAll'), '必须读取真实覆铜数据');
});
