const fs = require('fs');
const path = require('path');
const request = require('supertest');
const { app } = require('../server');
const { generateOpenApiSpec } = require('../utils/swagger');

describe('OpenAPI / Swagger Specification & Production Gating', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalAppMode = process.env.APP_MODE;
  const originalDocsToken = process.env.SWAGGER_DOCS_TOKEN;

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
    if (originalAppMode === undefined) delete process.env.APP_MODE;
    else process.env.APP_MODE = originalAppMode;
    if (originalDocsToken === undefined) delete process.env.SWAGGER_DOCS_TOKEN;
    else process.env.SWAGGER_DOCS_TOKEN = originalDocsToken;
  });

  test('covers all 24 backend/routes modules with securitySchemes and examples', () => {
    const spec = generateOpenApiSpec();
    expect(spec.openapi).toMatch(/^3\.0\./);
    expect(spec.components.securitySchemes.bearerAuth).toBeDefined();
    expect(spec.components.securitySchemes.metricsToken).toBeDefined();

    const expectedRoutePrefixes = [
      '/api/abdm/verify-address',
      '/api/ai/copilot',
      '/api/ambulances',
      '/api/analytics',
      '/api/audit/logs',
      '/api/auth/login',
      '/api/blood/banks',
      '/api/chronic/logs',
      '/api/cpr-network/register',
      '/api/disaster/ndma-alerts',
      '/api/drone/fleet',
      '/api/erasure/request',
      '/api/his/admit',
      '/api/hospitals',
      '/api/insurance/pre-approve',
      '/api/mfa/setup',
      '/api/payments/create-order',
      '/api/prescriptions',
      '/api/passport/generate',
      '/api/sync/batch',
      '/api/tele/request-consult',
      '/api/users/me/incidents',
      '/api/admin/pending-verifications',
      '/api/video/create-room'
    ];

    expectedRoutePrefixes.forEach((prefix) => {
      expect(spec.paths[prefix]).toBeDefined();
    });

    // Ensure login & dispatch examples exist
    expect(spec.paths['/api/auth/login'].post.requestBody.content['application/json'].example).toBeDefined();
    expect(spec.paths['/api/payments/create-order'].post.requestBody.content['application/json'].example).toBeDefined();
  });

  test('docs/openapi.json matches generated specification', () => {
    const filePath = path.resolve(__dirname, '../../docs/openapi.json');
    expect(fs.existsSync(filePath)).toBe(true);
    const exported = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const generated = generateOpenApiSpec();
    expect(Object.keys(exported.paths)).toEqual(Object.keys(generated.paths));
    expect(exported.openapi).toBe(generated.openapi);
  });

  test('/api/docs.json is open in test/dev and disabled or auth-gated in production', async () => {
    process.env.NODE_ENV = 'test';
    delete process.env.SWAGGER_DOCS_TOKEN;
    const openRes = await request(app).get('/api/docs.json');
    expect(openRes.status).toBe(200);
    expect(openRes.body.openapi).toMatch(/^3\.0\./);

    process.env.NODE_ENV = 'production';
    delete process.env.SWAGGER_DOCS_TOKEN;
    const disabledRes = await request(app).get('/api/docs.json');
    expect(disabledRes.status).toBe(404);

    process.env.SWAGGER_DOCS_TOKEN = 'prod_docs_secret_123';
    const missingAuthRes = await request(app).get('/api/docs.json');
    expect(missingAuthRes.status).toBe(401);

    const wrongAuthRes = await request(app).get('/api/docs.json').set('x-docs-token', 'wrong');
    expect(wrongAuthRes.status).toBe(403);

    const validAuthRes = await request(app).get('/api/docs.json').set('Authorization', 'Bearer prod_docs_secret_123');
    expect(validAuthRes.status).toBe(200);
    expect(validAuthRes.body.paths['/api/auth/login']).toBeDefined();
  });
});
