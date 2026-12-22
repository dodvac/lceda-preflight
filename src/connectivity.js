// 离线连通性分析：根据符号引脚坐标、导线端点、网络标签/网络标识，计算网络与悬空问题。
import { isPlacedComponent } from './extract.js';

function round(v) {
  return Math.round(Number(v) * 1000) / 1000;
}

function pointKey(x, y) {
  return round(x) + ',' + round(y);
}

function rotatePoint(x, y, deg) {
  const rad = (Number(deg) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return [x * cos - y * sin, x * sin + y * cos];
}

/** 把符号内的引脚局部坐标换算成图页绝对坐标（考虑镜像与器件旋转） */
export function computePinPoint(comp, pin) {
  let lx = Number(pin.x) || 0;
  const ly = Number(pin.y) || 0;
  if (comp.isMirror) lx = -lx;
  const [rx, ry] = rotatePoint(lx, ly, Number(comp.rotation) || 0);
  return [round(Number(comp.x) + rx), round(Number(comp.y) + ry)];
}

class UnionFind {
  constructor() {
    this.parent = new Map();
  }
  find(k) {
    if (!this.parent.has(k)) this.parent.set(k, k);
    let p = this.parent.get(k);
    while (p !== this.parent.get(p)) {
      this.parent.set(p, this.parent.get(this.parent.get(p)));
      p = this.parent.get(p);
    }
    return p;
  }
  union(a, b) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(ra, rb);
  }
}

/**
 * 计算连通性结果：
 *  - nets: 每个网络的引脚、标签、名称
 *  - unconnectedPins: 未连接任何导线/引脚/标签的引脚
 *  - danglingWireEndpoints: 悬空的导线端点
 *  - singlePinNets: 只有一个引脚且没有网络名的网络
 *  - missingSymbols: 找不到符号文档的器件
 */
export function buildConnectivity(sch) {
  const nets = [];
  const unconnectedPins = [];
  const danglingWireEndpoints = [];
  const singlePinNets = [];
  const missingSymbols = [];

  for (const page of sch.pages) {
    const uf = new UnionFind();
    const points = new Map();

    function point(x, y) {
      const k = pointKey(x, y);
      if (!points.has(k)) points.set(k, { key: k, x: round(x), y: round(y), pins: [], flags: [], labels: [], wireEnds: 0 });
      return points.get(k);
    }

    // 1) 实际器件的引脚
    for (const comp of page.components) {
      if (!isPlacedComponent(comp)) continue;
      const symbol = comp.symbolUuid ? sch.symbols[comp.symbolUuid] : null;
      const pins = symbol ? symbol.pins.filter((p) => p.partId === comp.partId) : [];
      if (!symbol || pins.length === 0) {
        missingSymbols.push({
          file: comp.file,
          line: comp.line,
          refdes: comp.designator,
          message: `器件 ${comp.designator || '(无位号)'} 找不到对应的符号引脚定义（symbolUuid=${comp.symbolUuid || '空'}）`
        });
        continue;
      }
      for (const pin of pins) {
        const [px, py] = computePinPoint(comp, pin);
        const p = point(px, py);
        p.pins.push({
          designator: comp.designator,
          pinId: pin.id,
          pinNumber: pin.number || pin.id,
          compId: comp.id,
          x: px,
          y: py
        });
        uf.find(p.key);
      }
    }

    // 2) 网络标识（VCC/GND 等，本质是带 Global Net Name 的器件）
    for (const comp of page.components) {
      if (!comp.isNetFlag || !comp.globalNetName) continue;
      const symbol = comp.symbolUuid ? sch.symbols[comp.symbolUuid] : null;
      const pins = symbol ? symbol.pins.filter((p) => p.partId === comp.partId) : [];
      const pinPoints = pins.length > 0 ? pins.map((pin) => computePinPoint(comp, pin)) : [[round(comp.x), round(comp.y)]];
      for (const [px, py] of pinPoints) {
        const p = point(px, py);
        p.flags.push({ name: comp.globalNetName, compId: comp.id });
        uf.find(p.key);
      }
    }

    // 3) 网络标签
    for (const nl of page.netLabels) {
      if (typeof nl.x !== 'number' || typeof nl.y !== 'number') continue;
      const p = point(nl.x, nl.y);
      p.labels.push({ name: nl.value, id: nl.id });
      uf.find(p.key);
    }

    // 4) 导线：每条 LINE 的两个端点连通；同一坐标的实体合并
    for (const l of page.lines) {
      if ([l.startX, l.startY, l.endX, l.endY].some((v) => typeof v !== 'number')) continue;
      const a = point(l.startX, l.startY);
      const b = point(l.endX, l.endY);
      a.wireEnds += 1;
      b.wireEnds += 1;
      uf.union(a.key, b.key);
    }

    // 同一坐标上的所有实体归为同一个网络节点
    const byKey = [...points.keys()];
    for (const k of byKey) uf.find(k);

    // 5) 归并成网络
    const groups = new Map();
    for (const p of points.values()) {
      const root = uf.find(p.key);
      if (!groups.has(root)) groups.set(root, { root, pins: [], flags: [], labels: [], wireEnds: 0, segments: [] });
      const g = groups.get(root);
      g.pins.push(...p.pins);
      g.flags.push(...p.flags);
      g.labels.push(...p.labels);
      g.wireEnds += p.wireEnds;
    }
    // 把导线线段挂到所属网络，供可视化按网络着色
    for (const l of page.lines) {
      if ([l.startX, l.startY, l.endX, l.endY].some((v) => typeof v !== 'number')) continue;
      const root = uf.find(pointKey(l.startX, l.startY));
      const g = groups.get(root);
      if (g) g.segments.push({ x1: l.startX, y1: l.startY, x2: l.endX, y2: l.endY });
    }

    for (const g of groups.values()) {
      const flagNames = [...new Set(g.flags.map((f) => f.name).filter(Boolean))];
      const labelNames = [...new Set(g.labels.map((l) => l.name).filter(Boolean))];
      const name = flagNames[0] || labelNames[0] || '';
      if (g.pins.length === 0 && flagNames.length === 0 && labelNames.length === 0) continue;
      const net = {
        pageFile: page.file,
        pageUuid: page.uuid,
        name,
        hasFlag: flagNames.length > 0,
        hasLabel: labelNames.length > 0,
        pins: g.pins,
        flags: flagNames,
        labels: labelNames,
        segments: g.segments
      };
      nets.push(net);
      if (g.pins.length === 1 && !name) {
        singlePinNets.push({
          file: page.file,
          pageUuid: page.uuid,
          designator: g.pins[0].designator,
          pinNumber: g.pins[0].pinNumber,
          x: g.pins[0].x,
          y: g.pins[0].y
        });
      }
    }

    // 6) 未连接引脚与悬空导线端点
    for (const p of points.values()) {
      const totalEntities = p.pins.length + p.flags.length + p.labels.length + p.wireEnds;
      for (const pin of p.pins) {
        // 只有引脚自身、没有任何导线端点/标签/其他引脚 → 未连接
        if (totalEntities <= 1) {
          unconnectedPins.push({
            file: page.file,
            pageUuid: page.uuid,
            designator: pin.designator,
            pinNumber: pin.pinNumber,
            x: pin.x,
            y: pin.y
          });
        }
      }
      if (p.wireEnds > 0) {
        const connected = p.pins.length > 0 || p.flags.length > 0 || p.labels.length > 0 || p.wireEnds >= 2;
        if (!connected) {
          danglingWireEndpoints.push({ file: page.file, pageUuid: page.uuid, x: p.x, y: p.y });
        }
      }
    }
  }

  return { nets, unconnectedPins, danglingWireEndpoints, singlePinNets, missingSymbols };
}
