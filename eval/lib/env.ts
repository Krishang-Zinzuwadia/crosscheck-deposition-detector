import fs from 'node:fs';

/** Minimal KEY=VALUE parser (comments, blank lines, optional quotes, optional `export`). */
export function parseDotEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let value = m[2].trim();
    const quoted =
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")));
    if (quoted) {
      value = value.slice(1, -1);
    } else {
      const hash = value.search(/\s#/);
      if (hash >= 0) value = value.slice(0, hash).trim();
    }
    out[m[1]] = value;
  }
  return out;
}

/**
 * Loads a .env-style file into process.env without overriding variables that
 * are already set (same precedence as Next.js). Returns only the key names it
 * set; values are never returned or logged.
 */
export function loadEnvFile(file: string): string[] {
  if (!fs.existsSync(file)) return [];
  const parsed = parseDotEnv(fs.readFileSync(file, 'utf8'));
  const loaded: string[] = [];
  for (const [key, value] of Object.entries(parsed)) {
    if (process.env[key] === undefined) {
      process.env[key] = value;
      if (value.trim()) loaded.push(key); // report only keys that actually have a value
    }
  }
  return loaded;
}
