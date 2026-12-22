// 本地可视化工作台：零依赖 HTTP 服务，把离线体检结果渲染成可交互的原理图/PCB 预览、
// 规则定位、电气核算与副本改版面板。只读分析工程，写操作只在改版副本上进行。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { analyzeProject } from './analyze.js';
import { reviseProject } from './revise.js';
import { formatMarkdown, formatHuman } from './report.js';
import { isPlacedComponent } from './extract.js';
import { computePinPoint } from './connectivity.js';
import { InputError } from './project.js';
import { CliError } from './cli-client.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const VERSION = '0.2.0';
const NET_COLORS = ['#5eead4', '#7dd3fc', '#fbbf24', '#f472b6', '#a78bfa', '#86efac', '#fb923c', '#93c5fd', '#f87171', '#c4b5fd'];

function netColorFor(name, map) {
  const key = name || '';
  if (!key) return '#7c8da6';
  if (/^(GND|VSS|GROUND)$/i.test(key)) return '#64748b';
  if (/VCC|VDD|5V|3V3|VBUS/i.test(key)) return '#fb7185';
  if (!map.has(key)) map.set(key, NET_COLORS[map.size % NET_COLORS.length]);
  return map.get(key);
}

function transformPoint(x, y) {
  return [Math.round(Number(x) * 100) / 100, Math.round(-Number(y) * 100) / 100];
}

function boundsOf(points, padRatio = 0.12) {
  if (!points.length) return { x: 0, y: 0, w: 480, h: 320 };
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of points) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  if (!Number.isFinite(minX)) return { x: 0, y: 0, w: 480, h: 320 };
  const w = Math.max(maxX - minX, 120);
  const h = Math.max(maxY - minY, 80);
  const pad = Math.max(36, Math.max(w, h) * padRatio);
  return {
    x: Math.round((minX - pad) * 100) / 100,
    y: Math.round((minY - pad) * 100) / 100,
    w: Math.round((w + pad * 2) * 100) / 100,
    h: Math.round((h + pad * 2) * 100) / 100
  };
}

function polygonFromPath(rawPath) {
  const nums = (rawPath || []).filter((v) => typeof v === 'number');
  const pts = [];
  for (let i = 0; i + 1 < nums.length; i += 2) {
    pts.push(transformPoint(nums[i], nums[i + 1]));
  }
  return pts;
}

function pointInPolygon(px, py, pts) {
  if (!pts || pts.length < 3) return null;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0], yi = pts[i][1];
    const xj = pts[j][0], yj = pts[j][1];
    const intersect = ((yi > py) !== (yj > py)) && (px < ((xj - xi) * (py - yi)) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

/** 构建前端渲染需要的视图模型（坐标已转成 SVG 坐标：y 轴翻转） */
function buildViewModel(analysis) {
  const { project, sch, pcb, connectivity, report, electrical } = analysis;
  const findings = report.findings;
  const netColorMap = new Map();
  const designatorFindings = new Map();
  const addFindingRef = (ref, f) => {
    if (!ref) return;
    if (!designatorFindings.has(ref)) designatorFindings.set(ref, []);
    designatorFindings.get(ref).push({ ruleId: f.ruleId, severity: f.severity, message: f.message });
  };
  for (const f of findings) {
    if (f.evidence) {
      addFindingRef(f.evidence.refdes, f);
      addFindingRef(f.evidence.relatedRefdes, f);
    }
  }
  const severityOf = (ref) => {
    const list = designatorFindings.get(ref) || [];
    if (list.some((f) => f.severity === 'FAIL')) return 'FAIL';
    if (list.some((f) => f.severity === 'WARN')) return 'WARN';
    return null;
  };

  // 每个网络的引脚集合（用于引脚着色与检查器）
  const nets = connectivity.nets.map((n) => {
    const color = netColorFor(n.name, netColorMap);
    return {
      name: n.name,
      pageFile: n.pageFile,
      color,
      pins: n.pins.map((p) => ({ designator: p.designator, pinNumber: p.pinNumber, x: p.x, y: p.y })),
      flags: n.flags,
      labels: n.labels
    };
  });

  // 页面内线段按网络着色
  const pageSegments = new Map();
  for (const net of connectivity.nets) {
    const color = netColorFor(net.name, netColorMap);
    if (!pageSegments.has(net.pageFile)) pageSegments.set(net.pageFile, []);
    for (const seg of net.segments || []) {
      const [x1, y1] = transformPoint(seg.x1, seg.y1);
      const [x2, y2] = transformPoint(seg.x2, seg.y2);
      pageSegments.get(net.pageFile).push({ x1, y1, x2, y2, net: net.name, color });
    }
  }

  // 网络标签 / 网络标识的颜色
  const netColorByName = new Map();
  for (const net of connectivity.nets) {
    if (net.name) netColorByName.set(net.name, netColorFor(net.name, netColorMap));
  }
  for (const flag of sch.netFlags) {
    if (flag.name && !netColorByName.has(flag.name)) netColorByName.set(flag.name, netColorFor(flag.name, netColorMap));
  }
  for (const label of sch.netLabels) {
    if (label.value && !netColorByName.has(label.value)) netColorByName.set(label.value, netColorFor(label.value, netColorMap));
  }

  const pinNetMap = new Map();
  for (const net of nets) {
    for (const p of net.pins) {
      pinNetMap.set(`${p.designator}.${p.pinNumber}`, { name: net.name, color: net.color });
    }
  }

  const pages = [];
  for (const page of sch.pages) {
    const comps = [];
    const points = [];
    for (const comp of page.components) {
      if (comp.isNetFlag) continue;
      if (!isPlacedComponent(comp)) continue;
      const symbol = comp.symbolUuid ? sch.symbols[comp.symbolUuid] : null;
      const rawPins = symbol ? symbol.pins.filter((p) => p.partId === comp.partId) : [];
      const pins = rawPins.map((pin) => {
        const [px, py] = computePinPoint(comp, pin);
        const [tx, ty] = transformPoint(px, py);
        points.push([tx, ty]);
        const pn = pinNetMap.get(`${comp.designator}.${pin.number || pin.id}`) || null;
        return {
          number: pin.number || pin.id,
          name: pin.name || '',
          x: tx,
          y: ty,
          net: pn ? pn.name : '',
          color: pn ? pn.color : ''
        };
      });
      const [cx0, cy0] = transformPoint(comp.x, comp.y);
      points.push([cx0, cy0]);
      let body;
      if (pins.length >= 2) {
        const xs = pins.map((p) => p.x);
        const ys = pins.map((p) => p.y);
        const minX = Math.min(...xs), maxX = Math.max(...xs);
        const minY = Math.min(...ys), maxY = Math.max(...ys);
        const spanX = maxX - minX;
        const spanY = maxY - minY;
        const bcx = (minX + maxX) / 2;
        const bcy = (minY + maxY) / 2;
        const bw = spanX >= 24 ? Math.max(20, spanX - 16) : 34;
        const bh = spanY >= 24 ? Math.max(20, spanY - 16) : 34;
        body = { cx: bcx, cy: bcy, w: bw, h: bh };
      } else if (pins.length === 1) {
        body = { cx: cx0, cy: cy0, w: 46, h: 32 };
      } else {
        body = { cx: cx0, cy: cy0, w: 78, h: 46 };
      }
      const isHorizontal = body.w >= body.h;
      const labelX = isHorizontal ? body.cx : body.cx + body.w / 2 + 10;
      const labelY = isHorizontal ? body.cy - body.h / 2 - 10 : body.cy - 1;
      comps.push({
        id: comp.id,
        designator: comp.designator || '(无位号)',
        value: comp.value || '',
        lcsc: comp.supplierPart || '',
        footprint: comp.footprint || '',
        deviceName: comp.deviceName || '',
        partId: comp.partId || '',
        rotation: comp.rotation || 0,
        isMirror: Boolean(comp.isMirror),
        x: cx0,
        y: cy0,
        body,
        labelX,
        labelY,
        pins,
        findings: designatorFindings.get(comp.designator) || [],
        severity: severityOf(comp.designator),
        attrs: comp.attrs || {}
      });
    }

    const flags = [];
    for (const flag of page.netFlags) {
      const [tx, ty] = transformPoint(flag.x, flag.y);
      points.push([tx, ty]);
      flags.push({ id: flag.id, name: flag.name, x: tx, y: ty, color: netColorByName.get(flag.name) || '#94a3b8' });
    }

    const labels = [];
    for (const nl of page.netLabels) {
      if (typeof nl.x !== 'number' || typeof nl.y !== 'number') continue;
      const [tx, ty] = transformPoint(nl.x, nl.y);
      points.push([tx, ty]);
      labels.push({ id: nl.id, value: nl.value, x: tx, y: ty, color: netColorByName.get(nl.value) || '#94a3b8' });
    }

    // 线段：优先用带网络的线段，其余悬空线段单独保留
    const wires = pageSegments.get(page.file) || [];
    const usedSeg = new Set(wires.map((w) => `${w.x1},${w.y1},${w.x2},${w.y2}`));
    const looseWires = [];
    for (const l of page.lines) {
      if ([l.startX, l.startY, l.endX, l.endY].some((v) => typeof v !== 'number')) continue;
      const [x1, y1] = transformPoint(l.startX, l.startY);
      const [x2, y2] = transformPoint(l.endX, l.endY);
      points.push([x1, y1], [x2, y2]);
      const keyA = `${x1},${y1},${x2},${y2}`;
      const keyB = `${x2},${y2},${x1},${y1}`;
      if (!usedSeg.has(keyA) && !usedSeg.has(keyB)) {
        looseWires.push({ x1, y1, x2, y2, net: '', color: '#64748b' });
      }
    }
    for (const w of wires) points.push([w.x1, w.y1], [w.x2, w.y2]);

    pages.push({
      file: page.file,
      uuid: page.uuid,
      empty: comps.length === 0 && flags.length === 0 && labels.length === 0 && wires.length === 0 && looseWires.length === 0,
      viewBox: boundsOf(points),
      components: comps,
      flags,
      labels,
      wires: [...wires, ...looseWires]
    });
  }

  const boards = [];
  for (const board of pcb.boards) {
    const outline = board.outlines.length > 0 ? polygonFromPath(board.outlines[0].path) : [];
    const outlineBounds = outline.length > 0 ? boundsOf(outline, 0.08) : null;
    const comps = [];
    const points = [...outline];
    for (const comp of board.components) {
      if (typeof comp.x !== 'number' || typeof comp.y !== 'number') continue;
      const [tx, ty] = transformPoint(comp.x, comp.y);
      points.push([tx, ty]);
      const inside = outline.length > 0 ? pointInPolygon(tx, ty, outline) : null;
      const outOfBounds = inside === false;
      let dx = tx, dy = ty, clamped = false;
      if (outOfBounds && outlineBounds) {
        const padX = outlineBounds.w * 0.06;
        const padY = outlineBounds.h * 0.06;
        dx = clamp(tx, outlineBounds.x + padX, outlineBounds.x + outlineBounds.w - padX);
        dy = clamp(ty, outlineBounds.y + padY, outlineBounds.y + outlineBounds.h - padY);
        clamped = true;
      }
      comps.push({
        id: comp.id,
        designator: comp.designator || '(无位号)',
        x: tx,
        y: ty,
        displayX: dx,
        displayY: dy,
        clamped,
        inside,
        outOfBounds,
        angle: comp.angle || 0,
        layerId: comp.layerId,
        footprintUuid: comp.footprintUuid || '',
        findings: designatorFindings.get(comp.designator) || [],
        severity: severityOf(comp.designator)
      });
    }
    const compPoints = comps.filter((c) => !c.outOfBounds).map((c) => [c.x, c.y]);
    const viewBox = outlineBounds || boundsOf(compPoints, 0.2);
    const padNets = board.padNets.map((pn) => {
      const comp = board.components.find((c) => c.id === (pn.ref && pn.ref.componentId));
      return {
        net: pn.net,
        designator: comp ? comp.designator : '',
        padNumber: pn.ref ? pn.ref.padNumber : '',
        color: netColorFor(pn.net, netColorMap)
      };
    });
    boards.push({
      file: board.file,
      uuid: board.uuid,
      empty: comps.length === 0 && outline.length === 0,
      viewBox,
      outline,
      components: comps,
      padNets,
      nets: board.nets.map((n) => n.name).filter(Boolean)
    });
  }

  // 电气核算补充器件定位信息
  const compByRef = new Map();
  for (const comp of sch.components) {
    if (isPlacedComponent(comp) && comp.designator && !compByRef.has(comp.designator)) compByRef.set(comp.designator, comp);
  }
  const electricalView = {
    limits: electrical ? electrical.limits : null,
    leds: (electrical ? electrical.leds : []).map((led) => ({
      ...led,
      resistorValue: led.resistorRefdes && compByRef.get(led.resistorRefdes)
        ? (compByRef.get(led.resistorRefdes).value || compByRef.get(led.resistorRefdes).deviceName || '')
        : led.resistorValue
    })),
    resistors: electrical ? electrical.resistors : []
  };

  return {
    project: { dir: project.dir, index: project.indexRel, fingerprint: project.fingerprint },
    report,
    view: {
      schematic: { pages },
      pcb: { boards },
      nets,
      electrical: electricalView
    }
  };
}

function openInBrowser(url) {
  try {
    if (process.platform === 'win32') {
      const child = spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true });
      child.unref();
    } else if (process.platform === 'darwin') {
      const child = spawn('open', [url], { detached: true, stdio: 'ignore' });
      child.unref();
    } else {
      const child = spawn('xdg-open', [url], { detached: true, stdio: 'ignore' });
      child.unref();
    }
  } catch {
    // 打不开浏览器时仍打印 URL，用户可手动访问
  }
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 2 * 1024 * 1024) {
        reject(new Error('BODY_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export async function startWorkbench({ projects, port = 4173, open = true, strict = false }) {
  if (!Array.isArray(projects) || projects.length === 0) {
    throw new InputError('PROJECT_ARG_MISSING', 'workbench 需要至少一个工程路径');
  }
  const cache = new Map();
  const projectMeta = [];
  // 先分析一遍，确保路径有效且错误尽早暴露
  for (const input of projects) {
    const analysis = analyzeProject(input, { strict });
    const index = projectMeta.length;
    cache.set(index, analysis);
    const baseName = path.basename(analysis.project.dir);
    const parentName = path.basename(path.dirname(analysis.project.dir));
    projectMeta.push({
      index,
      name: baseName,
      label: parentName ? `${parentName}/${baseName}` : baseName,
      dir: analysis.project.dir,
      indexRel: analysis.project.indexRel,
      status: analysis.report.summary.status
    });
  }

  const uiFile = path.join(here, 'workbench-ui.html');

  function getAnalysis(index) {
    const i = Number.isInteger(index) && index >= 0 && index < projectMeta.length ? index : 0;
    if (!cache.has(i)) cache.set(i, analyzeProject(projects[i], { strict }));
    return { index: i, analysis: cache.get(i) };
  }

  function buildState(index) {
    const { index: i, analysis } = getAnalysis(index);
    const vm = buildViewModel(analysis);
    return {
      tool: 'lceda-preflight',
      version: VERSION,
      generatedAt: new Date().toISOString(),
      strict,
      projects: projectMeta,
      current: { index: i, ...vm }
    };
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
        const html = fs.readFileSync(uiFile, 'utf8');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(html);
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/health') {
        sendJson(res, 200, { ok: true, tool: 'lceda-preflight', version: VERSION, projects: projectMeta.length });
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/state') {
        const p = Number(url.searchParams.get('p') || 0);
        sendJson(res, 200, buildState(p));
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/report') {
        const p = Number(url.searchParams.get('p') || 0);
        const format = url.searchParams.get('format') || 'json';
        const { analysis } = getAnalysis(p);
        const name = path.basename(analysis.project.dir);
        if (format === 'md' || format === 'markdown') {
          const text = formatMarkdown(analysis.report);
          res.writeHead(200, {
            'Content-Type': 'text/markdown; charset=utf-8',
            'Content-Disposition': `attachment; filename="${encodeURIComponent(name)}-preflight.md"`,
            'Cache-Control': 'no-store'
          });
          res.end(text);
        } else if (format === 'txt') {
          const text = formatHuman(analysis.report);
          res.writeHead(200, {
            'Content-Type': 'text/plain; charset=utf-8',
            'Content-Disposition': `attachment; filename="${encodeURIComponent(name)}-preflight.txt"`,
            'Cache-Control': 'no-store'
          });
          res.end(text);
        } else {
          const text = JSON.stringify(analysis.report, null, 2);
          res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Disposition': `attachment; filename="${encodeURIComponent(name)}-preflight.json"`,
            'Cache-Control': 'no-store'
          });
          res.end(text);
        }
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/revise') {
        const raw = await readBody(req);
        let body = {};
        try {
          body = JSON.parse(raw || '{}');
        } catch {
          sendJson(res, 400, { ok: false, error: { code: 'BAD_JSON', message: '请求体不是合法 JSON' } });
          return;
        }
        const refdes = String(body.refdes || '').trim();
        const target = String(body.target || '').trim();
        const p = Number.isInteger(body.project) ? body.project : 0;
        if (!refdes || !target) {
          sendJson(res, 400, { ok: false, error: { code: 'ARGS_MISSING', message: '需要提供位号和目标料' } });
          return;
        }
        const { analysis } = getAnalysis(p);
        const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'lceda-preflight-wb-'));
        const outDir = path.join(tmpBase, path.basename(analysis.project.dir) + '-revised');
        try {
          const { result, exitCode } = reviseProject({
            projectInput: analysis.project.dir,
            refdes,
            target,
            outDir,
            strict
          });
          sendJson(res, 200, { ok: true, exitCode, result });
        } catch (err) {
          const code = err instanceof InputError || err instanceof CliError ? err.code : 'REVISE_ERROR';
          sendJson(res, 200, { ok: false, error: { code, message: err && err.message ? err.message : String(err) } });
        }
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/revise/preview') {
        const p = Number(url.searchParams.get('p') || 0);
        const refdes = url.searchParams.get('ref') || '';
        const { analysis } = getAnalysis(p);
        const comp = analysis.sch.components.find((c) => isPlacedComponent(c) && c.designator === refdes);
        if (!comp) {
          sendJson(res, 404, { ok: false, error: { code: 'REFDES_NOT_FOUND', message: `找不到位号 ${refdes}` } });
          return;
        }
        const related = analysis.connectivity.nets
          .filter((n) => n.pins.some((pin) => pin.designator === refdes))
          .map((n) => ({ name: n.name, pins: n.pins.map((pin) => `${pin.designator}.${pin.pinNumber}`) }));
        sendJson(res, 200, {
          ok: true,
          refdes,
          component: {
            designator: comp.designator,
            value: comp.value,
            lcsc: comp.supplierPart,
            footprint: comp.footprint,
            deviceName: comp.deviceName
          },
          nets: related
        });
        return;
      }
      sendJson(res, 404, { ok: false, error: { code: 'NOT_FOUND', message: '未知接口：' + url.pathname } });
    } catch (err) {
      sendJson(res, 500, { ok: false, error: { code: 'SERVER_ERROR', message: err && err.message ? err.message : String(err) } });
    }
  });

  const actualPort = await listenWithFallback(server, port);
  const url = `http://127.0.0.1:${actualPort}/`;
  if (open) openInBrowser(url);

  const waitForClose = () =>
    new Promise((resolve) => {
      let closed = false;
      const done = () => {
        if (closed) return;
        closed = true;
        resolve(0);
      };
      server.on('close', done);
      const stop = () => {
        try {
          server.close();
        } catch {
          done();
        }
        setTimeout(done, 500).unref();
      };
      process.once('SIGINT', stop);
      process.once('SIGTERM', stop);
    });

  return { url, port: actualPort, server, waitForClose };
}

function listenWithFallback(server, startPort) {
  return new Promise((resolve, reject) => {
    let port = startPort;
    let attempts = 0;
    const tryListen = () => {
      server.once('error', (err) => {
        if (err && err.code === 'EADDRINUSE' && attempts < 30) {
          attempts += 1;
          port += 1;
          tryListen();
        } else {
          reject(err);
        }
      });
      server.listen(port, '127.0.0.1', () => {
        const addr = server.address();
        resolve(addr && typeof addr === 'object' ? addr.port : port);
      });
    };
    tryListen();
  });
}
