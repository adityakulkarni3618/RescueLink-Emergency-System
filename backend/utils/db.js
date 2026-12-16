const { Sequelize } = require('sequelize');
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

// Authoritative Database Connection: Uses process.env.DATABASE_URL or SQLite for local tests
let useSqlite = process.env.NODE_ENV === 'test';
const rawDatabaseUrl = process.env.DATABASE_URL ? String(process.env.DATABASE_URL).trim() : '';
const databaseUrl = rawDatabaseUrl
  .replace(/^DATABASE_URL\s*=\s*/i, '')
  .replace(/^['"]|['"]$/g, '')
  .trim();
const dbHost = process.env.DB_HOST || 'localhost';
const dbPort = process.env.DB_PORT || 5432;
const sqliteStoragePath = path.resolve(__dirname, '../data/rescuelink.sqlite');

if (useSqlite) {
  fs.mkdirSync(path.dirname(sqliteStoragePath), { recursive: true });
}

const sequelize = useSqlite
  ? new Sequelize({
      dialect: 'sqlite',
      storage: sqliteStoragePath,
      logging: process.env.NODE_ENV === 'development' ? (msg) => console.log(`[DB LOG] ${msg}`) : false,
      pool: {
        max: 5,
        min: 0,
        acquire: 30000,
        idle: 10000
      }
    })
  : (databaseUrl
      ? new Sequelize(databaseUrl, {
          dialect: 'postgres',
          dialectOptions: {
            ssl: {
              require: true,
              rejectUnauthorized: false
            }
          },
          logging: process.env.NODE_ENV === 'development' ? (msg) => console.log(`[DB LOG] ${msg}`) : false,
          pool: {
            max: 20,
            min: 2,
            acquire: 30000,
            idle: 10000
          }
        })
      : new Sequelize(
          process.env.DB_NAME || 'rescuelink',
          process.env.DB_USER || 'postgres',
          process.env.DB_PASSWORD || 'your_password',
          {
            host: dbHost,
            port: dbPort,
            dialect: 'postgres',
            logging: process.env.NODE_ENV === 'development' ? (msg) => console.log(`[DB LOG] ${msg}`) : false,
            pool: {
              max: 20, // Real-time production pool size
              min: 2,
              acquire: 30000,
              idle: 10000
            }
          }
        )
    );

// Import models
const User = require('../models/User')(sequelize);
const Hospital = require('../models/Hospital')(sequelize);
const Patient = require('../models/Patient')(sequelize);
const Incident = require('../models/Incident')(sequelize);
const AuditLog = require('../models/AuditLog')(sequelize);
const PendingErasure = require('../models/PendingErasure')(sequelize);

// New clinical modules models
const VitalsHistory = require('../models/VitalsHistory')(sequelize);
const BloodRequest = require('../models/BloodRequest')(sequelize);
const InsuranceClaim = require('../models/InsuranceClaim')(sequelize);
const Consent = require('../models/Consent')(sequelize);
const Ambulance = require('../models/Ambulance')(sequelize);
const DoctorHospital = require('../models/DoctorHospital')(sequelize);
const ChronicLog = require('../models/ChronicLog')(sequelize);
const Prescription = require('../models/Prescription')(sequelize);
const EmergencyCorridor = require('../models/EmergencyCorridor')(sequelize);
const GoodSamaritan = require('../models/GoodSamaritan')(sequelize);
const MciTriageTag = require('../models/MciTriageTag')(sequelize);
const MedicalDrone = require('../models/MedicalDrone')(sequelize);
const ClinicalHandover = require('../models/ClinicalHandover')(sequelize);
const NotificationQueue = require('../models/NotificationQueue')(sequelize);

Incident.hasMany(ClinicalHandover, { foreignKey: 'incident_id', as: 'clinicalHandovers' });
ClinicalHandover.belongsTo(Incident, { foreignKey: 'incident_id', as: 'incident' });

// Define relations / associations
Patient.hasMany(Prescription, { foreignKey: 'patient_id', as: 'prescriptions' });
Prescription.belongsTo(Patient, { foreignKey: 'patient_id', as: 'patient' });

Incident.hasMany(Prescription, { foreignKey: 'incident_id', as: 'prescriptions' });
Prescription.belongsTo(Incident, { foreignKey: 'incident_id', as: 'incident' });

Hospital.hasMany(Prescription, { foreignKey: 'hospital_id', as: 'prescriptions' });
Prescription.belongsTo(Hospital, { foreignKey: 'hospital_id', as: 'hospital' });

Hospital.hasMany(User, { foreignKey: 'hospital_id', as: 'users' });
User.belongsTo(Hospital, { foreignKey: 'hospital_id', as: 'hospital' });

Hospital.hasMany(Patient, { foreignKey: 'hospital_id', as: 'patients' });
Patient.belongsTo(Hospital, { foreignKey: 'hospital_id', as: 'hospital' });

Patient.hasMany(Incident, { foreignKey: 'patient_id', as: 'incidents' });
Incident.belongsTo(Patient, { foreignKey: 'patient_id', as: 'patient' });

User.hasMany(Incident, { foreignKey: 'paramedic_id', as: 'paramedicIncidents' });
Incident.belongsTo(User, { foreignKey: 'paramedic_id', as: 'paramedic' });

Hospital.hasMany(Incident, { foreignKey: 'hospital_id', as: 'hospitalIncidents' });
Incident.belongsTo(Hospital, { foreignKey: 'hospital_id', as: 'hospital' });

User.hasMany(AuditLog, { foreignKey: 'user_id', as: 'auditLogs' });
AuditLog.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

User.hasMany(PendingErasure, { foreignKey: 'request_by_user_id', as: 'erasureRequests' });
PendingErasure.belongsTo(User, { foreignKey: 'request_by_user_id', as: 'requester' });
Patient.hasMany(PendingErasure, { foreignKey: 'patient_id', as: 'erasureLogs' });
PendingErasure.belongsTo(Patient, { foreignKey: 'patient_id', as: 'patient' });

// Vitals history (Observation) relations
Incident.hasMany(VitalsHistory, { foreignKey: 'incident_id', as: 'vitalsHistory' });
VitalsHistory.belongsTo(Incident, { foreignKey: 'incident_id', as: 'incident' });

// Blood request relations
Hospital.hasMany(BloodRequest, { foreignKey: 'hospital_id', as: 'bloodRequests' });
BloodRequest.belongsTo(Hospital, { foreignKey: 'hospital_id', as: 'hospital' });

// Insurance Claim relations
Incident.hasMany(InsuranceClaim, { foreignKey: 'incident_id', as: 'insuranceClaims' });
InsuranceClaim.belongsTo(Incident, { foreignKey: 'incident_id', as: 'incident' });
Patient.hasMany(InsuranceClaim, { foreignKey: 'patient_id', as: 'insuranceClaims' });
InsuranceClaim.belongsTo(Patient, { foreignKey: 'patient_id', as: 'patient' });

// Consent relations
Patient.hasMany(Consent, { foreignKey: 'patient_id', as: 'consents' });
Consent.belongsTo(Patient, { foreignKey: 'patient_id', as: 'patient' });
User.hasMany(Consent, { foreignKey: 'user_id', as: 'consents' });
Consent.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

// Fleet & Multi-Hospital associations
User.hasMany(Ambulance, { foreignKey: 'ownerId', as: 'ambulances' });
Ambulance.belongsTo(User, { foreignKey: 'ownerId', as: 'owner' });
User.belongsToMany(Hospital, { through: DoctorHospital, foreignKey: 'doctorId', as: 'doctorHospitals' });
Hospital.belongsToMany(User, { through: DoctorHospital, foreignKey: 'hospitalId', as: 'hospitalDoctors' });

// ChronicLog relations
Patient.hasMany(ChronicLog, { foreignKey: 'patient_id', as: 'chronicLogs' });
ChronicLog.belongsTo(Patient, { foreignKey: 'patient_id', as: 'patient' });

// EmergencyCorridor relations
Incident.hasMany(EmergencyCorridor, { foreignKey: 'incident_id', as: 'corridors', onDelete: 'CASCADE' });
EmergencyCorridor.belongsTo(Incident, { foreignKey: 'incident_id', as: 'incident' });

/**
 * Performs db health-check.
 */
async function healthCheck() {
  try {
    await sequelize.authenticate();
    return { status: 'healthy', dialect: sequelize.getDialect() };
  } catch (err) {
    const { triggerCriticalAlert } = require('./alerting');
    await triggerCriticalAlert('DATABASE_HEALTHCHECK_UNHEALTHY', {
      error: err.message
    });
    return { status: 'unhealthy', error: err.message };
  }
}

/**
 * Closes the database pool connections gracefully.
 */
async function closeDatabase() {
  try {
    console.log('[DB] Closing database connection pool...');
    await sequelize.close();
    console.log('[DB] Database connection pool closed.');
  } catch (err) {
    console.error('[DB ERROR] Error during closing connection pool:', err);
  }
}

let isSeeding = false;

/**
 * Synchronizes the database, running ALTER migrations rather than dropping tables.
 */
async function syncDatabase() {
  try {
    await sequelize.authenticate();
    if (useSqlite) {
      console.log('[DB] Connected to SQLite database');
    } else {
      console.log('[DB] Connected to PostgreSQL');
    }

    // 1. In SQLite test environments, materialize base tables first on fresh runners
    if (useSqlite) {
      await sequelize.sync();
    }

    // 2. Run SQL DDL Migrations to ensure ENUMs and table schemas are aligned
    const runMigrations = require('../scripts/run-migrations');
    await runMigrations();

    // 3. Ensure model structures sync safely across environments (run heavy ALTER TABLE sync only when explicitly enabled)
    await sequelize.sync();
    if (!useSqlite && process.env.DB_ALTER_SYNC === 'true') {
      await EmergencyCorridor.sync({ alter: true });
      await Incident.sync({ alter: true });
      await Hospital.sync({ alter: true });
      await Ambulance.sync({ alter: true });
      await ClinicalHandover.sync({ alter: true });
    }

    console.log('[DB] Database synchronized.');
  } catch (err) {
    const { triggerCriticalAlert } = require('./alerting');
    await triggerCriticalAlert('DATABASE_CONNECT_FAIL', {
      error: err.message,
      host: process.env.DB_HOST || 'localhost',
      port: process.env.DB_PORT || 5432
    });
    console.error('[DB] Connection or Sync failed:', err);
  }
}

module.exports = {
  sequelize,
  User,
  Hospital,
  Patient,
  Incident,
  AuditLog,
  PendingErasure,
  VitalsHistory,
  BloodRequest,
  InsuranceClaim,
  Consent,
  Ambulance,
  DoctorHospital,
  ChronicLog,
  Prescription,
  EmergencyCorridor,
  GoodSamaritan,
  MciTriageTag,
  MedicalDrone,
  ClinicalHandover,
  NotificationQueue,
  syncDatabase,
  healthCheck,
  closeDatabase
};
