/* api/health.js — GET /api/health → health check */
module.exports = (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') { res.status(200).end(); return; }
  res.status(200).json({
    status: 'ok',
    service: 'F-Whatsapp API',
    timestamp: new Date().toISOString(),
    uptime: process.uptime ? Math.floor(process.uptime()) : null
  });
};
