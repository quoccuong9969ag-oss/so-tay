import { v4, v5 } from 'uuid';

// Không bao giờ đổi: id danh mục mặc định và ngân sách trên mọi máy sinh ra từ hằng số này.
const NAMESPACE = '6f0c1c0e-6d0b-4f0e-9a53-2b8f1d7c4e21';

export function newId(): string {
  return v4();
}

export function stableId(key: string): string {
  return v5(key, NAMESPACE);
}
