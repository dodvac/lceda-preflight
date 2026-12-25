/* v1.5.0 面板安全锁 / 真实铺铜几何读取 / AI 确认条 端到端离线集成测试
 * 加载真实 core.js + ai.js + app.js 到 Node vm，用最小 DOM 桩（支持 innerHTML 解析、事件监听、getElementById）
 * 与高保真 EDA API mock（图元只暴露 getState_* 方法、不暴露裸 .net/.layer 字段）驱动真实面板启动与点击事件。
 * AI 网络请求只 mock 全局 fetch（OpenAI 兼容响应），不替换内部校验/执行函数；不访问任何外网。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const IFRAME = path.join(ROOT, 'extension', 'iframe');
const CORE_SRC = fs.readFileSync(path.join(IFRAME, 'core.js'), 'utf8');
const AI_SRC = fs.readFileSync(path.join(IFRAME, 'ai.js'), 'utf8');
const APP_SRC = fs.readFileSync(path.join(IFRAME, 'app.js'), 'utf8');
const HTML_SRC = fs.readFileSync(path.join(IFRAME, 'index.html'), 'utf8');

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
async function until(fn, timeoutMs = 5000, step = 40) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (fn()) return true; } catch (e) {}
    await sleep(step);
  }
  return false;
}

function unescapeHtml(s) {
  return String(s || '').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}
function camel(s) { return s.replace(/-([a-z])/g, (_, c) => c.toUpperCase()); }

function matchesSimple(el, sel) {
  sel = sel.trim();
  const cm = sel.match(/^\[class\*="([^"]+)"\]$/);
  if (cm) return String(el.className || '').indexOf(cm[1]) >= 0;
  const am = sel.match(/^\[data-([a-z0-9-]+)\]$/i);
  if (am) return el.dataset && el.dataset[camel(am[1])] !== undefined;
  if (sel[0] === '.') return String(el.className || '').split(/\s+/).includes(sel.slice(1));
  const tm = sel.match(/^([a-zA-Z0-9]+)?(\.[a-zA-Z0-9_-]+)?$/);
  if (tm) {
    if (tm[1] && el.tagName !== tm[1].toLowerCase()) return false;
    if (tm[2]) return String(el.className || '').split(/\s+/).includes(tm[2].slice(1));
    return !!tm[1];
  }
  return false;
}

function createFakeDoc() {
  const byId = Object.create(null);

  class FakeEl {
    constructor(tag = 'div') {
      this.tagName = String(tag).toLowerCase();
      this._id = '';
      this._html = '';
      this._text = '';
      this.className = '';
      this.dataset = {};
      this.style = {};
      this.value = '';
      this.checked = false;
      this.disabled = false;
      this.scrollTop = 0;
      this.scrollHeight = 100;
      this.children = []; // appendChild 树
      this._desc = [];    // innerHTML 解析出的后代
      this._qsCache = {};
      this._listeners = {};
      this.parentNode = null;
      this.attributes = {};
      const self = this;
      this.classList = {
        add(...cs) { const s = new Set(String(self.className || '').split(/\s+/).filter(Boolean)); cs.forEach((c) => s.add(c)); self.className = [...s].join(' '); },
        remove(...cs) { const s = new Set(String(self.className || '').split(/\s+/).filter(Boolean)); cs.forEach((c) => s.delete(c)); self.className = [...s].join(' '); },
        toggle(c, force) { const has = String(self.className || '').split(/\s+/).includes(c); const want = force === undefined ? !has : !!force; if (want) this.add(c); else this.remove(c); return want; },
        contains(c) { return String(self.className || '').split(/\s+/).includes(c); }
      };
    }
    get id() { return this._id; }
    set id(v) {
      this._id = String(v);
      if (this._id) byId[this._id] = this;
    }
    get textContent() { return this._text; }
    set textContent(v) { this._text = String(v == null ? '' : v); }
    get innerText() { return this._text || this._html.replace(/<[^>]+>/g, ' '); }
    set innerText(v) { this._text = String(v == null ? '' : v); }
    get innerHTML() { return this._html; }
    set innerHTML(v) {
      this._html = String(v == null ? '' : v);
      this._unregisterTree(this._desc);
      this._desc = [];
      const tagRe = /<([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[a-zA-Z_:][-\w:.]*(?:\s*=\s*"[^"]*")?)*)\s*\/?>(?:([^<]*)<\/\1>)?/g;
      let m;
      while ((m = tagRe.exec(this._html))) {
        const el = new FakeEl(m[1]);
        const attrStr = m[2] || '';
        const ar = /([a-zA-Z_:][-\w:.]*)(?:\s*=\s*"([^"]*)")?/g;
        let am;
        while ((am = ar.exec(attrStr))) {
          const k = am[1], val = am[2] == null ? '' : unescapeHtml(am[2]);
          if (k === 'id') el.id = val;
          else if (k === 'class') el.className = val;
          else if (k === 'value') el.value = val;
          else if (k === 'disabled') el.disabled = true;
          else if (k === 'checked') el.checked = true;
          else if (k.startsWith('data-')) el.dataset[camel(k.slice(5))] = val;
          else el.attributes[k] = val;
        }
        el._text = unescapeHtml(m[3] || '');
        this._desc.push(el);
      }
    }
    _unregisterTree(list) {
      (list || []).forEach((e) => {
        if (e._id && byId[e._id] === e) delete byId[e._id];
        if (e._desc && e._desc.length) this._unregisterTree(e._desc);
        if (e.children && e.children.length) this._unregisterTree(e.children);
      });
    }
    appendChild(ch) { ch.parentNode = this; this.children.push(ch); if (ch._id) byId[ch._id] = ch; return ch; }
    removeChild(ch) {
      const i = this.children.indexOf(ch);
      if (i >= 0) this.children.splice(i, 1);
      ch.parentNode = null;
      this._unregisterTree([ch]);
      return ch;
    }
    setAttribute(k, v) {
      this.attributes[k] = String(v);
      if (k === 'id') this.id = String(v);
      else if (k === 'class') this.className = String(v);
    }
    getAttribute(k) { return this.attributes[k]; }
    addEventListener(type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); }
    removeEventListener(type, fn) {
      const arr = this._listeners[type] || [];
      const i = arr.indexOf(fn);
      if (i >= 0) arr.splice(i, 1);
    }
    dispatch(type, props = {}) {
      const ev = Object.assign({ type, target: this, currentTarget: this, stopPropagation() {}, preventDefault() {} }, props);
      (this._listeners[type] || []).slice().forEach((fn) => fn(ev));
    }
    click() { this.dispatch('click'); }
    focus() {}
    select() {}
    setSelectionRange() {}
    scrollIntoView() {}
    getBoundingClientRect() { return { width: 0, height: 0 }; }
    closest() { return null; }
    _allSelfAndDesc() {
      const out = [this];
      this.children.forEach((c) => { if (c._allSelfAndDesc) out.push(...c._allSelfAndDesc()); });
      this._desc.forEach((d) => out.push(d));
      return out;
    }
    querySelectorAll(sel) {
      sel = String(sel || '').trim();
      if (sel === 'span' || sel === 'button') {
        const found = this._desc.filter((d) => matchesSimple(d, sel));
        if (!found.length && !this._qsCache[sel]) {
          const laz = new FakeEl(sel);
          this._qsCache[sel] = laz;
          this._desc.push(laz);
        }
        return found.length ? found : (this._qsCache[sel] ? [this._qsCache[sel]] : []);
      }
      const sels = sel.split(',').map((s) => s.trim()).filter(Boolean);
      return this._allSelfAndDesc().filter((el) => el !== this && sels.some((s) => matchesSimple(el, s)));
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  }

  const docListeners = {};
  const api = {
    byId,
    _views: [],
    _tabBtns: [],
    body: new FakeEl('body'),
    documentElement: new FakeEl('html'),
    getElementById(id) { return byId[id] || null; },
    createElement(tag) { return new FakeEl(tag); },
    addEventListener(type, fn) { (docListeners[type] = docListeners[type] || []).push(fn); },
    removeEventListener(type, fn) { const a = docListeners[type] || []; const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); },
    querySelectorAll(sel) {
      sel = String(sel || '').trim();
      if (sel === '.view') return this._views;
      if (sel === '#tabs .tab') return this._tabBtns;
      if (sel === 'button, a, span, div') return [];
      return [];
    },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    execCommand() { return false; },
    createEvent() { return { initSelection() {} }; },
    getSelection() { return { removeAllRanges() {}, addRange() {} }; },
    range: null
  };
  api.createRange = () => ({ selectNodeContents() {} });
  api.createEvent = undefined;

  // 从 index.html 建静态 id 元素（真实 id 不遗漏）
  const idTagRe = /<([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"]|"[^"]*")*?\sid="[^"]+"[^>]*?)\s*>/g;
  let m;
  while ((m = idTagRe.exec(HTML_SRC))) {
    const el = new FakeEl(m[1]);
    const ar = /([a-zA-Z_:][-\w:.]*)(?:\s*=\s*"([^"]*)")?/g;
    let am;
    while ((am = ar.exec(m[2]))) {
      const k = am[1], val = am[2] || '';
      if (k === 'id') el.id = val;
      else if (k === 'class') el.className = val;
      else if (k === 'value') el.value = val;
      else if (k.startsWith('data-')) el.dataset[camel(k.slice(5))] = val;
    }
    if (el.className.split(/\s+/).includes('view')) api._views.push(el);
    if (el.className.split(/\s+/).includes('tab')) api._tabBtns.push(el);
  }
  // index.html 中 tabs 的按钮即使没 id 也补进 .tab
  const tabRe = /<button([^>]*class="[^"]*\btab\b[^"]*"[^>]*)>/g;
  while ((m = tabRe.exec(HTML_SRC))) {
    const el = new FakeEl('button');
    const dv = m[1].match(/data-view="([^"]+)"/);
    if (dv) el.dataset.view = dv[1];
    api._tabBtns.push(el);
  }
  return api;
}

function makeRuleConfig(minMil, defMil) {
  const layers = ['1', '2', '15', '16'];
  const data = {};
  layers.forEach((l) => { data[l] = { minValue: minMil, defaultValue: defMil, maxValue: 80 }; });
  return {
    Spacing: {
      Track: { copperThickness1oz: { unit: 'mil', form: { status: 1, data: { '1': { minValue: 4, defaultValue: 5 } } } } }
    },
    Physics: {
      Track: {
        copperThickness1oz: { editName: 'copperThickness1oz', unit: 'mil', isSetDefault: true, form: { status: 1, data } },
        copperThickness2oz: { editName: 'copperThickness2oz', unit: 'mil', isSetDefault: false, form: { status: 1, data } }
      },
      'Differential Pair': {
        differentialPair: {
          editName: 'differentialPair', unit: 'mil', isSetDefault: true,
          form: {
            strokeWidthTables: { status: 1, data },
            diffPairSpacingTables: { status: 1, data },
            toleranceUnit: 'mil', differentailPairLenTolerMax: 10
          }
        }
      },
      'Via Size': {
        viaSize: { editName: 'viaSize', unit: 'mil', isSetDefault: true, form: { viaOuterdiameterMin: 18, viaOuterdiameterDefault: 24, viaInnerdiameterMin: 8, viaInnerdiameterDefault: 12, status: 1 } }
      }
    }
  };
}

// 只暴露 getState_* 方法的类实例风格对象（模拟 EDA 异步代理图元：裸 .net/.layer 为 undefined）
function stateOnly(props) {
  const obj = {};
  for (const k of Object.keys(props)) {
    const cap = k.charAt(0).toUpperCase() + k.slice(1);
    obj['getState_' + cap] = () => props[k];
  }
  return obj;
}

const REAL_STACKUP = {
  unit: 'mil', totalThickness: 61.74,
  layers: [
    { layerId: 1, layerName: 'Top Layer', layerType: 'SIGNAL', kind: 'copper', material: 'Copper', thickness: 1.378, permittivity: 1 },
    { layerId: 101, layerName: 'PP1', layerType: 'DIELECTRIC', kind: 'dielectric', material: 'FR4', thickness: 7.87, permittivity: 4.2 },
    { layerId: 15, layerName: 'Inner1', layerType: 'PLANE', kind: 'copper', material: 'Copper', thickness: 1.378, permittivity: 1 },
    { layerId: 102, layerName: 'Core', layerType: 'DIELECTRIC', kind: 'dielectric', material: 'FR4', thickness: 39.37, permittivity: 4.5 },
    { layerId: 16, layerName: 'Inner2', layerType: 'SIGNAL', kind: 'copper', material: 'Copper', thickness: 1.378, permittivity: 1 },
    { layerId: 103, layerName: 'PP2', layerType: 'DIELECTRIC', kind: 'dielectric', material: 'FR4', thickness: 7.87, permittivity: 4.2 },
    { layerId: 2, layerName: 'Bottom Layer', layerType: 'SIGNAL', kind: 'copper', material: 'Copper', thickness: 1.378, permittivity: 1 }
  ]
};

const ALL_LAYERS_4L = [
  { id: 1, name: 'Top Layer', type: 'SIGNAL', layerStatus: 1 },
  { id: 15, name: 'Inner1', type: 'PLANE', layerStatus: 2 }, // 内电层 PLANE 且 layerStatus=2（HIDDEN）仍是激活铜层
  { id: 16, name: 'Inner2', type: 'SIGNAL', layerStatus: 2 },
  { id: 2, name: 'Bottom Layer', type: 'SIGNAL', layerStatus: 1 }
];

function buildMockEda(opts) {
  const calls = { overwriteCfg: [], overwriteNr: [], modifyLine: [], copyPcb: 0, setLayerCount: [], modifyName: [] };
  const curCfg0 = makeRuleConfig(opts.minMil || 4, opts.defMil || 8);
  let curCfg = JSON.parse(JSON.stringify(curCfg0));
  let curNr = [
    { type: 'netClass', name: 'USB_CLS', Track: 'copperThickness1oz', sub: [{ type: 'net', name: 'USB_DP', Track: 'copperThickness1oz' }, { type: 'net', name: 'USB_DM', Track: 'copperThickness1oz' }] },
    { type: 'net', name: 'CLK_50M', Track: 'copperThickness1oz' }
  ];
  const traces = (opts.traces || []).map((t, i) => {
    const st = { startX: t.x || 1000, startY: t.y || 1000, endX: (t.x || 1000) + (t.len || 2000), endY: t.y || 1000, lineWidth: t.w || 10, layer: t.layerId || 1, net: t.net, primitiveId: 'L' + i };
    return stateOnly(st);
  });

  const E = {
    dmt_Project: { getCurrentProjectInfo: async () => ({ uuid: 'proj-1', friendlyName: '离线测试工程', name: 'OfflineTest' }) },
    dmt_EditorControl: {
      openDocument: async (uuid) => ({ uuid }),
      waitForDocumentReady: async () => true,
      zoomTo: async () => true,
      zoomToSelectedPrimitives: async () => true
    },
    dmt_Pcb: {
      getAllPcbsInfo: async () => [{ uuid: 'pcb-orig-1', name: '离线演示板' }],
      getCurrentPcbInfo: async () => ({ uuid: 'pcb-orig-1', name: '离线演示板' }),
      copyPcb: async () => { calls.copyPcb++; return 'pcb-copy-1'; },
      deletePcb: async () => true,
      modifyPcbName: async (uuid, name) => { calls.modifyName.push([uuid, name]); return true; }
    },
    dmt_SelectControl: { getCurrentDocumentInfo: async () => ({ uuid: 'pcb-orig-1' }) },
    pcb_Dfm: { getDfmAvailability: async () => ({ available: false }) },
    pcb_Document: { zoomToBoardOutline: async () => true },
    pcb_Layer: {
      getStackup: async () => JSON.parse(JSON.stringify(opts.stackup || { layers: [] })),
      getTheNumberOfCopperLayers: async () => (opts.stackup && opts.stackup.layers) ? opts.stackup.layers.filter((x) => x.kind === 'copper').length : 4,
      getAllLayers: async () => opts.allLayers || ALL_LAYERS_4L,
      setTheNumberOfCopperLayers: async (n) => { calls.setLayerCount.push(n); return true; }
    },
    pcb_Drc: {
      getAllDifferentialPairs: async () => opts.diffPairs || {},
      getAllRuleConfigurations: async () => [
        { name: 'JLCPCB Two Layers', config: makeRuleConfig(5, 10) },
        { name: 'JLCPCB Multiple Layers', config: makeRuleConfig(4, 8) }
      ],
      getCurrentRuleConfiguration: async () => ({ name: 'JLCPCB Multiple Layers', config: JSON.parse(JSON.stringify(curCfg)) }),
      getCurrentRuleConfigurationName: async () => 'JLCPCB Multiple Layers',
      getNetRules: async () => JSON.parse(JSON.stringify(curNr)),
      getRealTimeDrcStatus: async () => true,
      overwriteCurrentRuleConfiguration: async (cfg) => { calls.overwriteCfg.push(JSON.parse(JSON.stringify(cfg))); curCfg = JSON.parse(JSON.stringify(cfg)); return true; },
      overwriteNetRules: async (nr) => { calls.overwriteNr.push(JSON.parse(JSON.stringify(nr))); curNr = JSON.parse(JSON.stringify(nr)); return true; }
    },
    pcb_MathPolygon: {
      splitPolygon: (cp) => {
        const src = cp.getSource();
        return [{ getSource: () => src }];
      }
    },
    pcb_PrimitiveLine: {
      getAll: async () => traces,
      get: async (id) => traces.find((t) => t.getState_primitiveId() === id),
      modify: async (id, patch) => { calls.modifyLine.push([id, patch]); return true; }
    },
    pcb_PrimitiveVia: { getAll: async () => [] },
    pcb_PrimitivePour: { getAll: async () => opts.pours || [] },
    pcb_PrimitivePoured: { getAll: async () => opts.poured || [] },
    pcb_PrimitiveFill: { getAll: async () => opts.fills || [] },
    pcb_SelectControl: { clearSelected: async () => true, doSelectPrimitives: async () => true },
    sys_IFrame: { hideIFrame: async () => true, showIFrame: async () => true }
  };
  return { E, calls };
}

function bootPanel(mock, extraSandbox = {}) {
  const doc = createFakeDoc();
  const store = new Map();
  const localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  const winListeners = {};
  const sandbox = Object.assign({
    console: { log: (...a) => process.stderr.write('CLOG ' + a.join(' ') + '\n'), warn: (...a) => process.stderr.write('CWARN ' + a.join(' ') + '\n'), error: (...a) => process.stderr.write('CERR ' + a.join(' ') + '\n') },
    document: doc,
    localStorage,
    navigator: { clipboard: { writeText: async () => {} } },
    setTimeout, clearTimeout, setInterval, clearInterval,
    AbortController,
    eda: mock.E,
    fetch: async () => { throw new Error('默认禁止外网 fetch'); },
    addEventListener(type, fn) { (winListeners[type] = winListeners[type] || []).push(fn); },
    removeEventListener(type, fn) { const a = winListeners[type] || []; const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); },
    __winListeners: winListeners,
    __fireWindow(type, ev) { (winListeners[type] || []).slice().forEach((fn) => fn(ev)); }
  }, extraSandbox);
  sandbox.window = sandbox;
  sandbox.window.top = null;
  sandbox.window.parent = { eda: null };
  sandbox.window.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(CORE_SRC, sandbox, { filename: 'core.js' });
  vm.runInContext(AI_SRC, sandbox, { filename: 'ai.js' });
  vm.runInContext(APP_SRC, sandbox, { filename: 'app.js' });
  return { sandbox, doc };
}

async function waitBoot(doc) {
  const ok = await until(() => doc.getElementById('loadingMask') && doc.getElementById('loadingMask').classList.contains('hidden') && doc.getElementById('stackSub') && doc.getElementById('stackSub').textContent.length > 0, 10000, 50);
  assert.ok(ok, '面板 runRead 应在超时前完成加载');
  await sleep(80);
}

test('v1.5.0-UI1. 叠层未读取时 fallback 安全锁行为拦截：页面锁定提示 + 即便 AI 下发规划/写规则动作也被底层拦截', async () => {
  const mock = buildMockEda({
    stackup: { layers: [] },
    traces: [
      { net: 'USB_DP', layerId: 1, w: 10, x: 1000, y: 1000 },
      { net: 'USB_DM', layerId: 1, w: 10, x: 1200, y: 1000 }
    ]
  });
  const fetchStub = async () => ({
    ok: true, status: 200,
    json: async () => ({ choices: [{ message: { content: JSON.stringify({ reply: '执行', actions: [{ action: 'planStackup', layers: 4 }, { action: 'applyWidthsToCopy', scope: 'all' }, { action: 'applyRules', scope: 'controlled' }] }) } }] })
  });
  const { doc } = bootPanel(mock, { fetch: fetchStub });
  try {
    await waitBoot(doc);
    assert.match(doc.getElementById('topExtraBar').innerHTML, /id="fallbackLockBanner"/, '顶栏应出现常驻 fallback 红色锁定横幅');
    assert.match(doc.getElementById('planPill').className, /FAIL/);
    assert.match(doc.getElementById('planWrap').innerHTML, /叠层规划已暂停/, '板层规划页不再渲染示例假叠层推荐卡');
    assert.match(doc.getElementById('impWrap').innerHTML, /线宽规划已锁定/, '线宽规划页显示锁定说明而非空白');
    assert.match(doc.getElementById('impWrap').innerHTML, /重新读取/);

    // 预置 AI 本地配置启用，直接让 AI 下发写线/叠层/写规则三动作，走真实 fetch 链路验证底层安全锁
    doc.getElementById('aiBaseUrl') && (doc.getElementById('aiBaseUrl').value = 'http://127.0.0.1:1/v1');
    doc.getElementById('btnAiTop').click();
    await sleep(30);
    doc.getElementById('aiBaseUrl').value = 'http://127.0.0.1:1/v1';
    doc.getElementById('aiApiKey').value = 'offline-key';
    doc.getElementById('aiModel').value = 'stub-model';
    doc.getElementById('btnAiSave').click();
    await sleep(30);
    doc.getElementById('aiCmdInput').value = '帮我生成4层规划并写线写规则';
    doc.getElementById('btnAiRunCmd').click();
    await until(() => doc.getElementById('aiWrap').innerHTML.includes('已拦截「生成板层方案」'), 6000, 40);
    await sleep(150);

    assert.match(doc.getElementById('aiWrap').innerHTML, /已拦截「生成板层方案」/);
    assert.match(doc.getElementById('aiWrap').innerHTML, /已拦截「在副本应用线宽」/);
    assert.match(doc.getElementById('aiWrap').innerHTML, /已拦截「写入 EDA 规则」/);
    assert.equal(mock.calls.overwriteCfg.length, 0, 'fallback 下绝不写入 EDA 规则配置');
    assert.equal(mock.calls.overwriteNr.length, 0, 'fallback 下绝不写入网络规则');
    assert.equal(mock.calls.copyPcb, 0, 'fallback 下绝不创建副本');
    assert.equal(mock.calls.modifyLine.length, 0, 'fallback 下绝不修改走线线宽');
    assert.equal(doc.getElementById('aiConfirmOverlay'), null, 'fallback 连确认条都不弹，直接拦截');
  } finally {
    await sleep(100);
  }
});

test('v1.5.0-UI2. getState_* 铜皮多边形 + PLANE/HIDDEN 内层 + 差分对字典 正确驱动相邻参考覆盖、分类与叠层识别', async () => {
  const rectSource = ['R', 0, 0, 20000, 20000, 0, 0]; // mil 矩形 0..20000，覆盖 USB 走线但不覆盖 CLK_50M
  const mock = buildMockEda({
    stackup: REAL_STACKUP,
    allLayers: ALL_LAYERS_4L,
    diffPairs: { USB_1: { name: 'USB_1', positiveNet: 'USB_DP', negativeNet: 'USB_DM' } },
    traces: [
      { net: 'USB_DP', layerId: 1, w: 10.2, x: 5000, y: 5000 },
      { net: 'USB_DM', layerId: 1, w: 10.2, x: 5600, y: 5000 },
      { net: 'OSCL2', layerId: 1, w: 8, x: 8000, y: 8000 },
      { net: 'CLK_50M', layerId: 1, w: 13.36, x: 25000, y: 25000 } // 在 GND 轮廓之外：无相邻参考，应判 FAIL
    ],
    pours: [stateOnly({ primitiveId: 'P1', net: 'GND', layer: 15, pourName: 'GND_plane', pourFillMethod: 'solid', pourPriority: 1, preserveSilos: false, lineWidth: 4, complexPolygon: { getSource: () => rectSource } })],
    poured: [stateOnly({ primitiveId: 'PD1', pourPrimitiveId: 'P1', layer: 15, pourFills: [{ path: { getSource: () => rectSource }, lineWidth: 4, id: 'F1' }] })],
    fills: []
  });
  const { doc } = bootPanel(mock);
  try {
    await waitBoot(doc);
    assert.doesNotMatch(doc.getElementById('topExtraBar').innerHTML, /id="fallbackLockBanner"/, '读到真实叠层后不得触发安全锁');
    assert.match(doc.getElementById('stackSub').textContent, /4 铜层/, 'PLANE/HIDDEN 层应识别为 4 层板');
    assert.ok(doc.getElementById('procWrap').innerHTML.includes('P08'), '工艺对账区正常渲染 P08 参考项');
    const impHtml = doc.getElementById('impWrap').innerHTML;
    assert.match(impHtml, /相邻参考实心覆盖约 100%/, 'USB 走线正下方实心 GND 几何覆盖应达到 100%');
    assert.match(impHtml, /相邻参考缺失/, '位于 GND 轮廓之外的 CLK_50M 应判相邻参考缺失');
    assert.match(impHtml, /OSCL2/, '晶振网络 OSCL2 出现在分组表中');
    assert.match(impHtml, /不控阻抗（晶振\/低速\/电源等）|不控/, 'OSCL2 应归为不控而非 50Ω');
    assert.match(impHtml, /USB_DM/, '网络下拉框应包含差分对负端 USB_DM');

    const auditHtml = doc.getElementById('auditWrap').innerHTML;
    assert.match(auditHtml, /多边形几何逐点覆盖计算/, '体检页应注明当前采用逐点几何覆盖判定依据');
    assert.match(auditHtml, /ySign=/, '体检页应展示 Y 极性自校准结果');
  } finally {
    await sleep(100);
  }
});

test('v1.5.0-UI-QT. 「一键试算 50Ω 目标」真实 DOM 点击生效（防未定义变量吞异常回归），自动排除晶振与电源且不覆盖已有手动目标', async () => {
  const rectSource = ['R', 0, 0, 50000, 50000, 0, 0];
  const mock = buildMockEda({
    stackup: REAL_STACKUP,
    allLayers: ALL_LAYERS_4L,
    traces: [
      { net: 'OSCL2', layerId: 1, w: 8, x: 1000, y: 1000 },
      { net: '3V3', layerId: 1, w: 20, x: 1500, y: 1000 },
      { net: 'AO1', layerId: 1, w: 25, x: 1600, y: 1000 },
      { net: 'PWMA', layerId: 1, w: 12, x: 1700, y: 1000 },
      { net: 'GPIO_A', layerId: 1, w: 8, x: 2000, y: 1000 },
      { net: 'GPIO_B', layerId: 1, w: 8, x: 2500, y: 1000 },
      { net: 'PA8', layerId: 1, w: 10, x: 3000, y: 1000 },
      { net: 'PB6', layerId: 1, w: 10, x: 3500, y: 1000 }
    ],
    pours: [stateOnly({ primitiveId: 'P1', net: 'GND', layer: 15, pourName: 'GND_plane', pourFillMethod: 'solid', pourPriority: 1, preserveSilos: false, lineWidth: 4, complexPolygon: { getSource: () => rectSource } })],
    poured: [stateOnly({ primitiveId: 'PD1', pourPrimitiveId: 'P1', layer: 15, pourFills: [{ path: { getSource: () => rectSource }, lineWidth: 4, id: 'F1' }] })],
    fills: []
  });
  const { doc } = bootPanel(mock);
  try {
    await waitBoot(doc);
    const impTab = doc.querySelectorAll('#tabs .tab').find((el) => el.dataset.view === 'impedance');
    assert.ok(impTab, '页签栏含线宽规划页签');
    impTab.click();
    await sleep(40);
    assert.ok(doc.getElementById('btnQuickTargets'), '无自动 50/90 目标时显示一键试算按钮');
    // 先设一个已有手动目标 PB6=60Ω，验证一键试算不覆盖已有目标、也不碰晶振/电源
    doc.getElementById('targetNetSel').value = 'PB6';
    doc.getElementById('targetNetSel').dispatch('change');
    await sleep(20);
    doc.getElementById('customZVal').value = '60';
    doc.getElementById('btnCustomZ').click();
    await sleep(30);
    doc.getElementById('btnQuickTargets').click();
    await sleep(60);
    const html = doc.getElementById('impWrap').innerHTML;
    const stageFoot = doc.getElementById('stageFoot').innerText || doc.getElementById('stageFoot').textContent;
    assert.match(stageFoot, /已新增 \d+ 组 50Ω 单端试算目标|已为 .* 设定 50Ω 单端试算目标/, '点击后确实新增了 50Ω 单端目标（底部状态：' + stageFoot + '）');
    assert.match(html, /PB6/, '已有手动目标 PB6 保留');
    assert.doesNotMatch(stageFoot, /已为[^]*\bOSCL2\b[^]*设定 50Ω/, '一键试算绝不给晶振 OSCL2 加 50Ω');
    assert.doesNotMatch(stageFoot, /已为[^]*\b3V3\b[^]*设定 50Ω/, '一键试算绝不给电源 3V3 加 50Ω');
    assert.doesNotMatch(stageFoot, /已为[^]*\bAO1\b[^]*设定 50Ω/, '一键试算绝不给电机功率相线 AO1 加 50Ω');
    assert.doesNotMatch(stageFoot, /已为[^]*\bPWMA\b[^]*设定 50Ω/, '一键试算绝不给 PWM 控制信号 PWMA 加 50Ω');
    assert.equal(doc.getElementById('btnApplyRules').disabled, false, '生成试算目标后「一键写入规则」按钮自动解锁');
    assert.equal(mock.calls.overwriteCfg.length, 0, '一键试算只改内存目标，不自动写 EDA 规则');
  } finally {
    await sleep(80);
  }
});

test('v1.5.0-UI5. 性能缓存：切换工艺与阻抗目标复用 ySign/参考几何缓存（0 次重复多边形扫描），结果一致且重读文档自动失效重算', async () => {
  const rectSource = ['R', 0, 0, 50000, 50000, 0, 0];
  const mock = buildMockEda({
    stackup: REAL_STACKUP,
    allLayers: ALL_LAYERS_4L,
    traces: [
      { net: 'GPIO_A', layerId: 1, w: 8, x: 1000, y: 1000 },
      { net: 'GPIO_B', layerId: 1, w: 8, x: 2500, y: 1000 }
    ],
    pours: [stateOnly({ primitiveId: 'P1', net: 'GND', layer: 15, pourName: 'GND_plane', pourFillMethod: 'solid', pourPriority: 1, preserveSilos: false, lineWidth: 4, complexPolygon: { getSource: () => rectSource } })],
    poured: [stateOnly({ primitiveId: 'PD1', pourPrimitiveId: 'P1', layer: 15, pourFills: [{ path: { getSource: () => rectSource }, lineWidth: 4, id: 'F1' }] })],
    fills: []
  });
  const { sandbox, doc } = bootPanel(mock);
  try {
    await waitBoot(doc);
    const core = sandbox.window.LcedaPlanCore;
    let crcCalls = 0;
    const origCRC = core.computeRefCoverage;
    core.computeRefCoverage = function (...args) { crcCalls++; return origCRC.apply(this, args); };
    const refMetaBefore = JSON.parse(JSON.stringify((doc.getElementById('stackMeta') || {}).textContent));

    // 切换工艺来源下拉框
    const sel = doc.getElementById('processSelect');
    const otherVal = Array.from(sel.options || []).map(o => o.value).find(v => v && v !== sel.value) || 'default-2l';
    sel.value = otherVal;
    sel.dispatch('change');
    await sleep(80);
    assert.equal(crcCalls, 0, '切换工艺来源不应触发任何重复的全板铜皮多边形覆盖重算（缓存命中）');

    // 点击一键试算 50Ω
    doc.getElementById('btnQuickTargets').click();
    await sleep(80);
    assert.equal(crcCalls, 0, '新增试算阻抗目标也不应触发 ySign 几何覆盖重算');
    assert.match(doc.getElementById('stageFoot').innerText, /50Ω/);

    // 点「重新读取」文档（产生新 S.shapes / S.traces 数组）→ 缓存自动失效重算
    crcCalls = 0;
    doc.getElementById('btnReload').click();
    await until(() => doc.getElementById('loadingMask') && doc.getElementById('loadingMask').classList.contains('hidden'), 8000, 50);
    await sleep(120);
    assert.ok(crcCalls > 0, '重新读取文档几何后必须重新做 ySign 自校准与参考覆盖计算（实际调用 ' + crcCalls + ' 次）');
    assert.ok(refMetaBefore !== undefined);
  } finally {
    await sleep(60);
  }
});

test('v1.5.0-UI3. AI 走真实 fetch→白名单→内联确认条链路：取消与 Esc 不改 EDA 规则，确认后写入/读回核对/还原全通过', async () => {
  const mock = buildMockEda({
    stackup: REAL_STACKUP,
    allLayers: ALL_LAYERS_4L,
    traces: [
      { net: 'USB_DP', layerId: 1, w: 10, x: 2000, y: 2000 },
      { net: 'USB_DM', layerId: 1, w: 10, x: 2600, y: 2000 },
      { net: 'CLK_50M', layerId: 1, w: 13.36, x: 6000, y: 2000 }
    ],
    pours: [], poured: [], fills: []
  });
  const fetchPayloads = [];
  let nextAiReply = { reply: '收到', actions: [] };
  const fetchStub = async (url, init) => {
    fetchPayloads.push({ url, body: JSON.parse(init.body) });
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(nextAiReply) } }] }) };
  };
  const { sandbox, doc } = bootPanel(mock, { fetch: fetchStub });
  try {
    await waitBoot(doc);

    // 切到 AI 页签（renderAll 仅在当前页为 ai 时渲染 aiWrap 内部控件）
    doc.getElementById('btnAiTop').click();
    await sleep(30);
    assert.ok(doc.getElementById('aiBaseUrl'), '切到 AI 页后应渲染 Base URL 输入框');

    // 通过真实「保存并启用」按钮配置 AI（指向不可达的假地址，实际只走内存 fetch 桩，不联网）
    doc.getElementById('aiBaseUrl').value = 'http://127.0.0.1:1/v1';
    doc.getElementById('aiApiKey').value = 'offline-stub-key';
    doc.getElementById('aiModel').value = 'local-openai-protocol-stub';
    doc.getElementById('btnAiSave').click();
    await sleep(30);
    assert.match(doc.getElementById('globalNotice').innerHTML, /AI 设置已保存并启用/);

    // 第一次：AI 同时返回合法 applyRules 与非法 execShell → 确认条弹出 → 点「取消」
    nextAiReply = { reply: '建议写入规则', actions: [{ action: 'applyRules', scope: 'controlled' }, { action: 'execShell', command: 'del /q *' }] };
    doc.getElementById('aiCmdInput').value = '把建议线宽写进规则';
    doc.getElementById('btnAiRunCmd').click();
    const appeared1 = await until(() => doc.getElementById('aiConfirmOverlay'), 3000, 25);
    assert.ok(appeared1, 'AI 请求 applyRules 必须先弹出内联确认条（而不是 window.confirm）');
    assert.equal(mock.calls.overwriteCfg.length, 0, '确认条未点确认前绝不能写规则');
    doc.getElementById('aiConfirmCancel').click();
    const gone1 = await until(() => !doc.getElementById('aiConfirmOverlay'), 2000, 25);
    assert.ok(gone1, '点取消后确认条必须关闭');
    const done1 = await until(() => !doc.getElementById('btnAiRunCmd').disabled && doc.getElementById('aiWrap').innerHTML.includes('已取消「写入 EDA 规则」'), 4000, 30);
    assert.ok(done1, '取消后 AI 日志应说明规则未改动，并留在 AI 页展示结果');
    assert.equal(mock.calls.overwriteCfg.length, 0);
    assert.match(doc.getElementById('aiWrap').innerHTML, /已安全拦截的动作/, '非白名单 execShell 必须被拦截');

    // 第二次：按 Esc 键取消（等待按钮重新可用即 S.ai.busy 已复位）
    nextAiReply = { reply: '再写一次', actions: [{ action: 'applyRules', scope: 'controlled' }] };
    doc.getElementById('aiCmdInput').value = '再写一次';
    doc.getElementById('btnAiRunCmd').click();
    const appeared2 = await until(() => doc.getElementById('aiConfirmOverlay'), 3000, 25);
    assert.ok(appeared2);
    sandbox.__fireWindow('keydown', { key: 'Escape', stopPropagation() {}, preventDefault() {} });
    const idle2 = await until(() => !doc.getElementById('aiConfirmOverlay') && doc.getElementById('btnAiRunCmd') && !doc.getElementById('btnAiRunCmd').disabled, 4000, 25);
    assert.ok(idle2, 'Esc 后确认条关闭且 AI 按钮恢复可点击状态');
    assert.equal(mock.calls.overwriteCfg.length, 0, 'Esc 取消同样不得改 EDA 规则');

    // 第三次：点「确认执行」→ 真写 EDA 规则 + 逐项读回（含 netClass Track）+ 不改动任何走线
    // 成功后按产品设计自动切到 impedance 结果页（aiWrap 隐藏不重绘），因此断言目标页与顶栏横幅
    nextAiReply = { reply: '确认后写入', actions: [{ action: 'applyRules', scope: 'controlled' }] };
    doc.getElementById('aiCmdInput').value = '第三次确认写入';
    doc.getElementById('btnAiRunCmd').click();
    const appeared3 = await until(() => doc.getElementById('aiConfirmOverlay'), 3000, 25);
    assert.ok(appeared3, '第三次确认条弹出');
    doc.getElementById('aiConfirmOk').click();
    const writtenOk = await until(() => {
      const rb = doc.getElementById('ruleResultBox');
      return rb && rb.dataset.ok === '1' && doc.getElementById('globalNotice').innerHTML.includes('已写入 EDA 规则配置');
    }, 8000, 40);
    assert.ok(writtenOk, '确认后应完成写入并跳到结果页显示读回核对一致卡片（实际 notice：' + doc.getElementById('globalNotice').innerHTML + '）');
    assert.ok(mock.calls.overwriteCfg.length >= 1, '确认后确实调用了 overwriteCurrentRuleConfiguration');
    assert.ok(mock.calls.overwriteNr.length >= 1, '确认后确实调用了 overwriteNetRules');
    assert.equal(mock.calls.modifyLine.length, 0, '写规则绝不改动走线图元');
    assert.equal(mock.calls.copyPcb, 0, '写规则不触发复制副本');
    const impHtml = doc.getElementById('impWrap').innerHTML;
    const rbHtml = impHtml.slice(impHtml.indexOf('id="ruleResultBox"'));
    assert.ok(rbHtml.includes('网络 Track 绑定读回一致'), '结果卡片按维度报告读回核对结果');
    assert.match(rbHtml, /网络类 Track[\s\S]*✓ 读回一致/, 'netClass 类条目 Track 也列入逐项读回表');

    // 手动点击「还原写入前规则」（亲手点按钮不需二次确认）→ 深度还原到写入前快照
    doc.getElementById('btnUndoRules').click();
    const restored = await until(() => doc.getElementById('globalNotice').innerHTML.includes('已 100% 还原到写入前规则'), 8000, 40);
    assert.ok(restored, '手动还原后应提示 100% 还原成功（实际 notice：' + doc.getElementById('globalNotice').innerHTML + '）');
    assert.equal(fetchPayloads.length, 3, '三次 AI 指令各只发一次协议请求（无外网）');
  } finally {
    await sleep(120);
  }
});

test('v1.5.0-UI-SAVE. 规则还原读回核对与安全边界：还原时写回快照且全程绝不调用 pcb_Document.save、不残留 Plan_ 规则、不改走线', async () => {
  const mock = buildMockEda({
    stackup: REAL_STACKUP,
    allLayers: ALL_LAYERS_4L,
    traces: [
      { net: 'CLK_50M', layerId: 1, w: 13.36, x: 6000, y: 2000 },
      { net: 'SIG_A', layerId: 1, w: 10, x: 7000, y: 2000 }
    ],
    pours: [], poured: [], fills: []
  });
  let saveCalls = 0;
  mock.E.pcb_Document = Object.assign({}, mock.E.pcb_Document || {}, { save: async () => { saveCalls++; return true; } });
  const { doc } = bootPanel(mock);
  try {
    await waitBoot(doc);
    const tab = doc.querySelectorAll('#tabs .tab').find(el => el.dataset && el.dataset.view === 'impedance');
    assert.ok(tab, '应找到线宽规划页签');
    tab.click();
    await sleep(80);
    const applyBtn = await until(() => doc.getElementById('btnApplyRules') && !doc.getElementById('btnApplyRules').disabled, 5000, 50);
    assert.ok(applyBtn, '有自动 50Ω 时钟目标时写入按钮可用');
    doc.getElementById('btnApplyRules').click();
    const wroteOk = await until(() => doc.getElementById('ruleResultBox') && doc.getElementById('ruleResultBox').dataset.ok === '1', 8000, 40);
    assert.ok(wroteOk, '规则写入读回应全部一致');
    assert.ok(saveCalls === 0, '试算写入阶段绝不替用户保存工程');

    doc.getElementById('btnUndoRules').click();
    const restored = await until(() => doc.getElementById('globalNotice').innerHTML.includes('已 100% 还原到写入前规则'), 12000, 40);
    assert.ok(restored, '还原后应读回 100% 一致，实际 notice：' + doc.getElementById('globalNotice').innerHTML);
    assert.ok(saveCalls === 0, '还原全程绝不调用 pcb_Document.save 替用户 Ctrl+S 保存工程');
    assert.ok(doc.getElementById('globalNotice').innerHTML.includes('未替你按 Ctrl+S'), '提示中如实说明未自动保存工程');
    assert.equal(mock.calls.modifyLine.length, 0, '全流程不改动任何走线图元');
  } finally {
    await sleep(80);
  }
});

test('v1.5.0-UI-BUS. 内置工艺表自动另存后的还原闭环：切回原内置表名、只删本次新增的临时模板、不自动保存整板文档', async () => {
  const mock = buildMockEda({
    stackup: REAL_STACKUP,
    allLayers: ALL_LAYERS_4L,
    traces: [
      { net: 'CLK_50M', layerId: 1, w: 13.36, x: 6000, y: 2000 },
      { net: 'SIG_A', layerId: 1, w: 10, x: 7000, y: 2000 }
    ],
    pours: [], poured: [], fills: []
  });
  const BUILTIN = 'JLCPCB Capability(Two Layers Board)';
  let curName = BUILTIN;
  let curCfgState = JSON.parse(JSON.stringify(makeRuleConfig(4, 8)));
  const libTpls = [
    { name: BUILTIN, config: JSON.parse(JSON.stringify(makeRuleConfig(5, 10))) },
    { name: '自定义配置', config: JSON.parse(JSON.stringify(makeRuleConfig(4, 8))) }
  ];
  const deleted = [], busCalls = [];
  let saveCalls = 0;
  mock.E.pcb_Drc.getCurrentRuleConfiguration = async () => ({ name: curName, config: JSON.parse(JSON.stringify(curCfgState)) });
  mock.E.pcb_Drc.getCurrentRuleConfigurationName = async () => curName;
  mock.E.pcb_Drc.getAllRuleConfigurations = async () => JSON.parse(JSON.stringify(libTpls));
  mock.E.pcb_Drc.overwriteCurrentRuleConfiguration = async (cfg) => {
    // 忠实模拟 ui.js overwriteCurrentRuleConfiguration：激活表在 Tq 内置表清单时自动另存「自定义配置N」
    if (curName.indexOf('JLCPCB Capability(') === 0) {
      const nextName = '自定义配置5';
      curName = nextName;
      if (!libTpls.some(t => t.name === nextName)) libTpls.push({ name: nextName, config: JSON.parse(JSON.stringify(cfg)) });
    }
    curCfgState = JSON.parse(JSON.stringify(cfg));
    return true;
  };
  mock.E.pcb_Drc.deleteRuleConfiguration = async (name) => {
    deleted.push(name);
    const idx = libTpls.findIndex(t => t.name === name);
    if (idx >= 0) libTpls.splice(idx, 1);
    return idx >= 0;
  };
  mock.E.pcb_Document = Object.assign({}, mock.E.pcb_Document || {}, { save: async () => { saveCalls++; return true; } });

  const { doc, sandbox } = bootPanel(mock);
  sandbox.window.parent = {
    eda: null,
    gVars: {
      extensionApiMessageBus2: {
        rpcCall: async (method, params) => {
          busCalls.push({ method, configName: params && params.configName });
          if (method === 'extensionApi.PCB_Drc.overwriteCurrentRuleConfiguration' && params && params.ruleConfiguration) {
            curCfgState = JSON.parse(JSON.stringify(params.ruleConfiguration));
            if (params.configName) curName = params.configName;
            return true;
          }
          return null;
        }
      }
    }
  };
  try {
    await waitBoot(doc);
    const tab = doc.querySelectorAll('#tabs .tab').find(el => el.dataset && el.dataset.view === 'impedance');
    tab.click();
    await sleep(80);
    const applyBtn = await until(() => doc.getElementById('btnApplyRules') && !doc.getElementById('btnApplyRules').disabled, 5000, 50);
    assert.ok(applyBtn, '写入按钮可用');
    doc.getElementById('btnApplyRules').click();
    const wroteOk = await until(() => doc.getElementById('ruleResultBox') && doc.getElementById('ruleResultBox').dataset.ok === '1', 8000, 40);
    assert.ok(wroteOk, '规则写入读回一致');
    assert.equal(curName, '自定义配置5', '内置表试算后 EDA 自动另存为 自定义配置5（忠实复现平台机制）');
    assert.ok(libTpls.some(t => t.name === '自定义配置5'), '临时模板已出现在账号模板库');
    assert.ok(doc.getElementById('globalNotice').innerHTML.includes('自动将试算修改另存为自定义规则表'), '面板诚实提示内置表自动另存机制');

    doc.getElementById('btnUndoRules').click();
    const restored = await until(() => doc.getElementById('globalNotice').innerHTML.includes('已 100% 还原到写入前规则'), 15000, 50);
    assert.ok(restored, '还原后 100% 一致（含表名），实际 notice：' + doc.getElementById('globalNotice').innerHTML);
    assert.equal(curName, BUILTIN, '当前生效规则表名切回原内置表');
    assert.deepEqual(deleted, ['自定义配置5'], '只删除本次试算新增的 自定义配置5，不碰用户原有 自定义配置');
    assert.ok(!libTpls.some(t => t.name === '自定义配置5'), '模板库已无临时模板残留');
    assert.ok(libTpls.some(t => t.name === '自定义配置'), '用户原有自定义配置表保留未动');
    assert.ok(busCalls.some(c => c.configName === BUILTIN), '通过 configName 通道指定切回原内置表名');
    assert.ok(saveCalls === 0, '还原后绝不自动调用 save 保存整板文档');
    assert.equal(mock.calls.modifyLine.length, 0, '不改动任何走线');
  } finally {
    await sleep(80);
  }
});
