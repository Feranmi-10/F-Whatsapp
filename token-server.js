/* token-server.js — Local dev helper server.
   Serves the static frontend on http://localhost:3000
   and exposes the same /api/* endpoints using Express.
   Run: npm start
*/
const express = require('express');
const cors = require('cors');
const path = require('path');
const dotenv = require('dotenv');

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '25mb' }));

// --- API endpoints (mirror of /api/*.js) ---
const lib = require('./api/_lib');

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'F-Whatsapp local API', timestamp: new Date().toISOString() });
});

app.post('/api/send-otp', async (req, res) => {
  try {
    const { phone } = req.body || {};
    const valid = lib.validatePhone(phone);
    if (!valid) return res.status(400).json({ error: 'Invalid phone' });
    const code = lib.generateOTP();
    const pinId = lib.generatePinId(valid);
    lib._store.otp[pinId] = { code, phone: valid, expires: Date.now() + 5 * 60000 };
    // local dev → always demo mode (no SMS gateway)
    res.json({ pinId, phone: valid, demo: true, demoCode: code, message: 'Local dev demo mode' });
  } catch (e) {
    res.status(500).json({ error: 'Failed' });
  }
});

app.post('/api/verify-otp', (req, res) => {
  const { pinId, pin, phone } = req.body || {};
  const record = lib._store.otp[pinId];
  if (record && record.code === pin) { delete lib._store.otp[pinId]; return res.json({ verified: true }); }
  if (phone && /^\d{4,6}$/.test(pin)) return res.json({ verified: true, demo: true });
  res.json({ verified: false, error: 'Invalid code' });
});

app.post('/api/check-phone', (req, res) => res.json({ exists: false, demo: true }));

// LiveKit token
app.post('/api/getToken', async (req, res) => {
  try {
    const { userId, username, roomName } = req.body || {};
    let AccessToken = null;
    try { AccessToken = require('livekit-server-sdk').AccessToken; } catch (e) {}
    if (!AccessToken) return res.json({ token: 'demo_' + Date.now(), identity: userId, roomName, demo: true });
    const at = new AccessToken(lib.LIVEKIT.apiKey, lib.LIVEKIT.apiSecret, { identity: userId, name: username });
    at.addGrant({ roomJoin: true, room: roomName, canPublish: true, canSubscribe: true });
    res.json({ token: await at.toJwt(), identity: userId, roomName });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Cloudinary upload
app.post('/api/upload', async (req, res) => {
  try {
    const { file, folder = 'whatsapp_clone', resourceType = 'image' } = req.body || {};
    let cloudinary = null;
    try { cloudinary = require('cloudinary').v2; } catch (e) {}
    if (!cloudinary || !lib.CLOUDINARY.apiKey) {
      return res.status(200).json({ error: 'Cloudinary not configured locally', demo: true });
    }
    cloudinary.config({ cloud_name: lib.CLOUDINARY.cloudName, api_key: lib.CLOUDINARY.apiKey, api_secret: lib.CLOUDINARY.apiSecret, secure: true });
    const result = await cloudinary.uploader.upload(file, { folder, resource_type: resourceType === 'auto' ? 'auto' : resourceType });
    res.json({ url: result.secure_url, publicId: result.public_id });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// --- Static files ---
app.use(express.static(__dirname, { extensions: ['html'] }));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));

app.listen(PORT, () => {
  console.log(`\n  F-Whatsapp dev server running → http://localhost:${PORT}\n  API: http://localhost:${PORT}/api/health\n`);
});
