/* v1.3.0 新功能单测：2/4/6 层横向对比、EDA 规则生成纯函数、可选 AI 增强（意图校验与接口错误分类）。
 * core.js 与 ai.js 均通过 vm 加载线上同一份源码，所有网络测试均使用注入的 mock fetch，不访问外网。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { getPlanCore } from '../src/plan/load-core.js';

const C = getPlanCore();

function loadAi() {
  const code = fs.readFileSync(new URL('../extension/iframe/ai.js', import.meta.url), 'utf8');
  const sandbox = {
    window: {}, console, JSON, Math, Number, String, Object, Array, Boolean, RegExp, isFinite, Promise,
    AbortController, setTimeout, clearTimeout, fetch: null
  };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: 'ai.js' });
  return sandbox.window.LcedaPlanAI;
}

const AI = loadAi();

const PROC = C.mergeProcess(C.DEFAULT_PROCESS, {});

test('v1.3.0-1. 2/4/6 层横向对比：包含 2/4/6 代表行，默认 50/90Ω 1.6mm 给出「4 层够用」结论', () => {
  const cmp = C.compareStackupOptions({ targetSingleZ0: 50, targetDiffZ0: 90, process: PROC, boardMm: 1.6, copperOz: 1 });
  const layerSet = [...new Set(cmp.rows.map((r) => r.layers))].sort();
  assert.deepEqual(Array.from(layerSet), [2, 4, 6]);
  assert.ok(cmp.bestByLayers[4] && cmp.bestByLayers[4].status === 'OK');
  assert.equal(cmp.recommendation.suggestedLayers, 4);
  assert.ok(cmp.recommendation.summary.includes('4 层'));
  assert.ok(cmp.rows.some((r) => r.layers === 2 && r.singleMm > 1), '2 层 1.6mm 下 50Ω 线宽应明显偏宽');
});

test('v1.3.0-2. planRuleGeneration：按线宽合并 Track 规则、差分生成 w/s 规则、min≤default≤max', () => {
  const groups = [
    { net: 'CLK1', kind: 'single', target: 50, suggestMm: 0.2512 },
    { net: 'CLK2', kind: 'single', target: 50, suggestMm: 0.2513 },
    { net: 'USB_DP', kind: 'diff', targetDiff: 90, suggestMm: 0.2, diffBest: { wMm: 0.1988, sMm: 0.1524, feasible: true, status: 'OK' } },
    { net: 'USB_DM', kind: 'diff', targetDiff: 90, suggestMm: 0.2, diffBest: { wMm: 0.1988, sMm: 0.1524, feasible: true, status: 'OK' } }
  ];
  const plan = C.planRuleGeneration(groups, C.mergeProcess(PROC, { impedanceTolerance: 0.1 }));
  // 0.251 与 0.199 两种线宽 -> 2 条 Track 规则（0.251 合并了 CLK1/CLK2）
  assert.equal(plan.tracks.length, 2, '0.2512 与 0.2513 四舍五入到 0.001 后合并为同一条 Track 规则');
  assert.equal(plan.diffs.length, 1);
  assert.equal(plan.diffs[0].sDefMm, 0.1524);
  assert.equal(plan.netToTrack.USB_DP, plan.netToTrack.USB_DM, '差分正负网络绑定到同一条线宽规则');
  plan.tracks.forEach((t) => {
    assert.ok(t.minMm <= t.defMm && t.defMm <= t.maxMm);
  });
  assert.ok(plan.diffs[0].sMinMm <= plan.diffs[0].sDefMm);
});

function mockCurrentConfig(unit) {
  const trackForm = unit === 'mil'
    ? { status: 1, data: { '1': { minValue: 5, defaultValue: 8, maxValue: 100 }, '2': { minValue: 5, defaultValue: 8, maxValue: 100 } } }
    : { status: 1, data: { '1': { minValue: 0.127, defaultValue: 0.254, maxValue: 2.54 }, '2': { minValue: 0.127, defaultValue: 0.254, maxValue: 2.54 } } };
  return {
    Spacing: { keep: { isSetDefault: true, unit: unit, table: [[0.2]] } },
    Physics: {
      Track: {
        copperThickness1oz: { editName: 'copperThickness1oz', unit, isSetDefault: true, form: JSON.parse(JSON.stringify(trackForm)) },
        copperThickness2oz: { editName: 'copperThickness2oz', unit, isSetDefault: false, form: JSON.parse(JSON.stringify(trackForm)) }
      },
      'Differential Pair': {
        differentialPair: {
          editName: 'differentialPair', unit, isSetDefault: true,
          form: {
            strokeWidthTables: { status: 1, data: { '1': { minValue: 5, defaultValue: 8, maxValue: 100 } } },
            diffPairSpacingTables: { status: 1, data: { '1': { minValue: 4, defaultValue: 4, maxValue: null } } },
            toleranceUnit: unit, differentailPairLenTolerMax: 10
          }
        }
      }
    }
  };
}

test('v1.3.0-3. buildEdaRulePayload：保持唯一默认规则、支持 mil/mm 单位换算、绑定 sub 内网络并统计缺失网络', () => {
  for (const unit of ['mil', 'mm']) {
    const cfg = mockCurrentConfig(unit);
    const plan = {
      tracks: [{ key: 'Plan_W_0p2mm', wMm: 0.2, minMm: 0.18, defMm: 0.2, maxMm: 0.22, nets: ['USB_DP', 'USB_DM'] }],
      diffs: [{ key: 'Plan_Diff_90R_0p2', zDiff: 90, wMm: 0.2, wMinMm: 0.18, wDefMm: 0.2, wMaxMm: 0.22, sMm: 0.15, sMinMm: 0.135, sDefMm: 0.15, nets: ['USB_DP', 'USB_DM'] }],
      netToTrack: { USB_DP: 'Plan_W_0p2mm', USB_DM: 'Plan_W_0p2mm', GHOST: 'Plan_W_0p2mm' }
    };
    const nr = [
      { type: 'net', name: 'GND', Track: 'default' },
      { type: 'netClass', name: 'USB_CLS', Track: 'default', sub: [{ type: 'net', name: 'USB_DP', Track: 'default' }, { type: 'net', name: 'USB_DM', Track: 'default' }] }
    ];
    const payload = C.buildEdaRulePayload(cfg, nr, plan, { updateDefaultDiff: true });
    // 原默认规则完全未动
    assert.equal(payload.config.Physics.Track.copperThickness1oz.isSetDefault, true);
    assert.equal(payload.config.Physics.Track.copperThickness1oz.form.data['1'].defaultValue, unit === 'mil' ? 8 : 0.254);
    // 新增 Track 规则非默认、单位正确
    const nt = payload.config.Physics.Track.Plan_W_0p2mm;
    assert.equal(nt.isSetDefault, false);
    assert.equal(nt.unit, unit);
    const expDef = unit === 'mil' ? Math.round((0.2 / 0.0254) * 10000) / 10000 : 0.2;
    assert.ok(Math.abs(nt.form.data['1'].defaultValue - expDef) < 1e-6);
    // 唯一默认规则计数不变
    const defs = Object.values(payload.config.Physics.Track).filter((x) => x.isSetDefault).length;
    assert.equal(defs, 1);
    // netClass sub 绑定与 non-target 保留
    assert.equal(payload.netRules[1].sub[0].Track, 'Plan_W_0p2mm');
    assert.equal(payload.netRules[0].Track, 'default');
    assert.deepEqual(Array.from(payload.missingNets), ['GHOST']);
    // 勾选 updateDefaultDiff 后默认差分规则被更新且 isSetDefault 仍为 true
    assert.equal(payload.updatedDefaultDiffKey, 'differentialPair');
    assert.equal(payload.config.Physics['Differential Pair'].differentialPair.isSetDefault, true);
    assert.ok(Math.abs(payload.config.Physics['Differential Pair'].differentialPair.form.diffPairSpacingTables.data['1'].defaultValue - (unit === 'mil' ? Math.round((0.15 / 0.0254) * 10000) / 10000 : 0.15)) < 1e-6);
  }
});

test('v1.3.0-4. AI 设置存取与 Key 启停：未填 Key 时 enabled=false，不依赖网络', () => {
  const mem = {};
  const storage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
  let s = AI.loadSettings(storage);
  assert.equal(s.enabled, false);
  s = AI.saveSettings(storage, { baseUrl: 'https://api.deepseek.com/v1/', apiKey: '  sk-test123  ', model: ' deepseek-chat ' });
  assert.equal(s.enabled, true);
  assert.equal(s.apiKey, 'sk-test123');
  assert.equal(AI.loadSettings(storage).apiKey, 'sk-test123');
  assert.equal(AI.chatUrl(s.baseUrl), 'https://api.deepseek.com/v1/chat/completions');
  s = AI.clearSettings(storage);
  assert.equal(s.enabled, false);
  assert.equal(AI.loadSettings(storage).apiKey, '');
});

test('v1.3.0-5. AI 动作白名单校验：网络模糊匹配、拦截未知动作与越界参数', () => {
  const ctx = { nets: ['USB_DP', 'USB_DM', 'OSCL2', 'GND', 'VCC3V3'] };
  const v = AI.validateActions([
    { action: 'setNetTarget', net: 'USB', kind: 'diff', value: 90 },
    { action: 'setNetTarget', net: 'oscl2', kind: 'single', value: 50 },
    { action: 'setNetTarget', net: 'NO_SUCH_NET', kind: 'single', value: 50 },
    { action: 'setNetTarget', net: 'GND', kind: 'single', value: 9999 },
    { action: 'execShell', cmd: 'rm -rf /' },
    { action: 'setProcess', minTraceMm: 0.15 }
  ], ctx);
  assert.equal(v.valid.length, 3);
  assert.equal(v.valid[0].nets.join(','), 'USB_DP,USB_DM');
  assert.equal(v.valid[1].nets[0], 'OSCL2');
  assert.equal(v.rejected.length, 3);
});

test('v1.3.0-6. extractJson：兼容 Markdown 代码块包裹与纯 JSON，非法返回 null', () => {
  assert.equal(AI.extractJson('```json\n{"actions":[],"reply":"好的"}\n```').reply, '好的');
  assert.equal(AI.extractJson('说明文字 {"actions":[],"reply":"hi"} 尾巴').reply, 'hi');
  assert.equal(AI.extractJson('不是 JSON'), null);
});

test('v1.3.0-7. chatCompletion：401 中文报错、400 response_format 自动降级重试、正常解析', async () => {
  const settings = { baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk-x', model: 'deepseek-chat' };
  // 401
  await assert.rejects(
    AI.chatCompletion(settings, [{ role: 'user', content: 'hi' }], {
      fetchImpl: async () => ({ ok: false, status: 401, text: async () => '{"error":{"message":"invalid key"}}' })
    }),
    /401/
  );
  // 400 response_format -> 自动重试不带 response_format -> 成功
  let calls = 0;
  const content = await AI.chatCompletion(settings, [{ role: 'user', content: 'hi' }], {
    jsonMode: true,
    fetchImpl: async (url, init) => {
      calls++;
      assert.equal(url, 'https://api.deepseek.com/v1/chat/completions');
      assert.equal(init.headers.Authorization, 'Bearer sk-x');
      const body = JSON.parse(init.body);
      if (body.response_format) {
        return { ok: false, status: 400, text: async () => 'unsupported response_format json_object' };
      }
      assert.equal(body.response_format, undefined);
      return { ok: true, json: async () => ({ choices: [{ message: { content: '{"actions":[],"reply":"完成"}' } }] }) };
    }
  });
  assert.equal(calls, 2);
  assert.equal(JSON.parse(content).reply, '完成');

  // 补充 A：思考链耗尽 max_tokens（content 为空 + finish_reason=length + reasoning 非空）自动提升 max_tokens 重试一次
  let callsA = 0, firstMax = 0, secondMax = 0;
  const contentA = await AI.chatCompletion(settings, [{ role: 'user', content: 'hi' }], {
    jsonMode: true, maxTokens: 16,
    fetchImpl: async (url, init) => {
      callsA++;
      const b = JSON.parse(init.body);
      if (callsA === 1) {
        firstMax = b.max_tokens;
        return { ok: true, json: async () => ({ choices: [{ finish_reason: 'length', message: { role: 'assistant', content: '', reasoning: '分析中'.repeat(600) } }] }) };
      }
      secondMax = b.max_tokens;
      assert.ok(b.response_format && b.response_format.type === 'json_object');
      return { ok: true, json: async () => ({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: '{"actions":[],"reply":"思考重试成功"}' } }] }) };
    }
  });
  assert.equal(callsA, 2);
  assert.equal(firstMax, 16);
  assert.ok(secondMax >= 4096);
  assert.equal(JSON.parse(contentA).reply, '思考重试成功');

  // 补充 B：正常非空 content 绝不触发多余重试；补充 C：finish_reason=stop 且无 reasoning 的空内容直接按原口径报错且只调 1 次
  let callsB = 0;
  await AI.chatCompletion(settings, [{ role: 'user', content: 'hi' }], {
    maxTokens: 1200,
    fetchImpl: async () => { callsB++; return { ok: true, json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: '正常' } }] }) }; }
  });
  assert.equal(callsB, 1);
  let callsC = 0;
  await assert.rejects(
    AI.chatCompletion(settings, [{ role: 'user', content: 'hi' }], {
      fetchImpl: async () => { callsC++; return { ok: true, json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: '' } }] }) }; }
    }),
    /模型返回内容为空/
  );
  assert.equal(callsC, 1);
});
