// 体检规则引擎：每条规则返回若干 finding（含规则编号、级别、证据位置）。
import { isPlacedComponent } from './extract.js';
import { buildConnectivity } from './connectivity.js';
import { analyzeElectrical } from './electrical.js';

const LCSC_PART_RE = /^C\d+$/i;

function finding(ruleId, severity, message, evidence = {}) {
  return { ruleId, severity, message, evidence };
}

function loc(file, line) {
  return line ? `${file}:${line}` : file;
}

/** 点到多边形内部的判断（射线法），path 为 [x0,y0,"L",x1,y1,...] 或 [x0,y0,x1,y1,...] */
function pointInPolygon(px, py, path) {
  // 先把路径里的命令字（如 "L"）过滤掉，剩下的数字两两配对成顶点
  const nums = path.filter((v) => typeof v === 'number');
  const pts = [];
  for (let i = 0; i + 1 < nums.length; i += 2) {
    pts.push([nums[i], nums[i + 1]]);
  }
  if (pts.length < 3) return null;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0], yi = pts[i][1];
    const xj = pts[j][0], yj = pts[j][1];
    const intersect = ((yi > py) !== (yj > py)) && (px < ((xj - xi) * (py - yi)) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

/** 规则定义：id / title / severity / category / run(ctx) */
export const RULES = [
  {
    id: 'S001',
    title: '工程索引文件有效',
    severity: 'FAIL',
    category: '工程结构',
    run(ctx) {
      if (ctx.project.indexError) {
        return [finding('S001', 'FAIL', '工程索引不是合法 JSON：' + ctx.project.indexError.message, {
          file: ctx.project.indexRel
        })];
      }
      return [];
    }
  },
  {
    id: 'S002',
    title: '记录行格式合法',
    severity: 'FAIL',
    category: '工程结构',
    run(ctx) {
      return ctx.project.parseErrors.map((e) =>
        finding('S002', 'FAIL', `记录行格式错误（${e.code}）：${e.message}`, { file: e.file, line: e.line })
      );
    }
  },
  {
    id: 'S003',
    title: '存在原理图与 PCB 源文件',
    severity: 'WARN',
    category: '工程结构',
    run(ctx) {
      const out = [];
      if (ctx.project.schFiles.length === 0) {
        out.push(finding('S003', 'WARN', '工程内没有原理图源文件（.esch2）', { file: ctx.project.indexRel }));
      }
      if (ctx.project.pcbFiles.length === 0) {
        out.push(finding('S003', 'WARN', '工程内没有 PCB 源文件（.epcb2）', { file: ctx.project.indexRel }));
      }
      return out;
    }
  },
  {
    id: 'S004',
    title: '同一文档内记录 id 不重复',
    severity: 'FAIL',
    category: '工程结构',
    run(ctx) {
      const out = [];
      for (const file of ctx.project.sourceFiles) {
        for (const doc of file.docs) {
          const seen = new Map();
          for (const rec of doc.records) {
            if (rec.id === undefined || rec.id === null) continue;
            const key = String(rec.id);
            if (seen.has(key)) {
              out.push(finding('S004', 'FAIL', `记录 id 重复：${key}（首次出现在第 ${seen.get(key)} 行）`, {
                file: file.rel,
                line: rec.line
              }));
            } else {
              seen.set(key, rec.line);
            }
          }
        }
      }
      return out;
    }
  },
  {
    id: 'B001',
    title: '器件位号不重复',
    severity: 'FAIL',
    category: '器件/BOM',
    run(ctx) {
      const out = [];
      const seen = new Map();
      for (const comp of ctx.sch.components) {
        if (!isPlacedComponent(comp)) continue;
        const d = comp.designator;
        if (!d) continue;
        if (seen.has(d)) {
          out.push(finding('B001', 'FAIL', `位号 ${d} 重复`, {
            file: comp.file,
            line: comp.line,
            refdes: d
          }));
        } else {
          seen.set(d, comp);
        }
      }
      return out;
    }
  },
  {
    id: 'B002',
    title: '器件具备位号',
    severity: 'FAIL',
    category: '器件/BOM',
    run(ctx) {
      const out = [];
      for (const comp of ctx.sch.components) {
        if (!isPlacedComponent(comp)) continue;
        if (!comp.designator) {
          out.push(finding('B002', 'FAIL', `器件缺少位号（器件名：${comp.deviceName || comp.value || '未知'}）`, {
            file: comp.file,
            line: comp.line
          }));
        }
      }
      return out;
    }
  },
  {
    id: 'B003',
    title: '器件具备立创编号',
    severity: 'WARN',
    category: '器件/BOM',
    run(ctx) {
      const out = [];
      for (const comp of ctx.sch.components) {
        if (!isPlacedComponent(comp)) continue;
        const sp = comp.supplierPart;
        if (!sp || !LCSC_PART_RE.test(sp)) {
          out.push(finding('B003', 'WARN', `器件 ${comp.designator || '(无位号)'} 缺少有效的立创编号（当前值：${sp || '空'}）`, {
            file: comp.file,
            line: comp.line,
            refdes: comp.designator
          }));
        }
      }
      return out;
    }
  },
  {
    id: 'B004',
    title: '器件具备封装',
    severity: 'FAIL',
    category: '器件/BOM',
    run(ctx) {
      const out = [];
      for (const comp of ctx.sch.components) {
        if (!isPlacedComponent(comp)) continue;
        if (!comp.footprint) {
          out.push(finding('B004', 'FAIL', `器件 ${comp.designator || '(无位号)'} 缺少封装`, {
            file: comp.file,
            line: comp.line,
            refdes: comp.designator
          }));
        }
      }
      return out;
    }
  },
  {
    id: 'B005',
    title: '器件具备器件名或值',
    severity: 'WARN',
    category: '器件/BOM',
    run(ctx) {
      const out = [];
      for (const comp of ctx.sch.components) {
        if (!isPlacedComponent(comp)) continue;
        if (!comp.value && !comp.deviceName) {
          out.push(finding('B005', 'WARN', `器件 ${comp.designator || '(无位号)'} 缺少器件名/值`, {
            file: comp.file,
            line: comp.line,
            refdes: comp.designator
          }));
        }
      }
      return out;
    }
  },
  {
    id: 'P001',
    title: 'PCB 存在板框',
    severity: 'FAIL',
    category: 'PCB',
    run(ctx) {
      const out = [];
      for (const board of ctx.pcb.boards) {
        if (board.outlines.length === 0) {
          out.push(finding('P001', 'FAIL', 'PCB 缺少板框（layerId=11 的 POLY 记录）', { file: board.file }));
        }
      }
      return out;
    }
  },
  {
    id: 'P002',
    title: 'PCB 器件位于板框内',
    severity: 'FAIL',
    category: 'PCB',
    run(ctx) {
      const out = [];
      for (const board of ctx.pcb.boards) {
        if (board.outlines.length === 0) continue;
        const outline = board.outlines[0];
        for (const comp of board.components) {
          if (typeof comp.x !== 'number' || typeof comp.y !== 'number') continue;
          const inside = pointInPolygon(comp.x, comp.y, outline.path);
          if (inside === false) {
            out.push(finding('P002', 'FAIL', `器件 ${comp.designator || '(无位号)'} 位于板框外（x=${comp.x}, y=${comp.y}）`, {
              file: comp.file,
              line: comp.line,
              refdes: comp.designator
            }));
          }
        }
      }
      return out;
    }
  },
  {
    id: 'P003',
    title: 'PCB 位号不重复且存在',
    severity: 'FAIL',
    category: 'PCB',
    run(ctx) {
      const out = [];
      const seen = new Map();
      for (const comp of ctx.pcb.components) {
        if (!comp.designator) {
          out.push(finding('P003', 'FAIL', 'PCB 器件缺少位号', { file: comp.file, line: comp.line }));
          continue;
        }
        if (seen.has(comp.designator)) {
          out.push(finding('P003', 'FAIL', `PCB 位号 ${comp.designator} 重复`, {
            file: comp.file,
            line: comp.line,
            refdes: comp.designator
          }));
        } else {
          seen.set(comp.designator, comp);
        }
      }
      return out;
    }
  },
  {
    id: 'P004',
    title: '焊盘网络映射有效',
    severity: 'WARN',
    category: 'PCB',
    run(ctx) {
      const out = [];
      for (const pn of ctx.pcb.padNets) {
        if (!pn.net) {
          out.push(finding('P004', 'WARN', 'PAD_NET 记录的网络名为空', { file: pn.file, line: pn.line }));
        }
        if (!pn.ref) {
          out.push(finding('P004', 'WARN', `PAD_NET 记录的 id 无法解析：${pn.id}`, { file: pn.file, line: pn.line }));
        }
      }
      return out;
    }
  },
  {
    id: 'X001',
    title: '原理图与 PCB 位号集合一致',
    severity: 'FAIL',
    category: '一致性',
    run(ctx) {
      const schSet = new Set(
        ctx.sch.components.filter(isPlacedComponent).map((c) => c.designator).filter(Boolean)
      );
      const pcbSet = new Set(ctx.pcb.components.map((c) => c.designator).filter(Boolean));
      const out = [];
      for (const d of schSet) {
        if (!pcbSet.has(d)) {
          out.push(finding('X001', 'FAIL', `位号 ${d} 在原理图中存在，但 PCB 中没有`, {
            file: ctx.project.pcbFiles[0] ? ctx.project.pcbFiles[0].rel : ctx.project.indexRel
          }));
        }
      }
      for (const d of pcbSet) {
        if (!schSet.has(d)) {
          out.push(finding('X001', 'FAIL', `位号 ${d} 在 PCB 中存在，但原理图中没有`, {
            file: ctx.project.pcbFiles[0] ? ctx.project.pcbFiles[0].rel : ctx.project.indexRel
          }));
        }
      }
      return out;
    }
  },
  {
    id: 'X002',
    title: '焊盘网络名在 PCB 网络表中存在',
    severity: 'WARN',
    category: '一致性',
    run(ctx) {
      const out = [];
      for (const board of ctx.pcb.boards) {
        const netNames = new Set(board.nets.map((n) => n.name).filter(Boolean));
        if (netNames.size === 0) continue;
        for (const pn of board.padNets) {
          if (pn.net && !netNames.has(pn.net)) {
            out.push(finding('X002', 'WARN', `焊盘网络 ${pn.net} 未出现在 PCB NET 记录中`, {
              file: pn.file,
              line: pn.line
            }));
          }
        }
      }
      return out;
    }
  },
  {
    id: 'W001',
    title: '导线端点已连接',
    severity: 'WARN',
    category: '原理图连接',
    run(ctx) {
      return ctx.connectivity.danglingWireEndpoints.map((d) =>
        finding('W001', 'WARN', `导线端点悬空（x=${d.x}, y=${d.y}），未连接任何引脚、标签或其它导线端点`, {
          file: d.file
        })
      );
    }
  },
  {
    id: 'W002',
    title: '器件引脚已连接',
    severity: 'WARN',
    category: '原理图连接',
    run(ctx) {
      return ctx.connectivity.unconnectedPins.map((p) =>
        finding('W002', 'WARN', `器件 ${p.designator || '(无位号)'} 的引脚 ${p.pinNumber} 未连接（x=${p.x}, y=${p.y}）`, {
          file: p.file,
          refdes: p.designator
        })
      );
    }
  },
  {
    id: 'W003',
    title: '不存在无名单端网络',
    severity: 'WARN',
    category: '原理图连接',
    run(ctx) {
      return ctx.connectivity.singlePinNets.map((n) =>
        finding('W003', 'WARN', `器件 ${n.designator || '(无位号)'} 的引脚 ${n.pinNumber} 所在网络只连接了一个引脚且没有网络标签`, {
          file: n.file,
          refdes: n.designator
        })
      );
    }
  },
  {
    id: 'W004',
    title: '器件符号定义存在',
    severity: 'WARN',
    category: '原理图连接',
    run(ctx) {
      return ctx.connectivity.missingSymbols.map((m) =>
        finding('W004', 'WARN', m.message, { file: m.file, line: m.line, refdes: m.refdes })
      );
    }
  },
  {
    id: 'E001',
    title: 'LED 限流电阻与电流核算',
    severity: 'FAIL',
    category: '电气核算',
    run(ctx) {
      const electrical = ctx.electrical || analyzeElectrical({ sch: ctx.sch, connectivity: ctx.connectivity });
      return electrical.findings.filter((f) => f.ruleId === 'E001');
    }
  },
  {
    id: 'E002',
    title: '电阻功率余量核算',
    severity: 'WARN',
    category: '电气核算',
    run(ctx) {
      const electrical = ctx.electrical || analyzeElectrical({ sch: ctx.sch, connectivity: ctx.connectivity });
      return electrical.findings.filter((f) => f.ruleId === 'E002');
    }
  }
];

export const RULE_MAP = new Map(RULES.map((r) => [r.id, r]));

/**
 * 运行全部规则，返回 { findings, ruleResults }。
 * strict=true 时 WARN 也按 FAIL 处理（退出码 1）。
 */
export function runRules(ctx, { strict = false } = {}) {
  const connectivity = ctx.connectivity || buildConnectivity(ctx.sch);
  const electrical = ctx.electrical || analyzeElectrical({ sch: ctx.sch, connectivity });
  const enriched = { ...ctx, connectivity, electrical };
  const findings = [];
  const ruleResults = [];
  for (const rule of RULES) {
    let results = [];
    try {
      results = rule.run(enriched) || [];
    } catch (err) {
      results = [finding(rule.id, 'FAIL', `规则执行异常：${err.message}`, { file: ctx.project.indexRel })];
    }
    for (const f of results) findings.push(f);
    let status = 'PASS';
    if (results.some((f) => f.severity === 'FAIL' || (strict && f.severity === 'WARN'))) {
      status = 'FAIL';
    } else if (results.some((f) => f.severity === 'WARN')) {
      status = 'WARN';
    }
    ruleResults.push({ id: rule.id, title: rule.title, severity: rule.severity, category: rule.category, status, findings: results });
  }
  return { findings, ruleResults };
}
