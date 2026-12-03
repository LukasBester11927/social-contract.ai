import { expect, test } from '@playwright/test';

test.describe('public site', () => {
  test('renders the landing page', async ({ page }) => {
    await page.goto('/');

    await expect(page).toHaveTitle(/Social Contract/);
    await expect(
      page.getByRole('heading', { level: 1, name: /municipal governance scoring/i }),
    ).toBeVisible();
  });

  test('navigates to sign in', async ({ page }) => {
    await page.goto('/');

    await page.getByRole('link', { name: 'Log in', exact: true }).first().click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Log in to your account',
    );
  });

  test('offers no way to register', async ({ page }) => {
    await page.goto('/');

    // An account starts with an admin's invitation now, so nothing on the
    // public site may advertise one. Header, footer and mobile menu all draw
    // from the same lists, so one sweep of the page covers all three.
    await expect(
      page.getByRole('link', { name: /sign up|create account/i }),
    ).toHaveCount(0);

    // And the route itself is gone rather than merely unlinked.
    await page.goto('/register');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found');
  });

  test('shows a not-found page for unknown routes', async ({ page }) => {
    await page.goto('/no-such-page');

    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found');
  });
});

test.describe('email verification', () => {
  /**
   * Unique per call, not just per millisecond. `Date.now()` alone collided:
   * Playwright runs these in parallel workers, two of which started inside the
   * same millisecond and the second got "already in use".
   */
  const newAddress = () =>
    `e2e.${Date.now()}.${Math.random().toString(36).slice(2, 10)}@example.test`;

  /**
   * Skipped, not deleted. The journey it walks is still the right one, but
   * `/register` and `POST /auth/register` are both switched off, so there is
   * no longer a way for a browser to create an account out of nothing. When
   * this comes back it will start from an invitation link instead: an admin
   * token, `POST /admin/invitations`, then `/invitations/:token`. Everything
   * from the verify screen onwards holds either way.
   */
  test.skip('registering leads to the verify screen and no further', async ({
    page,
  }) => {
    // One registration covering the whole journey rather than three tests
    // registering three times: the API allows five per IP per hour, and a
    // suite that spends that budget on setup starts failing on a rerun.
    const email = newAddress();

    await page.goto('/register');
    await page.getByLabel('Email *', { exact: true }).fill(email);
    await page.getByLabel('Password *', { exact: true }).fill('an-e2e-password-1234');
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Continue' }).click();

    await expect(page).toHaveURL(/\/verify-email$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Verify your email',
    );
    await expect(page.getByText(email)).toBeVisible();

    // verifiedGuard, not authGuard: there is a session, it is just unconfirmed.
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/verify-email$/);

    // And the guard order holds: an unverified account asking for the
    // onboarding form is sent to verify first, not shown the form.
    await page.goto('/onboarding');
    await expect(page).toHaveURL(/\/verify-email$/);

    // Closing leaves the flow but not the account, so the header still knows
    // who this is.
    await page.getByRole('button', { name: 'Close' }).click();
    await expect(page).toHaveURL('/');
    await expect(page.getByText(email.split('@')[0], { exact: true })).toBeVisible();

    // And signing out from the account menu really ends the session, rather
    // than only hiding the chip.
    await page.getByRole('button', { name: /Account menu/ }).click();
    await page.getByRole('menuitem', { name: 'Sign out' }).click();

    // The chip going is the visible half. "Log in" is not asserted here
    // because three links carry that name (header, footer and the mobile
    // menu), and the guard below is the half that proves the session is
    // actually gone rather than merely hidden.
    await expect(page.getByRole('button', { name: /Account menu/ })).toHaveCount(0);

    await page.goto('/dashboard');
    await expect(page).toHaveURL('/login?returnUrl=%2Fdashboard');
  });

  test('refuses a link that carries no token', async ({ page }) => {
    await page.goto('/verify-email/confirm');

    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'That link did not work',
    );
  });
});

test.describe('auth guard', () => {
  test('sends an anonymous visitor from the dashboard to the login form', async ({
    page,
  }) => {
    await page.goto('/dashboard');

    // The path asked for is carried in the query string so the form can send
    // them back to it once they are in.
    await expect(page).toHaveURL('/login?returnUrl=%2Fdashboard');
    await expect(page.getByLabel('Email *', { exact: true })).toBeVisible();
  });

  test('shows the message the server sent for a rejected password', async ({
    page,
  }) => {
    await page.goto('/login');

    // The full label including its required marker, because a loose match on
    // "password" also finds the reveal button beside the box, which is
    // labelled "Show password".
    await page.getByLabel('Email *', { exact: true }).fill('nobody@example.test');
    await page.getByLabel('Password *', { exact: true }).fill('not-the-right-password');
    await page.getByRole('button', { name: 'Continue' }).click();

    await expect(page.getByRole('alert')).toHaveText('Invalid email or password');
    await expect(page).toHaveURL(/\/login$/);
  });
});
