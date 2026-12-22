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

function isSchPageDoc(doc) {
  return upper(doc.docType) === 'SCH_PAGE';
}

function isPcbDoc(doc) {
  const t = upper(doc.docType);
  if (t === 'PCB') return true;
  // 兜底：文档里出现 PCB 专有记录类型时也当作 PCB 文档
  return doc.records.some((r) => r.type === 'PAD_NET' || r.type === 'NET');
}

/** 提取原理图数据：图页、器件实例、连线、网络标签 */
export function extractSchematic(project) {
  const pages = [];
  const components = [];
  const wires = [];
  const lines = [];
  const netLabels = [];

  for (const file of project.schFiles) {
    for (const doc of file.docs) {
      if (!isSchPageDoc(doc)) continue;
      const page = {
        file: file.rel,
        uuid: doc.uuid,
        components: [],
        wires: [],
        lines: [],
        netLabels: []
      };
      for (const rec of doc.records) {
        const body = rec.body || {};
        if (rec.type === 'COMPONENT') {
          const attrs = attrMapFromRecords(doc.records, rec.id);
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
            deviceName: pickAttr(attrs, ['DeviceName']) || pickAttr(body.attrs || {}, ['DeviceName']),
            symbolUuid: pickAttr(attrs, ['Symbol']),
            deviceUuid: pickAttr(attrs, ['Device'])
          };
          page.components.push(comp);
          components.push(comp);
        } else if (rec.type === 'WIRE') {
          const w = { file: file.rel, pageUuid: doc.uuid, id: rec.id, line: rec.line, body };
          page.wires.push(w);
          wires.push(w);
        } else if (rec.type === 'LINE') {
          const l = { file: file.rel, pageUuid: doc.uuid, id: rec.id, line: rec.line, body };
          page.lines.push(l);
          lines.push(l);
        } else if (rec.type === 'ATTR') {
          const key = String(body.key || '');
          if (/netlabel|net label|网络标签/i.test(key)) {
            const nl = { file: file.rel, pageUuid: doc.uuid, id: rec.id, line: rec.line, key, value: body.value, x: body.x, y: body.y };
            page.netLabels.push(nl);
            netLabels.push(nl);
          }
        }
      }
      pages.push(page);
    }
  }

  return { pages, components, wires, lines, netLabels };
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
          let deviceName = '';
          if (typeof deviceRaw === 'string') {
            try {
              const parsed = JSON.parse(deviceRaw);
              deviceName = parsed && parsed.name ? String(parsed.name) : deviceRaw;
            } catch {
              deviceName = deviceRaw;
            }
          }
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
            deviceName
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
