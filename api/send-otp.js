/* api/send-otp.js — POST /api/send-otp → Termii SMS (with demo fallback) */
const lib = require('./_lib');
const fetch = require('node-fetch');

module.exports = async (req, res) => {
  lib.cors(res);
  if (lib.handleOptions(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const { phone } = req.body || {};
    const valid = lib.validatePhone(phone);
    if (!valid) return res.status(400).json({ error: 'Invalid phone number' });

    // rate limit: 5 per minute per phone
    if (!lib.checkRate('otp_' + valid, 5)) {
      return res.status(429).json({ error: 'Too many requests. Wait a minute.' });
    }

    const code = lib.generateOTP();
    const pinId = lib.generatePinId(valid);
    // store code in memory keyed by pinId
    lib._store.otp[pinId] = { code, phone: valid, expires: Date.now() + 5 * 60000 };

    // Try sending via Termii
    let demo = false;
    let demoCode = null;
    try {
      const resp = await fetch(`${lib.TERMII.baseUrl}/sms/otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          api_key: lib.TERMII.apiKey,
          message_type: 'NUMERIC',
          to: valid,
          from: lib.TERMII.senderId,
          channel: lib.TERMII.channel,
          pin_attempts: 3,
          pin_time_to_live: 5,
          pin_length: 6,
          pin_placeholder: '< 123456 >',
          message_text: 'Your F-Whatsapp verification code is < 123456 >. It expires in 5 minutes.',
          pin_type: 'NUMERIC'
        })
      });
      const data = await resp.json();
      if (!resp.ok || data.message === 'Invalid API Key' || data.code === 'error') {
        throw new Error(data.message || 'Termii error');
      }
      // success — store Termii's pinId if returned
      if (data.pinId) lib._store.otp[data.pinId] = lib._store.otp[pinId];
    } catch (e) {
      console.warn('[send-otp] Termii failed, using demo mode:', e.message);
      demo = true;
      demoCode = code;
    }

    return res.status(200).json({
      pinId,
      phone: valid,
      demo,
      demoCode: demo ? code : undefined,
      message: demo ? 'Demo mode — no SMS sent (show code on screen)' : 'OTP sent via SMS'
    });
  } catch (e) {
    console.error('[send-otp]', e);
    return res.status(500).json({ error: 'Failed to send OTP' });
  }
};
