// db/init.js — MySQL via mysql2/promise
const mysql = require('mysql2/promise');
const bcrypt  = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const path    = require('path');
const fs      = require('fs');

fs.mkdirSync(path.join(__dirname, '..', 'uploads', 'processed'), { recursive: true });

// Create a connection pool
const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: process.env.DB_PORT || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'datalens',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

async function initDB() {
  try {
    // Note: If the database 'datalens' doesn't exist, the pool will fail to connect.
    // In production, ensure the database is created prior to running the app.
    console.log('Connecting to MySQL Database...');
    const connection = await pool.getConnection();
    
    await connection.query(`
      CREATE TABLE IF NOT EXISTS users (
        id          VARCHAR(36) PRIMARY KEY,
        name        VARCHAR(255) NOT NULL,
        email       VARCHAR(255) UNIQUE NOT NULL,
        password    VARCHAR(255) NOT NULL,
        role        ENUM('admin','analyst','viewer') NOT NULL DEFAULT 'analyst',
        is_active   TINYINT(1) NOT NULL DEFAULT 1,
        created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        last_login  TIMESTAMP NULL DEFAULT NULL
      );
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS datasets (
        id             VARCHAR(36) PRIMARY KEY,
        user_id        VARCHAR(36) NOT NULL,
        original_name  VARCHAR(255) NOT NULL,
        file_path      VARCHAR(512) NOT NULL DEFAULT '',
        processed_path VARCHAR(512) DEFAULT '',
        \`rows\`           INT DEFAULT 0,
        \`cols\`           INT DEFAULT 0,
        columns_info   JSON DEFAULT NULL,
        created_at     TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        last_accessed  TIMESTAMP NULL DEFAULT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS alerts (
        id         INT AUTO_INCREMENT PRIMARY KEY,
        user_id    VARCHAR(36) NOT NULL,
        dataset_id VARCHAR(36),
        severity   ENUM('info','warning','critical') NOT NULL,
        title      VARCHAR(255) NOT NULL,
        message    TEXT NOT NULL,
        is_read    TINYINT(1) NOT NULL DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS audit_logs (
        id         INT AUTO_INCREMENT PRIMARY KEY,
        user_id    VARCHAR(36),
        action     VARCHAR(100) NOT NULL,
        resource   VARCHAR(255),
        details    JSON,
        ip         VARCHAR(45),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // Seed admin
    const email    = process.env.ADMIN_EMAIL    || 'admin@datalens.com';
    const password = process.env.ADMIN_PASSWORD || 'Admin@123';
    const [rows]   = await connection.query('SELECT id FROM users WHERE email = ?', [email]);
    
    if (rows.length === 0) {
      const hash = await bcrypt.hash(password, 12);
      await connection.query(
        'INSERT INTO users (id, name, email, password, role) VALUES (?,?,?,?,?)',
        [uuidv4(), 'Admin', email, hash, 'admin']
      );
      console.log(`✅  Admin seeded → ${email} / ${password}`);
    }
    
    connection.release();
    console.log('✅  MySQL Init Complete');
  } catch (error) {
    console.error('❌  MySQL Init Error:', error.message);
    process.exit(1); // Exit if DB connection fails
  }
}

module.exports = { pool, initDB };

