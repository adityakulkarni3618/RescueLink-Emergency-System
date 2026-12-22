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
});
