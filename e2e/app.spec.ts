import { expect, type Page, test } from '@playwright/test';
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
  // Danh mục mặc định được thêm sau lượt kéo đầu tiên, rồi gửi lên.
  await page.getByRole('button', { name: 'Đồng bộ ngay' }).click();
  await expect.poll(() => remote.files.has('categories.json')).toBe(true);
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
  await expect(page.getByRole('heading', { name: 'Sổ Tay' })).toBeVisible();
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
  for (const path of ['ghi-chu', 'ghi-chu/luu-tru', 'ghi-chu/thung-rac', 'thu-chi', 'cai-dat', 'cai-dat/danh-muc', 'cai-dat/ngan-sach', 'cai-dat/ket-noi', 'cai-dat/dung-luong']) {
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

test('kéo để sắp xếp checklist, rồi hoàn tác', async ({ page, context }) => {
  await serveFakeGitHub(context);
  await connectAndOpen(page);
  await page.getByRole('button', { name: 'Thêm ghi chú' }).click();
  await page.getByLabel('Nội dung').fill('Gạo\nTrứng\nSữa');
  await page.getByRole('button', { name: 'Đổi thành checklist' }).click();
  const texts = () =>
    page.getByLabel('Nội dung mục').evaluateAll((els) => els.map((e) => (e as HTMLTextAreaElement).value));
  await expect.poll(texts).toEqual(['Gạo', 'Trứng', 'Sữa']);

  const from = (await page.getByRole('button', { name: 'Kéo để sắp xếp: Gạo' }).boundingBox())!;
  const to = (await page.getByRole('button', { name: 'Kéo để sắp xếp: Sữa' }).boundingBox())!;
  await page.mouse.move(from.x + 20, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(to.x + 20, to.y + 15, { steps: 5 });
  await page.mouse.move(to.x + 20, to.y + 40);
  await page.mouse.up();
  await expect.poll(texts).toEqual(['Trứng', 'Sữa', 'Gạo']);
  await page.getByRole('button', { name: 'Hoàn tác' }).click();
  await expect.poll(texts).toEqual(['Gạo', 'Trứng', 'Sữa']);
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

test('ghi một khoản chi từ màn hình chính không quá 4 lần chạm', async ({ page, context }) => {
  await serveFakeGitHub(context);
  await connectAndOpen(page);

  let taps = 0;
  const tap = async (name: string, role: 'link' | 'button' | 'radio' = 'button') => {
    const target = page.getByRole(role, { name, exact: true });
    // Chạm như ngón tay, tại chỗ đang thấy được: phải cuộn mới tới thì coi như chưa đạt.
    const box = (await target.locator(role === 'radio' ? 'xpath=..' : 'xpath=.').boundingBox())!;
    expect(box.y + box.height, name).toBeLessThanOrEqual(page.viewportSize()!.height);
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    taps++;
  };
  await tap('Thu chi', 'link');
  await expect(page.getByRole('button', { name: 'Thêm khoản' })).toBeVisible();
  await tap('Thêm khoản');
  await expect(page.getByLabel('Số tiền')).toBeFocused();
  await page.keyboard.type('45k');
  await expect(page.getByText('45.000 ₫')).toBeVisible();
  await tap('Ăn uống', 'radio');
  await tap('Lưu');
  await expect(page.getByRole('button', { name: /^Sửa khoản Ăn uống -45\.000 ₫/ })).toBeVisible();
  expect(taps).toBeLessThanOrEqual(4);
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
  expect(download.suggestedFilename()).toMatch(/^so-tay-\d{4}-\d{2}-\d{2}\.json$/);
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
