import type { Row, TableName } from '../data/types';
import { BadFileError, decodeFile, pathOf } from './codec';
import { type Remote, VERSIONS_PER_PAGE } from './remote';

export interface OldVersion {
  row: Row;
  /** Bản thua khi hai máy sửa trùng nhau. */
  conflict: boolean;
}

/** Đọc các bản cũ của một dòng từ lịch sử commit trên GitHub. */
export function createOldVersions(remote: Remote) {
  return {
    /** `page` tính từ 1. Các bản thua xung đột chỉ có ở trang đầu. */
    async list(
      table: TableName,
      row: Row,
      page: number,
    ): Promise<{ versions: OldVersion[]; more: boolean }> {
      const path = pathOf(table, row);
      const read = (text: string | null): Row | undefined => {
        if (text === null) return undefined; // file bị xóa ở commit này
        try {
          return decodeFile(path, text).find((r) => r.id === row.id);
        } catch (e) {
          if (e instanceof BadFileError) return undefined;
          throw e;
        }
      };

      const commits = await remote.versions(path, page);
      const sent = commits.map(async ({ commit }) => ({
        row: read(await remote.fileAt(path, commit)),
        conflict: false,
      }));
      const lost = page === 1 ? await conflictFiles(table, row.id) : [];
      const all = await Promise.all([
        ...sent,
        ...lost.map(async (sha) => ({ row: read(await remote.blob(sha)), conflict: true })),
      ]);
      return {
        versions: all
          .filter((v): v is OldVersion => v.row !== undefined)
          .sort((a, b) => b.row.updated_at - a.row.updated_at),
        more: commits.length === VERSIONS_PER_PAGE,
      };
    },
  };

  async function conflictFiles(table: TableName, id: string): Promise<string[]> {
    const tree = await remote.tree(await remote.head());
    const prefix = `conflicts/${table}/${id}-`;
    return [...tree].filter(([path]) => path.startsWith(prefix)).map(([, sha]) => sha);
  }
}
export type OldVersions = ReturnType<typeof createOldVersions>;
