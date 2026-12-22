/* 投板前体检 · 嘉立创EDA 内嵌面板逻辑：读取当前工程网表/图纸/PCB，在编辑器内定位。 */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

  function getEda() {
    try { if (typeof eda !== 'undefined') return eda; } catch (e) {}
    try { if (window.parent && window.parent.eda) return window.parent.eda; } catch (e) {}
    try { if (window.top && window.top.eda) return window.top.eda; } catch (e) {}
    return null;
  }

  var RULE_DEFS = [
    { id: 'B001', title: '器件位号不重复', severity: 'FAIL', category: '器件/BOM' },
    { id: 'B002', title: '器件具备位号', severity: 'FAIL', category: '器件/BOM' },
    { id: 'B003', title: '器件具备立创编号', severity: 'WARN', category: '器件/BOM' },
    { id: 'B004', title: '器件具备封装', severity: 'WARN', category: '器件/BOM' },
    { id: 'B005', title: '器件具备值', severity: 'WARN', category: '器件/BOM' },
    { id: 'W001', title: '器件引脚已连接', severity: 'WARN', category: '原理图连接' },
    { id: 'W003', title: '不存在单引脚悬空网络', severity: 'WARN', category: '原理图连接' },
    { id: 'X001', title: '原理图器件在 PCB 中存在', severity: 'FAIL', category: '一致性' },
    { id: 'X002', title: 'PCB 器件在原理图中存在', severity: 'FAIL', category: '一致性' },
    { id: 'P001', title: 'PCB 存在板框', severity: 'WARN', category: 'PCB 几何' },
    { id: 'P002', title: 'PCB 器件在板框内', severity: 'FAIL', category: 'PCB 几何' },
    { id: 'E001', title: 'LED 限流电阻与电流核算', severity: 'FAIL', category: '电气核算' },
    { id: 'E002', title: '电阻功率余量核算', severity: 'WARN', category: '电气核算' }
  ];

  var S = {
    eda: null,
    project: null,
    schPageUuid: null,
    pcbUuid: null,
    comps: [],
    nets: new Map(),
    pcb: { loaded: false, boards: 0, components: [], outline: [] },
    svgUrl: null,
    electrical: { leds: [], resistors: [], findings: [] },
    findings: [],
    rules: [],
    summary: { status: 'PASS', fail: 0, warn: 0, passRules: 0, totalRules: RULE_DEFS.length },
    ui: { view: 'schematic', filter: 'all', selectedRef: null, activeFinding: null, zoom: 1, busy: false, expandedRules: {} }
  };

  function setLoading(show, title, sub) {
    var mask = $('loadingMask');
    if (title) $('loadingTitle').textContent = title;
    if (sub) $('loadingSub').textContent = sub;
    mask.classList.toggle('hidden', !show);
  }
  function setFoot(msg) { $('footStatus').textContent = msg; }

  /* ---------- 读取当前工程 ---------- */
  async function runCheck() {
    if (S.ui.busy) return;
    S.ui.busy = true;
    $('btnRecheck').disabled = true;
    setLoading(true, '正在读取当前工程…', '解析原理图网表、图纸预览与 PCB 器件');
    setFoot('读取当前工程…');
    try {
      var E = getEda();
      S.eda = E;
      if (!E) throw new Error('未检测到嘉立创EDA 扩展运行环境，请从扩展面板打开');

      var info = null;
      for (var i = 0; i < 40; i++) {
        try { info = await E.dmt_Project.getCurrentProjectInfo(); } catch (e) {}
        if (info && (info.uuid || info.name)) break;
        await sleep(250);
      }
      S.project = info || { name: '未命名工程' };

      var pages = [];
      for (var j = 0; j < 30; j++) {
        try { pages = await E.dmt_Schematic.getAllSchematicPagesInfo(); } catch (e) {}
        if (Array.isArray(pages) && pages.length) break;
        await sleep(300);
      }
      if (!Array.isArray(pages) || pages.length === 0) throw new Error('当前工程没有原理图页，无法读取网表');
      S.schPageUuid = pages[0].uuid;

      await ensureSchematicOpen(E);

      var netlistText = '';
      for (var k = 0; k < 8; k++) {
        try { netlistText = await E.sch_Netlist.getNetlist('JLCEDA'); } catch (e) {}
        if (netlistText && String(netlistText).trim().length > 2) break;
        await sleep(350);
      }
      if (!netlistText || String(netlistText).trim().length <= 2) {
        try {
          var nf = await E.sch_ManufactureData.getNetlistFile('lceda-preflight', 'JLCEDA');
          if (nf) netlistText = await nf.text();
        } catch (e) {}
      }
      if (!netlistText || String(netlistText).trim().length <= 2) throw new Error('读取网表为空，请先打开一个原理图页后重试');

      var model = parseNetlist(netlistText);
      S.comps = model.comps;
      S.nets = model.nets;
      if (S.comps.length === 0) throw new Error('当前工程原理图没有器件');

      // 图纸 SVG 预览
      try {
        var svgFile = await E.sch_ManufactureData.getSvgFile('lceda-preflight');
        if (svgFile) {
          var svgText = await svgFile.text();
          if (S.svgUrl) { try { URL.revokeObjectURL(S.svgUrl); } catch (e) {} }
          S.svgUrl = URL.createObjectURL(new Blob([svgText], { type: 'image/svg+xml' }));
        }
      } catch (e) { /* 预览失败不影响体检 */ }

      // 读取 PCB（打开 PCB 文档读取图元后切回原理图）
      S.pcb = { loaded: false, boards: 0, components: [], outline: [], error: '' };
      try {
        var pcbs = [];
        for (var p = 0; p < 12; p++) {
          try { pcbs = await E.dmt_Pcb.getAllPcbsInfo(); } catch (e) {}
          if (Array.isArray(pcbs) && pcbs.length) break;
          await sleep(300);
        }
        if (Array.isArray(pcbs) && pcbs.length) {
          S.pcb.boards = pcbs.length;
          S.pcbUuid = pcbs[0].uuid;
          var ptab = await E.dmt_EditorControl.openDocument(pcbs[0].uuid);
          await E.dmt_EditorControl.waitForDocumentReady(ptab);
          await sleep(350);
          var comps = [];
          try { comps = await E.pcb_PrimitiveComponent.getAll(); } catch (e) {}
          S.pcb.components = (Array.isArray(comps) ? comps : []).map(function (c) {
            return {
              designator: String(c.designator != null ? c.designator : (safeCall(c, 'getState_Designator') || safeCall(c, 'getState_Name') || '')).trim(),
              x: Number(c.x != null ? c.x : safeCall(c, 'getState_X')) || 0,
              y: Number(c.y != null ? c.y : safeCall(c, 'getState_Y')) || 0,
              layer: Number(c.layer != null ? c.layer : safeCall(c, 'getState_LayerId')) || 0
            };
          }).filter(function (c) { return c.designator; });
          try {
            var polys = await E.pcb_PrimitivePolyline.getAll();
            S.pcb.outline = extractOutline(polys);
          } catch (e) {}
          S.pcb.loaded = true;
          await ensureSchematicOpen(E);
        }
      } catch (e) {
        S.pcb.error = String(e && e.message ? e.message : e);
      }

      // 规则与电气核算
      S.electrical = analyzeElectrical(S.comps, S.nets);
      S.findings = runChecks(S.comps, S.nets, S.pcb, S.electrical);
      buildRuleResults();
      S.ui.selectedRef = null;
      S.ui.activeFinding = null;
      renderAll();
      setFoot('体检完成 · ' + (S.project.friendlyName || S.project.name || '当前工程'));
    } catch (err) {
      renderFatal(err && err.message ? err.message : String(err));
    } finally {
      S.ui.busy = false;
      $('btnRecheck').disabled = false;
      setLoading(false);
    }
  }

  async function ensureSchematicOpen(E) {
    if (!S.schPageUuid) return;
    try {
      var cur = await E.dmt_SelectControl.getCurrentDocumentInfo();
      if (cur && cur.uuid === S.schPageUuid) return;
    } catch (e) {}
    try {
      var tab = await E.dmt_EditorControl.openDocument(S.schPageUuid);
      await E.dmt_EditorControl.waitForDocumentReady(tab);
      await sleep(300);
    } catch (e) {}
  }

  function safeCall(obj, method) {
    try { if (obj && typeof obj[method] === 'function') return obj[method](); } catch (e) {}
    try { if (obj && obj[method] !== undefined) return obj[method]; } catch (e) {}
    return undefined;
  }

  function polygonArea(pts) {
    var a = 0;
    for (var i = 0; i < pts.length; i++) {
      var j = (i + 1) % pts.length;
      a += pts[i][0] * pts[j][1] - pts[j][0] * pts[i][1];
    }
    return a / 2;
  }

  function extractOutline(polys) {
    var list = Array.isArray(polys) ? polys : [];
    var best = [];
    for (var i = 0; i < list.length; i++) {
      var p = list[i] || {};
      var layer = Number(p.layer != null ? p.layer : (safeCall(p, 'getState_LayerId') || safeCall(p, 'getState_Layer')));
      if (layer !== 11) continue;
      var raw = p.polygon != null ? p.polygon : (safeCall(p, 'getState_Polygon') || safeCall(p, 'getState_Points') || safeCall(p, 'getState_Polyline') || safeCall(p, 'getState_Path'));
      if (typeof raw === 'string') { try { raw = JSON.parse(raw); } catch (e) { raw = null; } }
      if (raw && !Array.isArray(raw) && Array.isArray(raw.polygon)) raw = raw.polygon;
      if (!Array.isArray(raw)) continue;
      var pts = [];
      if (raw[0] === 'R' && raw.length >= 5) {
        var rx = Number(raw[1]), ry = Number(raw[2]), rw = Number(raw[3]), rh = Number(raw[4]);
        if (isFinite(rx) && isFinite(ry) && isFinite(rw) && isFinite(rh) && rw !== 0 && rh !== 0) {
          pts = [[rx, ry], [rx + rw, ry], [rx + rw, ry - rh], [rx, ry - rh]];
        }
      } else {
        for (var k = 0; k + 1 < raw.length; k++) {
          if (typeof raw[k] === 'number' && typeof raw[k + 1] === 'number') {
            pts.push([raw[k], raw[k + 1]]);
            k++;
          }
        }
      }
      if (pts.length >= 3 && Math.abs(polygonArea(pts)) > Math.abs(polygonArea(best))) best = pts;
    }
    return best;
  }

  function parseNetlist(text) {
    var nl = JSON.parse(String(text).replace(/^\uFEFF/, ''));
    var comps = [];
    var rawComps = nl.components || {};
    Object.keys(rawComps).forEach(function (key) {
      var c = rawComps[key] || {};
      var props = c.props || {};
      var pins = [];
      var pim = c.pinInfoMap || {};
      Object.keys(pim).forEach(function (pk) {
        var p = pim[pk] || {};
        var pprops = p.props || {};
        pins.push({
          number: String(p.number != null ? p.number : (pprops['Pin Number'] != null ? pprops['Pin Number'] : pk)),
          name: String(p.name || pprops['Pin Name'] || ''),
          net: p.net || p.netName || ''
        });
      });
      comps.push({
        key: key,
        designator: String(props.Designator || c.designator || '').trim(),
        value: String(props.Value || ''),
        lcsc: String(props['Supplier Part'] || props['LCSC Part'] || ''),
        footprint: String(props.FootprintName || props['Supplier Footprint'] || ''),
        deviceName: String(props.DeviceName || props['Manufacturer Part'] || ''),
        description: String(props.Description || props['LCSC Part Name'] || ''),
        manufacturerPart: String(props['Manufacturer Part'] || ''),
        props: props,
        pins: pins
      });
    });
    var nets = new Map();
    comps.forEach(function (c) {
      c.pins.forEach(function (p) {
        if (!p.net) return;
        if (!nets.has(p.net)) nets.set(p.net, []);
        nets.get(p.net).push({ designator: c.designator, pinNumber: p.number });
      });
    });
    return { comps: comps, nets: nets };
  }

  /* ---------- 规则检查 ---------- */
  function runChecks(comps, nets, pcb, electrical) {
    var findings = [];
    function add(ruleId, severity, message, refdes, relatedRefdes) {
      findings.push({ ruleId: ruleId, severity: severity, message: message, evidence: { refdes: refdes || '', relatedRefdes: relatedRefdes || '' } });
    }
    var seen = new Map();
    comps.forEach(function (c) {
      if (!c.designator || /\?$/.test(c.designator)) {
        add('B002', 'FAIL', '器件缺少有效位号（当前：' + (c.designator || '空') + '）', c.designator, '');
      } else if (seen.has(c.designator)) {
        add('B001', 'FAIL', '位号 ' + c.designator + ' 重复', c.designator, '');
      } else {
        seen.set(c.designator, c);
      }
      if (!c.lcsc) add('B003', 'WARN', '器件 ' + (c.designator || '(无位号)') + ' 缺少立创编号（Supplier Part）', c.designator, '');
      if (!c.footprint) add('B004', 'WARN', '器件 ' + (c.designator || '(无位号)') + ' 缺少封装信息', c.designator, '');
      if (!c.value) add('B005', 'WARN', '器件 ' + (c.designator || '(无位号)') + ' 缺少器件值', c.designator, '');
      c.pins.forEach(function (p) {
        if (!p.net) add('W001', 'WARN', '器件 ' + (c.designator || '(无位号)') + ' 引脚 ' + p.number + ' 未连接网络', c.designator, '');
      });
    });
    nets.forEach(function (pins, name) {
      if (pins.length === 1 && /^\$/.test(name)) {
        add('W003', 'WARN', '网络 ' + name + ' 只有 1 个引脚（' + pins[0].designator + '.' + pins[0].pinNumber + '）', pins[0].designator, '');
      }
    });
    if (pcb && pcb.loaded) {
      var schRefs = comps.map(function (c) { return c.designator; }).filter(Boolean);
      var pcbRefs = pcb.components.map(function (c) { return c.designator; });
      schRefs.forEach(function (d) {
        if (pcbRefs.indexOf(d) < 0) add('X001', 'FAIL', '位号 ' + d + ' 在原理图中存在，但 PCB 中没有对应器件', d, '');
      });
      pcbRefs.forEach(function (d) {
        if (schRefs.indexOf(d) < 0) add('X002', 'FAIL', '位号 ' + d + ' 在 PCB 中存在，但原理图中没有', d, '');
      });
      if (pcb.outline.length < 3) {
        add('P001', 'WARN', 'PCB 未检测到板框（layerId=11 的折线）', '', '');
      } else {
        pcb.components.forEach(function (c) {
          if (!pointInPolygon(c.x, c.y, pcb.outline)) {
            add('P002', 'FAIL', 'PCB 器件 ' + c.designator + ' 位于板框外', c.designator, '');
          }
        });
      }
    }
    (electrical.findings || []).forEach(function (f) {
      findings.push({ ruleId: f.ruleId, severity: f.severity, message: f.message, evidence: { refdes: f.evidence && f.evidence.refdes || '', relatedRefdes: f.evidence && f.evidence.relatedRefdes || '' } });
    });
    return findings;
  }

  function pointInPolygon(px, py, pts) {
    var inside = false;
    for (var i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      var xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
      var hit = ((yi > py) !== (yj > py)) && (px < ((xj - xi) * (py - yi)) / (yj - yi) + xi);
      if (hit) inside = !inside;
    }
    return inside;
  }

  function buildRuleResults() {
    var rules = RULE_DEFS.map(function (def) {
      var list = S.findings.filter(function (f) { return f.ruleId === def.id; });
      var status = 'PASS';
      if (list.some(function (f) { return f.severity === 'FAIL'; })) status = 'FAIL';
      else if (list.length > 0) status = 'WARN';
      return { id: def.id, title: def.title, severity: def.severity, category: def.category, status: status, findings: list };
    });
    S.rules = rules;
    var fail = S.findings.filter(function (f) { return f.severity === 'FAIL'; }).length;
    var warn = S.findings.filter(function (f) { return f.severity === 'WARN'; }).length;
    var passRules = rules.filter(function (r) { return r.status === 'PASS'; }).length;
    S.summary = {
      status: fail > 0 ? 'FAIL' : warn > 0 ? 'WARN' : 'PASS',
      fail: fail,
      warn: warn,
      passRules: passRules,
      totalRules: rules.length
    };
  }

  /* ---------- 电气量化核算 ---------- */
  function parseResistance(c) {
    var texts = [c.value, c.props && c.props.Value].filter(Boolean);
    for (var i = 0; i < texts.length; i++) {
      var s = String(texts[i]).trim().replace(/\s+/g, '').replace(/Ω|ohm|OHM/gi, 'R');
      if (!s) continue;
      var m = s.match(/^(\d+)([kKmMrR])(\d+)$/);
      if (m) {
        var base = Number(m[1] + '.' + m[3]);
        var mult = m[2].toLowerCase() === 'k' ? 1e3 : m[2].toLowerCase() === 'm' ? 1e6 : 1;
        if (base > 0) return base * mult;
      }
      m = s.match(/^(\d+(?:\.\d+)?)([kKmMrR])?$/);
      if (m) {
        var val = Number(m[1]);
        var suffix = (m[2] || '').toLowerCase();
        var mul = suffix === 'k' ? 1e3 : suffix === 'm' ? 1e6 : 1;
        if (val > 0) return val * mul;
      }
    }
    var dev = String(c.deviceName || '');
    var matches = [];
    var re = /(?<!\d)(\d{4})(?!\d)/g;
    var mm;
    while ((mm = re.exec(dev)) !== null) matches.push(mm[1]);
    if (matches.length) {
      var code = matches[matches.length - 1];
      var sig = Number(code.slice(0, 3));
      var pow = Number(code.slice(3));
      if (sig > 0) return sig * Math.pow(10, pow);
    }
    return null;
  }

  function parseRatedPower(c) {
    var p = c.props || {};
    var raw = String(p['Power(Watts)'] || p['Power'] || p['Rated Power'] || '');
    var mw = raw.match(/(\d+(?:\.\d+)?)\s*mW/i);
    if (mw) return { watts: Number(mw[1]) / 1000, label: raw };
    var w = raw.match(/(\d+(?:\.\d+)?)\s*W/i);
    if (w) return { watts: Number(w[1]), label: raw };
    var text = [c.footprint, c.deviceName].join(' ');
    var table = [['0201', 0.05], ['0402', 0.0625], ['0603', 0.1], ['0805', 0.125], ['1206', 0.25], ['1210', 0.5], ['2010', 0.75], ['2512', 1]];
    for (var i = 0; i < table.length; i++) if (text.indexOf(table[i][0]) >= 0) return { watts: table[i][1], label: table[i][0] };
    return { watts: 0.1, label: '0603(默认)' };
  }

  function compText(c) {
    var p = c.props || {};
    return [c.designator, c.value, c.deviceName, c.description, p['LCSC Part Name'], p['Illumination Color'], p['Forward Current'], p['Voltage - Forward(Vf)'], p.Description].filter(Boolean).join(' ');
  }
  function isLed(c) {
    if (/^LED/i.test(c.designator || '')) return true;
    var p = c.props || {};
    if (p['Forward Current'] || p['Illumination Color'] || p['Voltage - Forward(Vf)']) return true;
    return /LED|发光|灯/i.test(compText(c));
  }
  function isResistor(c) {
    var d = String(c.designator || '').trim();
    if (/^R\d+/i.test(d)) return true;
    if (/^(LED|C|L|D|U|Q|F|J|Y|X|SW|TP|H\d|SCREW|DC|CON|CN|VR|RT|NTC|PTC|BZ|BUZZ|S)/i.test(d)) return false;
    var t = [c.deviceName, c.footprint, c.description].filter(Boolean).join(' ').toUpperCase();
    if (/电容|CAPACITOR|CAP-|_CAP|LED|发光|二极管|DIODE|电感|INDUCTOR|三极管|MOSFET/.test(t)) return false;
    return /电阻|RESISTOR|RES_|_RES|R0[24]02|R0[68]05|R1206|R1210|R2512/.test(t);
  }
  function ledVf(c) {
    var t = compText(c).toLowerCase();
    if (/blue|蓝/.test(t)) return 3.0;
    if (/white|白/.test(t)) return 3.0;
    if (/green|绿/.test(t)) return 2.2;
    if (/yellow|黄|amber/.test(t)) return 2.0;
    if (/red|红/.test(t)) return 2.0;
    var raw = String((c.props && c.props['Voltage - Forward(Vf)']) || '');
    var nums = raw.match(/\d+(?:\.\d+)?/g);
    if (nums && nums.length) return nums.length >= 2 ? (Number(nums[0]) + Number(nums[1])) / 2 : Number(nums[0]);
    return 2.0;
  }
  function netVoltage(name) {
    var n = String(name || '').trim().toUpperCase();
    if (!n) return null;
    if (/GND|VSS|GROUND/.test(n)) return { volts: 0, inferred: false };
    var m = n.match(/^(\d)V(\d)$/);
    if (m) return { volts: Number(m[1] + '.' + m[2]), inferred: false };
    m = n.match(/(\d+(?:\.\d+)?)\s*V(?![A-Z0-9])/);
    if (m) return { volts: Number(m[1]), inferred: false };
    if (/VCC|VDD|VBUS|VIN/.test(n)) return { volts: 5, inferred: true };
    return null;
  }
  function netsOf(comp, nets) {
    var out = [];
    nets.forEach(function (pins, name) {
      var mine = pins.filter(function (p) { return p.designator === comp.designator; });
      if (mine.length) out.push({ name: name, pins: mine });
    });
    return out;
  }
  function fmtOhms(r) {
    if (r == null) return '—';
    if (r >= 1e6) return (Math.round(r / 1e6 * 1000) / 1000) + 'MΩ';
    if (r >= 1e3) return (Math.round(r / 1e3 * 1000) / 1000) + 'kΩ';
    return (Math.round(r * 1000) / 1000) + 'Ω';
  }

  function analyzeElectrical(comps, nets) {
    var leds = [];
    var resistors = [];
    var findings = [];
    var used = {};
    var ledComps = comps.filter(isLed);
    var resComps = comps.filter(isResistor);
    function addFinding(ruleId, severity, message, refdes, related) {
      findings.push({ ruleId: ruleId, severity: severity, message: message, evidence: { refdes: refdes, relatedRefdes: related } });
    }
    function powerOf(entry, comp, currentA, voltage, R) {
      var rated = parseRatedPower(comp);
      var P = currentA != null ? currentA * currentA * R : (voltage * voltage) / R;
      var ratio = P / rated.watts;
      var st = ratio > 1 ? 'FAIL' : ratio > 0.5 ? 'WARN' : 'OK';
      entry.powerMw = Math.round(P * 1000 * 100) / 100;
      entry.ratedPowerW = rated.watts;
      entry.powerPackage = rated.label;
      entry.powerRatio = Math.round(ratio * 1000) / 1000;
      entry.powerStatus = st;
      if (st === 'FAIL') addFinding('E002', 'FAIL', '电阻 ' + comp.designator + ' 功耗 ' + entry.powerMw + 'mW 超过额定功率 ' + (rated.watts * 1000) + 'mW（' + rated.label + '）', comp.designator, '');
      else if (st === 'WARN') addFinding('E002', 'WARN', '电阻 ' + comp.designator + ' 功耗 ' + entry.powerMw + 'mW 占额定 ' + (rated.watts * 1000) + 'mW 的 ' + Math.round(ratio * 100) + '%，余量不足（>50%）', comp.designator, '');
    }

    ledComps.forEach(function (led) {
      var ledNets = netsOf(led, nets);
      var entry = {
        refdes: led.designator, value: led.value || led.deviceName || '', supplyNet: '', supplyV: null, forwardV: ledVf(led),
        resistorRefdes: null, resistorValue: '', resistance: null, currentMa: null, currentStatus: 'UNKNOWN',
        powerMw: null, ratedPowerW: null, powerPackage: null, powerRatio: null, powerStatus: 'UNKNOWN', status: 'UNKNOWN', formula: '', message: ''
      };
      var anodeNet = '', cathodeNet = '';
      led.pins.forEach(function (p) {
        var nm = String(p.name || '').trim().toUpperCase();
        if (nm === 'A' || nm.indexOf('ANODE') >= 0) anodeNet = p.net || '';
        else if (nm === 'K' || nm === 'C' || nm.indexOf('CATHODE') >= 0) cathodeNet = p.net || '';
      });
      var gndOnLed = ledNets.find(function (ln) { var v = netVoltage(ln.name); return v && v.volts === 0; });
      if (!anodeNet) anodeNet = (ledNets.find(function (ln) { return ln.name !== (cathodeNet || (gndOnLed && gndOnLed.name)); }) || {}).name || '';
      if (!cathodeNet) cathodeNet = gndOnLed ? gndOnLed.name : '';
      function findSeriesWith(sharedNet, kind) {
        var fallback = null;
        for (var j = 0; j < resComps.length; j++) {
          var r = resComps[j];
          if (r.designator === led.designator) continue;
          var rNets = netsOf(r, nets);
          if (rNets.length < 2) continue;
          var shared = rNets.find(function (x) { return x.name === sharedNet; });
          if (!shared) continue;
          var other = rNets.find(function (x) { return x.name !== sharedNet; });
          if (!other) continue;
          var cand = { r: r, mid: shared.name, other: other.name, ledNet: sharedNet };
          var ov = netVoltage(other.name);
          if (kind === 'supply' && ov && ov.volts > 0) return cand;
          if (kind === 'ground' && ov && ov.volts === 0) return cand;
          if (!fallback) fallback = cand;
        }
        return fallback;
      }
      var series = null;
      var seriesFromCathode = false;
      var anodeV = netVoltage(anodeNet);
      if (anodeNet && !(anodeV && anodeV.volts > 0)) {
        series = findSeriesWith(anodeNet, 'supply');
      }
      if (!series && cathodeNet) {
        var cTry = findSeriesWith(cathodeNet, 'ground');
        if (cTry) { series = cTry; seriesFromCathode = true; }
      }
      if (!series) {
        var volts = ledNets.map(function (ln) { return { ln: ln, v: netVoltage(ln.name) }; });
        var sup = volts.find(function (x) { return x.v && x.v.volts > 0; });
        var gnd = volts.find(function (x) { return x.v && x.v.volts === 0; });
        if (sup && gnd) {
          entry.status = 'FAIL'; entry.currentStatus = 'FAIL'; entry.supplyNet = sup.ln.name; entry.supplyV = sup.v.volts;
          entry.message = 'LED 直接接在电源与地之间，缺少限流电阻';
          addFinding('E001', 'FAIL', 'LED ' + led.designator + ' 直接接在 ' + sup.ln.name + '（' + sup.v.volts + 'V）与地之间，缺少限流电阻', led.designator, '');
        } else {
          entry.message = '未找到与 LED 串联的限流电阻（可能通过网络标签跨页）';
        }
        leds.push(entry);
        return;
      }
      used[series.r.designator] = true;
      var supplyV = seriesFromCathode ? netVoltage(anodeNet) : netVoltage(series.other);
      var ground = null;
      if (seriesFromCathode) {
        ground = { name: series.other };
      } else {
        var ledOther = ledNets.filter(function (ln) { return ln.name !== series.ledNet; });
        ground = ledOther.find(function (ln) { var v = netVoltage(ln.name); return v && v.volts === 0; });
      }
      var R = parseResistance(series.r);
      var vf = entry.forwardV;
      entry.resistorRefdes = series.r.designator;
      entry.resistorValue = series.r.value || series.r.deviceName || '';
      entry.resistance = R;
      entry.supplyNet = seriesFromCathode ? anodeNet : series.other;
      entry.supplyV = supplyV ? supplyV.volts : null;
      var resEntry = { refdes: series.r.designator, role: 'series', forLed: led.designator, value: entry.resistorValue, resistance: R, supplyNet: entry.supplyNet, supplyV: entry.supplyV, currentMa: null, powerMw: null, ratedPowerW: null, powerPackage: null, powerRatio: null, powerStatus: 'UNKNOWN' };
      if (!supplyV || supplyV.volts <= 0) {
        entry.message = '未能确定限流电阻 ' + series.r.designator + ' 电源侧网络（' + entry.supplyNet + '）的电压';
      } else if (!ground) {
        entry.message = 'LED ' + led.designator + ' 的另一端未连接到地网络，无法形成完整回路';
      } else if (R == null) {
        entry.message = '无法解析限流电阻 ' + series.r.designator + ' 的阻值（值：' + entry.resistorValue + '）';
      } else {
        var I = (supplyV.volts - vf) / R;
        var mA = Math.round(I * 1000 * 100) / 100;
        entry.currentMa = mA;
        resEntry.currentMa = mA;
        entry.formula = '(' + supplyV.volts + 'V - ' + vf.toFixed(1) + 'V) / ' + fmtOhms(R) + ' = ' + mA.toFixed(2) + 'mA';
        if (I <= 0) {
          entry.currentStatus = 'WARN'; entry.status = 'WARN';
          entry.message = '电源电压 ' + supplyV.volts + 'V 不高于 LED 压降 ' + vf + 'V，LED 不会点亮';
          addFinding('E001', 'WARN', 'LED ' + led.designator + ' 电源电压 ' + supplyV.volts + 'V 不高于正向压降 ' + vf.toFixed(1) + 'V，无法点亮', led.designator, series.r.designator);
        } else if (mA > 20) {
          entry.currentStatus = 'FAIL'; entry.status = 'FAIL';
          entry.message = '电流 ' + mA.toFixed(2) + 'mA 超过 20mA 上限';
          addFinding('E001', 'FAIL', 'LED ' + led.designator + ' 电流 ' + mA.toFixed(2) + 'mA 超过 20mA 上限（' + supplyV.volts + 'V 经 ' + series.r.designator + '=' + fmtOhms(R) + ' 供电，压降按 ' + vf.toFixed(1) + 'V）', led.designator, series.r.designator);
        } else if (mA < 0.5) {
          entry.currentStatus = 'WARN'; entry.status = 'WARN';
          entry.message = '电流仅 ' + mA.toFixed(2) + 'mA，亮度可能不足';
          addFinding('E001', 'WARN', 'LED ' + led.designator + ' 电流仅 ' + mA.toFixed(2) + 'mA（低于 0.5mA），亮度可能不足', led.designator, series.r.designator);
        } else {
          entry.currentStatus = 'OK'; entry.status = 'OK';
          entry.message = '电流 ' + mA.toFixed(2) + 'mA，在安全范围内';
        }
        powerOf(resEntry, series.r, I, supplyV.volts, R);
        entry.powerMw = resEntry.powerMw; entry.ratedPowerW = resEntry.ratedPowerW; entry.powerPackage = resEntry.powerPackage; entry.powerRatio = resEntry.powerRatio; entry.powerStatus = resEntry.powerStatus;
        if (resEntry.powerStatus === 'FAIL') entry.status = 'FAIL';
        else if (resEntry.powerStatus === 'WARN' && entry.status !== 'FAIL') entry.status = 'WARN';
      }
      resistors.push(resEntry);
      leds.push(entry);
    });

    // 电源对地直通电阻
    resComps.forEach(function (r) {
      if (used[r.designator]) return;
      var rNets = netsOf(r, nets);
      if (rNets.length < 2) return;
      var sup = null, gnd = null;
      rNets.forEach(function (rn) {
        var v = netVoltage(rn.name);
        if (!v) return;
        if (v.volts > 0 && !sup) sup = { name: rn.name, v: v };
        if (v.volts === 0 && !gnd) gnd = { name: rn.name, v: v };
      });
      if (!sup || !gnd) return;
      var R = parseResistance(r);
      if (R == null) return;
      var entry = { refdes: r.designator, role: 'shunt', forLed: null, value: r.value || r.deviceName || '', resistance: R, supplyNet: sup.name, supplyV: sup.v.volts, currentMa: Math.round((sup.v.volts / R) * 1000 * 100) / 100, powerMw: null, ratedPowerW: null, powerPackage: null, powerRatio: null, powerStatus: 'UNKNOWN' };
      powerOf(entry, r, null, sup.v.volts, R);
      resistors.push(entry);
    });

    return { leds: leds, resistors: resistors, findings: findings };
  }

  /* ---------- 渲染 ---------- */
  function renderAll() {
    var name = S.project && (S.project.friendlyName || S.project.name);
    $('projectName').textContent = '当前工程：' + (name || '未命名') + ' · ' + S.comps.length + ' 器件 · ' + S.nets.size + ' 网络';
    var pill = $('statusPill');
    pill.className = 'status-pill ' + S.summary.status;
    pill.querySelector('span').textContent = S.summary.status === 'FAIL' ? '存在失败' : S.summary.status === 'WARN' ? '有警告' : '全部通过';
    renderRules();
    renderTabs();
    renderSchematic();
    renderPcb();
    renderElectrical();
    renderInspector();
  }

  function renderRules() {
    $('ruleSub').textContent = S.summary.totalRules + ' 条规则 · ' + S.summary.fail + ' 失败 / ' + S.summary.warn + ' 警告 / ' + S.summary.passRules + ' 通过';
    var order = { FAIL: 0, WARN: 1, PASS: 2 };
    var list = S.rules.filter(function (r) { return S.ui.filter === 'all' ? true : r.status === S.ui.filter; })
      .slice().sort(function (a, b) { return order[a.status] - order[b.status]; });
    var box = $('ruleList');
    if (!list.length) { box.innerHTML = '<div class="insp-hint" style="padding:8px 6px">当前筛选下没有规则。</div>'; return; }
    box.innerHTML = list.map(function (rule, idx) {
      var expanded = !!S.ui.expandedRules[rule.id];
      var limit = expanded ? rule.findings.length : 4;
      var shown = rule.findings.slice(0, limit);
      var fs = shown.map(function (f, i) {
        var key = rule.id + '::' + i;
        return '<div class="finding' + (S.ui.activeFinding === key ? ' active' : '') + '" data-finding="' + esc(key) + '">' +
          '<span class="sev ' + f.severity + '">' + f.severity + '</span><span>' + esc(f.message) + '</span></div>';
      }).join('');
      if (rule.findings.length > shown.length) {
        fs += '<div class="finding more" data-more="' + esc(rule.id) + '"><span>还有 ' + (rule.findings.length - shown.length) + ' 项 · 点击展开全部</span></div>';
      } else if (expanded && rule.findings.length > 4) {
        fs += '<div class="finding more" data-more="' + esc(rule.id) + '"><span>收起</span></div>';
      }
      return '<div class="rule-item st-' + rule.status + (rule.status === 'PASS' ? ' pass' : '') + '" style="--i:' + idx + '">' +
        '<div class="rule-top"><span class="dot"></span><span class="rule-id">' + esc(rule.id) + '</span><span class="rule-title">' + esc(rule.title) + '</span><span class="rule-count">' + (rule.status === 'PASS' ? 'PASS' : rule.findings.length) + '</span></div>' +
        (rule.findings.length ? '<div class="rule-findings">' + fs + '</div>' : '') + '</div>';
    }).join('');
    box.querySelectorAll('.finding').forEach(function (el) {
      el.addEventListener('click', function () {
        if (el.dataset.more) {
          S.ui.expandedRules[el.dataset.more] = !S.ui.expandedRules[el.dataset.more];
          renderRules();
          return;
        }
        var parts = el.dataset.finding.split('::');
        var rule = S.rules.find(function (r) { return r.id === parts[0]; });
        var f = rule && rule.findings[Number(parts[1])];
        if (f) selectFinding(f, el.dataset.finding);
      });
    });
  }

  function renderTabs() {
    document.querySelectorAll('#tabs .tab').forEach(function (b) { b.classList.toggle('on', b.dataset.view === S.ui.view); });
    document.querySelectorAll('.view').forEach(function (v) { v.classList.toggle('on', v.id === 'view-' + S.ui.view); });
    var count = S.electrical.leds.length + S.electrical.resistors.filter(function (r) { return r.role !== 'series'; }).length;
    var badge = $('elecBadge');
    if (count > 0) { badge.hidden = false; badge.textContent = String(count); } else { badge.hidden = true; }
    $('stageMeta').textContent = S.ui.view === 'schematic'
      ? S.comps.length + ' 器件 · ' + S.nets.size + ' 网络'
      : S.ui.view === 'pcb'
        ? (S.pcb.loaded ? S.pcb.components.length + ' 器件 · ' + (S.pcb.outline.length >= 3 ? '已识别板框' : '无板框') : '未读取到 PCB')
        : S.electrical.leds.length + ' 个 LED · ' + S.electrical.resistors.length + ' 个电阻核算';
  }

  function renderSchematic() {
    var img = $('schSvg');
    if (S.svgUrl) {
      img.src = S.svgUrl;
      img.style.display = 'block';
      img.style.width = Math.round(S.ui.zoom * 100) + '%';
      $('zoomVal').textContent = Math.round(S.ui.zoom * 100) + '%';
    } else {
      img.removeAttribute('src');
      img.style.display = 'none';
    }
    var foot = $('stageFoot');
    if (S.ui.view === 'schematic') {
      foot.innerHTML = '<span>图纸预览来自嘉立创EDA 导出 SVG</span><span>' + S.comps.length + ' 器件 · ' + S.nets.size + ' 网络</span>';
    }
  }

  function renderPcb() {
    var wrap = $('pcbWrap');
    if (!S.pcb.loaded) {
      wrap.innerHTML = '<div class="empty-state"><div class="big">未读取到 PCB 数据</div><div>' + esc(S.pcb.error || '当前工程可能没有 PCB 文档') + '</div></div>';
      return;
    }
    var comps = S.pcb.components;
    var outline = S.pcb.outline;
    if (comps.length === 0 && outline.length < 3) {
      wrap.innerHTML = '<div class="empty-state"><div class="big">PCB 尚无器件与板框</div><div>当前工程有 ' + S.pcb.boards + ' 个 PCB 文档，但里面没有放置器件；X001 会提示原理图器件在 PCB 中缺失。</div></div>';
      return;
    }
    var parts = [];
    var xs = [], ys = [];
    outline.forEach(function (p) { xs.push(p[0]); ys.push(p[1]); });
    comps.forEach(function (c) { xs.push(c.x); ys.push(c.y); });
    var minX = Math.min.apply(null, xs), maxX = Math.max.apply(null, xs), minY = Math.min.apply(null, ys), maxY = Math.max.apply(null, ys);
    var w = Math.max(maxX - minX, 100), h = Math.max(maxY - minY, 80), size = Math.max(w, h), pad = size * 0.12;
    var sparse = comps.length <= 12;
    var cw = sparse ? size * 0.075 : Math.max(size * 0.032, 16), ch = sparse ? size * 0.04 : Math.max(size * 0.017, 10);
    var fs = sparse ? ch * 0.42 : 0;
    var sw = Math.max(size * 0.0014, 1), grid = Math.max(size / 16, 12);
    var vb = (minX - pad) + ' ' + (minY - pad) + ' ' + (w + pad * 2) + ' ' + (h + pad * 2);
    parts.push('<svg viewBox="' + vb + '" xmlns="http://www.w3.org/2000/svg">');
    parts.push('<defs><pattern id="g" width="' + grid + '" height="' + grid + '" patternUnits="userSpaceOnUse"><circle cx="' + (grid * 0.04) + '" cy="' + (grid * 0.04) + '" r="' + (grid * 0.035) + '" fill="rgba(120,150,200,.16)"/></pattern><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="rgba(34,211,238,.16)"/><stop offset="1" stop-color="rgba(52,211,153,.07)"/></linearGradient></defs>');
    parts.push('<rect x="' + (minX - pad) + '" y="' + (minY - pad) + '" width="' + (w + pad * 2) + '" height="' + (h + pad * 2) + '" fill="url(#g)"/>');
    if (outline.length >= 3) parts.push('<polygon points="' + outline.map(function (p) { return p.join(','); }).join(' ') + '" fill="url(#bg)" stroke="#38bdf8" stroke-width="' + sw + '"/>');
    comps.forEach(function (c) {
      var bad = outline.length >= 3 && !pointInPolygon(c.x, c.y, outline);
      var sel = S.ui.selectedRef === c.designator;
      var label = fs ? '<text x="' + c.x + '" y="' + (c.y + fs * 0.35) + '" text-anchor="middle" fill="' + (sel ? '#fde68a' : '#e8f2ff') + '" font-family="Consolas,monospace" font-size="' + fs + '" font-weight="700">' + esc(c.designator) + '</text>' : '';
      var callout = sel && !fs ? '<text x="' + c.x + '" y="' + (c.y - ch * 1.15) + '" text-anchor="middle" fill="#fde68a" stroke="#0b1220" stroke-width="' + (size * 0.006) + '" paint-order="stroke" font-family="Consolas,monospace" font-size="' + (size * 0.038) + '" font-weight="700">' + esc(c.designator) + '</text>' : '';
      parts.push('<g data-pcb-ref="' + esc(c.designator) + '" style="cursor:pointer">' +
        '<rect x="' + (c.x - cw / 2) + '" y="' + (c.y - ch / 2) + '" width="' + cw + '" height="' + ch + '" rx="' + (ch * 0.24) + '" fill="' + (bad ? 'rgba(251,113,133,.18)' : sel ? 'rgba(245,158,11,.28)' : '#13233c') + '" stroke="' + (bad ? '#fb7185' : sel ? '#f59e0b' : '#4a6b99') + '" stroke-width="' + (sw * (sel ? 0.9 : 0.5)) + '"' + (bad ? ' stroke-dasharray="' + (sw * 1.5) + ' ' + sw + '"' : '') + '/>' + label + callout + '</g>');
    });
    parts.push('</svg>');
    wrap.innerHTML = '<div class="pcb-card"><div class="pcb-svg-wrap">' + parts.join('') + '</div><div class="pcb-comp-list">' +
      comps.map(function (c) { var bad = outline.length >= 3 && !pointInPolygon(c.x, c.y, outline); return '<span class="pcb-chip' + (bad ? ' bad' : '') + '" data-comp="' + esc(c.designator) + '">' + esc(c.designator) + '</span>'; }).join('') +
      '</div></div>';
    wrap.querySelectorAll('[data-comp], [data-pcb-ref]').forEach(function (el) {
      el.addEventListener('click', function () { selectComp(el.dataset.comp || el.dataset.pcbRef); });
    });
  }

  function renderElectrical() {
    var wrap = $('elecWrap');
    var cards = [];
    S.electrical.leds.forEach(function (led, i) {
      var st = led.status || 'UNKNOWN';
      var cur = led.currentMa;
      var curPos = cur == null ? 0 : Math.min(100, Math.max(0, (cur / 40) * 100));
      var ratio = led.powerRatio;
      var pPos = ratio == null ? 0 : Math.min(100, (ratio / 1.2) * 100);
      var reco = buildReco(led);
      cards.push('<div class="elec-card" style="--i:' + i + '">' +
        '<div class="elec-head"><span class="ref">' + esc(led.refdes) + '</span><span class="desc">' + esc(led.value || 'LED') + ' · 限流电阻 ' + esc(led.resistorRefdes || '未找到') + (led.resistorValue ? '（' + esc(led.resistorValue) + '）' : '') + '</span><span class="pill ' + st + '">' + (st === 'OK' ? '安全' : st === 'FAIL' ? '超限' : st === 'WARN' ? '需注意' : '待确认') + '</span></div>' +
        '<div class="elec-path"><span class="node">' + esc(led.supplyNet || '电源') + (led.supplyV != null ? ' · ' + led.supplyV + 'V' : '') + '</span><span class="arrow">→</span><span class="node">' + esc(led.resistorRefdes || 'R?') + (led.resistance ? ' · ' + fmtOhms(led.resistance) : '') + '</span><span class="arrow">→</span><span class="node">' + esc(led.refdes) + ' · Vf ' + (led.forwardV != null ? led.forwardV + 'V' : '—') + '</span><span class="arrow">→</span><span class="node">GND</span></div>' +
        '<div class="elec-metrics">' +
        '<div class="metric"><div class="k"><span>LED 工作电流</span><span class="pill ' + led.currentStatus + '">' + (led.currentStatus === 'OK' ? '≤ 20mA' : led.currentStatus === 'FAIL' ? '> 20mA' : led.currentStatus) + '</span></div><div class="v" style="color:' + (led.currentStatus === 'FAIL' ? 'var(--red)' : led.currentStatus === 'WARN' ? 'var(--amber)' : 'var(--green)') + '">' + (cur == null ? '—' : cur.toFixed(2)) + '<small> mA</small></div><div class="formula">' + esc(led.formula || '—') + '</div><div class="gauge"><div class="safe" style="left:1.25%;width:48.75%"></div><div class="marker" style="left:' + curPos + '%"></div></div><div class="gauge-labels"><span>0</span><span>安全区 0.5–20mA</span><span>40mA</span></div></div>' +
        '<div class="metric"><div class="k"><span>限流电阻功耗</span><span class="pill ' + led.powerStatus + '">' + (led.powerStatus === 'OK' ? '余量充足' : led.powerStatus === 'FAIL' ? '超过额定' : led.powerStatus === 'WARN' ? '余量不足' : '待确认') + '</span></div><div class="v" style="color:' + (led.powerStatus === 'FAIL' ? 'var(--red)' : led.powerStatus === 'WARN' ? 'var(--amber)' : 'var(--green)') + '">' + (led.powerMw == null ? '—' : led.powerMw) + '<small> mW</small></div><div class="formula">额定 ' + (led.ratedPowerW != null ? led.ratedPowerW * 1000 + 'mW' : '—') + (led.powerPackage ? ' · ' + esc(led.powerPackage) : '') + (ratio != null ? ' · 占 ' + Math.round(ratio * 100) + '%' : '') + '</div><div class="gauge"><div class="safe" style="left:0;width:41.6%"></div><div class="marker" style="left:' + pPos + '%"></div></div><div class="gauge-labels"><span>0</span><span>建议 ≤ 50% 额定</span><span>120%</span></div></div>' +
        '</div><div class="elec-reco' + (st === 'OK' ? ' ok' : '') + '">' + reco + '</div></div>');
    });
    S.electrical.resistors.filter(function (r) { return r.role !== 'series'; }).forEach(function (r, i) {
      var st = r.powerStatus || 'UNKNOWN';
      cards.push('<div class="elec-card" style="--i:' + (S.electrical.leds.length + i) + '"><div class="elec-head"><span class="ref">' + esc(r.refdes) + '</span><span class="desc">' + esc(r.value) + ' · ' + esc(r.supplyNet) + ' ' + r.supplyV + 'V 直通电阻</span><span class="pill ' + st + '">' + st + '</span></div><div class="elec-metrics" style="grid-template-columns:1fr"><div class="metric"><div class="k"><span>电阻功耗</span><span class="pill ' + st + '">' + Math.round((r.powerRatio || 0) * 100) + '% 额定</span></div><div class="v" style="color:' + (st === 'FAIL' ? 'var(--red)' : st === 'WARN' ? 'var(--amber)' : 'var(--green)') + '">' + r.powerMw + '<small> mW</small></div><div class="formula">' + fmtOhms(r.resistance) + ' · 额定 ' + (r.ratedPowerW * 1000) + 'mW · ' + esc(r.powerPackage || '') + '</div></div></div></div>');
    });
    if (!cards.length) {
      wrap.innerHTML = '<div class="empty-state"><div class="big">当前工程没有可核算的 LED 回路</div><div>E001/E002 会按网表连通关系核算 LED 限流电流与电阻功耗余量。</div><div>在原理图中放置「电源 → 限流电阻 → LED → 地」后重新体检即可看到结果。</div></div>';
    } else {
      wrap.innerHTML = cards.join('') + '<div class="elec-note">核算口径：LED 正向压降按颜色/属性估算（默认 2.0V）；电源电压从网络名推断（5V / 3V3 / 12V，VCC 未标注按 5V）；电阻额定功率按器件属性或封装（0603=0.1W、0805=0.125W、1206=0.25W）。投板前快速校核，关键参数以数据手册为准。</div>';
    }
  }

  function buildReco(led) {
    var parts = [];
    if (led.status === 'OK' && led.currentMa != null) {
      parts.push('电流 ' + led.currentMa.toFixed(2) + 'mA、电阻功耗 ' + led.powerMw + 'mW，均在安全区，无需调整。');
    } else if (led.currentStatus === 'FAIL' && led.supplyV != null) {
      var rMin = Math.ceil((led.supplyV - led.forwardV) / 0.015);
      parts.push('建议把限流电阻 ' + led.resistorRefdes + ' 从 ' + fmtOhms(led.resistance) + ' 提高到 ≥ ' + rMin + 'Ω（按 15mA 目标），常见取 1kΩ 时电流约 ' + (((led.supplyV - led.forwardV) / 1000) * 1000).toFixed(1) + 'mA。');
      if (led.powerStatus !== 'OK') parts.push('当前功耗 ' + led.powerMw + 'mW 已达额定 ' + (led.ratedPowerW * 1000) + 'mW 的 ' + Math.round(led.powerRatio * 100) + '%。');
    } else if (led.currentStatus === 'WARN' && led.currentMa != null && led.currentMa < 0.5 && led.supplyV != null && led.resistance) {
      var targetR = Math.max(1, Math.round(((led.supplyV - led.forwardV) / 0.004) / 10) * 10);
      parts.push('电流仅 ' + led.currentMa.toFixed(2) + 'mA，亮度可能不足；建议把 ' + led.resistorRefdes + ' 从 ' + fmtOhms(led.resistance) + ' 减小到约 ' + fmtOhms(targetR) + '（约 4mA，按 Vf ' + led.forwardV + 'V 估算），并结合 LED 数据手册确认。');
    } else {
      parts.push(led.message || '请结合器件数据手册确认工作点。');
    }
    return esc(parts.join(' '));
  }

  function renderInspector() {
    var box = $('inspector');
    var sub = $('inspectorSub');
    var comp = S.ui.selectedRef ? findComp(S.ui.selectedRef) : null;
    if (comp) {
      sub.textContent = '器件详情';
      var pins = comp.pins.length
        ? '<table class="pin-table"><thead><tr><th>引脚</th><th>名称</th><th>网络</th></tr></thead><tbody>' + comp.pins.map(function (p) {
            return '<tr><td>' + esc(p.number) + '</td><td>' + esc(p.name || '—') + '</td><td>' + esc(p.net || '—') + '</td></tr>';
          }).join('') + '</tbody></table>'
        : '<div class="insp-hint" style="margin-top:5px">没有解析到引脚信息</div>';
      var fs = S.findings.filter(function (f) { return f.evidence && (f.evidence.refdes === comp.designator || f.evidence.relatedRefdes === comp.designator); });
      box.innerHTML = '<div class="insp-card"><div class="insp-title"><span class="ref">' + esc(comp.designator) + '</span><span class="sub">' + esc(comp.deviceName || comp.value || '器件') + '</span></div>' +
        '<div class="kv"><div class="k">器件值</div><div class="v">' + esc(comp.value || '—') + '</div><div class="k">立创编号</div><div class="v">' + esc(comp.lcsc || '—') + '</div><div class="k">封装</div><div class="v">' + esc(comp.footprint || '—') + '</div><div class="k">器件名</div><div class="v">' + esc(comp.deviceName || '—') + '</div></div>' +
        '<div class="section-label">引脚与网络（' + comp.pins.length + '）</div>' + pins +
        (fs.length ? '<div class="section-label">关联问题（' + fs.length + '）</div><div class="insp-findings">' + fs.map(function (f) { return '<div class="finding"><span class="sev ' + f.severity + '">' + f.severity + '</span><span>' + esc(f.ruleId) + ' ' + esc(f.message) + '</span></div>'; }).join('') + '</div>' : '') +
        '<div class="actions"><button class="btn primary" data-locate="schematic">原理图中定位</button><button class="btn" data-locate="pcb">PCB 中定位</button></div></div>';
      bindInspectorActions();
      return;
    }
    if (S.ui.activeFinding) {
      var key = S.ui.activeFinding.split('::');
      var rule = S.rules.find(function (r) { return r.id === key[0]; });
      var f = rule && rule.findings[Number(key[1])];
      if (f) {
        sub.textContent = '规则证据';
        var ref = f.evidence && (f.evidence.refdes || f.evidence.relatedRefdes);
        box.innerHTML = '<div class="insp-card"><div class="insp-title"><span class="sev ' + f.severity + '">' + f.severity + '</span><span class="ref" style="font-size:13px">' + esc(f.ruleId) + '</span><span class="sub">' + esc(rule.title) + '</span></div>' +
          '<div class="insp-hint" style="color:#dbeafe">' + esc(f.message) + '</div>' +
          (ref ? '<div class="kv" style="margin-top:7px"><div class="k">相关位号</div><div class="v">' + esc(ref) + '</div></div><div class="actions"><button class="btn primary" data-locate="schematic">原理图中定位</button><button class="btn" data-locate="pcb">PCB 中定位</button></div>' : '') +
          '</div>';
        bindInspectorActions();
        return;
      }
    }
    sub.textContent = '选择器件或规则证据';
    box.innerHTML = '<div class="insp-card"><div class="insp-hint">点击左侧规则证据，或从下面选择器件，查看引脚连接并一键在嘉立创EDA 原理图/PCB 中定位高亮。</div>' +
      '<div class="section-label">器件列表（' + S.comps.length + '）</div><div class="comp-list">' +
      S.comps.map(function (c) {
        var hasFail = S.findings.some(function (f) { return f.severity === 'FAIL' && f.evidence && (f.evidence.refdes === c.designator || f.evidence.relatedRefdes === c.designator); });
        return '<div class="comp-row" data-comp="' + esc(c.designator) + '"><span class="ref">' + esc(c.designator || '?') + '</span><span class="val">' + esc(c.value || c.deviceName || '') + '</span>' + (hasFail ? '<span class="flag">FAIL</span>' : '') + '</div>';
      }).join('') + '</div></div>';
    box.querySelectorAll('[data-comp]').forEach(function (el) { el.addEventListener('click', function () { selectComp(el.dataset.comp); }); });
  }

  function bindInspectorActions() {
    document.querySelectorAll('#inspector [data-locate]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var ref = S.ui.selectedRef;
        if (!ref && S.ui.activeFinding) {
          var parts = S.ui.activeFinding.split('::');
          var rule = S.rules.find(function (r) { return r.id === parts[0]; });
          var f = rule && rule.findings[Number(parts[1])];
          ref = f && f.evidence && (f.evidence.refdes || f.evidence.relatedRefdes);
        }
        if (ref) locateRef(ref, btn.dataset.locate);
      });
    });
  }

  function findComp(ref) { return S.comps.find(function (c) { return c.designator === ref; }); }

  function selectComp(ref) {
    S.ui.selectedRef = ref;
    S.ui.activeFinding = null;
    renderRules();
    renderPcb();
    renderInspector();
  }

  function selectFinding(f, key) {
    S.ui.activeFinding = key;
    var ref = f.evidence && (f.evidence.refdes || f.evidence.relatedRefdes);
    S.ui.selectedRef = ref || null;
    if (f.ruleId === 'P002' || f.ruleId === 'X002') { S.ui.view = 'pcb'; }
    else if (f.ruleId === 'X001' || f.ruleId === 'P001') { S.ui.view = 'schematic'; }
    renderRules();
    renderTabs();
    renderSchematic();
    renderPcb();
    renderElectrical();
    renderInspector();
    if (ref) locateRef(ref, S.ui.view === 'pcb' ? 'pcb' : 'schematic');
  }

  /* ---------- 在编辑器中定位 ---------- */
  async function locateRef(refdes, side) {
    var E = S.eda || getEda();
    if (!E) return;
    try {
      setFoot('正在定位 ' + refdes + (side === 'pcb' ? '（PCB）' : '（原理图）') + '…');
      var tabId = '';
      var targetX = null, targetY = null;
      if (side === 'pcb') {
        if (S.pcbUuid) {
          var ptab = await E.dmt_EditorControl.openDocument(S.pcbUuid);
          await E.dmt_EditorControl.waitForDocumentReady(ptab);
          await sleep(250);
        }
        if (E.pcb_SelectControl && E.pcb_SelectControl.doCrossProbeSelect) {
          await E.pcb_SelectControl.doCrossProbeSelect([refdes], undefined, undefined, true, true);
        }
        await sleep(150);
        try { await E.dmt_EditorControl.zoomToSelectedPrimitives(); } catch (e) {}
      } else {
        if (S.schPageUuid) {
          var stab = await E.dmt_EditorControl.openDocument(S.schPageUuid);
          await E.dmt_EditorControl.waitForDocumentReady(stab);
          await sleep(250);
        }
        if (E.sch_SelectControl && E.sch_SelectControl.doCrossProbeSelect) {
          E.sch_SelectControl.doCrossProbeSelect([refdes], undefined, undefined, true, true);
        }
        try {
          var sinfo = await E.dmt_SelectControl.getCurrentDocumentInfo();
          tabId = sinfo && sinfo.tabId || '';
        } catch (e) {}
        try {
          var scomps = await E.sch_PrimitiveComponent.getAll();
          var sc = (scomps || []).find(function (c) { return String(c.designator || '') === refdes; });
          if (sc) { targetX = Number(sc.x); targetY = Number(sc.y); }
        } catch (e) {}
        await sleep(150);
        if (targetX != null && targetY != null && isFinite(targetX) && isFinite(targetY)) {
          try { await E.dmt_EditorControl.zoomTo(targetX, targetY, 120, tabId); } catch (e) { await E.dmt_EditorControl.zoomToSelectedPrimitives(); }
        } else {
          try { await E.dmt_EditorControl.zoomToSelectedPrimitives(); } catch (e) {}
        }
      }
      setFoot('已在' + (side === 'pcb' ? ' PCB ' : '原理图') + '中选中并定位 ' + refdes + '，正在收起面板…');
      await sleep(350);
      try { if (E.sys_IFrame && E.sys_IFrame.hideIFrame) await E.sys_IFrame.hideIFrame('lceda-preflight-panel'); } catch (e) {}
      setFoot('已在' + (side === 'pcb' ? ' PCB ' : '原理图') + '中选中并定位 ' + refdes + '（从 高级 → 投板前体检 可重新打开面板）');
    } catch (err) {
      setFoot('定位失败：' + (err && err.message ? err.message : err));
    }
  }

  function renderFatal(msg) {
    $('projectName').textContent = '读取失败';
    var pill = $('statusPill');
    pill.className = 'status-pill FAIL';
    pill.querySelector('span').textContent = '无法体检';
    $('ruleList').innerHTML = '<div class="empty-state"><div class="big">无法读取当前工程</div><div>' + esc(msg) + '</div><div>请打开一个原理图页后点击右上角「重新体检」。</div></div>';
    $('inspector').innerHTML = '<div class="insp-card"><div class="insp-hint">' + esc(msg) + '</div></div>';
    $('pcbWrap').innerHTML = '';
    $('elecWrap').innerHTML = '';
    $('schSvg').style.display = 'none';
    setFoot('读取失败：' + msg);
  }

  /* ---------- 事件绑定 ---------- */
  function bind() {
    $('btnRecheck').addEventListener('click', runCheck);
    $('btnClose').addEventListener('click', async function () {
      var E = getEda();
      try { if (E && E.sys_IFrame) await E.sys_IFrame.closeIFrame('lceda-preflight-panel'); } catch (e) {}
    });
    $('filters').querySelectorAll('.chip').forEach(function (b) {
      b.addEventListener('click', function () {
        S.ui.filter = b.dataset.filter;
        $('filters').querySelectorAll('.chip').forEach(function (x) { x.classList.toggle('on', x === b); });
        renderRules();
      });
    });
    $('tabs').querySelectorAll('.tab').forEach(function (b) {
      b.addEventListener('click', function () {
        S.ui.view = b.dataset.view;
        renderTabs(); renderSchematic(); renderPcb(); renderElectrical();
      });
    });
    $('zoomIn').addEventListener('click', function () { S.ui.zoom = Math.min(3, S.ui.zoom + 0.2); renderSchematic(); });
    $('zoomOut').addEventListener('click', function () { S.ui.zoom = Math.max(0.5, S.ui.zoom - 0.2); renderSchematic(); });
    $('zoomFit').addEventListener('click', function () { S.ui.zoom = 1; renderSchematic(); });
  }

  bind();
  runCheck();
})();
