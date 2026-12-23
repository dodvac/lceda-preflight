/* 叠层与阻抗规划助手 · 嘉立创EDA 内嵌面板
 * 读取当前 PCB 的真实叠层、走线、过孔 → 按板厂工艺能力做阻抗与工艺对账，并可定位到具体图元。
 * 计算核心在 core.js（window.LcedaPlanCore）。
 */
(function () {
  'use strict';

  var C = window.LcedaPlanCore;
  if (!C) {
    document.body.innerHTML = '<div class="empty-state"><div class="big">计算核心 core.js 未加载</div><div>请确认扩展包内 extension/iframe/core.js 存在后重新打包。</div></div>';
    return;
  }
  var MIL = C.MIL_TO_MM;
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

  var FALLBACK_STACK = [
    { layerId: 1, layerName: 'Top Layer', material: 'Copper', thickness: 1.38 },
    { layerId: null, layerName: 'FR4 芯板', material: 'FR4', thickness: 59.4, permittivity: 4.5 },
    { layerId: 2, layerName: 'Bottom Layer', material: 'Copper', thickness: 1.38 }
  ];

  var S = {
    eda: null,
    project: null,
    pcbUuid: null,
    model: null,
    stackRaw: null,
    fallbackStack: false,
    analysis: null,
    checks: null,
    dfm: null,
    traces: [],
    vias: [],
    counts: { traces: 0, vias: 0 },
    ui: {
      view: 'stackup',
      selectedGroup: null,
      selectedCheck: null,
      busy: false,
      calc: { z0: 50, mode: 'auto', layerId: null, result: null }
    }
  };

  function setLoading(show, title, sub) {
    if (title) $('loadingTitle').textContent = title;
    if (sub) $('loadingSub').textContent = sub;
    $('loadingMask').classList.toggle('hidden', !show);
  }
  function setFoot(msg) { $('footStatus').textContent = msg; }

  /* ---------- 读取工程 ---------- */
  async function runPlan() {
    if (S.ui.busy) return;
    S.ui.busy = true;
    $('btnReplan').disabled = true;
    setLoading(true, '正在读取当前 PCB…', '叠层结构、走线线宽、过孔尺寸');
    setFoot('读取 PCB 叠层与图元…');
    try {
      var E = getEda();
      S.eda = E;
      if (!E) throw new Error('未检测到嘉立创EDA 扩展运行环境，请从「高级 → 叠层与阻抗规划」打开面板');

      try { S.project = await E.dmt_Project.getCurrentProjectInfo(); } catch (e) { S.project = null; }

      var pcbs = [];
      for (var i = 0; i < 20; i++) {
        try { pcbs = await E.dmt_Pcb.getAllPcbsInfo(); } catch (e) {}
        if (Array.isArray(pcbs) && pcbs.length) break;
        await sleep(250);
      }
      if (!Array.isArray(pcbs) || !pcbs.length) throw new Error('当前工程没有 PCB 文档，请先打开或新建 PCB 后再规划叠层');

      S.pcbUuid = pcbs[0].uuid;
      var tab = await E.dmt_EditorControl.openDocument(pcbs[0].uuid);
      await E.dmt_EditorControl.waitForDocumentReady(tab);
      await sleep(350);

      S.stackRaw = null;
      for (var s = 0; s < 6; s++) {
        try { S.stackRaw = await E.pcb_Layer.getStackup(); } catch (e) {}
        if (S.stackRaw && ((S.stackRaw.layers && S.stackRaw.layers.length) || (Array.isArray(S.stackRaw) && S.stackRaw.length))) break;
        await sleep(250);
      }

      var rawTraces = [];
      try { rawTraces = (await E.pcb_PrimitiveLine.getAll()) || []; } catch (e) {}
      var rawVias = [];
      try { rawVias = (await E.pcb_PrimitiveVia.getAll()) || []; } catch (e) {}

      S.traces = rawTraces.map(function (t) {
        var x1 = Number(t.startX), y1 = Number(t.startY), x2 = Number(t.endX), y2 = Number(t.endY);
        return {
          net: String(t.net == null ? '' : t.net),
          layerId: Number(t.layer),
          wRaw: Number(t.lineWidth),
          x: (isFinite(x1) && isFinite(x2)) ? (x1 + x2) / 2 : 0,
          y: (isFinite(y1) && isFinite(y2)) ? (y1 + y2) / 2 : 0,
          id: t.primitiveId
        };
      }).filter(function (t) { return t.wRaw > 0; });

      S.vias = rawVias.map(function (v) {
        return {
          net: String(v.net == null ? '' : v.net),
          x: Number(v.x),
          y: Number(v.y),
          holeDiameter: Number(v.holeDiameter),
          diameter: Number(v.diameter)
        };
      }).filter(function (v) { return v.diameter > 0; });

      S.counts = { traces: S.traces.length, vias: S.vias.length };

      try { S.dfm = await E.pcb_Dfm.getDfmAvailability(); } catch (e) { S.dfm = { available: false, reason: '读取失败' }; }

      var copperIds = [];
      S.traces.forEach(function (t) { if (copperIds.indexOf(t.layerId) < 0) copperIds.push(t.layerId); });

      S.fallbackStack = !(S.stackRaw && ((S.stackRaw.layers && S.stackRaw.layers.length) || (Array.isArray(S.stackRaw) && S.stackRaw.length)));
      S.model = C.buildStackup(S.fallbackStack ? FALLBACK_STACK : S.stackRaw, { copperLayerIds: copperIds });

      S.analysis = C.analyze(S.model, S.traces, {});
      var scale = S.analysis.unit === 'mil' ? MIL : 1;
      S.checks = C.processChecks(S.model, S.analysis, S.vias, scale);

      S.ui.selectedGroup = null;
      S.ui.selectedCheck = null;
      renderAll();
      setFoot('已读取 ' + (S.model.coppers.length) + ' 层叠层 · ' + S.counts.traces + ' 条走线 · ' + S.counts.vias + ' 个过孔');
    } catch (err) {
      renderFatal(err && err.message ? err.message : String(err));
    } finally {
      S.ui.busy = false;
      $('btnReplan').disabled = false;
      setLoading(false);
    }
  }

  /* ---------- 渲染 ---------- */
  function renderAll() {
    var name = S.project && (S.project.friendlyName || S.project.name);
    $('projectName').textContent = (name ? '当前工程：' + name + ' · ' : '') +
      (S.fallbackStack ? '未读到叠层，按默认 1.6mm 双层估算' : S.model.coppers.length + ' 层 / ' + S.model.totalMm + ' mm');

    var pill = $('planPill');
    var st = S.checks ? S.checks.status : 'WARN';
    pill.className = 'status-pill ' + (st === 'OK' ? 'PASS' : st);
    pill.querySelector('span').textContent = st === 'FAIL' ? '有超工艺项' : st === 'WARN' ? '需确认' : '工艺可行';

    renderStackPanel();
    renderTabs();
    renderStackView();
    renderImpedance();
    renderProcess();
    renderInspector();
  }

  function renderStackPanel() {
    var m = S.model;
    $('stackSub').textContent = (m.coppers.length || 0) + ' 铜层 · 合计 ' + m.totalMm + ' mm';
    var meta = [
      ['铜层', m.coppers.length + ' 层'],
      ['板厚', m.totalMm + ' mm'],
      ['铜厚', (m.copperOz || 1) + ' oz'],
      ['最小介质', m.minDielectricMm == null ? '—' : m.minDielectricMm + ' mm']
    ];
    $('stackMeta').innerHTML = meta.map(function (kv) {
      return '<div class="meta-cell"><span class="k">' + esc(kv[0]) + '</span><span class="v">' + esc(kv[1]) + '</span></div>';
    }).join('');

    $('stackList').innerHTML = m.items.map(function (it, i) {
      var cls = it.copper ? 'copper' : it.mask ? 'mask' : 'dielectric';
      var main = it.copper ? (it.mm / 0.035).toFixed(1) + ' oz · ' + it.mm + ' mm'
        : it.mask ? (it.material || '阻焊') : (it.mm + ' mm · εr ' + (it.er == null ? '—' : it.er));
      var sub = it.copper ? '铜层' : it.mask ? '表面层' : (it.material || '介质');
      return '<div class="stack-row ' + cls + '" style="--i:' + i + '">' +
        '<span class="bar"></span><span class="nm">' + esc(it.name) + '</span>' +
        '<span class="val">' + esc(main) + '<small>' + esc(sub) + '</small></span></div>';
    }).join('');
  }

  function renderTabs() {
    document.querySelectorAll('#tabs .tab').forEach(function (b) { b.classList.toggle('on', b.dataset.view === S.ui.view); });
    document.querySelectorAll('.view').forEach(function (v) { v.classList.toggle('on', v.id === 'view-' + S.ui.view); });

    var impBadge = $('impBadge');
    var bad = S.analysis ? S.analysis.controlled.filter(function (g) { return g.status === 'FAIL' || g.status === 'WARN'; }).length : 0;
    impBadge.hidden = bad === 0;
    impBadge.textContent = String(bad);

    var procBadge = $('procBadge');
    var pc = S.checks ? S.checks.fail + S.checks.warn : 0;
    procBadge.hidden = pc === 0;
    procBadge.textContent = String(pc);

    $('stageMeta').textContent = S.ui.view === 'stackup'
      ? S.model.items.length + ' 个叠层元素 · ' + S.model.unit + ' 原始单位'
      : S.ui.view === 'impedance'
        ? (S.analysis ? S.analysis.controlled.length + ' 条应控阻抗网络 / ' + S.analysis.groups.length + ' 组走线' : '')
        : (S.checks ? S.checks.checks.length + ' 项工艺对账 · ' + S.checks.fail + ' 不通过' : '');
  }

  /* 叠层剖面 */
  function renderStackView() {
    var m = S.model;
    var wrap = $('stackWrap');
    var items = m.items.filter(function (it) { return !it.mask && (it.copper || it.mm > 0); });
    if (!items.length) {
      wrap.innerHTML = '<div class="empty-state"><div class="big">没有读到叠层信息</div><div>请确认当前打开的是 PCB 文档，且已设置层叠。</div></div>';
      return;
    }
    var total = items.reduce(function (s, it) { return s + it.mm; }, 0) || 1;
    var top = 16;
    var bodyH = 300;
    var heights = items.map(function (it) { return Math.max(6, (it.mm / total) * bodyH); });
    var sumH = heights.reduce(function (s, h) { return s + h; }, 0);
    var y = top;
    var bars = [];
    var labels = [];
    items.forEach(function (it, i) {
      var h = heights[i] * bodyH / sumH;
      var color = it.copper ? (it.outer ? '#f0a24b' : '#b07a3c') : '#2f6f77';
      var stroke = it.copper ? '#fcd9a4' : '#4f9aa3';
      bars.push('<rect x="120" y="' + y.toFixed(1) + '" width="300" height="' + h.toFixed(1) + '" rx="2" fill="' + color + '" stroke="' + stroke + '" stroke-width="0.6" opacity="0.92"/>');
      labels.push('<text x="112" y="' + (y + h / 2 + 3.4).toFixed(1) + '" text-anchor="end" font-size="10.5" fill="#9fc4e6" font-family="Consolas,monospace">' + esc(it.name) + '</text>');
      labels.push('<text x="428" y="' + (y + h / 2 + 3.4).toFixed(1) + '" font-size="10" fill="' + (it.copper ? '#fbd38d' : '#8fd6d8') + '" font-family="Consolas,monospace">' + esc(it.copper ? it.mm + ' mm / ' + (it.mm / 0.035).toFixed(1) + ' oz' : it.mm + ' mm · εr ' + (it.er == null ? '—' : it.er)) + '</text>');
      if (!it.copper && it.er != null) {
        labels.push('<text x="428" y="' + (y + h / 2 + 15).toFixed(1) + '" font-size="9" fill="#5f8fae" font-family="Consolas,monospace">' + esc(it.material || '') + '</text>');
      }
      y += h;
    });
    // 厚度标注
    labels.push('<line x1="452" y1="' + top + '" x2="452" y2="' + y.toFixed(1) + '" stroke="#3d5c7d" stroke-width="0.8"/>');
    labels.push('<line x1="448" y1="' + top + '" x2="456" y2="' + top + '" stroke="#3d5c7d" stroke-width="0.8"/>');
    labels.push('<line x1="448" y1="' + y.toFixed(1) + '" x2="456" y2="' + y.toFixed(1) + '" stroke="#3d5c7d" stroke-width="0.8"/>');
    labels.push('<text x="462" y="' + ((top + y) / 2).toFixed(1) + '" font-size="10.5" fill="#c9dcf0" font-family="Consolas,monospace">' + m.totalMm + ' mm</text>');

    var advice = C.stackupAdvice(m, S.analysis);
    var adviceHtml = advice.map(function (a) {
      return '<div class="advice ' + (a.level === 'OK' ? 'ok' : 'warn') + '"><span class="dot"></span><span>' + esc(a.text) + '</span></div>';
    }).join('');

    var table = m.items.map(function (it) {
      var material = it.material || (it.copper ? 'Copper' : '—');
      return '<tr class="' + (it.copper ? 'copper' : it.mask ? 'mask' : '') + '"><td>' + esc(it.name) + '</td><td>' + esc(material) +
        '</td><td class="num">' + (it.mm || 0) + '</td><td class="num">' + (it.copper ? (it.mm / 0.035).toFixed(1) : '—') +
        '</td><td class="num">' + (it.er == null ? '—' : it.er) + '</td></tr>';
    }).join('');

    wrap.innerHTML =
      '<div class="card">' +
        '<div class="card-head"><h3>叠层剖面</h3><span class="hint">来自 EDA 叠层管理（getStackup）' + (S.fallbackStack ? ' · 未读到，使用默认 1.6mm 双层' : '') + '</span></div>' +
        '<div class="stack-svg"><svg viewBox="0 0 560 ' + (y + 24) + '" xmlns="http://www.w3.org/2000/svg">' + bars.join('') + labels.join('') + '</svg></div>' +
      '</div>' +
      '<div class="card"><div class="card-head"><h3>叠层数据</h3><span class="hint">厚度单位：mm</span></div>' +
        '<table class="data-table"><thead><tr><th>层名</th><th>材料</th><th class="num">厚度</th><th class="num">铜厚 oz</th><th class="num">εr</th></tr></thead><tbody>' + table + '</tbody></table>' +
      '</div>' +
      '<div class="card"><div class="card-head"><h3>规划建议</h3></div>' + (adviceHtml || '<div class="hint">—</div>') + '</div>';
  }

  /* 阻抗规划 */
  function renderImpedance() {
    var wrap = $('impWrap');
    var a = S.analysis;
    if (!a) { wrap.innerHTML = ''; return; }
    var cards = a.controlled.map(function (g, i) {
      var st = g.status;
      var zText = g.z0 == null ? '无法计算' : g.z0 + ' Ω';
      var targetText = g.kind === 'diff'
        ? g.target + ' Ω 单端 / ' + g.targetDiff + ' Ω 差分'
        : g.target + ' Ω 单端';
      var deltaText = g.deltaPct == null ? '' : (g.deltaPct > 0 ? '+' : '') + g.deltaPct + '%';
      var sugText = g.suggestMm == null ? '—' : g.suggestMm + ' mm / ' + g.suggestMil + ' mil';
      var cls = 'st-' + st;
      return '<div class="imp-card ' + cls + '" style="--i:' + i + '">' +
        '<div class="imp-head"><span class="net">' + esc(g.net || '(无名网络)') + '</span>' +
        '<span class="cls">' + esc(g.cls.label) + '</span>' +
        '<span class="pill ' + (st === 'OK' ? 'OK' : st) + '">' + (st === 'OK' ? '达标' : st === 'WARN' ? '偏差 ' + deltaText : '超差 ' + (deltaText || '')) + '</span></div>' +
        '<div class="imp-grid">' +
          '<div class="cell"><span class="k">所在层 / 结构</span><span class="v">' + esc(g.layerName) + ' · ' + esc(g.structureLabel) + '</span></div>' +
          '<div class="cell"><span class="k">实际线宽</span><span class="v">' + g.widthMil + ' mil / ' + g.widthMm + ' mm</span></div>' +
          '<div class="cell"><span class="k">实际单端阻抗</span><span class="v">' + esc(zText) + '</span></div>' +
          '<div class="cell"><span class="k">目标阻抗</span><span class="v">' + esc(targetText) + '</span></div>' +
          '<div class="cell"><span class="k">建议线宽</span><span class="v">' + esc(sugText) + (g.suggestStatus === 'FAIL' ? ' <em class="bad">超工艺极限</em>' : g.suggestStatus === 'WARN' ? ' <em class="warn">加价档</em>' : '') + '</span></div>' +
          '<div class="cell"><span class="k">该宽度走线</span><span class="v">' + g.count + ' 条</span></div>' +
        '</div>' +
        '<div class="imp-foot"><button class="mini-btn primary" data-group="' + esc(g.key) + '">PCB 中定位</button><span class="hint">' + esc(g.cls.kind === 'diff' ? '差分阻抗近似按 2×单端估算，最终以板厂阻抗报告为准' : '单端阻抗按 IPC-2141A 近似式') + '</span></div>' +
        '</div>';
    }).join('');

    if (!cards) {
      cards = '<div class="empty-state compact"><div class="big">没有识别到需要控阻抗的网络</div>' +
        '<div>本页按网络名识别 USB（DP/DM）、CAN（H/L）、以太网、CLK、RF 等信号。</div>' +
        '<div>如确有高速信号，可在原理图中把网络命名为 <code>USB_DP</code> / <code>CAN_H</code> / <code>CLK_50M</code> 后重新规划。</div></div>';
    }

    var groupRows = a.groups.map(function (g) {
      var target = g.target ? (g.target + (g.kind === 'diff' ? ' / ' + g.targetDiff : '') + ' Ω') : '—';
      var statusText = g.target ? (g.status === 'OK' ? '达标' : g.status === 'WARN' ? '偏差' : '超差') : '—';
      return '<tr class="grp' + (g.kind !== 'none' ? ' ctrl' : '') + '" data-group="' + esc(g.key) + '">' +
        '<td class="mono">' + esc(g.net || '(无名)') + '</td>' +
        '<td>' + esc(g.layerName) + '</td>' +
        '<td class="num">' + g.widthMil + '</td>' +
        '<td class="num">' + (g.z0 == null ? '—' : g.z0) + '</td>' +
        '<td class="num">' + g.count + '</td>' +
        '<td class="num">' + esc(target) + '</td>' +
        '<td class="st-' + (g.target ? g.status : 'INFO') + '">' + esc(statusText) + '</td>' +
        '</tr>';
    }).join('');

    var groupTable = '<div class="card"><div class="card-head"><h3>全部走线分组（' + a.groups.length + '）</h3><span class="hint">点击行在右侧查看，再用「PCB 中定位」跳到图元</span></div>' +
      '<div class="table-scroll"><table class="data-table"><thead><tr><th>网络</th><th>层</th><th class="num">线宽 mil</th><th class="num">单端 Ω</th><th class="num">条数</th><th class="num">目标 Ω</th><th>状态</th></tr></thead><tbody>' + groupRows + '</tbody></table></div></div>';

    var layerOptions = S.model.coppers.map(function (c) {
      return '<option value="' + esc(String(c.layerId)) + '">' + esc(c.name) + '</option>';
    }).join('');
    var calc = S.ui.calc;
    var calcHtml = '<div class="calc-card"><div class="calc-head"><h3>线宽反算器</h3><span class="hint">给目标阻抗，算需要做多宽</span></div>' +
      '<div class="calc-form">' +
        '<label>目标阻抗 <input id="calcZ0" type="number" min="20" max="200" step="1" value="' + calc.z0 + '"><span class="unit">Ω</span></label>' +
        '<label>结构 <select id="calcMode"><option value="auto"' + (calc.mode === 'auto' ? ' selected' : '') + '>按层自动</option><option value="microstrip"' + (calc.mode === 'microstrip' ? ' selected' : '') + '>微带线</option><option value="stripline"' + (calc.mode === 'stripline' ? ' selected' : '') + '>带状线</option></select></label>' +
        '<label>走线层 <select id="calcLayer">' + layerOptions + '</select></label>' +
        '<button class="btn primary" id="calcRun">计算</button>' +
      '</div>' +
      '<div class="calc-result" id="calcResult">' + (calc.result || '<span class="hint">选择层和结构后点击「计算」</span>') + '</div></div>';

    wrap.innerHTML = cards + groupTable + calcHtml;
    wrap.querySelectorAll('[data-group]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var g = S.analysis.groups.find(function (x) { return x.key === btn.dataset.group; });
        if (!g) return;
        if (btn.tagName === 'BUTTON') { locateGroup(g); return; }
        S.ui.selectedGroup = g.key;
        S.ui.selectedCheck = null;
        renderInspector();
      });
    });
    var layerSel = $('calcLayer');
    if (layerSel) {
      if (calc.layerId != null) layerSel.value = String(calc.layerId);
      layerSel.addEventListener('change', function () { calc.layerId = Number(layerSel.value); });
      if (calc.layerId == null && S.model.coppers.length) calc.layerId = S.model.coppers[0].layerId;
      layerSel.value = String(calc.layerId);
    }
    var zInput = $('calcZ0');
    if (zInput) zInput.addEventListener('input', function () { calc.z0 = Number(zInput.value) || 50; });
    var modeSel = $('calcMode');
    if (modeSel) modeSel.addEventListener('change', function () { calc.mode = modeSel.value; });
    var runBtn = $('calcRun');
    if (runBtn) runBtn.addEventListener('click', runCalc);
  }

  function runCalc() {
    var calc = S.ui.calc;
    var layerId = calc.layerId;
    var copper = C.resolveCopper(S.model, layerId);
    var structure = C.structureOf(copper);
    if (!copper || !structure) {
      calc.result = '<span class="bad">该层没有可用参考平面，无法规划阻抗</span>';
    } else {
      var mode = calc.mode === 'auto' ? structure.type : calc.mode;
      var w = C.widthForZ0(S.model, layerId, calc.z0, mode);
      if (!w) {
        calc.result = '<span class="bad">该叠层下无法实现 ' + calc.z0 + ' Ω，需要调整介质厚度或换层</span>';
      } else {
        var status = w < C.JLC.minTraceMm ? '<span class="bad">低于板厂极限 ' + C.JLC.minTraceMm + ' mm</span>'
          : w < C.JLC.standardTraceMm ? '<span class="warn">低于 6mil 标准档，属加价工艺</span>'
          : '<span class="ok">在标准工艺能力内</span>';
        calc.result = '<div class="calc-out"><div class="big">' + (Math.round(w / MIL * 10) / 10) + ' mil<span> / ' + w + ' mm</span></div>' +
          '<div class="cell"><span class="k">结构</span><span class="v">' + esc(mode === 'stripline' ? '带状线' : '微带线') + ' · ' + esc(copper.name) + '</span></div>' +
          '<div class="cell"><span class="k">依据</span><span class="v">' + (mode === 'stripline' ? '参考面间距 b=' + structure.b : '介质厚 h=' + structure.h) + ' mm · εr=' + structure.er + '</span></div>' +
          '<div class="cell"><span class="k">工艺</span><span class="v">' + status + '</span></div></div>';
      }
    }
    var box = $('calcResult');
    if (box) box.innerHTML = calc.result;
  }

  /* 工艺对账 */
  function renderProcess() {
    var wrap = $('procWrap');
    if (!S.checks) { wrap.innerHTML = ''; return; }
    var dfm = S.dfm || {};
    var banner = '<div class="banner">嘉立创EDA 普通版没有板厂 DFM 能力（getDfmAvailability 返回 available:' + String(dfm.available === true) +
      (dfm.reason ? '，' + esc(dfm.reason) : '') + '），本页按嘉立创公开工艺能力对当前 PCB 逐项对账。</div>';

    var items = S.checks.checks.map(function (c, i) {
      return '<div class="proc-item st-' + c.status + '" style="--i:' + i + '">' +
        '<div class="proc-top"><span class="dot"></span><span class="pid">' + esc(c.id) + '</span><span class="ptitle">' + esc(c.title) + '</span>' +
        '<span class="pill ' + (c.status === 'OK' ? 'OK' : c.status === 'INFO' ? 'INFO' : c.status) + '">' + (c.status === 'OK' ? '通过' : c.status === 'WARN' ? '需确认' : c.status === 'FAIL' ? '不通过' : '提示') + '</span></div>' +
        '<div class="proc-vals"><span class="label">当前</span><b>' + esc(c.value) + '</b><span class="label">要求</span><span>' + esc(c.limit) + '</span></div>' +
        '<div class="proc-detail">' + esc(c.detail) + '</div>' +
        (c.evidence && (c.evidence.kind === 'trace' || c.evidence.kind === 'point')
          ? '<div class="proc-foot"><button class="mini-btn" data-check="' + esc(c.id) + '">PCB 中定位</button></div>' : '') +
        '</div>';
    }).join('');

    wrap.innerHTML = banner + '<div class="proc-summary"><span class="pill ' + (S.checks.status === 'OK' ? 'OK' : S.checks.status) + '">' +
      (S.checks.status === 'OK' ? '全部通过' : S.checks.status === 'WARN' ? S.checks.warn + ' 项需确认' : S.checks.fail + ' 项不通过') + '</span>' +
      '<span class="hint">' + esc(C.JLC.name) + ' · 极限线宽 ' + C.JLC.minTraceMm + ' mm / 标准 ' + C.JLC.standardTraceMm + ' mm · 最小孔径 ' + C.JLC.minHoleMm + ' mm</span></div>' +
      items;

    wrap.querySelectorAll('[data-check]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var c = S.checks.checks.find(function (x) { return x.id === btn.dataset.check; });
        if (c && c.evidence) locatePoint(c.evidence.x, c.evidence.y, c.evidence.net, c.title);
      });
    });
  }

  /* 检查器 */
  function renderInspector() {
    var box = $('inspector');
    var sub = $('inspectorSub');
    if (S.ui.selectedGroup) {
      var g = S.analysis.groups.find(function (x) { return x.key === S.ui.selectedGroup; });
      if (g) {
        sub.textContent = '走线阻抗';
        box.innerHTML = '<div class="insp-card"><div class="insp-title"><span class="ref">' + esc(g.net || '(无名网络)') + '</span>' +
          '<span class="sub">' + esc(g.cls ? g.cls.label : '普通网络') + '</span></div>' +
          '<div class="kv">' +
            '<div class="k">层</div><div class="v">' + esc(g.layerName) + '</div>' +
            '<div class="k">结构</div><div class="v">' + esc(g.structureLabel) + '</div>' +
            '<div class="k">线宽</div><div class="v">' + g.widthMil + ' mil / ' + g.widthMm + ' mm</div>' +
            '<div class="k">单端阻抗</div><div class="v">' + (g.z0 == null ? '—' : g.z0 + ' Ω') + '</div>' +
            '<div class="k">目标</div><div class="v">' + (g.target ? (g.kind === 'diff' ? g.target + ' / ' + g.targetDiff + ' Ω' : g.target + ' Ω') : '无需控阻抗') + '</div>' +
            '<div class="k">建议线宽</div><div class="v">' + (g.suggestMm == null ? '—' : g.suggestMm + ' mm / ' + g.suggestMil + ' mil') + '</div>' +
            '<div class="k">走线数</div><div class="v">' + g.count + ' 条</div>' +
          '</div>' +
          '<div class="actions"><button class="btn primary" data-locate="group">PCB 中定位</button></div></div>';
        box.querySelectorAll('[data-locate="group"]').forEach(function (b) {
          b.addEventListener('click', function () { locateGroup(g); });
        });
        return;
      }
    }
    if (S.ui.selectedCheck) {
      var c = S.checks.checks.find(function (x) { return x.id === S.ui.selectedCheck; });
      if (c) {
        sub.textContent = '工艺对账';
        box.innerHTML = '<div class="insp-card"><div class="insp-title"><span class="pid">' + esc(c.id) + '</span><span class="ref" style="font-size:13px">' + esc(c.title) + '</span></div>' +
          '<div class="kv"><div class="k">当前</div><div class="v">' + esc(c.value) + '</div><div class="k">要求</div><div class="v">' + esc(c.limit) + '</div><div class="k">分组</div><div class="v">' + esc(c.group) + '</div></div>' +
          '<div class="insp-hint" style="color:#dbeafe">' + esc(c.detail) + '</div></div>';
        return;
      }
    }

    sub.textContent = '叠层与工程概况';
    var m = S.model;
    var a = S.analysis;
    var dfmText = S.dfm && S.dfm.available ? '可用' : '不可用（普通版）';
    box.innerHTML = '<div class="insp-card">' +
      '<div class="insp-hint">本工具读取 EDA 的真实叠层，按板厂工艺能力反算走线阻抗并给出线宽建议；点击左侧任一阻抗卡片或工艺项可定位到 PCB 图元。</div>' +
      '<div class="kv" style="margin-top:8px">' +
        '<div class="k">铜层</div><div class="v">' + m.coppers.length + ' 层</div>' +
        '<div class="k">板厚</div><div class="v">' + m.totalMm + ' mm</div>' +
        '<div class="k">铜厚</div><div class="v">' + (m.copperOz || 1) + ' oz</div>' +
        '<div class="k">走线</div><div class="v">' + S.counts.traces + ' 条 / ' + (a ? a.groups.length : 0) + ' 组</div>' +
        '<div class="k">过孔</div><div class="v">' + S.counts.vias + ' 个</div>' +
        '<div class="k">应控阻抗</div><div class="v">' + (a ? a.controlled.length : 0) + ' 条</div>' +
        '<div class="k">DFM</div><div class="v">' + dfmText + '</div>' +
      '</div>' +
      '<div class="section-label">普通网络（点击查看阻抗）</div>' +
      '<div class="net-list">' + (a ? a.groups.filter(function (g) { return g.kind === 'none'; }).slice(0, 40).map(function (g) {
        return '<div class="net-row" data-group="' + esc(g.key) + '"><span class="net">' + esc(g.net || '(无名)') + '</span><span class="w">' + g.widthMil + ' mil</span><span class="z">' + (g.z0 == null ? '—' : g.z0 + 'Ω') + '</span></div>';
      }).join('') : '') + '</div></div>';
    box.querySelectorAll('[data-group]').forEach(function (el) {
      el.addEventListener('click', function () {
        S.ui.selectedGroup = el.dataset.group;
        renderInspector();
      });
    });
  }

  /* ---------- 定位 ---------- */
  async function locateGroup(g) {
    S.ui.selectedGroup = g.key;
    renderInspector();
    await locatePoint(g.x, g.y, g.net, g.net || '走线');
  }

  async function locatePoint(x, y, net, label) {
    var E = S.eda || getEda();
    if (!E) return;
    try {
      setFoot('正在 PCB 中定位 ' + (label || net || '图元') + '…');
      var tabId = '';
      if (S.pcbUuid) {
        var tab = await E.dmt_EditorControl.openDocument(S.pcbUuid);
        await E.dmt_EditorControl.waitForDocumentReady(tab);
        await sleep(250);
      }
      try {
        var info = await E.dmt_SelectControl.getCurrentDocumentInfo();
        tabId = info && info.tabId || '';
      } catch (e) {}
      var ok = false;
      if (isFinite(x) && isFinite(y) && (x || y)) {
        // 第三个参数是屏幕倍率（px/mil）：6 左右刚好看清走线、过孔与周边器件
        try { await E.dmt_EditorControl.zoomTo(x, y, 6, tabId); ok = true; } catch (e) {}
      }
      if (!ok) {
        try { await E.pcb_Document.zoomToBoardOutline(); } catch (e) {}
      }
      setFoot('已在 PCB 中定位 ' + (label || net || '') + '，正在收起面板…');
      await sleep(400);
      try { if (E.sys_IFrame && E.sys_IFrame.hideIFrame) await E.sys_IFrame.hideIFrame('lceda-plan-panel'); } catch (e) {}
      setFoot('已在 PCB 中定位（从「高级 → 叠层与阻抗规划」可重新打开面板）');
    } catch (err) {
      setFoot('定位失败：' + (err && err.message ? err.message : err));
    }
  }

  function renderFatal(msg) {
    $('projectName').textContent = '读取失败';
    var pill = $('planPill');
    pill.className = 'status-pill FAIL';
    pill.querySelector('span').textContent = '无法规划';
    $('stackList').innerHTML = '';
    $('stackMeta').innerHTML = '';
    $('stackWrap').innerHTML = '<div class="empty-state"><div class="big">无法读取当前 PCB</div><div>' + esc(msg) + '</div><div>请先打开一个 PCB 文档，然后点击右上角「重新规划」。</div></div>';
    $('impWrap').innerHTML = '';
    $('procWrap').innerHTML = '';
    $('inspector').innerHTML = '<div class="insp-card"><div class="insp-hint">' + esc(msg) + '</div></div>';
    setFoot('读取失败：' + msg);
  }

  /* ---------- 事件 ---------- */
  function bind() {
    $('btnReplan').addEventListener('click', runPlan);
    $('btnClose').addEventListener('click', async function () {
      var E = getEda();
      try { if (E && E.sys_IFrame) await E.sys_IFrame.closeIFrame('lceda-plan-panel'); } catch (e) {}
    });
    $('tabs').querySelectorAll('.tab').forEach(function (b) {
      b.addEventListener('click', function () { S.ui.view = b.dataset.view; renderTabs(); });
    });
  }

  bind();
  runPlan();
})();
