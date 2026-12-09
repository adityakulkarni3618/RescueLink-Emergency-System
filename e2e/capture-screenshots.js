const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { chromium } = require('@playwright/test');

const BACKEND_PORT = process.env.E2E_BACKEND_PORT || '5058';
const FRONTEND_PORT = process.env.E2E_FRONTEND_PORT || '3008';
const BACKEND_URL = `http://127.0.0.1:${BACKEND_PORT}`;
const FRONTEND_URL = `http://127.0.0.1:${FRONTEND_PORT}`;
const OUT_DIR = path.resolve(__dirname, '..', 'docs', 'screenshots');

function waitForHttp(url, timeoutMs = 90000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const req = http.get(url, (res) => {
        res.resume();
        if (res.statusCode && res.statusCode < 500) {
          return resolve();
        }
        if (Date.now() - started > timeoutMs) {
          return reject(new Error(`Timeout waiting for ${url}`));
        }
        setTimeout(attempt, 1000);
      });
      req.on('error', () => {
        if (Date.now() - started > timeoutMs) {
          return reject(new Error(`Timeout waiting for ${url}`));
        }
        setTimeout(attempt, 1000);
      });
    };
    attempt();
  });
}

function killTree(child) {
  if (!child || !child.pid) return;
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(child.pid), '/f', '/t'], { stdio: 'ignore' });
    } else {
      process.kill(-child.pid, 'SIGTERM');
    }
  } catch (_) {}
}

async function run() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const env = {
    ...process.env,
    E2E_BACKEND_PORT: BACKEND_PORT,
    E2E_FRONTEND_PORT: FRONTEND_PORT
  };

  const backendProc = spawn(process.execPath, [path.join(__dirname, 'start-test-backend.js')], {
    cwd: __dirname,
    env,
    stdio: 'inherit'
  });

  const frontendProc = spawn(process.execPath, [path.join(__dirname, 'start-test-frontend.js')], {
    cwd: __dirname,
    env,
    stdio: 'inherit'
  });

  let browser;
  try {
    await waitForHttp(`${BACKEND_URL}/health`, 60000);
    await waitForHttp(FRONTEND_URL, 120000);

    browser = await chromium.launch({ headless: true });

    const contextOpts = {
      viewport: { width: 1440, height: 900 },
      permissions: ['geolocation'],
      geolocation: { latitude: 18.5204, longitude: 73.8567 }
    };

    const hospCtx = await browser.newContext(contextOpts);
    const ambCtx = await browser.newContext(contextOpts);
    const guestCtx = await browser.newContext(contextOpts);
    const adminCtx = await browser.newContext(contextOpts);

    for (const ctx of [hospCtx, ambCtx, guestCtx, adminCtx]) {
      await ctx.addInitScript(() => {
        localStorage.setItem('rescue_theme', 'dark-sky-breeze');
      });
    }

    const hospPage = await hospCtx.newPage();
    const ambPage = await ambCtx.newPage();
    const guestPage = await guestCtx.newPage();
    const adminPage = await adminCtx.newPage();

    console.log('[SCREENSHOTS] 1/4: Logging in Hospital ER Dashboard...');
    await hospPage.goto(FRONTEND_URL);
    await hospPage.getByText('HOSPITAL COMMAND').click();
    await hospPage.getByPlaceholder('user@gmail.com').fill('hosp.e2e@rescuelink.com');
    await hospPage.getByPlaceholder('••••••••').fill('TestPass123!');
    await hospPage.getByRole('button', { name: /ACCESS SYSTEM/i }).click();
    await hospPage.getByText(/E2E Trauma Hospital/i).first().waitFor({ timeout: 30000 });
    await hospPage.getByText(/SYNC: ON/i).waitFor({ timeout: 25000 });

    console.log('[SCREENSHOTS] 2/4: Logging in Ambulance Paramedic Hub...');
    await ambPage.goto(FRONTEND_URL);
    await ambPage.getByText('PARAMEDIC HUB').click();
    await ambPage.getByPlaceholder('e.g. KA-01-EQ-9999').fill('KA01-E2E-001');
    await ambPage.getByPlaceholder('••••••••').fill('TestPass123!');
    await ambPage.getByRole('button', { name: /ACCESS SYSTEM/i }).click();
    await ambPage.getByText(/KA01-E2E-001/i).first().waitFor({ timeout: 30000 });

    console.log('[SCREENSHOTS] 3/4: Logging in War Room Command...');
    await adminPage.goto(FRONTEND_URL);
    await adminPage.getByText('WAR ROOM COMMAND').click();
    await adminPage.getByPlaceholder('user@gmail.com').fill('admin@rescuelink.com');
    await adminPage.getByPlaceholder('••••••••').fill('password123');
    await adminPage.getByRole('button', { name: /ACCESS SYSTEM/i }).click();
    await adminPage.getByText(/GOVERNMENT WAR ROOM/i).waitFor({ timeout: 30000 });

    await ambPage.waitForTimeout(2000);

    console.log('[SCREENSHOTS] Triggering seeded Guest SOS mission...');
    let promptIdx = 0;
    guestPage.on('dialog', async (dialog) => {
      if (dialog.type() === 'prompt') {
        promptIdx += 1;
        await dialog.accept(promptIdx === 1 ? '9876543210' : 'Aarav Kulkarni (Demo)');
      } else {
        await dialog.accept();
      }
    });

    await guestPage.goto(FRONTEND_URL);
    await guestPage.getByText('EMERGENCY SOS').click();
    await guestPage.getByRole('button', { name: /GUEST EMERGENCY DISPATCH/i }).click();
    await guestPage.waitForTimeout(1500);

    console.log('[SCREENSHOTS] Accepting dispatch & hospital admission...');
    const acceptDispatch = ambPage.getByRole('button', { name: /ACCEPT DISPATCH/i });
    await acceptDispatch.waitFor({ timeout: 20000 });
    await acceptDispatch.click();

    const acceptAdmission = hospPage.getByRole('button', { name: /ACCEPT ADMISSION/i });
    await acceptAdmission.waitFor({ timeout: 20000 });
    await acceptAdmission.click();

    await hospPage.getByPlaceholder('e.g. Dr. Robert Chen').fill('Dr. Priya Deshmukh');
    await hospPage.getByPlaceholder('e.g. Cardiologist / Trauma Surgeon').fill('Trauma Surgery');
    await hospPage.getByRole('button', { name: /CONFIRM TEAM & ADMIT/i }).click();

    const arrivalBtn = ambPage.getByRole('button', { name: /SIGNAL ARRIVAL AT SITE/i });
    await arrivalBtn.waitFor({ timeout: 15000 });
    await arrivalBtn.click();

    await ambPage.getByText('PATIENT VITALS').click();
    const onboardBtn = ambPage.getByRole('button', { name: /PATIENT ONBOARD & MONITOR/i });
    await onboardBtn.waitFor({ timeout: 15000 });
    await onboardBtn.click();

    // Select a seeded patient profile & SIMULATED telemetry source so live waveforms render across Ambulance & Hospital views
    const selects = ambPage.locator('select');
    if (await selects.count() >= 1) {
      await selects.nth(0).selectOption({ index: 1 }).catch(() => {});
    }
    await ambPage.waitForTimeout(500);
    if (await selects.count() >= 2) {
      await selects.nth(1).selectOption('SIMULATED').catch(() => {});
    }

    // Dismiss top Advance Notice toast on HospitalDashboard if present so header is unobstructed
    const dismissNoticeBtn = hospPage.locator('button', { hasText: '×' }).first();
    if (await dismissNoticeBtn.isVisible().catch(() => false)) {
      await dismissNoticeBtn.click().catch(() => {});
    }

    // Allow vitals charts, telemetry stream, and map tiles to settle
    await hospPage.waitForTimeout(4500);
    await Promise.all([
      guestPage.waitForFunction(() => document.querySelectorAll('img.leaflet-tile-loaded').length >= 4, { timeout: 10000 }).catch(() => {}),
      adminPage.waitForFunction(() => document.querySelectorAll('img.leaflet-tile-loaded').length >= 4, { timeout: 10000 }).catch(() => {}),
      hospPage.waitForFunction(() => document.querySelectorAll('img.leaflet-tile-loaded').length >= 4, { timeout: 10000 }).catch(() => {})
    ]);
    await guestPage.waitForTimeout(1000);

    console.log('[SCREENSHOTS] Capturing 4 dark-theme PNGs...');
    await hospPage.screenshot({ path: path.join(OUT_DIR, 'hospital-dashboard.png'), fullPage: false });
    await ambPage.screenshot({ path: path.join(OUT_DIR, 'ambulance-streamer.png'), fullPage: false });
    await guestPage.screenshot({ path: path.join(OUT_DIR, 'patient-sos.png'), fullPage: false });
    await adminPage.screenshot({ path: path.join(OUT_DIR, 'war-room.png'), fullPage: false });

    console.log('[SCREENSHOTS] Captured all 4 screenshots into docs/screenshots/.');
  } finally {
    if (browser) await browser.close();
    killTree(backendProc);
    killTree(frontendProc);
  }
}

run().catch((err) => {
  console.error('[SCREENSHOTS ERROR]', err);
  process.exit(1);
});
