/* 叠层与阻抗规划助手 · 可选 AI 增强模块
 * 原则：大模型只做「意图解析」与「报告文字解读」，绝不计算线宽/阻抗；
 * 所有数值计算、副本写线宽、规则生成均由本地 core.js / app.js 完成。
 * 不填 API Key 时本模块不发起任何请求，工具全部本地功能完整可用。
 */
(function (root) {
  'use strict';

  var STORAGE_KEY = 'lceda-plan-ai-settings-v1';
  var PRESETS = {
    deepseek: { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
    openai: { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
    kimi: { label: 'Kimi 月之暗面', baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k' },
    qwen: { label: '通义千问', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' }
  };

  function normStr(v) { return typeof v === 'string' ? v.trim() : ''; }

  function loadSettings(storage) {
    var def = { baseUrl: PRESETS.deepseek.baseUrl, model: PRESETS.deepseek.model, apiKey: '', enabled: false };
    try {
      var raw = storage && storage.getItem(STORAGE_KEY);
      if (!raw) return def;
      var o = JSON.parse(raw);
      if (!o || typeof o !== 'object') return def;
      var baseUrl = normStr(o.baseUrl) || def.baseUrl;
      var model = normStr(o.model) || def.model;
      var apiKey = normStr(o.apiKey);
      return { baseUrl: baseUrl, model: model, apiKey: apiKey, enabled: !!(apiKey && baseUrl && model) };
    } catch (e) {
      return def;
    }
  }

  function saveSettings(storage, cfg) {
    var o = {
      baseUrl: normStr(cfg && cfg.baseUrl) || PRESETS.deepseek.baseUrl,
      model: normStr(cfg && cfg.model) || PRESETS.deepseek.model,
      apiKey: normStr(cfg && cfg.apiKey)
    };
    storage.setItem(STORAGE_KEY, JSON.stringify(o));
    return { baseUrl: o.baseUrl, model: o.model, apiKey: o.apiKey, enabled: !!(o.apiKey && o.baseUrl && o.model) };
  }

  function clearSettings(storage) {
    try { storage.removeItem(STORAGE_KEY); } catch (e) {}
    return loadSettings(storage);
  }

  function chatUrl(baseUrl) {
    var b = normStr(baseUrl).replace(/\/+$/, '');
    if (!b) return '';
    if (/\/chat\/completions$/i.test(b)) return b;
    return b + '/chat/completions';
  }

  function classifyHttpError(status, bodyText) {
    var detail = '';
    try {
      var j = JSON.parse(bodyText);
      detail = (j && j.error && (j.error.message || j.error.msg)) || j.message || '';
    } catch (e) {
      detail = String(bodyText || '').slice(0, 120);
    }
    if (status === 401) return 'API Key 无效或未授权（HTTP 401）' + (detail ? '：' + detail : '，请检查 Key 是否正确、无多余空格。');
    if (status === 403) return '接口拒绝访问（HTTP 403）' + (detail ? '：' + detail : '，可能是模型未开通权限或跨域受限。');
    if (status === 404) return '接口路径不存在（HTTP 404）：请检查 Base URL 是否应以 /v1 结尾（例如 https://api.deepseek.com/v1）。' + (detail ? '（' + detail + '）' : '');
    if (status === 429) return '触发限流或额度不足（HTTP 429）' + (detail ? '：' + detail : '，请检查账户余额或稍后重试。');
    if (status >= 500) return '模型服务端异常（HTTP ' + status + '），请稍后重试。' + (detail ? '（' + detail + '）' : '');
    return '请求失败（HTTP ' + status + '）' + (detail ? '：' + detail : '');
  }

  async function chatCompletion(settings, messages, opts) {
    opts = opts || {};
    if (!settings || !settings.apiKey) throw new Error('未配置 API Key（当前为纯本地模式，无需大模型也可使用全部规划功能）。');
    var url = chatUrl(settings.baseUrl);
    var doFetch = opts.fetchImpl || (typeof fetch !== 'undefined' ? fetch : null);
    if (!doFetch) throw new Error('当前环境不支持 fetch。');

    var timeoutMs = opts.timeoutMs || 60000;
    var useJsonMode = opts.jsonMode !== false;
    var curMaxTokens = opts.maxTokens;
    var triedJsonFallback = false;
    var triedTokenBump = false;
    // 两种独立的单次重试：① 服务端不支持 response_format 时去掉该字段重试；② 思考链模型（如 Qwen3）
    // 把 reasoning 与 content 共享 max_tokens 配额导致 content 为空且 finish_reason=length 时，提升 max_tokens 重试一次。
    // 全程只使用 OpenAI 标准字段（messages / temperature / max_tokens / response_format），不发送任何厂商私有参数。
    for (var attempt = 0; attempt < 4; attempt++) {
      var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var tm = ctrl ? setTimeout(function () { ctrl.abort(); }, timeoutMs) : null;
      var res;
      try {
        var body = { model: settings.model, messages: messages, temperature: opts.temperature != null ? opts.temperature : 0.2, stream: false };
        if (curMaxTokens) body.max_tokens = curMaxTokens;
        if (useJsonMode) body.response_format = { type: 'json_object' };
        res = await doFetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + settings.apiKey },
          body: JSON.stringify(body),
          signal: ctrl ? ctrl.signal : undefined
        });
      } catch (e) {
        if (e && (e.name === 'AbortError' || /aborted/i.test(String(e.message || '')))) {
          throw new Error('请求超时（超过 ' + Math.round(timeoutMs / 1000) + ' 秒未响应），请检查网络或更换模型/Base URL。');
        }
        throw new Error('网络请求失败（' + (e && e.message ? e.message : String(e)) + '）：请检查 ①本机网络 ②Base URL 是否允许跨域调用 ③如被 EDA 拦截，请在扩展管理器勾选「外部交互」权限。');
      } finally {
        if (tm) clearTimeout(tm);
      }

      if (!res.ok) {
        var txt = '';
        try { txt = await res.text(); } catch (e) {}
        if (res.status === 400 && useJsonMode && !triedJsonFallback && /response_format|json_object/i.test(txt)) {
          triedJsonFallback = true;
          useJsonMode = false;
          continue;
        }
        throw new Error(classifyHttpError(res.status, txt));
      }
      var data = null;
      try { data = await res.json(); } catch (e) { throw new Error('模型返回的不是合法 JSON，请确认 Base URL 为 OpenAI 兼容接口。'); }
      var choice = (data && data.choices && data.choices[0]) || {};
      var msg = choice.message || {};
      var content = msg.content;
      if (typeof content === 'string' && content.trim()) return content;
      var reasoningLen = String(msg.reasoning || msg.reasoning_content || '').length;
      var needMoreTokens = choice.finish_reason === 'length' || reasoningLen > 0;
      if (!triedTokenBump && needMoreTokens && (!curMaxTokens || Number(curMaxTokens) < 16384)) {
        triedTokenBump = true;
        curMaxTokens = Math.max(4096, Math.ceil((Number(curMaxTokens) || 1200) * 4));
        continue;
      }
      throw new Error('模型返回内容为空，请重试或更换模型。');
    }
    throw new Error('模型返回内容为空，请重试或更换模型。');
  }

  function extractJson(text) {
    if (!text || typeof text !== 'string') return null;
    var s = text.trim();
    var fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence && fence[1]) {
      try { return JSON.parse(fence[1].trim()); } catch (e) {}
    }
    try { return JSON.parse(s); } catch (e) {}
    var i = s.indexOf('{'), j = s.lastIndexOf('}');
    if (i >= 0 && j > i) {
      try { return JSON.parse(s.slice(i, j + 1)); } catch (e) {}
    }
    return null;
  }

  function resolveNets(nameOrList, allNets) {
    var qs = Array.isArray(nameOrList) ? nameOrList : [nameOrList];
    var names = Array.isArray(allNets) ? allNets : [];
    var matched = [], missing = [];
    qs.forEach(function (q0) {
      var q = String(q0 == null ? '' : q0).trim();
      if (!q) return;
      q = q.replace(/\*/g, '').trim();
      var exact = names.filter(function (n) { return n === q; });
      if (!exact.length) exact = names.filter(function (n) { return String(n).toLowerCase() === q.toLowerCase(); });
      if (exact.length) {
        exact.forEach(function (n) { if (matched.indexOf(n) < 0) matched.push(n); });
        return;
      }
      var part = names.filter(function (n) { return String(n).toLowerCase().indexOf(q.toLowerCase()) >= 0; }).slice(0, 12);
      if (part.length) part.forEach(function (n) { if (matched.indexOf(n) < 0) matched.push(n); });
      else missing.push(String(q0));
    });
    return { matched: matched, missing: missing };
  }

  function isNum(v) { return v != null && v !== '' && isFinite(Number(v)); }

  function validateActions(input, ctx) {
    ctx = ctx || {};
    var raw = Array.isArray(input) ? input : (input && Array.isArray(input.actions) ? input.actions : []);
    var valid = [], rejected = [];
    raw.slice(0, 20).forEach(function (a) {
      if (!a || typeof a !== 'object' || typeof a.action !== 'string') {
        rejected.push({ action: String(a), reason: '不是有效的动作对象' });
        return;
      }
      var k = a.action;
      if (k === 'setNetTarget') {
        var kind = a.kind === 'diff' || a.kind === 'none' || a.kind === 'single' ? a.kind : 'single';
        var r = resolveNets(a.nets || a.net, ctx.nets);
        if (!r.matched.length) {
          rejected.push({ action: k, reason: '未在工程网络中找到「' + r.missing.join('、') + '」' });
          return;
        }
        var val = Number(a.value);
        if (kind !== 'none') {
          if (!isNum(a.value)) { rejected.push({ action: k, reason: '缺少阻抗数值' }); return; }
          if (kind === 'single' && (val < 20 || val > 150)) { rejected.push({ action: k, reason: '单端目标阻抗 ' + val + 'Ω 超出 20~150Ω 范围' }); return; }
          if (kind === 'diff' && (val < 50 || val > 200)) { rejected.push({ action: k, reason: '差分目标阻抗 ' + val + 'Ω 超出 50~200Ω 范围' }); return; }
        }
        valid.push({ action: 'setNetTarget', nets: r.matched, missing: r.missing, kind: kind, value: kind === 'none' ? null : val });
      } else if (k === 'setProcess') {
        var out = { action: 'setProcess' }, cnt = 0;
        if (isNum(a.minTraceMm) && Number(a.minTraceMm) >= 0.03 && Number(a.minTraceMm) <= 1) { out.minTraceMm = Number(a.minTraceMm); cnt++; }
        if (isNum(a.standardTraceMm) && Number(a.standardTraceMm) >= 0.05 && Number(a.standardTraceMm) <= 2) { out.standardTraceMm = Number(a.standardTraceMm); cnt++; }
        if (isNum(a.impedanceTolerancePct) && Number(a.impedanceTolerancePct) >= 1 && Number(a.impedanceTolerancePct) <= 50) { out.impedanceTolerancePct = Number(a.impedanceTolerancePct); cnt++; }
        if (!cnt) rejected.push({ action: k, reason: '没有合法工艺字段（minTraceMm 0.03~1 / standardTraceMm 0.05~2 / impedanceTolerancePct 1~50）' });
        else valid.push(out);
      } else if (k === 'setProcessPreset') {
        var p = String(a.preset || 'reset');
        if (p === 'default') p = 'reset';
        if (['reset', 'strict6', 'strict15', 'relax4'].indexOf(p) < 0) rejected.push({ action: k, reason: '不支持的工艺预设 ' + p });
        else valid.push({ action: 'setProcessPreset', preset: p });
      } else if (k === 'planStackup') {
        var o = { action: 'planStackup' };
        if (a.layers != null) {
          var l = Number(a.layers);
          if ([2, 4, 6].indexOf(l) < 0) { rejected.push({ action: k, reason: '目标层数只支持 2 / 4 / 6，收到 ' + a.layers }); return; }
          o.layers = l;
        }
        if (isNum(a.targetSingleZ0)) o.targetSingleZ0 = Math.min(150, Math.max(20, Number(a.targetSingleZ0)));
        if (isNum(a.targetDiffZ0)) o.targetDiffZ0 = Math.min(200, Math.max(50, Number(a.targetDiffZ0)));
        if (isNum(a.boardMm) && [1.0, 1.2, 1.6, 2.0].indexOf(Number(a.boardMm)) >= 0) o.boardMm = Number(a.boardMm);
        valid.push(o);
      } else if (k === 'switchView') {
        var v = String(a.view || '');
        if (['plan', 'impedance', 'process', 'audit', 'report', 'ai'].indexOf(v) < 0) rejected.push({ action: k, reason: '未知页签 ' + v });
        else valid.push({ action: 'switchView', view: v });
      } else if (k === 'applyWidthsToCopy') {
        var sc = a.scope || 'controlled';
        if (['controlled', 'all', 'selected'].indexOf(sc) < 0) sc = 'controlled';
        valid.push({ action: 'applyWidthsToCopy', scope: sc });
      } else if (k === 'applyRules') {
        valid.push({ action: 'applyRules', scope: a.scope === 'selected' ? 'selected' : 'controlled' });
      } else if (k === 'restoreRules') {
        valid.push({ action: 'restoreRules' });
      } else {
        rejected.push({ action: k, reason: '不在允许的动作白名单内' });
      }
    });
    return { valid: valid, rejected: rejected };
  }

  function buildCommandPrompt(userText, ctx) {
    ctx = ctx || {};
    var nets = (ctx.nets || []).slice(0, 120);
    var sys = [
      '你是「嘉立创EDA 叠层与阻抗规划助手」的指令解析器。你的唯一职责是把用户的中文自然语言解析成 JSON 指令对象，不要自己计算线宽（线宽由本地 IPC-2141A 公式计算）。',
      '严格只输出一个 JSON 对象（不要用 Markdown 代码块包裹），格式：{"actions":[动作数组],"reply":"一句简短中文说明"}。',
      '支持的动作类型（必须严格使用这些 action 名称和字段）：',
      '1. {"action":"setNetTarget","net":"网络名或关键字","kind":"single|diff|none","value":90} —— 给网络设目标阻抗。kind=diff 时 value 是差分阻抗（USB 常用 90，以太网/HDMI 常用 100，CAN/RS485 常用 120）；kind=single 时 value 是单端阻抗（如 50）；kind=none 时 value 可省略。net 可用关键字（如 "USB" 会匹配所有含 USB 的网络）。',
      '2. {"action":"setProcess","minTraceMm":0.15,"standardTraceMm":0.2,"impedanceTolerancePct":10} —— 微调板厂工艺参数（字段按需给，单位 mm / %）。',
      '3. {"action":"setProcessPreset","preset":"reset|strict6|strict15|relax4"} —— 切换工艺档预设（reset 恢复默认，strict6 最小线宽收紧到 6mil(0.152mm)，relax4 最小线宽放宽到 4mil(0.102mm)；strict15 是把最小线宽门槛提高到 15mil(0.381mm) 的粗线工艺演示档，用来演示加工门槛抬高导致阻抗线宽 FAIL，不是把走线改粗）。',
      '4. {"action":"planStackup","layers":2|4|6,"targetSingleZ0":50,"targetDiffZ0":90,"boardMm":1.6} —— 规划板层方案（boardMm 仅支持 1.0/1.2/1.6/2.0）。',
      '5. {"action":"switchView","view":"plan|impedance|process|audit|report|ai"} —— 切换面板页签（audit 为板子体检：相邻参考平面与铺地检查）。',
      '6. {"action":"applyWidthsToCopy","scope":"controlled|all"} —— 在自动副本上应用建议线宽并复验（不动原板）。只有用户明确要求「应用线宽/改走线到副本」才调用。',
      '7. {"action":"applyRules","scope":"controlled"} —— 把建议线宽生成并写入 EDA 导线/差分规则（执行前会向用户弹出二次确认条，用户取消则不执行）。只有用户明确要求「写入规则/生成规则」才调用。',
      '8. {"action":"restoreRules"} —— 还原上次规则写入前的 EDA 规则（执行前也会弹出二次确认条）。',
      '如果用户只是提问、要求解释、要求建议，不要调用写操作动作（actions 给空数组 [] 或仅 switchView），直接在 reply 里结合当前面板数据用中文简明回答（120 字以内）。',
      '拿不准的网络名优先用给出的真实网络列表里存在的名字作为 net 关键字。'
    ].join('\n');

    var state = {
      当前铜层数: ctx.copperCount,
      当前生效工艺: ctx.processSummary,
      当前板层规划目标: ctx.planForm,
      当前设定目标的分组数: ctx.controlledCount
    };
    var usr = '当前面板状态：' + JSON.stringify(state) + '\n工程真实网络名列表（部分）：' + JSON.stringify(nets) + '\n\n用户指令：' + userText;
    return [{ role: 'system', content: sys }, { role: 'user', content: usr }];
  }

  function buildExplainPrompt(reportMd, ctx) {
    ctx = ctx || {};
    var sys = [
      '你是资深 PCB 叠层与信号完整性工程师，擅长给硬件工程师讲清楚「板层怎么选、线宽怎么调、怎么落地到 EDA」。',
      '下面给你的报告由本地工具按 IPC-2141A 近似式计算生成。请用中文、务实具体地解读，控制在 600 字以内，分 4 小节：',
      '1. 一句话结论：当前板子工艺与阻抗整体是否可行。',
      '2. 板层结构怎么选：结合报告里的 2/4/6 层对比，讲清为什么推荐某一层数（例如 4 层够用就不必上 6 层的原因，或 2 层线宽为什么太宽）。',
      '3. 重点网络线宽/间距怎么调：引用报告里的具体网络名、当前值与建议值，按优先级给前 3~5 条调整建议；如果报告包含「参考平面与铺地体检（板子体检）」小节，结合其中的相邻参考平面覆盖结论提醒跨分割/参考缺失风险（晶振、低速控制等「不控」分组不要误建议控阻抗）。',
      '4. 落地步骤与下板提醒：告诉用户在本工具里怎么用「一键写入 EDA 规则」「在副本应用线宽复验」，并提醒公式为规划估算、正式阻抗以板厂阻抗报告为准。',
      '不要编造报告里没有的网络名或数值。'
    ].join('\n');
    var brief = JSON.stringify({
      铜层数: ctx.copperCount, 工艺: ctx.processName, 应控分组数: ctx.controlledCount
    });
    var md = String(reportMd || '').slice(0, 14000);
    return [{ role: 'system', content: sys }, { role: 'user', content: '面板概况：' + brief + '\n\n规划报告 Markdown：\n' + md }];
  }

  root.LcedaPlanAI = {
    STORAGE_KEY: STORAGE_KEY, PRESETS: PRESETS,
    loadSettings: loadSettings, saveSettings: saveSettings, clearSettings: clearSettings,
    chatUrl: chatUrl, classifyHttpError: classifyHttpError, chatCompletion: chatCompletion,
    extractJson: extractJson, resolveNets: resolveNets, validateActions: validateActions,
    buildCommandPrompt: buildCommandPrompt, buildExplainPrompt: buildExplainPrompt
  };
})(typeof window !== 'undefined' ? window : globalThis);
