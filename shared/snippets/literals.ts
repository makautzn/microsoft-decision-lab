/** A value that survives `JSON.stringify`: the only kind a request body can hold. */
export type JsonValue =
  null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

/** Round-trips a value through JSON, so what is emitted is what the service receives (no `undefined`, no `NaN`). */
export function toJsonValue(value: unknown): JsonValue {
  const text = JSON.stringify(value);
  return text === undefined ? null : JSON.parse(text);
}

// Valid inside a string literal, but editors and compilers treat them as line breaks (NEL, U+2028, U+2029) or
// they reorder the text on screen (bidirectional controls). They are written as \uXXXX escapes instead.
const UNSAFE_CHARS = /[\u007f-\u009f\u061c\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g;
const NON_ASCII = /[\u0080-\uffff]/g;

const unicodeEscape = (char: string): string =>
  `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`;

/** Applies to JSON text: those characters only occur inside strings, where `\uXXXX` means the same character. */
export function escapeUnsafe(json: string): string {
  return json.replace(UNSAFE_CHARS, unicodeEscape);
}

/** Pure ASCII, one `\uXXXX` per UTF-16 unit (so emoji become surrogate pairs): safe in a script saved in any encoding. */
export function escapeNonAscii(json: string): string {
  return json.replace(NON_ASCII, unicodeEscape);
}

/** A double-quoted string literal that reads the same in JSON, Python, JavaScript/TypeScript and C#. */
export function stringLiteral(value: string): string {
  return escapeUnsafe(JSON.stringify(value));
}

/** The request body as indented JSON text. */
export function prettyJson(value: JsonValue): string {
  return escapeUnsafe(JSON.stringify(value, null, 2));
}

interface LiteralStyle {
  indent: string;
  nullLiteral: string;
  trueLiteral: string;
  falseLiteral: string;
  key(name: string): string;
}

function emitLiteral(value: JsonValue, level: number, style: LiteralStyle): string {
  if (value === null) return style.nullLiteral;
  if (typeof value === 'boolean') return value ? style.trueLiteral : style.falseLiteral;
  if (typeof value === 'number')
    return Number.isFinite(value) ? JSON.stringify(value) : style.nullLiteral;
  if (typeof value === 'string') return stringLiteral(value);

  const inner = style.indent.repeat(level + 1);
  const outer = style.indent.repeat(level);
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    const items = value.map((item) => `${inner}${emitLiteral(item, level + 1, style)},\n`);
    return `[\n${items.join('')}${outer}]`;
  }
  const entries = Object.entries(value);
  if (entries.length === 0) return '{}';
  const fields = entries.map(
    ([name, item]) => `${inner}${style.key(name)}: ${emitLiteral(item, level + 1, style)},\n`,
  );
  return `{\n${fields.join('')}${outer}}`;
}

const PYTHON_STYLE: LiteralStyle = {
  indent: '    ',
  nullLiteral: 'None',
  trueLiteral: 'True',
  falseLiteral: 'False',
  key: stringLiteral,
};

/** A Python dict/list literal: `None`/`True`/`False`, key order kept, indented by 4, trailing commas. */
export function toPythonLiteral(value: JsonValue, level = 0): string {
  return emitLiteral(value, level, PYTHON_STYLE);
}

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

function typeScriptKey(name: string): string {
  // `__proto__: x` and `"__proto__": x` both set the prototype; only a computed key makes an own property.
  if (name === '__proto__') return '["__proto__"]';
  return IDENTIFIER.test(name) ? name : stringLiteral(name);
}

const TYPESCRIPT_STYLE: LiteralStyle = {
  indent: '  ',
  nullLiteral: 'null',
  trueLiteral: 'true',
  falseLiteral: 'false',
  key: typeScriptKey,
};

/** A JavaScript/TypeScript object literal: bare keys where possible, double-quoted strings, indented by 2. */
export function toTypeScriptLiteral(value: JsonValue, level = 0): string {
  return emitLiteral(value, level, TYPESCRIPT_STYLE);
}

/** A C# 11 raw string literal. The closing delimiter sits at column 0, so no indentation is stripped from the text. */
export function csharpRawString(text: string): string {
  let longestRun = 0;
  let run = 0;
  for (const char of text) {
    run = char === '"' ? run + 1 : 0;
    if (run > longestRun) longestRun = run;
  }
  const delimiter = '"'.repeat(Math.max(3, longestRun + 1));
  return `${delimiter}\n${text}\n${delimiter}`;
}

/** A bash single-quoted word: nothing inside is expanded. */
export function bashSingleQuoted(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/** A PowerShell single-quoted string. PowerShell also reads the curly single quotes as quote characters. */
export function powershellSingleQuoted(value: string): string {
  return `'${value.replace(/['\u2018\u2019\u201a\u201b]/g, (quote) => quote + quote)}'`;
}
