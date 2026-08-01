/* api/push.js — Send an FCM push notification to a user (by uid).
   FREE on Spark: FCM is free; uses the Firebase service-account key (env var).
   Requires Vercel env var FIREBASE_SERVICE_ACCOUNT = the service-account JSON.
*/
const lib = require('./_lib');

let adminDb = null, messaging = null;
try {
  const admin = require('firebase-admin');
  if (admin.apps.length === 0) {
    let sa = null;
    try { sa = process.env.FIREBASE_SERVICE_ACCOUNT ? JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT) : null; } catch (e) {}
    admin.initializeApp({
      credential: sa ? admin.credential.cert(sa) : admin.credential.applicationDefault(),
      projectId: process.env.FIREBASE_PROJECT_ID || 'f-whatsapp-d5ace'
    });
  }
  adminDb = admin.firestore();
  messaging = admin.messaging();
} catch (e) {
  console.warn('[push] firebase-admin not available:', e.message);
}

module.exports = async (req, res) => {
  lib.cors(res);
  if (lib.handleOptions(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const { recipientUid, title, body, data } = req.body || {};
    if (!recipientUid) return res.status(400).json({ error: 'Missing recipientUid' });
    if (!messaging || !adminDb) return res.status(200).json({ sent: false, reason: 'messaging not configured (add FIREBASE_SERVICE_ACCOUNT env var)' });

    // Look up the recipient's FCM device token
    const doc = await adminDb.collection('fwa_users').doc(recipientUid).get();
    const token = doc.exists ? (doc.data().fcmToken) : null;
    if (!token) return res.status(200).json({ sent: false, reason: 'recipient has no device token (app not installed / notifications off)' });

    // Send the push
    await messaging.send({
      token,
      notification: { title: title || 'F-Whatsapp', body: body || '' },
      data: data || {},
      android: { priority: 'high' }
    });

    return res.status(200).json({ sent: true });
  } catch (e) {
    console.error('[push]', e.message);
    return res.status(200).json({ sent: false, error: e.message });
  }
};
