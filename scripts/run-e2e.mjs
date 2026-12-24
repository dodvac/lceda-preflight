// 交付级端到端自检（纯离线、零 GUI 窗口、零 taskkill，任何装有 Node >= 22 的机器均可直接复现）
// 验证链路：语法解析 → 全量单元测试 → 3 个 CLI 案例端到端子进程 → 当前版本 .eext 安装包结构完整性
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const steps = [];

function run(label, args) {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  const ms = Date.now() - t0;
  const ok = r.status === 0;
  steps.push({ label, ok, exitCode: r.status, ms });
  console.log(`${ok ? '[PASS]' : '[FAIL]'} ${label} (${ms}ms, exit=${r.status})`);
  if (!ok) {
    process.stdout.write((r.stdout || '').slice(-3000));
    process.stderr.write((r.stderr || '').slice(-3000));
  }
}

for (const f of ['extension/iframe/core.js', 'extension/iframe/app.js', 'extension/iframe/ai.js', 'src/cli.js', 'src/plan/run-plan.js']) {
  run(`语法检查 ${f}`, ['--check', path.join(ROOT, f)]);
}

run('全量单元测试（node --test test/*.test.js）', ['--test', ...fs.readdirSync(path.join(ROOT, 'test')).filter((f) => f.endsWith('.test.js')).sort().map((f) => `test/${f}`)]);
run('3 个可复现测试案例（cases/run-cases.mjs）', ['cases/run-cases.mjs']);

// .eext（ZIP）中心目录解析与关键文件字节核对，纯 Node 内置 Buffer 实现，无第三方依赖
const eextPath = path.join(ROOT, 'release', `lceda-preflight-${pkg.version}.eext`);
let eextCheck = { path: path.relative(ROOT, eextPath), exists: fs.existsSync(eextPath), ok: false };
if (eextCheck.exists) {
  const buf = fs.readFileSync(eextPath);
  // EOCD 签名 0x06054b50 从尾部检索
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd >= 0) {
    const count = buf.readUInt16LE(eocd + 10);
    let off = buf.readUInt32LE(eocd + 16);
    const names = [];
    for (let i = 0; i < count; i++) {
      if (buf.readUInt32LE(off) !== 0x02014b50) break;
      const method = buf.readUInt16LE(off + 10);
      const csize = buf.readUInt32LE(off + 20);
      const nlen = buf.readUInt16LE(off + 28);
      const elen = buf.readUInt16LE(off + 30);
      const clen = buf.readUInt16LE(off + 32);
      const lho = buf.readUInt32LE(off + 42);
      const name = buf.subarray(off + 46, off + 46 + nlen).toString('utf8').replace(/\\/g, '/');
      // 读 Local Header 定位数据
      const lnlen = buf.readUInt16LE(lho + 26);
      const lelen = buf.readUInt16LE(lho + 28);
      const dataStart = lho + 30 + lnlen + lelen;
      names.push(name);
      if (name === 'extension.json' && method === 8) {
        const zlib = await import('node:zlib');
        const raw = zlib.inflateRawSync(buf.subarray(dataStart, dataStart + csize)).toString('utf8');
        const manifest = JSON.parse(raw);
        eextCheck.manifestVersion = manifest.version;
        eextCheck.manifestName = manifest.name;
      }
      off += 46 + nlen + elen + clen;
    }
    const required = ['extension.json', 'iframe/index.html', 'iframe/core.js', 'iframe/app.js', 'iframe/ai.js', 'iframe/style.css'];
    eextCheck.entries = count;
    eextCheck.missing = required.filter((r) => !names.includes(r));
    eextCheck.bytes = buf.length;
    eextCheck.ok = eextCheck.missing.length === 0 && eextCheck.manifestVersion === pkg.version;
  }
}
steps.push({ label: '.eext 安装包结构与版本一致性', ok: eextCheck.ok, detail: eextCheck });
console.log(`${eextCheck.ok ? '[PASS]' : '[FAIL]'} .eext 安装包结构与版本一致性 (${eextCheck.bytes || 0} bytes, version=${eextCheck.manifestVersion})`);

const failed = steps.filter((s) => !s.ok);
console.log(`\n端到端自检汇总：${steps.length - failed.length}/${steps.length} 项通过`);
process.exit(failed.length ? 1 : 0);
