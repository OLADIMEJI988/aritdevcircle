/** Splits a SQL script into statements, honouring DELIMITER lines and -- comments. */
export function splitSql(text) {
  const out = [];
  let delim = ';';
  let buf = '';
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+--\s.*$/, '');
    const t = line.trim();
    if (!t || t.startsWith('--')) continue;
    const m = /^DELIMITER\s+(\S+)\s*$/i.exec(t);
    if (m) { delim = m[1]; continue; }
    buf += `${line}\n`;
    if (t.endsWith(delim)) {
      const stmt = buf.trim().slice(0, -delim.length).trim();
      if (stmt) out.push(stmt);
      buf = '';
    }
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}

