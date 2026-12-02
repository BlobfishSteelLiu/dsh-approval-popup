/**
 * Parse and format the line-oriented holiday calendar (.dat, format v1).
 * The parser is intentionally strict about record types and dates, and ignores
 * unknown metadata keys for forward compatibility.
 */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseDate(value) {
  if (!DATE_RE.test(value)) return null;
  const at = Date.UTC(Number(value.slice(0, 4)), Number(value.slice(5, 7)) - 1, Number(value.slice(8, 10)));
  const date = new Date(at);
  if (
    date.getUTCFullYear() !== Number(value.slice(0, 4)) ||
    date.getUTCMonth() + 1 !== Number(value.slice(5, 7)) ||
    date.getUTCDate() !== Number(value.slice(8, 10))
  ) {
    return null;
  }
  return at;
}

export function parseHolidayFile(text) {
  const errors = [];
  const warnings = [];
  const records = [];
  const metadata = {};
  const body = String(text ?? '').replace(/^\uFEFF/, '').split(/\r?\n/);
  let lineNo = 0;
  let hasHeader = false;
  const seen = new Map();

  for (const raw of body) {
    lineNo += 1;
    const line = raw.replace(/\s+#.*$/, '').trim();
    if (line === '') continue;
    if (line.startsWith('!')) {
      const match = line.match(/^!\s*([A-Za-z][\w-]*)\s*(.*)$/);
      if (match === null) {
        errors.push({ line: lineNo, code: 'E01', message: 'invalid metadata' });
        continue;
      }
      const key = match[1];
      const value = match[2].trim();
      metadata[key] = value;
      if (key === 'calendar') {
        if (value !== '1') errors.push({ line: lineNo, code: 'E01', message: 'unsupported calendar version' });
        else hasHeader = true;
      }
      continue;
    }
    if (line.startsWith('#')) continue;

    const parts = line.split(/\s+/);
    const type = parts[0];
    if (type !== 'off' && type !== 'work') {
      errors.push({ line: lineNo, code: 'E05', message: `unknown type: ${type}` });
      continue;
    }
    if (parts.length < 2) {
      errors.push({ line: lineNo, code: 'E02', message: 'missing date' });
      continue;
    }
    const range = parts[1];
    const [fromRaw, toRaw = fromRaw] = range.split('..');
    const from = parseDate(fromRaw);
    const to = parseDate(toRaw);
    if (from === null || to === null) {
      errors.push({ line: lineNo, code: 'E02', message: `invalid date: ${range}` });
      continue;
    }
    if (from > to) {
      errors.push({ line: lineNo, code: 'E04', message: `reversed range: ${range}` });
      continue;
    }
    const label = parts.slice(2).join(' ');
    for (let at = from; at <= to; at += 86_400_000) {
      const key = new Date(at).toISOString().slice(0, 10);
      const previous = seen.get(key);
      if (previous !== undefined && previous !== type) {
        errors.push({ line: lineNo, code: 'E03', message: `conflict on ${key}` });
        continue;
      }
      seen.set(key, type);
      records.push({ type, date: key, label });
    }
  }

  if (!hasHeader) errors.push({ line: 1, code: 'E01', message: 'missing !calendar 1' });
  if (records.length === 0) warnings.push({ line: 0, code: 'W01', message: 'no records' });
  return { records, errors, warnings, metadata };
}

export function formatHolidayFile(records, metadata = {}) {
  const lines = ['# dsh-holiday-calendar', '!calendar 1'];
  if (metadata.updated !== undefined) lines.push(`!updated ${metadata.updated}`);
  if (metadata.timezone !== undefined) lines.push(`!timezone ${metadata.timezone}`);
  lines.push('');
  for (const record of records) {
    lines.push(`${record.type}  ${record.date}${record.label ? `  ${record.label}` : ''}`);
  }
  return `${lines.join('\n')}\n`;
}

export function recordsToCalendar(records) {
  const daysOff = new Set();
  const makeupWorkdays = new Set();
  for (const record of records) {
    if (record.type === 'off') daysOff.add(record.date);
    else makeupWorkdays.add(record.date);
  }
  return { daysOff, makeupWorkdays };
}
