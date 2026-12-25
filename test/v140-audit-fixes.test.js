import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { getPlanCore } from '../src/plan/load-core.js';

const C = getPlanCore();
const __dirname = path.dirname(fileURLToPath(import.meta.url));

test('v1.4.0-1. 全在线真实 6 套嘉立创工艺表：trackWidth/扁平字段/矩阵间距全部解析正确且互有差异', () => {
  const rcs = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/jlc-6-capability-rules-online.json'), 'utf8'));
  assert.equal(rcs.length, 6);
  const parsed = rcs.map((r) => ({ name: r.name, p: C.parseJlcRuleConfig(r) }));
  const byKey = (kw) => parsed.find((x) => x.name.includes(kw)).p;
  assert.equal(byKey('Two Layers').minTraceMm, 0.127);
  assert.equal(byKey('Two Layers').minGapMm, 0.102);
  assert.equal(byKey('Single Layer').minTraceMm, 0.102);
  assert.equal(byKey('Multiple Layers').minTraceMm, 0.102);
  assert.equal(byKey('Multiple Layers').minHoleMm, 0.2);
  // 高频/铝基/铜基 Track 分组键为 trackWidth，必须读出真实 0.102mm 而非回退 0.127
  for (const kw of ['High Frequency', 'Aluminum', 'Copper Substrate']) {
    assert.equal(byKey(kw).minTraceMm, 0.102, kw + ' minTraceMm');
  }
  // 铝基/铜基最小孔径 1.0mm，高频 0.25mm
  assert.equal(byKey('Aluminum').minHoleMm, 1);
  assert.equal(byKey('Copper Substrate').minHoleMm, 1);
  assert.equal(byKey('High Frequency').minHoleMm, 0.25);
  // 扁平差分字段 differentailPairSpacingMin（官方拼写少 f）读出 0.152mm
  for (const item of parsed) assert.ok(Math.abs(item.p.minDiffGapMm - 0.152) < 0.0005, item.name + ' minDiffGapMm');
  // 铜厚档 2oz 联动线宽与间距（Two Layers 2oz 0.203/0.203）
  const twoOz = C.applyCopperProfile(byKey('Two Layers'), 2);
  assert.equal(twoOz.minTraceMm, 0.203);
  assert.equal(twoOz.minGapMm, 0.203);
  // 无 2oz 分档的高频表切 2oz 保持 0.102，不回退成默认 0.127
  const hf2oz = C.applyCopperProfile(byKey('High Frequency'), 2);
  assert.equal(hf2oz.minTraceMm, 0.102);
});

test('v1.4.0-2. 工程自定义配置 mil 单位 form.data 结构：线宽/间距/孔径全部正确换算 mm，绝不把 5mil 当 5mm', () => {
  const fake = {
    name: '自定义配置-mil-fixture',
    config: {
      Physics: {
        Track: { copperThickness1oz: { unit: 'mil', form: { data: { '1': { minValue: 5, defaultValue: 8, maxValue: 100 } } } } },
        'Differential Pair': { differentialPair: { unit: 'mil', form: { strokeWidthTables: { data: { '1': { minValue: 5, defaultValue: 6 } } }, diffPairSpacingTables: { data: { '1': { minValue: 4, defaultValue: 5 } } } } } },
        'Via Size': { viaSize: { unit: 'mil', form: { viaOuterdiameterMin: 19.685, viaOuterdiameterDefault: 24, viaInnerdiameterMin: 11.811, viaInnerdiameterDefault: 12 } } }
      },
      Spacing: { 'Safe Spacing': { copperThickness1oz: { unit: 'mil', row: ['Track', 'SMD'], column: ['Track', 'SMD'], tables: { '1': { content: [[4.0157, 4.0157], [4.0157, 4.0157]] } } } } }
    }
  };
  const p = C.parseJlcRuleConfig(fake);
  assert.ok(Math.abs(p.minTraceMm - 0.127) < 1e-4, 'minTraceMm=' + p.minTraceMm);
  assert.ok(Math.abs(p.standardTraceMm - 0.2032) < 1e-4, 'standardTraceMm=' + p.standardTraceMm);
  assert.ok(Math.abs(p.minHoleMm - 0.3) < 1e-3, 'minHoleMm=' + p.minHoleMm);
  assert.ok(Math.abs(p.minOuterMm - 0.5) < 1e-3, 'minOuterMm=' + p.minOuterMm);
  assert.ok(Math.abs(p.minGapMm - 0.102) < 1e-3, 'minGapMm=' + p.minGapMm);
  assert.ok(Math.abs(p.minDiffGapMm - 0.1016) < 1e-3, 'minDiffGapMm=' + p.minDiffGapMm);
});

test('v1.4.0-3. 电源/地网络后缀不再被误判为 USB/射频高速差分，真实信号不受影响', () => {
  assert.equal(C.classifyNet('USB+5V'), null);
  assert.equal(C.classifyNet('USB-5V'), null);
  assert.equal(C.classifyNet('5V'), null);
  assert.equal(C.classifyNet('3V3'), null);
  assert.equal(C.classifyNet('12V'), null);
  assert.equal(C.classifyNet('VCC_3V3'), null);
  assert.equal(C.classifyNet('GND'), null);
  const usb = C.classifyNet('USB_DP');
  assert.ok(usb && usb.kind === 'diff' && usb.targetDiff === 90);
  const clk = C.classifyNet('CLK_50M');
  assert.ok(clk && clk.kind === 'single' && clk.target === 50);
});

test('v1.4.0-4. 目标板厚 boardMm 真正改变叠层总厚度；默认 1.6mm 保持模板原名与结论不变', () => {
  const p10 = C.planStackups({ layers: 4, boardMm: 1.0, targetSingleZ0: 50, targetDiffZ0: 90 });
  assert.ok(p10.length > 0);
  const near10 = p10.filter((x) => Math.abs(x.totalMm - 1.0) <= 0.08);
  assert.ok(near10.length >= 1, '应存在接近 1.0mm 板厚的 4 层候选，实际 totalMm=' + p10.map((x) => x.totalMm).join(','));
  const def = C.planStackups({ layers: 4, boardMm: 1.6, targetSingleZ0: 50, targetDiffZ0: 90 });
  assert.equal(def[0].name, '4 层 1.6mm（厚介质 0.21mm）');
  // v1.5.0：所有 boardMatch=true 候选严格凑足目标板厚（含铜厚），且 stack 铜层数/介质段数精确匹配 L-1 段介质
  for (const p of p10.filter((x) => x.boardMatch)) {
    assert.ok(Math.abs(p.totalMm - 1.0) <= 0.02, '候选总厚应精确匹配 1.0mm：' + p.totalMm);
    assert.equal(p.stack.filter((s) => s.kind === 'copper').length, 4);
    assert.equal(p.stack.filter((s) => s.kind === 'dielectric').length, 3);
  }
  const p6 = C.planStackups({ layers: 6, boardMm: 1.6 });
  for (const p of p6.filter((x) => x.boardMatch)) {
    assert.ok(Math.abs(p.totalMm - 1.6) <= 0.02, '6 层候选总厚应精确匹配 1.6mm：' + p.totalMm);
    assert.equal(p.stack.filter((s) => s.kind === 'copper').length, 6);
    assert.equal(p.stack.filter((s) => s.kind === 'dielectric').length, 5);
  }
});

test('v1.4.0-5. 差分求解的间距下限取普通最小间距与差分最小间距的较大者', () => {
  const p = C.mergeProcess(C.DEFAULT_PROCESS, { minTraceMm: 0.1, minGapMm: 0.1, minDiffGapMm: 0.2 });
  const opts = C.solveDiffOptions(90, 'microstrip', 0.2, 0.035, 4.2, p);
  const feas = opts.filter((o) => o.feasible);
  assert.ok(feas.length > 0, '应有满足 s>=0.2mm 的差分解');
  for (const o of feas) assert.ok(o.sMm >= 0.2 - 1e-3, 'sMm=' + o.sMm);
});

test('v1.4.0-6. 版本号四处同步、面板脚本可解析且包含新手指引/自定义目标/副本复用实现', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../package.json'), 'utf8'));
  const ext = JSON.parse(fs.readFileSync(path.join(__dirname, '../extension/extension.json'), 'utf8'));
  const cliSrc = fs.readFileSync(path.join(__dirname, '../src/cli.js'), 'utf8');
  assert.equal(pkg.version, '1.5.1');
  assert.equal(ext.version, '1.5.1');
  assert.ok(cliSrc.includes("const VERSION = '1.5.1'"));
  const htmlSrc = fs.readFileSync(path.join(__dirname, '../extension/iframe/index.html'), 'utf8');
  assert.ok(htmlSrc.includes('class="ver-tag">v' + pkg.version + '<'), 'index.html 角标版本必须与 package.json 一致');
  const appSrc = fs.readFileSync(path.join(__dirname, '../extension/iframe/app.js'), 'utf8');
  new vm.Script(appSrc, { filename: 'app.js' });
  for (const token of ['id="quickGuide"', 'id="customZVal"', 'id="btnCustomZ"', 'id="btnClearTargets"', 'showReturnFab', 'modifyPcbName', 'ensureCopy(!!reducing)', 'ensureCopy(false)', 'jumpView', 'lceda-plan-targets-v1']) {
    assert.ok(appSrc.includes(token), 'app.js 缺少关键实现：' + token);
  }
  const idxHtml = fs.readFileSync(path.join(__dirname, '../extension/iframe/index.html'), 'utf8');
  assert.ok(idxHtml.includes('id="btnResetProc"') && idxHtml.includes('id="topExtraBar"'));
});
