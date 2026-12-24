/* 叠层与阻抗规划核心测试：通过统一加载器 src/plan/load-core.js 用 vm 加载线上同一份 core.js。
 * 注意：vm 上下文内对象的 prototype 与主上下文不同，断言使用字段级比较而非 deepStrictEqual 整对象比较。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { getPlanCore } from '../src/plan/load-core.js';
import { evaluatePlan } from '../src/plan/run-plan.js';

const C = getPlanCore();

// 实测的 2 层叠层（单位 mil）：阻焊 0.394 / Top 1.379 / FR4 59.449 / Bottom 1.378
const REAL_2L = [
  { layerId: 4, layerName: 'Solder Mask Top', material: 'Solder Mask', thickness: 0.394, permittivity: 3.3, zIndex: 999, kind: 'dielectric' },
  { layerId: 1, layerName: 'Top Layer', material: 'Copper', thickness: 1.379, permittivity: null, zIndex: 1000, kind: 'copper' },
  { layerId: 3, layerName: 'Dielectric1', material: 'FR4', thickness: 59.449, permittivity: 4.5, lossTangent: 0.02, zIndex: 1001, kind: 'dielectric' },
  { layerId: 2, layerName: 'Bottom Layer', material: 'Copper', thickness: 1.378, zIndex: 1002, kind: 'copper' }
];

// 4 层叠层（单位 mil）：表层 PP 7.87mil ≈ 0.2mm，Core 39.37mil
const REAL_4L = [
  { layerId: 1, layerName: 'Top Layer', material: 'Copper', thickness: 1.379, kind: 'copper', zIndex: 1000 },
  { layerId: 301, layerName: 'PP', material: 'FR4', thickness: 7.87, permittivity: 4.2, kind: 'dielectric', zIndex: 1001 },
  { layerId: 15, layerName: 'Inner1', material: 'Copper', thickness: 1.379, kind: 'copper', zIndex: 1002 },
  { layerId: 302, layerName: 'Core', material: 'FR4', thickness: 39.37, permittivity: 4.5, kind: 'dielectric', zIndex: 1003 },
  { layerId: 16, layerName: 'Inner2', material: 'Copper', thickness: 1.379, kind: 'copper', zIndex: 1004 },
  { layerId: 303, layerName: 'PP2', material: 'FR4', thickness: 7.87, permittivity: 4.2, kind: 'dielectric', zIndex: 1005 },
  { layerId: 2, layerName: 'Bottom Layer', material: 'Copper', thickness: 1.378, kind: 'copper', zIndex: 1006 }
];

function checkById(checksResult, id) {
  return checksResult.checks.find((c) => c.id === id);
}

test('1. 统一加载器：getPlanCore 缓存单例、与 cwd 无关、默认工艺为新口径 0.127mm', () => {
  assert.equal(getPlanCore(), C, 'getPlanCore 应返回缓存的同一核心对象');
  assert.equal(typeof C.buildStackup, 'function');
  assert.equal(typeof C.planStackups, 'function');
  assert.equal(C.MIL_TO_MM, 0.0254);
  assert.equal(C.DEFAULT_PROCESS.minTraceMm, 0.127, '新版默认工艺下限应为 0.127mm（而非旧版 0.09）');
  assert.equal(C.DEFAULT_PROCESS.standardTraceMm, 0.254);
  assert.equal(C.DEFAULT_PROCESS.minHoleMm, 0.3);
});

test('2. 叠层识别与单位自适应：2 层 mil、4 层铜层排序、mm/um 自动换算', () => {
  const m2 = C.buildStackup(REAL_2L, { copperLayerIds: [1, 2] });
  assert.equal(m2.coppers.length, 2);
  assert.equal(m2.unit, 'mil');
  assert.ok(Math.abs(m2.totalMm - 1.59) < 0.02, '2 层含阻焊总厚应约 1.59mm，实际 ' + m2.totalMm);
  assert.ok(Math.abs(m2.copperOz - 1) < 0.05, '铜厚应约 1oz，实际 ' + m2.copperOz);

  const m4 = C.buildStackup(REAL_4L);
  assert.equal(m4.coppers.length, 4);
  assert.equal(m4.coppers[0].layerId, 1);
  assert.equal(m4.coppers[3].layerId, 2);

  // 单位 um：总厚 > 200 自动按 um 识别；单位 mm：总厚 < 8 自动按 mm 识别
  const mUm = C.buildStackup([
    { layerId: 1, layerName: 'Top', kind: 'copper', thickness: 35, zIndex: 1 },
    { layerId: 3, layerName: 'PP', kind: 'dielectric', material: 'FR4', thickness: 200, permittivity: 4.2, zIndex: 2 },
    { layerId: 2, layerName: 'Bottom', kind: 'copper', thickness: 35, zIndex: 3 }
  ]);
  assert.equal(mUm.unit, 'um');
  assert.ok(Math.abs(mUm.totalMm - 0.27) < 0.001, 'um 叠层总厚应约 0.27mm，实际 ' + mUm.totalMm);

  const mMm = C.buildStackup([
    { layerId: 1, layerName: 'Top', kind: 'copper', thickness: 0.035, zIndex: 1 },
    { layerId: 3, layerName: 'Core', kind: 'dielectric', material: 'FR4', thickness: 0.2, permittivity: 4.2, zIndex: 2 },
    { layerId: 2, layerName: 'Bottom', kind: 'copper', thickness: 0.035, zIndex: 3 }
  ]);
  assert.equal(mMm.unit, 'mm');
  assert.ok(Math.abs(mMm.totalMm - 0.27) < 0.001, 'mm 叠层总厚应约 0.27mm，实际 ' + mMm.totalMm);
});

test('3. 微带阻抗与结构识别：阻焊不参考，3mm 宽线 45–51Ω，10mil 细线 >120Ω', () => {
  const model = C.buildStackup(REAL_2L, { copperLayerIds: [1, 2] });
  const top = C.resolveCopper(model, 1);
  const st = C.structureOf(top);
  assert.equal(st.type, 'microstrip');
  assert.ok(Math.abs(st.h - 1.51) < 0.03, '介质厚应约 1.51mm，实际 ' + st.h);
  assert.equal(st.er, 4.5);
  assert.equal(top.hAbove, 0, '阻焊层不能被当成上方参考面介质');

  const wide = C.z0For(model, 1, 3.0);
  const thin = C.z0For(model, 1, 10 * C.MIL_TO_MM);
  assert.equal(wide.ok, true);
  assert.ok(wide.z0 >= 45 && wide.z0 <= 51, '3mm 微带线阻抗应在 45–51Ω，实际 ' + wide.z0);
  assert.equal(thin.ok, true);
  assert.ok(thin.z0 > 120, '10mil 微带线阻抗应 >120Ω，实际 ' + thin.z0);
  assert.ok(wide.effEr > 3 && wide.effEr < 4.5);
  assert.ok(thin.z0 > wide.z0);
});

test('4. 线宽反算：2 层 50Ω ≈2.7mm、4 层 0.2mm 介质 ≈0.34mm、带状线求解为正数', () => {
  const m2 = C.buildStackup(REAL_2L);
  const w2 = C.widthForZ0(m2, 1, 50, 'microstrip');
  assert.ok(w2 >= 2.5 && w2 <= 3.0, '2 层 50Ω 反算线宽应约 2.7mm，实际 ' + w2);
  assert.ok(w2 / C.MIL_TO_MM > 100);

  const m4 = C.buildStackup(REAL_4L);
  const w4 = C.widthForZ0(m4, 1, 50, 'microstrip');
  assert.ok(w4 >= 0.32 && w4 <= 0.36, '4 层 0.2mm 介质 50Ω 线宽应约 0.34mm，实际 ' + w4);
  const wSolve = C.solveSingleWidth(50, 'microstrip', 0.2, 0.035, 4.2);
  assert.ok(wSolve >= 0.33 && wSolve <= 0.35, 'solveSingleWidth 0.2mm 介质 50Ω 应约 0.3395mm，实际 ' + wSolve);

  const innerSt = C.structureOf(m4.byId[15]);
  assert.equal(innerSt.type, 'stripline');
  const wStrip = C.widthForZ0(m4, 15, 50, 'stripline');
  assert.ok(typeof wStrip === 'number' && wStrip > 0, '带状线 50Ω 反算线宽应为正数，实际 ' + wStrip);
  const wStripDirect = C.solveSingleWidth(50, 'stripline', 0.4, 0.035, 4.2);
  assert.ok(wStripDirect > 0 && wStripDirect < 0.3, '带状线直接求解线宽异常：' + wStripDirect);
});

test('5. 差分阻抗与线宽/间距求解：diffZ0 < 2*Z0；h=0.2mm 下 90Ω 存在满足工艺下限的 feasible 项', () => {
  const p = C.mergeProcess(C.DEFAULT_PROCESS, {});
  const w = 0.3, h = 0.2, t = 0.035, er = 4.2;
  const zSingle = C.microstripZ0(w, h, t, er);
  const zDiffClose = C.diffZ0('microstrip', w, 0.15, h, t, er);
  const zDiffFar = C.diffZ0('microstrip', w, 2.0, h, t, er);
  assert.ok(zDiffClose > 0 && zDiffClose < 2 * zSingle, `差分阻抗应小于 2 倍单端阻抗：${zDiffClose} vs ${2 * zSingle}`);
  assert.ok(zDiffFar > zDiffClose, '间距拉大耦合减弱，差分阻抗应趋近 2*Z0');

  const opts = C.solveDiffOptions(90, 'microstrip', 0.2, 0.035, 4.2, p);
  assert.ok(opts.length > 0, 'solveDiffOptions 应返回候选组合');
  const feasible = opts.filter((o) => o.feasible);
  assert.ok(feasible.length > 0, '应存在 feasible=true 的差分组合');
  for (const o of feasible) {
    assert.ok(o.wMm >= p.minTraceMm - 1e-9, `可行线宽 ${o.wMm} 不应低于工艺下限 ${p.minTraceMm}`);
    assert.ok(o.sMm >= p.minGapMm - 1e-9, `可行间距 ${o.sMm} 不应低于间距下限 ${p.minGapMm}`);
  }
  for (let i = 1; i < opts.length; i++) {
    assert.ok(opts[i].score >= opts[i - 1].score - 1e-9, '差分候选应按 score 升序排列');
  }
});

test('6. 网络自动识别 classifyNet：USB/CAN/时钟/射频/调试口/电源地分类正确', () => {
  const usb = C.classifyNet('USB_DP');
  assert.equal(usb.kind, 'diff');
  assert.equal(usb.targetDiff, 90);
  assert.equal(usb.target, 45);
  assert.equal(C.classifyNet('USB_D+').kind, 'diff');
  assert.equal(C.classifyNet('CAN_H').targetDiff, 120);
  assert.equal(C.classifyNet('CLK_50M').kind, 'single');
  assert.equal(C.classifyNet('CLK_50M').target, 50);
  assert.equal(C.classifyNet('ANT_2G4').target, 50);
  assert.equal(C.classifyNet('SWDIO').kind, 'none');
  assert.equal(C.classifyNet('GND'), null);
  assert.equal(C.classifyNet('SIG1'), null);
});

test('7. 自定义目标覆盖 overrides：GND 覆盖为 60Ω 单端后按 60Ω 反算建议线宽', () => {
  const model = C.buildStackup(REAL_2L);
  const traces = [
    { net: 'GND', layerId: 1, wRaw: 20, x: 10, y: 10 },
    { net: 'USB_DP', layerId: 1, wRaw: 10, x: 20, y: 10 }
  ];
  const base = C.analyze(model, traces, { process: C.DEFAULT_PROCESS });
  const baseGnd = base.groups.find((g) => g.net === 'GND');
  assert.equal(baseGnd.kind, 'none');
  assert.equal(baseGnd.suggestMm, null);

  const overridden = C.analyze(model, traces, {
    process: C.DEFAULT_PROCESS,
    overrides: { GND: { kind: 'single', value: 60 }, USB_DP: { kind: 'none' } }
  });
  const gnd = overridden.groups.find((g) => g.net === 'GND');
  const usb = overridden.groups.find((g) => g.net === 'USB_DP');
  assert.equal(gnd.kind, 'single');
  assert.equal(gnd.target, 60);
  assert.equal(gnd.cls.auto, false);
  const expectedW = C.widthForZ0(model, 1, 60, 'microstrip');
  assert.ok(gnd.suggestMm > 0 && Math.abs(gnd.suggestMm - expectedW) < 1e-6, `GND 应按 60Ω 给建议线宽 ${expectedW}，实际 ${gnd.suggestMm}`);
  assert.ok(gnd.suggestMil > 0);
  assert.equal(usb.kind, 'none', 'USB_DP 被手动覆盖为 none 后不应再控阻抗');
  assert.equal(overridden.controlled.length, 1, 'controlled 中应只剩被覆盖为 60Ω 的 GND');
});

test('8. 走线聚合与阻抗核算：同网络同层同线宽合并分组，差分网络附带差分建议', () => {
  const model = C.buildStackup(REAL_2L);
  const analysis = C.analyze(model, [
    { net: 'USB_DP', layerId: 1, wRaw: 10, x: 10, y: 20 },
    { net: 'USB_DP', layerId: 1, wRaw: 10, x: 30, y: 40 },
    { net: 'USB_DP', layerId: 2, wRaw: 10, x: 50, y: 60 },
    { net: 'GND', layerId: 1, wRaw: 20, x: 70, y: 80 }
  ], { process: C.DEFAULT_PROCESS });
  assert.equal(analysis.unit, 'mil');
  assert.equal(analysis.groups.length, 3);
  const usbTop = analysis.groups.find((g) => g.net === 'USB_DP' && g.layerId === 1);
  assert.equal(usbTop.count, 2);
  assert.ok(Math.abs(usbTop.widthMm - 0.254) < 0.002);
  assert.equal(usbTop.status, 'FAIL');
  assert.ok(usbTop.zDiff > 120, '2 层 1.51mm 介质 10mil 差分阻抗应显著偏高');
  assert.equal(usbTop.suggestMm, usbTop.diffBest.wMm, '差分网络建议线宽应取差分方案 w');
  assert.ok(usbTop.diffBest && usbTop.diffBest.wMm > 0 && usbTop.diffBest.sMm > 0, '差分网络应给出 diffBest 参考方案');
  assert.equal(analysis.controlled.length, 2);
});

test('9. parseJlcRuleConfig 解析 2 层板 form.data["1"] 结构 fixture：minTraceMm=0.127', () => {
  const ruleConf2L = {
    name: 'JLCPCB 2 Layers（内置规则 fixture）',
    config: {
      Physics: {
        Track: {
          copperThickness1oz: {
            form: {
              data: {
                '1': { minValue: 0.127, defaultValue: 0.254, maxValue: 2.54 },
                '2': { minValue: 0.15, defaultValue: 0.254 }
              }
            }
          }
        },
        'Via Size': {
          viaSize: {
            form: {
              viaInnerdiameterMin: 0.3,
              viaInnerdiameterDefault: 0.305,
              viaOuterdiameterMin: 0.5,
              viaOuterdiameterDefault: 0.61
            }
          }
        }
      },
      Spacing: {
        Track: { copperThickness1oz: { form: { data: { '1': { minValue: 0.127, defaultValue: 0.254 } } } } }
      }
    }
  };
  const p = C.parseJlcRuleConfig(ruleConf2L);
  assert.equal(p.minTraceMm, 0.127);
  assert.equal(p.standardTraceMm, 0.254);
  assert.equal(p.maxTraceMm, 2.54);
  assert.equal(p.minHoleMm, 0.3);
  assert.equal(p.minOuterMm, 0.5);
  assert.equal(p.minGapMm, 0.127);
  assert.equal(p.source, 'eda-jlc-rule');
});

test('10. parseJlcRuleConfig 解析多层板 form.strokeWidthMin 结构 fixture：minTraceMm=0.102 且支持 overrides 与铜厚档', () => {
  const ruleConfMulti = {
    name: 'JLCPCB 4 Layers（内置规则 fixture）',
    config: {
      Physics: {
        Track: {
          copperThickness1oz: { form: { strokeWidthMin: 0.102, strokeWidthDefault: 0.2, strokeWidthMax: 2.54 } },
          copperThickness2oz: { form: { strokeWidthMin: 0.2, strokeWidthDefault: 0.254, strokeWidthMax: 3.0 } }
        },
        'Via Size': {
          viaSize: { form: { viaInnerdiameterMin: 0.2, viaInnerdiameterDefault: 0.25, viaOuterdiameterMin: 0.4, viaOuterdiameterDefault: 0.45 } }
        }
      },
      Spacing: {
        Track: { copperThickness1oz: { form: { strokeSpacingMin: 0.102 } } }
      }
    }
  };
  const p = C.parseJlcRuleConfig(ruleConfMulti);
  assert.equal(p.minTraceMm, 0.102);
  assert.equal(p.standardTraceMm, 0.2);
  assert.equal(p.minGapMm, 0.102);
  assert.equal(p.minHoleMm, 0.2);
  assert.equal(p.minOuterMm, 0.4);

  const pOver = C.parseJlcRuleConfig(ruleConfMulti, { minTraceMm: 0.15 });
  assert.equal(pOver.minTraceMm, 0.15, '显式 overrides 应优先于规则表解析值');

  const p2oz = C.applyCopperProfile(p, 2);
  assert.equal(p2oz.minTraceMm, 0.2, '切换到 2oz 铜厚档应使用 2oz 的线宽下限');
  assert.equal(p2oz.activeCopperOz, 2);
});

test('11. 工艺参数对账随参数变化：0.1mm 细线在 minTraceMm=0.09 时 P04=WARN，覆盖为 0.2 后 P04=FAIL', () => {
  const model = C.buildStackup(REAL_2L);
  const traces = [{ net: 'SIG_THIN', layerId: 1, wRaw: 0.1, x: 5, y: 6 }]; // wRaw 中位数 0.1 ≤ 3 -> 按 mm 识别

  const pLoose = C.mergeProcess(C.DEFAULT_PROCESS, { minTraceMm: 0.09 });
  const anLoose = C.analyze(model, traces, { process: pLoose });
  assert.equal(anLoose.unit, 'mm');
  assert.ok(Math.abs(anLoose.minWidthMm - 0.1) < 1e-6);
  const cLoose = C.processChecks(model, anLoose, [], 1, pLoose);
  assert.equal(checkById(cLoose, 'P04').status, 'WARN', '0.1mm 高于 0.09 下限但低于 0.254 标准档应为 WARN');

  const pTight = C.mergeProcess(C.DEFAULT_PROCESS, { minTraceMm: 0.2 });
  const anTight = C.analyze(model, traces, { process: pTight });
  const cTight = C.processChecks(model, anTight, [], 1, pTight);
  assert.equal(checkById(cTight, 'P04').status, 'FAIL', '0.1mm 低于 0.2 下限应为 FAIL');
  assert.ok(cTight.fail > cLoose.fail, '收紧工艺下限后 FAIL 项数应增加');
});

test('12. 参考平面异常与过孔对账：孤立铜层无参考 z0=null/P08=FAIL，未知 layerId=99 不静默映射到其他铜层；小孔小环被抓出', () => {
  // 阻焊 layerId=4，孤立铜层取 layerId=104 放在最外侧（zIndex 最大），使其上侧紧贴 Bottom 铜层、下侧无介质
  const stackWithIso = REAL_2L.slice().concat([
    { layerId: 104, layerName: '孤立铜层', kind: 'copper', material: 'Copper', thickness: 1.38, zIndex: 2000 }
  ]);
  const model = C.buildStackup(stackWithIso);
  assert.equal(C.resolveCopper(model, 104).layerId, 104);
  const isoZ = C.z0For(model, 104, 0.254);
  assert.equal(isoZ.ok, false);

  // 修正后的严格口径：2 层板上不存在的 layerId=99 不应被静默回退映射成 Bottom Layer（否则会掩盖层 ID 错误）
  const m2 = C.buildStackup(REAL_2L);
  assert.equal(C.resolveCopper(m2, 99), null, '不存在的 layerId=99 不得回退映射到 Bottom Layer');
  const z99 = C.z0For(m2, 99, 0.254);
  assert.equal(z99.ok, false);
  assert.equal(z99.z0, undefined);

  const analysis = C.analyze(model, [
    { net: 'CLK_ISO', layerId: 104, wRaw: 10, x: 0, y: 0 },
    { net: 'CLK_99', layerId: 99, wRaw: 10, x: 1, y: 1 },
    { net: 'GND', layerId: 1, wRaw: 20, x: 0, y: 0 },
    { net: 'SIG_THIN', layerId: 1, wRaw: 2, x: 3, y: 4 }
  ], { process: C.DEFAULT_PROCESS });
  const g99 = analysis.groups.find((g) => g.net === 'CLK_99');
  assert.equal(g99.z0, null, 'layerId=99 走线 z0 应为 null 而非套用 Bottom 介质');
  assert.equal(g99.status, 'FAIL');
  const vias = [{ holeDiameter: 7.874, diameter: 15, x: 100, y: 100, net: 'GND' }]; // 0.2mm 孔 / ≈0.09mm 单边孔环
  const checks = C.processChecks(model, analysis, vias, C.MIL_TO_MM, C.DEFAULT_PROCESS);
  assert.equal(checkById(checks, 'P08').status, 'FAIL');
  assert.equal(checkById(checks, 'P04').status, 'FAIL'); // 2mil ≈ 0.0508mm 低于 0.127 下限
  assert.equal(checkById(checks, 'P05').status, 'FAIL'); // 0.2mm 孔 < 0.3mm 机械孔下限
  assert.equal(checkById(checks, 'P06').status, 'FAIL'); // ≈0.09mm 单边孔环 < 0.1mm 下限
  assert.equal(checks.status, 'FAIL');
});

test('13. planStackups 规划排序：4 层 50/90 首项 OK 且 singleW.mm<0.6；2 层 50Ω 线宽>2mm 且存在非 OK 结论', () => {
  const process = C.mergeProcess(C.DEFAULT_PROCESS, {});
  const plans4 = C.planStackups({ layers: 4, targetSingleZ0: 50, targetDiffZ0: 90, process });
  assert.ok(plans4.length > 0);
  assert.equal(plans4[0].layers, 4);
  assert.equal(plans4[0].status, 'OK', '4 层 50/90 排序第一项应为 OK，实际 ' + plans4[0].name + ' ' + plans4[0].status);
  assert.ok(plans4[0].singleW.mm < 0.6, '4 层首项 50Ω 线宽应 <0.6mm，实际 ' + plans4[0].singleW.mm);
  for (let i = 1; i < plans4.length; i++) {
    assert.ok(plans4[i].score >= plans4[i - 1].score, '规划方案应按 score 升序排序');
  }

  // 默认工艺下 planStackups 的 status 只对"线宽低于工艺/标准档"判非 OK，过宽线宽记入 cons 提示；
  // 收紧工艺下限后（minTraceMm=1.5mm）2 层方案会因差分不可加工出现 singleW.mm>2 且 status 非 OK。
  const plans2 = C.planStackups({ layers: 2, targetSingleZ0: 50, targetDiffZ0: 90, process });
  assert.ok(plans2.length > 0);
  assert.ok(plans2.some((pl) => pl.singleW.mm > 2), '2 层 50Ω 应存在单端线宽 >2mm 的方案');
  const std2 = plans2.find((pl) => Math.abs(pl.hMm - 1.51) < 0.05) || plans2[0];
  assert.ok(std2.singleW.mm > 2, '2 层标准 1.6mm 50Ω 线宽应 >2mm，实际 ' + std2.singleW.mm);
  assert.ok(std2.cons.some((s) => s.includes('线宽过大') || s.includes('偏宽')), '过宽线宽应在 cons 中给出提示');

  const pTight = C.mergeProcess(process, { minTraceMm: 1.5 });
  const plans2Tight = C.planStackups({ layers: 2, targetSingleZ0: 50, targetDiffZ0: 90, process: pTight });
  const nonOkWide = plans2Tight.find((pl) => pl.singleW.mm > 2 && pl.status !== 'OK');
  assert.ok(nonOkWide, '收紧工艺后应存在 singleW.mm>2 且 status 非 OK 的 2 层方案');
});

test('14. attachActiveInnerCopper：2 层模型补入已激活 Inner1/Inner2 后变 4 层并标记 incompleteStackup', () => {
  const model = C.buildStackup([
    { layerId: 1, layerName: 'Top Layer', kind: 'copper', material: 'Copper', thickness: 1.4, zIndex: 1000 },
    { layerId: 3, layerName: 'FR4', kind: 'dielectric', material: 'FR4', thickness: 59.449, permittivity: 4.5, zIndex: 1001 },
    { layerId: 2, layerName: 'Bottom Layer', kind: 'copper', material: 'Copper', thickness: 1.4, zIndex: 1002 }
  ]);
  assert.equal(model.coppers.length, 2);
  const allLayers = [
    { id: 1, name: 'Top Layer', type: 'SIGNAL', layerStatus: 1 },
    { id: 15, name: 'Inner1', type: 'SIGNAL', layerStatus: 1 },
    { id: 16, name: 'Inner2', type: 'SIGNAL', layerStatus: 1 },
    { id: 17, name: 'Inner3', type: 'SIGNAL', layerStatus: 0 },
    { id: 2, name: 'Bottom Layer', type: 'SIGNAL', layerStatus: 1 }
  ];
  const ret = C.attachActiveInnerCopper(model, allLayers, 4);
  assert.equal(ret, model, 'attachActiveInnerCopper 原地修改并返回 model');
  assert.equal(model.coppers.length, 4);
  assert.equal(model.incompleteStackup, true);
  assert.equal(model.coppers.map((c) => c.layerId).join(','), '1,15,16,2', '顶层在最前、底层在最后、内层按 layerId 居中');
  assert.ok(model.byId[15] && model.byId[16]);
  assert.equal(model.byId[17], undefined, 'layerStatus=0 未激活的内层不应被补入');
});

test('15. Node 侧 evaluatePlan：mm 走线时过孔 scale=1 正确换算，Markdown 报告字段完整', () => {
  const report = evaluatePlan({
    name: 'mm 单位与 scale 校验',
    processOverrides: { minTraceMm: 0.1 },
    stackup: REAL_2L,
    traces: [
      { net: 'USB_DP', layerId: 1, wRaw: 0.254, x: 1, y: 1 },
      { net: 'GND', layerId: 1, wRaw: 0.5, x: 2, y: 2 }
    ],
    vias: [{ holeDiameter: 0.2, diameter: 0.4, x: 10, y: 10, net: 'GND' }],
    overrides: { GND: { kind: 'single', value: 60 } }
  });
  assert.equal(report.analysis.unit, 'mm');
  // 若过孔 scale 误用 MIL_TO_MM，0.2mm 会被算成 0.005mm；scale=1 时 P05 值为 0.2mm
  assert.equal(checkById(report.checks, 'P05').value, '0.2 mm');
  assert.equal(checkById(report.checks, 'P05').status, 'FAIL');
  assert.equal(report.analysis.groups.find((g) => g.net === 'GND').target, 60);
  assert.equal(report.plans.length > 0, true);
  assert.equal(report.summary.controlledCount, 2);
  assert.ok(report.markdown.startsWith('# 叠层与阻抗规划报告'));
  assert.ok(report.markdown.includes('## 4. 工艺对账') && report.markdown.includes('## 5. 关键结论摘要'));
});
