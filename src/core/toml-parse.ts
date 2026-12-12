/**
 * Minimal TOML parser for reading Python tool configurations (`pyproject.toml`, `ruff.toml`,
 * `.ruff.toml`), supporting tables, arrays of tables, dotted and quoted keys, single- and
 * multi-line strings, arrays, inline tables, booleans, numbers and `#` comments.
 */

export type TomlTable = Record<string, unknown>;

export function isRecord(value: unknown): value is TomlTable {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

class Parser {
  private pos = 0;
  private readonly text: string;

  constructor(text: string) {
    this.text = text.replaceAll("\r\n", "\n");
  }

  parse(): TomlTable {
    const root: TomlTable = {};
    let current: TomlTable = root;

    while (this.pos < this.text.length) {
      this.skipBlankAndComments();
      if (this.pos >= this.text.length) break;

      if (this.text.startsWith("[[", this.pos)) {
        this.pos += 2;
        const path = this.readKeyPath();
        this.skipInlineSpace();
        if (this.text.startsWith("]]", this.pos)) this.pos += 2;
        this.skipToNewline();
        if (path.length > 0) current = appendArrayTable(root, path);
        continue;
      }

      if (this.peek() === "[") {
        this.pos += 1;
        const path = this.readKeyPath();
        this.skipInlineSpace();
        if (this.peek() === "]") this.pos += 1;
        this.skipToNewline();
        if (path.length > 0) current = ensureTable(root, path);
        continue;
      }

      const start = this.pos;
      const path = this.readKeyPath();
      this.skipInlineSpace();
      if (path.length === 0 || this.peek() !== "=") {
        if (this.pos === start) this.skipToNewline();
        else this.skipToNewline();
        continue;
      }
      this.pos += 1;
      const value = this.readValue();
      setPath(current, path, value);
      this.skipToNewline();
    }

    return root;
  }

  private peek(offset = 0): string | undefined {
    return this.text[this.pos + offset];
  }

  private skipInlineSpace(): void {
    while (this.peek() === " " || this.peek() === "\t") this.pos += 1;
  }

  private skipBlankAndComments(): void {
    while (this.pos < this.text.length) {
      const ch = this.peek();
      if (ch === " " || ch === "\t" || ch === "\n") {
        this.pos += 1;
        continue;
      }
      if (ch === "#") {
        while (this.pos < this.text.length && this.peek() !== "\n") this.pos += 1;
        continue;
      }
      break;
    }
  }

  private skipToNewline(): void {
    while (this.pos < this.text.length && this.peek() !== "\n") this.pos += 1;
    if (this.peek() === "\n") this.pos += 1;
  }

  private readKeyPath(): string[] {
    const segments: string[] = [];
    while (this.pos < this.text.length) {
      this.skipInlineSpace();
      const segment = this.readKeySegment();
      if (segment === undefined) break;
      segments.push(segment);
      this.skipInlineSpace();
      if (this.peek() !== ".") break;
      this.pos += 1;
    }
    return segments;
  }

  private readKeySegment(): string | undefined {
    const ch = this.peek();
    if (ch === '"' || ch === "'") return this.readString();
    const start = this.pos;
    while (this.pos < this.text.length && /^[A-Za-z0-9_-]$/.test(this.peek() ?? "")) {
      this.pos += 1;
    }
    return this.pos > start ? this.text.slice(start, this.pos) : undefined;
  }

  private readValue(): unknown {
    this.skipInlineSpace();
    const ch = this.peek();
    if (ch === '"' || ch === "'") return this.readString();
    if (ch === "[") return this.readArray();
    if (ch === "{") return this.readInlineTable();
    return this.readScalar();
  }

  private readString(): string {
    if (this.text.startsWith('"""', this.pos)) return this.readMultilineBasic();
    if (this.text.startsWith("'''", this.pos)) return this.readMultilineLiteral();
    if (this.peek() === "'") return this.readSingleLiteral();
    return this.readBasic();
  }

  private readBasic(): string {
    this.pos += 1; // opening "
    let out = "";
    while (this.pos < this.text.length) {
      const ch = this.peek() ?? "";
      this.pos += 1;
      if (ch === '"') break;
      if (ch === "\\") {
        out += this.readEscape();
      } else {
        out += ch;
      }
    }
    return out;
  }

  private readMultilineBasic(): string {
    this.pos += 3;
    if (this.peek() === "\n") this.pos += 1;
    let out = "";
    while (this.pos < this.text.length) {
      if (this.text.startsWith('"""', this.pos)) {
        this.pos += 3;
        break;
      }
      const ch = this.peek() ?? "";
      this.pos += 1;
      if (ch === "\\") {
        if (this.peek() === "\n" || this.peek() === " " || this.peek() === "\t") {
          while (this.peek() === " " || this.peek() === "\t" || this.peek() === "\n") {
            this.pos += 1;
          }
        } else {
          out += this.readEscape();
        }
      } else {
        out += ch;
      }
    }
    return out;
  }

  private readSingleLiteral(): string {
    this.pos += 1;
    const start = this.pos;
    while (this.pos < this.text.length && this.peek() !== "'" && this.peek() !== "\n") {
      this.pos += 1;
    }
    const out = this.text.slice(start, this.pos);
    if (this.peek() === "'") this.pos += 1;
    return out;
  }

  private readMultilineLiteral(): string {
    this.pos += 3;
    if (this.peek() === "\n") this.pos += 1;
    const end = this.text.indexOf("'''", this.pos);
    if (end < 0) {
      const out = this.text.slice(this.pos);
      this.pos = this.text.length;
      return out;
    }
    const out = this.text.slice(this.pos, end);
    this.pos = end + 3;
    return out;
  }

  private readEscape(): string {
    const esc = this.peek() ?? "";
    this.pos += 1;
    switch (esc) {
      case "n":
        return "\n";
      case "r":
        return "\r";
      case "t":
        return "\t";
      case "b":
        return "\b";
      case "f":
        return "\f";
      case '"':
        return '"';
      case "\\":
        return "\\";
      case "u": {
        const hex = this.text.slice(this.pos, this.pos + 4);
        this.pos += 4;
        const code = Number.parseInt(hex, 16);
        return Number.isNaN(code) ? "" : String.fromCodePoint(code);
      }
      case "U": {
        const hex = this.text.slice(this.pos, this.pos + 8);
        this.pos += 8;
        const code = Number.parseInt(hex, 16);
        return Number.isNaN(code) ? "" : String.fromCodePoint(code);
      }
      default:
        return esc;
    }
  }

  private readArray(): unknown[] {
    this.pos += 1; // [
    const items: unknown[] = [];
    while (this.pos < this.text.length) {
      this.skipBlankAndComments();
      if (this.peek() === "]" || this.pos >= this.text.length) {
        if (this.peek() === "]") this.pos += 1;
        break;
      }
      const before = this.pos;
      items.push(this.readValue());
      this.skipBlankAndComments();
      if (this.peek() === ",") {
        this.pos += 1;
      } else if (this.pos === before) {
        this.pos += 1;
      }
    }
    return items;
  }

  private readInlineTable(): TomlTable {
    this.pos += 1; // {
    const table: TomlTable = {};
    while (this.pos < this.text.length) {
      this.skipBlankAndComments();
      if (this.peek() === "}" || this.pos >= this.text.length) {
        if (this.peek() === "}") this.pos += 1;
        break;
      }
      const before = this.pos;
      const path = this.readKeyPath();
      this.skipInlineSpace();
      if (path.length > 0 && this.peek() === "=") {
        this.pos += 1;
        const value = this.readValue();
        setPath(table, path, value);
      }
      this.skipBlankAndComments();
      if (this.peek() === ",") {
        this.pos += 1;
      } else if (this.pos === before) {
        this.pos += 1;
      }
    }
    return table;
  }

  private readScalar(): unknown {
    const start = this.pos;
    while (this.pos < this.text.length && ![",", "]", "}", "#", "\n"].includes(this.peek() ?? "")) {
      this.pos += 1;
    }
    const raw = this.text.slice(start, this.pos).trim();
    if (raw === "true") return true;
    if (raw === "false") return false;
    const cleaned = raw.replaceAll("_", "");
    if (/^[+-]?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(cleaned)) return Number(cleaned);
    return raw;
  }
}

function descend(parent: TomlTable, key: string): TomlTable {
  const existing = parent[key];
  if (isRecord(existing)) return existing;
  if (Array.isArray(existing)) {
    const last: unknown = existing.at(-1);
    if (isRecord(last)) return last;
  }
  const created: TomlTable = {};
  parent[key] = created;
  return created;
}

function ensureTable(root: TomlTable, path: readonly string[]): TomlTable {
  let cursor = root;
  for (const key of path) cursor = descend(cursor, key);
  return cursor;
}

function appendArrayTable(root: TomlTable, path: readonly string[]): TomlTable {
  let cursor = root;
  for (const key of path.slice(0, -1)) cursor = descend(cursor, key);
  const last = path.at(-1) ?? "";
  const existing = cursor[last];
  const list = Array.isArray(existing) ? existing : [];
  if (!Array.isArray(existing)) cursor[last] = list;
  const item: TomlTable = {};
  list.push(item);
  return item;
}

function setPath(target: TomlTable, path: readonly string[], value: unknown): void {
  let cursor = target;
  for (const key of path.slice(0, -1)) cursor = descend(cursor, key);
  const last = path.at(-1);
  if (last !== undefined) cursor[last] = value;
}

export function parseToml(text: string): TomlTable {
  return new Parser(text).parse();
}
