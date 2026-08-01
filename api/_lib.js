/* =========================================================
   api/_lib.js
   Shared utilities: rate limiting, phone validation,
   OTP store, env vars, CORS
   ========================================================= */

// Simple in-memory rate limiting & OTP store
// (per Vercel serverless instance; good enough for demo/free tier)
const _store = (globalThis.__FWA_STORE__ = globalThis.__FWA_STORE__ || { otp: {}, rate: {} });

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type'
};

function cors(res) {
  Object.entries(CORS_HEADERS).forEach(([k, v]) => res.setHeader(k, v));
}

function handleOptions(req, res) {
  if (req.method === 'OPTIONS') { cors(res); res.status(200).end(); return true; }
  return false;
}

function validatePhone(phone) {
  if (!phone) return null;
  const digits = String(phone).replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) return null;
  return digits;
}

function checkRate(key, max = 5, windowMs = 60000) {
  const now = Date.now();
  if (!_store.rate[key]) _store.rate[key] = [];
  _store.rate[key] = _store.rate[key].filter(t => now - t < windowMs);
  if (_store.rate[key].length >= max) return false;
  _store.rate[key].push(now);
  return true;
}

function generateOTP() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

function generatePinId(phone) {
  return 'pin_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
}

// Termii config from env with fallbacks from prompt
const TERMII = {
  apiKey: process.env.TERMII_API_KEY || 'tlv_dcVp7rGxU6gqLXaM5MRKH99wVdQw6xHFMjvXZ4GkajM',
  baseUrl: process.env.TERMII_BASE_URL || 'https://api.ng.termii.com',
  senderId: process.env.TERMII_SENDER_ID || 'N-PCM',
  channel: process.env.TERMII_CHANNEL || 'generic'
};

const LIVEKIT = {
  apiKey: process.env.LIVEKIT_API_KEY || 'APIbJ7amVMW3J8j',
  apiSecret: process.env.LIVEKIT_API_SECRET || 'q9fp3v77w0rvB6yOSr7ZFslPIWAgVf4P5fTzfGg408JB'
};

const CLOUDINARY = {
  cloudName: process.env.CLOUDINARY_CLOUD_NAME || 'dinypexvn',
  apiKey: process.env.CLOUDINARY_API_KEY || '',
  apiSecret: process.env.CLOUDINARY_API_SECRET || ''
};

module.exports = {
  _store,
  CORS_HEADERS,
  cors,
  handleOptions,
  validatePhone,
  checkRate,
  generateOTP,
  generatePinId,
  TERMII,
  LIVEKIT,
  CLOUDINARY
};
