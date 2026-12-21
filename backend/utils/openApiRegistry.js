const jsonContent = (schema, example) => ({
  'application/json': {
    schema,
    ...(example !== undefined ? { example } : {})
  }
});

const bearerSecurity = [{ bearerAuth: [] }];

function buildOp({
  tags,
  summary,
  auth = true,
  params = [],
  bodySchema = null,
  bodyExample = undefined,
  required = true,
  responses = {}
}) {
  const op = {
    tags,
    summary,
    security: auth === 'metrics' ? [{ metricsToken: [] }, { bearerAuth: [] }] : (auth ? bearerSecurity : []),
    responses: {
      200: {
        description: 'Success',
        content: jsonContent({ type: 'object' }, { status: 'OK' })
      },
      ...(auth ? { 401: { description: 'Unauthorized', content: jsonContent({ $ref: '#/components/schemas/ErrorResponse' }) } } : {}),
      ...responses
    }
  };
  if (params.length > 0) {
    op.parameters = params;
  }
  if (bodySchema) {
    op.requestBody = {
      required,
      content: jsonContent(bodySchema, bodyExample)
    };
  }
  return op;
}

const pathParam = (name, description, example = '11111111-1111-4111-8111-111111111111') => ({
  name,
  in: 'path',
  required: true,
  description,
  schema: { type: 'string' },
  example
});

const queryParam = (name, description, required = false, example = undefined) => ({
  name,
  in: 'query',
  required,
  description,
  schema: { type: 'string' },
  ...(example !== undefined ? { example } : {})
});

const openApiComponents = {
  securitySchemes: {
    bearerAuth: {
      type: 'http',
      scheme: 'bearer',
      bearerFormat: 'JWT',
      description: 'JWT issued by /api/auth/login, /api/auth/verify-mfa, or /api/auth/guest-emergency'
    },
    metricsToken: {
      type: 'apiKey',
      in: 'header',
      name: 'x-metrics-token',
      description: 'Metrics scrape token matching METRICS_TOKEN environment variable'
    }
  },
  schemas: {
    ErrorResponse: {
      type: 'object',
      properties: {
        error: { type: 'string', example: 'Unauthorized access' }
      }
    },
    LoginRequest: {
      type: 'object',
      properties: {
        email: { type: 'string', example: 'hosp@rescuelink.com' },
        id: { type: 'string', example: 'MH12EM1080' },
        password: { type: 'string', format: 'password', example: 'Pass@1234' }
      },
      required: ['password']
    },
    GuestEmergencyRequest: {
      type: 'object',
      properties: {
        phone: { type: 'string', example: '+919876543210' },
        name: { type: 'string', example: 'Emergency Caller' }
      }
    },
    HealthStatus: {
      type: 'object',
      properties: {
        status: { type: 'string', example: 'HEALTHY' },
        mode: { type: 'string', example: 'demo' },
        timestamp: { type: 'string', format: 'date-time' }
      }
    }
  }
};

const openApiPaths = {
  // System & Observability (server.js)
  '/health': {
    get: buildOp({ tags: ['System'], summary: 'Liveness probe', auth: false })
  },
  '/health/live': {
    get: buildOp({ tags: ['System'], summary: 'Lightweight process probe', auth: false })
  },
  '/health/ready': {
    get: buildOp({ tags: ['System'], summary: 'Database connectivity readiness probe', auth: false })
  },
  '/api/provider-status': {
    get: buildOp({ tags: ['System'], summary: 'Integration truthfulness snapshot (LIVE / ESTIMATED / SIMULATED / UNAVAILABLE)', auth: false })
  },
  '/api/status': {
    get: buildOp({ tags: ['System'], summary: 'Active incident and connected socket role counts', auth: false })
  },
  '/metrics': {
    get: buildOp({
      tags: ['Observability'],
      summary: 'Token-protected Prometheus metrics scrape endpoint',
      auth: 'metrics',
      responses: {
        200: { description: 'Prometheus exposition format text', content: { 'text/plain': { schema: { type: 'string' } } } },
        503: { description: 'Metrics disabled when METRICS_TOKEN is unset' }
      }
    })
  },
  '/api/ai/predictive-hospital': {
    post: buildOp({
      tags: ['AI Copilot'],
      summary: 'Analyze patient requirements and rank comparable hospitals by capability, blood stock, ICU/ventilator capacity, and ETA',
      auth: false,
      bodySchema: {
        type: 'object',
        required: ['lat', 'lng'],
        properties: {
          lat: { type: 'number' },
          lng: { type: 'number' },
          news2: { type: 'integer' },
          symptoms: { type: 'string' },
          bloodGroup: { type: 'string' },
          criticalNeeds: { type: 'array', items: { type: 'string' } },
          maxRadiusKm: { type: 'number' }
        }
      },
      bodyExample: { lat: 18.5204, lng: 73.8567, news2: 7, symptoms: 'Severe chest pain and hypoxia', bloodGroup: 'O-', criticalNeeds: ['ICU', 'VENTILATOR'] }
    })
  },

  // 1. Auth (routes/auth.js)
  '/api/auth/login': {
    post: buildOp({
      tags: ['Auth'],
      summary: 'Authenticate patient, hospital admin, paramedic, doctor, or city admin',
      auth: false,
      bodySchema: { $ref: '#/components/schemas/LoginRequest' },
      bodyExample: { email: 'hosp.admin@rescuelink.com', password: 'StrongPassword123!' }
    })
  },
  '/api/auth/verify-mfa': {
    post: buildOp({
      tags: ['Auth'],
      summary: 'Complete TOTP / backup-code MFA challenge',
      auth: false,
      bodySchema: { type: 'object', required: ['mfaToken', 'totpCode'], properties: { mfaToken: { type: 'string' }, totpCode: { type: 'string' } } },
      bodyExample: { mfaToken: 'sample-mfa-token', totpCode: '482910' }
    })
  },
  '/api/auth/logout': {
    post: buildOp({ tags: ['Auth'], summary: 'Invalidate active session and append audit record' })
  },
  '/api/auth/me': {
    get: buildOp({ tags: ['Auth'], summary: 'Get authenticated caller profile' })
  },
  '/api/auth/profile': {
    put: buildOp({
      tags: ['Auth'],
      summary: 'Update authenticated patient clinical & emergency profile',
      bodySchema: {
        type: 'object',
        properties: {
          name: { type: 'string' }, mobile: { type: 'string' }, bloodGroup: { type: 'string' },
          allergies: { type: 'array', items: { type: 'string' } }, abhaAddress: { type: 'string' },
          consentToShareData: { type: 'boolean' }
        }
      },
      bodyExample: { name: 'Aarav Deshmukh', mobile: '+919876543210', bloodGroup: 'O+', allergies: ['Penicillin'], consentToShareData: true }
    })
  },
  '/api/auth/demo-token': {
    post: buildOp({
      tags: ['Auth'],
      summary: 'Issue demo token (dev/demo mode only)',
      auth: false,
      bodySchema: { type: 'object', properties: { role: { type: 'string' } } },
      bodyExample: { role: 'hospital_admin' }
    })
  },
  '/api/auth/guest-emergency': {
    post: buildOp({
      tags: ['Auth'],
      summary: 'Issue short-lived guest patient JWT for unauthenticated SOS dispatch',
      auth: false,
      bodySchema: { $ref: '#/components/schemas/GuestEmergencyRequest' },
      bodyExample: { phone: '+919876543210', name: 'SOS Bystander' }
    })
  },
  '/api/auth/refresh': {
    post: buildOp({
      tags: ['Auth'],
      summary: 'Exchange refresh token for new access JWT',
      auth: false,
      bodySchema: { type: 'object', required: ['refreshToken', 'userId'], properties: { refreshToken: { type: 'string' }, userId: { type: 'string' } } },
      bodyExample: { refreshToken: 'sample-refresh-token', userId: '33333333-3333-4333-8333-333333333333' }
    })
  },
  '/api/auth/register-ambulance': {
    post: buildOp({
      tags: ['Auth'],
      summary: 'Self-register an ambulance unit (pending admin verification)',
      auth: false,
      bodySchema: {
        type: 'object',
        required: ['vehicleNo', 'driverName', 'password'],
        properties: {
          vehicleNo: { type: 'string' }, driverName: { type: 'string' }, contactInfo: { type: 'string' },
          type: { type: 'string', enum: ['ALS', 'BLS'] }, password: { type: 'string' }, lat: { type: 'number' }, lng: { type: 'number' }
        }
      },
      bodyExample: { vehicleNo: 'MH12AB4567', driverName: 'Rohan Patil', contactInfo: '+919822001122', type: 'ALS', password: 'StrongPassword123!', lat: 18.5204, lng: 73.8567 }
    })
  },
  '/api/auth/register-patient': {
    post: buildOp({
      tags: ['Auth'],
      summary: 'Register a new patient account with optional medical passport fields',
      auth: false,
      bodySchema: {
        type: 'object',
        required: ['name', 'email', 'password'],
        properties: { name: { type: 'string' }, email: { type: 'string' }, password: { type: 'string' }, mobile: { type: 'string' }, bloodGroup: { type: 'string' } }
      },
      bodyExample: { name: 'Meera Joshi', email: 'meera@example.com', password: 'StrongPassword123!', mobile: '+919811223344', bloodGroup: 'B+' }
    })
  },
  '/api/auth/register-hospital': {
    post: buildOp({
      tags: ['Auth'],
      summary: 'Register a new hospital facility + admin account',
      auth: false,
      bodySchema: {
        type: 'object',
        required: ['name', 'password'],
        properties: { name: { type: 'string' }, adminEmail: { type: 'string' }, contactInfo: { type: 'string' }, lat: { type: 'number' }, lng: { type: 'number' }, totalBeds: { type: 'integer' }, icuBeds: { type: 'integer' }, ventilators: { type: 'integer' }, password: { type: 'string' } }
      },
      bodyExample: { name: 'Pune Trauma Center', adminEmail: 'admin@punetrauma.org', contactInfo: '+912025551234', lat: 18.528, lng: 73.874, totalBeds: 120, icuBeds: 24, ventilators: 14, password: 'StrongPassword123!' }
    })
  },
  '/api/auth/register-fleet-ambulance': {
    post: buildOp({
      tags: ['Auth'],
      summary: 'Register an ambulance unit owned by authenticated fleet operator',
      bodySchema: { type: 'object', required: ['vehicleNo', 'driverName'], properties: { vehicleNo: { type: 'string' }, driverName: { type: 'string' }, contactInfo: { type: 'string' }, type: { type: 'string' }, password: { type: 'string' } } },
      bodyExample: { vehicleNo: 'MH14CD9090', driverName: 'Vikram Kale', contactInfo: '+919890112233', type: 'ALS', password: 'StrongPassword123!' }
    })
  },
  '/api/auth/register-admin': {
    post: buildOp({
      tags: ['Auth'],
      summary: 'Create a war-room or city authority account (city_admin only)',
      bodySchema: { type: 'object', required: ['name', 'email', 'password'], properties: { name: { type: 'string' }, authority: { type: 'string' }, email: { type: 'string' }, mobile: { type: 'string' }, password: { type: 'string' } } },
      bodyExample: { name: 'Dr. S. Kulkarni', authority: 'Pune Municipal EMS', email: 'warroom@pmc.gov.in', mobile: '+919800001080', password: 'StrongPassword123!' }
    })
  },
  '/api/auth/war-room-authorities': {
    get: buildOp({ tags: ['Auth'], summary: 'List registered city/war-room authorities (city_admin only)' })
  },
  '/api/auth/my-fleet': {
    get: buildOp({ tags: ['Auth'], summary: 'List ambulances managed by authenticated fleet owner' })
  },
  '/api/auth/request-otp': {
    post: buildOp({
      tags: ['Auth'],
      summary: 'Request password-reset OTP',
      auth: false,
      bodySchema: { type: 'object', required: ['method', 'contact'], properties: { method: { type: 'string', enum: ['email', 'sms'] }, contact: { type: 'string' } } },
      bodyExample: { method: 'email', contact: 'user@example.com' }
    })
  },
  '/api/auth/reset-password-otp': {
    post: buildOp({
      tags: ['Auth'],
      summary: 'Verify OTP and update password',
      auth: false,
      bodySchema: { type: 'object', required: ['contact', 'otp', 'newPassword'], properties: { method: { type: 'string' }, contact: { type: 'string' }, otp: { type: 'string' }, newPassword: { type: 'string' } } },
      bodyExample: { method: 'email', contact: 'user@example.com', otp: '123456', newPassword: 'NewStrongPassword123!' }
    })
  },
  '/api/auth/register-abha': {
    post: buildOp({
      tags: ['Auth', 'ABDM'],
      summary: 'Register patient via ABHA number/address',
      auth: false,
      bodySchema: { type: 'object', required: ['abhaNumber', 'name'], properties: { abhaNumber: { type: 'string' }, abhaAddress: { type: 'string' }, name: { type: 'string' }, email: { type: 'string' }, bloodGroup: { type: 'string' } } },
      bodyExample: { abhaNumber: '12-3456-7890-1234', abhaAddress: 'aarav@sbx', name: 'Aarav Deshmukh', bloodGroup: 'O+' }
    })
  },
  '/api/auth/lookup-abha/{abhaId}': {
    get: buildOp({ tags: ['Auth', 'ABDM'], summary: 'Lookup patient summary by ABHA ID', auth: false, params: [pathParam('abhaId', '14-digit ABHA number or address', '12-3456-7890-1234')] })
  },

  // 2. Users (routes/users.js)
  '/api/users/me/incidents': {
    get: buildOp({ tags: ['Users'], summary: 'Fetch authenticated patient incident history' })
  },
  '/api/users/me/vitals-history': {
    get: buildOp({ tags: ['Users'], summary: 'Fetch authenticated patient vitals history' })
  },
  '/api/users': {
    get: buildOp({ tags: ['Users'], summary: 'List users (doctor / hospital_admin / city_admin)' }),
    post: buildOp({
      tags: ['Users'],
      summary: 'Create user account (city_admin)',
      bodySchema: { type: 'object', required: ['name', 'email', 'password', 'role'], properties: { name: { type: 'string' }, email: { type: 'string' }, password: { type: 'string' }, role: { type: 'string' } } },
      bodyExample: { name: 'Dr. Kavita Rao', email: 'kavita@hospital.org', password: 'StrongPassword123!', role: 'doctor' }
    })
  },
  '/api/users/{id}': {
    get: buildOp({ tags: ['Users'], summary: 'Get user profile by ID', params: [pathParam('id', 'User UUID')] }),
    put: buildOp({ tags: ['Users'], summary: 'Update user profile by ID', params: [pathParam('id', 'User UUID')], bodySchema: { type: 'object' }, bodyExample: { name: 'Updated Name' } }),
    delete: buildOp({ tags: ['Users'], summary: 'Delete user account (city_admin)', params: [pathParam('id', 'User UUID')] })
  },
  '/api/users/{id}/fcm-token': {
    put: buildOp({ tags: ['Users'], summary: 'Update Firebase Cloud Messaging push token', params: [pathParam('id', 'User UUID')], bodySchema: { type: 'object', required: ['fcm_token'], properties: { fcm_token: { type: 'string' } } }, bodyExample: { fcm_token: 'fcm_device_token_abc123' } })
  },
  '/api/users/{id}/change-password': {
    post: buildOp({ tags: ['Users'], summary: 'Change user password', params: [pathParam('id', 'User UUID')], bodySchema: { type: 'object', required: ['currentPassword', 'newPassword'], properties: { currentPassword: { type: 'string' }, newPassword: { type: 'string' } } }, bodyExample: { currentPassword: 'OldPassword1!', newPassword: 'NewPassword2!' } })
  },
  '/api/users/{id}/suspend': {
    put: buildOp({ tags: ['Users'], summary: 'Suspend user account (city_admin)', params: [pathParam('id', 'User UUID')] })
  },
  '/api/users/{id}/restore': {
    put: buildOp({ tags: ['Users'], summary: 'Restore suspended user account (city_admin)', params: [pathParam('id', 'User UUID')] })
  },
  '/api/users/consent/revoke': {
    post: buildOp({ tags: ['Users', 'Compliance'], summary: 'Revoke DPDP patient telemetry consent', bodySchema: { type: 'object', required: ['patientId'], properties: { patientId: { type: 'string' } } }, bodyExample: { patientId: 'patient-uuid-123' } })
  },

  // 3. Ambulances (routes/ambulances.js)
  '/api/ambulances': {
    get: buildOp({ tags: ['Ambulances'], summary: 'List active ambulances', auth: false })
  },
  '/api/ambulances/register': {
    post: buildOp({
      tags: ['Ambulances'],
      summary: 'Register ambulance record',
      auth: false,
      bodySchema: { type: 'object', required: ['vehicleNo', 'driverName'], properties: { vehicleNo: { type: 'string' }, type: { type: 'string' }, driverName: { type: 'string' }, contactInfo: { type: 'string' }, password: { type: 'string' } } },
      bodyExample: { vehicleNo: 'KA01EM1001', type: 'ALS', driverName: 'Suresh Naik', contactInfo: '+919800000011', password: 'StrongPassword123!' }
    })
  },
  '/api/ambulances/{id}': {
    get: buildOp({ tags: ['Ambulances'], summary: 'Get ambulance details by ID or vehicle number', auth: false, params: [pathParam('id', 'Ambulance UUID or vehicleNo', 'KA01-E2E-001')] }),
    delete: buildOp({ tags: ['Ambulances'], summary: 'Delete ambulance (city_admin)', params: [pathParam('id', 'Ambulance UUID')] })
  },
  '/api/ambulances/{id}/settings': {
    put: buildOp({ tags: ['Ambulances'], summary: 'Update ambulance unit checklist, crew, or oxygen capacity', params: [pathParam('id', 'Ambulance UUID')], bodySchema: { type: 'object' }, bodyExample: { oxygenCapacityLiters: 2000, driverName: 'Rohan Patil' } })
  },
  '/api/ambulances/{id}/push-subscription': {
    put: buildOp({ tags: ['Ambulances'], summary: 'Save Web Push subscription for ambulance console', auth: false, params: [pathParam('id', 'Ambulance UUID')], bodySchema: { type: 'object', required: ['subscription'], properties: { subscription: { type: 'object' } } }, bodyExample: { subscription: { endpoint: 'https://push.example.com/sub/123', keys: { p256dh: '...', auth: '...' } } } })
  },
  '/api/ambulances/{id}/change-password': {
    post: buildOp({ tags: ['Ambulances'], summary: 'Change ambulance unit password', params: [pathParam('id', 'Ambulance UUID')], bodySchema: { type: 'object', required: ['currentPassword', 'newPassword'], properties: { currentPassword: { type: 'string' }, newPassword: { type: 'string' } } }, bodyExample: { currentPassword: 'OldPassword1!', newPassword: 'NewPassword2!' } })
  },
  '/api/ambulances/{id}/suspend': {
    put: buildOp({ tags: ['Ambulances'], summary: 'Suspend ambulance unit (city_admin)', params: [pathParam('id', 'Ambulance UUID')] })
  },
  '/api/ambulances/{id}/restore': {
    put: buildOp({ tags: ['Ambulances'], summary: 'Restore suspended ambulance unit (city_admin)', params: [pathParam('id', 'Ambulance UUID')] })
  },

  // 4. Hospitals (routes/hospitals.js)
  '/api/hospitals': {
    get: buildOp({ tags: ['Hospitals'], summary: 'List active verified hospitals', auth: false }),
    post: buildOp({
      tags: ['Hospitals'],
      summary: 'Create hospital record (city_admin)',
      bodySchema: { type: 'object', required: ['name', 'lat', 'lng'], properties: { name: { type: 'string' }, city: { type: 'string' }, state: { type: 'string' }, lat: { type: 'number' }, lng: { type: 'number' }, contact_number: { type: 'string' }, total_beds: { type: 'integer' }, icu_beds: { type: 'integer' }, ventilators: { type: 'integer' } } },
      bodyExample: { name: 'Sassoon General Hospital', city: 'Pune', state: 'Maharashtra', lat: 18.525, lng: 73.871, contact_number: '+912026128000', total_beds: 250, icu_beds: 40, ventilators: 20 }
    })
  },
  '/api/hospitals/all': {
    get: buildOp({ tags: ['Hospitals'], summary: 'List all hospitals including inactive/pending (city_admin)' })
  },
  '/api/hospitals/register': {
    post: buildOp({ tags: ['Hospitals'], summary: 'Self-register hospital', auth: false, bodySchema: { type: 'object', required: ['name'], properties: { name: { type: 'string' }, city: { type: 'string' }, state: { type: 'string' }, lat: { type: 'number' }, lng: { type: 'number' } } }, bodyExample: { name: 'Junnar Civil Hospital', city: 'Junnar', state: 'Maharashtra', lat: 19.208, lng: 73.875 } })
  },
  '/api/hospitals/purge-demo-entities': {
    get: buildOp({ tags: ['Hospitals'], summary: 'Remove seeded placeholder demo entities', auth: false })
  },
  '/api/hospitals/{id}': {
    get: buildOp({ tags: ['Hospitals'], summary: 'Get hospital by ID', auth: false, params: [pathParam('id', 'Hospital UUID')] }),
    put: buildOp({ tags: ['Hospitals'], summary: 'Update hospital capacity & metadata', params: [pathParam('id', 'Hospital UUID')], bodySchema: { type: 'object' }, bodyExample: { icu_beds: 18, ventilators: 10 } }),
    delete: buildOp({ tags: ['Hospitals'], summary: 'Delete hospital (city_admin)', params: [pathParam('id', 'Hospital UUID')] })
  },
  '/api/hospitals/{id}/doctors': {
    get: buildOp({ tags: ['Hospitals'], summary: 'List hospital physicians', params: [pathParam('id', 'Hospital UUID')] }),
    post: buildOp({ tags: ['Hospitals'], summary: 'Add physician to hospital', params: [pathParam('id', 'Hospital UUID')], bodySchema: { type: 'object', required: ['name', 'email', 'password'], properties: { name: { type: 'string' }, email: { type: 'string' }, password: { type: 'string' }, specialty: { type: 'string' }, mobile: { type: 'string' } } }, bodyExample: { name: 'Dr. Ananya Sen', email: 'ananya@hospital.org', password: 'StrongPassword123!', specialty: 'Emergency Medicine', mobile: '+919822334455' } })
  },
  '/api/hospitals/{id}/doctors/{doctorId}': {
    put: buildOp({ tags: ['Hospitals'], summary: 'Update physician duty status', params: [pathParam('id', 'Hospital UUID'), pathParam('doctorId', 'Doctor UUID')], bodySchema: { type: 'object', properties: { isOnDuty: { type: 'boolean' }, doctorStatus: { type: 'string' } } }, bodyExample: { isOnDuty: true, doctorStatus: 'AVAILABLE' } })
  },
  '/api/hospitals/{id}/beds': {
    get: buildOp({ tags: ['Hospitals'], summary: 'Get granular ER bed state', params: [pathParam('id', 'Hospital UUID')] }),
    put: buildOp({ tags: ['Hospitals'], summary: 'Update granular ER bed occupancy', params: [pathParam('id', 'Hospital UUID')], bodySchema: { type: 'object', required: ['beds'], properties: { beds: { type: 'array', items: { type: 'object' } } } }, bodyExample: { beds: [{ id: 'Bed 01', status: 'AVAILABLE' }] } })
  },
  '/api/hospitals/{id}/push-subscription': {
    put: buildOp({ tags: ['Hospitals'], summary: 'Register Web Push subscription for hospital dashboard', auth: false, params: [pathParam('id', 'Hospital UUID')], bodySchema: { type: 'object', required: ['subscription'], properties: { subscription: { type: 'object' } } }, bodyExample: { subscription: { endpoint: 'https://push.example.com/hosp/1' } } })
  },
  '/api/hospitals/{id}/suspend': {
    put: buildOp({ tags: ['Hospitals'], summary: 'Suspend hospital (city_admin)', params: [pathParam('id', 'Hospital UUID')] })
  },
  '/api/hospitals/{id}/restore': {
    put: buildOp({ tags: ['Hospitals'], summary: 'Restore hospital (city_admin)', params: [pathParam('id', 'Hospital UUID')] })
  },
  '/api/hospitals/{id}/change-password': {
    post: buildOp({ tags: ['Hospitals'], summary: 'Change hospital admin password', params: [pathParam('id', 'Hospital UUID')], bodySchema: { type: 'object', required: ['currentPassword', 'newPassword'], properties: { currentPassword: { type: 'string' }, newPassword: { type: 'string' } } }, bodyExample: { currentPassword: 'OldPassword1!', newPassword: 'NewPassword2!' } })
  },

  // 5. Analytics (routes/analytics.js)
  '/api/analytics': {
    get: buildOp({ tags: ['Analytics'], summary: 'Citywide EMS KPIs, SLA adherence, and incident totals' })
  },
  '/api/analytics/heatmap': {
    get: buildOp({ tags: ['Analytics'], summary: 'Emergency hotspot coordinate clusters' })
  },
  '/api/analytics/occupancy': {
    get: buildOp({ tags: ['Analytics'], summary: 'Hospital ICU and bed utilization metrics' })
  },
  '/api/analytics/diagnostics': {
    get: buildOp({ tags: ['Analytics'], summary: 'System persistence and engine diagnostics (admin only)' })
  },

  // 6. Audit (routes/audit.js)
  '/api/audit/logs': {
    get: buildOp({ tags: ['Audit'], summary: 'Query immutable cryptographic audit trail' })
  },
  '/api/audit/unmask-alarm': {
    post: buildOp({ tags: ['Audit'], summary: 'Log emergency PHI break-glass unmask action', bodySchema: { type: 'object', required: ['patientId', 'reason'], properties: { patientId: { type: 'string' }, reason: { type: 'string' }, patientName: { type: 'string' } } }, bodyExample: { patientId: 'pat-101', reason: 'Critical trauma airway handover', patientName: 'John Doe' } })
  },
  '/api/audit/consent-log': {
    get: buildOp({ tags: ['Audit'], summary: 'Retrieve consent ledger events' })
  },
  '/api/audit/suspicious-activity': {
    get: buildOp({ tags: ['Audit'], summary: 'Inspect flagged break-glass or anomalous auth events (city_admin)' })
  },
  '/api/audit/verify': {
    get: buildOp({ tags: ['Audit'], summary: 'Verify cryptographic hash chain integrity of audit log (city_admin)' })
  },

  // 7. Blood Bank (routes/blood.js)
  '/api/blood/banks': {
    get: buildOp({ tags: ['Blood Bank'], summary: 'List partner blood banks & unit stock', auth: false })
  },
  '/api/blood/requests': {
    get: buildOp({ tags: ['Blood Bank'], summary: 'List active urgent blood requests', auth: false })
  },
  '/api/blood/request': {
    post: buildOp({ tags: ['Blood Bank'], summary: 'Broadcast emergency blood group request', auth: false, bodySchema: { type: 'object', required: ['bloodType'], properties: { bloodType: { type: 'string' }, location: { type: 'object' }, patientName: { type: 'string' }, urgency: { type: 'string' } } }, bodyExample: { bloodType: 'O-', patientName: 'Trauma Case #14', urgency: 'CRITICAL', location: { lat: 18.52, lng: 73.85 } } })
  },

  // 8. Chronic Care (routes/chronic.js)
  '/api/chronic/logs': {
    post: buildOp({ tags: ['Chronic Care'], summary: 'Log patient longitudinal vitals & adherence', bodySchema: { type: 'object', required: ['patient_id'], properties: { patient_id: { type: 'string' }, blood_glucose: { type: 'number' }, systolic_bp: { type: 'number' }, diastolic_bp: { type: 'number' }, medication_adherence: { type: 'boolean' }, symptoms: { type: 'string' }, asthma_inhaler_usage: { type: 'integer' } } }, bodyExample: { patient_id: 'pat-001', blood_glucose: 142, systolic_bp: 138, diastolic_bp: 88, medication_adherence: true, symptoms: 'Mild dyspnea' } })
  },
  '/api/chronic/logs/{patientId}': {
    get: buildOp({ tags: ['Chronic Care'], summary: 'Fetch chronic monitoring logs for patient', params: [pathParam('patientId', 'Patient UUID')] })
  },
  '/api/chronic/predict-risk/{patientId}': {
    post: buildOp({ tags: ['Chronic Care'], summary: 'Compute 48-hour deterioration risk index', params: [pathParam('patientId', 'Patient UUID')] })
  },

  // 9. Community CPR Network (routes/cprNetwork.js)
  '/api/cpr-network/register': {
    post: buildOp({ tags: ['CPR Network'], summary: 'Register verified bystander CPR responder', bodySchema: { type: 'object', required: ['name', 'phone', 'latitude', 'longitude'], properties: { name: { type: 'string' }, phone: { type: 'string' }, cpr_license_number: { type: 'string' }, certification_agency: { type: 'string' }, latitude: { type: 'number' }, longitude: { type: 'number' } } }, bodyExample: { name: 'Siddharth Gore', phone: '+919822009988', cpr_license_number: 'IRCS-2026-441', certification_agency: 'Indian Red Cross', latitude: 18.521, lng: 73.857, longitude: 73.857 } })
  },
  '/api/cpr-network/ping': {
    post: buildOp({ tags: ['CPR Network'], summary: 'Update responder availability & coordinates', bodySchema: { type: 'object', required: ['phone', 'latitude', 'longitude'], properties: { phone: { type: 'string' }, latitude: { type: 'number' }, longitude: { type: 'number' }, is_active: { type: 'boolean' } } }, bodyExample: { phone: '+919822009988', latitude: 18.522, longitude: 73.858, is_active: true } })
  },
  '/api/cpr-network/nearby': {
    get: buildOp({ tags: ['CPR Network'], summary: 'Find active CPR responders near incident', params: [queryParam('lat', 'Incident latitude', true, '18.5204'), queryParam('lng', 'Incident longitude', true, '73.8567')] })
  },
  '/api/cpr-network/alert': {
    post: buildOp({ tags: ['CPR Network'], summary: 'Dispatch cardiac arrest alert to nearby CPR volunteers', bodySchema: { type: 'object', required: ['incidentId', 'latitude', 'longitude'], properties: { incidentId: { type: 'string' }, latitude: { type: 'number' }, longitude: { type: 'number' }, victimCondition: { type: 'string' }, address: { type: 'string' } } }, bodyExample: { incidentId: 'inc-909', latitude: 18.5204, longitude: 73.8567, victimCondition: 'Cardiac Arrest', address: 'FC Road, Pune' } })
  },

  // 10. Disaster & Mass Casualty (routes/disaster.js)
  '/api/disaster/ndma-alerts': {
    get: buildOp({ tags: ['Disaster MCI'], summary: 'Fetch active NDMA/disaster alerts' })
  },
  '/api/disaster/forward-108': {
    post: buildOp({ tags: ['Disaster MCI'], summary: 'Escalate incident payload to State 108 command', bodySchema: { type: 'object', required: ['incident'], properties: { incident: { type: 'object' } } }, bodyExample: { incident: { id: 'mci-101', severity: 'HIGH', location: 'Pune-Mumbai Expressway' } } })
  },
  '/api/disaster/triage-tag': {
    post: buildOp({ tags: ['Disaster MCI'], summary: 'Create START disaster triage tag', bodySchema: { type: 'object', required: ['incident_id', 'tag_number', 'start_triage_color'], properties: { incident_id: { type: 'string' }, tag_number: { type: 'string' }, start_triage_color: { type: 'string', enum: ['RED', 'YELLOW', 'GREEN', 'BLACK'] }, patient_age_group: { type: 'string' }, victim_name_or_alias: { type: 'string' } } }, bodyExample: { incident_id: 'mci-101', tag_number: 'TAG-007', start_triage_color: 'RED', patient_age_group: 'Adult', victim_name_or_alias: 'Unknown Male #7' } })
  },
  '/api/disaster/triage-tags/{incidentId}': {
    get: buildOp({ tags: ['Disaster MCI'], summary: 'List MCI triage tags for incident', params: [pathParam('incidentId', 'Incident UUID')] })
  },
  '/api/disaster/triage-tag/{tagId}': {
    put: buildOp({ tags: ['Disaster MCI'], summary: 'Update MCI triage tag priority or transport unit', params: [pathParam('tagId', 'Triage Tag UUID')], bodySchema: { type: 'object', properties: { start_triage_color: { type: 'string' }, status: { type: 'string' }, assigned_transport_unit: { type: 'string' } } }, bodyExample: { start_triage_color: 'YELLOW', status: 'IN_TRANSIT', assigned_transport_unit: 'MH12EM1080' } })
  },
  '/api/disaster/auto-balance-hospitals': {
    post: buildOp({ tags: ['Disaster MCI'], summary: 'Compute surge bed load-balancing across nearby hospitals', bodySchema: { type: 'object', properties: { primaryHospitalId: { type: 'string' }, patientLocation: { type: 'object' } } }, bodyExample: { primaryHospitalId: '11111111-1111-4111-8111-111111111111', patientLocation: { lat: 18.52, lng: 73.85 } } })
  },

  // 11. Drone Fleet (routes/drone.js)
  '/api/drone/fleet': {
    get: buildOp({ tags: ['Drone Dispatch'], summary: 'List autonomous medical drone fleet telemetry' })
  },
  '/api/drone/dispatch': {
    post: buildOp({ tags: ['Drone Dispatch'], summary: 'Dispatch AED / blood / antidote medical drone', bodySchema: { type: 'object', required: ['target_lat', 'target_lng', 'payload_type'], properties: { target_lat: { type: 'number' }, target_lng: { type: 'number' }, payload_type: { type: 'string' }, incident_id: { type: 'string' } } }, bodyExample: { target_lat: 18.5204, target_lng: 73.8567, payload_type: 'AED_KIT', incident_id: 'inc-202' } })
  },
  '/api/drone/telemetry': {
    post: buildOp({ tags: ['Drone Dispatch'], summary: 'Ingest drone battery & GPS telemetry', bodySchema: { type: 'object', required: ['drone_code', 'current_lat', 'current_lng'], properties: { drone_code: { type: 'string' }, current_lat: { type: 'number' }, current_lng: { type: 'number' }, battery_pct: { type: 'number' }, status: { type: 'string' } } }, bodyExample: { drone_code: 'RL-DRONE-01', current_lat: 18.521, current_lng: 73.857, battery_pct: 84, status: 'EN_ROUTE' } })
  },

  // 12. Erasure / DPDP Compliance (routes/erasure.js)
  '/api/erasure/request': {
    post: buildOp({ tags: ['Compliance'], summary: 'Submit DPDP right-to-erasure request', bodySchema: { type: 'object', required: ['patient_id', 'reason'], properties: { patient_id: { type: 'string' }, reason: { type: 'string' } } }, bodyExample: { patient_id: 'pat-123', reason: 'Patient completed care and requested record erasure.' } })
  },
  '/api/erasure/pending': {
    get: buildOp({ tags: ['Compliance'], summary: 'List pending erasure requests (admin only)' })
  },
  '/api/erasure/review/{id}': {
    post: buildOp({ tags: ['Compliance'], summary: 'Approve or reject erasure request (admin only)', params: [pathParam('id', 'Pending erasure request UUID')], bodySchema: { type: 'object', required: ['status'], properties: { status: { type: 'string', enum: ['APPROVED', 'REJECTED'] }, review_notes: { type: 'string' } } }, bodyExample: { status: 'APPROVED', review_notes: 'Verified patient identity; anonymization executed.' } })
  },

  // 13. Hospital Information System (routes/his.js)
  '/api/his/admit': {
    post: buildOp({ tags: ['HIS'], summary: 'Create hospital admission record for incident', bodySchema: { type: 'object', required: ['incidentId'], properties: { incidentId: { type: 'string' } } }, bodyExample: { incidentId: 'inc-108' } })
  },
  '/api/his/patient/{abhaNumber}': {
    get: buildOp({ tags: ['HIS'], summary: 'Retrieve HIS patient record by ABHA number', params: [pathParam('abhaNumber', 'Patient ABHA identifier', '12-3456-7890-1234')] })
  },
  '/api/his/order/drug': {
    post: buildOp({ tags: ['HIS'], summary: 'Place emergency pharmacy order', bodySchema: { type: 'object', required: ['patientId', 'drugName'], properties: { patientId: { type: 'string' }, drugName: { type: 'string' } } }, bodyExample: { patientId: 'pat-101', drugName: 'Atropine 0.6mg IV' } })
  },
  '/api/his/discharge/{incidentId}': {
    post: buildOp({ tags: ['HIS'], summary: 'Finalize HIS clinical discharge summary', params: [pathParam('incidentId', 'Incident UUID')], bodySchema: { type: 'object', required: ['summary'], properties: { summary: { type: 'string' } } }, bodyExample: { summary: 'Patient stabilized post-angioplasty, discharged to ICU step-down.' } })
  },

  // 14. Insurance (routes/insurance.js)
  '/api/insurance/pre-approve': {
    post: buildOp({ tags: ['Insurance'], summary: 'Submit cashless emergency pre-authorization', bodySchema: { type: 'object', required: ['patientName', 'condition', 'estimatedCost'], properties: { patientName: { type: 'string' }, condition: { type: 'string' }, estimatedCost: { type: 'number' }, hospitalId: { type: 'string' }, abdmAbhaId: { type: 'string' }, icd10Code: { type: 'string' }, policyNumber: { type: 'string' } } }, bodyExample: { patientName: 'Aarav Deshmukh', condition: 'STEMI', estimatedCost: 85000, hospitalId: '11111111-1111-4111-8111-111111111111', icd10Code: 'I21.9', policyNumber: 'PMJAY-987654' } })
  },
  '/api/insurance/claims': {
    get: buildOp({ tags: ['Insurance'], summary: 'List insurance pre-authorization claims' })
  },

  // 15. MFA (routes/mfa.js)
  '/api/mfa/setup': {
    post: buildOp({ tags: ['MFA'], summary: 'Generate TOTP secret and QR URI for authenticator enrollment' })
  },
  '/api/mfa/enable': {
    post: buildOp({ tags: ['MFA'], summary: 'Verify TOTP token and enable 2FA', bodySchema: { type: 'object', required: ['code', 'tempSecret'], properties: { code: { type: 'string' }, tempSecret: { type: 'string' } } }, bodyExample: { code: '654321', tempSecret: 'JBSWY3DPEHPK3PXP' } })
  },
  '/api/mfa/disable': {
    post: buildOp({ tags: ['MFA'], summary: 'Verify password/TOTP and disable 2FA', bodySchema: { type: 'object', properties: { password: { type: 'string' }, code: { type: 'string' } } }, bodyExample: { password: 'StrongPassword123!', code: '654321' } })
  },
  '/api/mfa/backup-codes': {
    get: buildOp({ tags: ['MFA'], summary: 'Retrieve recovery backup codes for enrolled account' })
  },

  // 16. Payments (routes/payments.js)
  '/api/payments/create-order': {
    post: buildOp({
      tags: ['Payments'],
      summary: 'Create Razorpay ambulance dispatch payment order (503 UNAVAILABLE in strict mode when unconfigured)',
      bodySchema: { type: 'object', required: ['amount'], properties: { amount: { type: 'number' }, currency: { type: 'string' }, ambulanceId: { type: 'string' } } },
      bodyExample: { amount: 1500, currency: 'INR', ambulanceId: '22222222-2222-4222-8222-222222222222' },
      responses: { 503: { description: 'Razorpay credentials not configured in pilot/production strict mode' } }
    })
  },
  '/api/payments/verify': {
    post: buildOp({
      tags: ['Payments'],
      summary: 'Verify Razorpay HMAC payment signature',
      bodySchema: { type: 'object', required: ['razorpay_order_id', 'razorpay_payment_id', 'razorpay_signature'], properties: { razorpay_order_id: { type: 'string' }, razorpay_payment_id: { type: 'string' }, razorpay_signature: { type: 'string' }, ambulanceId: { type: 'string' } } },
      bodyExample: { razorpay_order_id: 'order_PQ12345', razorpay_payment_id: 'pay_RS67890', razorpay_signature: 'hmac_hex_signature', ambulanceId: '22222222-2222-4222-8222-222222222222' },
      responses: { 503: { description: 'Razorpay credentials not configured in pilot/production strict mode' } }
    })
  },

  // 17. Prescriptions (routes/prescriptions.js)
  '/api/prescriptions': {
    post: buildOp({ tags: ['Prescriptions'], summary: 'Issue digital emergency prescription (doctor / hospital_admin)', bodySchema: { type: 'object', required: ['incidentId', 'medications', 'diagnosis'], properties: { incidentId: { type: 'string' }, patientId: { type: 'string' }, medications: { type: 'array', items: { type: 'object' } }, diagnosis: { type: 'string' }, notes: { type: 'string' }, followUpDate: { type: 'string' } } }, bodyExample: { incidentId: 'inc-108', patientId: 'pat-101', diagnosis: 'Acute Coronary Syndrome', medications: [{ name: 'Aspirin', dosage: '325mg', route: 'PO' }], notes: 'Stat loading dose en route' } })
  },
  '/api/prescriptions/{incidentId}': {
    get: buildOp({ tags: ['Prescriptions'], summary: 'List prescriptions for emergency incident', params: [pathParam('incidentId', 'Incident UUID')] })
  },
  '/api/prescriptions/patient/{patientId}': {
    get: buildOp({ tags: ['Prescriptions'], summary: 'List prescriptions for patient', params: [pathParam('patientId', 'Patient UUID')] })
  },

  // 18. QR Passport (routes/qrPassport.js)
  '/api/passport/generate': {
    post: buildOp({ tags: ['Emergency Passport'], summary: 'Generate signed offline-verifiable Emergency Medical QR Passport', bodySchema: { type: 'object', required: ['patientId'], properties: { patientId: { type: 'string' } } }, bodyExample: { patientId: 'pat-101' } })
  },

  // 19. Offline Sync (routes/sync.js)
  '/api/sync/batch': {
    post: buildOp({ tags: ['Offline Sync'], summary: 'Flush buffered offline GPS & vitals queues', bodySchema: { type: 'object', required: ['incidentId'], properties: { incidentId: { type: 'string' }, gpsQueue: { type: 'array', items: { type: 'object' } }, vitalsQueue: { type: 'array', items: { type: 'object' } } } }, bodyExample: { incidentId: 'inc-108', gpsQueue: [{ lat: 18.521, lng: 73.856, timestamp: 1796569200000 }], vitalsQueue: [{ heartRate: 92, spo2: 96, timestamp: 1796569200000 }] } })
  },

  // 20. Telemedicine (routes/telemedicine.js)
  '/api/tele/request-consult': {
    post: buildOp({ tags: ['Telemedicine'], summary: 'Request live specialist tele-consult during ambulance transit', bodySchema: { type: 'object', required: ['incidentId', 'speciality'], properties: { incidentId: { type: 'string' }, speciality: { type: 'string' }, urgency: { type: 'string' }, notes: { type: 'string' } } }, bodyExample: { incidentId: 'inc-108', speciality: 'Cardiology', urgency: 'STAT', notes: 'ST elevation in leads II, III, aVF' } })
  },
  '/api/tele/accept-consult/{requestId}': {
    post: buildOp({ tags: ['Telemedicine'], summary: 'Doctor accepts consult and creates Daily.co video room', params: [pathParam('requestId', 'Consult Request ID', 'CONS-101')], responses: { 503: { description: 'DAILY_API_KEY unconfigured in strict mode' } } })
  },
  '/api/tele/specialists': {
    get: buildOp({ tags: ['Telemedicine'], summary: 'List on-duty telemedicine specialists' })
  },

  // 21. AI Copilot (routes/aiCopilot.js)
  '/api/ai/copilot': {
    post: buildOp({
      tags: ['AI Copilot'],
      summary: 'Urgency assessment, red-flag detection, and recommended next steps from symptoms & vitals',
      auth: false,
      bodySchema: {
        type: 'object',
        required: ['symptoms'],
        properties: {
          symptoms: { type: 'string' },
          age: { type: 'integer' },
          bloodGroup: { type: 'string' },
          vitals: { type: 'object' },
          lat: { type: 'number' },
          lng: { type: 'number' }
        }
      },
      bodyExample: { symptoms: 'Crushing substernal chest pain radiating to left arm', age: 58, bloodGroup: 'O-', vitals: { spo2: 89, heartRate: 122 } }
    })
  },
  '/api/ai/assistant': {
    post: buildOp({
      tags: ['AI Copilot'],
      summary: 'Multi-turn natural-language AI Emergency Assistant for triage, hospital comparison, and dispatch coordination',
      auth: false,
      bodySchema: {
        type: 'object',
        required: ['message'],
        properties: {
          message: { type: 'string' },
          conversationHistory: { type: 'array', items: { type: 'object' } },
          location: { type: 'object' },
          patientContext: { type: 'object' }
        }
      },
      bodyExample: { message: 'Which nearby hospital has ICU beds and O- blood for chest pain?', location: { lat: 18.5204, lng: 73.8567 } }
    })
  },
  '/api/ai/soap': {
    post: buildOp({ tags: ['AI Copilot'], summary: 'Generate structured S.O.A.P clinical note', bodySchema: { type: 'object', required: ['notes'], properties: { notes: { type: 'string' }, vitalsHistory: { type: 'array', items: { type: 'object' } } } }, bodyExample: { notes: '62yo male with chest pain, O2 4L NC started', vitalsHistory: [{ heartRate: 108, spo2: 93, systolic: 96 }] } })
  },
  '/api/ai/protocol': {
    post: buildOp({ tags: ['AI Copilot'], summary: 'Fetch emergency protocol & weight-adjusted pharmacology guidance', bodySchema: { type: 'object', required: ['condition'], properties: { condition: { type: 'string' }, weight: { type: 'number' }, allergies: { type: 'string' } } }, bodyExample: { condition: 'Anaphylaxis', weight: 72, allergies: 'Penicillin' } })
  },
  '/api/ai/sbar': {
    post: buildOp({ tags: ['AI Copilot'], summary: 'Generate concise SBAR ambulance-to-ER handover brief', bodySchema: { type: 'object', properties: { notes: { type: 'string' }, vitalsHistory: { type: 'array', items: { type: 'object' } }, patientData: { type: 'object' } } }, bodyExample: { notes: 'Trauma alert ETA 6 mins', vitalsHistory: [{ heartRate: 118, spo2: 91 }], patientData: { age: 44, condition: 'RTA Polytrauma' } } })
  },
  '/api/ai/predict-deterioration': {
    post: buildOp({ tags: ['AI Copilot'], summary: 'Run TensorFlow/heuristic vital deterioration risk scoring', bodySchema: { type: 'object', required: ['vitalsHistory'], properties: { vitalsHistory: { type: 'array', items: { type: 'object' } } } }, bodyExample: { vitalsHistory: [{ heartRate: 88, spo2: 97, systolic: 118 }, { heartRate: 124, spo2: 89, systolic: 88 }] } })
  },

  // 22. Admin Verification (routes/verification.js)
  '/api/admin/pending-verifications': {
    get: buildOp({ tags: ['Admin Verification'], summary: 'List pending ambulance and hospital registrations' })
  },
  '/api/admin/approve-unit': {
    post: buildOp({ tags: ['Admin Verification'], summary: 'Approve pending ambulance or hospital unit', bodySchema: { type: 'object', required: ['unitId', 'unitType'], properties: { unitId: { type: 'string' }, unitType: { type: 'string', enum: ['ambulance', 'hospital'] } } }, bodyExample: { unitId: '22222222-2222-4222-8222-222222222222', unitType: 'ambulance' } })
  },
  '/api/admin/reject-unit': {
    post: buildOp({ tags: ['Admin Verification'], summary: 'Reject pending ambulance or hospital unit', bodySchema: { type: 'object', required: ['unitId', 'unitType', 'reason'], properties: { unitId: { type: 'string' }, unitType: { type: 'string', enum: ['ambulance', 'hospital'] }, reason: { type: 'string' } } }, bodyExample: { unitId: '22222222-2222-4222-8222-222222222222', unitType: 'ambulance', reason: 'Expired EMS vehicle license' } })
  },

  // 23. ABDM (routes/abdm.js)
  '/api/abdm/verify-address': {
    post: buildOp({ tags: ['ABDM'], summary: 'Verify patient ABHA address', bodySchema: { type: 'object', required: ['abhaAddress'], properties: { abhaAddress: { type: 'string' } } }, bodyExample: { abhaAddress: 'aarav@sbx' }, responses: { 503: { description: 'ABDM gateway unconfigured in strict mode' } } })
  },
  '/api/abdm/aadhaar-otp': {
    post: buildOp({ tags: ['ABDM'], summary: 'Initiate Aadhaar OTP verification via ABDM', bodySchema: { type: 'object', required: ['aadhaar'], properties: { aadhaar: { type: 'string' } } }, bodyExample: { aadhaar: '999900001111' } })
  },
  '/api/abdm/consent': {
    post: buildOp({ tags: ['ABDM'], summary: 'Create ABDM HIU consent request', bodySchema: { type: 'object', required: ['abhaAddress'], properties: { abhaAddress: { type: 'string' }, purpose: { type: 'string' } } }, bodyExample: { abhaAddress: 'aarav@sbx', purpose: 'CAREMGT' } })
  },
  '/api/abdm/records/{consentId}': {
    get: buildOp({ tags: ['ABDM'], summary: 'Fetch encrypted FHIR records for granted consent artifact', params: [pathParam('consentId', 'ABDM consent artifact ID', 'consent-123')] })
  },
  '/api/abdm/auth': {
    post: buildOp({ tags: ['ABDM'], summary: 'Initiate ABDM auth OTP for ABHA address', bodySchema: { type: 'object', required: ['abhaAddress'], properties: { abhaAddress: { type: 'string' } } }, bodyExample: { abhaAddress: 'aarav@sbx' } })
  },
  '/api/abdm/verify': {
    post: buildOp({ tags: ['ABDM'], summary: 'Verify ABDM OTP and link health profile', bodySchema: { type: 'object', required: ['transactionId', 'otp', 'abhaAddress'], properties: { transactionId: { type: 'string' }, otp: { type: 'string' }, abhaAddress: { type: 'string' } } }, bodyExample: { transactionId: 'txn-101', otp: '123456', abhaAddress: 'aarav@sbx' } })
  },
  '/api/abdm/v0.5/consents/hip/notify': {
    post: buildOp({ tags: ['ABDM'], summary: 'ABDM HIP consent notification callback', auth: false, bodySchema: { type: 'object', properties: { notification: { type: 'object' } } }, bodyExample: { notification: { consentId: 'consent-123', status: 'GRANTED' } } })
  },
  '/api/abdm/v0.5/health-information/hip/request': {
    post: buildOp({ tags: ['ABDM'], summary: 'ABDM HIP health information transfer callback', auth: false, bodySchema: { type: 'object', properties: { transactionId: { type: 'string' }, hiRequest: { type: 'object' } } }, bodyExample: { transactionId: 'txn-101', hiRequest: { consent: { id: 'consent-123' } } } })
  },
  '/api/abdm/v0.5/links/link/init': {
    post: buildOp({ tags: ['ABDM'], summary: 'ABDM care context link init callback', auth: false, bodySchema: { type: 'object', properties: { transactionId: { type: 'string' }, patient: { type: 'object' } } }, bodyExample: { transactionId: 'txn-101', patient: { referenceNumber: 'pat-101' } } })
  },
  '/api/abdm/v0.5/links/link/confirm': {
    post: buildOp({ tags: ['ABDM'], summary: 'ABDM care context link confirm callback', auth: false, bodySchema: { type: 'object', properties: { transactionId: { type: 'string' }, token: { type: 'string' } } }, bodyExample: { transactionId: 'txn-101', token: '123456' } })
  },

  // 24. Video Call (routes/videoCall.js)
  '/api/video/create-room': {
    post: buildOp({
      tags: ['Video Call'],
      summary: 'Create encrypted Daily.co clinical video room for incident (503 UNAVAILABLE in strict mode when DAILY_API_KEY is unset)',
      bodySchema: { type: 'object', required: ['reqId'], properties: { reqId: { type: 'string' } } },
      bodyExample: { reqId: 'inc-108' },
      responses: { 503: { description: 'DAILY_API_KEY unconfigured in strict mode' } }
    })
  },

  // Top-level HIE & FHIR helpers in server.js
  '/api/hie/initiate': {
    post: buildOp({ tags: ['ABDM'], summary: 'Initiate HIE patient discovery OTP', auth: false, bodySchema: { type: 'object', required: ['nationalId'], properties: { nationalId: { type: 'string' } } }, bodyExample: { nationalId: '12-3456-7890-1234' } })
  },
  '/api/hie/verify': {
    post: buildOp({ tags: ['ABDM'], summary: 'Verify HIE OTP and fetch patient record', auth: false, bodySchema: { type: 'object', required: ['transactionId', 'otp', 'nationalId'], properties: { transactionId: { type: 'string' }, otp: { type: 'string' }, nationalId: { type: 'string' } } }, bodyExample: { transactionId: 'TXN-1', otp: '123456', nationalId: '12-3456-7890-1234' } })
  },
  '/api/patient/lookup/{nationalId}': {
    get: buildOp({ tags: ['Users'], summary: 'Lookup patient record by national/ABHA ID', params: [pathParam('nationalId', 'ABHA / National ID', '12-3456-7890-1234')] })
  },
  '/api/fhir/{reqId}': {
    get: buildOp({ tags: ['HIS'], summary: 'Export HL7 FHIR R4 Bundle for active/archived emergency incident', params: [pathParam('reqId', 'Incident ID', 'inc-108')] })
  }
};

module.exports = {
  openApiComponents,
  openApiPaths
};
