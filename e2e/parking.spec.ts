import { test, expect } from '@playwright/test';

// Anonymous visitor, API mocked: proves the routes, search -> detail flow and the sign-in gate
// without needing the parking tables (or Razorpay) to exist in the target database.
test.use({ storageState: { cookies: [], origins: [] } });

const spot = {
  id: '11111111-1111-4111-8111-111111111111',
  title: 'Covered slot near Metro',
  description: 'Easy access.',
  spotType: 'society',
  vehicleTypes: ['car'],
  locality: 'Indiranagar',
  city: 'Bengaluru',
  lat: null,
  lng: null,
  photos: [],
  amenities: ['covered'],
  hourlyPrice: 40,
  monthlyPrice: 2500,
  availDays: [0, 1, 2, 3, 4, 5, 6],
  availStartMin: 0,
  availEndMin: 1440,
  verified: true,
  ratingAvg: 4.5,
  ratingCount: 2,
  quote: null,
};

test.describe('Parking', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/parking?**', async route => {
      const action = new URL(route.request().url()).searchParams.get('action');
      const body =
        action === 'search'
          ? { success: true, spots: [spot] }
          : action === 'spot'
            ? { success: true, spot, busy: [], reviews: [] }
            : action === 'quote'
              ? { success: true, available: true }
              : { success: false, reason: 'Please sign in to continue.' };
      await route.fulfill({
        status: body.success ? 200 : 401,
        contentType: 'application/json',
        body: JSON.stringify(body),
      });
    });
  });

  test('search results lead to a bookable spot page that asks guests to sign in', async ({
    page,
  }) => {
    await page.goto('/parking?city=Bengaluru', { waitUntil: 'domcontentloaded' });
    await page.getByText('Covered slot near Metro').first().click();
    await expect(page).toHaveURL(/\/parking\/spot\/11111111-/);
    await expect(page.getByRole('heading', { name: 'Covered slot near Metro' })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByRole('button', { name: /sign in to book/i })).toBeVisible();
  });

  test('listing and dashboard ask guests to sign in', async ({ page }) => {
    await page.goto('/parking/list', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText(/sign in to list your spot/i)).toBeVisible({ timeout: 30_000 });
    await page.goto('/parking/my', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText(/sign in to see your parking/i)).toBeVisible({ timeout: 30_000 });
  });
});
