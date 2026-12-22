// 工程加载：识别 .eprj3 文件夹工程，只读解析源文件，计算工程指纹。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { parseRecordText, splitDocuments } from './record.js';

/** 输入类错误：对应退出码 2 */
export class InputError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'InputError';
    this.code = code;
  }
}

const SOURCE_EXTENSIONS = ['.esch2', '.epcb2', '.epan2'];

function toPosix(p) {
  return p.split(path.sep).join('/');
}

/** 递归列出目录内全部文件（相对路径，已排序），跳过 .git 等目录 */
function listFiles(rootDir) {
  const out = [];
  const skipDirs = new Set(['.git', 'node_modules', '.svn']);
  function walk(dir) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (skipDirs.has(entry.name)) continue;
        walk(path.join(dir, entry.name));
      } else if (entry.isFile()) {
        out.push(toPosix(path.relative(rootDir, path.join(dir, entry.name))));
      }
    }
  }
  walk(rootDir);
  out.sort();
  return out;
}

/**
 * 计算工程指纹：对每个文件的相对路径与内容哈希再做一次 SHA-256。
 * 用于证明体检过程没有修改源工程。
 */
export function computeFingerprint(rootDir, relFiles) {
  const outer = crypto.createHash('sha256');
  for (const rel of relFiles) {
    const abs = path.join(rootDir, rel);
    const data = fs.readFileSync(abs);
    const fileHash = crypto.createHash('sha256').update(data).digest('hex');
    outer.update(rel);
    outer.update('\0');
    outer.update(String(data.length));
    outer.update('\0');
    outer.update(fileHash);
    outer.update('\n');
  }
  return outer.digest('hex');
}

/** 解析用户传入的工程路径：可以是工程目录，也可以是 .eprj3 索引文件 */
export function resolveProject(input) {
  if (!input) {
    throw new InputError('PROJECT_ARG_MISSING', '缺少工程路径参数');
  }
  const abs = path.resolve(input);
  if (!fs.existsSync(abs)) {
    throw new InputError('PROJECT_NOT_FOUND', '工程路径不存在：' + abs);
  }
  const stat = fs.statSync(abs);
  if (stat.isFile()) {
    if (!abs.endsWith('.eprj3')) {
      throw new InputError('NOT_A_PROJECT', '传入的文件不是 .eprj3 工程索引：' + abs);
    }
    return { dir: path.dirname(abs), indexFile: abs };
  }
  const entries = fs.readdirSync(abs, { withFileTypes: true });
  const indexEntry = entries.find((e) => e.isFile() && e.name.endsWith('.eprj3'));
  if (!indexEntry) {
    throw new InputError('PROJECT_INDEX_MISSING', '目录下没有 .eprj3 工程索引文件：' + abs);
  }
  return { dir: abs, indexFile: path.join(abs, indexEntry.name) };
}

/**
 * 加载工程：解析索引、源文件记录与文档分段。
 * 全程只读，不写任何文件。
 */
export function loadProject(input) {
  const { dir, indexFile } = resolveProject(input);
  const relFiles = listFiles(dir);
  const fingerprint = computeFingerprint(dir, relFiles);

  // 解析索引文件（.eprj3 为 JSON 索引与元数据）
  const indexRel = toPosix(path.relative(dir, indexFile));
  const indexText = fs.readFileSync(indexFile, 'utf8');
  let indexData = null;
  let indexError = null;
  try {
    indexData = JSON.parse(indexText);
  } catch (err) {
    indexError = { file: indexRel, code: 'INDEX_JSON_INVALID', message: '工程索引不是合法 JSON：' + err.message };
  }

  const sourceFiles = [];
  const parseErrors = [];
  for (const rel of relFiles) {
    const ext = path.extname(rel).toLowerCase();
    if (!SOURCE_EXTENSIONS.includes(ext)) continue;
    const abs = path.join(dir, rel);
    const text = fs.readFileSync(abs, 'utf8');
    const parsed = parseRecordText(text, rel);
    const docs = splitDocuments(parsed.records);
    for (const e of parsed.errors) parseErrors.push(e);
    sourceFiles.push({
      rel,
      abs,
      format: ext.slice(1),
      records: parsed.records,
      docs,
      errors: parsed.errors
    });
  }

  const schFiles = sourceFiles.filter((f) => f.format === 'esch2');
  const pcbFiles = sourceFiles.filter((f) => f.format === 'epcb2');
  const panelFiles = sourceFiles.filter((f) => f.format === 'epan2');

  return {
    dir,
    indexFile,
    indexRel,
    indexData,
    indexError,
    relFiles,
    fingerprint,
    sourceFiles,
    schFiles,
    pcbFiles,
    panelFiles,
    parseErrors
  };
}
