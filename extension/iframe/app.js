/* 叠层与阻抗规划助手 · 面板逻辑
 * 读取 EDA 当前 PCB 的叠层、激活铜层、走线、过孔与内置嘉立创工艺规则表；
 * 规划板层结构与走线线宽，并可只在自动创建的「规划副本」上应用（写线宽/改层数）后复验，原 PCB 不动。
 */
(function () {
  'use strict';

  var C = window.LcedaPlanCore;
  if (!C) {
    document.body.innerHTML = '<div class="empty-state"><div class="big">core.js 未加载</div></div>';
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
    return null;
  }

  var FALLBACK_STACK = [
    { layerId: 1, layerName: 'Top Layer', material: 'Copper', kind: 'copper', thickness: 1.38, zIndex: 1000 },
    { layerId: null, layerName: 'FR4', material: 'FR4', kind: 'dielectric', thickness: 59.4, permittivity: 4.5, zIndex: 1001 },
    { layerId: 2, layerName: 'Bottom Layer', material: 'Copper', kind: 'copper', thickness: 1.38, zIndex: 9000 }
  ];

  var S = {
    eda: null,
    project: null,
    origPcbUuid: null,
    origPcbName: '',
    copyPcbUuid: null,
    doc: { uuid: null, name: '', isCopy: false },
    stackRaw: null,
    fallbackStack: false,
    allLayers: [],
    copperCount: 0,
    model: null,
    traces: [],
    vias: [],
    dfm: null,
    rawRules: [],
    processOptions: [],
    processId: 'default-2l',
    copperOz: 1,
    baseProcess: null,
    procOverride: {},
    process: null,
    analysis: null,
    checks: null,
    plans: [],
    targetOverrides: {},
    planForm: { layers: 4, targetSingleZ0: 50, targetDiffZ0: 90, boardMm: 1.6 },
    lastApply: null,
    notice: null,
    ui: { view: 'plan', selectedKey: null, busy: false }
  };

  function setLoading(show, title, sub) {
    $('loadingMask').classList.toggle('hidden', !show);
    if (title) $('loadingTitle').textContent = title;
    if (sub != null) $('loadingSub').textContent = sub;
  }
  function setFoot(msg) { $('footStatus').textContent = msg; }

  /* ---------- 工艺参数源 ---------- */
  function rebuildProcessOptions() {
    var opts = [{ id: 'default-2l', name: '内置默认（2 层 FR4）', kind: 'default' }];
    S.rawRules.forEach(function (r, i) {
      opts.push({ id: 'rule-' + i, name: r.name, kind: 'rule', index: i });
    });
    S.processOptions = opts;
    // 默认选中 EDA 当前的 2 层 JLCPCB 规则（若存在）
    if (S.processId === 'default-2l' && !S._processInitDone) {
      var twoLayer = opts.find(function (o) { return /Two Layers/.test(o.name); });
      if (twoLayer) S.processId = twoLayer.id;
      S._processInitDone = true;
    }
  }

  function computeProcess() {
    var opt = S.processOptions.find(function (o) { return o.id === S.processId; }) || S.processOptions[0];
    var base;
    if (opt.kind === 'rule') {
      base = C.parseJlcRuleConfig(S.rawRules[opt.index]);
    } else {
      base = C.mergeProcess(C.DEFAULT_PROCESS, { id: 'default', name: '内置默认（2 层 FR4）', source: 'default' });
    }
    var withCu = C.applyCopperProfile(base, S.copperOz);
    S.baseProcess = withCu;
    S.process = C.mergeProcess(withCu, S.procOverride);
    S.process.copperProfiles = withCu.copperProfiles;
    S.process.name = withCu.name + (Object.keys(S.procOverride).length ? ' + 自定义微调' : '');
  }

  function refreshModel() {
    var copperIds = S.traces.map(function (t) { return t.layerId; });
    copperIds = copperIds.filter(function (v, i) { return copperIds.indexOf(v) === i; });
    S.fallbackStack = !(S.stackRaw && ((S.stackRaw.layers && S.stackRaw.layers.length) || (Array.isArray(S.stackRaw) && S.stackRaw.length)));
    S.model = C.buildStackup(S.fallbackStack ? FALLBACK_STACK : S.stackRaw, { copperLayerIds: copperIds });
    if (S.copperCount && S.copperCount !== S.model.coppers.length) {
      C.attachActiveInnerCopper(S.model, S.allLayers, S.copperCount);
    }
  }

  function recompute() {
    computeProcess();
    S.analysis = C.analyze(S.model, S.traces, { process: S.process, overrides: S.targetOverrides });
    var scale = S.analysis.unit === 'mil' ? MIL : 1;
    S.checks = C.processChecks(S.model, S.analysis, S.vias, scale, S.process);
    var pf = S.planForm;
    S.plans = C.planStackups({ layers: pf.layers, targetSingleZ0: pf.targetSingleZ0, targetDiffZ0: pf.targetDiffZ0, process: S.process, boardMm: pf.boardMm, copperOz: S.copperOz });
    renderAll();
  }

  /* ---------- 读取工程 ---------- */
  async function readDocument(uuid) {
    var E = S.eda;
    var tab = await E.dmt_EditorControl.openDocument(uuid);
    await E.dmt_EditorControl.waitForDocumentReady(tab);
    await sleep(300);

    var pcbs = await E.dmt_Pcb.getAllPcbsInfo();
    var info = pcbs.find(function (p) { return p.uuid === uuid; }) || pcbs[0];
    S.doc = { uuid: uuid, name: info ? info.name : uuid, isCopy: uuid !== S.origPcbUuid };

    S.stackRaw = null;
    for (var i = 0; i < 5; i++) {
      try { S.stackRaw = await E.pcb_Layer.getStackup(); } catch (e) {}
      if (S.stackRaw && S.stackRaw.layers && S.stackRaw.layers.length) break;
      await sleep(200);
    }
    try { S.copperCount = Number(await E.pcb_Layer.getTheNumberOfCopperLayers()) || 0; } catch (e) { S.copperCount = 0; }
    try { S.allLayers = (await E.pcb_Layer.getAllLayers()) || []; } catch (e) { S.allLayers = []; }

    var rawTraces = [];
    try { rawTraces = (await E.pcb_PrimitiveLine.getAll()) || []; } catch (e) {}
    S.traces = rawTraces.map(function (t) {
      var x1 = Number(t.startX), x2 = Number(t.endX), y1 = Number(t.startY), y2 = Number(t.endY);
      return { net: String(t.net == null ? '' : t.net), layerId: Number(t.layer), wRaw: Number(t.lineWidth), x: (x1 + x2) / 2 || 0, y: (y1 + y2) / 2 || 0, id: t.primitiveId };
    }).filter(function (t) { return t.wRaw > 0; });

    var rawVias = [];
    try { rawVias = (await E.pcb_PrimitiveVia.getAll()) || []; } catch (e) {}
    S.vias = rawVias.map(function (v) {
      return { net: String(v.net == null ? '' : v.net), x: Number(v.x), y: Number(v.y), holeDiameter: Number(v.holeDiameter), diameter: Number(v.diameter) };
    }).filter(function (v) { return v.diameter > 0; });
  }

  async function runRead() {
    if (S.ui.busy) return;
    S.ui.busy = true;
    setLoading(true, '正在读取当前 PCB…', '叠层、激活铜层、走线、过孔与嘉立创工艺规则');
    try {
      S.eda = getEda();
      if (!S.eda) throw new Error('未检测到嘉立创EDA 扩展环境，请从「高级 → 叠层与阻抗规划」打开');
      var E = S.eda;

      try { S.project = await E.dmt_Project.getCurrentProjectInfo(); } catch (e) { S.project = null; }
      var pcbs = [];
      for (var i = 0; i < 15; i++) {
        try { pcbs = await E.dmt_Pcb.getAllPcbsInfo(); } catch (e) {}
        if (Array.isArray(pcbs) && pcbs.length) break;
        await sleep(250);
      }
      if (!pcbs.length) throw new Error('当前工程没有 PCB 文档，请先打开 PCB');

      if (!S.origPcbUuid || !pcbs.some(function (p) { return p.uuid === S.origPcbUuid; })) {
        var orig = pcbs.find(function (p) { return !/规划副本/.test(p.name); }) || pcbs[0];
        S.origPcbUuid = orig.uuid;
        S.origPcbName = orig.name;
      }

      S.rawRules = [];
      try { S.rawRules = (await E.pcb_Drc.getAllRuleConfigurations()) || []; } catch (e) {}
      rebuildProcessOptions();

      try { S.dfm = await E.pcb_Dfm.getDfmAvailability(); } catch (e) { S.dfm = { available: false }; }

      // 默认读原 PCB（用户刚打开面板时）
      await readDocument(S.origPcbUuid);
      refreshModel();
      S.ui.selectedKey = null;
      recompute();
      setFoot('已读取 ' + S.model.coppers.length + ' 铜层 · ' + S.traces.length + ' 走线 · ' + S.vias.length + ' 过孔 · 工艺参数：' + S.process.name);
    } catch (err) {
      renderFatal(err && err.message ? err.message : String(err));
    } finally {
      S.ui.busy = false;
      setLoading(false);
    }
  }

  /* 每次都基于原 PCB 新建干净的规划副本（并清理上一次本工具创建的副本） */
  async function ensureCopy() {
    var E = S.eda;
    setLoading(true, '正在准备规划副本…', '基于原 PCB 新建干净副本，所有写操作只在副本进行');
    try {
      var prevUuid = S.copyPcbUuid;
      var newId = null;
      try { newId = await E.dmt_Pcb.copyPcb(S.origPcbUuid); } catch (e) {}
      if (typeof newId === 'string' && newId) {
        S.copyPcbUuid = newId;
      } else {
        await sleep(800);
        var all = await E.dmt_Pcb.getAllPcbsInfo();
        var found = all.filter(function (p) { return p.uuid !== S.origPcbUuid && p.uuid !== prevUuid; }).pop();
        if (found) S.copyPcbUuid = found.uuid;
      }
      if (prevUuid && prevUuid !== S.copyPcbUuid && prevUuid !== S.origPcbUuid) {
        try { await E.dmt_Pcb.deletePcb(prevUuid); } catch (e) {}
      }
      if (!S.copyPcbUuid) throw new Error('复制副本 PCB 失败');
      await readDocument(S.copyPcbUuid);
      refreshModel();
    } finally {
      setLoading(false);
    }
  }

  /* ---------- 规划动作 ---------- */

  async function applyStackPlanToCopy(planLayers) {
    if (S.ui.busy) return;
    S.ui.busy = true;
    try {
      await ensureCopy();
      var E = S.eda;
      setLoading(true, '正在应用板层数到副本…', '目标 ' + planLayers + ' 层');
      await E.pcb_Layer.setTheNumberOfCopperLayers(planLayers);
      await sleep(600);
      await readDocument(S.copyPcbUuid);
      refreshModel();
      recompute();
      S.notice = {
        type: 'ok',
        text: '规划副本「' + S.doc.name + '」已切换为 ' + S.copperCount + ' 个铜层。提示：EDA 4.1 扩展 API 未开放叠层介质厚度写入（getStackup 尚未列出内层介质），本工具已按总板厚均摊给出内层估算介质用于试算，实际下板前请在 EDA 层管理中设置介质厚度。'
      };
      renderAll();
      setFoot('副本板层数已切换为 ' + S.copperCount + '（原 PCB 未改动）');
    } catch (e) {
      S.notice = { type: 'warn', text: '应用板层数失败：' + (e && e.message || e) };
      renderAll();
    } finally {
      S.ui.busy = false;
      setLoading(false);
    }
  }

  async function applyWidths(scope) {
    if (S.ui.busy) return;
    S.ui.busy = true;
    try {
      var candidates = S.analysis.groups.filter(function (g) {
        return g.suggestWRaw && g.suggestWRaw > 0;
      });
      if (scope === 'controlled') candidates = candidates.filter(function (g) { return g.kind !== 'none'; });
      if (scope === 'selected') candidates = candidates.filter(function (g) { return g.key === S.ui.selectedKey; });
      if (!candidates.length) {
        S.notice = { type: 'warn', text: '当前范围内没有可应用的建议线宽分组（可先给网络设置目标阻抗，或改选应用范围）。' };
        recompute();
        return;
      }

      // 记录应用前的目标组阻抗均值（按组平均）
      var beforeMap = {};
      candidates.forEach(function (g) { beforeMap[g.key] = { w: g.widthMil, z: g.z0 }; });

      await ensureCopy();
      var E = S.eda;
      var lines = await E.pcb_PrimitiveLine.getAll();
      var tolMm = S.analysis.unit === 'mil' ? 0.01 : 0.003;

      var jobs = [];
      candidates.forEach(function (g) {
        var origW = g.widthMm / S.analysis.traceScale;
        lines.forEach(function (l) {
          if (String(l.net || '') === g.net && Number(l.layer) === Number(g.layerId) && Math.abs(Number(l.lineWidth) - origW) <= tolMm) {
            jobs.push({ id: l.primitiveId, target: g.suggestWRaw, group: g, mx: (Number(l.startX) + Number(l.endX)) / 2, my: (Number(l.startY) + Number(l.endY)) / 2 });
          }
        });
      });

      var maxJobs = 400;
      var totalFound = jobs.length;
      if (jobs.length > maxJobs) jobs = jobs.slice(0, maxJobs);
      setLoading(true, '正在副本中改写线宽…', '共 ' + jobs.length + ' 段走线（原 PCB 不动）');
      var okCount = 0, mergedCount = 0;
      var missedJobs = [];
      var failMsgs = [];
      var targetAfterW = {};
      for (var i = 0; i < jobs.length; i++) {
        var j = jobs[i];
        targetAfterW[j.group.key] = j.target;
        try {
          // 先确认图元仍在（相邻同宽段加宽后可能被 EDA 自动合并）
          var exists = await E.pcb_PrimitiveLine.get(j.id);
          if (!exists) { missedJobs.push(j); continue; }
          await E.pcb_PrimitiveLine.modify(j.id, { lineWidth: j.target });
          okCount++;
        } catch (e) {
          missedJobs.push(j);
        }
        if (i % 40 === 39) {
          $('loadingSub').textContent = '已完成 ' + (i + 1) + ' / ' + jobs.length + ' 段';
          await sleep(20);
        }
      }
      await sleep(500);

      // 合并覆盖检测：被合并的段若已被目标宽度的同网络线覆盖，也算已达标
      var scaleU = S.analysis.traceScale;
      function coveredByTarget(linesNow, job) {
        var wantW = job.target;
        for (var k = 0; k < linesNow.length; k++) {
          var l = linesNow[k];
          if (String(l.net || '') !== job.group.net || Number(l.layer) !== Number(job.group.layerId)) continue;
          if (Math.abs(Number(l.lineWidth) - wantW) > 0.2) continue;
          var x1 = Number(l.startX), y1 = Number(l.startY), x2 = Number(l.endX), y2 = Number(l.endY);
          var dx = x2 - x1, dy = y2 - y1;
          var len2 = dx * dx + dy * dy;
          var t = len2 > 0 ? Math.max(0, Math.min(1, ((job.mx - x1) * dx + (job.my - y1) * dy) / len2)) : 0;
          var dist = Math.hypot(job.mx - (x1 + t * dx), job.my - (y1 + t * dy));
          if (dist <= (wantW * scaleU) / (2 * scaleU) + 0.5) return true;
        }
        return false;
      }

      if (missedJobs.length) {
        var linesNow = (await E.pcb_PrimitiveLine.getAll()) || [];
        missedJobs = missedJobs.filter(function (mj) {
          if (coveredByTarget(linesNow, mj)) { mergedCount++; return false; }
          return true;
        });
      }
      var failCount = missedJobs.length;

      await sleep(400);
      await readDocument(S.copyPcbUuid);
      refreshModel();
      recompute();

      var traceScale = S.analysis.traceScale;
      var rows = candidates.slice(0, 12).map(function (g) {
        var before = beforeMap[g.key];
        var after = null;
        if (targetAfterW[g.key] != null) {
          var wantMm = targetAfterW[g.key] * traceScale;
          after = S.analysis.groups.find(function (x) { return x.net === g.net && x.layerId === g.layerId && Math.abs(x.widthMm - wantMm) < 0.01; }) || null;
        }
        if (!after) after = S.analysis.groups.find(function (x) { return x.net === g.net && x.layerId === g.layerId; }) || null;
        return {
          net: g.net, layerName: g.layerName,
          beforeW: before ? before.w : '—', beforeZ: before ? before.z : null,
          afterW: after ? after.widthMil : '未匹配', afterZ: after ? after.z0 : null,
          statusAfter: after ? after.status : 'INFO'
        };
      });

      S.lastApply = { okCount: okCount, mergedCount: mergedCount, failCount: failCount, totalFound: totalFound, rows: rows, docName: S.doc.name, time: new Date().toLocaleTimeString() };
      S.notice = {
        type: failCount ? 'warn' : 'ok',
        text: '副本「' + S.doc.name + '」复验完成：' + okCount + ' 段直接改写' +
          (mergedCount ? '，' + mergedCount + ' 段因相邻同宽线加宽被 EDA 自动合并并已达标' : '') +
          (failCount ? '，' + failCount + ' 段未达标' : '，全部 ' + (okCount + mergedCount) + ' 段达到目标线宽') +
          '。原 PCB 未修改。'
      };
      setFoot('副本线宽应用完成：' + okCount + ' 段成功');
    } catch (e) {
      S.notice = { type: 'warn', text: '应用线宽出错：' + (e && e.message || e) };
    } finally {
      S.ui.busy = false;
      setLoading(false);
    }
    renderAll();
  }

  /* ---------- 渲染 ---------- */

  function renderAll() {
    var pname = S.project && (S.project.friendlyName || S.project.name);
    $('projectName').textContent = (pname || '') + ' · ' + (S.doc.isCopy ? '规划副本 ' + S.doc.name : '原 PCB ' + S.doc.name);

    var pill = $('planPill');
    var st = S.checks ? S.checks.status : 'WARN';
    pill.className = 'status-pill ' + (st === 'OK' ? 'PASS' : st);
    pill.querySelector('span').textContent = st === 'OK' ? '工艺可行' : st === 'WARN' ? '需确认' : '有超工艺项';

    renderProcessSelect();
    renderStackPanel();
    renderTabs();
    $('globalNotice').innerHTML = noticeHtml();
    renderPlanView();
    renderImpedanceView();
    renderProcessView();
    renderReportView();
    renderInspector();
  }

  function renderProcessSelect() {
    var sel = $('processSelect');
    var cur = S.processId;
    sel.innerHTML = S.processOptions.map(function (o) {
      return '<option value="' + esc(o.id) + '"' + (o.id === cur ? ' selected' : '') + '>' + esc(o.name) + '</option>';
    }).join('');
    $('copperOzSelect').value = String(S.copperOz);

    var p = S.process || C.DEFAULT_PROCESS;
    $('procSummary').innerHTML = [
      ['来源', p.source === 'eda-jlc-rule' ? 'EDA 内置嘉立创表' : (p.source === 'default' ? '内置默认' : '自定义')],
      ['最小线宽', p.minTraceMm + ' mm'],
      ['常规线宽', p.standardTraceMm + ' mm'],
      ['差分间距下限', p.minDiffGapMm + ' mm'],
      ['最小孔径', p.minHoleMm + ' mm'],
      ['阻抗公差', '±' + Math.round(p.impedanceTolerance * 100) + '%']
    ].map(function (kv) { return '<span class="k">' + esc(kv[0]) + '</span><span class="v">' + esc(kv[1]) + '</span>'; }).join('');

    $('ovMinTrace').value = p.minTraceMm;
    $('ovStdTrace').value = p.standardTraceMm;
    $('ovTol').value = Math.round(p.impedanceTolerance * 100);
  }

  function renderStackPanel() {
    var m = S.model;
    $('stackSub').textContent = m.coppers.length + ' 铜层' + (S.copperCount && S.copperCount !== m.coppers.length ? '（EDA 激活 ' + S.copperCount + '）' : '') + ' · ' + m.totalMm + ' mm';
    var meta = [
      ['铜层数', m.coppers.length], ['总板厚', m.totalMm + ' mm'],
      ['铜厚', (m.copperOz || 1) + ' oz'], ['最小介质', m.minDielectricMm == null ? '—' : m.minDielectricMm + ' mm']
    ];
    $('stackMeta').innerHTML = meta.map(function (kv) {
      return '<div class="meta-cell"><span class="k">' + esc(kv[0]) + '</span><span class="v">' + esc(kv[1]) + '</span></div>';
    }).join('');

    $('stackList').innerHTML = m.items.filter(function (i) { return i.copper || (i.mm > 0 && !i.mask); }).map(function (it) {
      var cls = it.copper ? 'copper' : 'dielectric';
      var val = it.copper ? (it.mm || 0) + 'mm' : (it.mm + 'mm εr' + (it.er == null ? '—' : it.er));
      return '<div class="stack-row ' + cls + '"><span class="bar"></span><span class="nm">' + esc(it.name) + '</span><span class="val">' + esc(val) + '</span></div>';
    }).join('');
  }

  function renderTabs() {
    document.querySelectorAll('#tabs .tab').forEach(function (b) { b.classList.toggle('on', b.dataset.view === S.ui.view); });
    document.querySelectorAll('.view').forEach(function (v) { v.classList.toggle('on', v.id === 'view-' + S.ui.view); });

    var impBadge = $('impBadge');
    var bad = S.analysis ? S.analysis.controlled.filter(function (g) { return g.status === 'FAIL' || g.status === 'WARN'; }).length : 0;
    impBadge.hidden = bad === 0;
    impBadge.textContent = String(bad);

    var pb = $('procBadge');
    var pc = S.checks ? S.checks.fail + S.checks.warn : 0;
    pb.hidden = pc === 0;
    pb.textContent = String(pc);

    var metaMap = {
      plan: '候选叠层 ' + S.plans.length + ' 个 · 按工艺能力筛选排序',
      impedance: (S.analysis ? S.analysis.controlled.length + ' 个应控分组 / 共 ' + S.analysis.groups.length + ' 组' : ''),
      process: (S.checks ? S.checks.checks.length + ' 项 · ' + S.checks.fail + ' 不通过 · ' + S.checks.warn + ' 需确认' : ''),
      report: 'Markdown 规划报告（可复制/下载）'
    };
    $('stageMeta').textContent = metaMap[S.ui.view] || '';
  }

  function noticeHtml() {
    if (!S.notice) return '';
    var cls = S.notice.type === 'ok' ? 'ok-bg' : 'warn-bg';
    return '<div class="banner ' + cls + '">' + esc(S.notice.text) + '</div>';
  }

  function planCardHtml(pl, idx) {
    var strip = pl.stack.map(function (s) {
      return '<span class="strip-node ' + (s.kind === 'copper' ? 'cu' : 'di') + '">' + esc(s.layer) + ' ' + s.mm + 'mm' + (s.er ? ' εr' + s.er : '') + '</span>';
    }).join('<span class="hint">→</span>');
    var tag = pl.status === 'OK' ? '推荐' : pl.status === 'WARN' ? '有条件可用' : '不可行';
    return '<div class="plan-card st-' + pl.status + '">' +
      '<div class="plan-head"><span class="hint">#' + (idx + 1) + '</span><h4>' + esc(pl.name) + '</h4>' +
      '<span class="pill ' + pl.status + '">' + tag + '</span></div>' +
      '<div class="stack-strip">' + strip + '</div>' +
      '<div class="plan-metrics">' +
        '<div class="p-metric"><span class="k">表层介质 h / εr</span><span class="v">' + pl.hMm + ' mm / ' + pl.er + '</span></div>' +
        '<div class="p-metric"><span class="k">单端 ' + S.planForm.targetSingleZ0 + 'Ω 线宽</span><span class="v">' + (pl.singleW.mil ? pl.singleW.mil + ' mil' : '无解') + ' <small>(' + pl.singleW.status + ')</small></span></div>' +
        '<div class="p-metric"><span class="k">差分 ' + S.planForm.targetDiffZ0 + 'Ω w / s</span><span class="v">' + (pl.diff.wMil ? pl.diff.wMil + ' / ' + pl.diff.sMil + ' mil' : '无解') + '</span></div>' +
        '<div class="p-metric"><span class="k">合计板厚</span><span class="v">' + pl.totalMm + ' mm</span></div>' +
      '</div>' +
      '<div class="plan-notes">' + pl.pros.map(function (t) { return '<div class="ok">✓ ' + esc(t) + '</div>'; }).join('') +
        pl.cons.map(function (t) { return '<div class="warn">! ' + esc(t) + '</div>'; }).join('') + '</div>' +
      '<div class="plan-actions">' +
        '<button class="btn small primary" data-plan-layers="' + pl.layers + '">在副本应用 ' + pl.layers + ' 层并试算</button>' +
        '<span class="hint">只改副本铜层数，原 PCB 不动</span>' +
      '</div></div>';
  }

  function renderPlanView() {
    var pf = S.planForm;
    var curMicro = S.analysis && S.analysis.groups.length ? S.analysis.groups[0].structureLabel : '—';
    var head = '<div class="card">' +
      '<div class="card-head"><h3>板层结构规划</h3><span class="hint">结合目标阻抗与板厂工艺参数生成候选叠层</span></div>' +
      '<div class="form-bar">' +
        '<label>目标层数 <select id="pfLayers">' + [2, 4, 6].map(function (n) { return '<option value="' + n + '"' + (pf.layers === n ? ' selected' : '') + '>' + n + ' 层</option>'; }).join('') + '</select></label>' +
        '<label>单端目标 <input id="pfSingle" type="number" value="' + pf.targetSingleZ0 + '" step="5" min="20" max="150"> Ω</label>' +
        '<label>差分目标 <input id="pfDiff" type="number" value="' + pf.targetDiffZ0 + '" step="10" min="50" max="200"> Ω</label>' +
        '<label>目标板厚 <select id="pfBoard">' + [1.0, 1.2, 1.6, 2.0].map(function (b) { return '<option value="' + b + '"' + (Math.abs(pf.boardMm - b) < 0.01 ? ' selected' : '') + '>' + b + ' mm</option>'; }).join('') + '</select></label>' +
        '<button class="btn primary small" id="btnGenPlan">生成叠层方案</button>' +
      '</div>' +
      '<div class="plan-notes"><div>当前叠层：' + S.model.coppers.length + ' 铜层 / ' + S.model.totalMm + ' mm · 生效工艺：' + esc(S.process.name) + '</div></div>' +
    '</div>';

    var cards = S.plans.slice(0, 6).map(function (pl, i) { return planCardHtml(pl, i); }).join('');
    $('planWrap').innerHTML = head + cards + (curMicro ? '' : '');
    $('planWrap').querySelectorAll('[data-plan-layers]').forEach(function (btn) {
      btn.addEventListener('click', function () { applyStackPlanToCopy(Number(btn.dataset.planLayers)); });
    });
    $('btnGenPlan').addEventListener('click', function () {
      pf.layers = Number($('pfLayers').value);
      pf.targetSingleZ0 = Number($('pfSingle').value) || 50;
      pf.targetDiffZ0 = Number($('pfDiff').value) || 90;
      pf.boardMm = Number($('pfBoard').value) || 1.6;
      recompute();
      setFoot('已按新目标生成叠层方案（层数 ' + pf.layers + '）');
    });
  }

  function renderImpedanceView() {
    var a = S.analysis;
    if (!a) { $('impWrap').innerHTML = ''; return; }

    var nets = [];
    a.groups.forEach(function (g) { if (g.net && nets.indexOf(g.net) < 0) nets.push(g.net); });
    var netOptions = nets.map(function (n) { return '<option value="' + esc(n) + '">' + esc(n) + '</option>'; }).join('');

    var chipHtml = Object.keys(S.targetOverrides).map(function (net) {
      var t = S.targetOverrides[net];
      var label = t.kind === 'none' ? '不控' : (t.kind === 'diff' ? '差分 ' + t.value + 'Ω' : t.value + 'Ω');
      return '<span class="tgt-chip">' + esc(net) + ' → ' + esc(label) + '<button data-rm-ov="' + esc(net) + '" title="移除自定义目标">×</button></span>';
    }).join('');

    var setBar = '<div class="card">' +
      '<div class="card-head"><h3>网络目标设定</h3><span class="hint">改目标立即重算阻抗偏差、建议线宽与工艺结论（条件变化可实时对比）</span></div>' +
      '<div class="form-bar">' +
        '<label>网络 <select id="targetNetSel" style="max-width:170px">' + netOptions + '</select></label>' +
        '<button class="btn small preset" data-preset="50">50Ω 单端</button>' +
        '<button class="btn small preset" data-preset="60">60Ω 单端</button>' +
        '<button class="btn small preset" data-preset="d90">90Ω 差分</button>' +
        '<button class="btn small preset" data-preset="d100">100Ω 差分</button>' +
        '<button class="btn small preset" data-preset="d120">120Ω 差分</button>' +
        '<button class="btn small preset" data-preset="none">不控阻抗</button>' +
      '</div>' +
      (chipHtml ? '<div class="chip-list">' + chipHtml + '</div>' : '') +
    '</div>';

    var applyBar = '<div class="card">' +
      '<div class="card-head"><h3>应用建议线宽（仅写入规划副本并自动复验）</h3><span class="hint">原 PCB 永不被修改</span></div>' +
      '<div class="form-bar">' +
        '<label>应用范围 <select id="applyScope"><option value="controlled">所有设定了目标的网络</option><option value="selected">仅当前选中的分组</option><option value="all">所有有建议线宽的分组</option></select></label>' +
        '<button class="btn primary small" id="btnApplyWidth">在副本应用建议线宽并复验</button>' +
      '</div>' +
      (S.doc.isCopy ? '<div class="plan-notes"><div class="warn">当前正在查看副本「' + esc(S.doc.name) + '」。</div><button class="btn small" id="btnBackOrig" style="margin-top:5px">切回原 PCB 查看</button></div>' : '') +
    '</div>';

    var lastApplyHtml = '';
    if (S.lastApply) {
      var rows = S.lastApply.rows.map(function (r) {
        return '<tr><td class="mono">' + esc(r.net || '(无名)') + '</td><td>' + esc(r.layerName) + '</td><td class="num">' + r.beforeW + '</td><td class="num">' + (r.beforeZ == null ? '—' : r.beforeZ) + '</td><td class="num">' + r.afterW + '</td><td class="num">' + (r.afterZ == null ? '—' : r.afterZ) + '</td></tr>';
      }).join('');
      lastApplyHtml = '<div class="card"><div class="card-head"><h3>副本应用与复验记录（' + esc(S.lastApply.time) + '）</h3><span class="hint">直接改写 ' + S.lastApply.okCount + ' 段' + (S.lastApply.mergedCount ? ' · 合并达标 ' + S.lastApply.mergedCount + ' 段' : '') + (S.lastApply.failCount ? ' · 未达标 ' + S.lastApply.failCount + ' 段' : ' · 全部达标') + '</span></div>' +
        '<div class="table-scroll"><table class="data-table"><thead><tr><th>网络</th><th>层</th><th class="num">改前线宽 mil</th><th class="num">改前 Ω</th><th class="num">改后线宽 mil</th><th class="num">改后 Ω</th></tr></thead><tbody>' + rows + '</tbody></table></div></div>';
    }

    var cards = a.controlled.map(function (g) {
      var tagText = g.status === 'OK' ? '达标' : g.status === 'WARN' ? '偏差 ' + (g.deltaPct > 0 ? '+' : '') + g.deltaPct + '%' : '超差 ' + (g.deltaPct != null ? (g.deltaPct > 0 ? '+' : '') + g.deltaPct + '%' : '');
      var targetText = g.kind === 'diff' ? '差分 ' + g.targetDiff + 'Ω（单端 ' + g.target + 'Ω）' : g.target + 'Ω 单端';
      var diffLine = g.diffBest ? '差分推荐：线宽 ' + g.diffBest.wMil + ' mil / 间距 ' + g.diffBest.sMil + ' mil（估算 ' + g.diffBest.zDiff + 'Ω）' : '';
      return '<div class="imp-card st-' + g.status + '">' +
        '<div class="imp-head"><span class="net">' + esc(g.net || '(无名)') + '</span><span class="cls">' + esc(g.cls.label) + (g.cls.auto ? '' : '（自定义）') + '</span><span class="pill ' + g.status + '">' + esc(tagText) + '</span></div>' +
        '<div class="imp-grid">' +
          '<div class="cell"><span class="k">层 / 结构</span><span class="v">' + esc(g.layerName) + ' · ' + (g.structureType === 'stripline' ? '带状线' : g.structureType === 'microstrip' ? '微带线' : '无参考面') + '</span></div>' +
          '<div class="cell"><span class="k">当前线宽 / ' + (g.kind === 'diff' ? '差分阻抗' : '阻抗') + '</span><span class="v">' + g.widthMil + ' mil / ' + (g.kind === 'diff' ? (g.zDiff == null ? '—' : g.zDiff + 'Ω') : (g.z0 == null ? '—' : g.z0 + 'Ω')) + '</span></div>' +
          '<div class="cell"><span class="k">目标</span><span class="v">' + esc(targetText) + '</span></div>' +
          '<div class="cell"><span class="k">' + (g.kind === 'diff' ? '建议 w / s' : '建议线宽') + '</span><span class="v">' + (g.kind === 'diff' && g.suggestSMil ? (g.suggestMil + ' / ' + g.suggestSMil + ' mil') : (g.suggestMil ? g.suggestMil + ' mil (' + g.suggestMm + 'mm)' : '无解')) + '</span></div>' +
          '<div class="cell"><span class="k">工艺校验</span><span class="v">' + (g.suggestStatus === 'OK' ? '标准档可加工' : g.suggestStatus === 'WARN' ? '细线工艺档' : g.suggestStatus === 'FAIL' ? '低于工艺下限' : '—') + '</span></div>' +
          '<div class="cell"><span class="k">匹配走线</span><span class="v">' + g.count + ' 段</span></div>' +
        '</div>' +
        (diffLine ? '<div class="plan-notes"><div class="ok">' + esc(diffLine) + '</div></div>' : '') +
        '<div class="imp-foot"><div style="display:flex;gap:6px">' +
          '<button class="mini-btn primary" data-apply-one="' + esc(g.key) + '">只应用这组到副本</button>' +
          '<button class="mini-btn" data-locate-group="' + esc(g.key) + '">PCB 中定位</button>' +
        '</div><span class="hint">' + (g.kind === 'diff' ? '副本只改线宽 w，间距 s 需布线配合' : '写线宽仅作用于副本') + '</span></div>' +
        '</div>';
    }).join('');

    var rowsHtml = a.groups.map(function (g) {
      var sel = g.key === S.ui.selectedKey ? ' sel' : '';
      var target = g.target ? (g.kind === 'diff' ? '差分' + g.targetDiff : g.target) : '—';
      var stText = g.target ? (g.status === 'OK' ? '达标' : g.status === 'WARN' ? '偏差' : '超差') : '—';
      return '<tr class="grp' + sel + '" data-key="' + esc(g.key) + '">' +
        '<td class="mono">' + esc(g.net || '(无名)') + '</td><td>' + esc(g.layerName) + '</td>' +
        '<td class="num">' + g.widthMil + '</td><td class="num">' + (g.z0 == null ? '—' : g.z0) + '</td>' +
        '<td class="num">' + target + '</td><td class="num">' + (g.suggestMil || '—') + '</td>' +
        '<td class="st-' + (g.target ? g.status : 'INFO') + '">' + stText + '</td></tr>';
    }).join('');

    var table = '<div class="card"><div class="card-head"><h3>全部走线分组（' + a.groups.length + '）</h3><span class="hint">点击行在右侧查看详情与设置目标</span></div>' +
      '<div class="table-scroll"><table class="data-table"><thead><tr><th>网络</th><th>层</th><th class="num">线宽 mil</th><th class="num">阻抗 Ω</th><th class="num">目标</th><th class="num">建议 mil</th><th>状态</th></tr></thead><tbody>' + rowsHtml + '</tbody></table></div></div>';

    $('impWrap').innerHTML = setBar + applyBar + lastApplyHtml +
      (cards ? '<div class="section-label">按目标核算的网络分组</div>' + cards : '') + table;

    var sel = $('targetNetSel');
    function applyPreset(p) {
      var net = sel.value;
      if (!net) return;
      if (p === 'none') S.targetOverrides[net] = { kind: 'none' };
      else if (p.charAt(0) === 'd') S.targetOverrides[net] = { kind: 'diff', value: Number(p.slice(1)) };
      else S.targetOverrides[net] = { kind: 'single', value: Number(p) };
      recompute();
      setFoot('已为网络 ' + net + ' 设置阻抗目标');
    }
    $('impWrap').querySelectorAll('[data-preset]').forEach(function (b) {
      b.addEventListener('click', function () { applyPreset(b.dataset.preset); });
    });
    $('impWrap').querySelectorAll('[data-rm-ov]').forEach(function (b) {
      b.addEventListener('click', function () { delete S.targetOverrides[b.dataset.rmOv]; recompute(); });
    });
    $('btnApplyWidth').addEventListener('click', function () { applyWidths($('applyScope').value); });
    var backBtn = $('btnBackOrig');
    if (backBtn) backBtn.addEventListener('click', async function () { await readDocument(S.origPcbUuid); refreshModel(); recompute(); });

    $('impWrap').querySelectorAll('[data-apply-one]').forEach(function (b) {
      b.addEventListener('click', function () {
        S.ui.selectedKey = b.dataset.applyOne;
        applyWidths('selected');
      });
    });
    $('impWrap').querySelectorAll('[data-locate-group]').forEach(function (b) {
      b.addEventListener('click', function () {
        var g = S.analysis.groups.find(function (x) { return x.key === b.dataset.locateGroup; });
        if (g) locateGroup(g);
      });
    });
    $('impWrap').querySelectorAll('tr.grp').forEach(function (tr) {
      tr.addEventListener('click', function () { S.ui.selectedKey = tr.dataset.key; renderImpedanceView(); renderInspector(); });
    });
  }

  function renderProcessView() {
    var p = S.process;
    var dfmTxt = S.dfm && S.dfm.available ? '本环境 DFM 可用' : '普通版无 DFM（getDfmAvailability=false），以下为按板厂工艺参数对账';
    var banner = '<div class="banner">' + esc(dfmTxt) + '。当前生效参数：' + esc(p.name) + '</div>';

    var quickBar = '<div class="card">' +
      '<div class="card-head"><h3>工艺参数条件变化演示</h3><span class="hint">切换不同板厂能力档，立即看对账结论怎么变</span></div>' +
      '<div class="form-bar">' +
        '<button class="btn small" data-proc-preset="reset">恢复所选来源默认</button>' +
        '<button class="btn small" data-proc-preset="strict6">收紧到 6mil (0.152mm)</button>' +
        '<button class="btn small" data-proc-preset="strict15">收紧到 15mil (0.381mm)</button>' +
        '<button class="btn small" data-proc-preset="relax4">放宽到 4mil (0.102mm)</button>' +
      '</div></div>';

    var paramTable = '<div class="card"><div class="card-head"><h3>当前生效工艺参数</h3></div>' +
      '<table class="data-table"><tbody>' +
      '<tr><td>最小线宽 minTraceMm</td><td class="num">' + p.minTraceMm + ' mm</td><td>常规线宽</td><td class="num">' + p.standardTraceMm + ' mm</td></tr>' +
      '<tr><td>最小间距 minGapMm</td><td class="num">' + p.minGapMm + ' mm</td><td>差分间距下限</td><td class="num">' + p.minDiffGapMm + ' mm</td></tr>' +
      '<tr><td>最小孔径 minHoleMm</td><td class="num">' + p.minHoleMm + ' mm</td><td>最小外径</td><td class="num">' + p.minOuterMm + ' mm</td></tr>' +
      '<tr><td>阻抗公差</td><td class="num">±' + Math.round(p.impedanceTolerance * 100) + '%</td><td>板厚档位</td><td class="num">' + (p.boardThicknessOptions || []).join(' / ') + ' mm</td></tr>' +
      '</tbody></table></div>';

    var items = S.checks.checks.map(function (c) {
      return '<div class="proc-item st-' + c.status + '">' +
        '<div class="proc-top"><span class="dot"></span><span class="pid">' + esc(c.id) + '</span><span class="ptitle">' + esc(c.title) + '</span>' +
        '<span class="pill ' + c.status + '">' + (c.status === 'OK' ? '通过' : c.status === 'WARN' ? '需确认' : c.status === 'FAIL' ? '不通过' : '提示') + '</span></div>' +
        '<div class="proc-vals"><span class="label">当前</span><b>' + esc(c.value) + '</b><span class="label">要求</span><span>' + esc(c.limit) + '</span></div>' +
        '<div class="proc-detail">' + esc(c.detail) + '</div>' +
        (c.evidence && c.evidence.kind !== 'stackup' ? '<div class="proc-foot"><button class="mini-btn" data-proc-loc="' + esc(c.id) + '">PCB 中定位</button></div>' : '') +
        '</div>';
    }).join('');

    $('procWrap').innerHTML = banner + quickBar + paramTable + items;

    $('procWrap').querySelectorAll('[data-proc-preset]').forEach(function (b) {
      b.addEventListener('click', function () {
        var k = b.dataset.procPreset;
        if (k === 'reset') S.procOverride = {};
        else if (k === 'strict6') S.procOverride = { minTraceMm: 0.152 };
        else if (k === 'strict15') S.procOverride = { minTraceMm: 0.381, standardTraceMm: 0.381 };
        else if (k === 'relax4') S.procOverride = { minTraceMm: 0.102, standardTraceMm: 0.127 };
        recompute();
        setFoot('已调整工艺参数条件：最小线宽 ' + S.process.minTraceMm + ' mm');
      });
    });
    $('procWrap').querySelectorAll('[data-proc-loc]').forEach(function (b) {
      b.addEventListener('click', function () {
        var c = S.checks.checks.find(function (x) { return x.id === b.dataset.procLoc; });
        if (c && c.evidence) locatePoint(c.evidence.x, c.evidence.y);
      });
    });
  }

  function buildReport() {
    return C.buildMarkdownReport({
      projectName: (S.project && (S.project.friendlyName || S.project.name)) || S.doc.name,
      processName: S.process.name,
      stackup: S.model, plans: S.plans, targetSingle: S.planForm.targetSingleZ0, targetDiff: S.planForm.targetDiffZ0,
      analysis: S.analysis, checks: S.checks, showAll: false
    });
  }

  function renderReportView() {
    var md = buildReport();
    $('reportWrap').innerHTML = '<div class="card"><div class="card-head"><h3>叠层与阻抗规划报告</h3><div style="display:flex;gap:6px"><button class="btn small" id="btnCopyMd">复制 Markdown</button><button class="btn small primary" id="btnDlMd">下载 .md</button></div></div>' +
      '<pre class="report-pre">' + esc(md) + '</pre></div>';
    $('btnCopyMd').addEventListener('click', async function () {
      try { await navigator.clipboard.writeText(md); setFoot('报告已复制到剪贴板'); } catch (e) { setFoot('复制失败，请手动选择复制'); }
    });
    $('btnDlMd').addEventListener('click', function () {
      var blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = 'stackup-plan-report.md';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
      setFoot('已触发报告下载');
    });
  }

  function renderInspector() {
    var box = $('inspector');
    var g = S.analysis && S.ui.selectedKey ? S.analysis.groups.find(function (x) { return x.key === S.ui.selectedKey; }) : null;
    var html = '';
    if (g) {
      $('inspectorSub').textContent = '选中走线分组';
      html += '<div class="insp-card"><div class="insp-title"><span class="ref">' + esc(g.net || '(无名)') + '</span><span class="sub">' + esc(g.layerName) + '</span></div>' +
        '<div class="kv">' +
          '<div class="k">当前线宽</div><div class="v">' + g.widthMil + ' mil (' + g.widthMm + 'mm)</div>' +
          '<div class="k">单端阻抗</div><div class="v">' + (g.z0 == null ? '无法计算' : g.z0 + ' Ω') + '</div>' +
          '<div class="k">结构</div><div class="v">' + esc(g.structureLabel) + '</div>' +
          '<div class="k">目标</div><div class="v">' + (g.target ? (g.kind === 'diff' ? '差分 ' + g.targetDiff + 'Ω' : g.target + 'Ω') : '未设定') + '</div>' +
          '<div class="k">建议线宽</div><div class="v">' + (g.suggestMil ? g.suggestMil + ' mil' : '—') + '</div>' +
          '<div class="k">匹配段数</div><div class="v">' + g.count + '</div>' +
        '</div>' +
        '<div class="section-label">给该网络设目标</div>' +
        '<div class="actions">' +
          '<button class="btn small" data-g-tgt="50">50Ω</button><button class="btn small" data-g-tgt="d90">90差分</button>' +
          '<button class="btn small" data-g-tgt="d100">100差分</button><button class="btn small" data-g-tgt="none">不控</button>' +
        '</div>' +
        '<div class="actions"><button class="btn small primary" id="inspLocate">PCB 中定位</button></div></div>';
    } else {
      $('inspectorSub').textContent = '规划概况';
    }

    if (S.lastApply) {
      html += '<div class="insp-card"><div class="insp-title"><span class="ref">副本应用结果</span></div><div class="insp-hint">' +
        esc(S.lastApply.docName) + '：直接改写 ' + S.lastApply.okCount + ' 段' + (S.lastApply.mergedCount ? '、合并达标 ' + S.lastApply.mergedCount + ' 段' : '') + '、未达标 ' + S.lastApply.failCount + ' 段。<br>切回「线宽规划」页可查看逐网络改前/改后阻抗对照表。</div></div>';
    }

    html += '<div class="insp-card"><div class="insp-hint">流程：<br>1. 左侧选板厂工艺参数（或自定义微调）<br>2. 「板层规划」生成目标叠层<br>3. 「线宽规划」给网络定目标、看建议线宽<br>4. 一键在「规划副本」上应用并自动复验</div>' +
      '<div class="kv" style="margin-top:8px"><div class="k">文档</div><div class="v">' + esc(S.doc.name) + (S.doc.isCopy ? '（副本）' : '（原板）') + '</div>' +
      '<div class="k">铜层</div><div class="v">' + S.model.coppers.length + '</div><div class="k">应控网络</div><div class="v">' + (S.analysis ? S.analysis.controlled.length : 0) + '</div></div></div>';

    box.innerHTML = html;
    if (g) {
      box.querySelectorAll('[data-g-tgt]').forEach(function (b) {
        b.addEventListener('click', function () {
          var p = b.dataset.gTgt;
          S.targetOverrides[g.net] = p === 'none' ? { kind: 'none' } : (p.charAt(0) === 'd' ? { kind: 'diff', value: Number(p.slice(1)) } : { kind: 'single', value: Number(p) });
          recompute();
        });
      });
      $('inspLocate').addEventListener('click', function () { locateGroup(g); });
    }
  }

  function renderFatal(msg) {
    $('projectName').textContent = '读取失败';
    $('stackList').innerHTML = '';
    $('planWrap').innerHTML = '<div class="empty-state"><div class="big">无法读取当前 PCB</div><div>' + esc(msg) + '</div><div>请打开 PCB 文档后点击右上角「重新读取」。</div></div>';
    $('impWrap').innerHTML = '';
    $('procWrap').innerHTML = '';
    setFoot('读取失败：' + msg);
  }

  /* ---------- 定位 ---------- */
  async function locateGroup(g) {
    S.ui.selectedKey = g.key;
    renderInspector();
    await locatePoint(g.x, g.y);
  }

  async function locatePoint(x, y) {
    var E = S.eda || getEda();
    if (!E) return;
    try {
      setFoot('正在 PCB 中定位…');
      var tab = await E.dmt_EditorControl.openDocument(S.doc.uuid);
      await E.dmt_EditorControl.waitForDocumentReady(tab);
      await sleep(200);
      var tabId = '';
      try { var info = await E.dmt_SelectControl.getCurrentDocumentInfo(); tabId = (info && info.tabId) || ''; } catch (e) {}
      try { await E.dmt_EditorControl.zoomTo(x, y, 6, tabId); } catch (e) { try { await E.pcb_Document.zoomToBoardOutline(); } catch (e2) {} }
      await sleep(400);
      try { await E.sys_IFrame.hideIFrame('lceda-plan-panel'); } catch (e) {}
      setFoot('已在 PCB 中定位并收起面板（从「高级 → 叠层与阻抗规划」重新打开）');
    } catch (err) {
      setFoot('定位失败：' + (err && err.message || err));
    }
  }

  /* ---------- 事件 ---------- */
  function bind() {
    $('btnReload').addEventListener('click', function () {
      // 手动重新读取时读当前选中的文档
      runReadCurrent();
    });
    $('btnClose').addEventListener('click', async function () {
      try { await S.eda.sys_IFrame.closeIFrame('lceda-plan-panel'); } catch (e) {}
    });
    $('processSelect').addEventListener('change', function (e) { S.processId = e.target.value; S.procOverride = {}; recompute(); });
    $('copperOzSelect').addEventListener('change', function (e) { S.copperOz = Number(e.target.value) || 1; recompute(); });
    $('btnApplyProc').addEventListener('click', function () {
      var mt = Number($('ovMinTrace').value);
      var st = Number($('ovStdTrace').value);
      var tol = Number($('ovTol').value);
      var ov = {};
      if (mt > 0) ov.minTraceMm = mt;
      if (st > 0) ov.standardTraceMm = st;
      if (tol > 0) ov.impedanceTolerance = tol / 100;
      S.procOverride = ov;
      recompute();
      setFoot('已应用自定义工艺微调');
    });
    $('btnImportProc').addEventListener('click', function () { $('procFileInput').click(); });
    $('procFileInput').addEventListener('change', async function (e) {
      var f = e.target.files && e.target.files[0];
      if (!f) return;
      try {
        var obj = JSON.parse(await f.text());
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('根节点必须是包含工艺字段的 JSON 对象');
        var allowed = ['minTraceMm', 'standardTraceMm', 'maxTraceMm', 'minGapMm', 'minDiffGapMm', 'minHoleMm', 'minOuterMm', 'impedanceTolerance', 'minDielectricMm'];
        var ov = {};
        allowed.forEach(function (k) { if (obj[k] != null && isFinite(Number(obj[k]))) ov[k] = Number(obj[k]); });
        S.procOverride = ov;
        S.processId = S.processId || 'default-2l';
        recompute();
        setFoot('已导入工艺参数：' + Object.keys(ov).length + ' 项覆盖生效');
      } catch (err) {
        S.notice = { type: 'warn', text: '工艺参数 JSON 解析失败：' + (err && err.message || err) };
        renderAll();
      }
      e.target.value = '';
    });

    $('tabs').querySelectorAll('.tab').forEach(function (b) {
      b.addEventListener('click', function () { S.ui.view = b.dataset.view; renderTabs(); });
    });
  }

  async function runReadCurrent() {
    if (S.ui.busy) return;
    S.ui.busy = true;
    setLoading(true, '正在重新读取…', '');
    try {
      var uuid = S.doc && S.doc.uuid ? S.doc.uuid : S.origPcbUuid;
      await readDocument(uuid);
      refreshModel();
      recompute();
      setFoot('已重新读取 ' + S.doc.name);
    } catch (e) {
      setFoot('读取失败：' + (e && e.message || e));
    } finally {
      S.ui.busy = false;
      setLoading(false);
    }
  }

  bind();
  runRead();
})();
