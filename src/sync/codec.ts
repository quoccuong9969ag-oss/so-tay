import type { Row, TableName, Transaction } from '../data/types';
import { canonicalJson } from '../lib/json';

/** File trên GitHub không đọc được. Chỉ nêu tên file, không nêu nội dung vì có thể là dữ liệu riêng. */
export class BadFileError extends Error {
  readonly path: string;
  constructor(path: string) {
    super(`Không đọc được file ${path}`);
    this.name = 'BadFileError';
    this.path = path;
  }
}

export function pathOf(table: TableName, row: Row): string {
  switch (table) {
    case 'transactions':
      return `transactions/${(row as Transaction).bucket}.json`;
    case 'notes':
      return `notes/${row.id}.json`;
    default:
      return `${table}.json`;
  }
}

/** Nơi để file đính kèm trên GitHub. */
export const attachmentPath = (sha: string): string => `attachments/${sha}`;

/** null: không phải file dữ liệu của app, bỏ qua. */
export function tableOf(path: string): TableName | null {
  if (path === 'categories.json') return 'categories';
  if (path === 'budgets.json') return 'budgets';
  if (/^transactions\/\d{4}-(0[1-9]|1[0-2])\.json$/.test(path)) return 'transactions';
  if (/^notes\/[^/]+\.json$/.test(path)) return 'notes';
  return null;
}

/** Cùng dữ liệu thì luôn ra cùng nội dung, và mỗi dòng dữ liệu nằm trên một dòng chữ. */
export function encodeFile(rows: Row[]): string {
  if (rows.length === 0) return '[]\n';
  const sorted = [...rows].sort((a, b) => (a.id < b.id ? -1 : 1));
  return `[\n${sorted.map(canonicalJson).join(',\n')}\n]\n`;
}

type Check = (v: unknown) => boolean;
type Shape = Record<string, Check>;

const isString: Check = (v) => typeof v === 'string';
const isBoolean: Check = (v) => typeof v === 'boolean';
const isCount: Check = (v) => Number.isSafeInteger(v) && (v as number) >= 0;
const isSha: Check = (v) => isString(v) && /^[0-9a-f]{40}$/.test(v as string);
const isKind = oneOf('expense', 'income');
const nullable = (check: Check): Check => (v) => v === null || check(v);
const optional = (check: Check): Check => (v) => v === undefined || check(v);
const listOf = (check: Check): Check => (v) => Array.isArray(v) && v.every(check);
const isDate: Check = (v) => isString(v) && /^\d{4}-\d{2}-\d{2}$/.test(v as string);

function oneOf(...values: string[]): Check {
  return (v) => values.includes(v as string);
}

// Trường lạ thì bỏ qua: bản app mới hơn có thể đã thêm vào.
function matches(shape: Shape): Check {
  return (v) =>
    typeof v === 'object' &&
    v !== null &&
    Object.entries(shape).every(([key, check]) => check((v as Record<string, unknown>)[key]));
}

const BASE: Shape = {
  id: (v) => isString(v) && v !== '',
  created_at: isCount,
  updated_at: isCount,
  deleted_at: nullable(isCount),
};

const IS_ROW: Record<TableName, Check> = {
  categories: matches({
    ...BASE,
    kind: isKind,
    name: isString,
    icon: isString,
    color: isString,
    sort_order: Number.isFinite,
  }),
  budgets: matches({ ...BASE, category_id: nullable(isString), amount: isCount }),
  transactions: matches({
    ...BASE,
    bucket: isString,
    kind: isKind,
    amount: isCount,
    category_id: isString,
    occurred_on: isDate,
    note: isString,
  }),
  notes: matches({
    ...BASE,
    kind: oneOf('text', 'checklist'),
    title: isString,
    body: isString,
    items: listOf(matches({ id: isString, text: isString, done: isBoolean })),
    color: isString,
    labels: listOf(isString),
    pinned: isBoolean,
    archived: isBoolean,
    attachments: optional(
      listOf(matches({ sha: isSha, name: isString, type: isString, size: isCount })),
    ),
    position: optional(Number.isFinite),
  }),
};

/** Dòng đúng kiểu và có chỗ hợp lệ trên GitHub. */
export const isRow = (table: TableName, v: unknown): v is Row =>
  IS_ROW[table](v) && tableOf(pathOf(table, v as Row)) === table;

/** Đọc một file dữ liệu. Có bất kỳ chỗ nào sai thì ném BadFileError, không đọc một phần. */
export function decodeFile(path: string, text: string): Row[] {
  const table = tableOf(path);
  if (!table) throw new BadFileError(path);

  let rows: unknown;
  try {
    rows = JSON.parse(text);
  } catch {
    throw new BadFileError(path);
  }

  if (!Array.isArray(rows) || !rows.every(IS_ROW[table])) throw new BadFileError(path);
  const valid = rows as Row[];
  const ids = new Set(valid.map((r) => r.id));
  // Dòng nằm nhầm file mà vẫn nhận thì lần gửi sau nó sẽ có ở cả hai file.
  const inPlace = valid.every((r) => pathOf(table, r) === path);
  if (ids.size !== valid.length || !inPlace) throw new BadFileError(path);
  return valid;
}

/** SHA mà git đặt cho nội dung này, để biết file có đổi hay không mà không cần tải. */
export async function gitBlobSha(data: string | Uint8Array): Promise<string> {
  const encoder = new TextEncoder();
  const content = typeof data === 'string' ? encoder.encode(data) : data;
  const header = encoder.encode(`blob ${content.length}\0`);
  const blob = new Uint8Array(header.length + content.length);
  blob.set(header);
  blob.set(content, header.length);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-1', blob));
  return Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('');
}
