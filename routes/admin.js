// routes/admin.js
const router = require('express').Router();
const { pool } = require('../db/init');
const { requireAuth } = require('../middleware/auth');

const adminOnly = requireAuth(['admin']);

// GET /api/admin/users
router.get('/users', adminOnly, async (req, res) => {
  try {
    const [users] = await pool.query(
      'SELECT id, name, email, role, is_active, created_at, last_login FROM users ORDER BY created_at DESC'
    );
    res.json(users);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/admin/users/:id
router.patch('/users/:id', adminOnly, async (req, res) => {
  const { role, is_active } = req.body;
  const allowed = ['admin','analyst','viewer'];
  if (role && !allowed.includes(role))
    return res.status(400).json({ error: 'Invalid role' });

  try {
    const [rows] = await pool.query('SELECT id FROM users WHERE id = ?', [req.params.id]);
    if (rows.length === 0) return res.status(404).json({ error: 'User not found' });
    if (req.params.id === req.user.id)
      return res.status(400).json({ error: 'You cannot modify your own role/status' });

    if (role !== undefined)
      await pool.query('UPDATE users SET role = ? WHERE id = ?', [role, req.params.id]);
    if (is_active !== undefined)
      await pool.query('UPDATE users SET is_active = ? WHERE id = ?', [is_active ? 1 : 0, req.params.id]);

    res.json({ message: 'User updated' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/admin/users/:id
router.delete('/users/:id', adminOnly, async (req, res) => {
  if (req.params.id === req.user.id)
    return res.status(400).json({ error: 'Cannot delete your own account' });
  
  try {
    await pool.query('DELETE FROM users WHERE id = ?', [req.params.id]);
    res.json({ message: 'User deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/admin/audit
router.get('/audit', adminOnly, async (req, res) => {
  try {
    const [logs] = await pool.query(
      `SELECT a.*, u.name as user_name, u.email as user_email
       FROM audit_logs a LEFT JOIN users u ON a.user_id = u.id
       ORDER BY a.created_at DESC LIMIT 200`
    );
    res.json(logs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/admin/stats
router.get('/stats', adminOnly, async (req, res) => {
  try {
    const [users]    = await pool.query('SELECT COUNT(*) as c FROM users');
    const [datasets] = await pool.query('SELECT COUNT(*) as c FROM datasets');
    const [alerts]   = await pool.query('SELECT COUNT(*) as c FROM alerts');
    const [roles]    = await pool.query('SELECT role, COUNT(*) as c FROM users GROUP BY role');
    
    res.json({ 
      totalUsers: users[0].c, 
      totalDatasets: datasets[0].c, 
      totalAlerts: alerts[0].c, 
      roles 
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
