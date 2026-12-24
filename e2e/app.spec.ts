import { devices, expect, type Page, test } from '@playwright/test';
import type { FakeRemote } from '../src/sync/fakeRemote';
import { serveFakeGitHub } from './fakeGitHub';

async function connect(page: Page) {
  await page.goto('./');
  await page.getByLabel('Tài khoản GitHub').fill('ai-do');
  await page.getByLabel(/Tên repo/).fill('kho');
  await page.getByLabel('Token', { exact: true }).fill('github_pat_BIA');
  await page.getByRole('button', { name: 'Kết nối' }).click();
}

/** Kết nối xong thì app tự mở lại; chờ hẳn màn hình chính rồi mới làm tiếp. */
async function connectAndOpen(page: Page) {
  await connect(page);
  await expect(page.getByRole('navigation', { name: 'Chính' })).toBeVisible();
}

test('kết nối, đồng bộ, rồi mất mạng tải lại trang: app và dữ liệu vẫn hiện', async ({
  page,
  context,
}) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  const { remote } = await serveFakeGitHub(context);

  await connectAndOpen(page);
  await page.getByRole('link', { name: 'Cài đặt' }).click();
  await expect(page.getByText(/Đã đồng bộ lúc/)).toBeVisible();
  await expect.poll(() => remote.files.has('meta.json')).toBe(true);
  await expect(page.getByText('Không có gì chờ gửi')).toBeVisible();
  expect(errors).toEqual([]);

  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await context.setOffline(true);
  await context.unroute('https://api.github.com/**');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Cài đặt' })).toBeVisible();
  await expect(page.getByText('ai-do/kho')).toBeVisible();
  await expect(page.getByText('Đang mất mạng')).toBeVisible();
  await expect(page.getByText(/Lần gần nhất/)).toBeVisible();
});

test('repo công khai bị từ chối', async ({ page, context }) => {
  const github = await serveFakeGitHub(context);
  github.isPrivate = false;
  await connect(page);
  await expect(page.getByRole('alert')).toContainText('công khai');
});

test('ngắt kết nối thì về màn hình đầu, máy không còn token', async ({ page, context }) => {
  await serveFakeGitHub(context);
  await connectAndOpen(page);
  await page.getByRole('link', { name: 'Cài đặt' }).click();
  await expect(page.getByText(/Đã đồng bộ lúc/)).toBeVisible();
  await page.getByRole('button', { name: 'Ngắt kết nối' }).click();
  await page.getByRole('button', { name: 'Ngắt và xóa khỏi máy' }).click();
  await expect(page.getByRole('heading', { name: 'QCnote' })).toBeVisible();
  const meta = await page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const open = indexedDB.open('so-tay');
        open.onerror = () => reject(new Error('không mở được'));
        open.onsuccess = () => {
          const count = open.result.transaction('meta').objectStore('meta').count();
          count.onsuccess = () => resolve(count.result);
        };
      }),
  );
  expect(meta).toBe(0);
});

test('trang không cuộn ngang trên điện thoại', async ({ page, context }) => {
  await serveFakeGitHub(context);
  await connectAndOpen(page);
  for (const path of ['ghi-chu', 'ghi-chu/luu-tru', 'ghi-chu/thung-rac', 'cai-dat', 'cai-dat/du-lieu', 'cai-dat/ket-noi', 'cai-dat/dung-luong']) {
    await page.goto(`./#/${path}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
});

test('viết ghi chú lúc mất mạng, tải lại vẫn còn, có mạng thì tự gửi', async ({ page, context }) => {
  const { remote } = await serveFakeGitHub(context);
  await connectAndOpen(page);
  await page.getByRole('link', { name: 'Cài đặt' }).click();
  await expect(page.getByText(/Đã đồng bộ lúc/)).toBeVisible();
  await expect(page.getByText(/App đã lưu vào máy/)).toBeVisible();
  await page.getByRole('link', { name: 'Ghi chú' }).click();

  await context.setOffline(true);
  await page.getByRole('button', { name: 'Thêm ghi chú' }).click();
  await page.getByLabel('Tiêu đề').fill('Đi chợ');
  await page.getByLabel('Nội dung').fill('Gạo');
  await page.getByRole('button', { name: /Xong/ }).click();
  await page.reload();
  await expect(page.getByText('Đi chợ')).toBeVisible();

  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect
    .poll(() => [...remote.files.keys()].filter((p) => p.startsWith('notes/')).length)
    .toBe(1);
});

/** Viết sẵn các ghi chú trên GitHub giả, ghi chú đầu đứng trên cùng. */
function seed(remote: FakeRemote, bodies: string[]) {
  bodies.forEach((body, i) => {
    const time = Date.now() - i * 60_000;
    remote.edit(`notes/n${i}.json`, `[\n${JSON.stringify({
      id: `n${i}`, kind: 'text', title: '', body, items: [], color: 'none', labels: [],
      pinned: false, archived: false, created_at: time, updated_at: time, deleted_at: null,
    })}\n]\n`);
  });
}
const cards = (page: Page) => page.locator('.note-card');
/** Thứ tự nhìn thấy trên màn hình, không phải thứ tự trong trang. */
const seen = (page: Page) =>
  cards(page).evaluateAll((els) =>
    els
      .map((el) => ({ box: el.getBoundingClientRect(), text: el.textContent }))
      .sort((a, b) => a.box.top - b.box.top || a.box.left - b.box.left)
      .map((c) => c.text),
  );
const center = async (page: Page, text: string) => {
  const box = (await cards(page).filter({ hasText: text }).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, width: box.width };
};

test('kéo chuột để sắp xếp: không mở ghi chú, tải lại và đồng bộ vẫn giữ thứ tự', async ({ page, context }) => {
  const { remote } = await serveFakeGitHub(context);
  seed(remote, ['Một', 'Hai', 'Ba', 'Bốn']);
  await connectAndOpen(page);
  await expect.poll(() => seen(page)).toEqual(['Một', 'Hai', 'Ba', 'Bốn']);

  const from = await center(page, 'Một');
  const to = await center(page, 'Bốn');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 20, from.y + 20, { steps: 3 });
  await page.mouse.move(to.x + 30, to.y, { steps: 5 });
  await page.waitForTimeout(100);
  await page.mouse.up();
  await expect.poll(() => seen(page)).toEqual(['Hai', 'Ba', 'Bốn', 'Một']);
  await expect(page.getByLabel('Ghi chú nhanh')).toBeVisible();
  // Thứ tự mới hiện ngay; kho ghi xong thì danh sách thôi dùng CSS order.
  await expect(page.locator('.note-card[style*="order:"]')).toHaveCount(0);
  await page.reload();
  await expect.poll(() => seen(page)).toEqual(['Hai', 'Ba', 'Bốn', 'Một']);
  await expect.poll(() => remote.files.get('notes/n0.json'), { timeout: 15_000 }).toContain('position');

  await cards(page).filter({ hasText: 'Một' }).click();
  await expect(page.getByLabel('Nội dung')).toHaveValue('Một');
});

test('điện thoại: nhấn giữ rồi kéo là dời, giữ rồi thả là menu, chạm là mở, vuốt là cuộn', async ({ page, context }) => {
  const { remote } = await serveFakeGitHub(context);
  seed(remote, Array.from({ length: 30 }, (_, i) => `Ghi chú ${i}.`));
  await connectAndOpen(page);
  await expect(cards(page)).toHaveCount(30);
  const cdp = await context.newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const slide = async (x1: number, y1: number, x2: number, y2: number) => {
    for (let i = 1; i <= 8; i++) {
      await touch('touchMove', x1 + ((x2 - x1) * i) / 8, y1 + ((y2 - y1) * i) / 8);
      await page.waitForTimeout(16);
    }
  };
  const scroll = () => page.evaluate(() => window.scrollY);

  const a = await center(page, 'Ghi chú 0.');
  const b = await center(page, 'Ghi chú 3.');
  await touch('touchStart', a.x, a.y);
  await page.waitForTimeout(550);
  await slide(a.x, a.y, b.x + 20, b.y);
  await page.waitForTimeout(100);
  await touch('touchEnd');
  await expect.poll(async () => (await seen(page)).slice(0, 4)).toEqual(
    ['Ghi chú 1.', 'Ghi chú 2.', 'Ghi chú 3.', 'Ghi chú 0.']);
  expect(await scroll()).toBe(0);

  await touch('touchStart', a.x, a.y);
  await page.waitForTimeout(550);
  await touch('touchEnd');
  await expect(page.getByRole('menu')).toBeVisible();
  await page.waitForTimeout(150);
  await page.getByRole('menuitem', { name: 'Ghim' }).tap();
  await expect(page.getByRole('heading', { name: 'Đã ghim' })).toBeVisible();

  const mid = await center(page, 'Ghi chú 6.');
  await touch('touchStart', mid.x, mid.y);
  await slide(mid.x, mid.y, mid.x, mid.y - 200);
  await touch('touchEnd');
  await expect.poll(scroll).toBeGreaterThan(50);
  await expect(page.getByRole('menu')).toHaveCount(0);

  await cards(page).filter({ hasText: 'Ghi chú 12.' }).tap();
  await expect(page.getByLabel('Nội dung')).toHaveValue('Ghi chú 12.');
});

/** Ảnh JPEG bịa, vẽ ngay trong trang. */
const photo = async (page: Page, width: number, height: number) =>
  Buffer.from(
    await page.evaluate(([w, h]) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = 'teal';
      ctx.fillRect(0, 0, w!, h! / 2);
      return canvas.toDataURL('image/jpeg').split(',')[1]!;
    }, [width, height]),
    'base64',
  );

test('chèn ảnh từ ô ghi nhanh: thu nhỏ, hiện ở thẻ, lên GitHub, máy mới tải về xem được', async ({ page, context, browser }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const { remote } = await serveFakeGitHub(context);
  await connectAndOpen(page);
  await page.getByLabel('Ghi chú nhanh').fill('Biên lai');
  await page.getByTestId('file-input').setInputFiles({
    name: 'IMG_1.jpg', mimeType: 'image/jpeg', buffer: await photo(page, 4000, 3000),
  });
  await expect(page.getByLabel('Nội dung')).toHaveValue('Biên lai');
  const image = page.getByRole('button', { name: 'Xem ảnh IMG_1.jpg' }).locator('img');
  const width = (img: typeof image) => img.evaluate((el) => (el as HTMLImageElement).naturalWidth);
  await expect.poll(() => width(image)).toBe(2048);
  await page.getByRole('button', { name: /Xong/ }).click();
  await expect.poll(() => width(page.getByRole('img', { name: 'IMG_1.jpg' }))).toBe(2048);
  await expect
    .poll(() => [...remote.files.keys()].some((p) => p.startsWith('attachments/')), { timeout: 15_000 })
    .toBe(true);

  const other = await browser.newContext({ baseURL: 'http://localhost:4173/so-tay/' });
  await serveFakeGitHub(other, remote);
  const second = await other.newPage();
  await connectAndOpen(second);
  await expect.poll(() => width(second.getByRole('img', { name: 'IMG_1.jpg' }))).toBe(2048);
  await other.close();
  expect(errors).toEqual([]);
});

test('ghi đè rồi khôi phục bản cũ từ GitHub', async ({ page, context }) => {
  const { remote } = await serveFakeGitHub(context);
  const note = (body: string, updated_at: number) =>
    `[\n${JSON.stringify({
      id: 'n1', kind: 'text', title: 'Đi chợ', body, items: [], color: 'none', labels: [],
      pinned: false, archived: false, created_at: 1, updated_at, deleted_at: null,
    })}\n]\n`;
  remote.edit('notes/n1.json', note('Gạo ST25 10kg\nTrứng', 1000));
  remote.edit('notes/n1.json', note('Gạo 5kg\nTrứng', Date.now()));
  await connectAndOpen(page);
  await page.getByText('Đi chợ').click();
  await page.getByRole('button', { name: 'Lịch sử' }).click();
  await page.getByRole('button', { name: 'Xem bản cũ hơn trên GitHub' }).click();
  await expect(page.getByRole('article')).toContainText('Gạo ST25 10kg');
  await page.getByRole('button', { name: 'Khôi phục bản này' }).click();
  await expect(page.getByLabel('Nội dung')).toHaveValue('Gạo ST25 10kg\nTrứng');
});

test('xuất dữ liệu ra file rồi khôi phục lại', async ({ page, context }) => {
  await serveFakeGitHub(context);
  await connectAndOpen(page);
  await page.getByRole('button', { name: 'Thêm ghi chú' }).click();
  await page.getByLabel('Nội dung').fill('bản đã xuất');
  await page.getByRole('button', { name: /Xong/ }).click();
  await expect(page.getByText('bản đã xuất')).toBeVisible();

  await page.getByRole('link', { name: 'Cài đặt' }).click();
  await page.getByRole('link', { name: 'Xuất và khôi phục' }).click();
  await page.getByRole('button', { name: 'Tạo bản sao lưu' }).click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: /^Lưu file/ }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/^qcnote-\d{4}-\d{2}-\d{2}\.json$/);
  const path = await download.path();

  await page.getByRole('link', { name: 'Ghi chú' }).click();
  await page.getByText('bản đã xuất').click();
  await page.getByLabel('Nội dung').fill('ghi đè nhầm');
  await page.getByRole('button', { name: /Xong/ }).click();
  await page.goto('./#/cai-dat/du-lieu');
  await page.getByLabel('Chọn file sao lưu').setInputFiles(path);
  await page.getByRole('button', { name: 'Khôi phục', exact: true }).click();
  await expect(page.getByText('Đã khôi phục 1 mục')).toBeVisible();
  await page.goto('./#/ghi-chu');
  await expect(page.getByText('bản đã xuất')).toBeVisible();
});

test('máy tính: không còn thanh bên, vào Cài đặt bằng icon rồi quay lại', async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: 'http://localhost:4173/so-tay/',
    ...devices['Desktop Chrome'],
  });
  const { remote } = await serveFakeGitHub(context);
  seed(remote, ['Gạo', 'Trứng']);
  const page = await context.newPage();
  await connect(page);
  await expect(cards(page)).toHaveCount(2);
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await page.getByRole('link', { name: 'Cài đặt' }).click();
  await expect(page.getByRole('heading', { name: 'Cài đặt' })).toBeVisible();
  await page.getByRole('link', { name: 'Ghi chú' }).click();
  await expect(cards(page)).toHaveCount(2);
  await context.close();
});
