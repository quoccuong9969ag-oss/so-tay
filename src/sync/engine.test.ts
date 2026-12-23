import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { AppDb } from '../data/db';
import { createRepo, type Repo } from '../data/repo';
import type { Draft, Note, Transaction } from '../data/types';
import { encodeFile } from './codec';
import { createSyncEngine, type SyncEngine } from './engine';
import { FakeRemote } from './fakeRemote';
import { AuthError, NetworkError, RateLimitError, StaleHeadError } from './remote';

const T0 = new Date('2026-12-22T03:00:00Z').getTime();
const DEC = 'transactions/2026-12.json';

interface Machine { db: AppDb; repo: Repo; engine: SyncEngine }
let remote: FakeRemote;
let A: Machine;
let B: Machine;
let n = 0;
const machines: Machine[] = [];

function machine(): Machine {
  const db = new AppDb(`engine-${++n}`);
  const engine = createSyncEngine(db, remote, { sleep: () => Promise.resolve() });
  const m = { db, repo: createRepo(db), engine };
  machines.push(m);
  return m;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: T0 });
  remote = new FakeRemote();
  A = machine();
  B = machine();
});
afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(machines.splice(0).map((m) => m.db.delete()));
});

const note = (over: Partial<Draft<Note>> = {}): Draft<Note> => ({
  id: 'n1', kind: 'text', title: 'Đi chợ', body: 'Gạo', items: [], color: 'none',
  labels: [], pinned: false, archived: false, ...over,
});
const tx = (id: string, over: Partial<Draft<Transaction>> = {}): Draft<Transaction> => ({
  id, kind: 'expense', amount: 45_000, category_id: 'c1', occurred_on: '2026-12-22', note: '', ...over,
});
const at = (seconds: number) => vi.setSystemTime(T0 + seconds * 1000);
const ids = async (m: Machine) => (await m.db.transactions.toArray()).map((t) => t.id);

/** Đồng bộ và đòi hỏi thành công, để lỗi không bị nuốt mất. */
async function sync(...ms: Machine[]) {
  for (const m of ms) {
    await m.engine.sync();
    expect(m.engine.getStatus()).toMatchObject({ state: 'idle' });
  }
}
/** Hai máy có cùng dữ liệu, và không còn gì chờ gửi. */
async function expectConverged() {
  for (const t of ['categories', 'budgets', 'transactions', 'notes'] as const) {
    expect(await A.db.table(t).toArray()).toEqual(await B.db.table(t).toArray());
  }
  for (const m of [A, B]) {
    expect(await m.db.outbox.count()).toBe(0);
    expect(await m.db.conflicts.count()).toBe(0);
  }
}

describe('hai máy', () => {
  test('A thêm, B nhận; A xóa, B cũng thấy đã xóa', async () => {
    const saved = await A.repo.putRow('notes', note());
    await sync(A, B);
    expect(await B.db.notes.get('n1')).toEqual(saved);
    at(1);
    await A.repo.softDelete('notes', 'n1');
    await sync(A, B);
    expect((await B.db.notes.get('n1'))?.deleted_at).toBe(T0 + 1000);
    await expectConverged();
  });

  test('cùng thêm khoản trong một tháng, đẩy cùng lúc: cả hai khoản đều còn', async () => {
    await A.repo.putRow('transactions', tx('a'));
    await B.repo.putRow('transactions', tx('b'));
    await Promise.all([A.engine.sync(), B.engine.sync()]);
    await sync(A, B);
    expect(await ids(A)).toEqual(['a', 'b']);
    await expectConverged();
  });

  async function bothEditOffline() {
    await A.repo.putRow('notes', note());
    await sync(A, B);
    at(10);
    await A.repo.putRow('notes', note({ body: 'bản A' }));
    at(20);
    await B.repo.putRow('notes', note({ body: 'bản B' }));
  }

  test('cùng sửa một ghi chú, máy sửa sau gửi trước: bản thua vào lịch sử và conflicts/', async () => {
    await bothEditOffline();
    await sync(B, A, B);
    await expectConverged();
    expect((await A.db.notes.get('n1'))?.body).toBe('bản B');
    expect((await A.repo.listHistory('notes', 'n1'))[0]).toMatchObject({
      reason: 'conflict', row: { body: 'bản A' },
    });
    expect(remote.files.get(`conflicts/notes/n1-${T0 + 10_000}.json`)).toContain('bản A');
  });

  test('cùng sửa một ghi chú, máy sửa trước gửi trước: bản thua còn trong bản cũ trên GitHub', async () => {
    await bothEditOffline();
    await sync(A, B, A);
    await expectConverged();
    expect((await A.db.notes.get('n1'))?.body).toBe('bản B');
    const old = await Promise.all(
      (await remote.versions('notes/n1.json', 1)).map((v) => remote.fileAt('notes/n1.json', v.commit)),
    );
    expect(old.some((text) => text?.includes('bản A'))).toBe(true);
  });
});

describe('file đính kèm', () => {
  const data = new Uint8Array([1, 2, 250]);
  const withFile = async () => {
    const sha = await A.repo.addAttachment(data);
    const attachments = [{ sha, name: 'a.png', type: 'image/png', size: 3 }];
    await A.repo.putRow('notes', { ...note(), attachments });
    return sha;
  };

  test('lên GitHub, máy kia thấy trong ghi chú; đồng bộ lại không gửi nữa', async () => {
    const sha = await withFile();
    await sync(A, B);
    expect(remote.binaries.get(sha)).toEqual(data);
    expect(remote.files.has(`attachments/${sha}`)).toBe(true);
    expect((await B.db.notes.get('n1'))?.attachments).toEqual((await A.db.notes.get('n1'))?.attachments);
    const commits = remote.commits.size;
    await sync(A, B, A);
    expect(remote.commits.size).toBe(commits);
    expect(remote.count('upload')).toBe(1);
  });

  test('file đã bị xóa trên GitHub mà ghi chú còn dùng thì máy nào có sẽ gửi lại', async () => {
    const sha = await withFile();
    await sync(A);
    remote.edit(`attachments/${sha}`, null);
    remote.binaries.delete(sha);
    await sync(A);
    expect(remote.files.has(`attachments/${sha}`)).toBe(true);
    expect(remote.binaries.get(sha)).toEqual(data);
  });

  test('gửi file hỏng: phần chữ vẫn lên, file còn chờ', async () => {
    const sha = await withFile();
    remote.hook = (op) => { if (op === 'upload') throw new NetworkError(true); };
    await A.engine.sync();
    expect(A.engine.getStatus()).toMatchObject({ state: 'offline', pending: 1 });
    expect(remote.files.has('notes/n1.json')).toBe(true);
    remote.hook = () => {};
    at(600);
    await sync(A);
    expect(remote.files.has(`attachments/${sha}`)).toBe(true);
    expect(A.engine.getStatus().pending).toBe(0);
  });

  test('máy khác ghi chen vào, hoặc mất mạng ngay sau khi GitHub đã nhận: không gửi lại nội dung', async () => {
    const sha = await withFile();
    let step = 0;
    remote.hook = (op) => {
      if (op === 'upload') remote.edit('README.md', 'x');
      if (op === 'committed' && remote.files.has(`attachments/${sha}`) && step++ === 0) throw new NetworkError(true);
    };
    await A.engine.sync();
    expect(A.engine.getStatus()).toMatchObject({ state: 'offline', pending: 1 });
    const commits = remote.commits.size;
    await sync(A);
    expect([remote.commits.size, remote.count('upload')]).toEqual([commits, 1]);
    expect(await A.db.attachments.get(sha)).toMatchObject({ pending: 0 });
  });
});

describe('gửi', () => {
  test('sửa trong lúc đang gửi: bản mới còn trong outbox và lên ở lượt sau', async () => {
    await A.repo.putRow('notes', note({ body: 'một' }));
    let once = true;
    remote.hook = async (op) => {
      if (op !== 'commit' || !once) return;
      once = false;
      await A.repo.putRow('notes', note({ body: 'hai' }));
    };
    await sync(A);
    expect(remote.files.get('notes/n1.json')).toContain('một');
    expect(await A.db.outbox.count()).toBe(1);
    expect(A.engine.getStatus().pending).toBe(1);
    await sync(A);
    expect(remote.files.get('notes/n1.json')).toContain('hai');
    expect(await A.db.outbox.count()).toBe(0);
  });

  test('sửa trong lúc đang tải về: bản vừa sửa không mất', async () => {
    await A.repo.putRow('notes', note());
    await sync(A, B);
    at(5);
    await A.repo.putRow('notes', note({ body: 'bản A' }));
    await sync(A);
    at(9);
    let once = true;
    remote.hook = async (op) => {
      if (op !== 'blob' || !once) return;
      once = false;
      await B.repo.putRow('notes', note({ body: 'bản B' }));
    };
    await sync(B, A);
    expect((await A.db.notes.get('n1'))?.body).toBe('bản B');
    await expectConverged();
  });

  test('mất mạng sau khi GitHub đã nhận: đồng bộ lại không nhân đôi, không tạo commit rỗng', async () => {
    await A.repo.putRow('transactions', tx('a'));
    remote.hook = (op) => { if (op === 'committed') throw new NetworkError(true); };
    await A.engine.sync();
    expect(A.engine.getStatus()).toMatchObject({ state: 'offline', pending: 1 });
    const commits = remote.commits.size;
    remote.hook = () => {};
    await sync(A);
    expect(remote.commits.size).toBe(commits);
    expect(JSON.parse(remote.files.get(DEC)!)).toHaveLength(1);
    expect(await A.db.outbox.count()).toBe(0);
  });

  test('đổi cả danh mục và khoản chi: nằm trong một commit, thông điệp không lộ nội dung', async () => {
    await A.repo.putRow('categories', { id: 'c1', kind: 'expense', name: 'Ăn uống', icon: '🍜', color: '#ea580c', sort_order: 0 });
    await A.repo.putRow('transactions', tx('a', { note: 'bí mật' }));
    const before = remote.commits.size;
    await sync(A);
    expect(remote.commits.size).toBe(before + 1);
    expect([...remote.files.keys()].sort()).toEqual(
      ['README.md', 'categories.json', 'meta.json', DEC].sort());
    expect([...remote.commits.values()].at(-1)!.message).toBe('sync: 2 thay đổi');
  });

  test('sửa rồi sửa lại như cũ thì vẫn gửi được và hết hàng chờ', async () => {
    await A.repo.putRow('notes', note());
    await sync(A);
    await A.repo.putRow('notes', note({ body: 'x' }));
    await A.repo.putRow('notes', note());
    await sync(A, B);
    await expectConverged();
  });

  test('không có gì mới thì không tạo commit và chỉ hỏi commit mới nhất', async () => {
    await A.repo.putRow('notes', note());
    await sync(A);
    const commits = remote.commits.size;
    remote.calls.length = 0;
    await sync(A);
    expect(remote.commits.size).toBe(commits);
    expect(remote.calls).toEqual(['head']);
  });
});

describe('tải về', () => {
  test('chỉ 1 file đổi thì chỉ tải 1 blob', async () => {
    for (const id of ['n1', 'n2', 'n3']) await A.repo.putRow('notes', note({ id }));
    await sync(A, B);
    at(1);
    await A.repo.putRow('notes', note({ id: 'n2', body: 'mới' }));
    await sync(A);
    remote.calls.length = 0;
    await sync(B);
    expect(remote.count('blob')).toBe(1);
  });

  test('bị giới hạn tốc độ giữa chừng: chờ, rồi chỉ tải phần còn thiếu', async () => {
    for (let i = 0; i < 20; i++) await A.repo.putRow('notes', note({ id: `n${i}` }));
    await sync(A);
    remote.calls.length = 0;
    remote.hook = (op) => {
      if (op === 'blob' && remote.count('blob') > 10) throw new RateLimitError(T0 + 60_000);
    };
    await B.engine.sync();
    expect(B.engine.getStatus()).toMatchObject({ state: 'waiting', retryAt: T0 + 60_000 });
    const got = await B.db.notes.count();
    expect(got).toBeGreaterThan(5);

    remote.calls.length = 0;
    remote.hook = () => {};
    await B.engine.sync();
    expect(remote.calls).toEqual([]); // chưa tới giờ thì không gọi GitHub

    at(61);
    await sync(B);
    expect(await B.db.notes.count()).toBe(20);
    expect(remote.count('blob')).toBe(20 - got);
  });

  test('có báo tiến độ', async () => {
    for (const id of ['n1', 'n2']) await A.repo.putRow('notes', note({ id }));
    await sync(A);
    const seen: unknown[] = [];
    const off = B.engine.subscribe((s) => s.progress && seen.push(s.progress));
    await sync(B);
    off();
    expect(seen.at(-1)).toEqual({ done: 2, total: 2 });
    expect(B.engine.getStatus().progress).toBeUndefined();
  });

  test('file bị xóa trên GitHub: dữ liệu trên máy còn nguyên và được gửi lại', async () => {
    await A.repo.putRow('notes', note());
    await sync(A);
    remote.edit('notes/n1.json', null);
    await sync(A);
    expect(remote.files.has('notes/n1.json')).toBe(true);
    expect((await A.db.notes.get('n1'))?.deleted_at).toBeNull();
  });

  test('dòng biến mất khỏi file trên GitHub thì được gửi lại', async () => {
    await A.repo.putRow('transactions', tx('a'));
    await A.repo.putRow('transactions', tx('b'));
    await sync(A);
    const rows = JSON.parse(remote.files.get(DEC)!) as Transaction[];
    remote.edit(DEC, encodeFile(rows.slice(1)));
    await sync(A);
    expect(JSON.parse(remote.files.get(DEC)!)).toHaveLength(2);
  });
});

describe('sự cố', () => {
  test('một file hỏng: file khác vẫn đồng bộ, file hỏng không bị ghi đè, sửa xong thì chạy lại', async () => {
    await A.repo.putRow('transactions', tx('a'));
    await A.repo.putRow('notes', note());
    await sync(A);
    const good = remote.files.get(DEC)!;
    remote.edit(DEC, '[{"id": hỏng');
    at(1);
    await A.repo.putRow('transactions', tx('b'));
    await A.repo.putRow('notes', note({ body: 'mới' }));
    await A.engine.sync();
    expect(A.engine.getStatus()).toMatchObject({ state: 'error', pending: 1 });
    expect(A.engine.getStatus().message).toContain(DEC);
    expect(remote.files.get(DEC)).toBe('[{"id": hỏng');
    expect(remote.files.get('notes/n1.json')).toContain('mới');
    expect(await ids(A)).toEqual(['a', 'b']);

    remote.edit(DEC, good);
    await sync(A, B);
    expect(await ids(B)).toEqual(['a', 'b']);
  });

  test('nội dung tải về không khớp SHA thì không dùng', async () => {
    await A.repo.putRow('notes', note());
    await sync(A);
    const blob = remote.blob.bind(remote);
    remote.blob = async (sha) => (await blob(sha)).replace('Gạo', 'G?o');
    await B.engine.sync();
    expect(B.engine.getStatus().state).toBe('error');
    expect(await B.db.notes.count()).toBe(0);
  });

  test('StaleHeadError 5 lần: dừng, giữ outbox', async () => {
    await A.repo.putRow('notes', note());
    remote.hook = (op) => { if (op === 'commit') throw new StaleHeadError(); };
    await A.engine.sync();
    expect(remote.count('commit')).toBe(5);
    expect(A.engine.getStatus()).toMatchObject({ state: 'error', pending: 1 });
    expect(await A.db.outbox.count()).toBe(1);
  });

  test('AuthError: needs-token, dữ liệu còn nguyên, không gọi GitHub thêm', async () => {
    await A.repo.putRow('notes', note());
    remote.hook = () => { throw new AuthError(); };
    await A.engine.sync();
    expect(A.engine.getStatus()).toMatchObject({ state: 'needs-token', pending: 1 });
    expect(await A.db.notes.count()).toBe(1);
    remote.calls.length = 0;
    await A.engine.sync();
    expect(remote.calls).toEqual([]);
  });

  test('schema mới hơn: needs-update, không ghi gì ở cả hai phía', async () => {
    remote.edit('meta.json', '{"app":"so-tay","schema":2}\n');
    remote.edit('notes/n9.json', '[{"dạng":"mới"}]');
    await A.repo.putRow('notes', note());
    const commits = remote.commits.size;
    await A.engine.sync();
    expect(A.engine.getStatus().state).toBe('needs-update');
    expect(remote.commits.size).toBe(commits);
    expect(await A.db.files.count()).toBe(0);
  });

  test('meta.json không đọc được thì dừng, không ghi gì', async () => {
    remote.edit('meta.json', '{"app":"khác"}');
    await A.repo.putRow('notes', note());
    const commits = remote.commits.size;
    await A.engine.sync();
    expect(A.engine.getStatus().state).toBe('error');
    expect(A.engine.getStatus().message).toContain('meta.json');
    expect(remote.commits.size).toBe(commits);
  });

  test('mất mạng: thử lại sau 5, 10, 20... tối đa 300 giây, có mạng thì tính lại từ đầu', async () => {
    const waits: number[] = [];
    remote.hook = () => { throw new NetworkError(true); };
    for (let i = 0; i < 8; i++) {
      await A.engine.sync();
      waits.push((A.engine.getStatus().retryAt! - T0) / 1000);
    }
    expect(waits).toEqual([5, 10, 20, 40, 80, 160, 300, 300]);
    remote.hook = () => {};
    await sync(A);
    expect(A.engine.getStatus().retryAt).toBeUndefined();
    remote.hook = () => { throw new NetworkError(false); };
    await A.engine.sync();
    expect(A.engine.getStatus()).toMatchObject({ state: 'waiting', retryAt: T0 + 5000 });
  });

  test('gọi sync() 5 lần cùng lúc: tối đa 2 lượt chạy', async () => {
    await sync(A);
    remote.calls.length = 0;
    await Promise.all(Array.from({ length: 5 }, () => A.engine.sync()));
    expect(remote.count('head')).toBe(2);
  });

  test('nhớ lần đồng bộ gần nhất sau khi mở lại app', async () => {
    await sync(A);
    expect(A.engine.getStatus().lastSyncedAt).toBe(T0);
    at(100);
    remote.hook = () => { throw new NetworkError(true); };
    const reopened = createSyncEngine(A.db, remote);
    await reopened.sync();
    expect(reopened.getStatus()).toMatchObject({ state: 'offline', lastSyncedAt: T0 });
  });
});
