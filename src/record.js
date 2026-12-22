// 解析 .esch2 / .epcb2 / .epan2 共用的记录行格式：
//   {"type":"<type>","ticket":<n>,"id":"<id>"}||{<payload>}|
// 每行一条记录，外壳与负载用 || 分隔，行尾是 | + 换行。

/**
 * 解析一个记录型源文件（只读，不修改内容）。
 * @param {string} text 文件全文
 * @param {string} file 相对路径，用于报告定位
 * @returns {{records: Array, errors: Array}}
 */
export function parseRecordText(text, file) {
  const records = [];
  const errors = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (!raw.trim()) continue;
    const lineNo = i + 1;
    const sep = raw.indexOf('||');
    if (sep < 0) {
      errors.push({
        file,
        line: lineNo,
        code: 'RECORD_SEPARATOR_MISSING',
        message: '记录行缺少 || 分隔符',
        excerpt: raw.slice(0, 120)
      });
      continue;
    }
    let shell;
    try {
      shell = JSON.parse(raw.slice(0, sep));
    } catch (err) {
      errors.push({
        file,
        line: lineNo,
        code: 'RECORD_SHELL_INVALID',
        message: '记录外壳不是合法 JSON：' + err.message,
        excerpt: raw.slice(0, 120)
      });
      continue;
    }
    if (!shell || typeof shell !== 'object' || typeof shell.type !== 'string') {
      errors.push({
        file,
        line: lineNo,
        code: 'RECORD_TYPE_MISSING',
        message: '记录外壳缺少 type 字段',
        excerpt: raw.slice(0, 120)
      });
      continue;
    }
    let payloadText = raw.slice(sep + 2).trim();
    if (payloadText.endsWith('|')) payloadText = payloadText.slice(0, -1);
    let payload;
    if (payloadText.trim()) {
      try {
        payload = JSON.parse(payloadText);
      } catch (err) {
        errors.push({
          file,
          line: lineNo,
          code: 'RECORD_PAYLOAD_INVALID',
          message: '记录负载不是合法 JSON：' + err.message,
          excerpt: raw.slice(0, 120)
        });
        continue;
      }
    } else {
      payload = {};
    }
    records.push({
      file,
      line: lineNo,
      type: shell.type,
      id: shell.id,
      ticket: shell.ticket,
      body: payload
    });
  }
  return { records, errors };
}

/**
 * 按 DOCHEAD 把记录流切成多个文档（SYMBOL / FOOTPRINT / DEVICE / BLOB / SCH_PAGE / PCB 等）。
 * @param {Array} records parseRecordText 的结果
 * @returns {Array<{docType: string, uuid: string, records: Array}>}
 */
export function splitDocuments(records) {
  const docs = [];
  let current = null;
  for (const rec of records) {
    if (rec.type === 'DOCHEAD') {
      const body = rec.body || {};
      const docType = String(body.docType || body.type || 'UNKNOWN');
      const uuid = String(body.uuid || rec.id || '');
      current = { docType, uuid, records: [] };
      docs.push(current);
      continue;
    }
    if (!current) {
      // 少数文件可能没有 DOCHEAD，兜底放进一个 UNKNOWN 文档，避免丢记录
      current = { docType: 'UNKNOWN', uuid: '', records: [] };
      docs.push(current);
    }
    current.records.push(rec);
  }
  return docs;
}
