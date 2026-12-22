// 从已加载的工程里提取体检需要的结构化数据（只读）。

function upper(v) {
  return String(v || '').toUpperCase();
}

function attrMapFromRecords(records, parentId) {
  const map = {};
  for (const rec of records) {
    if (rec.type !== 'ATTR') continue;
    const body = rec.body || {};
    if (parentId !== undefined && body.parentId !== parentId) continue;
    const key = body.key;
    if (typeof key === 'string' && key.length > 0) {
      map[key] = body.value;
    }
  }
  return map;
}

function pickAttr(attrs, keys) {
  for (const k of keys) {
    if (attrs[k] !== undefined && attrs[k] !== null && String(attrs[k]).trim() !== '') {
      return String(attrs[k]).trim();
    }
  }
  return '';
}

function parseDeviceName(raw) {
  if (!raw) return '';
  if (typeof raw !== 'string') return '';
  try {
    const parsed = JSON.parse(raw);
    if (parsed && parsed.name) return String(parsed.name);
  } catch {
    // 不是 JSON 时按原字符串处理
  }
  return raw;
}

function isSchPageDoc(doc) {
  return upper(doc.docType) === 'SCH_PAGE';
}

/**
 * 判断一个原理图 COMPONENT 是否是实际放置的器件。
 * 真实工程里图框、网络标识（VCC/GND 等）的 partId 以 pid 开头，且网络标识带 Global Net Name 属性。
 */
export function isPlacedComponent(comp) {
  if (!comp) return false;
  if (comp.isNetFlag) return false;
  if (comp.partId && /^pid/i.test(String(comp.partId))) return false;
  if (String(comp.deviceName || '').includes('Drawing-Symbol')) return false;
  if (comp.designator) return true;
  return Boolean(comp.supplierPart || comp.value || comp.name || comp.footprint || comp.deviceName);
}

function isPcbDoc(doc) {
  const t = upper(doc.docType);
  if (t === 'PCB') return true;
  // 兜底：文档里出现 PCB 专有记录类型时也当作 PCB 文档
  return doc.records.some((r) => r.type === 'PAD_NET' || r.type === 'NET');
}

/**
 * 提取原理图数据：图页、器件实例、符号引脚、连线、网络标签与网络标识。
 * 真实 .esch2 里器件属性存放在 ATTR 记录（parentId = 器件 id），网络标签是 key=NET 的 ATTR。
 */
export function extractSchematic(project) {
  const pages = [];
  const components = [];
  const wires = [];
  const lines = [];
  const netLabels = [];
  const netFlags = [];
  const symbols = {};

  for (const file of project.schFiles) {
    for (const doc of file.docs) {
      const docType = upper(doc.docType);
      if (docType === 'SYMBOL') {
        const pins = [];
        const parts = {};
        for (const rec of doc.records) {
          const body = rec.body || {};
          if (rec.type === 'PART') {
            parts[rec.id] = { id: rec.id, bbox: body.BBOX };
          } else if (rec.type === 'PIN') {
            pins.push({
              id: rec.id,
              partId: body.partId,
              x: body.x,
              y: body.y,
              length: body.length,
              rotation: body.rotation
            });
          }
        }
        // 引脚编号/名称存放在 PIN 的 ATTR 上（parentId = 引脚 id）
        for (const pin of pins) {
          const attrs = attrMapFromRecords(doc.records, pin.id);
          pin.number = pickAttr(attrs, ['Pin Number', 'PinNumber']);
          pin.name = pickAttr(attrs, ['Pin Name', 'PinName']);
          pin.type = pickAttr(attrs, ['Pin Type', 'PinType']);
        }
        symbols[doc.uuid] = { uuid: doc.uuid, parts, pins };
        continue;
      }
      if (!isSchPageDoc(doc)) continue;

      const page = {
        file: file.rel,
        uuid: doc.uuid,
        components: [],
        wires: [],
        lines: [],
        netLabels: [],
        netFlags: []
      };

      // 先收集本页器件 id，便于区分器件属性与网络标签
      const compIds = new Set();
      for (const rec of doc.records) {
        if (rec.type === 'COMPONENT') compIds.add(rec.id);
      }

      for (const rec of doc.records) {
        const body = rec.body || {};
        if (rec.type === 'COMPONENT') {
          const attrs = attrMapFromRecords(doc.records, rec.id);
          const deviceName = parseDeviceName(attrs.DeviceName) || parseDeviceName(body.attrs && body.attrs.DeviceName);
          const globalNetName = pickAttr(attrs, ['Global Net Name']);
          const comp = {
            kind: 'sch',
            file: file.rel,
            pageUuid: doc.uuid,
            id: rec.id,
            line: rec.line,
            partId: body.partId || '',
            x: body.x,
            y: body.y,
            rotation: body.rotation,
            isMirror: body.isMirror,
            attrs,
            designator: pickAttr(attrs, ['Designator']),
            value: pickAttr(attrs, ['Value']),
            name: pickAttr(attrs, ['Name']),
            supplierPart: pickAttr(attrs, ['Supplier Part', 'SupplierPart', 'LCSC Part', 'LCSC']),
            supplier: pickAttr(attrs, ['Supplier']),
            footprint: pickAttr(attrs, ['FootprintName', 'Footprint']) || pickAttr(body.attrs || {}, ['FootprintName', 'Footprint']),
            deviceName,
            symbolUuid: pickAttr(attrs, ['Symbol']),
            deviceUuid: pickAttr(attrs, ['Device']),
            globalNetName,
            isNetFlag: Boolean(globalNetName) || /^pid/i.test(String(body.partId || ''))
          };
          page.components.push(comp);
          components.push(comp);
          if (comp.isNetFlag && globalNetName) {
            const flag = { file: file.rel, pageUuid: doc.uuid, id: comp.id, line: rec.line, name: globalNetName, x: comp.x, y: comp.y };
            page.netFlags.push(flag);
            netFlags.push(flag);
          }
        } else if (rec.type === 'WIRE') {
          const w = { file: file.rel, pageUuid: doc.uuid, id: rec.id, line: rec.line, body, lines: [] };
          page.wires.push(w);
          wires.push(w);
        } else if (rec.type === 'LINE') {
          const l = {
            file: file.rel,
            pageUuid: doc.uuid,
            id: rec.id,
            line: rec.line,
            wireId: body.lineGroup,
            startX: body.startX,
            startY: body.startY,
            endX: body.endX,
            endY: body.endY
          };
          page.lines.push(l);
          lines.push(l);
        } else if (rec.type === 'ATTR') {
          const key = String(body.key || '');
          const isNetLabelKey = /^net$/i.test(key) || /net\s*label/i.test(key);
          const parentIsComp = compIds.has(body.parentId);
          if (isNetLabelKey && !parentIsComp && body.value !== undefined && body.value !== null && String(body.value).trim() !== '') {
            const nl = {
              file: file.rel,
              pageUuid: doc.uuid,
              id: rec.id,
              line: rec.line,
              key,
              value: String(body.value).trim(),
              x: body.x,
              y: body.y
            };
            page.netLabels.push(nl);
            netLabels.push(nl);
          }
        }
      }

      // 把 LINE 挂到所属 WIRE 上
      for (const w of page.wires) {
        w.lines = page.lines.filter((l) => l.wireId === w.id);
      }
      pages.push(page);
    }
  }

  return { pages, components, wires, lines, netLabels, netFlags, symbols };
}

/** 提取 PCB 数据：器件、板框、焊盘网络、网络表 */
export function extractPcb(project) {
  const boards = [];
  const components = [];
  const outlines = [];
  const padNets = [];
  const nets = [];

  for (const file of project.pcbFiles) {
    for (const doc of file.docs) {
      if (!isPcbDoc(doc)) continue;
      const board = {
        file: file.rel,
        uuid: doc.uuid,
        components: [],
        outlines: [],
        padNets: [],
        nets: []
      };
      for (const rec of doc.records) {
        const body = rec.body || {};
        if (rec.type === 'COMPONENT') {
          const attrs = attrMapFromRecords(doc.records, rec.id);
          const deviceRaw = attrs.DeviceName || (body.attrs && body.attrs.DeviceName);
          const comp = {
            kind: 'pcb',
            file: file.rel,
            boardUuid: doc.uuid,
            id: rec.id,
            line: rec.line,
            x: body.x,
            y: body.y,
            angle: body.angle,
            layerId: body.layerId,
            attrs,
            designator: pickAttr(attrs, ['Designator']),
            footprintUuid: pickAttr(attrs, ['Footprint']),
            deviceName: parseDeviceName(deviceRaw)
          };
          board.components.push(comp);
          components.push(comp);
        } else if (rec.type === 'POLY') {
          const layerId = Number(body.layerId);
          if (layerId === 11) {
            const outline = { file: file.rel, boardUuid: doc.uuid, id: rec.id, line: rec.line, path: body.path || [] };
            board.outlines.push(outline);
            outlines.push(outline);
          }
        } else if (rec.type === 'PAD_NET') {
          const pn = {
            file: file.rel,
            boardUuid: doc.uuid,
            id: rec.id,
            line: rec.line,
            net: body.padNet === undefined || body.padNet === null ? '' : String(body.padNet),
            ref: parsePadNetId(rec.id)
          };
          board.padNets.push(pn);
          padNets.push(pn);
        } else if (rec.type === 'NET') {
          const netName = parseNetId(rec.id);
          const net = { file: file.rel, boardUuid: doc.uuid, id: rec.id, line: rec.line, name: netName };
          board.nets.push(net);
          nets.push(net);
        }
      }
      boards.push(board);
    }
  }

  return { boards, components, outlines, padNets, nets };
}

/** PAD_NET 的 id 形如 ["PAD_NET","<componentId>","2","e7"] */
function parsePadNetId(id) {
  if (typeof id !== 'string') return null;
  try {
    const arr = JSON.parse(id);
    if (Array.isArray(arr) && arr.length >= 4) {
      return { type: arr[0], componentId: arr[1], padNumber: arr[2], padLocalId: arr[3] };
    }
  } catch {
    // 忽略解析失败，规则层会把无法解析的 id 当成缺失证据
  }
  return null;
}

/** NET 的 id 形如 ["NET","VCC"] */
function parseNetId(id) {
  if (typeof id !== 'string') return '';
  try {
    const arr = JSON.parse(id);
    if (Array.isArray(arr) && arr.length >= 2) return String(arr[1]);
  } catch {
    // 忽略
  }
  return id;
}
