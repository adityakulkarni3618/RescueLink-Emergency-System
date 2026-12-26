const { test, expect } = require('@playwright/test');

test.describe('Theme Switching, Apple-Style Fold OTP & Micro-Interactions', () => {
  test('Light/Dark themes render clean official white surfaces and FoldOtpVerification stays sharp & uncorrupted', async ({ page }) => {
    test.setTimeout(90000);
    await page.goto('/');

    // 1. Verify initial dark theme
    await expect(page.locator('body')).toHaveAttribute('data-theme', 'dark-sky-breeze');

    // 2. Toggle to Light Theme and assert clean official white header & slate ink (zero navy #1b4f72 / bluish wash)
    const themeBtn = page.locator('.theme-switcher-btn');
    await expect(themeBtn).toBeVisible({ timeout: 20000 });
    await themeBtn.click();
    await expect(page.locator('body')).toHaveAttribute('data-theme', 'light-sky-breeze');

    await expect.poll(async () => {
      return await page.evaluate(() => ({
        bodyBg: getComputedStyle(document.body).backgroundColor,
        headerBg: document.querySelector('header') ? getComputedStyle(document.querySelector('header')).backgroundColor : null,
      }));
    }, { timeout: 5000 }).toEqual({
      bodyBg: 'rgb(248, 250, 252)',
      headerBg: 'rgb(255, 255, 255)',
    });

    // Switch back to dark mode so we also verify dark-mode immunity of white Apple OTP card
    await themeBtn.click();
    await expect(page.locator('body')).toHaveAttribute('data-theme', 'dark-sky-breeze');

    // 3. Navigate to Hospital login -> Forgot Password -> trigger OTP to mount FoldOtpVerification in Dark Mode
    await page.getByText('HOSPITAL COMMAND').click();
    await page.getByText(/Forgot Password/i).click();
    await page.getByPlaceholder('e.g. admin@hospital.com or REG-1234').fill('hosp.e2e@rescuelink.com');
    await page.getByRole('button', { name: /SEND VERIFICATION CODE/i }).click();

    const otpCard = page.locator('.rl-fold-otp-card');
    await expect(otpCard).toBeVisible({ timeout: 15000 });

    const otpAppearance = await otpCard.evaluate((el) => {
      const h3 = el.querySelector('h3');
      const pasteBtn = Array.from(el.querySelectorAll('button')).find((b) => b.textContent.includes('Paste code'));
      return {
        h3Color: h3 ? getComputedStyle(h3).color : null,
        cardBg: getComputedStyle(el).backgroundColor,
        pasteBg: pasteBtn ? getComputedStyle(pasteBtn).backgroundColor : null,
        pasteBorderWidth: pasteBtn ? getComputedStyle(pasteBtn).borderTopWidth : null,
      };
    });

    // Crisp near-black heading inside white Apple card (not pale blue #e0eaff) & clean minimal Paste button
    expect(otpAppearance.h3Color).toBe('rgb(9, 9, 11)');
    expect(otpAppearance.pasteBg).toBe('rgba(0, 0, 0, 0)');
    expect(otpAppearance.pasteBorderWidth).toBe('0px');

    // Enter OTP and confirm input holds digits
    const otpInput = otpCard.locator('input[autocomplete="one-time-code"]');
    await otpInput.fill('482961');
    expect(await otpInput.inputValue()).toBe('482961');
  });

  test('Buttons, close/eye icons, toggle pills, tabs, and Role switch work cleanly in Dark and Light themes', async ({ page }) => {
    test.setTimeout(120000);
    const pageErrors = [];
    page.on('pageerror', (err) => {
      console.log('[PAGEERROR]', err.message);
      pageErrors.push(err.message);
    });

    await page.goto('/');

    // 0. Verify ThemeSwitcher button is circular, unclipped, and renders visible sun/moon SVG in both Dark & Light modes
    for (const targetMode of ['dark-sky-breeze', 'light-sky-breeze']) {
      if (targetMode === 'light-sky-breeze') {
        await page.locator('.theme-switcher-btn').click();
        await expect(page.locator('body')).toHaveAttribute('data-theme', 'light-sky-breeze');
      }
      const themeBtnMetrics = await page.locator('.theme-switcher-btn').evaluate((btn) => {
        const cs = getComputedStyle(btn);
        const r = btn.getBoundingClientRect();
        const svg = btn.querySelector('svg');
        const svgR = svg ? svg.getBoundingClientRect() : null;
        return {
          width: Math.round(r.width),
          height: Math.round(r.height),
          radius: parseFloat(cs.borderTopLeftRadius),
          paddingLeft: parseFloat(cs.paddingLeft),
          svgW: svgR ? Math.round(svgR.width) : 0,
          svgH: svgR ? Math.round(svgR.height) : 0,
        };
      });
      expect(themeBtnMetrics.width).toBeGreaterThanOrEqual(36);
      expect(themeBtnMetrics.height).toBeGreaterThanOrEqual(36);
      expect(themeBtnMetrics.radius).toBeGreaterThanOrEqual(18);
      expect(themeBtnMetrics.paddingLeft).toBe(0);
      expect(themeBtnMetrics.svgW).toBeGreaterThanOrEqual(16);
      expect(themeBtnMetrics.svgH).toBeGreaterThanOrEqual(16);
    }
    await page.locator('.theme-switcher-btn').click();
    await expect(page.locator('body')).toHaveAttribute('data-theme', 'dark-sky-breeze');

    // Verify Family Tracker gateway opens clean live tracker controls & Role return works
    await page.getByText('FAMILY TRACKER').click();
    await expect(page.getByText(/INSTANT READ-ONLY MISSION TRACKER/i)).toBeVisible();
    await page.getByRole('button', { name: /OPEN LIVE FAMILY TRACKER/i }).click();
    await expect(page.getByText(/FAMILY TRACKING PORTAL/i)).toBeVisible({ timeout: 20000 });
    await page.getByRole('button', { name: /ROLE/i }).click();
    await page.getByRole('button', { name: /ENTER SYSTEM/i }).nth(2).click();
    await page.locator('.rl-modal-card button', { hasText: '✕' }).first().click();

    // Return to main landing page and open Hospital Command login modal
    await page.goto('/');

    // 1. Open Hospital Login Modal and inspect Close X, Password Eye, and TabPillGlide in Dark Mode then Light Mode
    await page.getByText('HOSPITAL COMMAND').click();
    const eyeBtn = page.locator('button', { hasText: /👁️/ }).first();
    const closeBtn = page.locator('.rl-modal-card button', { hasText: '✕' }).first();
    await expect(eyeBtn).toBeVisible();
    await expect(closeBtn).toBeVisible();

    for (const expectedTheme of ['dark-sky-breeze', 'light-sky-breeze']) {
      if (expectedTheme === 'light-sky-breeze') {
        await page.locator('.theme-switcher-btn').click();
        await expect(page.locator('body')).toHaveAttribute('data-theme', 'light-sky-breeze');
      }
      const styles = await page.evaluate(() => {
        const closeEl = Array.from(document.querySelectorAll('.rl-modal-card button')).find((b) => b.textContent.trim() === '✕');
        const eyeEl = Array.from(document.querySelectorAll('.rl-modal-card button')).find((b) => b.textContent.includes('👁'));
        return {
          closeBorder: closeEl ? getComputedStyle(closeEl).borderTopWidth : null,
          closeBg: closeEl ? getComputedStyle(closeEl).backgroundColor : null,
          eyeBorder: eyeEl ? getComputedStyle(eyeEl).borderTopWidth : null,
          eyeBg: eyeEl ? getComputedStyle(eyeEl).backgroundColor : null,
          eyeHeight: eyeEl ? eyeEl.getBoundingClientRect().height : null,
        };
      });
      expect(styles.closeBorder).toBe('0px');
      expect(styles.closeBg).toBe('rgba(0, 0, 0, 0)');
      expect(styles.eyeBorder).toBe('0px');
      expect(styles.eyeBg).toBe('rgba(0, 0, 0, 0)');
      expect(styles.eyeHeight).toBeLessThan(36);
    }

    // Toggle back to dark, sign in to Hospital Command
    await page.locator('.theme-switcher-btn').click();
    await page.getByPlaceholder('user@gmail.com').fill('hosp.e2e@rescuelink.com');
    await page.getByPlaceholder('••••••••').fill('TestPass123!');
    await page.getByRole('button', { name: /ACCESS SYSTEM/i }).click();
    await expect(page.getByText(/E2E Trauma Hospital/i).first()).toBeVisible({ timeout: 30000 });

    // Switch all Hospital sidebar tabs in Dark & Light modes
    for (const theme of ['dark-sky-breeze', 'light-sky-breeze']) {
      if (theme === 'light-sky-breeze') {
        await page.locator('.theme-switcher-btn').click();
        await expect(page.locator('body')).toHaveAttribute('data-theme', 'light-sky-breeze');
      }
      await page.getByText('ER QUEUE & BEDS', { exact: true }).click();
      await expect(page.getByText(/HOSPITAL STAFF & DUTY ROSTER/i)).toBeVisible();
      await page.getByText('BLOOD BANK', { exact: true }).click();
      await page.getByText('INSURANCE CLAIM', { exact: true }).click();
      await expect(page.getByText(/INSURANCE PRE-APPROVAL ENGINE/i)).toBeVisible();
      await page.getByText('ANALYTICS', { exact: true }).click();
      await page.getByText('SETTINGS', { exact: true }).click();
      await expect(page.getByText(/Two-Factor Authentication/i)).toBeVisible();

      // Verify Disable 2FA confirmation modal now shows password + code inputs instead of failing silently
      await page.getByRole('button', { name: /DISABLE 2FA/i }).click();
      await expect(page.getByPlaceholder('Current Password', { exact: true })).toBeVisible();
      await expect(page.getByPlaceholder('6-digit 2FA Code', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: /^CANCEL$/i }).click();
    }

    // Test ROLE switch clears auth token & navigates cleanly to RoleSelector
    await page.getByRole('button', { name: /ROLE/i }).click();
    await expect(page.locator('body')).toContainText(/RESCUELINK EMERGENCY CARE SYSTEM|HOSPITAL COMMAND|PARAMEDIC HUB/i);
    const storedTokenAfterSwitch = await page.evaluate(() => sessionStorage.getItem('rescuelink_token'));
    expect(storedTokenAfterSwitch).toBeNull();

    // Sign into Ambulance Hub and check toggle-pill switches keep compact 28x14 sizing in Dark & Light modes
    await page.getByText('AMBULANCE UNIT').click();
    await page.getByPlaceholder('e.g. KA-01-EQ-9999').fill('KA01-E2E-001');
    await page.getByPlaceholder('••••••••').fill('TestPass123!');
    await page.getByRole('button', { name: /ACCESS SYSTEM/i }).click();
    await expect(page.getByText(/KA01-E2E-001/i).first()).toBeVisible({ timeout: 30000 });

    // Dismiss any pending alert/dispatch overlay left over from prior journey test
    const dismissPendingOverlays = async () => {
      for (let i = 0; i < 3; i++) {
        let dismissed = false;
        const ack = page.getByRole('button', { name: /ACKNOWLEDGE/i });
        if (await ack.isVisible({ timeout: 500 }).catch(() => false)) {
          await ack.click({ force: true }).catch(() => {});
          dismissed = true;
        }
        const decline = page.getByRole('button', { name: /DECLINE REQUEST/i });
        if (await decline.isVisible({ timeout: 500 }).catch(() => false)) {
          await decline.click({ force: true }).catch(() => {});
          dismissed = true;
        }
        if (!dismissed && i > 0) break;
      }
    };
    const clickAmbulanceTab = async (label) => {
      for (let attempt = 0; attempt < 3; attempt++) {
        await dismissPendingOverlays();
        try {
          await page.getByText(label, { exact: true }).click({ timeout: 4000 });
          return;
        } catch (err) {
          if (attempt === 2) throw err;
        }
      }
    };
    await dismissPendingOverlays();

    const pillBox = await page.locator('.rl-toggle-pill').first().evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { width: Math.round(r.width), height: Math.round(r.height) };
    });
    expect(pillBox.width).toBeLessThanOrEqual(32);
    expect(pillBox.height).toBeLessThanOrEqual(18);

    // Navigate Ambulance tabs and confirm zero runtime page errors
    await clickAmbulanceTab('CONSOLE SETTINGS');
    await expect(page.getByText(/TWO-FACTOR AUTHENTICATION/i)).toBeVisible();
    await clickAmbulanceTab('LIVE DISPATCH');
    await clickAmbulanceTab('PATIENT VITALS');
    await expect(page.getByText(/AWAITING PATIENT ENROLLMENT|PATIENT CONTACT/i)).toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  test('Continue with Face ID plays Scanning -> Processing -> Unlocked -> Wave Splash unlock sequence cleanly', async ({ page }) => {
    test.setTimeout(90000);
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/');
    await page.getByText('HOSPITAL COMMAND').click();

    const faceIdBtn = page.getByRole('button', { name: /Continue with Face ID/i });
    await expect(faceIdBtn).toBeVisible();

    // 1. Clicking with empty credentials opens Scanning mesh and cleanly prompts for credentials
    await faceIdBtn.click();
    await expect(page.getByRole('dialog', { name: /Face ID Scanning/i })).toBeVisible();
    await expect(page.getByText(/Enter your Portal ID and Password/i)).toBeVisible({ timeout: 5000 });

    // 2. With valid credentials, verify Scanning -> Processing -> Unlocked -> Wave Splash -> Dashboard
    await page.getByPlaceholder('user@gmail.com').fill('hosp.e2e@rescuelink.com');
    await page.getByPlaceholder('••••••••').fill('TestPass123!');
    await faceIdBtn.click();

    await expect(page.getByRole('dialog', { name: /Face ID Scanning/i })).toBeVisible();
    await expect(page.getByRole('dialog', { name: /Face ID Processing/i })).toBeVisible({ timeout: 5000 });
    await expect(page.getByRole('dialog', { name: /Face ID Unlocked/i })).toBeVisible({ timeout: 10000 });
    await expect(page.locator('.rl-wave-splash')).toBeVisible({ timeout: 5000 });
    await expect(page.getByText(/E2E Trauma Hospital/i).first()).toBeVisible({ timeout: 30000 });
    await expect(page.locator('.rl-wave-splash')).toBeHidden({ timeout: 5000 });

    expect(pageErrors).toEqual([]);
  });
});
