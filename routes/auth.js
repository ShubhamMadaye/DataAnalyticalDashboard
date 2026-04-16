// routes/auth.js
const router   = require('express').Router();
const bcrypt   = require('bcryptjs');
const jwt      = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const { pool } = require('../db/init');
const { requireAuth, logAudit } = require('../middleware/auth');

// POST /api/auth/register
router.post('/register', async (req, res) => {
  const { name, email, password, role } = req.body;
  if (!name?.trim() || !email?.trim() || !password)
    return res.status(400).json({ error: 'name, email and password are required' });
  if (password.length < 6)
    return res.status(400).json({ error: 'Password must be at least 6 characters' });

  const allowed = ['analyst', 'viewer'];
  const userRole = allowed.includes(role) ? role : 'analyst';

  try {
    const [existing] = await pool.query('SELECT id FROM users WHERE email = ?', [email.toLowerCase().trim()]);
    if (existing.length > 0) return res.status(409).json({ error: 'Email already registered' });

    const id   = uuidv4();
    const hash = await bcrypt.hash(password, 12);
    await pool.query(
      'INSERT INTO users (id, name, email, password, role) VALUES (?,?,?,?,?)',
      [id, name.trim(), email.toLowerCase().trim(), hash, userRole]
    );

    await logAudit(id, 'register', 'users', { email }, req.ip);
    res.status(201).json({ message: 'Account created successfully' });
  } catch (err) {
    res.status(500).json({ error: 'Registration failed: ' + err.message });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password)
    return res.status(400).json({ error: 'Email and password are required' });

  try {
    const [rows] = await pool.query('SELECT * FROM users WHERE email = ?', [email.toLowerCase().trim()]);
    const user = rows[0];
    
    if (!user || !(await bcrypt.compare(password, user.password)))
      return res.status(401).json({ error: 'Invalid email or password' });
    if (user.is_active === 0)
      return res.status(403).json({ error: 'Account is deactivated. Contact admin.' });

    const token = jwt.sign({ userId: user.id }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '24h' });
    await pool.query('UPDATE users SET last_login = CURRENT_TIMESTAMP WHERE id = ?', [user.id]);
    await logAudit(user.id, 'login', 'auth', { email }, req.ip);

    res.json({
      token,
      user: { id: user.id, name: user.name, email: user.email, role: user.role }
    });
  } catch (err) {
    res.status(500).json({ error: 'Login failed: ' + err.message });
  }
});

// GET /api/auth/me
router.get('/me', requireAuth(), (req, res) => {
  res.json({ id: req.user.id, name: req.user.name, email: req.user.email, role: req.user.role });
});

// POST /api/auth/logout (client just discards token, but we log it)
router.post('/logout', requireAuth(), async (req, res) => {
  await logAudit(req.user.id, 'logout', 'auth', {}, req.ip);
  res.json({ message: 'Logged out' });
});

module.exports = router;
