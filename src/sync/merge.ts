import type { Row } from '../data/types';
import { canonicalJson } from '../lib/json';

/** Chọn bản thắng khi một dòng có hai bản. Mọi máy phải ra cùng kết quả. */
export function pickWinner(local: Row, remote: Row): 'local' | 'remote' | 'same' {
  if (local.updated_at !== remote.updated_at) {
    return local.updated_at > remote.updated_at ? 'local' : 'remote';
  }
  const a = canonicalJson(local);
  const b = canonicalJson(remote);
  if (a === b) return 'same';
  return a > b ? 'local' : 'remote';
}
