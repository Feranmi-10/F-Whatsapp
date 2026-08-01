/* api/upload.js — POST /api/upload → Cloudinary signed upload (server-side).
   Fixes the broken unsigned-preset issue.
   Accepts JSON { file: <base64 data URL>, folder, resourceType }
   Returns { url, publicId }
*/
const lib = require('./_lib');

let cloudinary = null;
try {
  cloudinary = require('cloudinary').v2;
  if (lib.CLOUDINARY.apiKey && lib.CLOUDINARY.apiSecret) {
    cloudinary.config({
      cloud_name: lib.CLOUDINARY.cloudName,
      api_key: lib.CLOUDINARY.apiKey,
      api_secret: lib.CLOUDINARY.apiSecret,
      secure: true
    });
  } else {
    cloudinary = null; // not configured
  }
} catch (e) {
  console.warn('[upload] cloudinary package not available:', e.message);
}

module.exports = async (req, res) => {
  lib.cors(res);
  if (lib.handleOptions(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const { file, folder = 'whatsapp_clone', resourceType = 'image' } = req.body || {};
    if (!file) return res.status(400).json({ error: 'No file provided' });
    if (!cloudinary) {
      return res.status(200).json({
        error: 'Cloudinary not configured. Set CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET in Vercel env vars.',
        demo: true
      });
    }

    const result = await cloudinary.uploader.upload(file, {
      folder,
      resource_type: resourceType === 'auto' ? 'auto' : resourceType
    });

    return res.status(200).json({ url: result.secure_url, publicId: result.public_id });
  } catch (e) {
    console.error('[upload]', e.message);
    return res.status(500).json({ error: 'Upload failed: ' + e.message });
  }
};
