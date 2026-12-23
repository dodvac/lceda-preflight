/* 叠层与阻抗规划 · 计算核心
 * 浏览器里挂到 window.LcedaPlanCore；Node 测试通过 vm 加载同一份文件，保证测的就是线上逻辑。
 * 公式口径：微带线 / 带状线采用 IPC-2141A 近似式，用于投板前的线宽-阻抗规划与工艺对账，
 * 最终阻抗以板厂阻抗控制报告为准。
 */
(function (root) {
  'use strict';

  var MIL_TO_MM = 0.0254;

  /* 嘉立创标准工艺能力（1–2 层 FR4、常规交期）。超出档位需选高级工艺，可能加价或改叠层。 */
  var JLC = {
    name: '嘉立创标准工艺（1–2 层 FR4）',
    minTraceMm: 0.09,          // 3.5 mil，1oz 铜的加工极限
    standardTraceMm: 0.15,     // 6 mil，不加价档
    minGapMm: 0.09,
    minHoleMm: 0.30,           // 机械钻孔最小成品孔径
    advHoleMm: 0.20,           // 高级工艺
    minAnnularMm: 0.13,        // 单边孔环极限
    recommendAnnularMm: 0.15,
    minDielectricMm: 0.10,     // 芯板 / 半固化片最小介质厚度
    minViaGapMm: 0.25,         // 过孔边缘最小间距（参考值）
    boardThicknessOptions: [0.4, 0.6, 0.8, 1.0, 1.2, 1.6, 2.0, 2.5, 3.0, 3.2],
    copperOzOptions: [1, 2],
    copperMmPerOz: 0.035,
    maxLayers: 6,
    impedanceTolerance: 0.10   // 阻抗控制公差 ±10%
  };

  function num(v, d) {
    var n = Number(v);
    return isFinite(n) ? n : d;
  }

  function round(v, p) {
    var f = Math.pow(10, p == null ? 2 : p);
    return Math.round(v * f) / f;
  }

  /* ---------- 叠层归一化 ---------- */

  function isMask(layer) {
    var text = String((layer.name || '') + ' ' + (layer.material || ''));
    return /阻焊|solder|mask|丝印|silkscreen|字符/i.test(text);
  }

  function guessStackupScale(items) {
    var sum = 0;
    var n = 0;
    items.forEach(function (l) {
      var t = num(l.thickness, 0);
      if (t > 0) { sum += t; n++; }
    });
    if (!n) return { scale: MIL_TO_MM, unit: 'mil' };
    if (sum > 200) return { scale: 0.001, unit: 'um' };
    if (sum < 8) return { scale: 1, unit: 'mm' };
    return { scale: MIL_TO_MM, unit: 'mil' };
  }

  function isCopperLayer(layer, copperIds) {
    var id = num(layer.layerId, null);
    if (copperIds && id != null && copperIds.indexOf(id) >= 0) return true;
    if (/copper|铜/i.test(String(layer.material || ''))) return true;
    var kind = String(layer.kind == null ? '' : layer.kind).toLowerCase();
    if (kind.indexOf('copper') >= 0) return true;
    var type = String(layer.layerType == null ? '' : layer.layerType).toLowerCase();
    if (type.indexOf('copper') >= 0) return true;
    return false;
  }

  function summarizeDielectrics(items, startIndex, dir) {
    var mm = 0;
    var erSum = 0;
    var erWeight = 0;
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

  /**
   * 把 EDA 的 getStackup() 结果整理成可计算的叠层模型。
   * @param {Array|Object} rawLayers 形如 {layers:[{layerId,layerName,material,thickness,permittivity,...}]}
   * @param {{copperLayerIds?: number[]}} options 走线/过孔上出现过的铜层 id，用于辅助识别铜层
   */
  function buildStackup(rawLayers, options) {
    options = options || {};
    var list = Array.isArray(rawLayers) ? rawLayers : (rawLayers && rawLayers.layers) || [];
    var copperIds = options.copperLayerIds || [];
    var sorted = list.slice().sort(function (a, b) { return num(a.zIndex, 0) - num(b.zIndex, 0); });
    var scale = guessStackupScale(sorted);
    var items = sorted.map(function (l, i) {
      var thickness = num(l.thickness, 0);
      var item = {
        index: i,
        layerId: num(l.layerId, null),
        name: String(l.layerName || l.name || ('层 ' + (i + 1))),
        material: String(l.material || ''),
        mm: thickness > 0 ? round(thickness * scale.scale, 4) : 0,
        er: num(l.permittivity, null) > 1 ? num(l.permittivity, null) : null,
        loss: num(l.lossTangent, null),
        copper: false,
        mask: false,
        hAbove: 0,
        hBelow: 0,
        erAbove: null,
        erBelow: null,
        outer: false
      };
      item.mask = isMask(item) && !isCopperLayer(l, copperIds);
      item.copper = isCopperLayer(l, copperIds) && !item.mask;
      return item;
    });

    // 若叠层里没有任何层被识别为铜（材料名不标准且没有走线），按厚度兜底：≤0.1mm 视为铜箔
    if (!items.some(function (x) { return x.copper; })) {
      items.forEach(function (it) { if (it.mm > 0 && it.mm <= 0.1) it.copper = true; });
    }

    items.forEach(function (item, i) {
      if (!item.copper) return;
      var below = summarizeDielectrics(items, i, 1);
      var above = summarizeDielectrics(items, i, -1);
      item.hBelow = below.mm;
      item.erBelow = below.er;
      item.hAbove = above.mm;
      item.erAbove = above.er;
      item.outer = i === 0 || i === items.length - 1;
    });

    var coppers = items.filter(function (x) { return x.copper; });
    var totalMm = 0;
    var minDielectricMm = null;
    items.forEach(function (x) {
      totalMm += x.mm;
      if (!x.copper && !x.mask && x.mm > 0) {
        minDielectricMm = minDielectricMm == null ? x.mm : Math.min(minDielectricMm, x.mm);
      }
    });

    var copperOz = 0;
    coppers.forEach(function (c) { copperOz = Math.max(copperOz, c.mm / JLC.copperMmPerOz); });

    var byId = {};
    coppers.forEach(function (c) { if (c.layerId != null) byId[c.layerId] = c; });

    return {
      unit: scale.unit,
      scale: scale.scale,
      items: items,
      coppers: coppers,
      byId: byId,
      totalMm: round(totalMm, 3),
      copperOz: round(copperOz, 2),
      minDielectricMm: minDielectricMm,
      hasStackup: items.length > 0
    };
  }

  /* ---------- 走线所在层的参考结构 ---------- */

  function structureOf(copper) {
    if (!copper) return null;
    var hasAbove = copper.hAbove > 0;
    var hasBelow = copper.hBelow > 0;
    if (hasAbove && hasBelow) {
      return {
        type: 'stripline',
        label: '带状线（上下均有参考面）',
        b: round(copper.hAbove + copper.hBelow, 4),
        er: round(((copper.erAbove || 4.4) * copper.hAbove + (copper.erBelow || 4.4) * copper.hBelow) / (copper.hAbove + copper.hBelow), 3)
      };
    }
    if (hasBelow) {
      return { type: 'microstrip', label: '微带线（下方参考面）', h: copper.hBelow, er: copper.erBelow || 4.4 };
    }
    if (hasAbove) {
      return { type: 'microstrip', label: '微带线（上方参考面）', h: copper.hAbove, er: copper.erAbove || 4.4 };
    }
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
    var idx = Math.min(coppers.length - 1, Math.max(0, num(id, 1) - 2));
    return coppers[idx];
  }

  /* ---------- 阻抗公式（IPC-2141A 近似） ---------- */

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

  /** 按叠层结构与线宽算单端特征阻抗（单位 mm） */
  function z0For(model, layerId, widthMm) {
    var copper = resolveCopper(model, layerId);
    var st = structureOf(copper);
    if (!st) return { ok: false, reason: '该铜层没有可用参考平面，无法计算阻抗', structure: null };
    var t = copper.mm > 0 ? copper.mm : JLC.copperMmPerOz;
    var z = st.type === 'stripline' ? striplineZ0(widthMm, st.b, t, st.er) : microstripZ0(widthMm, st.h, t, st.er);
    if (!z) return { ok: false, reason: '线宽/介质厚超出公式适用范围', structure: st };
    return {
      ok: true,
      z0: round(z, 1),
      structure: st,
      tMm: round(t, 4),
      effEr: st.type === 'microstrip' ? effErMicrostrip(widthMm, st.h, st.er) : round(st.er, 3),
      layerName: copper.name,
      layerId: copper.layerId
    };
  }

  /** 反算：目标阻抗对应的线宽（mm），二分搜索 */
  function widthForZ0(model, layerId, targetZ0, type) {
    var copper = resolveCopper(model, layerId);
    var st = structureOf(copper);
    if (!st || !(targetZ0 > 0)) return null;
    var t = copper.mm > 0 ? copper.mm : JLC.copperMmPerOz;
    var wantType = type || st.type;
    var isStrip = wantType === 'stripline';
    var h = isStrip ? st.b : st.h;
    var er = st.er;
    if (!(h > 0) || !(er > 1)) return null;
    function z(w) {
      return isStrip ? striplineZ0(w, h, t, er) : microstripZ0(w, h, t, er);
    }
    // 公式在“介质厚/线宽”过小时会失效，先按几何取有效区间上限
    var maxW = isStrip ? (1.9 * h - t) / 0.8 : (5.98 * h - t) / 0.8;
    var lo = 0.01;
    var hi = Math.max(0.05, Math.min(20, maxW * 0.98));
    var zLo = z(lo);
    var zHi = z(hi);
    if (!zLo || !zHi) return null;
    if (zLo < targetZ0 || zHi > targetZ0) return null;
    for (var i = 0; i < 60; i++) {
      var mid = (lo + hi) / 2;
      if (z(mid) > targetZ0) lo = mid; else hi = mid;
    }
    return round((lo + hi) / 2, 4);
  }

  /* ---------- 网络识别 ---------- */

  var SIGNAL_RULES = [
    { re: /(USB3|SSTX|SSRX|SSTXP|SSTRX)/, label: 'USB 3.x 超高速差分', kind: 'diff', diff: 90 },
    { re: /(USB_?(DP|DM)|USB_?(D\+|D-)|(^|[^A-Z])(D\+|D-)|USBDP|USBDM)/, label: 'USB 2.0 高速差分', kind: 'diff', diff: 90 },
    { re: /(CAN_?H|CAN_?L|CANH|CANL)/, label: 'CAN 差分', kind: 'diff', diff: 120 },
    { re: /(RS485|485_?A|485_?B|MAX485)/, label: 'RS485 差分', kind: 'diff', diff: 120 },
    { re: /(ETH|MDI|TX_?[PN]|RX_?[PN]|RGMII|RJ45)/, label: '以太网 / 高速差分', kind: 'diff', diff: 100 },
    { re: /(LVDS|TMDS|HDMI|MIPI)/, label: 'LVDS / 差分视频', kind: 'diff', diff: 100 },
    { re: /(RF|ANT|WIFI|BLUETOOTH|BLE_?ANT|2G4)/, label: '射频 50Ω', kind: 'single', single: 50 },
    { re: /(CLK|SCK|SCLK|MCLK|PCLK|OSC|HSYNC|VSYNC|XTAL)/, label: '时钟 / 高速单端', kind: 'single', single: 50 },
    { re: /(SDIO|SD_?(CLK|CMD|D[0-3]))/, label: 'SDIO / SD 卡', kind: 'single', single: 50 },
    { re: /(SWCLK|SWDIO|JTAG|TCK|TMS)/, label: '调试接口（无需控阻抗）', kind: 'none' }
  ];

  /** 按网络名判断是否应做阻抗控制 */
  function classifyNet(name) {
    var raw = String(name == null ? '' : name).trim();
    var n = raw.toUpperCase().replace(/\s+/g, '');
    if (!n) return null;
    for (var i = 0; i < SIGNAL_RULES.length; i++) {
      var rule = SIGNAL_RULES[i];
      if (!rule.re.test(n)) continue;
      if (rule.kind === 'none') return { label: rule.label, kind: 'none', target: null, targetDiff: null };
      if (rule.kind === 'diff') {
        return { label: rule.label, kind: 'diff', target: rule.diff / 2, targetDiff: rule.diff };
      }
      return { label: rule.label, kind: 'single', target: rule.single, targetDiff: null };
    }
    return null;
  }

  /* ---------- 工程分析 ---------- */

  function median(list) {
    if (!list.length) return 0;
    var s = list.slice().sort(function (a, b) { return a - b; });
    return s[Math.floor(s.length / 2)];
  }

  /**
   * 走线聚合 + 阻抗核算。
   * @param model buildStackup 的结果
   * @param traces [{net, layerId, wRaw, x, y}]（wRaw 为文档原始单位）
   * @param {{unitScale:number}} options unitScale = 原始单位→mm
   */
  function analyze(model, traces, options) {
    options = options || {};
    var scale = options.unitScale || MIL_TO_MM;
    var list = Array.isArray(traces) ? traces : [];
    var widthsRaw = list.map(function (t) { return num(t.wRaw, 0); }).filter(function (w) { return w > 0; });
    var med = median(widthsRaw);
    var unit = med > 3 ? 'mil' : 'mm';
    if (options.unit) unit = options.unit;
    var traceScale = unit === 'mil' ? MIL_TO_MM : 1;

    var map = {};
    list.forEach(function (t) {
      var w = num(t.wRaw, 0);
      if (!(w > 0)) return;
      var layerId = num(t.layerId, 0);
      var key = String(t.net || '') + '|' + layerId + '|' + round(w, 3);
      if (!map[key]) {
        map[key] = {
          key: key,
          net: String(t.net || ''),
          layerId: layerId,
          widthMm: round(w * traceScale, 4),
          widthMil: round(w * traceScale / MIL_TO_MM, 1),
          count: 0,
          x: num(t.x, 0),
          y: num(t.y, 0)
        };
      }
      map[key].count++;
    });

    var groups = Object.keys(map).map(function (k) { return map[k]; });
    var minWidthMm = null;
    var maxWidthMm = null;
    var byLayer = {};
    groups.forEach(function (g) {
      minWidthMm = minWidthMm == null ? g.widthMm : Math.min(minWidthMm, g.widthMm);
      maxWidthMm = maxWidthMm == null ? g.widthMm : Math.max(maxWidthMm, g.widthMm);
      var z = z0For(model, g.layerId, g.widthMm);
      var copper = resolveCopper(model, g.layerId);
      var cls = classifyNet(g.net);
      g.layerName = copper ? copper.name : ('层 ' + g.layerId);
      g.z = z;
      g.z0 = z.ok ? z.z0 : null;
      g.structureType = z.structure ? z.structure.type : null;
      g.structureLabel = z.structure ? z.structure.label : (z.reason || '未知结构');
      g.effEr = z.effEr || null;
      g.cls = cls;
      g.target = cls && cls.target ? cls.target : null;
      g.targetDiff = cls && cls.targetDiff ? cls.targetDiff : null;
      g.kind = cls ? cls.kind : 'none';
      g.status = 'INFO';
      g.deltaPct = null;
      g.suggestMm = null;
      g.suggestMil = null;
      g.suggestStatus = 'INFO';
      if (cls && cls.target && cls.kind !== 'none') {
        if (!g.z0) {
          g.status = 'FAIL';
        } else {
          var delta = (g.z0 - cls.target) / cls.target;
          g.deltaPct = Math.round(delta * 1000) / 10;
          var tol = JLC.impedanceTolerance;
          g.status = Math.abs(delta) <= tol ? 'OK' : Math.abs(delta) <= tol * 2 ? 'WARN' : 'FAIL';
        }
        var sug = widthForZ0(model, g.layerId, cls.target, g.structureType);
        if (sug) {
          g.suggestMm = sug;
          g.suggestMil = round(sug / MIL_TO_MM, 1);
          g.suggestStatus = sug < JLC.minTraceMm ? 'FAIL' : sug < JLC.standardTraceMm ? 'WARN' : 'OK';
        }
      }
      if (!byLayer[g.layerId]) byLayer[g.layerId] = { layerId: g.layerId, layerName: g.layerName, min: g.widthMm, max: g.widthMm, count: 0 };
      var bl = byLayer[g.layerId];
      bl.min = Math.min(bl.min, g.widthMm);
      bl.max = Math.max(bl.max, g.widthMm);
      bl.count += g.count;
    });

    groups.sort(function (a, b) {
      var rank = { FAIL: 0, WARN: 1, OK: 2, INFO: 3 };
      var d = (rank[a.status] == null ? 9 : rank[a.status]) - (rank[b.status] == null ? 9 : rank[b.status]);
      return d !== 0 ? d : b.widthMm - a.widthMm;
    });

    var controlled = groups.filter(function (g) { return g.kind === 'diff' || g.kind === 'single'; });
    return {
      unit: unit,
      traceScale: traceScale,
      groups: groups,
      controlled: controlled,
      minWidthMm: minWidthMm,
      maxWidthMm: maxWidthMm,
      byLayer: Object.keys(byLayer).map(function (k) { return byLayer[k]; }),
      diffGroups: groups.filter(function (g) { return g.kind === 'diff'; }),
      traceCount: list.length
    };
  }

  /* ---------- 嘉立创工艺对账 ---------- */

  function pickBoardThickness(mm) {
    var best = null;
    var diff = Infinity;
    JLC.boardThicknessOptions.forEach(function (o) {
      var d = Math.abs(o - mm);
      if (d < diff) { diff = d; best = o; }
    });
    return { nearest: best, diff: round(diff, 3) };
  }

  function viaMetrics(vias, scale) {
    var minHole = null;
    var minRing = null;
    var worstHole = null;
    var worstRing = null;
    var minGap = null;
    var worstGap = null;
    var list = [];
    (vias || []).forEach(function (v) {
      var hole = num(v.holeDiameter, 0) * scale;
      var outer = num(v.diameter, 0) * scale;
      if (!(hole > 0) || !(outer > 0)) return;
      var ring = (outer - hole) / 2;
      var item = { hole: round(hole, 3), outer: round(outer, 3), ring: round(ring, 3), x: num(v.x, 0), y: num(v.y, 0), net: String(v.net || '') };
      list.push(item);
      if (minHole == null || hole < minHole) { minHole = hole; worstHole = item; }
      if (minRing == null || ring < minRing) { minRing = ring; worstRing = item; }
    });
    for (var i = 0; i < list.length; i++) {
      for (var j = i + 1; j < list.length; j++) {
        var a = list[i], b = list[j];
        var d = Math.sqrt(Math.pow(a.x - b.x, 2) + Math.pow(a.y - b.y, 2)) * scale;
        var edge = d - (a.outer + b.outer) / 2;
        if (minGap == null || edge < minGap) { minGap = edge; worstGap = { a: a, b: b, edge: round(edge, 3) }; }
      }
    }
    return {
      count: list.length,
      minHoleMm: minHole == null ? null : round(minHole, 3),
      minRingMm: minRing == null ? null : round(minRing, 3),
      minGapMm: minGap == null ? null : round(minGap, 3),
      worstHole: worstHole,
      worstRing: worstRing,
      worstGap: worstGap
    };
  }

  function processChecks(model, analysis, vias, scale) {
    var checks = [];
    function add(id, title, group, status, value, limit, detail, evidence) {
      checks.push({ id: id, title: title, group: group, status: status, value: value, limit: limit, detail: detail, evidence: evidence || null });
    }

    var layers = model ? model.coppers.length : 0;
    add('P01', '板层数', '叠层', layers === 2 || layers === 4 || layers === 6 ? 'OK' : layers > JLC.maxLayers ? 'WARN' : 'WARN',
      layers + ' 层', '2 / 4 / 6 层为常用档', layers > JLC.maxLayers ? '超过标准工艺常用层数，需向板厂确认交期与价格' : '嘉立创常规工艺可做', { kind: 'stackup' });

    var total = model ? model.totalMm : 0;
    var bt = pickBoardThickness(total);
    add('P02', '成品板厚', '叠层', bt.diff <= 0.08 ? 'OK' : bt.diff <= 0.2 ? 'WARN' : 'FAIL',
      total + ' mm', '档位 ' + bt.nearest + ' mm', '当前叠层合计 ' + total + ' mm，最接近嘉立创档位 ' + bt.nearest + ' mm，偏差 ' + bt.diff + ' mm', { kind: 'stackup' });

    var oz = model ? model.copperOz : 0;
    add('P03', '铜厚', '叠层', oz > 2.2 ? 'WARN' : 'OK',
      oz + ' oz', '1 / 2 oz 标准，2 oz 以上加价', '铜厚按叠层铜层厚度折算（1oz ≈ 0.035mm）', { kind: 'stackup' });

    if (analysis && analysis.minWidthMm != null) {
      var w = analysis.minWidthMm;
      var st = w >= JLC.standardTraceMm ? 'OK' : w >= JLC.minTraceMm ? 'WARN' : 'FAIL';
      var worst = analysis.groups.slice().sort(function (a, b) { return a.widthMm - b.widthMm; })[0];
      add('P04', '最小线宽', '走线', st,
        round(w, 3) + ' mm (' + round(w / MIL_TO_MM, 1) + ' mil)',
        '≥ ' + JLC.standardTraceMm + ' mm 不加价 / ≥ ' + JLC.minTraceMm + ' mm 极限',
        st === 'OK' ? '全部走线在标准档内' : st === 'WARN' ? '有走线低于 6mil 标准档，属于加价/极限工艺' : '有走线低于板厂加工极限，需加宽',
        worst ? { kind: 'trace', net: worst.net, layerId: worst.layerId, x: worst.x, y: worst.y, widthMm: worst.widthMm } : null);
    } else {
      add('P04', '最小线宽', '走线', 'INFO', '未读取到走线', '≥ ' + JLC.standardTraceMm + ' mm', '当前 PCB 没有可选中的走线图元', null);
    }

    var vm = viaMetrics(vias, scale);
    if (vm.minHoleMm != null) {
      var hs = vm.minHoleMm >= JLC.minHoleMm ? 'OK' : vm.minHoleMm >= JLC.advHoleMm ? 'WARN' : 'FAIL';
      add('P05', '最小过孔孔径', '过孔', hs,
        vm.minHoleMm + ' mm',
        '≥ ' + JLC.minHoleMm + ' mm 标准 / ≥ ' + JLC.advHoleMm + ' mm 高级',
        '共 ' + vm.count + ' 个过孔，最小成品孔径 ' + vm.minHoleMm + ' mm',
        vm.worstHole ? { kind: 'point', x: vm.worstHole.x, y: vm.worstHole.y, net: vm.worstHole.net } : null);

      var rs = vm.minRingMm >= JLC.recommendAnnularMm ? 'OK' : vm.minRingMm >= JLC.minAnnularMm ? 'WARN' : 'FAIL';
      add('P06', '过孔孔环', '过孔', rs,
        vm.minRingMm + ' mm', '≥ ' + JLC.recommendAnnularMm + ' mm 建议 / ≥ ' + JLC.minAnnularMm + ' mm 极限',
        '单边孔环 =（外径 − 成品孔径）/ 2',
        vm.worstRing ? { kind: 'point', x: vm.worstRing.x, y: vm.worstRing.y, net: vm.worstRing.net } : null);

      if (vm.minGapMm != null) {
        add('P10', '过孔最小间距', '过孔', vm.minGapMm >= JLC.minViaGapMm ? 'OK' : 'WARN',
          vm.minGapMm + ' mm', '≥ ' + JLC.minViaGapMm + ' mm（参考）',
          '过孔边缘最小间距，过近会影响钻孔与阻焊',
          vm.worstGap ? { kind: 'point', x: vm.worstGap.a.x, y: vm.worstGap.a.y, net: vm.worstGap.a.net } : null);
      }
    }

    var minD = model ? model.minDielectricMm : null;
    if (minD != null) {
      add('P07', '最小介质厚度', '叠层', minD >= JLC.minDielectricMm ? 'OK' : minD >= 0.05 ? 'WARN' : 'FAIL',
        minD + ' mm', '≥ ' + JLC.minDielectricMm + ' mm', '芯板/半固化片过薄会带来耐压与阻抗偏差风险', { kind: 'stackup' });
    }

    var controlled = analysis ? analysis.controlled : [];
    if (controlled.length) {
      var noPlane = controlled.filter(function (g) { return !g.z0; });
      add('P08', '阻抗控制可行性', '阻抗',
        noPlane.length ? 'FAIL' : 'OK',
        controlled.length + ' 条应控阻抗网络' + (noPlane.length ? ' / ' + noPlane.length + ' 条无参考平面' : ''),
        '应有连续参考平面',
        noPlane.length
          ? '这些网络的走线所在层没有参考平面，阻抗不可控：' + noPlane.slice(0, 4).map(function (g) { return g.net || '(无名网络)'; }).join('、')
          : '应控阻抗网络都能找到参考平面，可按下方建议线宽规划',
        noPlane.length ? { kind: 'trace', net: noPlane[0].net, layerId: noPlane[0].layerId, x: noPlane[0].x, y: noPlane[0].y } : null);

      var tooThin = controlled.filter(function (g) { return g.suggestMm && g.suggestMm < JLC.minTraceMm; });
      if (tooThin.length) {
        add('P09', '建议线宽可实现性', '阻抗', 'FAIL',
          tooThin.length + ' 条建议线宽 < ' + JLC.minTraceMm + ' mm',
          '建议线宽需 ≥ 板厂极限线宽',
          '要达到目标阻抗需要的线宽已低于板厂加工极限，需要调整介质厚度或改叠层：' + tooThin.slice(0, 3).map(function (g) { return g.net + ' 需 ' + g.suggestMm + 'mm'; }).join('、'),
          { kind: 'trace', net: tooThin[0].net, layerId: tooThin[0].layerId, x: tooThin[0].x, y: tooThin[0].y });
      } else {
        add('P09', '建议线宽可实现性', '阻抗', 'OK', '全部建议线宽在板厂能力内', '建议线宽需 ≥ 板厂极限线宽', '按目标阻抗反算的线宽均可加工', null);
      }
    } else {
      add('P08', '阻抗控制可行性', '阻抗', 'INFO', '未识别到应控阻抗网络', 'USB/CAN/以太网/CLK/RF 等',
        '网络名里没有发现常见的高速/阻抗控制信号；如确有需求，可把网络改名为 USB_DP、CAN_H、CLK 等再重新规划', null);
    }

    var fail = checks.filter(function (c) { return c.status === 'FAIL'; }).length;
    var warn = checks.filter(function (c) { return c.status === 'WARN'; }).length;
    return {
      checks: checks,
      fail: fail,
      warn: warn,
      status: fail ? 'FAIL' : warn ? 'WARN' : 'OK',
      viaMetrics: vm,
      boardThickness: bt
    };
  }

  /** 叠层建议：有阻抗需求但只有 2 层时给出改版方向 */
  function stackupAdvice(model, analysis) {
    var advice = [];
    var layers = model ? model.coppers.length : 0;
    var controlled = analysis ? analysis.controlled.length : 0;
    if (controlled && layers <= 2) {
      advice.push({ level: 'WARN', text: '当前 ' + layers + ' 层板有 ' + controlled + ' 条应控阻抗网络。2 层板介质厚（约 1.5mm）会让 50Ω 微带线宽达 3mm 量级，建议改 4 层：SIG-GND-PWR-SIG，把参考面与走线层介质压到 0.2mm 左右。' });
    } else if (controlled) {
      advice.push({ level: 'OK', text: '当前 ' + layers + ' 层叠层具备参考平面，可按下表建议线宽做阻抗控制。' });
    }
    if (model && model.totalMm) {
      var bt = pickBoardThickness(model.totalMm);
      advice.push({ level: bt.diff <= 0.08 ? 'OK' : 'WARN', text: '叠层合计 ' + model.totalMm + ' mm，最接近嘉立创板厚档位 ' + bt.nearest + ' mm（偏差 ' + bt.diff + ' mm）。' });
    }
    return advice;
  }

  root.LcedaPlanCore = {
    MIL_TO_MM: MIL_TO_MM,
    JLC: JLC,
    num: num,
    round: round,
    buildStackup: buildStackup,
    structureOf: structureOf,
    resolveCopper: resolveCopper,
    microstripZ0: microstripZ0,
    striplineZ0: striplineZ0,
    effErMicrostrip: effErMicrostrip,
    z0For: z0For,
    widthForZ0: widthForZ0,
    classifyNet: classifyNet,
    analyze: analyze,
    processChecks: processChecks,
    stackupAdvice: stackupAdvice,
    pickBoardThickness: pickBoardThickness
  };
})(typeof window !== 'undefined' ? window : this);
