// 电气量化检查：基于离线连通性结果核算 LED 限流电阻与电阻功耗。
// 参考投板前验收工具的做法：不只看“有没有连上”，还要算清楚电流和功率是否在安全区。
import { isPlacedComponent } from './extract.js';

const LED_MAX_CURRENT_MA = 20;
const LED_MIN_CURRENT_MA = 0.5;

function textOf(comp) {
  return [comp && comp.designator, comp && comp.value, comp && comp.name, comp && comp.deviceName]
    .filter(Boolean)
    .join(' ');
}

/** 解析电阻阻值（欧姆）；无法解析时返回 null */
export function parseResistance(comp) {
  if (!comp) return null;
  const candidates = [comp.value, comp.name, comp.attrs && comp.attrs.Value].filter((v) => typeof v === 'string' && v.trim());
  for (const raw of candidates) {
    const parsed = parseResistanceText(raw);
    if (parsed !== null) return parsed;
  }
  // 阻值缺失时，尝试从立创器件名解析 4 位 EIA 编码，例如 0603WAF1002T5E → 1002 → 10kΩ
  const dev = String(comp.deviceName || '');
  if (dev) {
    const matches = [...dev.matchAll(/(?<!\d)(\d{4})(?!\d)/g)].map((m) => m[1]);
    if (matches.length > 0) {
      const code = matches[matches.length - 1];
      const sig = Number(code.slice(0, 3));
      const mul = Number(code.slice(3));
      if (Number.isFinite(sig) && Number.isFinite(mul) && sig > 0) {
        return sig * Math.pow(10, mul);
      }
    }
  }
  return null;
}

function parseResistanceText(raw) {
  const s = String(raw).trim().replace(/\s+/g, '').replace(/Ω|ohm|OHM/gi, 'R');
  if (!s) return null;
  // 4k7 / 1M2 这类写法
  let m = s.match(/^(\d+)([kKmMrR])(\d+)$/);
  if (m) {
    const base = Number(m[1] + '.' + m[3]);
    const mult = m[2].toLowerCase() === 'k' ? 1e3 : m[2].toLowerCase() === 'm' ? 1e6 : 1;
    return base * mult;
  }
  // 1k / 4.7k / 100R / 100 / 1M
  m = s.match(/^(\d+(?:\.\d+)?)([kKmMrR])?$/);
  if (m) {
    const base = Number(m[1]);
    const suffix = (m[2] || '').toLowerCase();
    const mult = suffix === 'k' ? 1e3 : suffix === 'm' ? 1e6 : 1;
    if (Number.isFinite(base) && base > 0) return base * mult;
  }
  return null;
}

/** 从封装/器件名推断电阻额定功率（瓦） */
export function parseRatedPower(comp) {
  const text = [comp && comp.footprint, comp && comp.deviceName].filter(Boolean).join(' ');
  const table = [
    ['0201', 0.05],
    ['0402', 0.0625],
    ['0603', 0.1],
    ['0805', 0.125],
    ['1206', 0.25],
    ['1210', 0.5],
    ['2010', 0.75],
    ['2512', 1]
  ];
  for (const [code, watts] of table) {
    if (text.includes(code)) return { watts, label: code };
  }
  return { watts: 0.1, label: '0603(默认)' };
}

/** LED 正向压降估算（伏） */
export function parseLedVf(comp) {
  const text = textOf(comp).toLowerCase();
  if (/blue|蓝/.test(text)) return { volts: 3.0, reason: '蓝色 LED 典型压降 3.0V' };
  if (/white|白/.test(text)) return { volts: 3.0, reason: '白色 LED 典型压降 3.0V' };
  if (/green|绿/.test(text)) return { volts: 2.2, reason: '绿色 LED 典型压降 2.2V' };
  if (/yellow|黄/.test(text)) return { volts: 2.0, reason: '黄色 LED 典型压降 2.0V' };
  if (/red|红/.test(text)) return { volts: 2.0, reason: '红色 LED 典型压降 2.0V' };
  return { volts: 2.0, reason: '未标注颜色，按典型压降 2.0V 估算' };
}

/** 从网络名推断电压；无法推断返回 null */
export function netVoltage(net) {
  const name = String((net && net.name) || '').trim().toUpperCase();
  if (!name) return null;
  if (/GND|VSS|GROUND/.test(name)) return { volts: 0, inferred: false, note: '地网络' };
  let m = name.match(/^(\d)V(\d)$/);
  if (m) return { volts: Number(m[1] + '.' + m[2]), inferred: false, note: `按网络名 ${net.name} 取 ${m[1]}.${m[2]}V` };
  m = name.match(/(\d+(?:\.\d+)?)\s*V(?![A-Z0-9])/);
  if (m) return { volts: Number(m[1]), inferred: false, note: `按网络名 ${net.name} 取 ${m[1]}V` };
  if (/VCC|VDD|VBUS|VIN/.test(name)) return { volts: 5, inferred: true, note: `网络名 ${net.name} 未标注电压，按 5V 估算` };
  return null;
}

function isLed(comp) {
  if (!comp || !isPlacedComponent(comp)) return false;
  const text = textOf(comp).toUpperCase();
  if (text.includes('LED')) return true;
  return /^LED\d+/i.test(comp.designator || '');
}

function isResistor(comp) {
  if (!comp || !isPlacedComponent(comp)) return false;
  const d = String(comp.designator || '').toUpperCase();
  if (/^R\d+/.test(d)) return true;
  const text = [comp.deviceName, comp.value, comp.footprint].filter(Boolean).join(' ').toUpperCase();
  return /RES|电阻|WAF|R0[24]02|R0[68]05|R1206/.test(text) && !/LED/.test(text);
}

function isCapacitor(comp) {
  if (!comp || !isPlacedComponent(comp)) return false;
  const d = String(comp.designator || '').toUpperCase();
  return /^C\d+/.test(d);
}

function netKey(net) {
  return `${net.pageFile || ''}#${net.name || ''}`;
}

function netText(net) {
  if (!net) return '';
  return [net.name, ...(net.flags || []), ...(net.labels || [])].filter(Boolean).join(' ');
}

/** 找到某器件的全部引脚所在网络（按连通性结果反查） */
function netsOfComponent(comp, nets) {
  const out = [];
  for (const net of nets) {
    const pins = (net.pins || []).filter((p) => p.designator === comp.designator);
    if (pins.length > 0) out.push({ net, pins });
  }
  return out;
}

function makeFinding(ruleId, severity, message, evidence) {
  return { ruleId, severity, message, evidence };
}

/**
 * 核算 LED 限流与电阻功率。
 * 返回 { leds, resistors, findings }，findings 供规则引擎直接使用。
 */
export function analyzeElectrical({ sch, connectivity }) {
  const nets = (connectivity && connectivity.nets) || [];
  const placed = (sch && sch.components ? sch.components : []).filter(isPlacedComponent);
  const compByRef = new Map();
  for (const comp of placed) {
    if (comp.designator && !compByRef.has(comp.designator)) compByRef.set(comp.designator, comp);
  }
  const leds = [];
  const resistors = [];
  const findings = [];
  const usedResistors = new Set();

  function computeResistorPower(entry, comp, currentA, voltageV, resistance) {
    const rated = parseRatedPower(comp);
    const powerW = currentA !== null && currentA !== undefined
      ? currentA * currentA * resistance
      : (voltageV * voltageV) / resistance;
    const ratio = powerW / rated.watts;
    let status = 'OK';
    if (ratio > 1) status = 'FAIL';
    else if (ratio > 0.5) status = 'WARN';
    entry.powerMw = Math.round(powerW * 1000 * 100) / 100;
    entry.ratedPowerW = rated.watts;
    entry.powerPackage = rated.label;
    entry.powerRatio = Math.round(ratio * 1000) / 1000;
    entry.powerStatus = status;
    if (status === 'FAIL') {
      findings.push(makeFinding('E002', 'FAIL',
        `电阻 ${comp.designator} 功耗 ${entry.powerMw}mW 超过额定功率 ${rated.watts * 1000}mW（${rated.label}）`, {
          file: comp.file, line: comp.line, refdes: comp.designator,
          metrics: { powerMw: entry.powerMw, ratedPowerW: rated.watts }
        }));
    } else if (status === 'WARN') {
      findings.push(makeFinding('E002', 'WARN',
        `电阻 ${comp.designator} 功耗 ${entry.powerMw}mW 占额定 ${rated.watts * 1000}mW 的 ${Math.round(ratio * 100)}%，余量不足（>50%）`, {
          file: comp.file, line: comp.line, refdes: comp.designator,
          metrics: { powerMw: entry.powerMw, ratedPowerW: rated.watts, ratio: entry.powerRatio }
        }));
    }
  }

  for (const ledComp of placed.filter(isLed)) {
    const ledNets = netsOfComponent(ledComp, nets);
    const entry = {
      refdes: ledComp.designator,
      file: ledComp.file,
      line: ledComp.line,
      value: ledComp.value || ledComp.deviceName || '',
      supplyNet: '',
      supplyV: null,
      supplyInferred: false,
      forwardV: null,
      forwardNote: '',
      resistorRefdes: null,
      resistorValue: null,
      resistance: null,
      currentMa: null,
      currentStatus: 'UNKNOWN',
      powerMw: null,
      ratedPowerW: null,
      powerPackage: null,
      powerRatio: null,
      powerStatus: 'UNKNOWN',
      formula: '',
      status: 'UNKNOWN',
      message: ''
    };

    // 找与 LED 引脚网络相连的串联电阻
    let series = null;
    for (const ledNet of ledNets) {
      for (const rComp of placed.filter(isResistor)) {
        if (rComp.designator === ledComp.designator) continue;
        const rNets = netsOfComponent(rComp, nets);
        if (rNets.length < 2) continue;
        const shared = rNets.find((rn) => rn.net === ledNet.net || (rn.net.name && rn.net.name === ledNet.net.name));
        if (!shared) continue;
        const other = rNets.find((rn) => rn !== shared);
        if (!other) continue;
        series = { rComp, sharedNet: shared.net, otherNet: other.net, ledNet };
        break;
      }
      if (series) break;
    }

    // 没有串联电阻：检查 LED 是否直接跨在电源与地之间
    if (!series) {
      const volts = ledNets.map((ln) => ({ ln, v: netVoltage(ln.net) }));
      const supply = volts.find((x) => x.v && x.v.volts > 0);
      const ground = volts.find((x) => x.v && x.v.volts === 0);
      if (supply && ground) {
        entry.status = 'FAIL';
        entry.supplyNet = supply.ln.net.name;
        entry.supplyV = supply.v.volts;
        entry.message = 'LED 直接接在电源与地之间，缺少限流电阻';
        entry.currentStatus = 'FAIL';
        findings.push(makeFinding('E001', 'FAIL',
          `LED ${ledComp.designator} 直接接在 ${supply.ln.net.name}（${supply.v.volts}V）与地之间，缺少限流电阻`, {
            file: ledComp.file, line: ledComp.line, refdes: ledComp.designator,
            metrics: { supplyV: supply.v.volts }
          }));
      } else {
        entry.message = '未找到与 LED 串联的限流电阻（可能通过网络标签跨页或在其他页）';
        entry.currentStatus = 'UNKNOWN';
      }
      leds.push(entry);
      continue;
    }

    const { rComp, otherNet, ledNet } = series;
    usedResistors.add(rComp.designator);
    const supplyV = netVoltage(otherNet);
    const ledOtherNets = ledNets.filter((ln) => ln.net !== ledNet.net);
    const groundNet = ledOtherNets.find((ln) => {
      const v = netVoltage(ln.net);
      return v && v.volts === 0;
    });
    const resistance = parseResistance(rComp);
    const vf = parseLedVf(ledComp);
    entry.resistorRefdes = rComp.designator;
    entry.resistorValue = rComp.value || rComp.deviceName || '';
    entry.resistance = resistance;
    entry.forwardV = vf.volts;
    entry.forwardNote = vf.reason;
    entry.supplyNet = otherNet.name || '';
    entry.supplyV = supplyV ? supplyV.volts : null;
    entry.supplyInferred = Boolean(supplyV && supplyV.inferred);

    const resEntry = {
      refdes: rComp.designator,
      role: 'series',
      forLed: ledComp.designator,
      file: rComp.file,
      line: rComp.line,
      value: rComp.value || rComp.deviceName || '',
      resistance,
      supplyNet: otherNet.name || '',
      supplyV: entry.supplyV,
      currentMa: null,
      powerMw: null,
      ratedPowerW: null,
      powerPackage: null,
      powerRatio: null,
      powerStatus: 'UNKNOWN'
    };

    if (!supplyV || supplyV.volts <= 0) {
      entry.message = `未能确定限流电阻 ${rComp.designator} 电源侧网络（${otherNet.name || '无网络名'}）的电压`;
      entry.currentStatus = 'UNKNOWN';
      resistors.push(resEntry);
      leds.push(entry);
      continue;
    }
    if (!groundNet) {
      entry.message = `LED ${ledComp.designator} 的另一端未连接到地网络，无法形成完整回路`;
      entry.currentStatus = 'UNKNOWN';
      resistors.push(resEntry);
      leds.push(entry);
      continue;
    }
    if (resistance === null) {
      entry.message = `无法解析限流电阻 ${rComp.designator} 的阻值（值：${entry.resistorValue || '空'}）`;
      entry.currentStatus = 'UNKNOWN';
      resistors.push(resEntry);
      leds.push(entry);
      continue;
    }

    const currentA = (supplyV.volts - vf.volts) / resistance;
    const currentMa = Math.round(currentA * 1000 * 100) / 100;
    entry.currentMa = currentMa;
    entry.formula = `(${supplyV.volts}V - ${vf.volts}V) / ${formatOhms(resistance)} = ${currentMa.toFixed(2)}mA`;
    resEntry.currentMa = currentMa;

    if (currentA <= 0) {
      entry.currentStatus = 'WARN';
      entry.status = 'WARN';
      entry.message = `电源电压 ${supplyV.volts}V 不高于 LED 压降 ${vf.volts}V，LED 不会点亮`;
      findings.push(makeFinding('E001', 'WARN',
        `LED ${ledComp.designator} 电源电压 ${supplyV.volts}V 不高于正向压降 ${vf.volts}V，无法点亮`, {
          file: ledComp.file, line: ledComp.line, refdes: ledComp.designator, relatedRefdes: rComp.designator,
          metrics: { supplyV: supplyV.volts, forwardV: vf.volts }
        }));
    } else if (currentMa > LED_MAX_CURRENT_MA) {
      entry.currentStatus = 'FAIL';
      entry.status = 'FAIL';
      entry.message = `电流 ${currentMa.toFixed(2)}mA 超过 ${LED_MAX_CURRENT_MA}mA 上限`;
      findings.push(makeFinding('E001', 'FAIL',
        `LED ${ledComp.designator} 电流 ${currentMa.toFixed(2)}mA 超过 ${LED_MAX_CURRENT_MA}mA 上限（${supplyV.volts}V 经 ${rComp.designator}=${formatOhms(resistance)} 供电，压降按 ${vf.volts.toFixed(1)}V）`, {
          file: ledComp.file, line: ledComp.line, refdes: ledComp.designator, relatedRefdes: rComp.designator,
          metrics: { currentMa, supplyV: supplyV.volts, forwardV: vf.volts, resistance }
        }));
    } else if (currentMa < LED_MIN_CURRENT_MA) {
      entry.currentStatus = 'WARN';
      entry.status = 'WARN';
      entry.message = `电流仅 ${currentMa.toFixed(2)}mA，亮度可能不足`;
      findings.push(makeFinding('E001', 'WARN',
        `LED ${ledComp.designator} 电流仅 ${currentMa.toFixed(2)}mA（低于 ${LED_MIN_CURRENT_MA}mA），亮度可能不足`, {
          file: ledComp.file, line: ledComp.line, refdes: ledComp.designator, relatedRefdes: rComp.designator,
          metrics: { currentMa, supplyV: supplyV.volts, forwardV: vf.volts, resistance }
        }));
    } else {
      entry.currentStatus = 'OK';
      entry.status = 'OK';
      entry.message = `电流 ${currentMa.toFixed(2)}mA，在安全范围内`;
    }

    computeResistorPower(resEntry, rComp, currentA, supplyV.volts, resistance);
    if (resEntry.powerStatus === 'FAIL') entry.powerStatus = 'FAIL';
    else if (resEntry.powerStatus === 'WARN') entry.powerStatus = 'WARN';
    else if (resEntry.powerStatus === 'OK') entry.powerStatus = 'OK';
    if (resEntry.powerStatus === 'FAIL') entry.status = 'FAIL';
    entry.powerMw = resEntry.powerMw;
    entry.ratedPowerW = resEntry.ratedPowerW;
    entry.powerPackage = resEntry.powerPackage;
    entry.powerRatio = resEntry.powerRatio;
    resistors.push(resEntry);
    leds.push(entry);
  }

  // 其余直接跨在电源与地之间的电阻：核算功率
  for (const rComp of placed.filter(isResistor)) {
    if (usedResistors.has(rComp.designator)) continue;
    const rNets = netsOfComponent(rComp, nets);
    if (rNets.length < 2) continue;
    const volts = rNets.map((rn) => ({ rn, v: netVoltage(rn.net) }));
    const supply = volts.find((x) => x.v && x.v.volts > 0);
    const ground = volts.find((x) => x.v && x.v.volts === 0);
    if (!supply || !ground) continue;
    const resistance = parseResistance(rComp);
    if (resistance === null) continue;
    const entry = {
      refdes: rComp.designator,
      role: 'shunt',
      forLed: null,
      file: rComp.file,
      line: rComp.line,
      value: rComp.value || rComp.deviceName || '',
      resistance,
      supplyNet: supply.rn.net.name || '',
      supplyV: supply.v.volts,
      currentMa: Math.round(((supply.v.volts / resistance) * 1000) * 100) / 100,
      powerMw: null,
      ratedPowerW: null,
      powerPackage: null,
      powerRatio: null,
      powerStatus: 'UNKNOWN'
    };
    computeResistorPower(entry, rComp, null, supply.v.volts, resistance);
    resistors.push(entry);
  }

  return { leds, resistors, findings, limits: { ledMaxCurrentMa: LED_MAX_CURRENT_MA, ledMinCurrentMa: LED_MIN_CURRENT_MA } };
}

export function formatOhms(r) {
  if (r >= 1e6) return `${trimNum(r / 1e6)}MΩ`;
  if (r >= 1e3) return `${trimNum(r / 1e3)}kΩ`;
  return `${trimNum(r)}Ω`;
}

function trimNum(v) {
  return String(Math.round(v * 1000) / 1000);
}
