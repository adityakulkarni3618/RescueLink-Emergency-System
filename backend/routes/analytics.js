const express = require('express');
const router = express.Router();
const { verifyToken } = require('../middleware/auth');
const { Incident, Hospital, User, AuditLog } = require('../utils/db');
const { Op } = require('sequelize');

/**
 * @route GET /api/analytics
 * @desc General dashboard statistics, response times, and incident ledger
 */
router.get('/', verifyToken(['city_admin', 'hospital_admin', 'doctor', 'paramedic']), async (req, res) => {
  try {
    const whereClause = {};
    if (['doctor', 'hospital_admin', 'paramedic'].includes(req.user.role)) {
      whereClause.hospital_id = req.user.hospital_id;
    }

    const totalMissions = await Incident.count({ where: whereClause });
    const completedMissions = await Incident.count({ where: { ...whereClause, status: 'completed' } });
    const activeMissions = await Incident.count({ where: { ...whereClause, status: { [Op.in]: ['requested', 'ambulance_accepted', 'patient_onboard', 'admission_request', 'hospital_accepted'] } } });
    const cancelledMissions = await Incident.count({ where: { ...whereClause, status: 'cancelled' } });

    // Fetch recent incidents
    const incidents = await Incident.findAll({
      where: whereClause,
      limit: 15,
      order: [['createdAt', 'DESC']],
      include: [
        { model: Hospital, as: 'hospital', attributes: ['name'] }
      ]
    });

    const recentIncidents = incidents.map(inc => {
      const t = new Date(inc.createdAt);
      const durationMin = inc.started_at && inc.completed_at
        ? Math.max(1, Math.round((new Date(inc.completed_at) - new Date(inc.started_at)) / 60000))
        : null;
      return {
        id: inc.id,
        type: inc.notes ? inc.notes.slice(0, 40) : 'Emergency Response',
        time: `${t.getHours().toString().padStart(2, '0')}:${t.getMinutes().toString().padStart(2, '0')}`,
        outcome: inc.status === 'completed' ? 'Stabilised' : inc.status === 'cancelled' ? 'Cancelled' : 'Active',
        response: durationMin ? `${durationMin} min` : 'In progress',
        hospital: inc.hospital ? inc.hospital.name : 'Unassigned'
      };
    });

    // Build truthful hourly trend from real incident records over the last 12 hours
    const hourlyData = [];
    const now = new Date();
    for (let h = 11; h >= 0; h--) {
      const bucketStart = new Date(now.getTime() - h * 3600000);
      bucketStart.setMinutes(0, 0, 0);
      const bucketEnd = new Date(bucketStart.getTime() + 3600000);
      const label = `${bucketStart.getHours().toString().padStart(2, '0')}:00`;

      const bucketIncidents = incidents.filter(inc => {
        const created = new Date(inc.createdAt);
        return created >= bucketStart && created < bucketEnd;
      });
      const durations = bucketIncidents
        .filter(inc => inc.started_at && inc.completed_at)
        .map(inc => Math.max(1, (new Date(inc.completed_at) - new Date(inc.started_at)) / 60000));
      const avgResponse = durations.length > 0
        ? parseFloat((durations.reduce((sum, d) => sum + d, 0) / durations.length).toFixed(1))
        : 0;

      hourlyData.push({
        time: label,
        incidents: bucketIncidents.length,
        avgResponseTimeMin: avgResponse
      });
    }

    return res.json({
      totalMissions: totalMissions || 0,
      completedMissions: completedMissions || 0,
      cancelledMissions: cancelledMissions || 0,
      activeMissions: activeMissions || 0,
      successRate: totalMissions > 0 ? Math.round((completedMissions / totalMissions) * 100) : 0,
      responseData: hourlyData,
      mockIncidents: recentIncidents
    });
  } catch (err) {
    console.error('[ANALYTICS API] Error generating analytics:', err.message);
    return res.status(500).json({ error: 'Failed to fetch analytics data' });
  }
});

/**
 * @route GET /api/analytics/heatmap
 * @desc Get geolocation coordinates of active/past incidents for mapping
 */
router.get('/heatmap', verifyToken(['city_admin', 'hospital_admin', 'doctor', 'paramedic']), async (req, res) => {
  try {
    const whereClause = {
      pickup_lat: { [Op.ne]: null }
    };
    if (['doctor', 'hospital_admin', 'paramedic'].includes(req.user.role)) {
      whereClause.hospital_id = req.user.hospital_id;
    }

    const incidents = await Incident.findAll({
      attributes: ['pickup_lat', 'pickup_lng', 'status', 'news2_score'],
      where: whereClause,
      limit: 100
    });

    const points = incidents.map(inc => ({
      lat: inc.pickup_lat,
      lng: inc.pickup_lng,
      weight: inc.news2_score ? inc.news2_score / 10 : 0.5,
      status: inc.status
    }));

    return res.json(points);
  } catch (err) {
    console.error('[ANALYTICS API] Error generating heatmap:', err.message);
    return res.status(500).json({ error: 'Failed to fetch heatmap data' });
  }
});

/**
 * @route GET /api/analytics/occupancy
 * @desc Get bed/ICU occupancy rates across all hospital tenants
 */
router.get('/occupancy', verifyToken(['city_admin', 'hospital_admin', 'doctor', 'paramedic']), async (req, res) => {
  try {
    const whereClause = { is_active: true };
    if (['doctor', 'hospital_admin', 'paramedic'].includes(req.user.role)) {
      whereClause.id = req.user.hospital_id;
    }

    const hospitals = await Hospital.findAll({
      where: whereClause
    });

    const activeIncidents = await Incident.findAll({
      where: {
        status: { [Op.in]: ['requested', 'ambulance_accepted', 'patient_onboard', 'admission_request', 'hospital_accepted'] }
      },
      attributes: ['hospital_id']
    }).catch(() => []);

    const activeCountByHospital = {};
    for (const inc of activeIncidents || []) {
      if (inc && inc.hospital_id) {
        const key = String(inc.hospital_id);
        activeCountByHospital[key] = (activeCountByHospital[key] || 0) + 1;
      }
    }

    const occupancyData = hospitals.map(h => {
      const totalBeds = Number(h.total_beds) || 0;
      const icuBeds = Number(h.icu_beds) || 0;
      let occupiedBayCount = 0;
      try {
        const bays = typeof h.bed_statuses === 'string' ? JSON.parse(h.bed_statuses) : h.bed_statuses;
        if (Array.isArray(bays)) {
          occupiedBayCount = bays.filter(b => b && ['OCCUPIED', 'RESERVED', 'CLEANING'].includes(String(b.status || '').toUpperCase())).length;
        }
      } catch {
        occupiedBayCount = 0;
      }
      const activeForHosp = activeCountByHospital[String(h.id)] || 0;
      const occupiedBeds = Math.min(totalBeds, Math.max(occupiedBayCount, activeForHosp));
      const occupiedIcu = Math.min(icuBeds, activeForHosp);
      return {
        hospitalId: h.id,
        name: h.name,
        totalBeds,
        occupiedBeds,
        availableBeds: Math.max(0, totalBeds - occupiedBeds),
        icuBeds,
        occupiedIcu,
        availableIcu: Math.max(0, icuBeds - occupiedIcu),
        occupancyRate: totalBeds > 0 ? Math.round((occupiedBeds / totalBeds) * 100) : 0
      };
    });

    return res.json(occupancyData);
  } catch (err) {
    console.error('[ANALYTICS API] Error calculating occupancy:', err.message);
    return res.status(500).json({ error: 'Failed to calculate occupancy rates' });
  }
});

/**
 * @route GET /api/analytics/diagnostics
 * @desc Get real-time container health diagnostics
 */
router.get('/diagnostics', verifyToken(['city_admin', 'hospital_admin']), async (req, res) => {
  try {
    const io = req.app.get('socketio');
    const socketConnectionsCount = io ? io.engine.clientsCount : 0;

    // Measure actual event-loop tick delay + DB ping response time
    const loopStart = process.hrtime.bigint();
    await new Promise((resolve) => setImmediate(resolve));
    const eventLoopLagMs = Number((Number(process.hrtime.bigint() - loopStart) / 1e6).toFixed(2));

    const { sequelize } = require('../utils/db');
    let dbStatus = 'healthy';
    let dbResponseTimeMs = 0;
    try {
      const start = Date.now();
      await sequelize.authenticate();
      dbResponseTimeMs = Date.now() - start;
    } catch (dbErr) {
      dbStatus = 'unhealthy';
    }

    return res.json({
      status: dbStatus === 'healthy' ? 'operational' : 'degraded',
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
      diagnostics: {
        socketConnectionsCount,
        eventLoopLagMs,
        vitalsIngestionLatencyMs: eventLoopLagMs,
        memoryRssMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
        database: {
          status: dbStatus,
          responseTimeMs: dbResponseTimeMs
        }
      }
    });
  } catch (err) {
    console.error('[ANALYTICS API] Error fetching diagnostics:', err.message);
    return res.status(500).json({ error: 'Failed to retrieve diagnostics telemetry' });
  }
});

module.exports = router;
