/**
 * Small text edits on TOML files. They insert lines and never reformat, so the
 * rest of the project's file survives byte for byte.
 */

const HEADER = /^\s*\[\[?\s*([A-Za-z0-9_."' -]+?)\s*\]\]?\s*(#.*)?$/;

function lines(text: string): string[] {
  return text.split("\n");
}

function headerName(line: string): string | undefined {
  return HEADER.exec(line)?.[1]?.replaceAll(/\s+/g, "");
}

/** Index of the first line of the table body and the index after its last line. */
function tableBody(
  all: readonly string[],
  table: string | undefined,
): { start: number; end: number } | undefined {
  let start = 0;
  if (table !== undefined) {
    const header = all.findIndex((line) => headerName(line) === table);
    if (header < 0) return undefined;
    start = header + 1;
  }
  let end = all.length;
  for (let i = start; i < all.length; i++) {
    if (headerName(all[i] ?? "") !== undefined) {
      end = i;
      break;
    }
  }
  return { start, end };
}

export function hasTable(text: string, table: string): boolean {
  return lines(text).some((line) => headerName(line) === table);
}

/** True when a table with this name, or one nested under it, exists. */
export function hasTableOrChild(text: string, table: string): boolean {
  return lines(text).some((line) => {
    const name = headerName(line);
    return name !== undefined && (name === table || name.startsWith(`${table}.`));
  });
}

/** The raw text after `key =` in a table (undefined `table` means the top level). */
export function getKey(text: string, table: string | undefined, key: string): string | undefined {
  const all = lines(text);
  const body = tableBody(all, table);
  if (body === undefined) return undefined;
  const pattern = new RegExp(
    `^\\s*${key.replaceAll(/[.*+?^${}()|[\]\\-]/g, "\\$&")}\\s*=\\s*(.*)$`,
  );
  for (const line of all.slice(body.start, body.end)) {
    const match = pattern.exec(line);
    if (match !== null) return (match[1] ?? "").trim();
  }
  return undefined;
}

/** Inserts `line` at the start of a table (the top of the file for an undefined `table`). */
export function insertLine(text: string, table: string | undefined, line: string): string {
  const all = lines(text);
  if (table === undefined) return `${line}\n${text}`;
  const header = all.findIndex((candidate) => headerName(candidate) === table);
  if (header < 0) {
    const base = text === "" || text.endsWith("\n") ? text : `${text}\n`;
    const gap = base === "" ? "" : "\n";
    return `${base}${gap}[${table}]\n${line}\n`;
  }
  all.splice(header + 1, 0, line);
  return all.join("\n");
}

/** Appends a whole table to the end of the file. */
export function appendTable(text: string, table: string, body: readonly string[]): string {
  const base = text === "" || text.endsWith("\n") ? text : `${text}\n`;
  const gap = base === "" ? "" : "\n";
  return `${base}${gap}[${table}]\n${body.join("\n")}\n`;
}

/** Rewrites the body of a table, or appends the table; an empty body removes the table. */
export function setTableBody(text: string, table: string, body: readonly string[]): string {
  const all = lines(text);
  const header = all.findIndex((candidate) => headerName(candidate) === table);
  if (header < 0) return body.length === 0 ? text : appendTable(text, table, body);
  const span = tableBody(all, table);
  const end = span?.end ?? all.length;
  // keep the blank line that separates this table from the next one
  let stop = end;
  while (stop > header + 1 && (all[stop - 1] ?? "").trim() === "") stop--;
  const kept = all.slice(stop, end);
  if (body.length === 0) {
    const before = all.slice(0, header);
    while (before.length > 0 && (before.at(-1) ?? "").trim() === "") before.pop();
    const after = all.slice(end);
    if (before.length === 0) return after.join("\n");
    return [...before, "", ...after].join("\n");
  }
  return [...all.slice(0, header + 1), ...body, ...kept, ...all.slice(end)].join("\n");
}

/** The `"key" = ["a", "b"]` lines of a table, as a map from key to the strings. */
export function readStringLists(text: string, table: string): Map<string, string[]> {
  const result = new Map<string, string[]>();
  const all = lines(text);
  const body = tableBody(all, table);
  if (body === undefined || !hasTable(text, table)) return result;
  for (const line of all.slice(body.start, body.end)) {
    const match = /^\s*("(?:[^"\\]|\\.)*"|[A-Za-z0-9_-]+)\s*=\s*\[(.*)\]\s*(#.*)?$/.exec(line);
    if (match === null) continue;
    const key = (match[1] ?? "").startsWith('"')
      ? (JSON.parse(match[1] ?? '""') as string)
      : (match[1] ?? "");
    result.set(
      key,
      [...(match[2] ?? "").matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1] ?? ""),
    );
  }
  return result;
}

/** The strings of `key = [...]`, which may span several lines. */
export function readStringArray(text: string, table: string | undefined, key: string): string[] {
  const span = keySpan(lines(text), table, key);
  if (span === undefined) return [];
  const raw = lines(text).slice(span.start, span.end).join("\n");
  return [...raw.replaceAll(/#.*$/gm, "").matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1] ?? "");
}

function keySpan(
  all: readonly string[],
  table: string | undefined,
  key: string,
): { start: number; end: number } | undefined {
  const body = tableBody(all, table);
  if (body === undefined || (table !== undefined && !all.some((l) => headerName(l) === table))) {
    return undefined;
  }
  const pattern = new RegExp(`^\\s*${key.replaceAll(/[.*+?^${}()|[\]\\-]/g, "\\$&")}\\s*=`);
  for (let i = body.start; i < body.end; i++) {
    if (!pattern.test(all[i] ?? "")) continue;
    let end = i + 1;
    let line = all[i] ?? "";
    while (!/\]\s*(#.*)?$/.test(line) && end < body.end) line = all[end++] ?? "";
    return { start: i, end };
  }
  return undefined;
}

/** Sets `key` to a list of strings in a table, or removes the key when the list is empty. */
export function setStringArray(
  text: string,
  table: string | undefined,
  key: string,
  values: readonly string[],
): string {
  const all = lines(text);
  const span = keySpan(all, table, key);
  const written =
    values.length === 0
      ? []
      : [`${key} = [`, ...values.map((value) => `  ${JSON.stringify(value)},`), "]"];
  if (span !== undefined) {
    all.splice(span.start, span.end - span.start, ...written);
    return all.join("\n");
  }
  if (written.length === 0) return text;
  if (table === undefined || !all.some((l) => headerName(l) === table)) {
    return table === undefined
      ? `${written.join("\n")}\n${text}`
      : appendTable(text, table, written);
  }
  const header = all.findIndex((candidate) => headerName(candidate) === table);
  all.splice(header + 1, 0, ...written);
  return all.join("\n");
}
