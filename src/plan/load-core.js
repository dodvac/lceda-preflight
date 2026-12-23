// 统一加载扩展内的叠层与阻抗计算核心（core.js 是浏览器/Node 共用的单一事实来源）。
import fs from 'node:fs';
import vm from 'node:vm';

const CORE_URL = new URL('../../extension/iframe/core.js', import.meta.url);

let cachedCore = null;

export function getPlanCore() {
  if (cachedCore) return cachedCore;
  const code = fs.readFileSync(CORE_URL, 'utf8');
  const sandbox = {
    window: {},
    console,
    Math,
    Number,
    String,
    Object,
    Array,
    Boolean,
    RegExp,
    JSON,
    isFinite,
    isNaN,
    Infinity,
    NaN,
    undefined
  };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: 'core.js' });
  if (!sandbox.window || !sandbox.window.LcedaPlanCore) {
    throw new Error('加载叠层与阻抗核心失败：core.js 未导出 LcedaPlanCore');
  }
  cachedCore = sandbox.window.LcedaPlanCore;
  return cachedCore;
}
