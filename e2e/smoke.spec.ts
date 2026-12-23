import { expect, test } from '@playwright/test';

test('màn đăng nhập hiện đủ ô nhập', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'CHUM CHUM BAKERY' })).toBeVisible();
  await expect(page.getByPlaceholder('Nhập tên đăng nhập')).toBeVisible();
  await expect(page.getByPlaceholder('Nhập mật khẩu')).toBeVisible();
});

test('API nội bộ từ chối khi chưa đăng nhập', async ({ request }) => {
  const res = await request.get('/api/users');
  expect(res.status()).toBe(401);
});

test('trang cửa hàng online mở được', async ({ page }) => {
  const res = await page.goto('/shop');
  expect(res?.status()).toBe(200);
  await expect(page.locator('body')).not.toContainText('Application error');
});
