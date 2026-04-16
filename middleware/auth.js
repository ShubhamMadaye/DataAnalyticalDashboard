// middleware/auth.js
const jwt = require('jsonwebtoken');
const { pool }  = require('../db/init');

/**
 * requireAuth(roles?)
 * roles = [] means any authenticated user is allowed
 */
function requireAuth(roles = []) {
  return async (req, res, next) => {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer '))
      return res.status(401).json({ error: 'Authentication required' });

    const token = header.slice(7);
    try {
      const payload = jwt.verify(token, process.env.JWT_SECRET);
      const [rows] = await pool.query(
        'SELECT id, name, email, role, is_active FROM users WHERE id = ?',
        [payload.userId]
      );
      const user = rows[0];

      if (!user || user.is_active === 0)
        return res.status(401).json({ error: 'Account not found or deactivated' });

      if (roles.length && !roles.includes(user.role))
        return res.status(403).json({ error: 'Insufficient permissions' });

      req.user = user;
      next();
    } catch {
      return res.status(401).json({ error: 'Invalid or expired token' });
    }
  };
}

async function logAudit(userId, action, resource, details, ip) {
  try {
    await pool.query(
      'INSERT INTO audit_logs (user_id, action, resource, details, ip) VALUES (?,?,?,?,?)',
      [userId, action, resource, JSON.stringify(details), ip]
    );
  } catch { /* non-critical */ }
}

module.exports = { requireAuth, logAudit };

