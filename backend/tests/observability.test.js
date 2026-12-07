const request = require('supertest');
const { app } = require('../server');
const { observeDispatchLatency, dispatchLatencyHistogram } = require('../utils/metrics');
const { initSentry, captureException, isSentryEnabled } = require('../utils/sentry');

describe('Observability: Prometheus /metrics & Sentry Integration', () => {
  const originalMetricsToken = process.env.METRICS_TOKEN;
  const originalSentryDsn = process.env.SENTRY_DSN;

  afterEach(() => {
    if (originalMetricsToken === undefined) delete process.env.METRICS_TOKEN;
    else process.env.METRICS_TOKEN = originalMetricsToken;

    if (originalSentryDsn === undefined) delete process.env.SENTRY_DSN;
    else process.env.SENTRY_DSN = originalSentryDsn;
  });

  test('GET /metrics returns 503 when METRICS_TOKEN is unset', async () => {
    delete process.env.METRICS_TOKEN;
    const res = await request(app).get('/metrics');
    expect(res.status).toBe(503);
    expect(res.body.error).toMatch(/METRICS_TOKEN/i);
  });

  test('GET /metrics enforces Bearer or x-metrics-token authentication', async () => {
    process.env.METRICS_TOKEN = 'test_prom_scrape_token_123';

    const missingRes = await request(app).get('/metrics');
    expect(missingRes.status).toBe(401);

    const wrongRes = await request(app)
      .get('/metrics')
      .set('Authorization', 'Bearer wrong_token');
    expect(wrongRes.status).toBe(403);

    const okBearerRes = await request(app)
      .get('/metrics')
      .set('Authorization', 'Bearer test_prom_scrape_token_123');
    expect(okBearerRes.status).toBe(200);
    expect(okBearerRes.text).toContain('rescuelink_active_sockets');
    expect(okBearerRes.text).toContain('rescuelink_active_incidents');
    expect(okBearerRes.text).toContain('rescuelink_dispatch_latency_seconds');
    expect(okBearerRes.text).toContain('rescuelink_provider_status');

    const okHeaderRes = await request(app)
      .get('/metrics')
      .set('x-metrics-token', 'test_prom_scrape_token_123');
    expect(okHeaderRes.status).toBe(200);
  });

  test('observeDispatchLatency records histogram samples', async () => {
    process.env.METRICS_TOKEN = 'test_prom_scrape_token_123';
    const before = await dispatchLatencyHistogram.get();
    const beforeCount = before.values.find(v => v.metricName === 'rescuelink_dispatch_latency_seconds_count')?.value || 0;

    observeDispatchLatency(1.25);

    const after = await dispatchLatencyHistogram.get();
    const afterCount = after.values.find(v => v.metricName === 'rescuelink_dispatch_latency_seconds_count')?.value || 0;
    expect(afterCount).toBe(beforeCount + 1);
  });

  test('Sentry remains disabled when SENTRY_DSN is unset', () => {
    delete process.env.SENTRY_DSN;
    const result = initSentry();
    expect(result.enabled).toBe(false);
    expect(isSentryEnabled()).toBe(false);
    expect(captureException(new Error('test error'))).toBe(false);
  });
});
