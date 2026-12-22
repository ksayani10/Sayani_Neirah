import { expect, Page, request } from '@playwright/test';

export const API = 'http://localhost:4000';

export async function resetDemo() {
  const ctx = await request.newContext();
  const login = await ctx.post(`${API}/auth/login`, { data: { email: 'admin@demo.test', password: 'Passw0rd!' } });
  const { token } = await login.json();
  const res = await ctx.post(`${API}/admin/reset`, { headers: { Authorization: `Bearer ${token}` } });
  expect(res.status(), 'reset requires DEMO_MODE=true on the API').toBe(200);
  await ctx.dispose();
}

export async function loginAs(page: Page, role: 'sales' | 'approver' | 'finance' | 'admin') {
  await page.goto('/login');
  await page.getByRole('button', { name: `Sign in as ${role}` }).click();
  await expect(page.getByTestId('role')).toHaveText(role.toUpperCase());
}

export async function logout(page: Page) {
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login/);
}
