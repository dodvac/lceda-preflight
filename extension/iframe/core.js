/* 叠层与阻抗规划助手 · 计算核心（单一事实来源）
 * 浏览器：挂到 window.LcedaPlanCore；Node：由 src/plan/load-core.js 用 vm 加载同一份文件。
 * 公式口径：微带线 / 带状线特征阻抗采用 IPC-2141A 近似式；差分阻抗采用奇模耦合近似系数。
 * 用途：投板前的板层结构与走线线宽规划（±10% 量级），正式阻抗控制以板厂阻抗报告为准。
 */
(function (root) {
  'use strict';

  var MIL_TO_MM = 0.0254;

  /* 默认板厂工艺参数（来自嘉立创EDA 内置 JLCPCB Capability 规则表实测值） */
  var DEFAULT_PROCESS = {
    id: 'jlc-2layer-default',
    name: '嘉立创 2 层标准工艺（内置默认）',
    source: 'default',
    minTraceMm: 0.127,          // 5 mil（1oz，JLCPCB Two Layers 规则表 minValue）
    standardTraceMm: 0.254,     // 10 mil（规则表 defaultValue）
    maxTraceMm: 2.54,
    minGapMm: 0.127,            // 5 mil
    minDiffGapMm: 0.1524,       // 6 mil（差分规则表 minValue）
    minHoleMm: 0.3,             // 机械钻孔成品孔径下限
    defaultHoleMm: 0.305,
    minOuterMm: 0.5,
    defaultOuterMm: 0.61,
    minAnnularMm: 0.1,
    recommendAnnularMm: 0.15,
    minDielectricMm: 0.1,
    minViaGapMm: 0.25,
    boardThicknessOptions: [0.8, 1.0, 1.2, 1.6, 2.0],
    copperOzOptions: [0.5, 1, 2],
    maxLayers: 32,
    impedanceTolerance: 0.1     // 阻抗规划允许偏差 ±10%
  };

  /* 嘉立创常见叠层介质分配参考（用于板层结构规划的候选模板，介质厚度单位 mm） */
  var STACK_TEMPLATES = {
    2: [
      { name: '2 层标准 1.6mm', coppers: 2, boardMm: 1.6, copperMm: 0.035, dielectrics: [{ mm: 1.51, er: 4.5, material: 'FR4 芯板' }] },
      { name: '2 层薄板 1.0mm', coppers: 2, boardMm: 1.0, copperMm: 0.035, dielectrics: [{ mm: 0.91, er: 4.5, material: 'FR4 芯板' }] }
    ],
    4: [
      { name: '4 层 1.6mm（厚介质 0.21mm）', coppers: 4, boardMm: 1.6, copperMm: 0.035, dielectrics: [{ mm: 0.21, er: 4.2, material: 'PP' }, { mm: 1.0, er: 4.5, material: 'FR4 芯板' }, { mm: 0.21, er: 4.2, material: 'PP' }] },
      { name: '4 层 1.6mm（薄介质 0.15mm）', coppers: 4, boardMm: 1.6, copperMm: 0.035, dielectrics: [{ mm: 0.15, er: 4.2, material: 'PP' }, { mm: 1.12, er: 4.5, material: 'FR4 芯板' }, { mm: 0.15, er: 4.2, material: 'PP' }] },
      { name: '4 层 1.6mm（超薄 0.10mm）', coppers: 4, boardMm: 1.6, copperMm: 0.035, dielectrics: [{ mm: 0.1, er: 4.2, material: 'PP' }, { mm: 1.22, er: 4.5, material: 'FR4 芯板' }, { mm: 0.1, er: 4.2, material: 'PP' }] }
    ],
    6: [
      { name: '6 层 1.6mm（SIG-GND-SIG-GND-PWR-SIG）', coppers: 6, boardMm: 1.6, copperMm: 0.035, dielectrics: [{ mm: 0.15, er: 4.2, material: 'PP' }, { mm: 0.6, er: 4.5, material: '芯板' }, { mm: 0.15, er: 4.2, material: 'PP' }, { mm: 0.6, er: 4.5, material: '芯板' }, { mm: 0.15, er: 4.2, material: 'PP' }] },
      { name: '6 层 1.6mm（薄介质 0.10mm）', coppers: 6, boardMm: 1.6, copperMm: 0.035, dielectrics: [{ mm: 0.1, er: 4.2, material: 'PP' }, { mm: 0.64, er: 4.5, material: '芯板' }, { mm: 0.1, er: 4.2, material: 'PP' }, { mm: 0.64, er: 4.5, material: '芯板' }, { mm: 0.1, er: 4.2, material: 'PP' }] }
    ]
  };

  /* 常见叠层排列命名（外层信号时） */
  function stackRoleNames(n) {
    if (n === 2) return ['Top (信号)', 'Bottom (信号/地)'];
    if (n === 4) return ['Top (信号)', 'Inner1 (参考地)', 'Inner2 (电源/地)', 'Bottom (信号)'];
    if (n === 6) return ['Top (信号)', 'Inner1 (参考地)', 'Inner2 (信号)', 'Inner3 (参考地)', 'Inner4 (电源)', 'Bottom (信号)'];
    return Array.from({ length: n }, function (_, i) { return i === 0 ? 'Top' : i === n - 1 ? 'Bottom' : 'Inner' + i; });
  }

  function num(v, d) { var n = Number(v); return isFinite(n) ? n : d; }
  function round(v, p) { var f = Math.pow(10, p == null ? 2 : p); return Math.round(v * f) / f; }

  /* ---------- 从 EDA 内置 JLCPCB 规则表解析工艺参数 ---------- */

  function deepEntries(obj, path, out) {
    out = out || [];
    if (!obj || typeof obj !== 'object') return out;
    Object.keys(obj).forEach(function (k) {
      var p = path ? path + '.' + k : k;
      var v = obj[k];
      if (v && typeof v === 'object') deepEntries(v, p, out);
      else out.push({ path: p, key: k, value: v });
    });
    return out;
  }

  function unitScaleToMm(unit, sampleVal) {
    var u = String(unit || '').toLowerCase().trim();
    if (u === 'mm') return 1;
    if (u === 'mil') return MIL_TO_MM;
    if (u === 'inch' || u === 'in') return 25.4;
    var v = Math.abs(num(sampleVal, 0));
    if (v > 1.5 && v < 1000) return MIL_TO_MM;
    return 1;
  }

  function pickFormRange(groupObj, itemNames, allowFallback) {
    var names = Array.isArray(itemNames) ? itemNames : [itemNames];
    var g = null;
    for (var ni = 0; ni < names.length; ni++) {
      if (groupObj && groupObj[names[ni]] && groupObj[names[ni]].form) { g = groupObj[names[ni]]; break; }
    }
    if (!g && groupObj && allowFallback !== false) {
      var ks = Object.keys(groupObj);
      for (var ki = 0; ki < ks.length; ki++) {
        if (groupObj[ks[ki]] && groupObj[ks[ki]].form) { g = groupObj[ks[ki]]; break; }
      }
    }
    if (!g || !g.form) return null;
    var f = g.form;
    var u = g.unit || f.unit || null;
    var min = null, def = null, max = null;
    var fm = f.minValue != null ? f.minValue : (f.strokeWidthMin != null ? f.strokeWidthMin : (f.viaInnerdiameterMin != null ? f.viaInnerdiameterMin : f.strokeSpacingMin));
    var fd = f.defaultValue != null ? f.defaultValue : (f.strokeWidthDefault != null ? f.strokeWidthDefault : (f.viaInnerdiameterDefault != null ? f.viaInnerdiameterDefault : f.strokeSpacingDefault));
    var fx = f.maxValue != null ? f.maxValue : (f.strokeWidthMax != null ? f.strokeWidthMax : (f.viaInnerdiameterMax != null ? f.viaInnerdiameterMax : f.strokeSpacingMax));
    if (typeof fm === 'number') min = fm;
    if (typeof fd === 'number') def = fd;
    if (typeof fx === 'number') max = fx;
    if (min == null && f.data && typeof f.data === 'object') {
      var dks = Object.keys(f.data).sort(function (a, b) { return Number(a) - Number(b); });
      for (var di = 0; di < dks.length; di++) {
        var row = f.data[dks[di]];
        if (row && typeof row.minValue === 'number') {
          min = row.minValue;
          def = typeof row.defaultValue === 'number' ? row.defaultValue : null;
          max = typeof row.maxValue === 'number' ? row.maxValue : null;
          break;
        }
      }
    }
    if (min == null) {
      var ent = deepEntries(f, '', []);
      for (var ei = 0; ei < ent.length; ei++) {
        var k = ent[ei].key, v = ent[ei].value;
        if (typeof v !== 'number') continue;
        if (min == null && (k === 'minValue' || k === 'strokeWidthMin' || k === 'viaInnerdiameterMin')) min = v;
        if (def == null && (k === 'defaultValue' || k === 'strokeWidthDefault' || k === 'viaInnerdiameterDefault')) def = v;
        if (max == null && (k === 'maxValue' || k === 'strokeWidthMax' || k === 'viaInnerdiameterMax')) max = v;
      }
    }
    var sc = unitScaleToMm(u, min != null ? min : def);
    return {
      min: min != null ? min * sc : null,
      def: def != null ? def * sc : null,
      max: max != null ? max * sc : null
    };
  }

  function pickSafeSpacingGap(safeSp, preferRe) {
    if (!safeSp || typeof safeSp !== 'object') return null;
    var keys = Object.keys(safeSp);
    var pickKey = null;
    for (var i = 0; i < keys.length; i++) { if (preferRe.test(keys[i])) { pickKey = keys[i]; break; } }
    if (!pickKey && keys.length) pickKey = keys[0];
    if (!pickKey) return null;
    var g = safeSp[pickKey] || {};
    var rowIdx = 0;
    if (Array.isArray(g.row) && g.row.indexOf('Track') >= 0) rowIdx = g.row.indexOf('Track');
    var raw = null;
    if (Array.isArray(g.table) && g.table[rowIdx]) raw = Number(g.table[rowIdx][0]);
    if (!(raw > 0) && g.tables && typeof g.tables === 'object') {
      var tks = Object.keys(g.tables).sort(function (a, b) { return Number(a) - Number(b); });
      for (var ti = 0; ti < tks.length; ti++) {
        var t = g.tables[tks[ti]];
        if (t && Array.isArray(t.content) && t.content[rowIdx] && Number(t.content[rowIdx][0]) > 0) { raw = Number(t.content[rowIdx][0]); break; }
      }
    }
    if (!(raw > 0)) return null;
    return round(raw * unitScaleToMm(g.unit, raw), 4);
  }

  /**
   * 把 EDA 内置规则配置（pcb_Drc.getAllRuleConfigurations）解析成工艺参数（统一换算为 mm）。
   * 兼容三种实测结构：① JLC 扁平 mm（copperThickness1oz 或 trackWidth 键，strokeWidthMin / differentailPairSpacingMin）
   * ② 工程自定义配置 form.data["1"].minValue + unit='mil'（含过孔外径/间距 mil 单位换算）
   * ③ Safe Spacing 下三角矩阵（g.table 或 g.tables[*].content），同时记录各铜厚档的最小间距。
   */
  function parseJlcRuleConfig(ruleConf, overrides) {
    if (!ruleConf || !ruleConf.config) return mergeProcess(DEFAULT_PROCESS, overrides || {});
    var c = ruleConf.config;
    var phys = c.Physics || {};
    var spacing = c.Spacing || {};

    var t1 = pickFormRange(phys.Track || {}, ['copperThickness1oz', 'trackWidth'], true) || {};
    var t2 = pickFormRange(phys.Track || {}, ['copperThickness2oz'], false) || {};
    var t05 = pickFormRange(phys.Track || {}, ['copperThickness0.5oz'], false) || {};

    var dp = (phys['Differential Pair'] || {}).differentialPair;
    if (!dp && phys['Differential Pair']) { var dpks = Object.keys(phys['Differential Pair']); if (dpks.length) dp = phys['Differential Pair'][dpks[0]]; }
    var dpWidth = null, dpGap = null;
    if (dp && dp.form) {
      var df = dp.form;
      var du = dp.unit || df.unit || df.toleranceUnit || null;
      if (df.strokeWidthTables) {
        var rsw = pickFormRange({ k: { unit: du, form: df.strokeWidthTables } }, ['k'], false);
        if (rsw) dpWidth = rsw.min != null ? rsw.min : rsw.def;
      } else if (typeof df.strokeWidthMin === 'number') {
        dpWidth = df.strokeWidthMin * unitScaleToMm(du, df.strokeWidthMin);
      }
      if (df.diffPairSpacingTables) {
        var rsp = pickFormRange({ k: { unit: du, form: df.diffPairSpacingTables } }, ['k'], false);
        if (rsp) dpGap = rsp.min != null ? rsp.min : rsp.def;
      } else {
        var spMin = df.differentailPairSpacingMin != null ? df.differentailPairSpacingMin : (df.differentialPairSpacingMin != null ? df.differentialPairSpacingMin : (df.differentailPairSpacingDefault != null ? df.differentailPairSpacingDefault : null));
        if (typeof spMin === 'number') dpGap = spMin * unitScaleToMm(du, spMin);
      }
    }

    var vsItem = (phys['Via Size'] || {}).viaSize || (phys['Via Size'] ? phys['Via Size'][Object.keys(phys['Via Size'])[0]] : null);
    var vs = pickFormRange(phys['Via Size'] || {}, ['viaSize'], true) || {};
    var outerMin = null, outerDef = null, innerMin = null, innerDef = null;
    if (vsItem && vsItem.form) {
      var vf = vsItem.form, vu = vsItem.unit || vf.unit || null;
      if (typeof vf.viaOuterdiameterMin === 'number') outerMin = vf.viaOuterdiameterMin * unitScaleToMm(vu, vf.viaOuterdiameterMin);
      if (typeof vf.viaOuterdiameterDefault === 'number') outerDef = vf.viaOuterdiameterDefault * unitScaleToMm(vu, vf.viaOuterdiameterDefault);
      if (typeof vf.viaInnerdiameterMin === 'number') innerMin = vf.viaInnerdiameterMin * unitScaleToMm(vu, vf.viaInnerdiameterMin);
      if (typeof vf.viaInnerdiameterDefault === 'number') innerDef = vf.viaInnerdiameterDefault * unitScaleToMm(vu, vf.viaInnerdiameterDefault);
    }
    if (innerMin == null) innerMin = vs.min;
    if (innerDef == null) innerDef = vs.def;

    // 安全间距：优先读 Safe Spacing 矩阵（Track-Track），回退兼容旧式 Spacing.Track
    var safeSp = spacing['Safe Spacing'] || null;
    var gapMin = pickSafeSpacingGap(safeSp, /copperThickness1oz|^1oz|safeClearance/i);
    var gap2 = pickSafeSpacingGap(safeSp, /copperThickness2oz|^2oz/i);
    var gap05 = pickSafeSpacingGap(safeSp, /0\.5oz/i);
    if (gapMin == null) {
      var spTrackRange = pickFormRange(spacing.Track || {}, ['copperThickness1oz', 'trackWidth'], false);
      if (spTrackRange && spTrackRange.min != null) gapMin = round(spTrackRange.min, 4);
    }
    if (gapMin == null) {
      var spEnt = deepEntries(spacing, '', []);
      for (var i = 0; i < spEnt.length; i++) {
        if (/copperThickness1oz/.test(spEnt[i].path) && /track/i.test(spEnt[i].path) && typeof spEnt[i].value === 'number') { gapMin = spEnt[i].value * unitScaleToMm(null, spEnt[i].value); break; }
      }
    }

    function profOf(tr, g) {
      if (!tr || tr.min == null) return null;
      var o = { minMm: round(tr.min, 4), defMm: tr.def != null ? round(tr.def, 4) : round(tr.min, 4), maxMm: tr.max != null ? round(tr.max, 4) : round(tr.min, 4) };
      if (g != null) o.minGapMm = round(g, 4);
      return o;
    }

    var base = {
      id: 'jlc-rule:' + String(ruleConf.name),
      name: String(ruleConf.name),
      source: 'eda-jlc-rule',
      minTraceMm: t1.min != null ? round(t1.min, 4) : DEFAULT_PROCESS.minTraceMm,
      standardTraceMm: t1.def != null ? round(t1.def, 4) : DEFAULT_PROCESS.standardTraceMm,
      maxTraceMm: t1.max != null ? round(t1.max, 4) : DEFAULT_PROCESS.maxTraceMm,
      minGapMm: gapMin != null ? round(gapMin, 4) : DEFAULT_PROCESS.minGapMm,
      minDiffGapMm: dpGap != null ? round(dpGap, 4) : DEFAULT_PROCESS.minDiffGapMm,
      minHoleMm: innerMin != null ? round(innerMin, 4) : DEFAULT_PROCESS.minHoleMm,
      defaultHoleMm: innerDef != null ? round(innerDef, 4) : DEFAULT_PROCESS.defaultHoleMm,
      minOuterMm: outerMin != null ? round(outerMin, 4) : DEFAULT_PROCESS.minOuterMm,
      defaultOuterMm: outerDef != null ? round(outerDef, 4) : DEFAULT_PROCESS.defaultOuterMm,
      copperProfiles: {
        '1oz': profOf(t1, gapMin),
        '2oz': profOf(t2, gap2 != null ? gap2 : undefined),
        '0.5oz': profOf(t05, gap05 != null ? gap05 : undefined)
      },
      minDiffTraceMm: dpWidth != null ? round(dpWidth, 4) : null
    };
    return mergeProcess(base, overrides || {});
  }

  function mergeProcess(base, overrides) {
    var out = {};
    Object.keys(DEFAULT_PROCESS).forEach(function (k) { out[k] = DEFAULT_PROCESS[k]; });
    Object.keys(base || {}).forEach(function (k) { if (base[k] !== undefined) out[k] = base[k]; });
    Object.keys(overrides || {}).forEach(function (k) { if (overrides[k] !== undefined && overrides[k] !== null && overrides[k] !== '') out[k] = overrides[k]; });
    out.minTraceMm = num(out.minTraceMm, DEFAULT_PROCESS.minTraceMm);
    out.standardTraceMm = Math.max(out.minTraceMm, num(out.standardTraceMm, out.minTraceMm));
    out.impedanceTolerance = num(out.impedanceTolerance, 0.1);
    return out;
  }

  function applyCopperProfile(process, oz) {
    var p = mergeProcess(process, {});
    var cp = p.copperProfiles && p.copperProfiles[oz + 'oz'];
    if (cp && cp.minMm != null) {
      p.minTraceMm = cp.minMm;
      if (cp.defMm != null) p.standardTraceMm = cp.defMm;
      if (cp.maxMm != null) p.maxTraceMm = cp.maxMm;
      if (cp.minGapMm != null) p.minGapMm = cp.minGapMm;
      p.activeCopperOz = oz;
    } else {
      p.activeCopperOz = oz;
    }
    return p;
  }

  /* ---------- 叠层归一化 ---------- */

  function isMask(layer) {
    var text = String((layer.name || '') + ' ' + (layer.material || ''));
    return /阻焊|solder|mask|丝印|silkscreen|字符|paste/i.test(text);
  }

  function guessStackupScale(rawLayers) {
    var list = Array.isArray(rawLayers) ? rawLayers : (rawLayers && rawLayers.layers) || [];
    var sum = 0, n = 0;
    list.forEach(function (l) { var t = num(l.thickness, 0); if (t > 0) { sum += t; n++; } });
    if (!n) return { scale: MIL_TO_MM, unit: 'mil' };
    if (sum > 200) return { scale: 0.001, unit: 'um' };
    if (sum < 8) return { scale: 1, unit: 'mm' };
    return { scale: MIL_TO_MM, unit: 'mil' };
  }

  function isCopperLayer(layer, copperIds) {
    var id = num(layer.layerId != null ? layer.layerId : layer.id, null);
    if (copperIds && id != null && copperIds.indexOf(id) >= 0) return true;
    if (/copper|铜/i.test(String(layer.material || ''))) return true;
    var kind = String(layer.kind == null ? '' : layer.kind).toLowerCase();
    if (kind === 'copper' || kind.indexOf('copper') >= 0) return true;
    return false;
  }

  function summarizeDielectrics(items, startIndex, dir) {
    var mm = 0, erSum = 0, erWeight = 0;
    for (var i = startIndex + dir; i >= 0 && i < items.length; i += dir) {
      var it = items[i];
      if (it.copper) break;
      if (it.mask) continue;
      if (it.mm > 0) {
        mm += it.mm;
        var er = it.er && it.er > 1 ? it.er : 4.4;
        erSum += er * it.mm;
        erWeight += it.mm;
      }
    }
    return { mm: round(mm, 4), er: erWeight > 0 ? round(erSum / erWeight, 3) : null };
  }

  function buildStackup(rawLayers, options) {
    options = options || {};
    var list = Array.isArray(rawLayers) ? rawLayers : (rawLayers && rawLayers.layers) || [];
    var copperIds = options.copperLayerIds || [];
    var scale = options.scale || guessStackupScale(list).scale;
    var unit = options.unit || guessStackupScale(list).unit;
    var sorted = list.slice().sort(function (a, b) { return num(a.zIndex, 0) - num(b.zIndex, 0); });
    var items = sorted.map(function (l, i) {
      var thickness = num(l.thickness, 0);
      var item = {
        index: i,
        layerId: num(l.layerId != null ? l.layerId : l.id, null),
        name: String(l.layerName || l.name || ('层 ' + (i + 1))),
        material: String(l.material || ''),
        mm: thickness > 0 ? round(thickness * scale, 4) : 0,
        er: num(l.permittivity, null) > 1 ? num(l.permittivity, null) : null,
        loss: num(l.lossTangent, null),
        copper: false, mask: false,
        hAbove: 0, hBelow: 0, erAbove: null, erBelow: null, outer: false
      };
      item.mask = isMask(item) && !isCopperLayer(l, copperIds);
      item.copper = isCopperLayer(l, copperIds) && !item.mask;
      return item;
    });

    if (!items.some(function (x) { return x.copper; })) {
      items.forEach(function (it) { if (it.mm > 0 && it.mm <= 0.1) it.copper = true; });
    }

    items.forEach(function (item, i) {
      if (!item.copper) return;
      var below = summarizeDielectrics(items, i, 1);
      var above = summarizeDielectrics(items, i, -1);
      item.hBelow = below.mm; item.erBelow = below.er;
      item.hAbove = above.mm; item.erAbove = above.er;
      item.outer = i === 0 || i === items.length - 1;
    });

    var coppers = items.filter(function (x) { return x.copper; });
    var totalMm = 0, minDielectricMm = null;
    items.forEach(function (x) {
      totalMm += x.mm;
      if (!x.copper && !x.mask && x.mm > 0) minDielectricMm = minDielectricMm == null ? x.mm : Math.min(minDielectricMm, x.mm);
    });
    var copperOz = 0;
    coppers.forEach(function (c) { copperOz = Math.max(copperOz, c.mm / 0.035); });
    var byId = {};
    coppers.forEach(function (c) { if (c.layerId != null) byId[c.layerId] = c; });

    return {
      unit: unit, scale: scale, items: items, coppers: coppers, byId: byId,
      totalMm: round(totalMm, 3), copperOz: round(copperOz, 2),
      minDielectricMm: minDielectricMm, hasStackup: items.length > 0
    };
  }

  /**
   * 把 EDA 中已激活、但 getStackup() 未列出的内层（如 setTheNumberOfCopperLayers 后 API 叠层未刷新）补进模型。
   * 实测：4.1.128 中 setTheNumberOfCopperLayers(4) 后 Inner1/2 已激活，但 getStackup 只返回 Top/Bottom。
   */
  function attachActiveInnerCopper(model, allLayers, copperCount) {
    if (!model || !Array.isArray(allLayers)) return model;
    var targetCount = num(copperCount, model.coppers.length);
    var extra = allLayers.filter(function (l) {
      var isInner = /^Inner\d+$/.test(String(l.name || '')) || l.type === 'INNER' || (l.type === 'SIGNAL' && l.id >= 15 && l.id <= 45);
      var active = l.layerStatus === 1 || l.layerStatus === undefined || l.layerStatus === true || l.layerStatus === 'ACTIVE' || l.layerStatus === 'Show';
      return isInner && active && !model.byId[l.id];
    });
    if (!extra.length && targetCount <= model.coppers.length) return model;
    var toAdd = extra.slice(0, Math.max(0, targetCount - model.coppers.length));
    var outerCoppers = model.coppers.filter(function (c) { return c.layerId === 1 || c.layerId === 2 || c.outer; });
    var topC = model.byId[1] || model.coppers[0];
    var botC = model.byId[2] || model.coppers[model.coppers.length - 1];
    var baseDie = null;
    model.items.forEach(function (x) { if (!baseDie && !x.copper && !x.mask && x.mm > 0) baseDie = x; });

    // 目标铜层序列：Top、Inner1..InnerN、Bottom
    var copperSeq = [topC].concat(toAdd.map(function (l) {
      return { layerId: l.id, name: l.name + '（已开启内层）', material: 'Copper', mm: 0.035, er: null, loss: null, copper: true, mask: false, hAbove: 0, hBelow: 0, erAbove: null, erBelow: null, outer: false, synthetic: true };
    })).concat(botC && botC !== topC ? [botC] : []);

    var cuTotal = 0;
    copperSeq.forEach(function (c) { cuTotal += c.mm || 0.035; });
    var dieSum = Math.max(0.2, (model.totalMm || 1.6) - cuTotal);
    var gaps = Math.max(1, copperSeq.length - 1);
    var estMm = Math.round((dieSum / gaps) * 1000) / 1000;

    var newItems = [];
    copperSeq.forEach(function (c) { c.hAbove = 0; c.hBelow = 0; c.erAbove = null; c.erBelow = null; });
    copperSeq.forEach(function (c, idx) {
      c.outer = idx === 0 || idx === copperSeq.length - 1;
      newItems.push(c);
      if (idx < copperSeq.length - 1) {
        // 原 Top 下方介质是 EDA 真实给出的（1.5mm 基材），保留原值；内层间介质按余下板厚均摊估算
        var isOriginalTopDie = idx === 0 && baseDie && dieSum <= baseDie.mm + 0.2;
        var d = isOriginalTopDie
          ? { index: newItems.length, layerId: baseDie.layerId, name: baseDie.name, material: baseDie.material, mm: baseDie.mm, er: baseDie.er || 4.5, copper: false, mask: false, estimated: false }
          : { index: newItems.length, layerId: null, name: '介质（按板厚均摊估算）', material: 'FR4(估算)', mm: estMm, er: 4.5, copper: false, mask: false, estimated: true };
        newItems.push(d);
        c.hBelow = d.mm; c.erBelow = d.er;
        copperSeq[idx + 1].hAbove = d.mm; copperSeq[idx + 1].erAbove = d.er;
      }
    });
    model.items = newItems;
    model.coppers = copperSeq;
    model.copperCount = copperSeq.length;
    model.byId = {};
    copperSeq.forEach(function (c) { if (c.layerId != null) model.byId[c.layerId] = c; });
    model.incompleteStackup = true;
    return model;
  }

  function structureOf(copper) {
    if (!copper) return null;
    var hasAbove = copper.hAbove > 0;
    var hasBelow = copper.hBelow > 0;
    if (hasAbove && hasBelow) {
      return {
        type: 'stripline', label: '带状线（上下均有参考面）',
        b: round(copper.hAbove + copper.hBelow, 4),
        er: round(((copper.erAbove || 4.4) * copper.hAbove + (copper.erBelow || 4.4) * copper.hBelow) / (copper.hAbove + copper.hBelow), 3)
      };
    }
    if (hasBelow) return { type: 'microstrip', label: '微带线（下方参考面）', h: copper.hBelow, er: copper.erBelow || 4.4 };
    if (hasAbove) return { type: 'microstrip', label: '微带线（上方参考面）', h: copper.hAbove, er: copper.erAbove || 4.4 };
    return null;
  }

  function resolveCopper(model, layerId) {
    if (!model) return null;
    var id = num(layerId, null);
    if (id != null && model.byId[id]) return model.byId[id];
    var coppers = model.coppers;
    if (!coppers.length) return null;
    if (id === 1) return coppers[0];
    if (id === 2) return coppers[coppers.length - 1];
    // 内层：优先按名字 Inner1 对应第二个铜层
    var innerMatch = coppers.find(function (c) { return new RegExp('Inner' + (num(id, 0) - 14) + '([^0-9]|$)').test(c.name); });
    if (innerMatch) return innerMatch;
    var idx = Math.min(coppers.length - 1, Math.max(0, num(id, 2) - 14));
    if (id >= 15 && coppers.length > 2) return coppers[Math.min(coppers.length - 2, idx)];
    return coppers[Math.min(coppers.length - 1, Math.max(0, num(id, 1) - 1))];
  }

  /* ---------- 单端阻抗公式（IPC-2141A 近似） ---------- */

  function microstripZ0(w, h, t, er) {
    if (!(w > 0) || !(h > 0)) return null;
    var er2 = Math.max(1, num(er, 4.4));
    var z = (87 / Math.sqrt(er2 + 1.41)) * Math.log((5.98 * h) / (0.8 * w + t));
    return z > 0 ? z : null;
  }

  function striplineZ0(w, b, t, er) {
    if (!(w > 0) || !(b > 0)) return null;
    var er2 = Math.max(1, num(er, 4.4));
    var ratio = (4 * b) / (0.67 * Math.PI * w * (0.8 + t / w));
    if (!(ratio > 1)) return null;
    var z = (60 / Math.sqrt(er2)) * Math.log(ratio);
    return z > 0 ? z : null;
  }

  function effErMicrostrip(w, h, er) {
    if (!(w > 0) || !(h > 0)) return null;
    var er2 = Math.max(1, num(er, 4.4));
    return round((er2 + 1) / 2 + ((er2 - 1) / 2) / Math.sqrt(1 + (12 * h) / w), 3);
  }

  function calcSingleZ0(type, w, hOrB, t, er) {
    return type === 'stripline' ? striplineZ0(w, hOrB, t, er) : microstripZ0(w, hOrB, t, er);
  }

  function solveSingleWidth(targetZ0, type, hOrB, t, er) {
    if (!(targetZ0 > 0) || !(hOrB > 0) || !(er > 1)) return null;
    t = t > 0 ? t : 0.035;
    function z(w) { return calcSingleZ0(type, w, hOrB, t, er); }
    var maxW = type === 'stripline' ? (1.9 * hOrB - t) / 0.8 : (5.98 * hOrB - t) / 0.8;
    var lo = 0.01;
    var hi = Math.max(0.05, Math.min(30, maxW * 0.98));
    var zLo = z(lo), zHi = z(hi);
    if (!zLo || !zHi) return null;
    if (zLo < targetZ0 || zHi > targetZ0) return null;
    for (var i = 0; i < 60; i++) {
      var mid = (lo + hi) / 2;
      if (z(mid) > targetZ0) lo = mid; else hi = mid;
    }
    return round((lo + hi) / 2, 4);
  }

  /* ---------- 差分阻抗与线宽/间距联合求解 ---------- */

  /** 奇模耦合近似：微带线 diff = 2*Z0*(1-0.48*exp(-0.96*s/h))，带状线 diff = 2*Z0*(1-0.347*exp(-2.9*s/b)) */
  function diffZ0(type, w, s, hOrB, t, er) {
    var z0 = calcSingleZ0(type, w, hOrB, t, er);
    if (!z0 || !(s >= 0) || !(hOrB > 0)) return null;
    var factor = type === 'stripline' ? (1 - 0.347 * Math.exp(-2.9 * s / hOrB)) : (1 - 0.48 * Math.exp(-0.96 * s / hOrB));
    return round(2 * z0 * factor, 2);
  }

  /** 给定差分目标阻抗与候选间距列表，求 (线宽 w, 间距 s) 组合并按工艺约束过滤、排序 */
  function solveDiffOptions(targetDiffZ0, type, hOrB, t, er, process, opts) {
    opts = opts || {};
    var p = process || DEFAULT_PROCESS;
    var gapsMm = opts.gapsMm || [6, 8, 10, 12, 15, 20, 25].map(function (mil) { return round(mil * MIL_TO_MM, 4); });
    var out = [];
    var tCu = t > 0 ? t : 0.035;
    var maxW = type === 'stripline' ? (1.9 * hOrB - tCu) / 0.8 : (5.98 * hOrB - tCu) / 0.8;
    var hi0 = Math.max(0.05, Math.min(10, maxW * 0.98));
    gapsMm.forEach(function (s) {
      // 二分求该间距下满足目标差分阻抗的线宽（上界受公式有效区间约束）
      var lo = 0.01, hi = hi0;
      function z(w) { return diffZ0(type, w, s, hOrB, tCu, er); }
      var zLo = z(lo), zHi = z(hi);
      if (!zLo || !zHi) return;
      if (zLo < targetDiffZ0 || zHi > targetDiffZ0) return;
      for (var i = 0; i < 50; i++) {
        var mid = (lo + hi) / 2;
        if (z(mid) > targetDiffZ0) lo = mid; else hi = mid;
      }
      var w = (lo + hi) / 2;
      var minS = Math.max(p.minGapMm || 0, p.minDiffGapMm || 0);
      var feasible = w >= p.minTraceMm && s >= minS - 1e-6 && w <= (p.maxTraceMm || 10);
      var standardOk = w >= p.standardTraceMm && s >= minS - 1e-6;
      var score = (feasible ? 0 : 1000) + (standardOk ? 0 : 50) + w * 10 + s * 2;
      out.push({
        wMm: round(w, 4), wMil: round(w / MIL_TO_MM, 1),
        sMm: round(s, 4), sMil: round(s / MIL_TO_MM, 1),
        zDiff: diffZ0(type, w, s, hOrB, t, er),
        feasible: feasible,
        status: !feasible ? 'FAIL' : standardOk ? 'OK' : 'WARN',
        score: score
      });
    });
    out.sort(function (a, b) { return a.score - b.score; });
    return out;
  }

  /* ---------- 叠层模型接口 ---------- */

  function z0For(model, layerId, widthMm) {
    var copper = resolveCopper(model, layerId);
    var st = structureOf(copper);
    if (!st) return { ok: false, reason: '该铜层没有可用参考平面（介质厚度缺失），无法计算阻抗', structure: null };
    var t = copper.mm > 0 ? copper.mm : 0.035;
    var z = calcSingleZ0(st.type, widthMm, st.type === 'stripline' ? st.b : st.h, t, st.er);
    if (!z) return { ok: false, reason: '线宽/介质厚超出公式适用范围', structure: st };
    return {
      ok: true, z0: round(z, 1), structure: st, tMm: round(t, 4),
      effEr: st.type === 'microstrip' ? effErMicrostrip(widthMm, st.h, st.er) : round(st.er, 3),
      layerName: copper.name, layerId: copper.layerId
    };
  }

  function widthForZ0(model, layerId, targetZ0, type) {
    var copper = resolveCopper(model, layerId);
    var st = structureOf(copper);
    if (!st || !(targetZ0 > 0)) return null;
    var t = copper.mm > 0 ? copper.mm : 0.035;
    var wantType = type || st.type;
    var h = wantType === 'stripline' ? st.b : st.h;
    return solveSingleWidth(targetZ0, wantType, h, t, st.er);
  }

  /* ---------- 网络识别 ---------- */

  var SIGNAL_RULES = [
    { re: /(USB3|SSTX|SSRX|SSTXP|SSTRX)/, label: 'USB 3.x 超高速差分', kind: 'diff', diff: 90 },
    { re: /(USB_?(DP|DM)|USB_?(D\+|D-)|(^|[^A-Z0-9])(D\+|D-)|USBDP|USBDM|USB\+|USB-)/, label: 'USB 2.0 高速差分', kind: 'diff', diff: 90 },
    { re: /(CAN_?H|CAN_?L|CANH|CANL)/, label: 'CAN 差分', kind: 'diff', diff: 120 },
    { re: /(RS485|485_?A|485_?B)/, label: 'RS485 差分', kind: 'diff', diff: 120 },
    { re: /(ETH|MDI|TX_?[PN]|RX_?[PN]|RGMII|RJ45)/, label: '以太网 / 高速差分', kind: 'diff', diff: 100 },
    { re: /(LVDS|TMDS|HDMI|MIPI)/, label: 'LVDS / 差分视频', kind: 'diff', diff: 100 },
    { re: /(RF|ANT|WIFI|BLUETOOTH|2G4)/, label: '射频 50Ω', kind: 'single', single: 50 },
    { re: /(CLK|SCK|SCLK|MCLK|PCLK|OSC|HSYNC|VSYNC|XTAL)/, label: '时钟 / 高速单端', kind: 'single', single: 50 },
    { re: /(SDIO|SD_?(CLK|CMD|D[0-3]))/, label: 'SDIO / SD 卡', kind: 'single', single: 50 },
    { re: /(SWCLK|SWDIO|JTAG|TCK|TMS)/, label: '调试接口（无需控阻抗）', kind: 'none' }
  ];

  function classifyNet(name) {
    var raw = String(name == null ? '' : name).trim();
    var n = raw.toUpperCase().replace(/\s+/g, '');
    if (!n) return null;
    // 电源/地网络优先排除：避免 USB+5V、VDD_3V3、12V 等被 USB+/RF 等关键字误判为高速信号
    if (/[+-]?\d+(\.\d+)?V$/.test(n) || /^(VCC|VDD|VSS|GND|PGND|AGND|DGND|3V3|1V8|1V2|5V|12V|24V|VBUS|VREF|AVCC|DVCC)([_-].*)?$/.test(n)) return null;
    for (var i = 0; i < SIGNAL_RULES.length; i++) {
      var rule = SIGNAL_RULES[i];
      if (!rule.re.test(n)) continue;
      if (rule.kind === 'none') return { label: rule.label, kind: 'none', target: null, targetDiff: null, auto: true };
      if (rule.kind === 'diff') return { label: rule.label, kind: 'diff', target: rule.diff / 2, targetDiff: rule.diff, auto: true };
      return { label: rule.label, kind: 'single', target: rule.single, targetDiff: null, auto: true };
    }
    return null;
  }

  /** 把用户自定义目标转成 cls 结构。spec: {kind:'none'|'single'|'diff', value} */
  function overrideClassify(baseCls, spec) {
    if (!spec) return baseCls;
    if (spec.kind === 'none') return { label: '手动指定：不控阻抗', kind: 'none', target: null, targetDiff: null, auto: false };
    if (spec.kind === 'diff') return { label: '手动指定：差分 ' + spec.value + 'Ω', kind: 'diff', target: num(spec.single) || round(num(spec.value) / 2, 1), targetDiff: num(spec.value), auto: false };
    return { label: '手动指定：单端 ' + spec.value + 'Ω', kind: 'single', target: num(spec.value), targetDiff: null, auto: false };
  }

  /* ---------- 工程走线/过孔分析 ---------- */

  function median(list) {
    if (!list.length) return 0;
    var s = list.slice().sort(function (a, b) { return a - b; });
    return s[Math.floor(s.length / 2)];
  }

  function analyze(model, traces, options) {
    options = options || {};
    var process = options.process || DEFAULT_PROCESS;
    var overrides = options.overrides || {};
    var list = Array.isArray(traces) ? traces : [];
    var widthsRaw = list.map(function (t) { return num(t.wRaw, 0); }).filter(function (w) { return w > 0; });
    var unit = options.unit || (median(widthsRaw) > 3 ? 'mil' : 'mm');
    var traceScale = unit === 'mil' ? MIL_TO_MM : 1;

    var map = {};
    list.forEach(function (t) {
      var w = num(t.wRaw, 0);
      if (!(w > 0)) return;
      var layerId = num(t.layerId, 0);
      var net = String(t.net || '');
      var key = net + '|' + layerId + '|' + round(w, 3);
      if (!map[key]) {
        map[key] = { key: key, net: net, layerId: layerId, widthMm: round(w * traceScale, 4), widthMil: round(w * traceScale / MIL_TO_MM, 1), count: 0, x: num(t.x, 0), y: num(t.y, 0) };
      }
      map[key].count++;
    });

    var groups = Object.keys(map).map(function (k) { return map[k]; });
    var minWidthMm = null, maxWidthMm = null;
    var byLayer = {};
    groups.forEach(function (g) {
      minWidthMm = minWidthMm == null ? g.widthMm : Math.min(minWidthMm, g.widthMm);
      maxWidthMm = maxWidthMm == null ? g.widthMm : Math.max(maxWidthMm, g.widthMm);
      var z = z0For(model, g.layerId, g.widthMm);
      var copper = resolveCopper(model, g.layerId);
      var cls = overrideClassify(classifyNet(g.net), overrides[g.net] || overrides['*']);
      g.layerName = copper ? copper.name : ('层 ' + g.layerId);
      g.z = z; g.z0 = z.ok ? z.z0 : null;
      g.structureType = z.structure ? z.structure.type : null;
      g.structureLabel = z.structure ? z.structure.label : (z.reason || '未知结构');
      g.effEr = z.effEr || null;
      g.cls = cls;
      g.target = cls && cls.target ? cls.target : null;
      g.targetDiff = cls && cls.targetDiff ? cls.targetDiff : null;
      g.kind = cls ? cls.kind : 'none';
      g.status = 'INFO'; g.deltaPct = null; g.suggestMm = null; g.suggestMil = null; g.suggestStatus = 'INFO';

      if (cls && cls.target && cls.kind !== 'none') {
        if (!g.z0) {
          g.status = 'FAIL';
        } else {
          var delta = (g.z0 - cls.target) / cls.target;
          g.deltaPct = Math.round(delta * 1000) / 10;
          var tol = process.impedanceTolerance;
          g.status = Math.abs(delta) <= tol ? 'OK' : Math.abs(delta) <= tol * 2 ? 'WARN' : 'FAIL';
        }
        var sug = widthForZ0(model, g.layerId, cls.target, g.structureType);
        if (sug) {
          g.suggestMm = sug; g.suggestMil = round(sug / MIL_TO_MM, 1);
          g.suggestStatus = sug < process.minTraceMm ? 'FAIL' : sug < process.standardTraceMm ? 'WARN' : 'OK';
          g.suggestWRaw = unit === 'mil' ? round(sug / MIL_TO_MM, 2) : sug;
        }
        // 若是差分网络：按差分阻抗（当前线宽 + 参考最小间距 sRef）判状态，并给出差分 (w, s) 方案
        if (cls.kind === 'diff' && cls.targetDiff && g.structureType) {
          var copper2 = resolveCopper(model, g.layerId);
          var t = copper2 && copper2.mm > 0 ? copper2.mm : 0.035;
          var st2 = structureOf(copper2);
          var hOrB = st2.type === 'stripline' ? st2.b : st2.h;
          var sRef = process.minDiffGapMm || 0.1524;
          g.sRefMm = sRef;
          g.zDiff = diffZ0(st2.type, g.widthMm, sRef, hOrB, t, st2.er);
          var opts2 = solveDiffOptions(cls.targetDiff, st2.type, hOrB, t, st2.er, process);
          g.diffOptions = opts2.slice(0, 5);
          g.diffBest = opts2.find(function (o) { return o.feasible; }) || opts2[0] || null;
          if (g.zDiff != null) {
            var dd = (g.zDiff - cls.targetDiff) / cls.targetDiff;
            g.deltaPct = Math.round(dd * 1000) / 10;
            var tolD = process.impedanceTolerance;
            g.status = Math.abs(dd) <= tolD ? 'OK' : Math.abs(dd) <= tolD * 2 ? 'WARN' : 'FAIL';
          } else {
            g.status = 'FAIL';
          }
          if (g.diffBest) {
            g.suggestMm = g.diffBest.wMm;
            g.suggestMil = g.diffBest.wMil;
            g.suggestWRaw = unit === 'mil' ? g.diffBest.wMil : round(g.diffBest.wMm, 4);
            g.suggestSRefMm = g.diffBest.sMm;
            g.suggestSMil = g.diffBest.sMil;
            g.suggestStatus = g.diffBest.status || 'OK';
          }
        }
      }
      if (!byLayer[g.layerId]) byLayer[g.layerId] = { layerId: g.layerId, layerName: g.layerName, min: g.widthMm, max: g.widthMm, count: 0 };
      byLayer[g.layerId].min = Math.min(byLayer[g.layerId].min, g.widthMm);
      byLayer[g.layerId].max = Math.max(byLayer[g.layerId].max, g.widthMm);
      byLayer[g.layerId].count += g.count;
    });

    var rank = { FAIL: 0, WARN: 1, OK: 2, INFO: 3 };
    groups.sort(function (a, b) {
      var d = (rank[a.status] == null ? 9 : rank[a.status]) - (rank[b.status] == null ? 9 : rank[b.status]);
      return d !== 0 ? d : b.widthMm - a.widthMm;
    });

    var controlled = groups.filter(function (g) { return g.kind === 'diff' || g.kind === 'single'; });
    return {
      unit: unit, traceScale: traceScale, groups: groups, controlled: controlled,
      minWidthMm: minWidthMm, maxWidthMm: maxWidthMm,
      byLayer: Object.keys(byLayer).map(function (k) { return byLayer[k]; }),
      traceCount: list.length
    };
  }

  function pickBoardThickness(mm, options) {
    var opts = options || DEFAULT_PROCESS.boardThicknessOptions;
    var best = null, diff = Infinity;
    (opts || []).forEach(function (o) { var d = Math.abs(o - mm); if (d < diff) { diff = d; best = o; } });
    return { nearest: best, diff: round(diff, 3) };
  }

  /* ---------- 板层结构规划 ---------- */

  /**
   * 生成板层结构规划方案：针对目标单端阻抗与差分阻抗，在候选叠层（不同介质厚度）上求线宽/间距，
   * 结合板厂工艺参数判断可行性并排序。
   * @param {object} params {layers, targetSingleZ0, targetDiffZ0, process, boardMm, er, copperOz}
   */
  function planStackups(params) {
    var p = mergeProcess(params && params.process || DEFAULT_PROCESS, (params && params.processOverrides) || {});
    var layers = num(params && params.layers, 4);
    if ([2, 4, 6].indexOf(layers) < 0) layers = 4;
    var targetSingle = num(params && params.targetSingleZ0, 50);
    var targetDiff = num(params && params.targetDiffZ0, 90);
    var copperOz = num(params && params.copperOz, 1);
    var procForCu = applyCopperProfile(p, copperOz);
    var copperMm = round(copperOz * 0.035, 4);
    var targetBoardMm = Math.min(3.0, Math.max(0.5, num(params && params.boardMm, 1.6)));
    var isDefaultBoard = Math.abs(targetBoardMm - 1.6) < 0.01;
    var templates = STACK_TEMPLATES[layers] || [];
    var extraThicknesses = layers > 2 ? [0.12, 0.18, 0.25] : [0.8, 1.2];
    var candidates = templates.map(function (t) {
      var cuMm = t.copperMm || copperMm;
      if (isDefaultBoard) return { name: t.name, boardMm: t.boardMm, diel: t.dielectrics, copperMm: cuMm };
      // 非默认目标板厚：保持表层 PP/介质厚度不变，调整中间芯板厚度使总板厚接近目标板厚
      var diel = t.dielectrics.map(function (d) { return { mm: d.mm, er: d.er, material: d.material }; });
      var curDielSum = diel.reduce(function (s, d) { return s + d.mm; }, 0);
      var wantDielSum = targetBoardMm - cuMm * (diel.length + 1);
      if (diel.length === 1) {
        diel[0].mm = Math.max(0.1, round(wantDielSum, 3));
      } else {
        var coreIdx = [];
        for (var ci = 1; ci < diel.length - 1; ci++) coreIdx.push(ci);
        var addEach = coreIdx.length ? (wantDielSum - curDielSum) / coreIdx.length : 0;
        coreIdx.forEach(function (idx) { diel[idx].mm = Math.max(0.08, round(diel[idx].mm + addEach, 3)); });
      }
      return { name: t.name + '（调至 ' + targetBoardMm + 'mm 板厚）', boardMm: targetBoardMm, diel: diel, copperMm: cuMm };
    });

    // 额外合成一些不同介质厚度的候选，保证不同目标下都有解
    if (layers === 2) {
      var bList = isDefaultBoard ? [1.2, 1.0] : [targetBoardMm];
      bList.forEach(function (b) {
        if (!candidates.some(function (c) { return Math.abs(c.boardMm - b) < 0.01 && isDefaultBoard; })) {
          if (!isDefaultBoard && candidates.some(function (c) { return Math.abs(c.boardMm - b) < 0.01 && c.diel[0].mm === round(b - 2 * copperMm, 3); })) return;
          candidates.push({ name: '2 层 ' + b + 'mm（芯板调厚）', boardMm: b, copperMm: copperMm, diel: [{ mm: round(b - 2 * copperMm, 3), er: num(params && params.er, 4.5), material: 'FR4 芯板' }] });
        }
      });
    } else {
      var innerN = layers - 1;
      extraThicknesses.forEach(function (h) {
        var rest = isDefaultBoard
          ? round((1.6 - 6 * copperMm - 2 * h) / Math.max(1, innerN - 1), 3)
          : round((targetBoardMm - (innerN + 1) * copperMm - 2 * h) / Math.max(1, innerN - 1), 3);
        if (rest < 0.1) rest = 0.1;
        var diels = [];
        for (var i = 0; i < innerN; i++) {
          var isOuterGap = i === 0 || i === innerN - 1;
          diels.push({ mm: isOuterGap ? h : rest, er: isOuterGap ? 4.2 : num(params && params.er, 4.5), material: isOuterGap ? 'PP' : 'FR4 芯板' });
        }
        candidates.push({ name: isDefaultBoard ? (layers + ' 层（表层介质 ' + h + 'mm）') : (layers + ' 层 ' + targetBoardMm + 'mm（表层介质 ' + h + 'mm）'), boardMm: isDefaultBoard ? 1.6 : targetBoardMm, copperMm: copperMm, diel: diels });
      });
    }

    var out = candidates.map(function (c) {
      var erOuter = c.diel[0].er;
      var hOuter = c.diel[0].mm;
      var hInnerB = (c.diel[0].mm + (c.diel[1] ? c.diel[1].mm : 0));
      var singleW = solveSingleWidth(targetSingle, 'microstrip', hOuter, c.copperMm, erOuter);
      var diffList = solveDiffOptions(targetDiff, 'microstrip', hOuter, c.copperMm, erOuter, procForCu);
      var diffBest = diffList.find(function (o) { return o.feasible; }) || diffList[0] || null;
      var sSingle = !singleW ? 'FAIL' : singleW < procForCu.minTraceMm ? 'FAIL' : singleW < procForCu.standardTraceMm ? 'WARN' : 'OK';
      var dStatus = !diffBest ? 'FAIL' : diffBest.status;
      var worst = (sSingle === 'FAIL' || dStatus === 'FAIL') ? 'FAIL' : (sSingle === 'WARN' || dStatus === 'WARN') ? 'WARN' : 'OK';
      var hInnerMin = Math.min.apply(null, c.diel.map(function (d) { return d.mm; }));
      if (hInnerMin < procForCu.minDielectricMm) worst = worst === 'FAIL' ? 'FAIL' : 'WARN';
      if (singleW && singleW > 1.2 && worst === 'OK') worst = 'WARN';

      var stackLines = [];
      var roles = stackRoleNames(layers);
      stackLines.push({ layer: roles[0], mm: c.copperMm, er: null, kind: 'copper' });
      for (var j = 0; j < c.diel.length; j++) {
        stackLines.push({ layer: c.diel[j].material || '介质', mm: c.diel[j].mm, er: c.diel[j].er, kind: 'dielectric' });
        if (roles[j + 1]) stackLines.push({ layer: roles[j + 1], mm: c.copperMm, er: null, kind: 'copper' });
      }
      var totalCu = c.copperMm * (c.diel.length + 1);
      var totalMm = round(c.diel.reduce(function (s, d) { return s + d.mm; }, 0) + totalCu, 3);

      var pros = [], cons = [];
      if (singleW && singleW >= 0.1 && singleW <= 1.2) pros.push('50Ω 类单端线宽 ' + round(singleW / MIL_TO_MM, 1) + ' mil 常规好布');
      else if (singleW) cons.push('单端目标线宽 ' + round(singleW / MIL_TO_MM, 1) + ' mil 偏宽/偏细');
      if (diffBest && diffBest.feasible) pros.push('差分 ' + targetDiff + 'Ω 可用 w=' + diffBest.wMil + 'mil / s=' + diffBest.sMil + 'mil');
      else cons.push('差分目标在该介质厚度下不易同时满足工艺与阻抗');
      if (sSingle === 'WARN') cons.push('单端线宽低于标准档（' + procForCu.standardTraceMm + 'mm），属细线加价工艺');
      if (layers === 2 && (singleW || 0) > 1.0) cons.push('2 层介质厚，控阻抗线宽过大，高密度板不适用');

      var rank = { OK: 0, WARN: 10, FAIL: 100 }[worst];
      var score = rank + (singleW ? singleW * 5 : 50) + Math.abs(totalMm - num(params && params.boardMm, 1.6)) * 5;
      return {
        name: c.name, layers: layers, type: 'microstrip', hMm: round(hOuter, 3), er: erOuter, totalMm: totalMm,
        copperMm: c.copperMm, copperOz: copperOz,
        singleW: singleW ? { mm: singleW, mil: round(singleW / MIL_TO_MM, 1), status: sSingle } : { mm: null, mil: null, status: 'FAIL' },
        diff: diffBest ? { wMm: diffBest.wMm, wMil: diffBest.wMil, sMm: diffBest.sMm, sMil: diffBest.sMil, status: dStatus } : { status: 'FAIL' },
        status: worst, score: score, pros: pros, cons: cons, stack: stackLines,
        processNote: procForCu.name + '（铜厚 ' + copperOz + 'oz 线宽下限 ' + procForCu.minTraceMm + 'mm）'
      };
    });
    out.sort(function (a, b) { return a.score - b.score; });
    return out;
  }

  /* ---------- 2 / 4 / 6 层横向对比（纯本地计算，无需大模型） ---------- */

  function routabilityLabel(pl) {
    if (!pl || !pl.singleW || !pl.singleW.mm) return '阻抗无解';
    var w = pl.singleW.mm;
    if (pl.singleW.status === 'FAIL') return w > 1.0 ? '线宽过宽难布' : '低于工艺下限';
    if (w > 0.8) return '线宽偏宽';
    if (pl.status === 'WARN' || pl.singleW.status === 'WARN') return '细线档可布';
    return '常规好布';
  }

  /**
   * 把 2/4/6 层（各层不同 PP/介质厚度代表方案）按同一目标阻抗与工艺档并排对比。
   * @returns {{rows:Array, bestByLayers:object, recommendation:{suggestedLayers:number|null, summary:string}, targetSingle:number, targetDiff:number}}
   */
  function compareStackupOptions(params) {
    params = params || {};
    var ts = num(params.targetSingleZ0, 50);
    var td = num(params.targetDiffZ0, 90);
    var bestByLayers = {};
    var rows = [];
    [2, 4, 6].forEach(function (n) {
      var list = planStackups({
        layers: n, targetSingleZ0: ts, targetDiffZ0: td,
        process: params.process || DEFAULT_PROCESS, boardMm: num(params.boardMm, 1.6), copperOz: num(params.copperOz, 1)
      });
      var best = list[0] || null;
      bestByLayers[n] = best;
      if (!best) return;
      var picks = [{ pl: best, tag: '该层最优' }];
      var seenH = [best.hMm];
      for (var i = 1; i < list.length && picks.length < 3; i++) {
        var cand = list[i];
        if (!seenH.some(function (h) { return Math.abs(h - cand.hMm) < 0.005; })) {
          seenH.push(cand.hMm);
          picks.push({ pl: cand, tag: cand.hMm < best.hMm ? '更薄表层介质' : '更厚表层介质' });
        }
      }
      picks.forEach(function (pk) {
        rows.push({
          layers: n, tag: pk.tag, isBest: pk.tag === '该层最优',
          name: pk.pl.name, hMm: pk.pl.hMm, er: pk.pl.er, totalMm: pk.pl.totalMm,
          singleMm: pk.pl.singleW.mm, singleMil: pk.pl.singleW.mil, singleStatus: pk.pl.singleW.status,
          diffWMil: pk.pl.diff.wMil || null, diffSMil: pk.pl.diff.sMil || null, diffStatus: pk.pl.diff.status,
          status: pk.pl.status, routeLabel: routabilityLabel(pk.pl),
          pros: pk.pl.pros, cons: pk.pl.cons
        });
      });
    });

    var b2 = bestByLayers[2], b4 = bestByLayers[4], b6 = bestByLayers[6];
    var b2Easy = !!(b2 && b2.status === 'OK' && b2.singleW.mm && b2.singleW.mm <= 0.6);
    var b4Ok = !!(b4 && b4.status === 'OK');
    var b4NotFail = !!(b4 && b4.status !== 'FAIL');
    var b6NotFail = !!(b6 && b6.status !== 'FAIL');
    var summary = '', suggested = null;
    function milTxt(pl) { return pl && pl.singleW.mil ? pl.singleW.mil + ' mil（' + pl.singleW.mm + ' mm）' : '无解'; }

    if (!b2OkEnough(b2) && b4NotFail) {
      suggested = 4;
      summary = '2 层控 ' + ts + 'Ω 需线宽约 ' + milTxt(b2) + '（介质厚导致线宽偏宽或低于细线标准档，BGA/密脚器件周边难布）；' +
        '4 层「' + (b4 && b4.name) + '」单端 ' + milTxt(b4) + '、差分 ' + (b4 && b4.diff.wMil ? b4.diff.wMil + '/' + b4.diff.sMil + ' mil' : '无解') +
        ' 即可满足目标。结论：4 层已够用，不用为了阻抗单独上 6 层（6 层只在需要更多地平面/电源分割或布线密度确实不够时再考虑，打样费更高）。';
    } else if (b2Easy) {
      suggested = 2;
      summary = '当前目标与板厚下，2 层薄板方案也能用标准工艺做到 ' + milTxt(b2) + '。普通低速、对成本敏感的板子选 2 层最省；' +
        '若板上有 USB/以太网等高速差分且需要完整参考地平面，建议直接上 4 层（单端 ' + milTxt(b4) + '），6 层一般没必要。';
    } else if (!b4NotFail && b6NotFail) {
      suggested = 6;
      summary = '2 层与 4 层候选在当前目标阻抗（' + ts + 'Ω/' + td + 'Ω）与工艺档下都难以同时达标；' +
        '6 层有可行方案（如「' + b6.name + '」，单端 ' + milTxt(b6) + '）。可评估 6 层，或改用更薄 PP 定制叠层 / 调整目标阻抗与线宽公差后再比较。';
    } else if (b2OkEnough(b2) && !b4Ok && b4NotFail) {
      suggested = 4;
      summary = '2 层虽可勉强满足但线宽/间距裕量偏小；4 层「' + (b4 && b4.name) + '」介质更薄、参考地更完整，单端 ' + milTxt(b4) + '。综合可布性与抗干扰建议优先 4 层，6 层非必需。';
    } else {
      summary = '当前工艺档与目标阻抗下 2/4/6 层标准候选均未全部落入标准档，建议先检查：①阻抗目标是否偏离板厂常规（单端常用 50Ω）②铜厚档是否选对 ③板厂最小线宽/间距微调是否过严，或在下方微调工艺参数后重算。';
    }

    return {
      rows: rows, bestByLayers: bestByLayers, targetSingle: ts, targetDiff: td,
      recommendation: { suggestedLayers: suggested, summary: summary }
    };
  }

  function b2OkEnough(pl) {
    return !!(pl && pl.status === 'OK' && pl.singleW.mm && pl.singleW.mm <= 0.6);
  }

  /* ---------- 一键生成 EDA 设计规则（导线 Track + 差分 Differential Pair） ---------- */

  function mmTag(mm) { return String(mm).replace('.', 'p'); }

  /**
   * 根据建议线宽分组生成规则计划（纯函数，不访问 EDA）。
   * 相同建议线宽合并成一条导线规则，避免规则表爆炸；差分额外生成 w/s 差分规则，并把正负网络导线宽度一并绑定到 Track 规则保证立即生效。
   */
  function planRuleGeneration(groups, process) {
    var p = process || DEFAULT_PROCESS;
    var tol = p.impedanceTolerance > 0 ? p.impedanceTolerance : 0.1;
    var trackMap = {}, diffMap = {};
    var list = Array.isArray(groups) ? groups : [];

    list.forEach(function (g) {
      if (!g || !g.net || !(g.suggestMm > 0)) return;
      var wMm = round(g.suggestMm, 3);
      var tKey = 'Plan_W_' + mmTag(wMm) + 'mm';
      if (!trackMap[tKey]) {
        var minMm = round(Math.max(0.03, wMm * (1 - tol)), 4);
        var maxMm = round(Math.max(wMm, wMm * (1 + tol)), 4);
        trackMap[tKey] = { key: tKey, kind: 'track', wMm: wMm, minMm: Math.min(minMm, wMm), defMm: wMm, maxMm: Math.max(maxMm, wMm), nets: [] };
      }
      if (trackMap[tKey].nets.indexOf(g.net) < 0) trackMap[tKey].nets.push(g.net);

      if (g.kind === 'diff' && g.diffBest && g.diffBest.wMm > 0) {
        var dw = round(g.diffBest.wMm, 3), ds = round(g.diffBest.sMm, 4);
        var zDiff = g.targetDiff || 90;
        var dKey = 'Plan_Diff_' + zDiff + 'R_' + mmTag(dw);
        if (!diffMap[dKey]) {
          var sMin = round(Math.max(0.05, ds * (1 - tol)), 4);
          var dwMin = round(Math.max(0.03, dw * (1 - tol)), 4);
          var dwMax = round(Math.max(dw, dw * (1 + tol)), 4);
          diffMap[dKey] = {
            key: dKey, kind: 'diff', zDiff: zDiff, wMm: dw, sMm: ds,
            wMinMm: Math.min(dwMin, dw), wDefMm: dw, wMaxMm: Math.max(dwMax, dw),
            sMinMm: Math.min(sMin, ds), sDefMm: ds, nets: []
          };
        }
        if (diffMap[dKey].nets.indexOf(g.net) < 0) diffMap[dKey].nets.push(g.net);
      }
    });

    function byName(a, b) { return a.key < b.key ? -1 : a.key > b.key ? 1 : 0; }
    var tracks = Object.keys(trackMap).map(function (k) { return trackMap[k]; }).sort(byName);
    var diffs = Object.keys(diffMap).map(function (k) { return diffMap[k]; }).sort(byName);
    var netToTrack = {};
    tracks.forEach(function (t) { t.nets.forEach(function (n) { netToTrack[n] = t.key; }); });
    return { tracks: tracks, diffs: diffs, netToTrack: netToTrack, tolerance: tol };
  }

  /**
   * 把规则计划写入 EDA getCurrentRuleConfiguration().config 与 getNetRules() 的深拷贝（纯函数）。
   * 保持现有默认规则 isSetDefault 不变，新增规则一律 isSetDefault=false（满足 EDA setDesignRulers 唯一默认校验）。
   * 单位跟随 getCurrentRuleConfiguration() 当前 unit（通常为 mil 或 mm），确保写回后原单位读回一致。
   */
  function buildEdaRulePayload(currentConfig, currentNetRules, plan, opts) {
    opts = opts || {};
    var cfg = JSON.parse(JSON.stringify(currentConfig));
    var nr = JSON.parse(JSON.stringify(Array.isArray(currentNetRules) ? currentNetRules : []));
    var trackPhys = cfg.Physics && cfg.Physics.Track ? cfg.Physics.Track : {};
    var tKeys = Object.keys(trackPhys);
    var tplKey = trackPhys.copperThickness1oz ? 'copperThickness1oz' : tKeys[0];
    var tpl = tplKey ? trackPhys[tplKey] : null;
    var trackUnit = (tpl && tpl.unit) || 'mm';
    function toU(mmVal) {
      if (trackUnit === 'mm') return round(mmVal, 4);
      if (trackUnit === 'mil') return round(mmVal / MIL_TO_MM, 4);
      if (trackUnit === 'inch') return round(mmVal / 25.4, 4);
      return round(mmVal, 4);
    }
    var tplData = (tpl && tpl.form && tpl.form.data) || {};
    var layerKeys = Object.keys(tplData);
    if (!layerKeys.length) layerKeys = ['1', '2'];
    var tplStatus = (tpl && tpl.form && tpl.form.status != null) ? tpl.form.status : 1;
    var expectedTrackDefaults = {};
    var trackDefaultByKey = {};

    (plan.tracks || []).forEach(function (t) {
      var existed = trackPhys[t.key];
      var data = {};
      layerKeys.forEach(function (lk) {
        data[lk] = { minValue: toU(t.minMm), defaultValue: toU(t.defMm), maxValue: toU(t.maxMm) };
      });
      trackPhys[t.key] = {
        editName: t.key, unit: trackUnit,
        isSetDefault: existed ? !!existed.isSetDefault : false,
        form: { status: tplStatus, data: data }
      };
      expectedTrackDefaults[t.key] = toU(t.defMm);
      trackDefaultByKey[t.key] = t;
    });

    // 差分规则
    if (!cfg.Physics['Differential Pair']) cfg.Physics['Differential Pair'] = {};
    var diffPhys = cfg.Physics['Differential Pair'];
    var dKeys = Object.keys(diffPhys);
    var defDiffKey = dKeys.find(function (k) { return diffPhys[k] && diffPhys[k].isSetDefault; }) || dKeys[0];
    var dtpl = defDiffKey ? diffPhys[defDiffKey] : null;
    var dtplForm = (dtpl && dtpl.form) || {};
    var dLayerKeys = Object.keys((dtplForm.strokeWidthTables && dtplForm.strokeWidthTables.data) || {});
    if (!dLayerKeys.length) dLayerKeys = layerKeys.slice();

    (plan.diffs || []).forEach(function (d) {
      var existed = diffPhys[d.key];
      var swData = {}, spData = {};
      dLayerKeys.forEach(function (lk) {
        swData[lk] = { minValue: toU(d.wMinMm), defaultValue: toU(d.wDefMm), maxValue: toU(d.wMaxMm) };
        spData[lk] = { minValue: toU(d.sMinMm), defaultValue: toU(d.sDefMm), maxValue: null };
      });
      var form = JSON.parse(JSON.stringify(dtplForm));
      delete form.strokeWidthDefault; delete form.strokeWidthMin; delete form.strokeWidthMax;
      delete form.differentailPairSpacingDefault; delete form.differentailPairSpacingMin;
      form.strokeWidthTables = { status: 1, data: swData };
      form.diffPairSpacingTables = { status: 1, data: spData };
      diffPhys[d.key] = {
        editName: d.key, unit: dtpl && dtpl.unit ? dtpl.unit : trackUnit,
        isSetDefault: existed ? !!existed.isSetDefault : false,
        form: form
      };
    });

    var updatedDefaultDiffKey = null;
    if (opts.updateDefaultDiff && (plan.diffs || []).length && defDiffKey) {
      var d0 = plan.diffs[0];
      var defForm = diffPhys[defDiffKey].form;
      if (defForm.strokeWidthTables && defForm.strokeWidthTables.data) {
        Object.keys(defForm.strokeWidthTables.data).forEach(function (lk) {
          defForm.strokeWidthTables.data[lk] = { minValue: toU(d0.wMinMm), defaultValue: toU(d0.wDefMm), maxValue: toU(d0.wMaxMm) };
        });
      }
      if (defForm.diffPairSpacingTables && defForm.diffPairSpacingTables.data) {
        Object.keys(defForm.diffPairSpacingTables.data).forEach(function (lk) {
          defForm.diffPairSpacingTables.data[lk] = { minValue: toU(d0.sMinMm), defaultValue: toU(d0.sDefMm), maxValue: null };
        });
      }
      updatedDefaultDiffKey = defDiffKey;
    }

    // 绑定网络到导线规则：同时处理顶层 net 行与 netClass/equalLengthGroup 的 sub 行
    var netToTrack = plan.netToTrack || {};
    var expectedBindings = {};
    function applyRow(row) {
      if (row && row.name && netToTrack[row.name]) {
        row.Track = netToTrack[row.name];
        expectedBindings[row.name] = row.Track;
      }
      if (row && Array.isArray(row.sub)) row.sub.forEach(applyRow);
    }
    nr.forEach(applyRow);
    var missingNets = Object.keys(netToTrack).filter(function (n) { return !expectedBindings[n]; });

    return {
      config: cfg, netRules: nr,
      trackUnit: trackUnit, expectedTrackDefaults: expectedTrackDefaults,
      expectedBindings: expectedBindings, missingNets: missingNets,
      updatedDefaultDiffKey: updatedDefaultDiffKey
    };
  }

  /* ---------- 工艺对账 ---------- */

  function processChecks(model, analysis, vias, scale, process) {
    var p = mergeProcess(process || DEFAULT_PROCESS, {});
    var checks = [];
    function add(id, title, group, status, value, limit, detail, evidence) {
      checks.push({ id: id, title: title, group: group, status: status, value: value, limit: limit, detail: detail, evidence: evidence || null });
    }

    var layers = model ? model.coppers.length : 0;
    add('P01', '铜层数量', '叠层', layers >= 2 ? 'OK' : 'WARN', layers + ' 层', '常见 2 / 4 / 6 层', '按已激活铜层（含内层）统计', { kind: 'stackup' });

    var total = model ? model.totalMm : 0;
    var bt = pickBoardThickness(total, p.boardThicknessOptions);
    add('P02', '成品板厚', '叠层', bt.diff <= 0.08 ? 'OK' : 'WARN', total + ' mm', '最近档位 ' + bt.nearest + ' mm', '叠层合计 ' + total + ' mm' + (model && model.incompleteStackup ? '（含未刷新内层，估算偏差需注意）' : ''), { kind: 'stackup' });

    var oz = model ? model.copperOz : 0;
    add('P03', '铜厚', '叠层', oz > 2.2 ? 'WARN' : 'OK', oz + ' oz', p.copperOzOptions.join(' / ') + ' oz', '当前工艺表生效铜厚档：' + (p.activeCopperOz || oz) + 'oz', { kind: 'stackup' });

    if (analysis && analysis.minWidthMm != null) {
      var w = analysis.minWidthMm;
      var st = w < p.minTraceMm - 1e-6 ? 'FAIL' : w < p.standardTraceMm - 1e-6 ? 'WARN' : 'OK';
      var worst = analysis.groups.slice().sort(function (a, b) { return a.widthMm - b.widthMm; })[0];
      add('P04', '最小走线线宽', '走线', st,
        round(w, 3) + ' mm (' + round(w / MIL_TO_MM, 1) + ' mil)',
        '≥ ' + p.standardTraceMm + ' mm 常规 / ≥ ' + p.minTraceMm + ' mm 工艺下限',
        st === 'OK' ? '全部走线在线宽标准档内' : st === 'WARN' ? '有走线低于常规线宽但高于板厂下限（细线工艺）' : '有走线低于板厂最小线宽 ' + p.minTraceMm + ' mm',
        worst ? { kind: 'trace', net: worst.net, layerId: worst.layerId, x: worst.x, y: worst.y } : null);
    }

    var viasList = Array.isArray(vias) ? vias : [];
    var minHole = null, minRing = null, worstHole = null, worstRing = null, minViaGap = null, worstGap = null;
    var vs = [];
    viasList.forEach(function (v) {
      var hole = num(v.holeDiameter, 0) * scale, outer = num(v.diameter, 0) * scale;
      if (!(hole > 0) || !(outer > 0)) return;
      var ring = (outer - hole) / 2;
      var it = { hole: round(hole, 3), outer: round(outer, 3), ring: round(ring, 3), x: num(v.x, 0), y: num(v.y, 0), net: String(v.net || '') };
      vs.push(it);
      if (minHole == null || hole < minHole) { minHole = hole; worstHole = it; }
      if (minRing == null || ring < minRing) { minRing = ring; worstRing = it; }
    });
    for (var i = 0; i < vs.length; i++) {
      for (var j = i + 1; j < vs.length; j++) {
        var a = vs[i], b = vs[j];
        var d = Math.sqrt(Math.pow(a.x - b.x, 2) + Math.pow(a.y - b.y, 2)) * scale - (a.outer + b.outer) / 2;
        if (minViaGap == null || d < minViaGap) { minViaGap = d; worstGap = a; }
      }
    }

    if (minHole != null) {
      var ringMin = num(p.minOuterMm, 0.5) - num(p.minHoleMm, 0.3);
      var hs = minHole >= p.minHoleMm - 0.0005 ? 'OK' : 'FAIL';
      add('P05', '最小过孔孔径', '过孔', hs, round(minHole, 3) + ' mm', '≥ ' + p.minHoleMm + ' mm（' + p.name + '）', '共 ' + vs.length + ' 个过孔', worstHole ? { kind: 'point', x: worstHole.x, y: worstHole.y, net: worstHole.net } : null);
      add('P06', '过孔单边孔环', '过孔', minRing >= p.recommendAnnularMm ? 'OK' : minRing >= p.minAnnularMm ? 'WARN' : 'FAIL', round(minRing, 3) + ' mm', '≥ ' + p.recommendAnnularMm + ' mm 建议', '外径下限 ' + p.minOuterMm + ' mm、孔径下限 ' + p.minHoleMm + ' mm', worstRing ? { kind: 'point', x: worstRing.x, y: worstRing.y, net: worstRing.net } : null);
      if (minViaGap != null) {
        add('P10', '过孔边缘最小间距', '过孔', minViaGap >= p.minViaGapMm ? 'OK' : 'WARN', round(minViaGap, 3) + ' mm', '≥ ' + p.minViaGapMm + ' mm（参考）', '过孔边缘相切或过近会影响钻孔与阻焊', worstGap ? { kind: 'point', x: worstGap.x, y: worstGap.y, net: worstGap.net } : null);
      }
    }

    var minD = model ? model.minDielectricMm : null;
    if (minD != null) {
      add('P07', '最小介质厚度', '叠层', minD >= p.minDielectricMm ? 'OK' : 'WARN', minD + ' mm', '≥ ' + p.minDielectricMm + ' mm', '介质过薄会影响耐压与阻抗一致性', { kind: 'stackup' });
    }

    var controlled = analysis ? analysis.controlled : [];
    if (controlled.length) {
      var noPlane = controlled.filter(function (g) { return !g.z0; });
      add('P08', '阻抗参考平面', '阻抗', noPlane.length ? 'FAIL' : 'OK',
        noPlane.length ? noPlane.length + ' 条无可用参考平面' : '全部 ' + controlled.length + ' 条有参考平面',
        '控阻抗网络须有连续参考平面',
        noPlane.length ? '参考平面缺失（或叠层介质未读到）：' + noPlane.slice(0, 4).map(function (g) { return g.net || '(无名)'; }).join('、') : '可按建议线宽进行阻抗规划',
        noPlane.length ? { kind: 'trace', net: noPlane[0].net, layerId: noPlane[0].layerId, x: noPlane[0].x, y: noPlane[0].y } : null);
      var tooThin = controlled.filter(function (g) { return g.suggestMm && g.suggestMm < p.minTraceMm; });
      add('P09', '建议线宽工艺可实现性', '阻抗', tooThin.length ? 'FAIL' : 'OK',
        tooThin.length ? tooThin.length + ' 条建议线宽低于工艺下限' : '建议线宽均可加工',
        '建议线宽 ≥ ' + p.minTraceMm + ' mm',
        tooThin.length ? tooThin.slice(0, 3).map(function (g) { return g.net + ' 需 ' + g.suggestMm + 'mm'; }).join('、') + '：需换薄介质叠层或降低目标阻抗' : '按目标阻抗反算的线宽满足当前工艺下限',
        tooThin.length ? { kind: 'trace', net: tooThin[0].net, layerId: tooThin[0].layerId, x: tooThin[0].x, y: tooThin[0].y } : null);
    }

    var fail = checks.filter(function (c) { return c.status === 'FAIL'; }).length;
    var warn = checks.filter(function (c) { return c.status === 'WARN'; }).length;
    return {
      checks: checks, fail: fail, warn: warn,
      status: fail ? 'FAIL' : warn ? 'WARN' : 'OK',
      profileUsed: p.name, boardThickness: bt
    };
  }

  /* ---------- 铺铜与参考平面完整性检查（只读分析，不改板、不重复 EDA 的 DRC） ---------- */

  // 判断是否为地类网络名（GND / AGND / DGND / PGND / VSS / 0V / EARTH 等）
  function isGroundNet(name) {
    var s = String(name || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!s) return false;
    if (s === '0V' || s === 'GND' || s === 'VSS') return true;
    if (s.indexOf('GND') >= 0 && s.length <= 12) return true;
    if (/^VSS/.test(s) && s.length <= 8) return true;
    if (/^EARTH/.test(s) || /^CHASSIS/.test(s)) return true;
    return false;
  }

  // 覆铜填充方式：实心 solid / 网格 hatch / 未知
  function pourFillKind(pour) {
    var m = String((pour && pour.pourFillMethod) || '').toLowerCase();
    if (!m) return 'unknown';
    if (m.indexOf('hatch') >= 0 || m.indexOf('grid') >= 0 || m.indexOf('mesh') >= 0) return 'hatch';
    if (m.indexOf('solid') >= 0) return 'solid';
    return 'other';
  }

  /* 板子铺地质量与阻抗参考平面检查。
     只回答「控阻抗线下面有没有连续的地」，不重复嘉立创 DRC 的间距/短路/未连接等电气检查。
     input: {
       pours: [{net, layer, pourName, pourFillMethod, pourPriority, preserveSilos, lineWidth}],
       traces: [{net, layer, lineWidth}],
       copperLayers: [1,2], layerNames: {1:'Top Layer'},
       controlledNets: ['USB_DP', ...],   // 需要控阻抗的网络
       drc: { realTime: bool, state, totalCount },
       process: {...}
     } */
  function boardAudit(input) {
    var inp = input || {};
    var pours = Array.isArray(inp.pours) ? inp.pours : [];
    var traces = Array.isArray(inp.traces) ? inp.traces : [];
    var copperLayers = Array.isArray(inp.copperLayers) && inp.copperLayers.length ? inp.copperLayers.slice() : [1, 2];
    var controlled = Array.isArray(inp.controlledNets) ? inp.controlledNets : [];
    var drc = inp.drc || null;
    var p = mergeProcess(inp.process || DEFAULT_PROCESS, {});

    var layerName = {};
    if (inp.layerNames && typeof inp.layerNames === 'object') {
      Object.keys(inp.layerNames).forEach(function (k) { layerName[Number(k)] = inp.layerNames[k]; });
    }
    function lname(l) { return layerName[l] || ('第 ' + l + ' 层'); }

    var items = [];
    function add(id, title, level, category, detail, impact, evidence) {
      items.push({ id: id, title: title, level: level, category: category, detail: detail, impact: impact || '', evidence: evidence || null });
    }

    // 1) 汇总每层覆铜与地网络
    var pourByLayer = {};
    var groundNets = {};
    pours.forEach(function (q) {
      var layer = Number(q.layer) || 0;
      if (!pourByLayer[layer]) pourByLayer[layer] = [];
      pourByLayer[layer].push(q);
      var net = String(q.net || '');
      if (!isGroundNet(net)) return;
      if (!groundNets[net]) groundNets[net] = { net: net, layers: {}, kinds: {}, silos: 0, count: 0 };
      var g = groundNets[net];
      g.layers[layer] = (g.layers[layer] || 0) + 1;
      g.kinds[pourFillKind(q)] = true;
      if (q.preserveSilos) g.silos++;
      g.count++;
    });
    var groundNetNames = Object.keys(groundNets);
    var layerHasGround = {};
    copperLayers.forEach(function (l) { layerHasGround[l] = false; });
    groundNetNames.forEach(function (n) {
      Object.keys(groundNets[n].layers).forEach(function (l) { layerHasGround[Number(l)] = true; });
    });

    // 2) 控阻抗走线分布
    var ctrlSet = {};
    controlled.forEach(function (n) { ctrlSet[String(n)] = true; });
    var ctrlLayers = {};
    var ctrlNetLayers = {};
    traces.forEach(function (t) {
      var net = String(t.net || '');
      if (!ctrlSet[net]) return;
      var layer = Number(t.layer) || 0;
      ctrlLayers[layer] = (ctrlLayers[layer] || 0) + 1;
      if (!ctrlNetLayers[net]) ctrlNetLayers[net] = {};
      ctrlNetLayers[net][layer] = (ctrlNetLayers[net][layer] || 0) + 1;
    });
    var ctrlLayerKeys = Object.keys(ctrlLayers).map(Number).sort(function (a, b) { return a - b; });

    // G01：控阻抗层是否有参考平面
    var missingGroundLayers = ctrlLayerKeys.filter(function (l) { return !layerHasGround[l]; });
    if (ctrlLayerKeys.length && missingGroundLayers.length) {
      add('G01', '控阻抗层缺少地覆铜（没有参考平面）', 'FAIL', '参考平面',
        missingGroundLayers.map(lname).join('、') + ' 上有控阻抗走线，但这些铜层没有任何地网络覆铜',
        '控阻抗线没有连续参考平面 → 阻抗失控、回流路径断裂、信号反射和 EMI 明显变差。嘉立创 DRC 只查线间距，不查「这根线底下有没有地」。',
        { kind: 'layer', layer: missingGroundLayers[0] });
    } else if (ctrlLayerKeys.length) {
      add('G01', '控阻抗层都有地覆铜可作参考平面', 'OK', '参考平面',
        ctrlLayerKeys.map(lname).join('、') + ' 上均有地网络覆铜', '可按建议线宽继续做阻抗控制');
    } else {
      add('G01', '未识别到控阻抗走线', 'WARN', '参考平面',
        '当前没有识别出需要控阻抗的网络，本项跳过',
        '如需检查参考平面，请先在「线宽规划」里给网络设目标阻抗');
    }

    // G02：地网络是否分裂
    if (groundNetNames.length > 1) {
      var firstGroundLayer = null;
      groundNetNames.forEach(function (n) {
        if (firstGroundLayer != null) return;
        var ks = Object.keys(groundNets[n].layers);
        if (ks.length) firstGroundLayer = Number(ks[0]);
      });
      add('G02', '存在多个独立地网络分别铺铜', 'WARN', '地完整性',
        '检测到 ' + groundNetNames.length + ' 个地类网络：' + groundNetNames.join('、'),
        '多个地各自铺铜时，若没有在单点（0Ω 电阻 / 磁珠 / 单点连接）连好，其中一块地会浮空 → 参考平面电位漂移、模拟信号被数字噪声干扰、ESD 泄放路径不通。请确认这是设计意图且已单点连通。',
        firstGroundLayer != null ? { kind: 'layer', layer: firstGroundLayer } : null);
    } else if (groundNetNames.length === 1) {
      add('G02', '地网络单一，无地分裂风险', 'OK', '地完整性',
        '全板仅 ' + groundNetNames[0] + ' 一个地网络', '');
    } else {
      add('G02', '整板没有地覆铜', 'FAIL', '地完整性',
        '没有找到任何地网络覆铜区域',
        '没有地平面 → 所有控阻抗线都失去参考平面，回流只能走细走线，EMI 与信号完整性会明显劣化');
    }

    // G03：铺铜填充方式（网格铜对阻抗不利）
    var hatchNets = groundNetNames.filter(function (n) { return groundNets[n].kinds.hatch; });
    if (hatchNets.length) {
      add('G03', '地覆铜用了网格填充（hatch）', 'WARN', '参考平面',
        hatchNets.join('、') + ' 为网格填充，不是实心',
        '网格铜在控阻抗线下方形成不连续参考面，阻抗会偏高且不一致；控阻抗区域建议改为实心（solid）铺铜');
    } else if (pours.length) {
      add('G03', '地覆铜为实心填充', 'OK', '参考平面',
        '所有铺铜均为实心（solid）填充，适合作为阻抗参考面', '');
    }

    // G04：孤岛铜
    var siloPours = pours.filter(function (q) { return q.preserveSilos; });
    if (siloPours.length) {
      add('G04', '覆铜开启了「保留孤岛」', 'WARN', '地完整性',
        siloPours.length + ' 块覆铜保留孤岛铜（preserveSilos）',
        '被走线完全包围、未接任何网络的孤立铜皮会像天线一样耦合噪声；一般应关闭保留孤岛让其自动清除');
    } else if (pours.length) {
      add('G04', '未保留孤岛铜', 'OK', '地完整性',
        '所有覆铜均关闭「保留孤岛」，孤立铜区会被自动清除', '');
    }

    // G05：同层多块不同优先级地覆铜
    var priorityConflict = [];
    var firstConflictLayer = null;
    Object.keys(pourByLayer).forEach(function (l) {
      var list = pourByLayer[l].filter(function (q) { return isGroundNet(q.net); });
      var prios = {};
      list.forEach(function (q) { prios[num(q.pourPriority, 0)] = true; });
      if (list.length > 1 && Object.keys(prios).length > 1) {
        priorityConflict.push(lname(Number(l)) + '（' + list.map(function (q) { return q.net + ' 优先级 ' + num(q.pourPriority, 0); }).join('、') + '）');
        if (firstConflictLayer == null) firstConflictLayer = Number(l);
      }
    });
    if (priorityConflict.length) {
      add('G05', '同一层有多块不同优先级的地覆铜', 'WARN', '地完整性',
        priorityConflict.join('；'),
        '重叠区域整块归给高优先级网络，低优先级的地会被切出缺口；缺口若正好落在控阻抗线下方，就是局部参考平面缺失',
        firstConflictLayer != null ? { kind: 'layer', layer: firstConflictLayer } : null);
    } else if (groundNetNames.length) {
      add('G05', '同层地覆铜优先级无冲突', 'OK', '地完整性', '同一铜层上的地覆铜没有不同优先级重叠', '');
    }

    // G06：控阻抗线换层后参考平面是否还在
    var multiLayerNets = [];
    var crossBad = [];
    Object.keys(ctrlNetLayers).forEach(function (n) {
      var ls = Object.keys(ctrlNetLayers[n]).map(Number).sort(function (a, b) { return a - b; });
      if (ls.length > 1) {
        multiLayerNets.push(n + '（' + ls.map(lname).join(' → ') + '）');
        var miss = ls.filter(function (l) { return !layerHasGround[l]; });
        if (miss.length) crossBad.push(n + ' 在 ' + miss.map(lname).join('、') + ' 没有地覆铜');
      }
    });
    if (crossBad.length) {
      add('G06', '控阻抗线换层后参考平面缺失', 'FAIL', '参考平面', crossBad.join('；'),
        '控阻抗线经过去孔换层时，新一层没有参考平面，换层处阻抗会突变，是反射和插入损耗的主要来源');
    } else if (multiLayerNets.length) {
      add('G06', '控阻抗线换层处参考平面完整', 'OK', '参考平面',
        '跨层走线：' + multiLayerNets.join('；') + '，涉及铜层均有地覆铜', '');
    } else if (Object.keys(ctrlNetLayers).length) {
      add('G06', '控阻抗线都在同一层走线', 'OK', '参考平面', '未发现控阻抗网络跨层换层', '');
    }

    // G07：网格铜线宽低于工艺下限（只有网格铜才检查 lineWidth）
    var thinHatch = pours.filter(function (q) {
      return pourFillKind(q) === 'hatch' && num(q.lineWidth, 0) > 0 && num(q.lineWidth, 0) < p.minTraceMm;
    });
    if (thinHatch.length) {
      add('G07', '网格覆铜线宽低于板厂工艺下限', 'WARN', '工艺',
        thinHatch.length + ' 块网格覆铜的线宽 ' + round(num(thinHatch[0].lineWidth, 0), 3) + ' mm 低于当前工艺最小线宽 ' + p.minTraceMm + ' mm',
        '低于工艺下限的网格铜蚀刻后容易断线，铺铜会变得不连续，参考平面出现裂缝');
    }

    // G08：只提示 EDA 自身 DRC 状态（不重复做电气检查）
    if (drc) {
      if (drc.realTime === false) {
        add('G08', '嘉立创实时 DRC 未开启', 'WARN', '提示',
          'EDA 的实时 DRC 当前是关闭状态',
          '本工具不重复做间距 / 短路 / 未连接这类电气检查（嘉立创 DRC 更权威）。建议在 EDA 里打开实时 DRC，再配合本页的参考平面检查一起用。');
      } else {
        add('G08', '嘉立创实时 DRC 已开启', 'OK', '提示',
          '电气规则（间距 / 短路 / 未连接）交由嘉立创 DRC 负责，本页只查它不查的参考平面', '');
      }
    }

    // G09：地网的分层覆盖缺口（按地网汇总成一条，避免刷屏）
    var groundGaps = [];
    groundNetNames.forEach(function (n) {
      var ls = Object.keys(groundNets[n].layers).map(Number).sort(function (a, b) { return a - b; });
      var miss = copperLayers.filter(function (l) { return ls.indexOf(l) < 0; });
      if (miss.length) groundGaps.push(n + ' 缺 ' + miss.map(lname).join('、'));
    });
    if (groundGaps.length) {
      add('G09', '部分铜层没有该地网络覆铜', 'WARN', '地完整性', groundGaps.join('；'),
        '这些铜层上的信号回流路径会更长，邻近层若有控阻抗线也会缺少参考平面');
    } else if (groundNetNames.length) {
      add('G09', '各地网络已覆盖全部铜层', 'OK', '地完整性',
        groundNetNames.map(function (n) { return n + ' 覆盖 ' + Object.keys(groundNets[n].layers).length + ' 层'; }).join('、'), '');
    }

    var fail = items.filter(function (i) { return i.level === 'FAIL'; }).length;
    var warn = items.filter(function (i) { return i.level === 'WARN'; }).length;
    var ok = items.filter(function (i) { return i.level === 'OK'; }).length;

    return {
      items: items, fail: fail, warn: warn, ok: ok,
      status: fail ? 'FAIL' : warn ? 'WARN' : 'OK',
      summary: {
        pourCount: pours.length,
        groundNets: groundNetNames,
        groundGaps: groundGaps,
        poursPerLayer: Object.keys(pourByLayer).map(function (l) { return { layer: Number(l), name: lname(Number(l)), count: pourByLayer[l].length, nets: pourByLayer[l].map(function (q) { return String(q.net || ''); }) }; }),
        layerHasGround: layerHasGround,
        controlledNets: controlled.slice(),
        controlledLayers: ctrlLayerKeys.map(function (l) { return { layer: l, name: lname(l), traces: ctrlLayers[l], hasGround: !!layerHasGround[l] }; })
      }
    };
  }

  /* ---------- 报告输出（Markdown / 结构化） ---------- */

  function buildMarkdownReport(data) {
    var lines = [];
    lines.push('# 叠层与阻抗规划报告');
    lines.push('');
    lines.push('- 工程/来源：' + (data.projectName || '当前 PCB'));
    lines.push('- 生成时间：' + (data.time || new Date().toISOString()));
    lines.push('- 板厂工艺参数：' + (data.processName || '-'));
    lines.push('- 计算口径：IPC-2141A 近似式（微带/带状）+ 奇模耦合近似（差分），用于规划参考，最终以板厂阻抗报告为准');
    lines.push('');
    if (data.stackup) {
      lines.push('## 1. 叠层结构');
      lines.push('| 层/介质 | 厚度 mm | εr |');
      lines.push('| --- | --- | --- |');
      data.stackup.items.filter(function (i) { return i.copper || (i.mm > 0 && !i.mask); }).forEach(function (i) {
        lines.push('| ' + i.name + ' | ' + i.mm + ' | ' + (i.er == null ? '-' : i.er) + ' |');
      });
      lines.push('');
      lines.push('合计板厚：**' + data.stackup.totalMm + ' mm**；铜厚：**' + data.stackup.copperOz + ' oz**' + (data.stackup.incompleteStackup ? '（含估算内层）' : ''));
      lines.push('');
    }
    if (data.plans && data.plans.length) {
      lines.push('## 2. 板层结构规划建议');
      lines.push('| 方案 | 表层介质 mm | 单端 ' + (data.targetSingle || 50) + 'Ω 线宽 | 差分 ' + (data.targetDiff || 90) + 'Ω (线宽/间距) | 工艺结论 |');
      lines.push('| --- | --- | --- | --- | --- |');
      data.plans.slice(0, 5).forEach(function (pl) {
        lines.push('| ' + pl.name + ' | ' + pl.hMm + ' | ' + (pl.singleW.mil ? pl.singleW.mil + ' mil (' + pl.singleW.mm + 'mm)' : '不可解') + ' | ' + (pl.diff.wMil ? pl.diff.wMil + ' / ' + pl.diff.sMil + ' mil' : '不可解') + ' | ' + pl.status + ' |');
      });
      lines.push('');
      if (data.compare && data.compare.rows) {
        lines.push('### 2/4/6 层代表方案横向对比（同目标阻抗与工艺档）');
        lines.push('| 层数 | 代表方案 | 表层 h mm | 单端线宽 | 差分 w/s | 板厚 mm | 可布性 | 结论 |');
        lines.push('| --- | --- | --- | --- | --- | --- | --- | --- |');
        data.compare.rows.forEach(function (r) {
          lines.push('| ' + r.layers + ' | ' + r.name + '（' + r.tag + '） | ' + r.hMm + ' | ' + (r.singleMil ? r.singleMil + ' mil' : '无解') + ' | ' + (r.diffWMil ? r.diffWMil + ' / ' + r.diffSMil + ' mil' : '—') + ' | ' + r.totalMm + ' | ' + r.routeLabel + ' | ' + r.status + ' |');
        });
        if (data.compare.recommendation) lines.push('- **决策建议**：' + data.compare.recommendation.summary);
        lines.push('');
      }
    }
    if (data.analysis) {
      lines.push('## 3. 走线阻抗与线宽规划');
      lines.push('| 网络 | 层 | 当前线宽 mil | 当前阻抗 Ω | 目标 | 建议线宽 | 状态 |');
      lines.push('| --- | --- | --- | --- | --- | --- | --- |');
      (data.showAll ? data.analysis.groups : data.analysis.controlled).forEach(function (g) {
        var curZText = g.kind === 'diff' && g.zDiff != null ? (g.zDiff + '(差分@' + round((g.sRefMm || 0.1524) / MIL_TO_MM, 1) + 'mil间距)') : (g.z0 == null ? '-' : g.z0);
        var sugText = g.kind === 'diff' && g.suggestSMil ? (g.suggestMil + ' / ' + g.suggestSMil + ' mil(w/s)') : (g.suggestMil ? g.suggestMil + ' mil' : '-');
        lines.push('| ' + (g.net || '(无名)') + ' | ' + g.layerName + ' | ' + g.widthMil + ' | ' + curZText + ' | ' + (g.target ? (g.kind === 'diff' ? '差分 ' + g.targetDiff + 'Ω' : g.target + 'Ω') : '-') + ' | ' + sugText + ' | ' + g.status + ' |');
      });
      lines.push('');
    }
    if (data.checks && data.checks.checks) {
      lines.push('## 4. 工艺对账');
      data.checks.checks.forEach(function (c) { lines.push('- [' + c.status + '] **' + c.title + '**：当前 ' + c.value + ' / 要求 ' + c.limit + ' — ' + c.detail); });
      lines.push('');
    }
    return lines.join('\n');
  }

  root.LcedaPlanCore = {
    MIL_TO_MM: MIL_TO_MM,
    JLC: DEFAULT_PROCESS,
    DEFAULT_PROCESS: DEFAULT_PROCESS,
    STACK_TEMPLATES: STACK_TEMPLATES,
    num: num, round: round,
    mergeProcess: mergeProcess, applyCopperProfile: applyCopperProfile, parseJlcRuleConfig: parseJlcRuleConfig,
    buildStackup: buildStackup, attachActiveInnerCopper: attachActiveInnerCopper,
    structureOf: structureOf, resolveCopper: resolveCopper,
    microstripZ0: microstripZ0, striplineZ0: striplineZ0, effErMicrostrip: effErMicrostrip, calcSingleZ0: calcSingleZ0,
    solveSingleWidth: solveSingleWidth, diffZ0: diffZ0, solveDiffOptions: solveDiffOptions,
    z0For: z0For, widthForZ0: widthForZ0,
    classifyNet: classifyNet, overrideClassify: overrideClassify,
    analyze: analyze, processChecks: processChecks, pickBoardThickness: pickBoardThickness,
    isGroundNet: isGroundNet, pourFillKind: pourFillKind, boardAudit: boardAudit,
    planStackups: planStackups, compareStackupOptions: compareStackupOptions,
    planRuleGeneration: planRuleGeneration, buildEdaRulePayload: buildEdaRulePayload,
    buildMarkdownReport: buildMarkdownReport
  };
})(typeof window !== 'undefined' ? window : this);
