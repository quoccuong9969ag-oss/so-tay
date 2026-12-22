import { canonicalJson } from '../lib/json';
import type { Row } from './types';

/** Hai bản có cùng nội dung, không kể thời điểm sửa. */
export const sameContent = (a: Row, b: Row): boolean =>
  canonicalJson({ ...a, updated_at: 0 }) === canonicalJson({ ...b, updated_at: 0 });
