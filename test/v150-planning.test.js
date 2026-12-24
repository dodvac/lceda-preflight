import test from 'node:test';
import assert from 'node:assert/strict';
import { getPlanCore } from '../src/plan/load-core.js';

const C = getPlanCore();

const REAL_4L = [
  { layerId: 1, layerName: 'Top Layer', kind: 'copper', material: 'Copper', thickness: 1.378, zIndex: 1000 },
  { layerId: 301, layerName: 'PP', kind: 'dielectric', material: 'FR4', thickness: 7.87, permittivity: 4.2, zIndex: 1001 },
  { layerId: 15, layerName: 'Inner1', kind: 'copper', material: 'Copper', thickness: 1.378, zIndex: 1002 },
  { layerId: 302, layerName: 'Core', kind: 'dielectric', material: 'FR4', thickness: 39.37, permittivity: 4.5, zIndex: 1003 },
  { layerId: 16, layerName: 'Inner2', kind: 'copper', material: 'Copper', thickness: 1.378, zIndex: 1004 },
  { layerId: 303, layerName: 'PP2', kind: 'dielectric', material: 'FR4', thickness: 7.87, permittivity: 4.2, zIndex: 1005 },
  { layerId: 2, layerName: 'Bottom Layer', kind: 'copper', material: 'Copper', thickness: 1.378, zIndex: 1006 }
];

test('v1.5.0-C1. 网络分类白名单防误判：晶振/MDIO/CEC/指示灯不自动控阻，RGMII/SCK 仅候选，带边界 MDI 对识别为 100Ω', () => {
  ['OSCL2', 'OSCL1', 'OSC32_IN', 'XTAL_IN', 'XIN', 'MDIO', 'MDC', 'ETH_LED1', 'PHY_RST', 'HDMI_CEC', 'CEC', 'HDMI_HPD', 'I2C_SCL', 'SDA', 'RF_EN', 'SWCLK', 'TCK'].forEach((n) => {
    const c = C.classifyNet(n);
    assert.ok(c && c.kind === 'none', n + ' 应为 kind=none（不自动控阻），实际 ' + JSON.stringify(c));
  });
  ['RGMII_TXD0', 'RGMII_RXD3', 'MDIO_TXD0_TEST', 'SPI_SCK', 'SCLK', 'SCK'].forEach((n) => {
    const c = C.classifyNet(n);
    if (n.startsWith('MDIO')) {
      assert.ok(c && c.kind === 'none', n + ' 不得被 RGMII/MDI 规则误匹配');
    } else {
      assert.ok(c && c.kind === 'candidate' && c.target === 50 && c.auto === false, n + ' 应为候选而非自动控阻');
    }
  });
  ['MDI0_P', 'MDI0_N', 'MDI_A_P', 'ETH_TX_P', 'ETH_RX_N'].forEach((n) => {
    const c = C.classifyNet(n);
    assert.ok(c && c.kind === 'diff' && c.targetDiff === 100, n + ' 应为 100Ω 差分：' + JSON.stringify(c));
  });

  const m = C.buildStackup(REAL_4L);
  const a = C.analyze(m, [
    { net: 'OSCL2', layerId: 1, wRaw: 8 },
    { net: 'MDIO', layerId: 1, wRaw: 8 },
    { net: 'RGMII_TXD0', layerId: 1, wRaw: 8 },
    { net: 'MDI0_P', layerId: 1, wRaw: 10 },
    { net: 'MDI0_N', layerId: 1, wRaw: 10 }
  ], {});
  assert.equal(a.controlled.length, 1, '仅 MDI 差分对应计入应控 controlled');
  assert.equal(a.controlled[0].kind, 'diff');
  assert.equal(a.candidates.length, 1);
  assert.equal(a.candidates[0].status, 'INFO');
});

test('v1.5.0-C2. 差分正负网络按 getAllDifferentialPairs（兼容对象字典）与同层配对合并；人工排除一端整组不控', () => {
  const m = C.buildStackup(REAL_4L);
  // 官方 getAllDifferentialPairs 返回以名字为 key 的字典的兼容测试
  const dictPairs = { DP90: { name: 'DP90', positiveNet: 'USBD_P', negativeNet: 'USBD_N' } };
  const a1 = C.analyze(m, [
    { net: 'USBD_P', layerId: 1, wRaw: 10.2 },
    { net: 'USBD_N', layerId: 1, wRaw: 10.2 }
  ], { diffPairs: dictPairs });
  assert.equal(a1.controlled.length, 1);
  assert.equal(a1.controlled[0].paired, true);
  assert.deepEqual(Array.from(a1.controlled[0].nets), ['USBD_P', 'USBD_N']);

  // 把负端 USBD_N 手动覆盖为不控 -> 整组不控，避免只改一根线宽破坏差分平衡
  const a2 = C.analyze(m, [
    { net: 'USBD_P', layerId: 1, wRaw: 10.2 },
    { net: 'USBD_N', layerId: 1, wRaw: 10.2 }
  ], { diffPairs: dictPairs, overrides: { USBD_N: { kind: 'none' } } });
  assert.equal(a2.controlled.length, 0);

  // 正负端只有一端在 L1、另一端在 Bottom（L2）：不合并，L1 单组标记 pairMissing
  const a3 = C.analyze(m, [
    { net: 'USB_DP', layerId: 1, wRaw: 10 },
    { net: 'USB_DM', layerId: 2, wRaw: 10 }
  ], {});
  assert.equal(a3.controlled.length, 2);
  assert.equal(a3.groups.find((g) => g.layerId === 1).pairMissing, true);
});

test('v1.5.0-C3. planRuleGeneration 把差分正负网络都写入 netToTrack；netClass 类条目仅在全部成员目标一致时同步', () => {
  const m = C.buildStackup(REAL_4L);
  const a = C.analyze(m, [
    { net: 'USB_DP', layerId: 1, wRaw: 10.2 },
    { net: 'USB_DM', layerId: 1, wRaw: 10.2 },
    { net: 'CLK_50M', layerId: 1, wRaw: 13.358 }
  ], {});
  const plan = C.planRuleGeneration(a.controlled, C.DEFAULT_PROCESS);
  assert.ok(plan.netToTrack.USB_DP && plan.netToTrack.USB_DM);
  assert.equal(plan.netToTrack.USB_DP, plan.netToTrack.USB_DM);
  assert.ok(plan.netToDiff.USB_DP);

  // 场景 A：netClass USB_CLS 两个成员 USB_DP / USB_DM 都被映射到同一 Track → 类条目同步 + expectedClassTrack 记录
  const netRulesAll = [
    { name: 'USB_CLS', type: 'netClass', Track: 'oldTrack', sub: [{ name: 'USB_DP', Track: 'oldTrack' }, { name: 'USB_DM', Track: 'default' }] },
    { name: 'MIX_CLS', type: 'netClass', Track: 'keepMe', sub: [{ name: 'CLK_50M', Track: 'oldC' }, { name: 'UNRELATED', Track: 'keepMeSub' }] },
    { name: 'TWO_W', type: 'netClass', Track: 'keepMe2', sub: [{ name: 'USB_DP', Track: 'x1' }, { name: 'SIGB', Track: 'x2' }] }
  ];
  const pA = C.buildEdaRulePayload({ Physics: { Track: { copperThickness1oz: { unit: 'mm', isSetDefault: true, form: { status: 1, data: { 1: { minValue: 0.1, defaultValue: 0.25, maxValue: 2.5 } } } } } } }, netRulesAll, plan, {});
  assert.equal(pA.netRules[0].Track, plan.netToTrack.USB_DP, '全部成员同目标的 netClass 类条目 Track 应同步');
  assert.equal(pA.netRules[0].sub[0].Track, plan.netToTrack.USB_DP);
  assert.equal(pA.expectedClassTrack.USB_CLS, plan.netToTrack.USB_DP);
  // 场景 B：部分成员未在本次规划内 → 不改类条目以免误改无关网络，写入 classNotes 提示
  assert.equal(pA.netRules[1].Track, 'keepMe', '部分成员命中的 netClass 不得覆盖类条目 Track');
  assert.equal(pA.netRules[1].sub[0].Track, plan.netToTrack.CLK_50M, '命中的 sub 成员 Track 必须写入');
  assert.equal(pA.netRules[1].sub[1].Track, 'keepMeSub', '未命中的成员 Track 必须保持不变');
  assert.ok(pA.classNotes.length >= 1 && pA.classNotes.some((s) => s.includes('MIX_CLS')));

  // 全部层 isSetDefault 默认规则不被改动
  assert.equal(pA.config.Physics.Track.copperThickness1oz.isSetDefault, true);
  Object.keys(pA.config.Physics.Track).forEach((k) => {
    if (k !== 'copperThickness1oz') assert.equal(pA.config.Physics.Track[k].isSetDefault, false, k + ' 新增规则不得设为默认');
  });
});

test('v1.5.0-C4. planStackups 工艺优先级：processByLayers 按层选表 → 铜厚档 → processOverrides 最后覆盖且不被吞；板厚匹配优先', () => {
  const procByLayers = {
    2: { minTraceMm: 0.2, minGapMm: 0.2, minDiffGapMm: 0.25, name: 'Two Layers (test)' },
    4: { minTraceMm: 0.102, minGapMm: 0.102, minDiffGapMm: 0.1524, name: 'Multiple Layers (test)' }
  };
  // 手动微调 minTraceMm=0.5 覆盖两层的默认下限：2 层候选 lineNote 中应出现 0.5 而不是被铜厚档覆盖回 0.127
  const p2 = C.planStackups({
    layers: 2, targetSingleZ0: 50, targetDiffZ0: 90, boardMm: 1.6, copperOz: 2,
    processByLayers: procByLayers, processOverrides: { minTraceMm: 0.5 }
  });
  assert.ok(p2.length > 0);
  assert.ok(p2.every((p) => p.processNote.includes('0.5')), 'processOverrides.minTraceMm=0.5 必须在 2 层（含 2oz 铜厚）全部候选中生效');
  assert.ok(p2.every((p) => !p.boardMatch || Math.abs(p.totalMm - 1.6) <= 0.02));

  // compareStackupOptions 在目标板厚 1.0mm 时 bestByLayers 选中 boardMatch 的 1.0mm 方案而不是 1.6mm 或 1.0 替代薄板 1.2mm
  const cmp = C.compareStackupOptions({ targetSingleZ0: 50, targetDiffZ0: 90, boardMm: 1.0, processByLayers: procByLayers });
  [2, 4, 6].forEach((l) => {
    assert.ok(cmp.bestByLayers[l], 'bestByLayers[' + l + '] 存在');
    assert.ok(cmp.bestByLayers[l].boardMatch, 'bestByLayers[' + l + '] 应匹配目标板厚 1.0mm：' + cmp.bestByLayers[l].name);
    assert.ok(Math.abs(cmp.bestByLayers[l].totalMm - 1.0) <= 0.02);
  });
});

test('v1.5.0-C5. attachActiveInnerCopper 把 layerStatus=2（HIDDEN 但激活）与 PLANE 内电层一并补入铜层模型', () => {
  const raw = [
    { id: 1, name: 'Top Layer', type: 'SIGNAL', layerStatus: 1 },
    { id: 15, name: 'GND', type: 'PLANE', layerStatus: 2 }, // 内电层 + HIDDEN，仍是激活铜层
    { id: 16, name: 'Inner2', type: 'SIGNAL', layerStatus: 1 },
    { id: 17, name: 'Inner3', type: 'SIGNAL', layerStatus: 0 }, // 未使用层，不补
    { id: 2, name: 'Bottom Layer', type: 'SIGNAL', layerStatus: 1 }
  ];
  const m2 = C.buildStackup([
    { layerId: 1, layerName: 'Top Layer', kind: 'copper', material: 'Copper', thickness: 1.378, zIndex: 1000 },
    { layerId: 3, layerName: 'FR4', kind: 'dielectric', material: 'FR4', thickness: 59.449, permittivity: 4.5, zIndex: 1001 },
    { layerId: 2, layerName: 'Bottom Layer', kind: 'copper', material: 'Copper', thickness: 1.378, zIndex: 1002 }
  ]);
  const out = C.attachActiveInnerCopper(m2, raw, 4);
  const ids = Array.from(out.coppers, (c) => c.layerId);
  assert.deepEqual(ids, [1, 15, 16, 2], 'PLANE 内电层 GND(layerStatus=2) 与 Inner2 应补入，未使用层 Inner3(0) 不补：' + ids.join(','));
});
