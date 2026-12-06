const { defineConfig } = require('@playwright/test');
const fs = require('fs');

const localChrome = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const useLocalChrome = !process.env.CI && process.platform === 'win32' && fs.existsSync(localChrome);

module.exports = defineConfig({
  testDir: './tests',
  timeout: 90000,
  expect: { timeout: 20000 },
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:3005',
    headless: true,
    ...(useLocalChrome ? { launchOptions: { executablePath: localChrome } } : {}),
    permissions: ['geolocation'],
    geolocation: { latitude: 18.5204, longitude: 73.8567 },
    trace: 'on-first-retry'
  },
  webServer: [
    {
      command: 'node start-test-backend.js',
      url: 'http://127.0.0.1:5055/health',
      reuseExistingServer: false,
      stdout: 'pipe',
      stderr: 'pipe',
      timeout: 60000
    },
    {
      command: 'node start-test-frontend.js',
      url: 'http://127.0.0.1:3005',
      reuseExistingServer: false,
      timeout: 120000
    }
  ]
});
