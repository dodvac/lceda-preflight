/* 叠层与阻抗规划核心：用 vm 加载扩展里真正运行的 core.js，保证测的就是线上逻辑。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const corePath = path.join(process.cwd(), 'extension', 'iframe', 'core.js');
const sandbox = { window: {}, Math, Number, Object, Array, String, isFinite, isNaN, Infinity, console };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(corePath, 'utf8'), sandbox);
const C = sandbox.window.LcedaPlanCore;

// 实测的 2 层叠层（单位 mil）：Top 1.379 / FR4 59.449 / Bottom 1.378 / 阻焊 0.394
const REAL_2L = [
  { layerId: 1, layerName: 'Top Layer', material: 'Copper', thickness: 1.379, permittivity: null },
  { layerId: 3, layerName: 'Dielectric1', material: 'FR4', thickness: 59.449, permittivity: 4.5, lossTangent: 0.02 },
  { layerId: 2, layerName: 'Bottom Layer', material: 'Copper', thickness: 1.378 },
  { layerId: 4, layerName: 'Solder Mask Top', material: 'Solder Mask', thickness: 0.394, permittivity: 3.3 }
];

const REAL_4L = [
  { layerId: 1, layerName: 'Top Layer', material: 'Copper', thickness: 1.4 },
  { layerId: 5, layerName: 'PP1', material: 'FR4', thickness: 7.87, permittivity: 4.3 },
  { layerId: 3, layerName: 'Inner1', material: 'Copper', thickness: 1.4 },
  { layerId: 6, layerName: 'Core', material: 'FR4', thickness: 39.37, permittivity: 4.3 },
  { layerId: 4, layerName: 'Inner2', material: 'Copper', thickness: 1.4 },
  { layerId: 7, layerName: 'PP2', material: 'FR4', thickness: 7.87, permittivity: 4.3 },
  { layerId: 2, layerName: 'Bottom Layer', material: 'Copper', thickness: 1.4 }
];

test('叠层识别：2 层板读出 2 个铜层、板厚 ≈1.6mm，顶层为微带线且介质厚 ≈1.51mm', () => {
  const model = C.buildStackup(REAL_2L, { copperLayerIds: [1, 2] });
  assert.equal(model.coppers.length, 2);
  assert.ok(Math.abs(model.totalMm - 1.59) < 0.03, '板厚应约 1.59mm，实际 ' + model.totalMm);
  assert.equal(model.unit, 'mil');
  assert.ok(Math.abs(model.copperOz - 1) < 0.05, '铜厚应约 1oz');

  const top = C.resolveCopper(model, 1);
  const st = C.structureOf(top);
  assert.equal(st.type, 'microstrip');
  assert.ok(Math.abs(st.h - 1.51) < 0.03, '介质厚应约 1.51mm，实际 ' + st.h);
  assert.equal(st.er, 4.5);
  // 阻焊层不能被当成参考面介质
  assert.equal(top.hAbove, 0);
});

test('微带线阻抗：1.6mm FR4 上 3mm 宽走线应落在 45–50Ω，10mil 走线阻抗明显更高', () => {
  const model = C.buildStackup(REAL_2L, { copperLayerIds: [1, 2] });
  const wide = C.z0For(model, 1, 3.0);
  const thin = C.z0For(model, 1, 0.254);
  assert.ok(wide.ok && wide.z0 >= 44 && wide.z0 <= 51, '3mm 微带线阻抗异常：' + wide.z0);
  assert.ok(thin.ok && thin.z0 > 120, '10mil 微带线阻抗应远高于 50Ω：' + thin.z0);
  assert.ok(wide.effEr > 3 && wide.effEr < 4.5);
});

test('线宽反算：2 层板 50Ω 需 ≈2.7mm，4 层板（介质 0.2mm）只需 ≈0.34mm', () => {
  const m2 = C.buildStackup(REAL_2L, { copperLayerIds: [1, 2] });
  const w2 = C.widthForZ0(m2, 1, 50, 'microstrip');
  assert.ok(w2 >= 2.5 && w2 <= 3.0, '2 层 50Ω 线宽异常：' + w2);
  assert.ok(w2 / C.MIL_TO_MM > 100, '换算成 mil 应在 100mil 以上');

  const m4 = C.buildStackup(REAL_4L, { copperLayerIds: [1, 2, 3, 4] });
  const w4 = C.widthForZ0(m4, 1, 50, 'microstrip');
  assert.ok(w4 >= 0.28 && w4 <= 0.40, '4 层 50Ω 线宽异常：' + w4);

  const inner = C.structureOf(C.resolveCopper(m4, 3));
  assert.equal(inner.type, 'stripline');
  const wStrip = C.widthForZ0(m4, 3, 50, 'stripline');
  assert.ok(wStrip > 0.2 && wStrip < 1.2, '带状线 50Ω 线宽异常：' + wStrip);
});

test('网络识别：USB/CAN/CLK/RF 归类正确，普通网络不误判', () => {
  const usb = C.classifyNet('USB_DP');
  assert.equal(usb.kind, 'diff');
  assert.equal(usb.targetDiff, 90);
  assert.equal(usb.target, 45);
  assert.equal(C.classifyNet('CAN_H').targetDiff, 120);
  assert.equal(C.classifyNet('CLK_50M').kind, 'single');
  assert.equal(C.classifyNet('CLK_50M').target, 50);
  assert.equal(C.classifyNet('ANT_2G4').target, 50);
  assert.equal(C.classifyNet('SWDIO').kind, 'none');
  assert.equal(C.classifyNet('GND'), null);
  assert.equal(C.classifyNet('MOTOR_A1'), null);
});

test('走线聚合与阻抗核算：同网络同层同线宽合并成一组', () => {
  const model = C.buildStackup(REAL_2L, { copperLayerIds: [1, 2] });
  const analysis = C.analyze(model, [
    { net: 'USB_DP', layerId: 1, wRaw: 10, x: 10, y: 20 },
    { net: 'USB_DP', layerId: 1, wRaw: 10, x: 30, y: 40 },
    { net: 'USB_DP', layerId: 2, wRaw: 10, x: 50, y: 60 },
    { net: 'GND', layerId: 1, wRaw: 20, x: 70, y: 80 }
  ], {});
  assert.equal(analysis.unit, 'mil');
  assert.equal(analysis.groups.length, 3);
  const usbTop = analysis.groups.find((g) => g.net === 'USB_DP' && g.layerId === 1);
  assert.equal(usbTop.count, 2);
  assert.ok(Math.abs(usbTop.widthMm - 0.254) < 0.002);
  assert.equal(usbTop.status, 'FAIL');           // 130Ω 远离 45Ω 目标
  assert.ok(usbTop.suggestMm > 2.5, '应建议显著加宽到 2.5mm 以上');
  assert.equal(analysis.controlled.length, 2);
});

test('工艺对账：细线/小孔径/孔环不足/无参考平面都会被判出来', () => {
  const model = C.buildStackup(REAL_2L, { copperLayerIds: [1, 2] });
  const analysis = C.analyze(model, [
    { net: 'USB_DP', layerId: 1, wRaw: 10, x: 1, y: 2 },
    { net: 'SIG1', layerId: 1, wRaw: 2, x: 3, y: 4 }   // 2mil ≈ 0.05mm，低于极限
  ], {});
  const vias = [
    { holeDiameter: 7.874, diameter: 15.748, x: 100, y: 100, net: 'GND' } // 0.2mm 孔 / 0.1mm 孔环
  ];
  const checks = C.processChecks(model, analysis, vias, C.MIL_TO_MM);
  const byId = Object.fromEntries(checks.checks.map((c) => [c.id, c]));
  assert.equal(byId.P01.status, 'OK');
  assert.equal(byId.P02.status, 'OK');
  assert.equal(byId.P04.status, 'FAIL');
  assert.equal(byId.P05.status, 'WARN');
  assert.equal(byId.P06.status, 'FAIL');
  assert.equal(byId.P08.status, 'OK');
  assert.equal(checks.fail > 0, true);
});

test('没有参考平面时，应控阻抗网络会被判为不可控（P08 不通过）', () => {
  const single = C.buildStackup([{ layerId: 1, layerName: 'Top Layer', material: 'Copper', thickness: 1.4 }], { copperLayerIds: [1] });
  const r = C.z0For(single, 1, 0.254);
  assert.equal(r.ok, false);
  const analysis = C.analyze(single, [{ net: 'USB_DP', layerId: 1, wRaw: 10, x: 0, y: 0 }], {});
  assert.equal(analysis.controlled[0].status, 'FAIL');
  const checks = C.processChecks(single, analysis, [], C.MIL_TO_MM);
  assert.equal(checks.checks.find((c) => c.id === 'P08').status, 'FAIL');
});
