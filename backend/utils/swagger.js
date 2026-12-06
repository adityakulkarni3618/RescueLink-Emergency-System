const path = require('path');
const fs = require('fs');
const swaggerJsdoc = require('swagger-jsdoc');
const swaggerUi = require('swagger-ui-express');
const { openApiComponents, openApiPaths } = require('./openApiRegistry');

function generateOpenApiSpec() {
  const options = {
    definition: {
      openapi: '3.0.3',
      info: {
        title: 'RescueLink Emergency Care Coordination API',
        version: '2.0.0',
        description:
          'REST and telemetry API specification for RescueLink EMS dispatch, ambulance streaming, hospital triage, ABDM Health Info Exchange, compliance audit, and clinical operations.'
      },
      servers: [
        { url: 'http://localhost:5000', description: 'Local Development Server' },
        { url: '/', description: 'Current Deployment Host' }
      ],
      components: openApiComponents,
      security: [{ bearerAuth: [] }]
    },
    apis: [
      path.join(__dirname, '../routes/*.js'),
      path.join(__dirname, '../server.js')
    ]
  };

  const spec = swaggerJsdoc(options);
  spec.paths = {
    ...openApiPaths,
    ...(spec.paths || {})
  };
  return spec;
}

function docsAuthGate(req, res, next) {
  const isProd = process.env.NODE_ENV === 'production' || process.env.APP_MODE === 'production';
  if (!isProd) {
    return next();
  }

  const configuredToken = (process.env.SWAGGER_DOCS_TOKEN || '').trim();
  if (!configuredToken) {
    return res.status(404).json({ error: 'API documentation is disabled in production.' });
  }

  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  const headerToken = req.headers['x-docs-token'] ? String(req.headers['x-docs-token']).trim() : null;
  const provided = bearer || headerToken;

  if (!provided) {
    return res.status(401).json({ error: 'Unauthorized: Documentation token required in production.' });
  }
  if (provided !== configuredToken) {
    return res.status(403).json({ error: 'Forbidden: Invalid documentation token.' });
  }
  return next();
}

function writeOpenApiJson(outputPath = path.resolve(__dirname, '../../docs/openapi.json')) {
  const spec = generateOpenApiSpec();
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, JSON.stringify(spec, null, 2));
  return spec;
}

function setupSwagger(app) {
  const swaggerSpec = generateOpenApiSpec();

  app.get('/api/docs.json', docsAuthGate, (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.json(swaggerSpec);
  });

  app.use('/api/docs', docsAuthGate, swaggerUi.serve, swaggerUi.setup(swaggerSpec, {
    customCss: '.swagger-ui .topbar { display: none }',
    customSiteTitle: 'RescueLink Emergency API Docs'
  }));

  if (process.env.NODE_ENV !== 'production' && process.env.APP_MODE !== 'production') {
    console.log('[SWAGGER ENGINE] OpenAPI documentation hosted at /api/docs (disabled or token-gated in production)');
  }
}

module.exports = setupSwagger;
module.exports.generateOpenApiSpec = generateOpenApiSpec;
module.exports.docsAuthGate = docsAuthGate;
module.exports.writeOpenApiJson = writeOpenApiJson;
