import { expect, type Page, test } from '@playwright/test';
import { serveFakeGitHub } from './fakeGitHub';

async function connect(page: Page) {
  await page.goto('./');
  await page.getByLabel('Tài khoản GitHub').fill('ai-do');
  await page.getByLabel(/Tên repo/).fill('kho');
  await page.getByLabel('Token', { exact: true }).fill('github_pat_BIA');
  await page.getByRole('button', { name: 'Kết nối' }).click();
}

test('kết nối, đồng bộ, rồi mất mạng tải lại trang: app và dữ liệu vẫn hiện', async ({
  page,
  context,
}) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  const { remote } = await serveFakeGitHub(context);

  await connect(page);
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
  await connect(page);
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
  await connect(page);
  for (const path of ['ghi-chu', 'cai-dat', 'cai-dat/ket-noi', 'cai-dat/dung-luong']) {
    await page.goto(`./#/${path}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
});
