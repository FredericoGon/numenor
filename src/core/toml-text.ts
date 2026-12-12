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
