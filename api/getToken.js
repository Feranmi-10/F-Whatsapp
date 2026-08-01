/* api/getToken.js — POST /api/getToken → LiveKit token for group calls */
const lib = require('./_lib');

let AccessToken = null;
try {
  const sdk = require('livekit-server-sdk');
  AccessToken = sdk.AccessToken;
} catch (e) {
  console.warn('[getToken] livekit-server-sdk not installed:', e.message);
}

module.exports = async (req, res) => {
  lib.cors(res);
  if (lib.handleOptions(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const { userId, username, roomName } = req.body || {};
    if (!userId || !roomName) return res.status(400).json({ error: 'Missing userId or roomName' });

    if (!AccessToken) {
      return res.status(200).json({
        token: 'demo_token_' + Date.now(),
        identity: userId,
        roomName,
        demo: true,
        message: 'livekit-server-sdk not configured'
      });
    }

    const at = new AccessToken(lib.LIVEKIT.apiKey, lib.LIVEKIT.apiSecret, {
      identity: userId,
      name: username || userId,
      ttl: 60 * 60 * 2 // 2 hours
    });
    at.addGrant({ roomJoin: true, room: roomName, canPublish: true, canSubscribe: true });

    const token = await at.toJwt();
    return res.status(200).json({ token, identity: userId, roomName });
  } catch (e) {
    console.error('[getToken]', e);
    return res.status(500).json({ error: 'Failed to generate token' });
  }
};
