/* api/check-phone.js — POST /api/check-phone → check if phone exists in Firestore */
const lib = require('./_lib');

// Firebase Admin SDK check (optional). Falls back gracefully.
let adminDb = null;
try {
  if (process.env.FIREBASE_PROJECT_ID || !globalThis.__FWA_FB__) {
    const admin = require('firebase-admin');
    if (admin.apps.length === 0) {
      admin.initializeApp({
        credential: admin.credential.applicationDefault(),
        projectId: process.env.FIREBASE_PROJECT_ID || 'f-whatsapp-d5ace'
      });
    }
    adminDb = admin.firestore();
    globalThis.__FWA_FB__ = adminDb;
  } else {
    adminDb = globalThis.__FWA_FB__;
  }
} catch (e) {
  console.warn('[check-phone] Firebase admin not available:', e.message);
}

module.exports = async (req, res) => {
  lib.cors(res);
  if (lib.handleOptions(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const { phone } = req.body || {};
    const valid = lib.validatePhone(phone);
    if (!valid) return res.status(400).json({ error: 'Invalid phone' });

    if (!adminDb) return res.status(200).json({ exists: false, demo: true });

    const snap = await adminDb.collection('fwa_users').where('phone', '==', valid).limit(1).get();
    if (snap.empty) return res.status(200).json({ exists: false });
    const doc = snap.docs[0].data();
    return res.status(200).json({ exists: true, username: doc.username });
  } catch (e) {
    console.error('[check-phone]', e);
    return res.status(200).json({ exists: false, error: 'Lookup failed' });
  }
};
