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
  var AI = window.LcedaPlanAI || null;
  var MIL = C.MIL_TO_MM;
  var $ = function (id) { return document.getElementById(id); };
  function safeStorage() {
    try { return window.localStorage || null; } catch (e) { return null; }
  }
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
    compare: null,
    ruleBackup: null,
    ruleResult: null,
    ruleLastMsg: '',
    notice: null,
    ui: { view: 'plan', selectedKey: null, busy: false, ruleScope: 'controlled', ruleUpdDefDiff: false },
    ai: { settings: AI ? AI.loadSettings(safeStorage()) : { baseUrl: '', model: '', apiKey: '', enabled: false }, log: [], explainMd: '', busy: false }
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
    try {
      S.compare = C.compareStackupOptions({ targetSingleZ0: pf.targetSingleZ0, targetDiffZ0: pf.targetDiffZ0, process: S.process, boardMm: pf.boardMm, copperOz: S.copperOz });
    } catch (e) { S.compare = null; }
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
    if (S.ui.view === 'ai') renderAiView();
    if ($('btnAiTop')) {
      $('btnAiTop').textContent = S.ai.settings.enabled ? 'AI 已启用' : 'AI 助手';
      $('btnAiTop').classList.toggle('primary', S.ai.settings.enabled);
    }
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

    var ab = $('aiBadge');
    if (ab) {
      ab.textContent = S.ai.settings.enabled ? '已启用' : '未启用';
      ab.className = 'tab-badge' + (S.ai.settings.enabled ? ' on' : '');
    }
    var metaMap = {
      plan: '2/4/6 层并排对比 + 当前目标层候选 ' + S.plans.length + ' 个',
      impedance: (S.analysis ? S.analysis.controlled.length + ' 个应控分组 / 共 ' + S.analysis.groups.length + ' 组' : ''),
      process: (S.checks ? S.checks.checks.length + ' 项 · ' + S.checks.fail + ' 不通过 · ' + S.checks.warn + ' 需确认' : ''),
      report: 'Markdown 规划报告（可复制/下载）',
      ai: S.ai.settings.enabled ? '已配置 ' + S.ai.settings.model + ' · 计算仍由本地 core 完成' : '纯本地模式完整可用 · 填 Key 可选启用大模型'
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

  function compareCardHtml() {
    var cmp = S.compare;
    if (!cmp || !cmp.rows || !cmp.rows.length) return '';
    var pf = S.planForm;
    var rec = cmp.recommendation || {};
    var recLabel = rec.suggestedLayers ? ('本地决策建议：优先 ' + rec.suggestedLayers + ' 层') : '本地决策建议：需调整目标/工艺';
    var rowsHtml = cmp.rows.map(function (r) {
      var hl = r.layers === pf.layers ? ' class="cmp-hl"' : '';
      var sw = r.singleMil ? (r.singleMil + ' mil') : '无解';
      var swSub = r.singleMm ? (r.singleMm + ' mm · ' + (r.singleStatus === 'OK' ? '标准档' : r.singleStatus === 'WARN' ? '细线档' : '超下限')) : '';
      var dw = r.diffWMil ? (r.diffWMil + ' / ' + r.diffSMil + ' mil') : '无解';
      var stTxt = r.status === 'OK' ? '推荐' : r.status === 'WARN' ? '有条件' : '不可行';
      return '<tr' + hl + '>' +
        '<td><b>' + r.layers + ' 层</b><div class="sub-line">' + esc(r.name) + '</div><span class="tag-chip ' + (r.isBest ? 'best' : '') + '">' + esc(r.tag) + '</span></td>' +
        '<td class="num">' + r.hMm + '<span class="sub-line">εr ' + r.er + '</span></td>' +
        '<td class="num">' + sw + '<span class="sub-line">' + esc(swSub) + '</span></td>' +
        '<td class="num">' + dw + '</td>' +
        '<td class="num">' + r.totalMm + '</td>' +
        '<td><span class="' + (r.status === 'OK' ? 'ok' : r.status === 'WARN' ? 'warn' : 'bad') + '">' + esc(r.routeLabel) + '</span><span class="sub-line">' + stTxt + '</span></td>' +
        '<td><div style="display:flex;flex-direction:column;gap:4px">' +
          '<button class="mini-btn" data-cmp-view="' + r.layers + '">' + (r.layers === pf.layers ? '当前层' : '查看 ' + r.layers + ' 层') + '</button>' +
          '<button class="mini-btn" data-cmp-apply="' + r.layers + '">副本试 ' + r.layers + ' 层</button>' +
        '</div></td></tr>';
    }).join('');

    return '<div class="card" id="stackCompareCard">' +
      '<div class="card-head"><h3>2 / 4 / 6 层方案横向对比（多 PP/介质组合并排）</h3><span class="hint">同一目标阻抗与工艺档实时对比 · 纯本地计算</span></div>' +
      '<div class="verdict-box" id="compareVerdict"><div class="verdict-head"><span>' + esc(recLabel) + '</span><span class="tag-chip">回答「4 层够就不用上 6 层」</span></div><div>' + esc(rec.summary || '') + '</div></div>' +
      '<div class="table-scroll"><table class="data-table" id="compareTable"><thead><tr>' +
        '<th>层数 / 方案</th><th class="num">表层 h</th><th class="num">单端 ' + pf.targetSingleZ0 + 'Ω</th><th class="num">差分 ' + pf.targetDiffZ0 + 'Ω w/s</th><th class="num">板厚 mm</th><th>可布性</th><th>操作</th>' +
      '</tr></thead><tbody>' + rowsHtml + '</tbody></table></div></div>';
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
    $('planWrap').innerHTML = head + compareCardHtml() + cards + (curMicro ? '' : '');
    $('planWrap').querySelectorAll('[data-cmp-view]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        pf.layers = Number(btn.dataset.cmpView);
        S.ui.view = 'plan';
        recompute();
        setFoot('已切换查看 ' + pf.layers + ' 层方案（上方横向对比表同步高亮）');
      });
    });
    $('planWrap').querySelectorAll('[data-cmp-apply]').forEach(function (btn) {
      btn.addEventListener('click', function () { applyStackPlanToCopy(Number(btn.dataset.cmpApply)); });
    });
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

  function groupsForRuleScope(scope) {
    var list = (S.analysis && S.analysis.groups) || [];
    var out;
    if (scope === 'selected') {
      out = S.ui.selectedKey ? list.filter(function (g) { return g.key === S.ui.selectedKey; }) : [];
    } else {
      out = S.analysis ? S.analysis.controlled : [];
    }
    return out.filter(function (g) { return g.suggestMm && g.suggestMm > 0; });
  }

  function ruleCardHtml() {
    var scope = S.ui.ruleScope;
    var gs = groupsForRuleScope(scope);
    var plan = C.planRuleGeneration(gs, S.process);
    var netCnt = Object.keys(plan.netToTrack).length;
    var prevRows = plan.tracks.slice(0, 4).map(function (t) {
      return '<tr><td class="mono">' + esc(t.key) + '</td><td>导线规则</td><td class="num">默认 ' + t.wMm + ' mm（' + t.minMm + ' ~ ' + t.maxMm + '）</td><td>' + esc(t.nets.slice(0, 4).join('、')) + (t.nets.length > 4 ? ' 等 ' + t.nets.length + ' 网' : '') + '</td></tr>';
    }).concat(plan.diffs.slice(0, 3).map(function (d) {
      return '<tr><td class="mono">' + esc(d.key) + '</td><td>差分规则</td><td class="num">w ' + d.wMm + ' / s ' + d.sMm + ' mm</td><td>' + esc(d.nets.slice(0, 4).join('、')) + '</td></tr>';
    })).join('');

    var resHtml = '';
    if (S.ruleResult) {
      var r = S.ruleResult;
      resHtml = '<div id="ruleResultBox" data-ok="' + (r.ok ? '1' : '0') + '" style="margin-top:10px">' +
        '<div class="banner ' + (r.ok ? 'ok-bg' : 'warn-bg') + '">' +
          'EDA 规则写入并读回校验完成（' + esc(r.time) + ' · 规则表「' + esc(r.name) + '」）：' +
          '导线规则 ' + r.verifiedTracks + '/' + r.totalTracks + ' 已生效，' +
          '差分规则 ' + r.verifiedDiffs + '/' + r.totalDiffs + ' 已写入，' +
          '网络绑定 ' + r.verifiedBindings + '/' + r.expectedBindingCount + ' 个网络已绑定到对应导线规则' +
          (r.updatedDefaultDiffKey ? '；并已更新默认差分规则「' + esc(r.updatedDefaultDiffKey) + '」（间距立即参与默认检查）' : '') + '。' +
        '</div>' +
        (r.missingNets.length ? '<div class="plan-notes"><div class="warn">以下网络未在 EDA 网络规则列表中匹配到（未绑定）：' + esc(r.missingNets.join('、')) + '</div></div>' : '') +
        '<div class="table-scroll"><table class="data-table" id="ruleResultTable"><thead><tr><th>规则名</th><th>类型</th><th class="num">线宽/间距设置</th><th>绑定网络</th><th>EDA 读回复验</th></tr></thead><tbody>' +
        r.rows.map(function (x) {
          return '<tr><td class="mono">' + esc(x.key) + '</td><td>' + esc(x.kindLabel) + '</td><td class="num">' + esc(x.spec) + '</td><td>' + esc(x.netsTxt) + '</td><td class="' + (x.verified ? 'ok' : 'bad') + '">' + (x.verified ? '✓ 已生效' : '未匹配') + '</td></tr>';
        }).join('') +
        '</tbody></table></div></div>';
    }

    var scopeLabel = scope === 'selected' ? '当前选中分组' : '所有已设定目标的分组';
    return '<div class="card" id="ruleGenCard">' +
      '<div class="card-head"><h3>一键生成并写入 EDA 规则（导线规则 + 差分规则）</h3><span class="hint">不用自己拿配置表去设置 · 直接进 EDA 规则</span></div>' +
      '<div class="form-bar">' +
        '<label>生成范围 <select id="ruleScope" style="max-width:200px"><option value="controlled"' + (scope === 'controlled' ? ' selected' : '') + '>所有设定了目标的网络</option><option value="selected"' + (scope === 'selected' ? ' selected' : '') + '>仅当前选中的分组</option></select></label>' +
        '<label class="chk-line" title="默认只新建独立差分规则不动默认项；勾选后额外把第一组差分 w/s 写入当前默认差分规则"><input type="checkbox" id="ruleUpdDefDiff"' + (S.ui.ruleUpdDefDiff ? ' checked' : '') + '> 同时更新默认差分规则（让间距 s 立即按默认规则检查）</label>' +
      '</div>' +
      '<div class="form-bar" style="margin-top:9px">' +
        '<button class="btn primary small" id="btnApplyRules"' + (plan.tracks.length ? '' : ' disabled') + '>一键写入导线/差分规则</button>' +
        '<button class="btn warn-btn small" id="btnUndoRules"' + (S.ruleBackup ? '' : ' disabled') + '>还原写入前规则' + (S.ruleBackup ? '（' + esc(S.ruleBackup.time) + ' 备份）' : '') + '</button>' +
        '<button class="btn small" id="btnExportRuleBackup" title="只读导出当前 EDA 规则配置与网络规则 JSON">下载当前规则备份</button>' +
      '</div>' +
      '<div class="rule-preview" id="rulePreviewSummary">当前范围（' + scopeLabel + '）将生成 <b>' + plan.tracks.length + '</b> 条导线规则、<b>' + plan.diffs.length + '</b> 条差分规则，绑定 <b>' + netCnt + '</b> 个网络' +
        (plan.tracks.length ? '。相同线宽自动合并成一条规则，不会改任何走线；写入只在当前会话生效（EDA 标记未保存），满意后自行 Ctrl+S 保存到在线工程。' : '。请先在上面给网络设定目标阻抗，或点「阻抗预设」按钮。') +
      '</div>' +
      (prevRows ? '<div class="table-scroll" style="margin-top:6px"><table class="data-table"><thead><tr><th>规则名</th><th>类型</th><th class="num">参数</th><th>将绑定的网络</th></tr></thead><tbody>' + prevRows + '</tbody></table></div>' : '') +
      (S.ruleLastMsg ? '<div class="plan-notes" style="margin-top:6px"><div class="ok">' + esc(S.ruleLastMsg) + '</div></div>' : '') +
      '<div class="plan-notes"><div class="hint">说明：① 导线规则（Track）按建议线宽 ±当前阻抗公差写入 min/default/max，并直接绑定到对应网络，DRC 与布线立即使用；差分正负网络的线宽也通过 Track 规则直接生效。② 差分规则（Differential Pair）写入建议 w 与间距 s 到「物理 → 差分对」列表；EDA 公开 API 不开放改「差分对→差分规则」的绑定关系，若要让间距 s 对某差分对直接参与检查，可勾上方「同时更新默认差分规则」，或在 EDA 规则管理中给差分对选用生成的 Plan_Diff 规则。</div></div>' +
      resHtml +
    '</div>';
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

    $('impWrap').innerHTML = setBar + ruleCardHtml() + applyBar + lastApplyHtml +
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
    $('ruleScope').addEventListener('change', function (e) { S.ui.ruleScope = e.target.value; renderImpedanceView(); });
    $('ruleUpdDefDiff').addEventListener('change', function (e) { S.ui.ruleUpdDefDiff = e.target.checked; });
    $('btnApplyRules').addEventListener('click', function () { applyRulesToEda($('ruleScope').value, $('ruleUpdDefDiff').checked); });
    $('btnUndoRules').addEventListener('click', function () { restoreEdaRules(); });
    $('btnExportRuleBackup').addEventListener('click', function () { exportRuleBackup(); });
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
      stackup: S.model, plans: S.plans, compare: S.compare, targetSingle: S.planForm.targetSingleZ0, targetDiff: S.planForm.targetDiffZ0,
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

  /* ---------- 一键写入 / 还原 EDA 规则 ---------- */

  function cloneJson(v) { return JSON.parse(JSON.stringify(v)); }

  function stableStr(v) {
    if (v == null || typeof v !== 'object') return JSON.stringify(v);
    if (Array.isArray(v)) return '[' + v.map(stableStr).join(',') + ']';
    return '{' + Object.keys(v).sort().map(function (k) { return JSON.stringify(k) + ':' + stableStr(v[k]); }).join(',') + '}';
  }

  function collectNetTracks(nr, map) {
    (nr || []).forEach(function (r) {
      if (!r) return;
      if (r.type === 'net' && r.name) {
        if (!map[r.name]) map[r.name] = [];
        map[r.name].push(r.Track);
      }
      if (Array.isArray(r.sub)) collectNetTracks(r.sub, map);
    });
    return map;
  }

  async function applyRulesToEda(scope, updateDefaultDiff) {
    if (S.ui.busy) return;
    S.ui.busy = true;
    var wroteCfg = false;
    setLoading(true, '正在生成并写入 EDA 设计规则…', '自动备份当前规则 → 写入导线/差分规则 → 绑定网络 → 读回复验');
    try {
      var E = S.eda || getEda();
      if (!E || !E.pcb_Drc) throw new Error('未检测到 EDA 环境，请在嘉立创EDA 内通过「高级 → 叠层与阻抗规划」打开面板');
      var gs = groupsForRuleScope(scope);
      var plan = C.planRuleGeneration(gs, S.process);
      if (!plan.tracks.length) {
        S.notice = { type: 'warn', text: '当前范围内没有可生成的建议线宽，请先给网络设置目标阻抗（如点 50Ω / 90Ω 差分按钮）。' };
        return;
      }

      setLoading(true, '正在备份当前规则…', '写入前自动快照导线/差分规则与网络绑定');
      var curObj = await E.pcb_Drc.getCurrentRuleConfiguration();
      var curNetRules = (await E.pcb_Drc.getNetRules()) || [];
      S.ruleBackup = { config: cloneJson(curObj.config), netRules: cloneJson(curNetRules), name: curObj.name || '', time: new Date().toLocaleTimeString() };

      var payload = C.buildEdaRulePayload(curObj.config, curNetRules, plan, { updateDefaultDiff: !!updateDefaultDiff });
      setLoading(true, '正在写入导线规则与差分规则…', '新增规则 isSetDefault=false，保持原默认规则不变');
      var ok1 = await E.pcb_Drc.overwriteCurrentRuleConfiguration(payload.config);
      if (ok1 !== true) throw new Error('EDA 拒绝了规则写入（overwriteCurrentRuleConfiguration 返回 false）');
      wroteCfg = true;

      setLoading(true, '正在绑定网络到导线规则…', '共 ' + Object.keys(plan.netToTrack).length + ' 个目标网络');
      var ok2 = await E.pcb_Drc.overwriteNetRules(payload.netRules);
      if (ok2 !== true) throw new Error('规则已写入，但网络规则绑定失败（overwriteNetRules 返回 false）');

      await sleep(500);
      setLoading(true, '正在从 EDA 读回校验…', '核对规则数值与网络绑定是否真正生效');
      var vObj = await E.pcb_Drc.getCurrentRuleConfiguration();
      var vCfg = vObj.config, vNr = (await E.pcb_Drc.getNetRules()) || [];
      var unitTol = payload.trackUnit === 'mm' ? 0.001 : 0.05;

      var trackVer = {};
      plan.tracks.forEach(function (t) {
        var e = vCfg.Physics.Track && vCfg.Physics.Track[t.key];
        var ok = false;
        if (e && e.form && e.form.data) {
          var expData = payload.config.Physics.Track[t.key].form.data;
          ok = Object.keys(expData).every(function (lk) {
            var a = e.form.data[lk], b = expData[lk];
            return a && Math.abs(Number(a.defaultValue) - Number(b.defaultValue)) <= unitTol &&
              Math.abs(Number(a.minValue) - Number(b.minValue)) <= unitTol &&
              Math.abs(Number(a.maxValue) - Number(b.maxValue)) <= unitTol;
          });
        }
        trackVer[t.key] = ok;
      });
      var verifiedTracks = Object.keys(trackVer).filter(function (k) { return trackVer[k]; }).length;

      var diffVer = {};
      plan.diffs.forEach(function (d) {
        var e = vCfg.Physics['Differential Pair'] && vCfg.Physics['Differential Pair'][d.key];
        var ok = false;
        if (e && e.form && e.form.strokeWidthTables && e.form.diffPairSpacingTables) {
          var expF = payload.config.Physics['Differential Pair'][d.key].form;
          var swE = e.form.strokeWidthTables.data || {}, swX = expF.strokeWidthTables.data || {};
          var spE = e.form.diffPairSpacingTables.data || {}, spX = expF.diffPairSpacingTables.data || {};
          ok = Object.keys(swX).every(function (lk) {
            return swE[lk] && Math.abs(Number(swE[lk].defaultValue) - Number(swX[lk].defaultValue)) <= unitTol &&
              spE[lk] && Math.abs(Number(spE[lk].defaultValue) - Number(spX[lk].defaultValue)) <= unitTol;
          });
        }
        diffVer[d.key] = ok;
      });
      var verifiedDiffs = Object.keys(diffVer).filter(function (k) { return diffVer[k]; }).length;

      var netMap = collectNetTracks(vNr, {});
      var verifiedBindings = 0;
      Object.keys(payload.expectedBindings).forEach(function (net) {
        var arr = netMap[net] || [];
        if (arr.indexOf(payload.expectedBindings[net]) >= 0) verifiedBindings++;
      });
      var expBindCount = Object.keys(payload.expectedBindings).length;

      var rows = plan.tracks.map(function (t) {
        return { key: t.key, kindLabel: '导线规则', spec: '默认 ' + t.wMm + 'mm（' + t.minMm + '~' + t.maxMm + '）', netsTxt: t.nets.join('、'), verified: !!trackVer[t.key] };
      }).concat(plan.diffs.map(function (d) {
        return { key: d.key, kindLabel: '差分规则', spec: 'w ' + d.wMm + 'mm / s ' + d.sMm + 'mm', netsTxt: d.nets.join('、'), verified: !!diffVer[d.key] };
      }));

      var allOk = verifiedTracks === plan.tracks.length && verifiedDiffs === plan.diffs.length && verifiedBindings === expBindCount;
      S.ruleResult = {
        ok: allOk, time: new Date().toLocaleTimeString(), name: vObj.name || S.ruleBackup.name,
        verifiedTracks: verifiedTracks, totalTracks: plan.tracks.length,
        verifiedDiffs: verifiedDiffs, totalDiffs: plan.diffs.length,
        verifiedBindings: verifiedBindings, expectedBindingCount: expBindCount,
        missingNets: payload.missingNets || [], updatedDefaultDiffKey: payload.updatedDefaultDiffKey, rows: rows
      };
      S.ruleLastMsg = allOk ? '全部规则与绑定均已从 EDA 读回确认生效。未修改任何走线图元；如需恢复原设置点「还原写入前规则」。' : '';
      S.notice = {
        type: allOk ? 'ok' : 'warn',
        text: '已写入 EDA 设计规则并读回复验：导线规则 ' + verifiedTracks + '/' + plan.tracks.length + ' 生效、差分规则 ' + verifiedDiffs + '/' + plan.diffs.length + ' 写入、网络绑定 ' + verifiedBindings + '/' + expBindCount + ' 成功。EDA 已标记 PCB 未保存，确认满意后请自行 Ctrl+S 保存；本工具未改动任何走线。'
      };
    } catch (e) {
      var msg = e && e.message ? e.message : String(e);
      var rolledBack = false;
      if (wroteCfg && S.ruleBackup) {
        try {
          await E.pcb_Drc.overwriteCurrentRuleConfiguration(cloneJson(S.ruleBackup.config));
          await E.pcb_Drc.overwriteNetRules(cloneJson(S.ruleBackup.netRules));
          rolledBack = true;
        } catch (e2) {}
      }
      S.ruleLastMsg = '';
      S.notice = { type: 'warn', text: '写入规则未完成：' + msg + (rolledBack ? '（已自动回滚到写入前规则）' : '（如部分已写入，可点「还原写入前规则」恢复）') };
    } finally {
      S.ui.busy = false;
      setLoading(false);
      renderAll();
      setFoot(S.ruleResult && S.ruleResult.ok ? 'EDA 规则一键生成并校验通过（原走线未改）' : '规则写入流程已结束，请查看顶部提示');
    }
  }

  async function restoreEdaRules() {
    if (S.ui.busy || !S.ruleBackup) return;
    var b = S.ruleBackup;
    S.ui.busy = true;
    setLoading(true, '正在还原写入前规则…', '恢复导线/差分规则定义与网络规则绑定');
    try {
      var E = S.eda || getEda();
      await E.pcb_Drc.overwriteCurrentRuleConfiguration(cloneJson(b.config));
      await E.pcb_Drc.overwriteNetRules(cloneJson(b.netRules));
      await sleep(500);
      var nowCfg = (await E.pcb_Drc.getCurrentRuleConfiguration()).config;
      var nowNr = (await E.pcb_Drc.getNetRules()) || [];
      var cfgSame = stableStr(nowCfg) === stableStr(b.config);
      var nrSame = stableStr(nowNr) === stableStr(b.netRules);
      S.ruleResult = null;
      S.ruleLastMsg = (cfgSame && nrSame ? '已 100% 还原到写入前规则（规则定义与网络绑定均已读回核对一致）。' : '已执行还原（部分字段经 EDA 规范化，规则定义一致：' + cfgSame + '，网络规则一致：' + nrSame + '）。');
      S.notice = { type: cfgSame && nrSame ? 'ok' : 'warn', text: '规则还原完成：' + S.ruleLastMsg + '（仍请自行决定是否 Ctrl+S 保存）' };
    } catch (e) {
      S.notice = { type: 'warn', text: '还原规则出错：' + (e && e.message || e) };
    } finally {
      S.ui.busy = false;
      setLoading(false);
      renderAll();
    }
  }

  async function exportRuleBackup() {
    try {
      var E = S.eda || getEda();
      var cur = await E.pcb_Drc.getCurrentRuleConfiguration();
      var data = {
        exportedAt: new Date().toISOString(),
        currentRuleConfigurationName: await E.pcb_Drc.getCurrentRuleConfigurationName(),
        config: cur.config,
        netRules: await E.pcb_Drc.getNetRules(),
        differentialPairs: await E.pcb_Drc.getAllDifferentialPairs()
      };
      var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = 'EDA规则备份-' + Date.now() + '.json';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
      setFoot('已导出当前 EDA 规则备份 JSON（只读导出，未修改任何内容）');
    } catch (e) {
      setFoot('导出规则备份失败：' + (e && e.message || e));
    }
  }

  /* ---------- 可选 AI 助手 ---------- */

  function mdLite(s) {
    var h = esc(s || '');
    h = h.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
    return h;
  }

  function allNetNames() {
    var uniq = [];
    if (S.analysis && Array.isArray(S.analysis.groups)) {
      S.analysis.groups.forEach(function (g) { if (g.net && uniq.indexOf(g.net) < 0) uniq.push(g.net); });
    }
    return uniq;
  }

  function aiCtx() {
    var p = S.process || {};
    return {
      nets: allNetNames(), copperCount: S.copperCount || (S.model ? S.model.coppers.length : 0),
      processSummary: { 最小线宽mm: p.minTraceMm, 常规线宽mm: p.standardTraceMm, 最小间距mm: p.minGapMm, 阻抗公差: '±' + Math.round((p.impedanceTolerance || 0.1) * 100) + '%' },
      planForm: S.planForm, controlledCount: S.analysis ? S.analysis.controlled.length : 0,
      processName: p.name
    };
  }

  function describeAction(a) {
    switch (a.action) {
      case 'setNetTarget': return '设置网络目标：' + a.nets.slice(0, 6).join('、') + (a.nets.length > 6 ? ' 等 ' + a.nets.length + ' 个网络' : '') + ' → ' + (a.kind === 'none' ? '不控阻抗' : (a.kind === 'diff' ? '差分 ' + a.value + 'Ω' : '单端 ' + a.value + 'Ω'));
      case 'setProcess': return '调整工艺参数：' + (a.minTraceMm != null ? '最小线宽 ' + a.minTraceMm + 'mm ' : '') + (a.standardTraceMm != null ? '常规线宽 ' + a.standardTraceMm + 'mm ' : '') + (a.impedanceTolerancePct != null ? '公差 ±' + a.impedanceTolerancePct + '%' : '');
      case 'setProcessPreset': return '切换工艺档预设：' + a.preset;
      case 'planStackup': return '生成板层方案：' + (a.layers ? a.layers + ' 层' : '当前层数') + (a.targetSingleZ0 ? '，单端 ' + a.targetSingleZ0 + 'Ω' : '') + (a.targetDiffZ0 ? '，差分 ' + a.targetDiffZ0 + 'Ω' : '');
      case 'switchView': return '切换到页签：' + a.view;
      case 'applyWidthsToCopy': return '在规划副本应用建议线宽并复验（范围 ' + a.scope + '，原板不动）';
      case 'applyRules': return '把建议写入 EDA 导线/差分规则（范围 ' + a.scope + '，写前自动备份）';
      case 'restoreRules': return '还原写入前 EDA 规则';
      default: return a.action;
    }
  }

  function applyProcessPresetLocal(k) {
    if (k === 'reset') S.procOverride = {};
    else if (k === 'strict6') S.procOverride = { minTraceMm: 0.152 };
    else if (k === 'strict15') S.procOverride = { minTraceMm: 0.381, standardTraceMm: 0.381 };
    else if (k === 'relax4') S.procOverride = { minTraceMm: 0.102, standardTraceMm: 0.127 };
  }

  async function executeLocalActions(actions) {
    var results = [];
    var needRecompute = false;
    for (var i = 0; i < actions.length; i++) {
      var a = actions[i];
      try {
        if (a.action === 'setNetTarget') {
          a.nets.forEach(function (net) {
            S.targetOverrides[net] = a.kind === 'none' ? { kind: 'none' } : (a.kind === 'diff' ? { kind: 'diff', value: a.value } : { kind: 'single', value: a.value });
          });
          S.ui.view = 'impedance';
          needRecompute = true;
          results.push('已设目标并交给本地 core 重算线宽：' + a.nets.join('、'));
        } else if (a.action === 'setProcess') {
          var ov = {};
          for (var k in S.procOverride) ov[k] = S.procOverride[k];
          if (a.minTraceMm != null) ov.minTraceMm = a.minTraceMm;
          if (a.standardTraceMm != null) ov.standardTraceMm = a.standardTraceMm;
          if (a.impedanceTolerancePct != null) ov.impedanceTolerance = a.impedanceTolerancePct / 100;
          S.procOverride = ov;
          computeProcess();
          needRecompute = true;
          results.push('已更新工艺微调并重新对账：当前最小线宽 ' + S.process.minTraceMm + 'mm');
        } else if (a.action === 'setProcessPreset') {
          applyProcessPresetLocal(a.preset);
          computeProcess();
          S.ui.view = 'process';
          needRecompute = true;
          results.push('已切换工艺预设 ' + a.preset + '，当前最小线宽 ' + S.process.minTraceMm + 'mm');
        } else if (a.action === 'planStackup') {
          if (a.layers) S.planForm.layers = a.layers;
          if (a.targetSingleZ0) S.planForm.targetSingleZ0 = a.targetSingleZ0;
          if (a.targetDiffZ0) S.planForm.targetDiffZ0 = a.targetDiffZ0;
          if (a.boardMm) S.planForm.boardMm = a.boardMm;
          S.ui.view = 'plan';
          needRecompute = true;
          results.push('已按新目标生成叠层与横向对比：' + S.planForm.layers + ' 层 / 单端 ' + S.planForm.targetSingleZ0 + 'Ω / 差分 ' + S.planForm.targetDiffZ0 + 'Ω');
        } else if (a.action === 'switchView') {
          S.ui.view = a.view;
          results.push('已切换到页签 ' + a.view);
        } else if (a.action === 'applyWidthsToCopy') {
          needRecompute = true;
          results.push('正在副本中执行建议线宽应用…');
          results.pop();
          await applyWidths(a.scope);
          results.push(S.lastApply ? ('副本写线宽完成：直接改写 ' + S.lastApply.okCount + ' 段、合并达标 ' + S.lastApply.mergedCount + ' 段、未达标 ' + S.lastApply.failCount + ' 段（原板未改）') : ('副本线宽应用结束：' + (S.notice ? S.notice.text : '')));
        } else if (a.action === 'applyRules') {
          await applyRulesToEda(a.scope, false);
          results.push(S.ruleResult && S.ruleResult.ok ? ('规则写入并复验成功：导线 ' + S.ruleResult.verifiedTracks + ' 条、差分 ' + S.ruleResult.verifiedDiffs + ' 条、绑定 ' + S.ruleResult.verifiedBindings + ' 网') : ('规则写入结果：' + (S.notice ? S.notice.text : '')));
        } else if (a.action === 'restoreRules') {
          await restoreEdaRules();
          results.push(S.ruleLastMsg || '规则还原已执行');
        }
      } catch (e) {
        results.push('动作 ' + a.action + ' 执行失败：' + (e && e.message || e));
      }
    }
    if (needRecompute) recompute();
    else renderAll();
    renderAiView();
    return results;
  }

  async function runAiCommand() {
    if (!AI || S.ai.busy) return;
    var ta = $('aiCmdInput');
    var text = ta ? ta.value.trim() : '';
    if (!text) { setFoot('请先输入一句自然语言指令'); return; }
    if (!S.ai.settings.enabled) {
      S.ai.log.push({ who: 'sys', text: '当前未配置 API Key，处于纯本地模式。可在上方填入 Base URL / Key / Model 保存后使用自然语言指令；不使用 AI 时所有规划功能也已完整可用。' });
      renderAiView();
      return;
    }
    S.ai.busy = true;
    S.ai.log.push({ who: 'user', text: text });
    var pending = { who: 'sys', text: '正在调用 ' + S.ai.settings.model + ' 解析意图…' };
    S.ai.log.push(pending);
    renderAiView();
    try {
      var settings = S.ai.settings;
      var ctx = aiCtx();
      var raw = await AI.chatCompletion(settings, AI.buildCommandPrompt(text, ctx), { jsonMode: true, maxTokens: 1200 });
      var parsed = AI.extractJson(raw);
      if (!parsed) {
        pending.who = 'ai'; pending.text = raw;
      } else {
        var v = AI.validateActions(parsed.actions || [], { nets: ctx.nets });
        var planTxt = v.valid.length ? v.valid.map(function (a) { return '· ' + describeAction(a); }).join('\n') : '（无需执行本地操作）';
        pending.who = 'ai';
        pending.text = (parsed.reply ? parsed.reply + '\n' : '') + '【解析出的本地动作】\n' + planTxt;
        var execRes = [];
        if (v.valid.length) execRes = await executeLocalActions(v.valid);
        var tail = [];
        if (execRes.length) tail.push('【本地执行结果】\n' + execRes.map(function (r) { return '✓ ' + r; }).join('\n'));
        if (v.rejected.length) tail.push('【已安全拦截的动作】\n' + v.rejected.map(function (r) { return '× ' + r.action + '：' + r.reason; }).join('\n'));
        if (tail.length) S.ai.log.push({ who: 'ai', text: tail.join('\n\n') });
      }
    } catch (e) {
      pending.who = 'err';
      pending.text = '调用模型失败：' + (e && e.message || e);
    } finally {
      S.ai.busy = false;
      renderAll();
      if (S.ui.view !== 'ai') { S.ui.view = 'ai'; renderTabs(); }
      renderAiView();
      var box = $('aiLog'); if (box) box.scrollTop = box.scrollHeight;
    }
  }

  async function runAiExplain() {
    if (!AI || S.ai.busy) return;
    if (!S.ai.settings.enabled) {
      S.notice = { type: 'warn', text: '未配置 API Key，纯本地模式可用上方「规划报告」查看完整 Markdown 报告。' };
      renderAll();
      return;
    }
    S.ai.busy = true;
    S.ai.explainMd = '';
    var pending = { who: 'sys', text: '正在把本地规划报告交给 ' + S.ai.settings.model + ' 解读（阻抗数值仍来自本地 core）…' };
    S.ai.log.push(pending);
    renderAiView();
    try {
      var raw = await AI.chatCompletion(S.ai.settings, AI.buildExplainPrompt(buildReport(), aiCtx()), { jsonMode: false, temperature: 0.3, maxTokens: 1400 });
      pending.who = 'ai'; pending.text = raw;
      S.ai.explainMd = raw;
    } catch (e) {
      pending.who = 'err';
      pending.text = 'AI 解读失败：' + (e && e.message || e);
    } finally {
      S.ai.busy = false;
      renderAiView();
      var box = $('aiExplainBox'); if (box && S.ai.explainMd) box.scrollIntoView({ block: 'nearest' });
    }
  }

  function renderAiView() {
    var box = $('aiWrap');
    if (!box || !AI) return;
    var s = S.ai.settings;
    var dis = s.enabled ? '' : ' disabled';
    var logHtml = S.ai.log.map(function (m) {
      var whoLabel = m.who === 'user' ? '你' : m.who === 'err' ? '错误提示' : m.who === 'ai' ? 'AI 助手' : '本地系统';
      return '<div class="ai-msg ' + esc(m.who) + '"><span class="who">' + whoLabel + '</span><div class="md-lite">' + mdLite(m.text) + '</div></div>';
    }).join('');

    var presetsHtml = Object.keys(AI.PRESETS).map(function (k) {
      return '<button class="btn small" data-ai-preset="' + k + '">' + esc(AI.PRESETS[k].label) + '</button>';
    }).join('');

    var explainHtml = S.ai.explainMd
      ? '<div class="ai-msg ai" id="aiExplainBox"><span class="who">AI 报告解读（本地计算 + 模型解释）</span><div class="md-lite">' + mdLite(S.ai.explainMd) + '</div></div>'
      : '<div class="hint">尚未生成 AI 解读。未填 Key 时可到「规划报告」页查看完整本地 Markdown 报告。</div>';

    box.innerHTML =
      '<div class="ai-status ' + (s.enabled ? 'on' : '') + '" id="aiStatusBanner">' +
        (s.enabled
          ? '<b>AI 增强已启用</b>：' + esc(s.model) + ' @ ' + esc(s.baseUrl) + '。模型只负责理解你的中文指令和解读报告；所有线宽、阻抗、叠层计算与规则生成仍 100% 在本地完成。'
          : '<b>当前为纯本地模式（未配置 API Key）</b>。叠层规划、2/4/6 层横向对比、阻抗反算、工艺对账、副本改线宽复验、一键写入/还原 EDA 规则全部完整可用、完全不联网。填入下方任意 OpenAI 兼容接口并保存后，可额外解锁「自然语言下指令」和「AI 解读报告」。') +
      '</div>' +
      '<div class="card" id="aiSettingsCard">' +
        '<div class="card-head"><h3>模型接口设置（OpenAI 兼容）</h3><span class="hint">Key 只存本机 localStorage，仅在你主动发送时请求该接口</span></div>' +
        '<div class="form-bar">快捷填入服务商（点选后只需粘贴 API Key）：' + presetsHtml + '</div>' +
        '<div class="ai-grid">' +
          '<label class="full">Base URL <input id="aiBaseUrl" type="text" value="' + esc(s.baseUrl) + '" placeholder="https://api.deepseek.com/v1"></label>' +
          '<label>API Key <input id="aiApiKey" type="password" value="' + esc(s.apiKey) + '" placeholder="sk-..." autocomplete="off"></label>' +
          '<label>Model <input id="aiModel" type="text" value="' + esc(s.model) + '" placeholder="deepseek-chat"></label>' +
        '</div>' +
        '<div class="form-bar">' +
          '<button class="btn primary small" id="btnAiSave">保存并启用</button>' +
          '<button class="btn small" id="btnAiTest">测试连接</button>' +
          '<button class="btn small" id="btnAiClear">清除 Key（回到纯本地）</button>' +
        '</div>' +
      '</div>' +
      '<div class="card" id="aiCmdCard">' +
        '<div class="card-head"><h3>自然语言下指令</h3><span class="hint">例：「把 USB 设成 90Ω」「把最小线宽改 0.15」「看看 6 层方案」</span></div>' +
        '<div class="chip-row">' +
          ['把 OSCL2 设成 50Ω，USB 网络设成 90Ω 差分', '把最小线宽改成 0.15mm', '生成 6 层方案，单端 50Ω 差分 90Ω', '把设定目标的建议线宽写进 EDA 规则'].map(function (ex) {
            return '<button class="mini-btn" data-ai-example="' + esc(ex) + '">' + esc(ex) + '</button>';
          }).join('') +
        '</div>' +
        '<textarea class="ai-cmd-input" id="aiCmdInput" placeholder="' + (s.enabled ? '输入你的改板/查询指令…' : '当前未启用 AI，输入指令会先提示你填 Key；也可直接点击示例查看效果') + '"></textarea>' +
        '<div class="form-bar">' +
          '<button class="btn primary small" id="btnAiRunCmd"' + (s.enabled && !S.ai.busy ? '' : ' disabled') + '>AI 解析并执行</button>' +
          '<span class="hint">安全约束：写线宽只进规划副本，写规则前自动备份且只改规则不改走线；模型无权输出任意线宽数值。</span>' +
        '</div>' +
        (logHtml ? '<div class="ai-log" id="aiLog">' + logHtml + '</div>' : '') +
      '</div>' +
      '<div class="card">' +
        '<div class="card-head"><h3>AI 解读当前规划报告与改板建议</h3><button class="btn primary small" id="btnAiExplain"' + (s.enabled && !S.ai.busy ? '' : ' disabled') + '>生成 AI 解读与建议</button></div>' +
        explainHtml +
      '</div>';

    var logEl = $('aiLog'); if (logEl) logEl.scrollTop = logEl.scrollHeight;
    box.querySelectorAll('[data-ai-preset]').forEach(function (b) {
      b.addEventListener('click', function () {
        var p = AI.PRESETS[b.dataset.aiPreset];
        $('aiBaseUrl').value = p.baseUrl;
        $('aiModel').value = p.model;
        setFoot('已填入 ' + p.label + ' 的 Base URL 与 Model，请粘贴 API Key 后点「保存并启用」');
      });
    });
    box.querySelectorAll('[data-ai-example]').forEach(function (b) {
      b.addEventListener('click', function () {
        $('aiCmdInput').value = b.dataset.aiExample;
        $('aiCmdInput').focus();
      });
    });
    $('btnAiSave').addEventListener('click', function () {
      try {
        S.ai.settings = AI.saveSettings(safeStorage(), { baseUrl: $('aiBaseUrl').value, apiKey: $('aiApiKey').value, model: $('aiModel').value });
        S.notice = { type: S.ai.settings.enabled ? 'ok' : 'warn', text: S.ai.settings.enabled ? ('AI 设置已保存并启用：' + S.ai.settings.model + '（所有阻抗/线宽计算仍由本地完成）') : '已保存设置，但 API Key 为空，仍为纯本地模式。' };
      } catch (e) {
        S.notice = { type: 'warn', text: '保存 AI 设置失败（本地存储不可用）：' + (e && e.message || e) };
      }
      renderAll();
      renderAiView();
    });
    $('btnAiClear').addEventListener('click', function () {
      S.ai.settings = AI.clearSettings(safeStorage());
      S.notice = { type: 'ok', text: '已清除 API Key，回到纯本地模式。所有功能完整可用且不联网。' };
      renderAll();
      renderAiView();
    });
    $('btnAiTest').addEventListener('click', async function () {
      var tmpS = { baseUrl: $('aiBaseUrl').value.trim(), apiKey: $('aiApiKey').value.trim(), model: $('aiModel').value.trim(), enabled: true };
      S.ai.busy = true;
      S.ai.log.push({ who: 'sys', text: '正在测试连接 ' + tmpS.baseUrl + '（模型 ' + tmpS.model + '）…' });
      renderAiView();
      try {
        var r = await AI.chatCompletion(tmpS, [{ role: 'user', content: '只回复两个字：正常' }], { jsonMode: false, maxTokens: 16, timeoutMs: 25000 });
        S.ai.log.push({ who: 'ai', text: '连接成功！模型返回：' + r.slice(0, 80) + '\n（如尚未保存，请点「保存并启用」持久化）' });
      } catch (e) {
        S.ai.log.push({ who: 'err', text: '连接测试失败：' + (e && e.message || e) });
      } finally {
        S.ai.busy = false;
        renderAiView();
      }
    });
    $('btnAiRunCmd').addEventListener('click', function () { runAiCommand(); });
    $('aiCmdInput').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) runAiCommand();
    });
    $('btnAiExplain').addEventListener('click', function () { runAiExplain(); });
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
      b.addEventListener('click', function () {
        S.ui.view = b.dataset.view;
        renderTabs();
        if (S.ui.view === 'ai') renderAiView();
      });
    });
    if ($('btnAiTop')) {
      $('btnAiTop').addEventListener('click', function () { S.ui.view = 'ai'; renderTabs(); renderAiView(); });
    }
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
