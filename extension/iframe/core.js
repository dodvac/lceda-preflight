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
      { name: '2 层标准 1.6mm', coppers: 2, boardMm: 1.6, copperMm: 0.035, dielectrics: [{ mm: 1.53, er: 4.5, material: 'FR4 芯板' }] },
      { name: '2 层薄板 1.2mm', coppers: 2, boardMm: 1.2, copperMm: 0.035, dielectrics: [{ mm: 1.13, er: 4.5, material: 'FR4 芯板' }] }
    ],
    4: [
      { name: '4 层 1.6mm（厚介质 0.21mm）', coppers: 4, boardMm: 1.6, copperMm: 0.035, dielectrics: [{ mm: 0.21, er: 4.2, material: 'PP' }, { mm: 1.04, er: 4.5, material: 'FR4 芯板' }, { mm: 0.21, er: 4.2, material: 'PP' }] },
      { name: '4 层 1.6mm（薄介质 0.15mm）', coppers: 4, boardMm: 1.6, copperMm: 0.035, dielectrics: [{ mm: 0.15, er: 4.2, material: 'PP' }, { mm: 1.16, er: 4.5, material: 'FR4 芯板' }, { mm: 0.15, er: 4.2, material: 'PP' }] },
      { name: '4 层 1.6mm（超薄 0.10mm）', coppers: 4, boardMm: 1.6, copperMm: 0.035, dielectrics: [{ mm: 0.1, er: 4.2, material: 'PP' }, { mm: 1.26, er: 4.5, material: 'FR4 芯板' }, { mm: 0.1, er: 4.2, material: 'PP' }] }
    ],
    6: [
      { name: '6 层 1.6mm（表层 PP 0.15mm）', coppers: 6, boardMm: 1.6, copperMm: 0.035, dielectrics: [{ mm: 0.15, er: 4.2, material: 'PP' }, { mm: 0.363, er: 4.5, material: '芯板' }, { mm: 0.15, er: 4.2, material: 'PP' }, { mm: 0.364, er: 4.5, material: '芯板' }, { mm: 0.15, er: 4.2, material: 'PP' }] },
      { name: '6 层 1.6mm（薄介质 0.10mm）', coppers: 6, boardMm: 1.6, copperMm: 0.035, dielectrics: [{ mm: 0.1, er: 4.2, material: 'PP' }, { mm: 0.397, er: 4.5, material: '芯板' }, { mm: 0.1, er: 4.2, material: 'PP' }, { mm: 0.396, er: 4.5, material: '芯板' }, { mm: 0.1, er: 4.2, material: 'PP' }] }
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
      var isInner = /^Inner\d+/.test(String(l.name || '')) || (l.id >= 15 && l.id <= 45 && (l.type === 'SIGNAL' || l.type === 'PLANE' || l.type === 'INNER' || l.type == null));
      // EPCB_LayerStatus: NOT_USED=0, SHOW=1, HIDDEN=2（HIDDEN 也是激活使用的铜层，不能漏掉）
      var active = l.layerStatus === 1 || l.layerStatus === 2 || l.layerStatus === undefined || l.layerStatus === true || l.layerStatus === 'ACTIVE' || l.layerStatus === 'Show' || l.layerStatus === 'HIDDEN';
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

  /**
   * 严格解析走线所在铜层：绝不把未知/不存在的 layerId 静默回退到 Top/Bottom 铜层。
   * 合法匹配优先级：byId 精确命中 → Top(1)=首铜层 / Bottom(2)=末铜层 → 内层 15..45 按 InnerN 名称或有效内层位置匹配。
   */
  function resolveCopper(model, layerId) {
    if (!model || layerId == null) return null;
    var id = num(layerId, null);
    if (id == null || !isFinite(id)) return null;
    if (model.byId && model.byId[id]) {
      var c0 = model.byId[id];
      if (c0.copper !== false && c0.kind !== 'dielectric' && c0.kind !== 'mask') return c0;
    }
    var coppers = model.coppers || [];
    if (!coppers.length) return null;
    if (id === 1) return coppers[0];
    if (id === 2) return coppers[coppers.length - 1];
    if (id >= 15 && id <= 45 && Math.floor(id) === id && coppers.length > 2) {
      var innerN = id - 14;
      var innerMatch = coppers.find(function (c) { return new RegExp('Inner' + innerN + '([^0-9]|$)', 'i').test(c.name || ''); });
      if (innerMatch) return innerMatch;
      if (innerN >= 1 && innerN <= coppers.length - 2) return coppers[innerN];
    }
    return null;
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
    if (!copper) return { ok: false, reason: '走线所在铜层 ID ' + layerId + ' 不在当前解析叠层的铜层列表中（不自动映射到其他铜层）', structure: null };
    var st = structureOf(copper);
    if (!st) return { ok: false, reason: '该铜层缺少相邻介质厚度参数（无相邻参考面介质），无法计算阻抗', structure: null };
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

  // 注意：以下网络名有明确反例误判风险，必须放在最前做「不自动控阻 / 非差分」排除
  var SIGNAL_NONE_RULES = [
    { re: /^(OSCL|OSCH|OSC_?32|OSC_?IN|OSC_?OUT|OSC32_|XTAL|XIN$|XOUT$|32K_?(IN|OUT)|LSE_|HSE_?)/i, tag: 'crystal', label: '晶振/振荡器引脚网络（非 50Ω 传输线，不按 50Ω 自动控阻）' },
    { re: /^(SWCLK|SWDIO|JTAG|TCK|TMS|TDI|TDO|TRST)([_-].*)?$/i, tag: 'debug', label: '调试接口（JTAG/SWD，不按 50Ω 控阻抗）' },
    { re: /^(MDIO([_-].*)?|MDC([_-].*)?|ETH_?LED.*|LED_.*|PHY_?RST.*|ETH_?RESET.*|ETH_?INT.*|HDMI_?(CEC|HPD|DDC.*)|(.*_)?CEC|(.*_)?HPD|SCL|SDA|I2C.*|RF_?EN|RF_?PWR.*|RF_?RESET|ETH_?WP)$/i, tag: 'lowspeed_ctrl', label: '低速控制/管理信号（MDIO/CEC/HPD/复位/指示灯等，非高速传输线）' },
    { re: /^(AO[1-4]|BO[1-4]|CO[1-4]|DO[1-4]|MOTOR[_-]?OUT[0-9]?|PHASE[_-]?[UVW])$/i, tag: 'power_out', label: '功率/驱动输出（如电机相线 AO1/BO1 或模拟功率输出，非 50Ω 射频传输线，不自动控阻）' },
    { re: /^(PWMA|PWMB|PWM_[ABCD]|PWM[12]?|STBY|STANDBY)$/i, tag: 'pwm_ctrl', label: 'PWM 调速/使能控制信号（脉冲或待机控制脚，非 50Ω 射频传输线，不自动控阻）' }
  ];

  // 自动控阻规则（高置信协议网络，带明确边界避免误伤 RGMII_TXD0 等）
  var SIGNAL_RULES = [
    { re: /(USB3|SSTX|SSRX)/i, label: 'USB 3.x 超高速差分', kind: 'diff', diff: 90 },
    { re: /(USB_?(DP|DM)|USB_?D[_-]?[PN]($|[^A-Z0-9])|USB_?(D\+|D-)|(^|[^A-Z0-9])(D\+|D-)|USBDP|USBDM|USB\+|USB-)/i, label: 'USB 2.0 高速差分', kind: 'diff', diff: 90 },
    { re: /(CAN_?H|CAN_?L|CANH|CANL)/i, label: 'CAN 差分', kind: 'diff', diff: 120 },
    { re: /(RS485|485_?A|485_?B|RS422)/i, label: 'RS485/422 差分', kind: 'diff', diff: 120 },
    { re: /(^|[^A-Z0-9])MDI([0-3])[_-]?([PN])([^A-Z0-9]|$)|(^|[^A-Z0-9])MDI[_-]?[PN]($|[^A-Z])|(^|[^A-Z0-9])MDI[+-]($|[^0-9])|MDI_[AB]([^A-Z0-9]|$)|ETH[_-]?(TX|RX)[_-]?[PN]($|[^A-Z])/i, label: '以太网 MDI 差分对（100Ω）', kind: 'diff', diff: 100 },
    { re: /SGMII|PCIE|PCI_E|SATA_(TX|RX)|(^|[-_])(PET|PER|TX|RX)[-_]?[0-3]?[-_]?[PN]($|[-_0-9])/i, label: 'SGMII / PCIe / SATA 高速差分', kind: 'diff', diff: 100 },
    { re: /(LVDS|TMDS|MIPI|HDMI_(D|TX|CLK))/i, label: 'LVDS / MIPI / HDMI 数据差分', kind: 'diff', diff: 100 },
    { re: /^(RF_?ANT|ANT([_-]|$)|WIFI.*ANT|BLUETOOTH.*ANT|BT.*ANT|RF_OUT|RF_IN|RF[0-9]*$|RF_?[0-9.]+G|2G4_?ANT)/i, label: '射频天线馈线（50Ω 单端）', kind: 'single', single: 50 },
    { re: /^(CLK([_-]?[A-Z0-9]+)?$|CLK[0-9]|SDIO_?CLK|SD_?CLK|HSYNC|VSYNC)/i, label: '高速时钟（50Ω 单端）', kind: 'single', single: 50 },
    { re: /(SDIO_(CMD|D[0-3])|^SD_?(CMD|D[0-3]))/i, label: 'SDIO / SD 卡数据命令', kind: 'single', single: 50 }
  ];

  // 候选控阻规则：只给参考建议，不自动纳入应控达标/FAIL 统计，需用户在面板确认目标
  var SIGNAL_CANDIDATE_RULES = [
    { re: /(^|[_-])(RGMII|RMII)([_-]|$)/i, label: 'RGMII/RMII 单端信号（建议 50Ω 候选，需确认控制器规范与走线长度）', single: 50 },
    { re: /(^|[_-])(SCK|SCLK|SPI_?SCK|MCLK|PCLK|BCLK)($|[_-])/i, label: 'SPI/总线时钟候选（建议 50Ω 候选，需确认速率后再控）', single: 50 }
  ];

  function classifyNet(name) {
    var raw = String(name == null ? '' : name).trim();
    var n = raw.toUpperCase().replace(/\s+/g, '');
    if (!n) return null;
    // 电源/地网络优先排除：避免 USB+5V、VDD_3V3、12V 等被 USB+/RF 等关键字误判
    if (/[+-]?\d+(\.\d+)?V$/.test(n) || /^\d+V\d+$/.test(n) || isGroundNet(n) || /^(VCC|VDD|VSS|3V3|1V8|1V2|5V|12V|24V|VBUS|VREF|AVCC|DVCC|VIN|VOUT|VBAT)([_-].*|[A-Z0-9]*)$/.test(n)) return null;
    for (var e = 0; e < SIGNAL_NONE_RULES.length; e++) {
      if (SIGNAL_NONE_RULES[e].re.test(n)) {
        return { label: SIGNAL_NONE_RULES[e].label, kind: 'none', target: null, targetDiff: null, auto: true, tag: SIGNAL_NONE_RULES[e].tag };
      }
    }
    for (var i = 0; i < SIGNAL_RULES.length; i++) {
      var rule = SIGNAL_RULES[i];
      if (!rule.re.test(n)) continue;
      if (rule.kind === 'diff') return { label: rule.label, kind: 'diff', target: rule.diff / 2, targetDiff: rule.diff, auto: true };
      return { label: rule.label, kind: 'single', target: rule.single, targetDiff: null, auto: true };
    }
    for (var j = 0; j < SIGNAL_CANDIDATE_RULES.length; j++) {
      var cr = SIGNAL_CANDIDATE_RULES[j];
      if (cr.re.test(n)) return { label: cr.label, kind: 'candidate', target: cr.single, targetDiff: null, auto: false };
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

  var PAIR_SUFFIX_PAIRS = [
    ['_DP', '_DM'], ['DP', 'DM'], ['_P', '_N'], ['P', 'N'], ['+', '-'], ['_POS', '_NEG'], ['TXP', 'TXN'], ['RXP', 'RXN']
  ];

  function diffPartnerOf(net) {
    var n = String(net || '');
    for (var i = 0; i < PAIR_SUFFIX_PAIRS.length; i++) {
      var p = PAIR_SUFFIX_PAIRS[i][0], m = PAIR_SUFFIX_PAIRS[i][1];
      if (n.length > p.length && n.slice(-p.length) === p) {
        var stemP = n.slice(0, n.length - p.length);
        if ((p === 'P') && !/(USB|MDI|SSTX|SSRX|PET|PER|TX|RX|ETH|LVDS|MIPI)[0-9_]*$/i.test(stemP)) continue;
        if (p === 'DP' && !/USB/i.test(stemP)) continue;
        return { partner: stemP + m, isPos: true };
      }
      if (n.length > m.length && n.slice(-m.length) === m) {
        var stemM = n.slice(0, n.length - m.length);
        if ((m === 'N') && !/(USB|MDI|SSTX|SSRX|PET|PER|TX|RX|ETH|LVDS|MIPI)[0-9_]*$/i.test(stemM)) continue;
        if (m === 'DM' && !/USB/i.test(stemM)) continue;
        return { partner: stemM + p, isPos: false };
      }
    }
    return null;
  }

  function buildDiffPairLookup(diffPairsRaw) {
    var list = [];
    if (Array.isArray(diffPairsRaw)) list = diffPairsRaw;
    else if (diffPairsRaw && typeof diffPairsRaw === 'object') {
      // getAllDifferentialPairs 也可能返回以差分对名为 key 的对象
      list = Object.keys(diffPairsRaw).map(function (k) {
        var v = diffPairsRaw[k];
        if (v && typeof v === 'object') return v;
        return null;
      }).filter(Boolean);
    }
    var byNet = {};
    list.forEach(function (d) {
      if (!d || typeof d !== 'object') return;
      var p = d.positiveNet || d.pos || d.netP || d.net1;
      var n = d.negativeNet || d.neg || d.netN || d.net2;
      if (!p || !n) return;
      var item = { name: d.name || (p + '/' + n), pos: String(p), neg: String(n) };
      byNet[item.pos] = item;
      byNet[item.neg] = item;
    });
    return byNet;
  }

  function analyze(model, traces, options) {
    options = options || {};
    var process = mergeProcess(options.process || DEFAULT_PROCESS, {});
    var overrides = options.overrides || {};
    var list = Array.isArray(traces) ? traces : [];
    var widthsRaw = list.map(function (t) { return num(t.wRaw, 0); }).filter(function (w) { return w > 0; });
    var unit = options.unit || (median(widthsRaw) > 3 ? 'mil' : 'mm');
    var traceScale = unit === 'mil' ? MIL_TO_MM : 1;
    var pairLookup = buildDiffPairLookup(options.diffPairs);

    // 第一遍：按 (net, layerId, 线宽) 归桶（与旧口径一致）
    var map = {};
    list.forEach(function (t) {
      var w = num(t.wRaw, 0);
      if (!(w > 0)) return;
      var layerId = num(t.layerId != null ? t.layerId : t.layer, 0);
      var net = String(t.net || '');
      var key = net + '|' + layerId + '|' + round(w, 3);
      if (!map[key]) {
        map[key] = {
          key: key, net: net, layerId: layerId,
          widthMm: round(w * traceScale, 4), widthMil: round(w * traceScale / MIL_TO_MM, 1),
          count: 0, wSum: 0, x: num(t.x, 0), y: num(t.y, 0),
          minW: round(w * traceScale, 4), maxW: round(w * traceScale, 4)
        };
      }
      var wMmT = w * traceScale;
      map[key].count++;
      map[key].wSum += wMmT;
      map[key].minW = Math.min(map[key].minW, wMmT);
      map[key].maxW = Math.max(map[key].maxW, wMmT);
      map[key].x = num(t.x, map[key].x);
      map[key].y = num(t.y, map[key].y);
    });

    var buckets = Object.keys(map).map(function (k) {
      var b = map[k];
      b.cls = overrideClassify(classifyNet(b.net), overrides[b.net] || overrides['*']);
      return b;
    });

    // 第二遍：差分正负网络配对合并（同层合并；宽度取按段数加权平均并保留 minW/maxW）
    function partnerOnSameLayer(b) {
      var pair = pairLookup[b.net];
      if (pair) {
        var otherNet = b.net === pair.pos ? pair.neg : pair.pos;
        var hit = buckets.find(function (x) { return x.layerId === b.layerId && x.net === otherNet; });
        return { partnerNet: otherNet, pairPos: pair.pos, pairNeg: pair.neg, pairName: pair.name, found: !!hit };
      }
      var sp = diffPartnerOf(b.net);
      if (sp) {
        var hit2 = buckets.find(function (x) { return x.layerId === b.layerId && x.net === sp.partner; });
        return { partnerNet: sp.partner, pairPos: sp.isPos ? b.net : sp.partner, pairNeg: sp.isPos ? sp.partner : b.net, pairName: null, found: !!hit2 };
      }
      return null;
    }

    // 差分对任一端被显式设为「不控阻抗」时，同层配对另一端同步不控，避免只改一半线宽破坏差分对
    buckets.forEach(function (b) {
      if (!b.cls || b.cls.kind !== 'diff') return;
      if (overrides[b.net] && overrides[b.net].kind === 'none') return;
      var pInfo = partnerOnSameLayer(b);
      if (pInfo && overrides[pInfo.partnerNet] && overrides[pInfo.partnerNet].kind === 'none') {
        b.cls = overrideClassify(b.cls, { kind: 'none' });
      }
    });

    var mergedMap = {}, mergedKeys = [];
    buckets.forEach(function (b) {
      var mk, mInfo = null;
      if (b.cls && b.cls.kind === 'diff') {
        var pInfo = partnerOnSameLayer(b);
        if (pInfo && pInfo.found) {
          mk = b.layerId + '|PAIR|' + pInfo.pairPos + '+' + pInfo.pairNeg;
          mInfo = { posNet: pInfo.pairPos, negNet: pInfo.pairNeg, pairName: pInfo.pairName };
        } else {
          mk = b.layerId + '|SINGLE|' + b.net + '|' + round(b.widthMm, 4);
          mInfo = { posNet: b.net, negNet: pInfo ? pInfo.partnerNet : null, pairName: null };
        }
      } else {
        mk = b.layerId + '|SINGLE|' + b.net + '|' + round(b.widthMm, 4);
      }
      if (!mergedMap[mk]) {
        mergedMap[mk] = { key: mk, layerId: b.layerId, items: [], netMap: {}, mInfo: mInfo };
        mergedKeys.push(mk);
      }
      mergedMap[mk].items.push(b);
      mergedMap[mk].netMap[b.net] = true;
    });

    var groups = mergedKeys.map(function (mk) {
      var mg = mergedMap[mk];
      var items = mg.items, layerId = mg.layerId;
      var count = items.reduce(function (s, x) { return s + x.count; }, 0);
      var wSum = items.reduce(function (s, x) { return s + x.wSum; }, 0);
      var widthMm = round(wSum / count, 4);
      var present = Object.keys(mg.netMap);
      var info = mg.mInfo || { posNet: present[0], negNet: null };
      var firstNet = items[0].net;
      var kindIsDiff = !!(items[0].cls && items[0].cls.kind === 'diff');

      // cls 已在 buckets 阶段应用过 overrides（含差分对一端排除联动整对排除），直接使用桶的 cls
      var cls = items[0].cls || overrideClassify(classifyNet(firstNet), overrides[firstNet] || overrides['*']);

      var nets;
      if (kindIsDiff && info.negNet && present.length >= 2) nets = [info.posNet, info.negNet];
      else nets = [firstNet];
      var mainNet = nets[0];
      // key 保留可区分性：未配对单桶用原 (net|layerId|round(wRaw,3)) 兼容外部引用习惯
      var g = {
        key: kindIsDiff && nets.length >= 2 ? layerId + '|' + round(widthMm, 3) + '|' + nets.join('+') : items[0].key,
        net: mainNet,
        nets: nets,
        displayNet: nets.length >= 2 ? nets.join(' / ') : mainNet,
        paired: kindIsDiff && nets.length >= 2,
        pairMissing: kindIsDiff && nets.length < 2,
        pairPartnerHint: info.negNet && present.length < 2 ? info.negNet : null,
        layerId: layerId,
        layerName: '', widthMm: widthMm, widthMil: round(widthMm / MIL_TO_MM, 1),
        widthMinMm: round(Math.min.apply(null, items.map(function (x) { return x.minW; })), 4),
        widthMaxMm: round(Math.max.apply(null, items.map(function (x) { return x.maxW; })), 4),
        count: count, x: items[0].x, y: items[0].y
      };
      var z = z0For(model, g.layerId, g.widthMm);
      var copper = resolveCopper(model, g.layerId);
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
      g.sRefMm = process.minDiffGapMm || 0.1524;

      if (kindIsDiff && cls && cls.kind === 'none') {
        // 差分对某端被人工排除 -> 整组不控（避免只把一根线按 50Ω/90Ω 改而另一根不改）
        g.label = '手动指定：不控阻抗';
      }

      if (g.kind === 'single' && g.target > 0) {
        if (!g.z0) {
          g.status = 'FAIL';
        } else {
          var delta = (g.z0 - g.target) / g.target;
          g.deltaPct = Math.round(delta * 1000) / 10;
          var tol = process.impedanceTolerance;
          g.status = Math.abs(delta) <= tol ? 'OK' : Math.abs(delta) <= tol * 2 ? 'WARN' : 'FAIL';
        }
        var sug = widthForZ0(model, g.layerId, g.target, g.structureType);
        if (sug) {
          g.suggestMm = sug; g.suggestMil = round(sug / MIL_TO_MM, 1);
          g.suggestStatus = sug < process.minTraceMm ? 'FAIL' : sug < process.standardTraceMm ? 'WARN' : 'OK';
          g.suggestWRaw = unit === 'mil' ? round(sug / MIL_TO_MM, 2) : sug;
        }
      } else if (g.kind === 'diff' && g.targetDiff > 0 && g.structureType) {
        var t = copper && copper.mm > 0 ? copper.mm : 0.035;
        var st2 = structureOf(copper);
        var hOrB = st2.type === 'stripline' ? st2.b : st2.h;
        var sRef = process.minDiffGapMm || 0.1524;
        g.sRefMm = sRef;
        g.zDiff = diffZ0(st2.type, g.widthMm, sRef, hOrB, t, st2.er);
        var opts2 = solveDiffOptions(g.targetDiff, st2.type, hOrB, t, st2.er, process);
        g.diffOptions = opts2.slice(0, 5);
        g.diffBest = opts2.find(function (o) { return o.feasible; }) || opts2[0] || null;
        if (g.zDiff != null) {
          var dd = (g.zDiff - g.targetDiff) / g.targetDiff;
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
      } else if (g.kind === 'candidate' && g.target > 0) {
        // 候选网络：给参考建议线宽，但不参与自动 OK/FAIL 达标考核（status 固定 INFO）
        if (g.z0 != null && g.structureType) {
          var cw = widthForZ0(model, g.layerId, g.target, g.structureType);
          if (cw != null) { g.suggestMm = cw; g.suggestMil = round(cw / MIL_TO_MM, 1); }
        }
        g.suggestStatus = 'INFO';
        g.status = 'INFO';
      }

      // 相邻参考平面覆盖结果（若调用方提供 refCoverage）
      g.refPlaneMissing = false;
      g.refPartial = false;
      g.refCoveragePct = null;
      if (options.refCoverage && options.refCoverage.byNetLayer) {
        g.refCoveragePct = 101;
        var basisSet = {};
        nets.forEach(function (nn) {
          var ce = options.refCoverage.byNetLayer[g.layerId + '|' + nn];
          if (!ce) { g.refPlaneMissing = true; return; }
          basisSet[ce.geometryBasis] = true;
          if (ce.missing) g.refPlaneMissing = true;
          if (ce.partial) g.refPartial = true;
          if (ce.coveragePct != null && ce.coveragePct < g.refCoveragePct) g.refCoveragePct = ce.coveragePct;
        });
        if (g.refCoveragePct > 100) g.refCoveragePct = null;
        g.refGeometryBasis = Object.keys(basisSet)[0] || null;
        if (g.kind === 'single' || g.kind === 'diff') {
          if (g.refPlaneMissing) {
            g.status = 'FAIL';
            g.refNote = '相邻参考铜层缺少连续地铜覆盖（走线参考不足）';
          } else if (g.refPartial && g.status === 'OK') {
            g.status = 'WARN';
            g.refNote = '相邻参考地铜覆盖率约 ' + g.refCoveragePct + '%（20%–80% 区间，存在局部缺口/跨分割）';
          }
        }
      }
      return g;
    });

    var rank = { FAIL: 0, WARN: 1, OK: 2, INFO: 3 };
    groups.sort(function (a, b) {
      var d = (rank[a.status] == null ? 9 : rank[a.status]) - (rank[b.status] == null ? 9 : rank[b.status]);
      return d !== 0 ? d : b.widthMm - a.widthMm || a.net.localeCompare(b.net);
    });

    var controlled = groups.filter(function (g) { return g.kind === 'diff' || g.kind === 'single'; });
    var candidates = groups.filter(function (g) { return g.kind === 'candidate'; });
    var minWidthMm = null, maxWidthMm = null, byLayer = {};
    groups.forEach(function (g) {
      minWidthMm = minWidthMm == null ? g.widthMm : Math.min(minWidthMm, g.widthMm);
      maxWidthMm = maxWidthMm == null ? g.widthMm : Math.max(maxWidthMm, g.widthMm);
      if (!byLayer[g.layerId]) byLayer[g.layerId] = { layerId: g.layerId, layerName: g.layerName, min: g.widthMm, max: g.widthMm, count: 0 };
      byLayer[g.layerId].min = Math.min(byLayer[g.layerId].min, g.widthMm);
      byLayer[g.layerId].max = Math.max(byLayer[g.layerId].max, g.widthMm);
      byLayer[g.layerId].count += g.count;
    });

    return {
      unit: unit, traceScale: traceScale, groups: groups, controlled: controlled, candidates: candidates,
      hasRefCoverage: !!options.refCoverage,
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
  // 精确按目标成品板厚分配 L-1 段介质：sum(diel) = targetBoardMm - L*copperMm
  function buildTargetDielectrics(baseDiel, layers, targetBoardMm, copperMm, outerOverrideMm, erCoreOverride) {
    var n = layers - 1;
    var totalCu = layers * copperMm;
    var targetDielSum = round(targetBoardMm - totalCu, 4);
    if (targetDielSum <= 0) return null;
    if (n === 1) {
      var d0 = baseDiel && baseDiel[0] ? baseDiel[0] : { er: 4.5, material: 'FR4 芯板' };
      return [{ mm: round(targetDielSum, 4), er: d0.er || 4.5, material: d0.material || 'FR4 芯板' }];
    }
    var outerTpl = baseDiel && baseDiel[0] ? baseDiel[0] : { er: 4.2, material: 'PP' };
    var hOut = outerOverrideMm != null ? num(outerOverrideMm, 0.15) : num(outerTpl.mm, 0.15);
    var innerCount = n - 2;
    if (innerCount <= 0) return [{ mm: targetDielSum, er: 4.5, material: 'FR4 芯板' }];
    var rem = targetDielSum - 2 * hOut;
    if (rem < 0.1 * innerCount) {
      // 目标板厚太薄放不下默认外表 PP 时，减薄外表 PP 以优先满足目标板厚
      hOut = round(targetDielSum * 0.2, 4);
      rem = round(targetDielSum - 2 * hOut, 4);
    }
    var each = Math.floor(rem / innerCount * 1000) / 1000;
    var last = round(rem - each * (innerCount - 1), 4);
    var out = [{ mm: hOut, er: num(outerTpl.er, 4.2), material: outerTpl.material || 'PP' }];
    for (var i = 0; i < innerCount; i++) {
      var bt = (baseDiel && baseDiel[i + 1]) || {};
      out.push({ mm: i === innerCount - 1 ? last : each, er: num(erCoreOverride || bt.er, 4.5), material: bt.material || 'FR4 芯板' });
    }
    out.push({ mm: hOut, er: num(outerTpl.er, 4.2), material: outerTpl.material || 'PP' });
    return out;
  }

  function planStackups(params) {
    params = params || {};
    var layers = num(params.layers, 4);
    if ([2, 4, 6].indexOf(layers) < 0) layers = 4;
    var targetSingle = num(params.targetSingleZ0, 50);
    var targetDiff = num(params.targetDiffZ0, 90);
    var copperOz = num(params.copperOz, 1);
    var copperMm = round(copperOz * 0.035, 4);
    var targetBoardMm = Math.min(3.0, Math.max(0.5, num(params.boardMm, 1.6)));

    // 工艺优先级：按层数匹配工艺表（Two Layers / Multiple Layers）→ 铜厚档 → 用户手动微调（最后覆盖，永不被吞）
    var rawBase = (params.processByLayers && params.processByLayers[layers]) || params.process || DEFAULT_PROCESS;
    var procForCu = mergeProcess(applyCopperProfile(mergeProcess(rawBase, {}), copperOz), params.processOverrides || {});
    var erCoreParam = params.er ? num(params.er, 4.5) : null;

    var templates = STACK_TEMPLATES[layers] || [];
    var candidates = [];
    templates.forEach(function (t, idx) {
      var diel = buildTargetDielectrics(t.dielectrics, layers, targetBoardMm, copperMm, null, erCoreParam);
      if (!diel) return;
      var hOuter = diel[0].mm;
      var exactTplMatch = Math.abs(totalNominalFromDiel(diel, layers, copperMm) - targetBoardMm) <= 0.02 && Math.abs(t.boardMm - targetBoardMm) < 0.01;
      candidates.push({
        name: exactTplMatch ? t.name : (layers + ' 层 ' + round(totalNominalFromDiel(diel, layers, copperMm), 2) + 'mm（表层介质 ' + hOuter + 'mm）'),
        diel: diel, tplIdx: idx
      });
    });

    // 补充不同外表介质厚度候选（外表介质高度直接决定表层线宽），同样精确凑目标总厚
    var extraThicknesses = layers > 2 ? [0.1, 0.15, 0.2, 0.25] : [0.8];
    extraThicknesses.forEach(function (h) {
      if (candidates.some(function (c) { return Math.abs(c.diel[0].mm - h) < 0.005; })) return;
      var diel = buildTargetDielectrics(null, layers, targetBoardMm, copperMm, h, erCoreParam);
      if (!diel) return;
      var totalM = totalNominalFromDiel(diel, layers, copperMm);
      candidates.push({ name: layers + ' 层 ' + totalM + 'mm（表层介质 ' + h + 'mm）', diel: diel, tplIdx: null });
    });

    // 2 层保留常见 1.0mm 薄板替代参照（明确标 boardMatch=false，绝不冒充目标板厚 1.6mm）
    if (layers === 2 && Math.abs(targetBoardMm - 1.0) >= 0.02) {
      candidates.push({
        name: '2 层薄板 1.0mm（替代板厚参照，非目标 ' + targetBoardMm + 'mm）',
        diel: buildTargetDielectrics(STACK_TEMPLATES[2][1].dielectrics, 2, 1.0, copperMm, null, erCoreParam),
        tplIdx: null, forcedBoardMm: 1.0
      });
    }

    var out = [];
    candidates.forEach(function (c) {
      var diel = c.diel;
      var erOuter = diel[0].er;
      var hOuter = diel[0].mm;
      var singleWNum = solveSingleWidth(targetSingle, 'microstrip', hOuter, copperMm, erOuter);
      var diffList = solveDiffOptions(targetDiff, 'microstrip', hOuter, copperMm, erOuter, procForCu);
      var diffBest = diffList.find(function (o) { return o.feasible; }) || diffList[0] || null;
      var sSingle = !singleWNum ? 'FAIL' : singleWNum < procForCu.minTraceMm ? 'FAIL' : singleWNum < procForCu.standardTraceMm ? 'WARN' : 'OK';
      var dStatus = !diffBest ? 'FAIL' : diffBest.status;
      var worst = (sSingle === 'FAIL' || dStatus === 'FAIL') ? 'FAIL' : (sSingle === 'WARN' || dStatus === 'WARN') ? 'WARN' : 'OK';
      var hInnerMin = Math.min.apply(null, diel.map(function (d) { return d.mm; }));
      if (hInnerMin < procForCu.minDielectricMm) worst = worst === 'FAIL' ? 'FAIL' : 'WARN';
      if (singleWNum && singleWNum > 1.2 && worst === 'OK') worst = 'WARN';

      var stackLines = [];
      var roles = stackRoleNames(layers);
      stackLines.push({ layer: roles[0], mm: copperMm, er: null, kind: 'copper' });
      for (var j = 0; j < diel.length; j++) {
        stackLines.push({ layer: diel[j].material || '介质', mm: diel[j].mm, er: diel[j].er, kind: 'dielectric' });
        if (roles[j + 1]) stackLines.push({ layer: roles[j + 1], mm: copperMm, er: null, kind: 'copper' });
      }
      var totalCu = copperMm * (diel.length + 1);
      var totalMm = round(diel.reduce(function (s, d) { return s + d.mm; }, 0) + totalCu, 3);
      var boardMatch = Math.abs(totalMm - targetBoardMm) <= 0.02 && !c.forcedBoardMm;

      var pros = [], cons = [];
      if (singleWNum && singleWNum >= 0.1 && singleWNum <= 1.2) pros.push('单端 ' + targetSingle + 'Ω 线宽 ' + round(singleWNum / MIL_TO_MM, 1) + ' mil（' + round(singleWNum, 3) + 'mm）常规好布');
      else if (singleWNum && singleWNum > 1.2) cons.push('单端 ' + targetSingle + 'Ω 目标线宽过大：约 ' + round(singleWNum / MIL_TO_MM, 1) + ' mil（' + round(singleWNum, 3) + 'mm），因介质偏厚导致密集布线困难');
      else if (!singleWNum) cons.push('单端 ' + targetSingle + 'Ω 在该介质厚度下阻抗无解');
      if (diffBest && diffBest.feasible) pros.push('差分 ' + targetDiff + 'Ω 可行 w=' + diffBest.wMil + 'mil / s=' + diffBest.sMil + 'mil');
      else cons.push('差分 ' + targetDiff + 'Ω 目标在该介质厚度与工艺档下难同时满足');
      if (sSingle === 'WARN') cons.push('单端线宽低于常规标准档（' + procForCu.standardTraceMm + 'mm），属细线加价工艺');
      if (!boardMatch) cons.push('本候选实际总厚 ' + totalMm + 'mm，偏离目标板厚 ' + targetBoardMm + 'mm（仅作替代参照）');

      var rank = { OK: 0, WARN: 10, FAIL: 100 }[worst];
      var score = rank + (singleWNum ? singleWNum * 5 : 50) + (boardMatch ? 0 : 80 + Math.abs(totalMm - targetBoardMm) * 40) + (c.tplIdx != null ? c.tplIdx * 2 : 6);
      out.push({
        name: c.name, layers: layers, type: 'microstrip', hMm: round(hOuter, 4), er: erOuter, totalMm: totalMm,
        boardMm: totalMm, targetBoardMm: targetBoardMm, boardMatch: boardMatch,
        copperMm: copperMm, copperOz: copperOz,
        singleW: singleWNum ? { mm: singleWNum, mil: round(singleWNum / MIL_TO_MM, 1), status: sSingle } : { mm: null, mil: null, status: 'FAIL' },
        diff: diffBest ? { wMm: diffBest.wMm, wMil: diffBest.wMil, sMm: diffBest.sMm, sMil: diffBest.sMil, status: dStatus, feasible: diffBest.feasible } : { status: 'FAIL' },
        diffOptions: diffList.slice(0, 5),
        status: worst, score: round(score, 4), pros: pros, cons: cons, stack: stackLines,
        processName: procForCu.name || '默认工艺',
        processNote: (procForCu.name || '默认工艺') + '（' + layers + ' 层按「' + (procForCu.name || '-') + '」表，铜厚 ' + copperOz + 'oz 线宽下限 ' + procForCu.minTraceMm + 'mm' + (params.processOverrides && Object.keys(params.processOverrides).length ? '，已叠加手动微调' : '') + '）'
      });
    });
    out.sort(function (a, b) { return a.score - b.score; });
    return out;
  }

  function totalNominalFromDiel(diel, layers, copperMm) {
    if (!diel) return 0;
    return round(diel.reduce(function (s, d) { return s + d.mm; }, 0) + layers * copperMm, 3);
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
    var targetBoardMm = num(params.boardMm, 1.6);
    var bestByLayers = {};
    var rows = [];
    [2, 4, 6].forEach(function (n) {
      var list = planStackups({
        layers: n, targetSingleZ0: ts, targetDiffZ0: td,
        process: params.process || DEFAULT_PROCESS,
        processByLayers: params.processByLayers,
        processOverrides: params.processOverrides,
        boardMm: targetBoardMm, copperOz: num(params.copperOz, 1)
      });
      // 代表该层的最优方案优先选「目标板厚匹配」项，避免拿 1.0mm 薄板替代 1.6mm 目标
      var best = list.find(function (p) { return p.boardMatch && p.status === 'OK'; }) || list.find(function (p) { return p.boardMatch; }) || list[0] || null;
      bestByLayers[n] = best;
      if (!best) return;
      // 先放该层最优，再按不同表层 h 补候选（优先 boardMatch 候选）
      var orderedPool = list.slice().sort(function (a, b) {
        if (a.boardMatch !== b.boardMatch) return a.boardMatch ? -1 : 1;
        return a.score - b.score;
      });
      var picks = [{ pl: best, tag: best.boardMatch ? '该层最优' : '该层最优(替代板厚)' }];
      var seenH = [best.hMm];
      for (var i = 0; i < orderedPool.length && picks.length < 3; i++) {
        var cand = orderedPool[i];
        if (cand === best) continue;
        if (!seenH.some(function (h) { return Math.abs(h - cand.hMm) < 0.005; })) {
          seenH.push(cand.hMm);
          picks.push({ pl: cand, tag: cand.hMm < best.hMm ? '更薄表层介质' : '更厚表层介质' });
        }
      }
      picks.forEach(function (pk) {
        rows.push({
          layers: n, tag: pk.tag, isBest: pk.pl === best,
          name: pk.pl.name, hMm: pk.pl.hMm, er: pk.pl.er, totalMm: pk.pl.totalMm, boardMm: pk.pl.boardMm,
          targetBoardMm: pk.pl.targetBoardMm, boardMatch: pk.pl.boardMatch, processName: pk.pl.processName,
          singleMm: pk.pl.singleW.mm, singleMil: pk.pl.singleW.mil, singleStatus: pk.pl.singleW.status,
          diffWMil: pk.pl.diff.wMil || null, diffSMil: pk.pl.diff.sMil || null, diffStatus: pk.pl.diff.status,
          status: pk.pl.status, routeLabel: routabilityLabel(pk.pl),
          pros: pk.pl.pros, cons: pk.pl.cons
        });
      });
    });

    var b2 = bestByLayers[2], b4 = bestByLayers[4], b6 = bestByLayers[6];
    var b2Easy = !!(b2 && b2.boardMatch && b2.status === 'OK' && b2.singleW.mm && b2.singleW.mm <= 0.6);
    var b4Ok = !!(b4 && b4.status === 'OK' && b4.boardMatch);
    var b4NotFail = !!(b4 && b4.status !== 'FAIL' && b4.boardMatch);
    var b6NotFail = !!(b6 && b6.status !== 'FAIL' && b6.boardMatch);
    var summary = '', suggested = null;
    function milTxt(pl) { return pl && pl.singleW.mil ? pl.singleW.mil + ' mil（' + pl.singleW.mm + ' mm）' : '无解'; }
    function wsTxt(pl) { return pl && pl.diff.wMil ? pl.diff.wMil + '/' + pl.diff.sMil + ' mil' : '无解'; }

    if (!b2OkEnough(b2) && b4NotFail) {
      suggested = 4;
      summary = '在 ' + targetBoardMm + 'mm 目标板厚下，2 层控 ' + ts + 'Ω 单端需线宽约 ' + milTxt(b2) + '（介质厚导致线宽偏宽，BGA/密脚周边难布）；' +
        '4 层「' + (b4 && b4.name) + '」单端 ' + milTxt(b4) + '、差分 ' + td + 'Ω w/s=' + wsTxt(b4) +
        ' 即可满足目标。结论：4 层已够用，不用为了阻抗单独上 6 层（6 层只在需要更多地平面/电源分割或布线密度确实不够时再考虑，打样费更高）。';
    } else if (b2Easy) {
      suggested = 2;
      summary = '当前目标与板厚（' + targetBoardMm + 'mm）下，2 层方案也能用标准工艺做到 ' + milTxt(b2) + '。普通低速、对成本敏感的板子选 2 层最省；' +
        '若板上有 USB/以太网等高速差分且需要完整参考地平面，建议直接上 4 层（单端 ' + milTxt(b4) + '），6 层一般没必要。';
    } else if (!b4NotFail && b6NotFail) {
      suggested = 6;
      summary = '2 层与 4 层候选在当前目标阻抗（' + ts + 'Ω/' + td + 'Ω）与工艺档下都难以同时达标；' +
        '6 层有可行方案（如「' + b6.name + '」，单端 ' + milTxt(b6) + '）。可评估 6 层，或改用更薄 PP 定制叠层 / 调整目标阻抗与线宽公差后再比较。';
    } else if (b2OkEnough(b2) && !b4Ok && b4NotFail) {
      suggested = 4;
      summary = '2 层虽可勉强满足但线宽/间距裕量偏小；4 层「' + (b4 && b4.name) + '」介质更薄、参考地更完整，单端 ' + milTxt(b4) + '。综合可布性与抗干扰建议优先 4 层，6 层非必需。';
    } else {
      summary = '当前工艺档、目标板厚（' + targetBoardMm + 'mm）与目标阻抗下 2/4/6 层标准候选均未全部落入标准档，建议检查：①阻抗目标是否合理（单端常用 50Ω）②按层工艺表（2 层 Two Layers / 4/6 层 Multiple Layers）是否选对 ③铜厚与手动工艺微调是否过严。';
    }

    return {
      rows: rows, bestByLayers: bestByLayers, targetSingle: ts, targetDiff: td, targetBoardMm: targetBoardMm,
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
      var memberNets = Array.isArray(g.nets) && g.nets.length ? g.nets : [g.net];
      function addNet(listArr, n) { if (listArr.indexOf(n) < 0) listArr.push(n); }
      var wMm = round(g.suggestMm, 3);
      var tKey = 'Plan_W_' + mmTag(wMm) + 'mm';
      if (!trackMap[tKey]) {
        var minMm = round(Math.max(0.03, wMm * (1 - tol)), 4);
        var maxMm = round(Math.max(wMm, wMm * (1 + tol)), 4);
        trackMap[tKey] = { key: tKey, kind: 'track', wMm: wMm, minMm: Math.min(minMm, wMm), defMm: wMm, maxMm: Math.max(maxMm, wMm), nets: [] };
      }
      memberNets.forEach(function (mn) { addNet(trackMap[tKey].nets, mn); });

      if (g.kind === 'diff' && g.diffBest && g.diffBest.wMm > 0) {
        var dw = round(g.diffBest.wMm, 4), ds = round(g.diffBest.sMm, 4);
        var zDiff = g.targetDiff || 90;
        var dKey = 'Plan_Diff_' + zDiff + 'R_' + mmTag(round(dw, 3));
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
        memberNets.forEach(function (mn) { addNet(diffMap[dKey].nets, mn); });
      }
    });

    function byName(a, b) { return a.key < b.key ? -1 : a.key > b.key ? 1 : 0; }
    var tracks = Object.keys(trackMap).map(function (k) { return trackMap[k]; }).sort(byName);
    var diffs = Object.keys(diffMap).map(function (k) { return diffMap[k]; }).sort(byName);
    var netToTrack = {}, netToDiff = {};
    tracks.forEach(function (t) { t.nets.forEach(function (n) { netToTrack[n] = t.key; }); });
    diffs.forEach(function (d) { d.nets.forEach(function (n) { netToDiff[n] = d.key; }); });
    return { tracks: tracks, diffs: diffs, netToTrack: netToTrack, netToDiff: netToDiff, tolerance: tol };
  }

  /**
   * 把规则计划写入 EDA getCurrentRuleConfiguration().config 与 getNetRules() 的深拷贝（纯函数）。
   * 保持现有默认规则 isSetDefault 不变，新增规则一律 isSetDefault=false（满足 EDA setDesignRulers 唯一默认校验）。
   * netRules 按官方口径处理：类条目(type=netClass)与 sub 成员各自存规则字段；仅当类内全部成员目标 Track 一致时才同步类条目。
   */
  function buildEdaRulePayload(currentConfig, currentNetRules, plan, opts) {
    opts = opts || {};
    var cfg = JSON.parse(JSON.stringify(currentConfig));
    var nr = JSON.parse(JSON.stringify(Array.isArray(currentNetRules) ? currentNetRules : []));
    if (!cfg.Physics) cfg.Physics = {};
    var trackPhys = cfg.Physics.Track ? cfg.Physics.Track : (cfg.Physics.Track = {});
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
    var expectedDiffValues = {};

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
      expectedDiffValues[d.key] = { wDef: toU(d.wDefMm), sDef: toU(d.sDefMm) };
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

    // 绑定网络到导线规则（Track）：
    // 1) 先递归写叶子/sub 成员的 Track 并记录 expectedBindings（用于逐网络读回核对）
    var netToTrack = plan.netToTrack || {};
    var expectedBindings = {}, expectedClassTrack = {}, classNotes = [];
    function writeLeafRow(row) {
      if (!row || typeof row !== 'object') return;
      if (Array.isArray(row.sub) && row.sub.length) row.sub.forEach(writeLeafRow);
      if (row.name && netToTrack[row.name] && (!row.sub || !row.sub.length)) {
        row.Track = netToTrack[row.name];
        expectedBindings[row.name] = row.Track;
      } else if (row.name && netToTrack[row.name] && Array.isArray(row.sub) && !row.sub.length) {
        row.Track = netToTrack[row.name];
        expectedBindings[row.name] = row.Track;
      }
    }
    nr.forEach(writeLeafRow);

    // 2) 同步 netClass 类条目 Track（官方说明：类规则与子项分别存储，且类级同步会覆盖子项）
    function leafNamesOf(rows, acc) {
      (rows || []).forEach(function (r) {
        if (!r || typeof r !== 'object') return;
        if (Array.isArray(r.sub) && r.sub.length) leafNamesOf(r.sub, acc);
        else if (r.name) acc.push(r.name);
      });
      return acc;
    }
    function syncClassRow(row) {
      if (!row || typeof row !== 'object') return;
      if (Array.isArray(row.sub) && row.sub.length) {
        row.sub.forEach(syncClassRow);
        if (row.type === 'netClass' || row.name) {
          var names = leafNamesOf(row.sub, []);
          var uniq = [];
          names.forEach(function (n) { if (uniq.indexOf(n) < 0) uniq.push(n); });
          var mapped = uniq.filter(function (n) { return !!netToTrack[n]; });
          var tks = {};
          mapped.forEach(function (n) { tks[netToTrack[n]] = true; });
          var tkList = Object.keys(tks);
          if (row.type === 'netClass') {
            if (uniq.length > 0 && mapped.length === uniq.length && tkList.length === 1) {
              row.Track = tkList[0];
              expectedClassTrack[row.name] = tkList[0];
            } else if (mapped.length > 0) {
              classNotes.push('网络类「' + row.name + '」含 ' + uniq.length + ' 个成员（' + mapped.length + ' 个在本次目标中' + (tkList.length > 1 ? '且目标线宽不同' : '') + '）：已写入目标成员 sub 的 Track，保留类条目原 Track（' + (row.Track || '空') + '）以免覆盖未选网络；若 EDA 按类同步规则请在规则管理复核');
            }
          }
        }
      }
    }
    nr.forEach(syncClassRow);

    var missingNets = Object.keys(netToTrack).filter(function (n) { return !expectedBindings[n]; });

    return {
      config: cfg, netRules: nr,
      trackUnit: trackUnit, expectedTrackDefaults: expectedTrackDefaults, expectedDiffValues: expectedDiffValues,
      expectedBindings: expectedBindings, expectedClassTrack: expectedClassTrack, classNotes: classNotes,
      missingNets: missingNets, updatedDefaultDiffKey: updatedDefaultDiffKey
    };
  }

  /* ---------- 工艺对账 ---------- */

  function processChecks(model, analysis, vias, scale, process, opts) {
    opts = opts || {};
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
      var useRefCov = !!(opts.refCoverage || (analysis && analysis.hasRefCoverage));
      var basisNote = '';
      var noPlane, partialRef = [];
      if (useRefCov) {
        var presenceOnly = true;
        controlled.forEach(function (g) { if (g.refGeometryBasis === 'polygon_geometry' || g.refCoveragePct != null) presenceOnly = false; });
        basisNote = presenceOnly ? '（按相邻铜层是否有地铺铜判定；未提供铺铜轮廓，未逐点核查局部挖空）' : '（按相邻铜层实心参考地铜对走线采样点的覆盖率判定）';
        noPlane = controlled.filter(function (g) { return !g.z0 || g.refPlaneMissing; });
        partialRef = controlled.filter(function (g) { return g.refCoveragePct != null && !g.refPlaneMissing && (g.refPartial || g.refCoveragePct < 80); });
      } else {
        basisNote = '（未传入铺铜/参考覆盖数据，仅按叠层介质与 z0 可算性检查，未核查相邻层是否有连续地铜）';
        noPlane = controlled.filter(function (g) { return !g.z0; });
      }
      var p08Status = noPlane.length ? 'FAIL' : partialRef.length ? 'WARN' : 'OK';
      var p08Val = noPlane.length ? noPlane.length + ' 组参考平面缺失或阻抗不可算' : partialRef.length ? partialRef.length + ' 组参考地覆盖不完整' : '全部 ' + controlled.length + ' 组参考平面可用';
      var p08Detail;
      if (noPlane.length) {
        p08Detail = '参考平面缺失或所在层不在叠层铜层中' + basisNote + '：' + noPlane.slice(0, 5).map(function (g) {
          return (g.displayNet || g.net || '(无名)') + '@' + g.layerName + (g.refCoveragePct != null ? '(覆盖 ' + g.refCoveragePct + '%)' : (g.z0 ? '' : '(阻抗不可算)'));
        }).join('、');
      } else if (partialRef.length) {
        p08Detail = partialRef.slice(0, 5).map(function (g) { return (g.displayNet || g.net) + '@' + g.layerName + ' 参考覆盖 ' + g.refCoveragePct + '%（要求 ≥80%）'; }).join('、') + '，存在跨分割/挖空风险';
      } else {
        p08Detail = (useRefCov ? '相邻参考层有连续地参考，可按建议线宽进行阻抗规划' : '叠层介质支持阻抗估算（建议补充铺铜轮廓数据以核查局部跨分割）') + basisNote;
      }
      var badOne = noPlane[0] || partialRef[0];
      add('P08', '阻抗参考平面', '阻抗', p08Status, p08Val,
        useRefCov ? '相邻参考层须有连续地参考（采样覆盖 ≥80% 无缺口）' : '控阻抗网络须有连续参考平面',
        p08Detail,
        badOne ? { kind: 'trace', net: badOne.net, layerId: badOne.layerId, x: badOne.x, y: badOne.y } : null);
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

  // 覆铜填充方式：实心 solid / 网格 hatch / 未知（EDA EPCB_PrimitivePourFillMethod: 'solid' / '45grid' / '90grid'）
  function pourFillKind(pour) {
    var m = String((pour && (pour.fillKind || pour.pourFillMethod)) || '').toLowerCase();
    if (!m) return 'unknown';
    if (m === 'solid') return 'solid';
    if (m.indexOf('grid') >= 0 || m.indexOf('hatch') >= 0 || m.indexOf('mesh') >= 0) return 'hatch';
    if (m === 'unknown') return 'unknown';
    return m;
  }

  /* ---------- 多边形源解析与几何参考平面覆盖（纯 JS，无外部依赖） ---------- */

  // 圆弧插值：在 (x, y) 笛卡尔坐标下从 (x1,y1) 到 (x2,y2) 扫过 angleDeg（负值顺时针），返回不含起点含终点的中间点列
  function arcSamplePoints(x1, y1, angleDeg, x2, y2) {
    var dx = x2 - x1, dy = y2 - y1;
    var c = Math.sqrt(dx * dx + dy * dy);
    if (!(c > 1e-9) || !(isFinite(angleDeg)) || Math.abs(angleDeg) < 1e-9 || Math.abs(angleDeg) >= 360) {
      return [[x2, y2]];
    }
    var theta = angleDeg * Math.PI / 180;
    var phi = Math.atan2(dy, dx);
    var half = theta / 2;
    var d = (c / 2) / Math.tan(half);
    var mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
    // 圆心位于弦中垂线上，方向角 phi + π/2 或 phi - π/2，由 d 正负自动处理
    var cx = mx + d * (-Math.sin(phi));
    var cy = my + d * (Math.cos(phi));
    var a0 = Math.atan2(y1 - cy, x1 - cx);
    var n = Math.max(4, Math.ceil(Math.abs(angleDeg) / 8));
    var pts = [];
    for (var k = 1; k <= n; k++) {
      if (k === n) pts.push([x2, y2]);
      else {
        var a = a0 + theta * (k / n);
        pts.push([cx + Math.cos(a) * Math.sqrt(Math.pow(x1 - cx, 2) + Math.pow(y1 - cy, 2)), cy + Math.sin(a) * Math.sqrt(Math.pow(x1 - cx, 2) + Math.pow(y1 - cy, 2))]);
      }
    }
    return pts;
  }

  function bezierSamplePoints(x1, y1, c1x, c1y, c2x, c2y, x2, y2, n) {
    n = n || 16;
    var pts = [];
    for (var k = 1; k <= n; k++) {
      var t = k / n, u = 1 - t;
      var x = u * u * u * x1 + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * x2;
      var y = u * u * u * y1 + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * y2;
      pts.push([x, y]);
    }
    return pts;
  }

  // 解析单个单多边形源数组 TPCB_PolygonSourceArray（返回闭合环数组，环内点仍是源坐标原值，未乘比例）
  function parseSinglePolygonSource(srcArr) {
    var rings = [], cur = [];
    function flush() {
      if (cur.length >= 3) rings.push(cur.slice());
      cur = [];
    }
    function pushPt(x, y) {
      x = Number(x); y = Number(y);
      if (!isFinite(x) || !isFinite(y)) return;
      var last = cur[cur.length - 1];
      if (!last || Math.abs(last[0] - x) > 1e-9 || Math.abs(last[1] - y) > 1e-9) cur.push([x, y]);
    }
    if (!Array.isArray(srcArr)) return rings;
    var mode = 'L', cx = 0, cy = 0, i = 0;
    while (i < srcArr.length) {
      var t = srcArr[i];
      if (typeof t === 'string') {
        var cmd = t.toUpperCase();
        if (cmd === 'L') { mode = 'L'; i++; continue; }
        if (cmd === 'ARC' || cmd === 'CARC') { mode = cmd; i++; continue; }
        if (cmd === 'C') { mode = 'C'; i++; continue; }
        if (cmd === 'R') {
          // ['R', x, y, width, height, rotation, round]
          var rx = Number(srcArr[i + 1]), ry = Number(srcArr[i + 2]), rw = Number(srcArr[i + 3]), rh = Number(srcArr[i + 4]);
          var rot = Number(srcArr[i + 5]) || 0;
          flush();
          if ([rx, ry, rw, rh].every(isFinite) && rw !== 0 && rh !== 0) {
            var xA = Math.min(rx, rx + rw), xB = Math.max(rx, rx + rw);
            var yA = Math.min(ry, ry + rh), yB = Math.max(ry, ry + rh);
            var corners = [[xA, yA], [xB, yA], [xB, yB], [xA, yB]];
            var ccx = (xA + xB) / 2, ccy = (yA + yB) / 2;
            var rad = -rot * Math.PI / 180; // 顺时针旋转角
            var cs = Math.cos(rad), sn = Math.sin(rad);
            var rotCorners = corners.map(function (p) {
              var dx = p[0] - ccx, dy = p[1] - ccy;
              return [ccx + dx * cs - dy * sn, ccy + dx * sn + dy * cs];
            });
            if (rot) { rings.push(rotCorners); } else { rings.push(corners); }
            cur = [];
          }
          i += 7; continue;
        }
        if (cmd === 'CIRCLE') {
          var ccX = Number(srcArr[i + 1]), ccY = Number(srcArr[i + 2]), cr = Number(srcArr[i + 3]);
          flush();
          if ([ccX, ccY, cr].every(isFinite) && cr > 0) {
            var ringC = [], segs = 48;
            for (var ci = 0; ci < segs; ci++) {
              var ang = 2 * Math.PI * ci / segs;
              ringC.push([ccX + cr * Math.cos(ang), ccY + cr * Math.sin(ang)]);
            }
            rings.push(ringC);
            cur = [];
          }
          i += 4; continue;
        }
        i++; continue;
      }
      if (typeof t === 'number' || !isNaN(Number(t))) {
        if (mode === 'L') {
          pushPt(srcArr[i], srcArr[i + 1]);
          cx = Number(srcArr[i]); cy = Number(srcArr[i + 1]);
          i += 2;
        } else if (mode === 'ARC' || mode === 'CARC') {
          // 官方示例 ['L', 400, 200, 'ARC', 400, 220, 15]：命令后为 endX, endY, arcAngle
          var ex = Number(srcArr[i]), ey = Number(srcArr[i + 1]), ang2 = Number(srcArr[i + 2]);
          if (mode === 'CARC') ang2 = -Math.abs(ang2); // CARC 顺时针约定兜底
          var apts = arcSamplePoints(cx, cy, ang2, ex, ey);
          apts.forEach(function (p) { pushPt(p[0], p[1]); });
          cx = ex; cy = ey;
          i += 3;
        } else if (mode === 'C') {
          var bpts = bezierSamplePoints(cx, cy, Number(srcArr[i]), Number(srcArr[i + 1]), Number(srcArr[i + 2]), Number(srcArr[i + 3]), Number(srcArr[i + 4]), Number(srcArr[i + 5]));
          bpts.forEach(function (p) { pushPt(p[0], p[1]); });
          cx = Number(srcArr[i + 4]); cy = Number(srcArr[i + 5]);
          i += 6;
        } else {
          i++;
        }
      } else {
        i++;
      }
    }
    flush();
    return rings;
  }

  /**
   * 把 EDA IPCB_ComplexPolygon.getSource()/getSourceStrictComplex() 结果解析为毫米（笛卡尔 Y 向上）闭合环数组。
   * opts: { unit: 'mil'|'mm'|'um' (默认 'mil'), ySign: 1|-1 (官方 SVG 坐标 Y 向下转笛卡尔默认 -1) }
   */
  function sourceToRings(source, opts) {
    opts = opts || {};
    var raw = source;
    if (raw && typeof raw.getSourceStrictComplex === 'function') {
      try { raw = raw.getSourceStrictComplex(); } catch (e) { raw = null; }
    } else if (raw && typeof raw.getSource === 'function') {
      try { raw = raw.getSource(); } catch (e2) { raw = null; }
    }
    if (!Array.isArray(raw) || !raw.length) return [];
    var sources = Array.isArray(raw[0]) ? raw : [raw];
    var unit = opts.unit || 'mil';
    var s = unit === 'mm' ? 1 : unit === 'um' ? 0.001 : MIL_TO_MM;
    var ySign = opts.ySign != null ? num(opts.ySign, -1) : -1;
    var allRings = [];
    sources.forEach(function (oneSrc) {
      if (!Array.isArray(oneSrc)) return;
      var rings = parseSinglePolygonSource(oneSrc);
      rings.forEach(function (r) {
        var pts = [];
        r.forEach(function (p) {
          var mx = round(p[0] * s, 4), my = round(p[1] * s * ySign, 4);
          var last = pts[pts.length - 1];
          if (!last || Math.abs(last[0] - mx) > 1e-5 || Math.abs(last[1] - my) > 1e-5) pts.push([mx, my]);
        });
        if (pts.length >= 3) {
          var f = pts[0], l = pts[pts.length - 1];
          if (Math.abs(f[0] - l[0]) < 1e-5 && Math.abs(f[1] - l[1]) < 1e-5) pts.pop();
        }
        if (pts.length >= 3) allRings.push(pts);
      });
    });
    return allRings;
  }

  function pointInRing(x, y, ring) {
    var inside = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-12) + xi)) inside = !inside;
    }
    return inside;
  }

  function normRings(ringsMm) {
    if (!Array.isArray(ringsMm) || !ringsMm.length) return [];
    // 兼容单环 [[x,y],...] 或多环 [[[x,y],...],...]
    if (Array.isArray(ringsMm[0]) && typeof ringsMm[0][0] === 'number') return [ringsMm];
    return ringsMm.filter(function (r) { return Array.isArray(r) && r.length >= 3; });
  }

  function pointInShapeRings(ringsMm, x, y) {
    var rings = normRings(ringsMm);
    // 奇偶规则：外环内 1 次为内；再穿过一个避让孔环（2 次）为外
    var count = 0;
    for (var i = 0; i < rings.length; i++) {
      if (pointInRing(x, y, rings[i])) count++;
    }
    return count % 2 === 1;
  }

  function ringBBox(r) {
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (var i = 0; i < r.length; i++) {
      var x = r[i][0], y = r[i][1];
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    return [x0, y0, x1, y1];
  }

  function ringsListBBox(rings) {
    var box = null;
    rings.forEach(function (r) {
      var b = ringBBox(r);
      if (!box) box = b.slice();
      else {
        box[0] = Math.min(box[0], b[0]); box[1] = Math.min(box[1], b[1]);
        box[2] = Math.max(box[2], b[2]); box[3] = Math.max(box[3], b[3]);
      }
    });
    return box || [0, 0, 0, 0];
  }

  function cross2(ax, ay, bx, by) { return ax * by - ay * bx; }

  function segIntersect(p1, p2, p3, p4) {
    var d1x = p2[0] - p1[0], d1y = p2[1] - p1[1];
    var d2x = p4[0] - p3[0], d2y = p4[1] - p3[1];
    var den = cross2(d1x, d1y, d2x, d2y);
    var sx = p3[0] - p1[0], sy = p3[1] - p1[1];
    if (Math.abs(den) < 1e-12) return false;
    var t = cross2(sx, sy, d2x, d2y) / den;
    var u = cross2(sx, sy, d1x, d1y) / den;
    return t >= -1e-9 && t <= 1 + 1e-9 && u >= -1e-9 && u <= 1 + 1e-9;
  }

  function shapesOverlapRings(ringsA, ringsB) {
    var ra = normRings(ringsA), rb = normRings(ringsB);
    if (!ra.length || !rb.length) return false;
    var ba = ringsListBBox(ra), bb = ringsListBBox(rb);
    if (ba[2] < bb[0] || bb[2] < ba[0] || ba[3] < bb[1] || bb[3] < ba[1]) return false;
    // 顶点互含
    for (var i = 0; i < ra.length; i++) {
      var ringA = ra[i];
      for (var p = 0; p < ringA.length; p++) {
        if (pointInShapeRings(rb, ringA[p][0], ringA[p][1])) return true;
      }
    }
    for (var j = 0; j < rb.length; j++) {
      var ringB = rb[j];
      for (var q = 0; q < ringB.length; q++) {
        if (pointInShapeRings(ra, ringB[q][0], ringB[q][1])) return true;
      }
    }
    // 边相交
    for (var a = 0; a < ra.length; a++) {
      var rA = ra[a];
      for (var b = 0; b < rb.length; b++) {
        var rB = rb[b];
        for (var m = 0, mp = rA.length - 1; m < rA.length; mp = m++) {
          for (var n = 0, np = rB.length - 1; n < rB.length; np = n++) {
            if (segIntersect(rA[mp], rA[m], rB[np], rB[n])) return true;
          }
        }
      }
    }
    return false;
  }

  function normalizeCoverageShape(q, opts) {
    opts = opts || {};
    var layer = Number(q.layer != null ? q.layer : q.layerId);
    if (!isFinite(layer)) return null;
    var net = q.net != null ? String(q.net) : '';
    var isG = q.isGround != null ? !!q.isGround : (net ? isGroundNet(net) : false);
    var fkRaw = q.fillKind != null ? String(q.fillKind).toLowerCase() : pourFillKind(q);
    var fillKind = (fkRaw === 'hatch' || fkRaw === 'grid') ? 'hatch' : (fkRaw === 'unknown' && q.kind === 'fillMesh' ? 'hatch' : 'solid');
    var priority = num(q.priority != null ? q.priority : q.pourPriority, 0);
    var ringsMm = null, hasGeom = false, geomBasis = null;
    if (q.ringsMm && normRings(q.ringsMm).length) {
      ringsMm = normRings(q.ringsMm);
      hasGeom = true; geomBasis = q.geomBasis || 'rings_mm';
    } else if (Array.isArray(q.rectMm) && q.rectMm.length === 4) {
      var x0 = Number(q.rectMm[0]), y0 = Number(q.rectMm[1]), x1 = Number(q.rectMm[2]), y1 = Number(q.rectMm[3]);
      var ax0 = Math.min(x0, x1), ax1 = Math.max(x0, x1), ay0 = Math.min(y0, y1), ay1 = Math.max(y0, y1);
      ringsMm = [[[ax0, ay0], [ax1, ay0], [ax1, ay1], [ax0, ay1]]];
      hasGeom = true; geomBasis = q.geomBasis || 'rect_mm';
    } else if (q.source != null) {
      ringsMm = sourceToRings(q.source, {
        unit: opts.pourCoordUnit || q.pourCoordUnit || 'mil',
        ySign: opts.ySign != null ? num(opts.ySign, -1) : (q.ySign != null ? num(q.ySign, -1) : -1)
      });
      hasGeom = ringsMm.length > 0; geomBasis = q.geomBasis || 'polygon_source';
    }
    // hatch 线宽：优先 lineWidthMm（已转毫米），否则 lineWidth * pourLineWidthScale
    var lwMm = q.lineWidthMm != null ? num(q.lineWidthMm, 0) : (q.lineWidth != null ? num(q.lineWidth, 0) * num(opts.pourLineWidthScale != null ? opts.pourLineWidthScale : q.pourLineWidthScale, 1) : 0);
    return {
      layer: layer, net: net, netKnown: net !== '' && q.netKnown !== false, isGround: isG,
      fillKind: fillKind, priority: priority, preserveSilos: !!q.preserveSilos,
      lineWidthMm: lwMm, ringsMm: ringsMm, hasGeom: hasGeom, geomBasis: geomBasis,
      pourId: q.pourId != null ? String(q.pourId) : null,
      kind: q.kind || (q.fillMode === 2 ? 'plane' : 'pour')
    };
  }

  function pointCoverageState(shapesOnLayer, x, y) {
    var hits = [];
    for (var i = 0; i < shapesOnLayer.length; i++) {
      var s = shapesOnLayer[i];
      if (pointInShapeRings(s.ringsMm, x, y)) hits.push(s);
    }
    if (!hits.length) return { state: 'none', net: null };
    var mp = -Infinity;
    hits.forEach(function (s) { if (s.priority > mp) mp = s.priority; });
    var top = hits.filter(function (s) { return s.priority === mp; });
    var allSolidGround = top.every(function (s) { return s.isGround && s.fillKind === 'solid'; });
    if (allSolidGround) return { state: 'solid_ground', net: top.map(function (s) { return s.net; }).join('/') };
    if (top.some(function (s) { return s.isGround; })) return { state: 'hatch_or_mixed_ground', net: top[0].net };
    return { state: 'other_copper', net: top[0].net };
  }

  /**
   * 计算走线在各层相邻铜层（按 copperOrder 物理顺序的上/下相邻层，不是数值 ID ±1）上的连续地参考覆盖。
   * opts: { copperOrder:[{layerId,name,type}]|copperLayers:[..], shapes|pours:[...], traces:[{net,layer|layerId,x1,y1,x2,y2,x,y}],
   *         coordUnit:'mm'|'mil' (走线坐标单位，默认 'mm'), pourCoordUnit:'mil'|'mm' (source 单位，默认 'mil'),
   *         ySign:-1|1 (默认 -1), pourLineWidthScale, layerNames }
   */
  function computeRefCoverage(opts) {
    opts = opts || {};
    var layerNames = opts.layerNames || {};
    function nm(id, nmGiven) { return nmGiven || layerNames[id] || ('Layer ' + id); }

    var rawOrder = (Array.isArray(opts.copperOrder) && opts.copperOrder.length) ? opts.copperOrder
      : (Array.isArray(opts.copperLayers) && opts.copperLayers.length) ? opts.copperLayers
      : [1, 2];
    var order = rawOrder.map(function (c) {
      if (typeof c === 'number' || typeof c === 'string') {
        var id = Number(c);
        return { layerId: id, name: nm(id, null), type: (opts.layerTypes && opts.layerTypes[id]) || null };
      }
      var lid = Number(c.layerId);
      return { layerId: lid, name: nm(lid, c.name), type: c.type || (opts.layerTypes && opts.layerTypes[lid]) || null };
    }).filter(function (c) { return isFinite(c.layerId); });

    var coordUnit = opts.coordUnit || 'mm';
    var traceScale = coordUnit === 'mil' ? MIL_TO_MM : coordUnit === 'um' ? 0.001 : 1;
    var normOpts = { pourCoordUnit: opts.pourCoordUnit || 'mil', ySign: opts.ySign != null ? num(opts.ySign, -1) : -1, pourLineWidthScale: opts.pourLineWidthScale };
    var shapesNorm = [];
    (opts.shapes || opts.pours || []).forEach(function (q) {
      var s = normalizeCoverageShape(q, normOpts);
      if (s) shapesNorm.push(s);
    });
    var shapesByLayer = {};
    shapesNorm.forEach(function (s) {
      if (!shapesByLayer[s.layer]) shapesByLayer[s.layer] = [];
      shapesByLayer[s.layer].push(s);
    });

    // 缓存每层地铜存在性 & 该层是否有带几何轮廓的铜皮
    var layerMeta = {};
    order.forEach(function (c) {
      var arr = shapesByLayer[c.layerId] || [];
      var hasGround = arr.some(function (s) { return s.isGround; });
      var hasGeomAny = arr.some(function (s) { return s.hasGeom; });
      var groundLayersHasGeom = arr.some(function (s) { return s.isGround && s.hasGeom; });
      layerMeta[c.layerId] = { shapes: arr, hasGround: hasGround, hasGeomAny: hasGeomAny, groundHasGeom: groundLayersHasGeom };
    });

    // 走线采样点（mm）
    var tracesByLayer = {};
    var totalTraces = 0;
    (opts.traces || []).forEach(function (t) {
      var layer = Number(t.layer != null ? t.layer : t.layerId);
      if (!isFinite(layer)) return;
      var net = String(t.net || '');
      var pts = [];
      var hasSeg = t.x1 != null && t.y1 != null && t.x2 != null && t.y2 != null && [t.x1, t.y1, t.x2, t.y2].every(function (v) { return isFinite(Number(v)); });
      if (hasSeg) {
        var x1 = Number(t.x1) * traceScale, y1 = Number(t.y1) * traceScale;
        var x2 = Number(t.x2) * traceScale, y2 = Number(t.y2) * traceScale;
        var len = Math.sqrt(Math.pow(x2 - x1, 2) + Math.pow(y2 - y1, 2));
        var n = Math.max(2, Math.min(num(opts.maxSamplesPerTrace, 32), Math.ceil(len / 0.5)));
        for (var k = 0; k < n; k++) {
          var u = (k + 0.5) / n;
          pts.push([x1 + (x2 - x1) * u, y1 + (y2 - y1) * u]);
        }
      } else if (t.x != null && t.y != null && isFinite(Number(t.x)) && isFinite(Number(t.y))) {
        pts.push([Number(t.x) * traceScale, Number(t.y) * traceScale]);
      }
      if (!pts.length) return;
      totalTraces++;
      if (!tracesByLayer[layer]) tracesByLayer[layer] = { all: [], byNet: {} };
      if (!tracesByLayer[layer].byNet[net]) tracesByLayer[layer].byNet[net] = [];
      tracesByLayer[layer].byNet[net] = tracesByLayer[layer].byNet[net].concat(pts);
      tracesByLayer[layer].all = tracesByLayer[layer].all.concat(pts);
    });

    function computeEntryForPoints(layerId, pts) {
      var idx = -1;
      for (var i = 0; i < order.length; i++) if (order[i].layerId === layerId) { idx = i; break; }
      if (idx < 0) {
        return { layer: layerId, sampleCount: pts.length, coveragePct: null, missing: true, partial: false, geometryBasis: 'layer_not_in_stack', inStack: false, refGroundNets: [], adjacent: [] };
      }
      var adjList = [];
      if (idx > 0) adjList.push(order[idx - 1]);
      if (idx < order.length - 1) adjList.push(order[idx + 1]);

      var adjacent = adjList.map(function (a) {
        var m = layerMeta[a.layerId] || { hasGround: false, hasGeomAny: false };
        return { layerId: a.layerId, name: a.name, type: a.type, hasGround: m.hasGround, hasGeom: m.hasGeomAny };
      });

      var usePolygon = adjList.some(function (a) { var m = layerMeta[a.layerId]; return m && m.hasGeomAny; });
      var allRefPts = 0, groundPts = 0;
      var refNetCount = {}, refLayerIds = {};

      if (usePolygon && pts.length) {
        // 预先解析每个相邻层在 pts 上的点状态
        var adjStates = adjList.map(function (a) {
          var arr = (layerMeta[a.layerId] && layerMeta[a.layerId].shapes) || [];
          var layGRef = false;
          return {
            layerId: a.layerId,
            states: pts.map(function (pt) {
              var st = pointCoverageState(arr, pt[0], pt[1]);
              if (st.state === 'solid_ground') layGRef = true;
              return st;
            })
          };
        });
        // 相邻层汇总 hasGround 按采样区域是否有实心/地铜更新（存在高优先级覆盖切分时以采样结果为准）
        adjacent.forEach(function (ad) {
          var hit = adjStates.find(function (as) { return as.layerId === ad.layerId; });
          if (hit && hit.states.some(function (st) { return st.state === 'solid_ground' || st.state === 'hatch_or_mixed_ground'; })) ad.groundAtTrace = true;
        });
        pts.forEach(function (pt, pi) {
          allRefPts++;
          var anySolid = false;
          adjStates.forEach(function (as) {
            var st = as.states[pi];
            if (st.state === 'solid_ground') {
              if (!anySolid) refLayerIds[as.layerId] = true;
              anySolid = true;
              if (st.net) refNetCount[st.net] = (refNetCount[st.net] || 0) + 1;
            }
          });
          if (anySolid) groundPts++;
        });
        var cov = allRefPts ? round(groundPts / allRefPts * 100, 1) : 0;
        return {
          layer: layerId, sampleCount: allRefPts,
          coveragePct: cov,
          missing: cov < 20,
          partial: cov >= 20 && cov < 80,
          geometryBasis: 'polygon_geometry',
          inStack: true,
          refGroundNets: Object.keys(refNetCount),
          refLayerIds: Object.keys(refLayerIds).map(Number),
          adjacent: adjacent
        };
      }

      // 回退：相邻层铺铜存在判定（无多边形轮廓）
      var anyGroundAdj = adjList.some(function (a) { return layerMeta[a.layerId] && layerMeta[a.layerId].hasGround; });
      var gAdjIds = adjList.filter(function (a) { return layerMeta[a.layerId] && layerMeta[a.layerId].hasGround; }).map(function (a) { return a.layerId; });
      return {
        layer: layerId, sampleCount: allRefPts,
        coveragePct: null,
        missing: !anyGroundAdj,
        partial: false,
        geometryBasis: 'layer_presence',
        inStack: true,
        refGroundNets: [],
        refLayerIds: gAdjIds,
        adjacent: adjacent
      };
    }

    var byNetLayer = {}, byLayer = {};
    order.forEach(function (c) {
      var tb = tracesByLayer[c.layerId];
      if (!tb) return;
      byLayer[c.layerId] = computeEntryForPoints(c.layerId, tb.all);
      Object.keys(tb.byNet).forEach(function (net) {
        byNetLayer[c.layerId + '|' + net] = computeEntryForPoints(c.layerId, tb.byNet[net]);
        byNetLayer[c.layerId + '|' + net].net = net;
      });
    });

    return {
      byNetLayer: byNetLayer, byLayer: byLayer, copperOrder: order,
      shapes: shapesNorm,
      meta: {
        coordUnit: coordUnit, pourCoordUnit: opts.pourCoordUnit || 'mil',
        ySign: opts.ySign != null ? num(opts.ySign, -1) : -1,
        coordCalibrated: opts.coordCalibrated != null ? !!opts.coordCalibrated : null,
        pourSourceBasis: opts.pourSourceBasis || 'unknown'
      }
    };
  }

  /* 板子铺地质量与阻抗参考平面检查（相邻参考平面真实覆盖版）。
     核心口径：查「控阻抗走线所在铜层的相邻铜层（物理顺序上/下层）有没有连续实心参考地」，不重复 EDA DRC。
     input: {
       pours/shapes: [...], traces: [{net, layer, x, y, x1, y1, x2, y2}],
       copperOrder: [{layerId, name, type}], copperLayers: [...], layerNames: {...},
       controlledNets: [...], drc, process, refCoverage（可选预计算结果）,
       traceCoordUnit ('mm'|'mil'), pourCoordUnit ('mil'|'mm'), ySign, incompleteStackup
     } */
  function boardAudit(input) {
    var inp = input || {};
    var rawPours = Array.isArray(inp.pours) ? inp.pours : [];
    var shapesInput = Array.isArray(inp.shapes) ? inp.shapes : rawPours;
    var traces = Array.isArray(inp.traces) ? inp.traces : [];
    var copperLayers = Array.isArray(inp.copperLayers) && inp.copperLayers.length ? inp.copperLayers.slice() : [1, 2];
    var controlled = Array.isArray(inp.controlledNets) ? inp.controlledNets.map(String) : [];
    var drc = inp.drc || null;
    var p = mergeProcess(inp.process || DEFAULT_PROCESS, {});

    var layerName = {};
    if (inp.layerNames && typeof inp.layerNames === 'object') {
      Object.keys(inp.layerNames).forEach(function (k) { layerName[Number(k)] = inp.layerNames[k]; });
    }
    var copperOrder = (Array.isArray(inp.copperOrder) && inp.copperOrder.length)
      ? inp.copperOrder.map(function (c) {
        if (typeof c === 'number') return { layerId: c, name: layerName[c] || ('第 ' + c + ' 层') };
        return { layerId: Number(c.layerId), name: c.name || layerName[Number(c.layerId)] || ('第 ' + c.layerId + ' 层'), type: c.type || null };
      })
      : copperLayers.map(function (l) { return { layerId: Number(l), name: layerName[Number(l)] || ('第 ' + l + ' 层') }; });
    function lname(l) { return layerName[l] || (copperOrder.find(function (c) { return c.layerId === Number(l); }) || {}).name || ('第 ' + l + ' 层'); }

    var refCov = inp.refCoverage || computeRefCoverage({
      copperOrder: copperOrder,
      shapes: shapesInput,
      traces: traces.map(function (t) {
        return { net: t.net, layer: t.layer != null ? t.layer : t.layerId, x: t.x, y: t.y, x1: t.x1, y1: t.y1, x2: t.x2, y2: t.y2 };
      }),
      coordUnit: inp.traceCoordUnit || inp.coordUnit || 'mm',
      pourCoordUnit: inp.pourCoordUnit || 'mil',
      ySign: inp.ySign != null ? inp.ySign : -1,
      pourLineWidthScale: inp.pourLineWidthScale != null ? inp.pourLineWidthScale : 1,
      coordCalibrated: inp.coordCalibrated != null ? inp.coordCalibrated : (inp.meta && inp.meta.coordCalibrated),
      pourSourceBasis: inp.pourSourceBasis
    });

    var items = [];
    function add(id, title, level, category, detail, impact, evidence) {
      items.push({ id: id, title: title, level: level, category: category, detail: detail, impact: impact || '', evidence: evidence || null });
    }

    // 用归一化 shape 统计铺地（支持 Pour + 内电层 Fill/实心 Fill，避免内电层被漏判成无地）
    var normShapes = refCov.shapes || shapesInput.map(function (q) { return normalizeCoverageShape(q, { pourLineWidthScale: inp.pourLineWidthScale }); });
    var pourByLayer = {};
    normShapes.forEach(function (s) {
      if (!pourByLayer[s.layer]) pourByLayer[s.layer] = [];
      pourByLayer[s.layer].push(s);
    });
    var groundShapes = normShapes.filter(function (s) { return s.isGround; });
    var groundNetNames = [];
    groundShapes.forEach(function (s) { if (s.net && groundNetNames.indexOf(s.net) < 0) groundNetNames.push(s.net); });
    var layerHasGround = {};
    copperOrder.forEach(function (c) { layerHasGround[c.layerId] = !!(normShapes.filter(function (s) { return s.layer === c.layerId && s.isGround; }).length); });

    var ctrlSet = {};
    controlled.forEach(function (n) { ctrlSet[String(n)] = true; });
    var ctrlLayers = {}, ctrlNetLayers = {};
    traces.forEach(function (t) {
      var net = String(t.net || '');
      if (!ctrlSet[net]) return;
      var layer = Number(t.layer != null ? t.layer : t.layerId) || 0;
      ctrlLayers[layer] = (ctrlLayers[layer] || 0) + 1;
      if (!ctrlNetLayers[net]) ctrlNetLayers[net] = {};
      ctrlNetLayers[net][layer] = (ctrlNetLayers[net][layer] || 0) + 1;
    });
    var orderIdxOf = function (l) { var k = copperOrder.findIndex(function (c) { return c.layerId === Number(l); }); return k < 0 ? 999 : k; };
    var ctrlLayerKeys = Object.keys(ctrlLayers).map(Number).sort(function (a, b) { return orderIdxOf(a) - orderIdxOf(b) || a - b; });

    // 受控网络各 (layer, net) 的参考覆盖表（只统计真实存在受控走线的组合）
    var ctrlEntries = [];
    ctrlLayerKeys.forEach(function (l) {
      Object.keys(ctrlNetLayers).forEach(function (net) {
        if (!ctrlNetLayers[net][l]) return;
        var ce = refCov.byNetLayer[l + '|' + net] || { layer: l, net: net, missing: true, partial: false, coveragePct: null, geometryBasis: 'layer_not_in_stack', refGroundNets: [], adjacent: [] };
        ctrlEntries.push(ce);
      });
    });

    function fmtCov(e) {
      return e.coveragePct != null ? e.coveragePct + '%' : (e.missing ? '0%（相邻层无地铺铜）' : '相邻层有地');
    }

    // G01：相邻参考平面真实覆盖
    if (!ctrlLayerKeys.length) {
      add('G01', '未识别到控阻抗走线', 'WARN', '参考平面',
        '当前没有识别出需要控阻抗的网络，本项跳过',
        '如需检查参考平面，请先在「线宽规划」里给网络设目标阻抗，或用「自定义目标」手动指定');
    } else {
      var missingEntries = ctrlEntries.filter(function (e) { return e.missing; });
      var partialEntries = ctrlEntries.filter(function (e) { return !e.missing && e.partial; });
      var hasPolygon = ctrlEntries.some(function (e) { return e.geometryBasis === 'polygon_geometry'; });
      if (missingEntries.length) {
        var badLayersTxt = ctrlLayerKeys.filter(function (l) { return missingEntries.some(function (e) { return e.layer === l; }); }).map(function (l) {
          var netsL = missingEntries.filter(function (e) { return e.layer === l; }).map(function (e) { return e.net; }).filter(function (v, i, a) { return a.indexOf(v) === i; });
          var sampleE = missingEntries.find(function (e) { return e.layer === l; });
          var adjTxt = (sampleE.adjacent || []).map(function (a) { return a.name + (a.hasGround ? '(有地铜但局部覆盖不足)' : '(无地铜)'); }).join('、');
          return lname(l) + '（网络 ' + netsL.slice(0, 3).join('/') + '；相邻层：' + (adjTxt || '无相邻铜层') + '）';
        }).join('；');
        add('G01', '控阻抗走线相邻参考平面缺失/严重断裂', 'FAIL', '参考平面',
          badLayersTxt + '：走线下方实心参考地覆盖不足 20% 或相邻层无地铜',
          '查的是走线所在层的「相邻铜层」（上方/下方物理邻层）是否有连续地参考，不要求走线所在层自身铺地。相邻层无地或参考大面积断裂 → 回流路径绕远、阻抗失控、EMI 变差；嘉立创 DRC 只查间距短路，不查这一项。',
          { kind: 'layer', layer: missingEntries[0].layer });
      } else if (partialEntries.length) {
        add('G01', '部分控阻抗走线参考地局部不完整', 'WARN', '参考平面',
          partialEntries.slice(0, 5).map(function (e) { return e.net + '@' + lname(e.layer) + '（覆盖率 ' + e.coveragePct + '%）'; }).join('、') + '：采样点下方实心参考覆盖在 20%–80% 区间',
          '参考铜皮局部挖空、分割线穿过走线下方或被更高优先级非地覆铜覆盖，会造成局部回流路径不连续。建议调整走线避开分割缝隙，或修补相邻参考层地铜。',
          { kind: 'layer', layer: partialEntries[0].layer });
      } else if (!hasPolygon) {
        add('G01', '控阻抗走线层相邻铜层均有地铜', 'OK', '参考平面',
          ctrlLayerKeys.map(lname).join('、') + ' 的相邻物理铜层均检测到地网络铺铜（本次按相邻层铺铜存在性判定，未提供铺铜轮廓逐点核查覆盖率）',
          '相邻层存在参考地平面；若走线跨越局部挖空区域，建议补充轮廓数据或在 EDA 中核对。');
      } else {
        var covs = ctrlEntries.map(function (e) { return e.coveragePct; }).filter(function (v) { return v != null; });
        var minC = Math.min.apply(null, covs), maxC = Math.max.apply(null, covs);
        add('G01', '控阻抗走线相邻参考平面覆盖良好', 'OK', '参考平面',
          ctrlLayerKeys.map(lname).join('、') + ' 上的受控走线采样点下方相邻层实心参考地覆盖率 ' + minC + '%–' + maxC + '%（均 ≥80%）',
          '参考平面连续，利于控制阻抗稳定与短回流路径（口径：按 EDA 轮廓采样判定，不模拟蚀刻与铜厚公差）。');
      }
    }

    // G02：地网络是否分裂
    if (groundNetNames.length > 1) {
      var firstGroundLayer = null;
      groundNetNames.forEach(function (n) {
        var hit = groundShapes.find(function (s) { return s.net === n; });
        if (hit && firstGroundLayer == null) firstGroundLayer = hit.layer;
      });
      add('G02', '存在多个独立地网络分别铺铜', 'WARN', '地完整性',
        '检测到 ' + groundNetNames.length + ' 个地类网络：' + groundNetNames.join('、'),
        '多个地各自铺铜时，若没有在单点（0Ω 电阻 / 磁珠 / 单点连接）连好，其中一块地会浮空 → 参考平面电位漂移、模拟信号被数字噪声干扰、ESD 泄放路径不通。请确认这是设计意图且已单点连通。',
        firstGroundLayer != null ? { kind: 'layer', layer: firstGroundLayer } : null);
    } else if (groundNetNames.length === 1) {
      add('G02', '地网络单一，无地分裂风险', 'OK', '地完整性', '全板仅 ' + groundNetNames[0] + ' 一个地网络', '');
    } else {
      add('G02', '整板未检测到地网络铜皮/铺铜', 'FAIL', '地完整性',
        '在覆铜（Pour）、敷铜结果（Poured）与内电层填充（Plane/Fill）中均未找到地类网络',
        '没有地平面 → 所有控阻抗线都失去参考平面，回流只能走细走线，EMI 与信号完整性会明显劣化');
    }

    // G03：地覆铜填充方式（只针对地铜，不把非地铜算进「全部实心」）
    var hatchGrounds = groundShapes.filter(function (s) { return s.fillKind === 'hatch'; });
    if (hatchGrounds.length) {
      add('G03', '地铺铜使用了网格填充（hatch/grid）', 'WARN', '参考平面',
        Array.from(new Set(hatchGrounds.map(function (s) { return s.net; }))).join('、') + ' 在 ' + hatchGrounds.map(function (s) { return lname(s.layer); }).filter(function (v, i, a) { return a.indexOf(v) === i; }).join('、') + ' 含网格填充（' + hatchGrounds.length + ' 处）',
        '网格铜在地网络下方形成非连续参考面，阻抗会偏高且不一致；控阻抗区域的参考层建议改为实心（solid）填充');
    } else if (groundShapes.length) {
      add('G03', '地铺铜均为实心填充', 'OK', '参考平面',
        '地网络铺铜均为实心（solid）填充（非地网络铺铜不计入本项统计）', '');
    } else {
      add('G03', '无可核查的地铺铜填充方式', 'WARN', '参考平面', '未读取到地网络铺铜，无法核查实心/网格设置', '先确认铺铜与内电层网络归属已正确读取');
    }

    // G04：保留孤岛（对所有覆铜统计）
    var siloPours = (rawPours.length ? rawPours : normShapes).filter(function (q) { return q.preserveSilos; });
    if (siloPours.length) {
      add('G04', '覆铜开启了「保留孤岛」', 'WARN', '地完整性',
        siloPours.length + ' 块覆铜保留孤岛铜（preserveSilos=true）',
        '被走线完全包围、未可靠接地的孤立铜皮会像天线一样耦合噪声；一般应关闭保留孤岛让其自动清除');
    } else {
      add('G04', '未开启保留孤岛铜', 'OK', '地完整性',
        rawPours.length ? '所有覆铜均关闭「保留孤岛」（preserveSilos=false）' : '未发现开启保留孤岛的覆铜', '');
    }

    // G05：同层不同父覆铜之间的地铜重叠与优先级冲突（同一父 Pour 被隔离出的多个铜岛天然不相交，不参与互查）
    var overlapConflicts = [], samePrioOverlaps = [], unverifiedMultiPrio = [];
    function pushUniq(arr, s) { if (arr.indexOf(s) < 0) arr.push(s); }
    var groundByLayer = {};
    groundShapes.forEach(function (s) { if (!groundByLayer[s.layer]) groundByLayer[s.layer] = []; groundByLayer[s.layer].push(s); });
    Object.keys(groundByLayer).forEach(function (lk) {
      var l = Number(lk), list = groundByLayer[l];
      if (list.length < 2) return;
      for (var i = 0; i < list.length; i++) {
        for (var j = i + 1; j < list.length; j++) {
          var a = list[i], b = list[j];
          if (a.pourId != null && b.pourId != null && String(a.pourId) === String(b.pourId)) continue;
          if (!a.hasGeom || !b.hasGeom) {
            if (a.priority !== b.priority) pushUniq(unverifiedMultiPrio, lname(l) + '（' + a.net + ' 优先级 ' + a.priority + ' / ' + b.net + ' 优先级 ' + b.priority + '）');
            continue;
          }
          if (shapesOverlapRings(a.ringsMm, b.ringsMm)) {
            if (a.priority !== b.priority) pushUniq(overlapConflicts, lname(l) + ' 上 ' + a.net + '(优先级 ' + a.priority + ') 与 ' + b.net + '(优先级 ' + b.priority + ') 铜皮轮廓重叠');
            else pushUniq(samePrioOverlaps, lname(l) + ' 上 ' + a.net + ' 与 ' + b.net + '(同为优先级 ' + a.priority + ') 铜皮轮廓重叠');
          }
        }
      }
    });
    if (overlapConflicts.length || samePrioOverlaps.length) {
      add('G05', '同层多块地覆铜存在几何重叠/优先级切分', 'WARN', '地完整性',
        overlapConflicts.concat(samePrioOverlaps).slice(0, 4).join('；'),
        'EDA 按优先级合并重叠覆铜：低优先级地在重叠区会被高优先级网络取代。已用多边形相交检测确认存在真实重叠；若重叠边界切在控阻抗线下方，可能改变局部参考地网络（见 G01 覆盖率）。',
        null);
    } else if (unverifiedMultiPrio.length) {
      add('G05', '同层存在不同优先级地覆铜（未提供轮廓，重叠未核实）', 'WARN', '地完整性',
        unverifiedMultiPrio.slice(0, 3).join('；'),
        '因未获取这些覆铜的多边形轮廓，无法判定它们是否几何重叠。为避免误判，本项不作「已切出缺口」结论，建议在 EDA 中高亮核对或重新读取铺铜轮廓。');
    } else {
      add('G05', '同层地覆铜无重叠切分冲突', 'OK', '地完整性',
        normShapes.some(function (s) { return s.hasGeom; }) ? '同层多块地覆铜的多边形轮廓无相互重叠（已做真实几何相交检测），不同优先级不会互相切分' : '未发现需要裁决的同层不同优先级地覆铜重叠', '');
    }

    // G06：跨层换线参考连续性（比相邻参考层网络与缺失情况）
    var multiLayerNets = [], crossMissing = [], crossSwitch = [];
    Object.keys(ctrlNetLayers).forEach(function (n) {
      var ls = Object.keys(ctrlNetLayers[n]).map(Number).sort(function (a, b) { return orderIdxOf(a) - orderIdxOf(b); });
      if (ls.length > 1) {
        multiLayerNets.push(n + '（' + ls.map(lname).join(' → ') + '）');
        var refNetsPerL = {};
        ls.forEach(function (l) {
          var ce = refCov.byNetLayer[l + '|' + n];
          if (!ce || ce.missing) crossMissing.push(n + ' 在 ' + lname(l) + ' 缺少相邻地参考');
          else if (ce.refGroundNets && ce.refGroundNets.length) refNetsPerL[l] = ce.refGroundNets.slice().sort().join('+');
        });
        var rVals = [];
        Object.keys(refNetsPerL).forEach(function (l) { if (rVals.indexOf(refNetsPerL[l]) < 0) rVals.push(refNetsPerL[l]); });
        if (rVals.length > 1) crossSwitch.push(n + ' 跨层参考地发生变化：' + ls.map(function (l) { return refNetsPerL[l] ? lname(l) + '(' + refNetsPerL[l] + ')' : lname(l); }).join(' → '));
      }
    });
    if (crossMissing.length) {
      add('G06', '控阻抗线换层后丢失相邻地参考', 'FAIL', '参考平面', crossMissing.slice(0, 5).join('；'),
        '控阻抗线经换层后若失去相邻地参考层，回流回路在换层处被迫绕路，是阻抗突变、反射与辐射的主要来源');
    } else if (crossSwitch.length) {
      add('G06', '控阻抗线跨层参考地网络切换', 'WARN', '参考平面', crossSwitch.slice(0, 4).join('；'),
        '参考地从一种地网络换到另一种（如 AGND→GND），跨分割回流需借助单点连接桥/换层电容；纯 GND→GND 换参考层只需在信号换层孔旁放置地回流过孔');
    } else if (multiLayerNets.length) {
      add('G06', '控阻抗线跨层参考平面连续', 'OK', '参考平面',
        '跨层走线：' + multiLayerNets.slice(0, 4).join('；') + '，各层相邻参考地连续且参考网络一致',
        '提醒：信号换层过孔附近建议配套放置地过孔（回流 via），缩短换层回流路径（本工具不做 DRC 打孔数量强制判定）');
    } else {
      add('G06', '控阻抗线无跨层换层或未跨层', 'OK', '参考平面',
        ctrlLayerKeys.length ? '受控走线均未跨多个铜层换层' : '无受控跨层走线', '');
    }

    // G07：网格铜线宽工艺核查（mm 单位统一：优先 lineWidthMm；Poured 网格线段按父 Pour 线宽 mm 计入 gridStrokeWidthsMm）
    var hatchShapes = normShapes.filter(function (s) { return s.fillKind === 'hatch'; });
    var strokeLws = Array.isArray(inp.gridStrokeWidthsMm) ? inp.gridStrokeWidthsMm.filter(function (v) { return Number(v) > 0; }).map(Number) : [];
    var allHatchLws = hatchShapes.map(function (s) { return s.lineWidthMm; }).concat(strokeLws);
    var thinLws = allHatchLws.filter(function (w) { return w > 0 && w < p.minTraceMm - 1e-6; });
    if (thinLws.length) {
      add('G07', '网格覆铜线宽低于工艺下限', 'WARN', '工艺',
        '检测到 ' + thinLws.length + ' 处网格铜线宽偏细（代表值 ' + round(thinLws[0], 4) + ' mm）低于当前工艺最小线宽 ' + p.minTraceMm + ' mm（均按 mm 单位比较）',
        '低于工艺下限的网格铜蚀刻后容易断线，铺铜会变得不连续，参考平面出现裂缝');
    } else if (allHatchLws.length) {
      add('G07', '网格覆铜线宽满足工艺下限', 'OK', '工艺',
        '已核查的网格铜线宽（含 ' + strokeLws.length + ' 处网格线段统计）均 ≥ ' + p.minTraceMm + ' mm（mm 单位核查）', '');
    } else {
      add('G07', '无网格覆铜线宽风险', 'OK', '工艺', '未发现网格（hatch/grid）填充铺铜', '');
    }

    // G08：只提示 EDA 自身 DRC 状态（不重复做电气检查）
    if (drc && drc.realTime === false) {
      add('G08', '嘉立创实时 DRC 未开启', 'WARN', '提示',
        'EDA 的实时 DRC 当前是关闭状态',
        '本工具不重复做间距 / 短路 / 未连接这类电气检查（嘉立创 DRC 更权威）。建议在 EDA 里打开实时 DRC，再配合本页的参考平面检查一起用。');
    } else {
      add('G08', drc && drc.realTime ? '嘉立创实时 DRC 已开启' : '嘉立创实时 DRC 状态未读取', 'OK', '提示',
        drc && drc.realTime ? '电气规则（间距 / 短路 / 未连接）交由嘉立创 DRC 负责，本页只查它不查的相邻参考平面' : '未获取到实时 DRC 开关状态（不影响上方参考平面几何检查）', '');
    }

    // G09：各控阻抗层的参考平面来源汇总（替代「要求每个地铺满所有信号层」的错误规则）
    if (inp.incompleteStackup) {
      add('G09', '叠层内层介质厚度含估算值，参考层映射需复核', 'WARN', '叠层提示',
        '当前叠层含未在 getStackup() 刷新的内层（厚度按板厚均摊估算），参考层顺序已按激活铜层排列',
        '内层介质厚度估算会影响 Z0 线宽建议精度；在 EDA 中打开层管理器确认内层叠构后点「重新读取」可拿到更准确数值。');
    } else if (ctrlLayerKeys.length) {
      var refSummaryLines = ctrlLayerKeys.map(function (l) {
        var e0 = ctrlEntries.find(function (e) { return e.layer === l && e.refLayerIds && e.refLayerIds.length; });
        if (!e0) {
          var anyE = ctrlEntries.find(function (e) { return e.layer === l; });
          return lname(l) + '：' + (anyE && anyE.adjacent && anyE.adjacent.length ? '参考相邻层 ' + anyE.adjacent.map(function (a) { return a.name + (a.hasGround ? '(有地)' : '(非地/无地铜)'); }).join('、') : '无相邻层');
        }
        return lname(l) + ' ← 参考 ' + e0.refLayerIds.map(function (id) { return lname(id); }).join(' / ');
      });
      var hasMiss = ctrlEntries.some(function (e) { return e.missing; });
      add('G09', hasMiss ? '部分控阻抗层缺少相邻参考来源' : '控阻抗层相邻参考来源清晰', hasMiss ? 'WARN' : 'OK', '参考平面',
        refSummaryLines.slice(0, 6).join('；'),
        '阻抗参考来自走线相邻的铜层（如 4 层 Top 走线参考 Inner1 GND、Bottom 走线参考 Inner2 GND），不要求地平面铺满所有信号层。', null);
    } else {
      add('G09', '参考来源汇总跳过', 'OK', '参考平面', '无受控走线可汇总', '');
    }

    var fail = items.filter(function (i) { return i.level === 'FAIL'; }).length;
    var warn = items.filter(function (i) { return i.level === 'WARN'; }).length;
    var ok = items.filter(function (i) { return i.level === 'OK'; }).length;

    return {
      items: items, fail: fail, warn: warn, ok: ok,
      status: fail ? 'FAIL' : warn ? 'WARN' : 'OK',
      refCoverage: refCov,
      summary: {
        pourCount: rawPours.length || normShapes.length,
        groundNets: groundNetNames,
        groundGaps: [],
        poursPerLayer: copperOrder.map(function (c) {
          var lid = Number(c.layerId);
          var layerPours = rawPours.filter(function (q) { return Number(q.layer != null ? q.layer : q.layerId) === lid; });
          var arr = pourByLayer[lid] || [];
          var uniqNets = [], pidMap = {};
          arr.forEach(function (s) {
            var n = s.net || '';
            if (n && uniqNets.indexOf(n) < 0) uniqNets.push(n);
            if (s.pourId != null) pidMap[s.pourId] = true;
          });
          layerPours.forEach(function (q) {
            var n = q.net || '';
            if (n && uniqNets.indexOf(n) < 0) uniqNets.push(n);
          });
          var distinctPours = Object.keys(pidMap).length || layerPours.length || (arr.length ? arr.length : 0);
          return { layer: lid, name: lname(lid), count: layerPours.length || distinctPours, copperIslands: arr.length, nets: uniqNets };
        }).filter(function (p) { return p.count > 0 || p.copperIslands > 0; }),
        layerHasGround: layerHasGround,
        controlledNets: controlled.slice(),
        controlledLayers: ctrlLayerKeys.map(function (l) {
          var miss = ctrlEntries.some(function (e) { return e.layer === l && e.missing; });
          var part = ctrlEntries.some(function (e) { return e.layer === l && e.partial; });
          var covList = ctrlEntries.filter(function (e) { return e.layer === l && e.coveragePct != null; }).map(function (e) { return e.coveragePct; });
          return { layer: l, name: lname(l), traces: ctrlLayers[l], hasGround: !!layerHasGround[l], refOk: !miss && !part, refMissing: miss, coveragePct: covList.length ? Math.min.apply(null, covList) : null };
        })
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
    if (data.fallbackStack) {
      lines.push('> **重要提示：未读取到 PCB 真实叠层，规划与阻抗结论已暂停（本报告不使用内置演示叠层冒充实际工程）。**');
      lines.push('');
    }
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
      var showGroups = data.showAll ? data.analysis.groups : (data.analysis.controlled || []);
      (data.analysis.candidates || []).forEach(function (g) { if (showGroups.indexOf(g) < 0 && data.showAll) showGroups.push(g); });
      showGroups.forEach(function (g) {
        var curZText = g.kind === 'diff' ? ('差分 ' + (g.zDiff != null ? g.zDiff : '-') + 'Ω / 单端 ' + (g.z0 != null ? g.z0 : '-') + 'Ω（间距 ' + round((g.sRefMm || 0.1524) / MIL_TO_MM, 1) + 'mil）') : (g.z0 == null ? '-' : g.z0 + 'Ω');
        var sugText = g.kind === 'diff' && g.suggestSMil != null ? (g.suggestMil + ' / ' + g.suggestSMil + ' mil(w/s)') : (g.suggestMil != null ? g.suggestMil + ' mil' : '-');
        var tgtText = g.kind === 'diff' && g.targetDiff ? ('差分 ' + g.targetDiff + 'Ω') : g.target ? (g.kind === 'candidate' ? '候选 ' + g.target + 'Ω(待确认)' : g.target + 'Ω') : '-';
        var stText = g.kind === 'none' ? '不控' : g.kind === 'candidate' ? '候选待确认' : g.status;
        lines.push('| ' + (g.displayNet || g.net || '(无名)') + ' | ' + g.layerName + ' | ' + g.widthMil + ' | ' + curZText + ' | ' + tgtText + ' | ' + sugText + ' | ' + stText + ' |');
      });
      lines.push('');
      if (data.analysis.candidates && data.analysis.candidates.length) {
        lines.push('- 候选待确认网络（未计入应控达标统计，需在面板确认目标后再控）：' + data.analysis.candidates.map(function (g) { return (g.displayNet || g.net) + '@' + g.layerName + '（建议参考 ' + g.target + 'Ω' + (g.suggestMil ? '，线宽约 ' + g.suggestMil + 'mil' : '') + '）'; }).join('；'));
        lines.push('');
      }
    }
    if (data.checks && data.checks.checks) {
      lines.push('## 4. 工艺对账');
      data.checks.checks.forEach(function (c) { lines.push('- [' + c.status + '] **' + c.title + '**：当前 ' + c.value + ' / 要求 ' + c.limit + ' — ' + c.detail); });
      lines.push('');
    }
    if (data.audit && data.audit.items) {
      lines.push('### 4.1 参考平面与铺地体检（板子体检）');
      data.audit.items.forEach(function (it) { lines.push('- [' + it.level + '] **' + it.id + ' ' + it.title + '**：' + it.detail + (it.impact ? '（说明：' + it.impact + '）' : '')); });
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
    sourceToRings: sourceToRings, pointInRing: pointInRing, shapesOverlapRings: shapesOverlapRings, computeRefCoverage: computeRefCoverage,
    planStackups: planStackups, compareStackupOptions: compareStackupOptions,
    planRuleGeneration: planRuleGeneration, buildEdaRulePayload: buildEdaRulePayload,
    buildMarkdownReport: buildMarkdownReport
  };
})(typeof window !== 'undefined' ? window : this);
