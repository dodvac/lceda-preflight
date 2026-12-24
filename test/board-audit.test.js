import test from 'node:test';
import assert from 'node:assert/strict';
import { getPlanCore } from '../src/plan/load-core.js';

const C = getPlanCore();

const pour = (net, layer, extra = {}) => {
  const base = { net, layer, fillKind: 'solid', priority: 0, preserveSilos: false };
  Object.assign(base, extra);
  if (extra.pourFillMethod && !extra.fillKind) base.fillKind = C.pourFillKind({ pourFillMethod: extra.pourFillMethod });
  return base;
};
const rect = (net, layer, rectMm, extra = {}) => pour(net, layer, Object.assign({ rectMm }, extra));

// 真实 EDA 层 ID：1 Top, 2 Bottom, 15 Inner1, 16 Inner2（物理顺序与数值 ID 大小完全不同，专治数值相邻 bug）
const ORDER_4L = [
  { layerId: 1, name: 'Top Layer', type: 'SIGNAL' },
  { layerId: 15, name: 'Inner1 (GND)', type: 'PLANE' },
  { layerId: 16, name: 'Inner2 (GND)', type: 'PLANE' },
  { layerId: 2, name: 'Bottom Layer', type: 'SIGNAL' }
];
const NAMES_4L = { 1: 'Top Layer', 15: 'Inner1 (GND)', 16: 'Inner2 (GND)', 2: 'Bottom Layer' };

test('v1.5.0-1. 地网络识别：地类网络认得准，电源与信号不被误判', () => {
  ['GND', 'AGND', 'DGND', 'PGND', 'GND_1', 'VSS', '0V', 'EARTH', 'GNDA'].forEach((n) => {
    assert.equal(C.isGroundNet(n), true, n + ' 应识别为地网络');
  });
  ['USB+5V', 'VCC+3.3V', 'VCCA+3.3V', 'OSCL2', 'USB_DP', 'RST', 'PE15', ''].forEach((n) => {
    assert.equal(C.isGroundNet(n), false, n + ' 不应识别为地网络');
  });
});

test('v1.5.0-2. 相邻参考按物理顺序而非 layerId 数值：Top 相邻 Inner1(15)、Bottom 相邻 Inner2(16)，相邻有地即 OK', () => {
  // GND 放在 Inner1(15) 和 Inner2(16)，Bottom(2) 铺 3V3 电源铜（相邻 Inner2 仍有 GND 参考）
  const pours = [
    rect('GND', 15, [0, 0, 50, 50]),
    rect('3V3', 16, [30, 0, 50, 20]), // Inner2 局部电源铜（优先级更高，挖在 x=30..50, y=0..20）
    rect('GND', 16, [0, 0, 50, 50]),
    rect('3V3', 2, [0, 0, 50, 50])
  ];
  const traces = [
    { net: 'USB_DP', layer: 1, x1: 5, y1: 5, x2: 25, y2: 5, lineWidthMm: 0.25 }, // Top -> 相邻物理层 Inner1(15)
    { net: 'USB_DM', layer: 1, x1: 5, y1: 6, x2: 25, y2: 6, lineWidthMm: 0.25 },
    { net: 'CLK_50M', layer: 2, x1: 5, y1: 30, x2: 25, y2: 30, lineWidthMm: 0.3 } // Bottom(2) -> 相邻物理层 Inner2(16)，y=30 不在 3V3 区
  ];
  const r = C.boardAudit({
    pours, traces, copperOrder: ORDER_4L, layerNames: NAMES_4L,
    controlledNets: ['USB_DP', 'USB_DM', 'CLK_50M'], drc: { realTime: true }, process: C.DEFAULT_PROCESS
  });
  const g01 = r.items.find((i) => i.id === 'G01');
  assert.equal(g01.level, 'OK', g01.detail);
  assert.equal(r.refCoverage.byNetLayer['1|USB_DP'].coveragePct, 100);
  assert.equal(r.refCoverage.byNetLayer['2|CLK_50M'].coveragePct, 100);
  assert.equal(r.fail, 0);

  // 对照：同层铺地不能替代相邻参考层（把 GND 只放在信号同层 Top(1)，相邻 Inner1(15) 无地 → 必判 FAIL）
  const sameLayerOnly = C.boardAudit({
    pours: [rect('GND', 1, [0, 0, 50, 50])],
    traces: [{ net: 'USB_DP', layer: 1, x1: 5, y1: 5, x2: 25, y2: 5, lineWidthMm: 0.25 }],
    copperOrder: ORDER_4L, layerNames: NAMES_4L,
    controlledNets: ['USB_DP'], drc: { realTime: true }, process: C.DEFAULT_PROCESS
  });
  assert.equal(sameLayerOnly.items.find((i) => i.id === 'G01').level, 'FAIL');
  assert.match(sameLayerOnly.items.find((i) => i.id === 'G01').detail, /相邻/);
});

test('v1.5.0-3. 相邻层有 GND 但走线跨分割/电源岛：覆盖率约一半 WARN，完全盖住 FAIL，优先级裁决生效', () => {
  // Inner1 整面 GND，但 x>=12.5 半边被高优先级 3V3 铜皮覆盖；走线从 x=5 到 x=20 跨越它
  const pours = [
    rect('GND', 15, [0, 0, 50, 50], { priority: 1 }),
    rect('3V3', 15, [12.5, 0, 50, 50], { priority: 10 })
  ];
  const crossTrace = { net: 'USB_DP', layer: 1, x1: 5, y1: 20, x2: 20, y2: 20, lineWidthMm: 0.25 };
  const rPart = C.boardAudit({
    pours, traces: [crossTrace], copperOrder: ORDER_4L, layerNames: NAMES_4L,
    controlledNets: ['USB_DP'], drc: { realTime: true }, process: C.DEFAULT_PROCESS
  });
  const covPart = rPart.refCoverage.byNetLayer['1|USB_DP'];
  assert.equal(covPart.geometryBasis, 'polygon_geometry');
  assert.ok(covPart.coveragePct >= 45 && covPart.coveragePct <= 55, '跨过一半边界覆盖率应约 50%，实际 ' + covPart.coveragePct);
  assert.equal(covPart.partial, true);
  assert.equal(covPart.missing, false);
  assert.equal(rPart.items.find((i) => i.id === 'G01').level, 'WARN');

  // 整条走线都在 3V3 电源铜正下方（电源铺铜本身不是完整地参考，实心参考覆盖率 0% → FAIL）
  const rFull = C.boardAudit({
    pours, traces: [{ net: 'USB_DP', layer: 1, x1: 20, y1: 20, x2: 35, y2: 20, lineWidthMm: 0.25 }],
    copperOrder: ORDER_4L, layerNames: NAMES_4L,
    controlledNets: ['USB_DP'], drc: { realTime: true }, process: C.DEFAULT_PROCESS
  });
  assert.equal(rFull.refCoverage.byNetLayer['1|USB_DP'].coveragePct, 0);
  assert.equal(rFull.items.find((i) => i.id === 'G01').level, 'FAIL');
});

test('v1.5.0-4. 多地网 G02 / 网格填充 G03 / 保留孤岛 G04 / 几何重叠优先级 G05 / 网格线宽 mm 口径 G07 各自独立准确', () => {
  // 同层两块不同优先级 GND 覆铜真实几何重叠：G05 WARN；两块互不相交的地皮即使优先级不同也不误报 G05 重叠
  const overlapPours = [
    rect('GND', 1, [0, 0, 40, 40], { priority: 0, pourFillMethod: 'solid' }),
    rect('AGND', 1, [10, 10, 30, 30], { priority: 2, preserveSilos: true, pourFillMethod: '45grid', lineWidthMm: 0.1 }),
    rect('GND', 2, [0, 0, 50, 50])
  ];
  const r = C.boardAudit({
    pours: overlapPours,
    traces: [{ net: 'USB_DP', layer: 1, x1: 2, y1: 2, x2: 8, y2: 2, lineWidthMm: 0.25 }], // 在两块重叠区之外 (0..10)
    copperOrder: [{ layerId: 1, name: 'Top Layer' }, { layerId: 2, name: 'Bottom Layer' }],
    layerNames: { 1: 'Top Layer', 2: 'Bottom Layer' },
    controlledNets: ['USB_DP'], drc: { realTime: true }, process: C.DEFAULT_PROCESS
  });
  assert.equal(r.items.find((i) => i.id === 'G02').level, 'WARN'); // 多地网络
  assert.equal(r.items.find((i) => i.id === 'G03').level, 'WARN'); // 45grid 网格填充识别为 hatch
  assert.equal(r.items.find((i) => i.id === 'G04').level, 'WARN'); // 保留孤岛
  const g05 = r.items.find((i) => i.id === 'G05');
  assert.equal(g05.level, 'WARN');
  assert.match(g05.detail, /优先级/);
  assert.equal(r.items.find((i) => i.id === 'G07').level, 'WARN'); // 0.1mm < 0.127mm（lineWidthMm 明确 mm）
  assert.equal(C.pourFillKind({ pourFillMethod: 'Hatch' }), 'hatch');
  assert.equal(C.pourFillKind({ pourFillMethod: '45grid' }), 'hatch');
  assert.equal(C.pourFillKind({ pourFillMethod: 'solid' }), 'solid');
  // 几何区域 0..8mm 内高优先级 GND(优先级 0) 未被 AGND(优先级 2) 覆盖，参考覆盖仍 100%
  assert.equal(r.refCoverage.byNetLayer['1|USB_DP'].coveragePct, 100);
});

test('v1.5.0-5. 健康 G-S-S-G 4 层板全部 OK，且 G01–G09 恒定输出 9 项', () => {
  const r = C.boardAudit({
    pours: [rect('GND', 15, [0, 0, 60, 60]), rect('GND', 16, [0, 0, 60, 60])],
    traces: [
      { net: 'USB_DP', layer: 1, x1: 10, y1: 10, x2: 40, y2: 10, lineWidthMm: 0.25 },
      { net: 'CLK_50M', layer: 1, x1: 10, y1: 15, x2: 40, y2: 15, lineWidthMm: 0.3 }
    ],
    copperOrder: ORDER_4L, layerNames: NAMES_4L,
    controlledNets: ['USB_DP', 'CLK_50M'], drc: { realTime: true }, process: C.DEFAULT_PROCESS
  });
  assert.deepEqual(Array.from(r.items, (i) => i.id), ['G01', 'G02', 'G03', 'G04', 'G05', 'G06', 'G07', 'G08', 'G09']);
  assert.equal(r.fail, 0);
  assert.equal(r.warn, 0);
  assert.equal(r.status, 'OK');

  // 空数据/有问题板也恒定输出 9 项
  const rBad = C.boardAudit({ pours: [], traces: [], copperOrder: ORDER_4L, drc: { realTime: false } });
  assert.equal(rBad.items.length, 9);
});

test('v1.5.0-6. 跨层参考切换 G06 WARN、无地/实时 DRC 关闭如实报告、layer_presence 不伪造 100%、多边形 ARC 与奇偶挖空解析', () => {
  // G06：USB 从 Top 换到 Inner2 类信号层（构造 6 层以让信号可布在内层或 Top->Bottom 参考网络不同）
  const rCross = C.boardAudit({
    pours: [rect('AGND', 15, [0, 0, 50, 50]), rect('DGND', 2, [0, 0, 50, 50])], // Top 下参考 AGND，Bottom 相邻 15 参考 AGND -> 上下仍 AGND
    traces: [{ net: 'USB_DP', layer: 1, x1: 5, y1: 5, x2: 10, y2: 5 }],
    copperOrder: ORDER_4L, layerNames: NAMES_4L,
    controlledNets: ['USB_DP'], drc: { realTime: false }
  });
  assert.equal(rCross.items.find((i) => i.id === 'G08').level, 'WARN'); // 实时 DRC 关闭

  // 无地覆铜 → G02 FAIL，非相邻层 GND 存在时 G01 FAIL，无受控网 G01 WARN
  const noG = C.boardAudit({
    pours: [rect('3V3', 15, [0, 0, 50, 50])],
    traces: [{ net: 'USB_DP', layer: 1, x1: 5, y1: 5, x2: 10, y2: 5, lineWidthMm: 0.25 }],
    copperOrder: ORDER_4L, controlledNets: ['USB_DP'], drc: { realTime: true }
  });
  assert.equal(noG.items.find((i) => i.id === 'G02').level, 'FAIL');
  assert.equal(noG.items.find((i) => i.id === 'G01').level, 'FAIL');

  // G06：控阻抗线跨层且两段参考地网络构成不同（Top 仅相邻 AGND；内层同时夹在 AGND 与 DGND 之间）→ WARN
  const rSwitch = C.boardAudit({
    pours: [rect('AGND', 15, [0, 0, 50, 50]), rect('DGND', 2, [0, 0, 50, 50])],
    traces: [
      { net: 'USB_DP', layer: 1, x1: 5, y1: 5, x2: 20, y2: 5, lineWidthMm: 0.25 },
      { net: 'USB_DP', layer: 16, x1: 5, y1: 10, x2: 20, y2: 10, lineWidthMm: 0.25 }
    ],
    copperOrder: ORDER_4L,
    controlledNets: ['USB_DP']
  });
  const g06s = rSwitch.items.find((i) => i.id === 'G06');
  assert.equal(g06s.level, 'WARN', g06s.detail);
  assert.match(g06s.detail, /参考地/);

  // layer_presence：无轮廓时 coveragePct 必须为 null 且 geometryBasis='layer_presence'，绝不编造 100%
  const pres = C.computeRefCoverage({
    copperOrder: [1, 2],
    shapes: [{ net: 'GND', layer: 2, fillKind: 'solid' }], // 只有 layer 归属，无 rectMm/source
    traces: [{ net: 'USB_DP', layer: 1, x1: 0, y1: 0, x2: 10, y2: 0 }],
    coordUnit: 'mm'
  });
  const pe = pres.byNetLayer['1|USB_DP'];
  assert.equal(pe.geometryBasis, 'layer_presence');
  assert.equal(pe.coveragePct, null);
  assert.equal(pe.missing, false);

  // sourceToRings 解析 ['L', ..., 'ARC', endX, endY, angleDeg]（官方 TPCB_PolygonSourceArray 命令参数顺序）+ 奇偶挖空
  const outerRings = C.sourceToRings(['L', 0, 0, 100, 0, 100, 100, 0, 100], { unit: 'mm', ySign: 1 });
  assert.equal(outerRings.length, 1);
  assert.equal(C.pointInRing(50, 50, outerRings[0]), true);

  const arcRings = C.sourceToRings(['L', 0, 0, 50, 0, 'ARC', 50, 50, 90, 'L', 0, 50, 0, 0], { unit: 'mm', ySign: 1 });
  assert.ok(arcRings[0].length > 6, '90 度圆弧应插值成多段点');
  // 孔洞环 (20..30) 在外环内，奇偶规则下孔洞内不算覆盖
  const holeRings = [
    [[0, 0], [50, 0], [50, 50], [0, 50]],
    [[20, 20], [30, 20], [30, 30], [20, 30]]
  ];
  const covHole = C.computeRefCoverage({
    copperOrder: [1, 2],
    shapes: [{ net: 'GND', layer: 2, fillKind: 'solid', ringsMm: holeRings }],
    traces: [
      { net: 'SOLID_REF', layer: 1, x1: 5, y1: 5, x2: 15, y2: 15 },
      { net: 'OVER_HOLE', layer: 1, x1: 22, y1: 22, x2: 28, y2: 28 }
    ],
    coordUnit: 'mm'
  });
  assert.equal(covHole.byNetLayer['1|SOLID_REF'].coveragePct, 100);
  assert.equal(covHole.byNetLayer['1|OVER_HOLE'].coveragePct, 0);

  // incompleteStackup 时 G09 提示介质含估算
  const inc = C.boardAudit({
    pours: [rect('GND', 15, [0, 0, 50, 50])],
    traces: [{ net: 'USB_DP', layer: 1, x1: 5, y1: 5, x2: 10, y2: 5, lineWidthMm: 0.25 }],
    copperOrder: ORDER_4L, controlledNets: ['USB_DP'], incompleteStackup: true
  });
  assert.equal(inc.items.find((i) => i.id === 'G09').level, 'WARN');
});

test('v1.5.0-7. 版本号与面板挂载检查：版本一致，面板含板子体检入口', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const ext = JSON.parse(fs.readFileSync(path.join(root, 'extension/extension.json'), 'utf8'));
  const appSrc = fs.readFileSync(path.join(root, 'extension/iframe/app.js'), 'utf8');
  const htmlSrc = fs.readFileSync(path.join(root, 'extension/iframe/index.html'), 'utf8');
  assert.equal(pkg.version, '1.5.0');
  assert.equal(pkg.version, ext.version);
  assert.ok(htmlSrc.includes('data-view="audit"'), '面板必须有「板子体检」页签');
  assert.ok(htmlSrc.includes('id="auditWrap"'), '面板必须有体检内容容器');
  assert.ok(appSrc.includes('renderAuditView'), '必须有体检渲染函数');
  assert.ok(appSrc.includes('boardAudit'), '必须调用 boardAudit');
  assert.ok(appSrc.includes('pcb_PrimitivePour.getAll'), '必须读取真实覆铜数据');
});
