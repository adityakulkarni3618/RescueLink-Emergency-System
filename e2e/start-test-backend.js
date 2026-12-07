process.env.NODE_ENV = 'test';
process.env.FORCE_SQLITE = 'true';
process.env.DISABLE_MFA = 'true';
process.env.PORT = process.env.E2E_BACKEND_PORT || '5055';
process.env.SOCKET_MAX_CONN_PER_IP = process.env.SOCKET_MAX_CONN_PER_IP || '25';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'e2e_test_jwt_secret_for_rescuelink_32_chars';
process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || '61'.repeat(32);

const path = require('path');
const backendDir = path.resolve(__dirname, '..', 'backend');
process.chdir(backendDir);

const bcrypt = require(path.join(backendDir, 'node_modules', 'bcryptjs'));
const { sequelize, Hospital, Ambulance, User } = require(path.join(backendDir, 'utils', 'db'));
const { server, startServer } = require(path.join(backendDir, 'server'));

async function bootstrap() {
  await sequelize.sync({ force: true });

  const passwordHash = await bcrypt.hash('TestPass123!', 10);
  const hospitalId = '11111111-1111-4111-8111-111111111111';
  const ambulanceId = '22222222-2222-4222-8222-222222222222';
  const hospAdminId = '33333333-3333-4333-8333-333333333333';

  await Hospital.create({
    id: hospitalId,
    name: 'E2E Trauma Hospital',
    city: 'Pune',
    state: 'Maharashtra',
    lat: 18.5250,
    lng: 73.8580,
    contact_number: '+919800000001',
    total_beds: 20,
    icu_beds: 6,
    ventilators: 4,
    bay_capacity: 5,
    is_active: true,
    verification_status: 'VERIFIED',
    email: 'hosp.e2e@rescuelink.com',
    password: passwordHash,
    totp_secret: null
  });

  await User.create({
    id: hospAdminId,
    name: 'Dr. E2E Admin',
    email: 'hosp.e2e@rescuelink.com',
    password: passwordHash,
    role: 'hospital_admin',
    hospital_id: hospitalId,
    mobile: '+919800000001',
    is_active: true,
    totp_secret: null
  });

  await Ambulance.create({
    id: ambulanceId,
    vehicleNo: 'KA01-E2E-001',
    type: 'ALS',
    driverName: 'Paramedic E2E',
    contactInfo: '+919800000002',
    password: passwordHash,
    is_active: true,
    verification_status: 'VERIFIED',
    latitude: 18.5210,
    longitude: 73.8560,
    totp_secret: null,
    oxygen_capacity_liters: 2000
  });

  await startServer();
  const port = Number(process.env.PORT);
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  console.log(`[E2E BACKEND] Ready on http://127.0.0.1:${port} with SQLite`);
}

bootstrap().catch((err) => {
  console.error('[E2E BACKEND BOOT ERROR]', err);
  process.exit(1);
});
