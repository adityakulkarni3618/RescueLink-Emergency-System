const path = require('path');
const { writeOpenApiJson } = require('../utils/swagger');

const outPath = path.resolve(__dirname, '../../docs/openapi.json');
const spec = writeOpenApiJson(outPath);
const pathCount = Object.keys(spec.paths || {}).length;
console.log(`[OPENAPI EXPORT] Wrote ${pathCount} API paths to ${outPath}`);
