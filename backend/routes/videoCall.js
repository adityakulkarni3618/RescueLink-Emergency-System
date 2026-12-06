const express = require('express');
const router = express.Router();
const axios = require('axios');
const { verifyToken } = require('../middleware/auth');
const config = require('../utils/config');

function getDailyVideoKey() {
  const key = (process.env.DAILY_API_KEY || process.env.DAILY_CO_API_KEY || '').trim();
  const isConfigured = Boolean(
    key &&
    key !== 'mock_daily_api_key' &&
    key !== 'mock-daily-key-108' &&
    !key.startsWith('your_')
  );
  return { key, isConfigured };
}

/**
 * Creates a new Daily.co video room for a mission.
 * Returns 503 UNAVAILABLE in pilot/production when unconfigured; falls back to simulated Jitsi in dev/demo.
 */
router.post('/create-room', verifyToken(), async (req, res) => {
  const { reqId } = req.body;
  const { key: dailyKey, isConfigured } = getDailyVideoKey();

  if (!isConfigured) {
    if (config.isStrictMode()) {
      return res.status(503).json({
        status: 'UNAVAILABLE',
        error: 'Daily.co video provider unavailable',
        reason: 'DAILY_API_KEY / DAILY_CO_API_KEY unconfigured for pilot/production mode'
      });
    }
    const jitsiRoomUrl = `https://meet.jit.si/RescueLink-${reqId || Date.now()}`;
    console.log(`[JITSI FALLBACK] Generated Jitsi Meet URL: ${jitsiRoomUrl}`);
    return res.json({ url: jitsiRoomUrl, name: `jitsi-${reqId || Date.now()}`, status: 'SIMULATED' });
  }

  try {
    const response = await axios.post(
      'https://api.daily.co/v1/rooms',
      {
        properties: {
          enable_chat: true,
          enable_people_ui: true,
          start_video_off: false,
          start_audio_off: false,
          exp: Math.round(Date.now() / 1000) + 3600
        }
      },
      {
        headers: {
          Authorization: `Bearer ${dailyKey}`,
          'Content-Type': 'application/json'
        }
      }
    );

    console.log(`[DAILY.CO] Created room: ${response.data.name}`);
    return res.json({ url: response.data.url, name: response.data.name, status: 'LIVE' });
  } catch (err) {
    console.error('[DAILY.CO ERROR] Failed to create room:', err.response?.data || err.message);
    if (config.isStrictMode()) {
      return res.status(503).json({
        status: 'UNAVAILABLE',
        error: 'Failed to create video call room',
        reason: err.message
      });
    }
    return res.status(500).json({ error: 'Failed to create video call room', detail: err.message });
  }
});

module.exports = router;
