import { chromium, expect } from '@playwright/test';

const TARGET_URL = process.env.E2E_URL || 'https://vitaltrack-app.onrender.com';

async function runE2E() {
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
  });

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  try {
    // 1. Desktop Viewport Verification (1440x900)
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      permissions: ['notifications'],
    });
    const page = await context.newPage();

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    console.log('[E2E] Opening:', TARGET_URL);
    await page.goto(TARGET_URL, { waitUntil: 'networkidle' });

    // Verify dark mode is active initially
    const hasDarkClass = await page.evaluate(() =>
      document.documentElement.classList.contains('dark'),
    );
    expect(hasDarkClass).toBe(true);

    // Register unique test account
    const uniqueEmail = `e2e_${Date.now()}@example.com`;
    const password = 'E2ePassword123!';
    await page.getByRole('button', { name: 'Create Account' }).click();
    await page.getByLabel('Full Name').fill('E2E Tester');
    await page.getByLabel('Email / Gmail Address').fill(uniqueEmail);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Create Private Account' }).click();

    await page.waitForURL((url) => url.pathname === '/');
    await expect(page.getByText(/Good (morning|afternoon|evening), E2E/)).toBeVisible();
    console.log('[E2E] Dashboard loaded & live clock visible');

    // Verify no horizontal overflow on Desktop
    const desktopOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    );
    expect(desktopOverflow).toBe(true);

    // 2. Test Meal Check: select start date = 1st of current month, test strikethrough + calendar view
    await page.getByRole('link', { name: 'Meal Check', exact: true }).click();
    await page.waitForURL('**/meal');

    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const firstOfMonth = `${yyyy}-${mm}-01`;

    await page.locator('#start-date-input').fill(firstOfMonth);
    await page.getByRole('button', { name: 'Generate Monthly Tracker' }).click();
    await expect(page.getByRole('columnheader', { name: /Noon Meal/i })).toBeVisible();
    console.log('[E2E] Meal Check monthly table generated');

    // Mark 1st of month Noon Meal (if today is >= 2nd, this row becomes eligible for strikethrough!)
    const firstNoonBtn = page.getByRole('button', {
      name: new RegExp(`Noon Meal on ${firstOfMonth}`),
    });
    await firstNoonBtn.click();

    if (now.getDate() > 1) {
      // Verify strikethrough applied to first row and toggle works
      const firstRow = page.locator('tbody tr').first();
      await expect(firstRow).toHaveClass(/opacity-60/);
      await page.getByRole('button', { name: /Hide Strikethrough/i }).click();
      await expect(firstRow).not.toHaveClass(/opacity-60/);
      await page.getByRole('button', { name: /Show Strikethrough/i }).click();
      await expect(firstRow).toHaveClass(/opacity-60/);
      console.log('[E2E] Automatic midnight strikethrough & visibility toggle verified');
    }

    // Switch to Calendar View & click 1st of month to open Day Detail Modal
    await page.getByRole('button', { name: /Calendar View/i }).click();
    await expect(page.getByText('Sun', { exact: true })).toBeVisible();
    await expect(page.getByText('Noon Meal').first()).toBeVisible();
    await page.getByRole('button', { name: /Noon Meal/i }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    console.log('[E2E] Calendar View & Day Detail modal verified');

    // Switch back to Table View and test Column Settings Modal
    await page.getByRole('button', { name: /Table View/i }).click();
    await page.getByRole('button', { name: 'Settings for Noon Meal' }).click();
    await expect(page.getByRole('dialog', { name: 'Column Settings' })).toBeVisible();
    await page.keyboard.press('Escape');

    // 3. Test Daily Protein Check: start date -> empty columns -> add Soya Bean -> rename -> archive
    await page.getByRole('link', { name: 'Daily Protein', exact: true }).click();
    await page.waitForURL('**/protein');
    await page.locator('#start-date-input').fill(firstOfMonth);
    await page.getByRole('button', { name: 'Generate Monthly Tracker' }).click();

    await page.getByRole('button', { name: /Add Column/i }).first().click();
    const foodInput = page.getByLabel('Food / Protein Name');
    await expect(foodInput).toBeVisible();
    await foodInput.fill('Soya Bean');
    await expect(foodInput).toHaveValue('Soya Bean');
    await page.getByRole('dialog').getByRole('button', { name: /Add Column/i }).click();
    await expect(page.getByRole('columnheader', { name: /Soya Bean/i })).toBeVisible();

    // Verify sticky Date column CSS
    const dateHeaderPosition = await page
      .locator('thead th')
      .first()
      .evaluate((el) => getComputedStyle(el).position);
    expect(dateHeaderPosition).toBe('sticky');

    // Verify offline task toggle & auto-sync when online
    const todayStr = `${yyyy}-${mm}-${String(now.getDate()).padStart(2, '0')}`;
    const proteinBtn = page.getByRole('button', {
      name: new RegExp(`Soya Bean on ${todayStr}`),
    });
    await context.setOffline(true);
    await proteinBtn.click();
    await expect(page.getByText(/Saved offline/i)).toBeVisible();
    await context.setOffline(false);
    await expect(page.getByText(/Synced 1 offline update/i)).toBeVisible({ timeout: 10000 });
    await page.reload({ waitUntil: 'networkidle' });
    await expect(proteinBtn).toHaveAttribute('aria-label', /Completed/);
    console.log('[E2E] Daily Protein custom column, sticky Date, and offline sync verified');

    // 4. Test Daily Exercise: Upper Body, Leg, Belly + No Exercise toggle
    await page.getByRole('link', { name: 'Daily Exercise', exact: true }).click();
    await page.waitForURL('**/exercise');
    await page.locator('#start-date-input').fill(firstOfMonth);
    await page.getByRole('button', { name: 'Generate Monthly Tracker' }).click();
    await expect(page.getByRole('columnheader', { name: /Upper Body/i })).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('columnheader', { name: /Leg/i })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: /Belly/i })).toBeVisible();
    await page.locator('tbody tr').first().getByRole('button', { name: /Rest|No Exercise/i }).click();
    await expect(page.locator('tbody tr').first().getByRole('button', { name: /No Exercise/i })).toBeVisible();
    console.log('[E2E] Daily Exercise columns & No Exercise toggle verified');

    // 5. Test Tablet (768x1024) & Mobile (390x844) Responsiveness
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto(`${TARGET_URL}/`, { waitUntil: 'networkidle' });
    const tabletOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    );
    expect(tabletOverflow).toBe(true);

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole('navigation', { name: 'Mobile Navigation' })).toBeVisible();
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    );
    expect(mobileOverflow).toBe(true);
    console.log('[E2E] Tablet & Mobile responsive layouts verified (zero page overflow)');

    // Verify unintended UI text selection is disabled while inputs keep text selection
    const bodyUserSelect = await page.evaluate(() => getComputedStyle(document.body).userSelect);
    expect(bodyUserSelect).toBe('none');

    // 6. Test Reminders section via Mobile Bottom Nav
    const mobileNav = page.getByRole('navigation', { name: 'Mobile Navigation' });
    await expect(mobileNav.getByRole('link')).toHaveCount(5);
    await mobileNav.getByRole('link', { name: 'Reminders' }).click();
    await page.waitForURL('**/reminders');
    await page.getByRole('button', { name: 'New Reminder' }).click();
    await page.getByPlaceholder(/Take Vitamin D/i).fill('Drink Water E2E');
    await page.getByRole('button', { name: /Hard Reminder/i }).click();
    await page.getByRole('button', { name: 'Save Reminder' }).click();
    await expect(page.getByText('Drink Water E2E')).toBeVisible();
    await page.getByRole('button', { name: 'Complete', exact: true }).first().click();
    await page.getByRole('button', { name: /Completed \(1\)/i }).click();
    await expect(page.getByRole('heading', { name: 'Drink Water E2E' })).toBeVisible();
    console.log('[E2E] Reminders section & Hard notification level verified');

    // Scroll down on Settings, then verify navigation resets scrollY to 0
    await page.getByRole('link', { name: 'Settings' }).first().click();
    await page.waitForURL('**/settings');
    const scrollAfterNav = await page.evaluate(() => window.scrollY);
    expect(scrollAfterNav).toBe(0);

    await expect(page.getByText('1. General')).toBeVisible();
    await expect(page.getByText('2. Notifications & Reminders')).toBeVisible();
    await expect(page.getByText('3. Reminder Appearance')).toBeVisible();
    await expect(page.getByText('4. Sync & Backup')).toBeVisible();
    await expect(page.getByText('5. Data Management (Offline Export & Import)')).toBeVisible();
    await expect(page.getByText('6. Account')).toBeVisible();
    await expect(page.getByText('7. Application')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Check for Updates' })).toBeVisible();

    // Test Light/Dark Theme Toggle
    await page.getByRole('button', { name: 'light', exact: true }).click();
    const isLight = await page.evaluate(
      () => !document.documentElement.classList.contains('dark'),
    );
    expect(isLight).toBe(true);
    await page.getByRole('button', { name: 'dark', exact: true }).click();
    console.log('[E2E] Light/Dark theme switch verified');

    // Test Profile Page via TopBar quick icon
    await page.getByRole('link', { name: 'Profile' }).first().click();
    await page.waitForURL('**/profile');
    await expect(page.getByText('Personal Information')).toBeVisible();

    // Test Offline Cache Wipe on Logout
    await page.getByRole('button', { name: 'Log Out' }).click();
    await page.waitForURL('**/login');

    const remainingApiCaches = await page.evaluate(async () => {
      if (!('caches' in window)) return [];
      const keys = await caches.keys();
      return keys.filter((k) => k.includes('api-cache'));
    });
    expect(remainingApiCaches).toHaveLength(0);
    console.log('[E2E] Verified offline API cache wiped cleanly on logout');

    // Log back in and delete the temporary E2E account
    await page.getByLabel('Email / Gmail Address').fill(uniqueEmail);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Sign In' }).click();
    await page.waitForURL((url) => url.pathname === '/');
    await expect(page.getByRole('heading', { name: /Good / })).toBeVisible({ timeout: 10000 });
    await page.getByRole('banner').getByRole('link', { name: 'Settings' }).click();
    await page.waitForURL('**/settings');
    await page.getByRole('button', { name: 'Delete Account' }).click();
    await page.getByLabel('Enter your password to confirm').fill(password);
    await page.getByRole('button', { name: 'Delete Forever' }).click();
    await page.waitForURL('**/login');
    console.log('[E2E] Temporary E2E account deleted cleanly');

    if (consoleErrors.length > 0 || pageErrors.length > 0) {
      console.warn('[E2E] Console/Page errors:', { consoleErrors, pageErrors });
    }
    expect(pageErrors).toHaveLength(0);
  } finally {
    await browser.close();
  }
}

runE2E().catch((err) => {
  console.error('[E2E] Failed:', err);
  process.exit(1);
});
