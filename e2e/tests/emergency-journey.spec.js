const { test, expect } = require('@playwright/test');

test.describe('RescueLink E2E Emergency Journey (SQLite)', () => {
  test('guest SOS -> ambulance dispatch -> hospital accept -> status update', async ({ browser }) => {
    test.setTimeout(120000);
    const geoOptions = {
      permissions: ['geolocation'],
      geolocation: { latitude: 18.5204, longitude: 73.8567 }
    };

    const hospitalContext = await browser.newContext(geoOptions);
    const ambulanceContext = await browser.newContext(geoOptions);
    const guestContext = await browser.newContext(geoOptions);

    const hospPage = await hospitalContext.newPage();
    const ambPage = await ambulanceContext.newPage();
    const guestPage = await guestContext.newPage();

    hospPage.on('console', (m) => { if (m.type() === 'error' || m.text().includes('[HOSPITAL]') || m.text().includes('[SOCKET]') || m.text().includes('[GPS_SYNC]')) console.log('[HOSP]', m.text()); });
    ambPage.on('console', (m) => { if (m.type() === 'error' || m.text().includes('[SOCKET]') || m.text().includes('[AUTH')) console.log('[AMB]', m.text()); });
    guestPage.on('console', (m) => { if (m.type() === 'error' || m.text().includes('[SOCKET]')) console.log('[GUEST]', m.text()); });
    hospPage.on('pageerror', (err) => console.log('[HOSP PAGEERROR]', err.stack || err.message));
    ambPage.on('pageerror', (err) => console.log('[AMB PAGEERROR]', err.stack || err.message));
    guestPage.on('pageerror', (err) => console.log('[GUEST PAGEERROR]', err.stack || err.message));
    hospPage.on('response', (r) => { if (r.status() >= 500) console.log('[HOSP 500]', r.status(), r.url()); });
    ambPage.on('response', (r) => { if (r.status() >= 500) console.log('[AMB 500]', r.status(), r.url()); });
    guestPage.on('response', (r) => { if (r.status() >= 500) console.log('[GUEST 500]', r.status(), r.url()); });

    try {
      console.log('[E2E] Step 1: Hospital login');
      await hospPage.goto('/');
      await hospPage.getByText('HOSPITAL COMMAND').click();
      await hospPage.getByPlaceholder('user@gmail.com').fill('hosp.e2e@rescuelink.com');
      await hospPage.getByPlaceholder('••••••••').fill('TestPass123!');
      await hospPage.getByRole('button', { name: /ACCESS SYSTEM/i }).click();
      await expect(hospPage.getByText(/E2E Trauma Hospital/i).first()).toBeVisible({ timeout: 30000 });
      await expect(hospPage.getByText(/SYNC: ON/i)).toBeVisible({ timeout: 25000 });

      console.log('[E2E] Step 2: Ambulance login');
      await ambPage.goto('/');
      await ambPage.getByText('PARAMEDIC HUB').click();
      await ambPage.getByPlaceholder('e.g. KA-01-EQ-9999').fill('KA01-E2E-001');
      await ambPage.getByPlaceholder('••••••••').fill('TestPass123!');
      await ambPage.getByRole('button', { name: /ACCESS SYSTEM/i }).click();
      await expect(ambPage.getByText(/KA01-E2E-001/i).first()).toBeVisible({ timeout: 30000 });

      await ambPage.waitForTimeout(2500);

      console.log('[E2E] Step 3: Guest SOS');
      let promptIdx = 0;
      guestPage.on('dialog', async (dialog) => {
        if (dialog.type() === 'prompt') {
          promptIdx += 1;
          await dialog.accept(promptIdx === 1 ? '9876543210' : 'E2E Guest Patient');
        } else {
          await dialog.accept();
        }
      });

      await guestPage.goto('/');
      await guestPage.getByText('EMERGENCY SOS').click();
      await guestPage.getByRole('button', { name: /GUEST EMERGENCY DISPATCH/i }).click();
      await expect(guestPage.locator('body')).toContainText(/Searching|SOS|Emergency|Dispatch/i, { timeout: 20000 });

      console.log('[E2E] Step 3b: Verify Guest quick-menu drawer & 2D/3D corridor toggle');
      const quickMenuBtn = guestPage.getByRole('button', { name: 'Toggle quick menu' });
      await expect(quickMenuBtn).toBeVisible({ timeout: 10000 });
      await quickMenuBtn.click();
      await expect(guestPage.getByText(/HIDE EMERGENCY SIDEBAR/i)).toBeVisible({ timeout: 5000 });
      await quickMenuBtn.click();

      const view3dBtn = guestPage.getByRole('button', { name: /3D ROAD TWIN/i });
      await expect(view3dBtn).toBeVisible({ timeout: 10000 });
      await view3dBtn.click();
      await expect(guestPage.getByText(/3D LIVE TRAFFIC ROAD CORRIDOR|3D GREEN CORRIDOR|3D ROAD CORRIDOR TELEMETRY ACTIVE/i)).toBeVisible({ timeout: 25000 });
      await guestPage.getByRole('button', { name: /2D MAP/i }).click();

      console.log('[E2E] Step 4: Ambulance ACCEPT DISPATCH');
      const acceptDispatchBtn = ambPage.getByRole('button', { name: /ACCEPT DISPATCH/i });
      await expect(acceptDispatchBtn).toBeVisible({ timeout: 20000 });
      await acceptDispatchBtn.click();
      await expect(ambPage.getByText(/EN ROUTE TO PATIENT/i)).toBeVisible({ timeout: 15000 });

      console.log('[E2E] Step 5: Hospital ACCEPT ADMISSION');
      const acceptAdmissionBtn = hospPage.getByRole('button', { name: /ACCEPT ADMISSION/i });
      await expect(acceptAdmissionBtn).toBeVisible({ timeout: 20000 });
      await acceptAdmissionBtn.click();

      await hospPage.getByPlaceholder('e.g. Dr. Robert Chen').fill('Dr. E2E Physician');
      await hospPage.getByPlaceholder('e.g. Cardiologist / Trauma Surgeon').fill('Trauma Surgery');
      await hospPage.getByRole('button', { name: /CONFIRM TEAM & ADMIT/i }).click();
      await expect(hospPage.locator('body')).toContainText(/Dr\. E2E Physician|EN ROUTE|VITALS|HANDOVER/i, { timeout: 15000 });

      console.log('[E2E] Step 6: Ambulance status updates & on-scene intake');
      const arrivalBtn = ambPage.getByRole('button', { name: /SIGNAL ARRIVAL AT SITE/i });
      await expect(arrivalBtn).toBeVisible({ timeout: 15000 });
      await arrivalBtn.click();

      const submitIntakeBtn = ambPage.getByRole('button', { name: /SUBMIT INTAKE, MATCH CAPABLE HOSPITAL/i });
      await expect(submitIntakeBtn).toBeVisible({ timeout: 15000 });
      await submitIntakeBtn.click();
      await expect(ambPage.getByText(/CONTINUOUS CLINICAL, BLOOD/i)).toBeVisible({ timeout: 15000 });

      // Dismiss CustomAlert overlay ("ACKNOWLEDGE") before clicking sidebar navigation
      const ackBtn = ambPage.getByRole('button', { name: /ACKNOWLEDGE/i });
      if (await ackBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await ackBtn.click();
      }

      await ambPage.getByText('PATIENT VITALS', { exact: true }).click();

      const onboardBtn = ambPage.getByRole('button', { name: /PATIENT ONBOARD & MONITOR/i });
      await expect(onboardBtn).toBeVisible({ timeout: 15000 });
      await onboardBtn.click();

      await expect(ambPage.getByText(/HEART RATE/i)).toBeVisible({ timeout: 15000 });
      await expect(guestPage.locator('body')).toContainText(/KA01-E2E-001|E2E Trauma Hospital|Dispatched|En Route|Arrived/i, { timeout: 15000 });
      console.log('[E2E] Journey complete!');
    } finally {
      await hospitalContext.close();
      await ambulanceContext.close();
      await guestContext.close();
    }
  });
});
