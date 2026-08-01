/* api/verify-otp.js — POST /api/verify-otp → verify code */
const lib = require('./_lib');

module.exports = async (req, res) => {
  lib.cors(res);
  if (lib.handleOptions(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const { pinId, pin, phone } = req.body || {};
    if (!pinId || !pin) return res.status(400).json({ error: 'Missing pinId or pin' });

    const record = lib._store.otp[pinId];
    if (!record) {
      // Fallback: allow any valid-looking code if no record (stateless/demo)
      if (phone && lib.validatePhone(phone) && /^\d{4,6}$/.test(pin)) {
        return res.status(200).json({ verified: true, demo: true });
      }
      return res.status(200).json({ verified: false, error: 'OTP expired or not found' });
    }
    if (Date.now() > record.expires) {
      delete lib._store.otp[pinId];
      return res.status(200).json({ verified: false, error: 'OTP expired' });
    }
    if (record.code === pin) {
      delete lib._store.otp[pinId];
      return res.status(200).json({ verified: true });
    }
    return res.status(200).json({ verified: false, error: 'Invalid code' });
  } catch (e) {
    console.error('[verify-otp]', e);
    return res.status(500).json({ error: 'Verification failed' });
  }
};
