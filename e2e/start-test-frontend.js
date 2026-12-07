const { spawn } = require('child_process');
const path = require('path');

const frontendDir = path.resolve(__dirname, '..', 'frontend');
const backendUrl = `http://127.0.0.1:${process.env.E2E_BACKEND_PORT || '5055'}`;
const port = process.env.E2E_FRONTEND_PORT || '3005';

const env = {
  ...process.env,
  PORT: port,
  DANGEROUSLY_DISABLE_HOST_CHECK: 'true',
  BROWSER: 'none',
  CI: 'false',
  REACT_APP_API_URL: backendUrl,
  REACT_APP_API_BASE_URL: backendUrl,
  REACT_APP_SOCKET_URL: backendUrl
};

const reactScriptsStart = path.join(frontendDir, 'node_modules', 'react-scripts', 'scripts', 'start.js');
const child = spawn(process.execPath, [reactScriptsStart], {
  cwd: frontendDir,
  env,
  stdio: ['pipe', 'inherit', 'inherit']
});

const keepAlive = setInterval(() => {}, 60000);
keepAlive.unref();

const shutdown = (sig) => {
  clearInterval(keepAlive);
  try { child.kill(sig); } catch (e) {}
  process.exit(0);
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
child.on('exit', (code) => {
  clearInterval(keepAlive);
  process.exit(code || 0);
});
