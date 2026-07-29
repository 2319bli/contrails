const express = require('express');
const bodyParser = require('body-parser');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'accounts.db');

// Ensure the data directory exists.
const dataDir = path.dirname(DB_PATH);
if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
}

const db = new Database(DB_PATH);
db.exec(`
    CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
`);
db.exec(`
    CREATE TABLE IF NOT EXISTS maps (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL,
        public_id TEXT UNIQUE,
        name TEXT NOT NULL,
        data TEXT NOT NULL,
        published INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (owner_id) REFERENCES users(id)
    )
`);
db.exec(`
    CREATE INDEX IF NOT EXISTS idx_maps_published_name ON maps(published, name)
`);
db.exec(`
    CREATE INDEX IF NOT EXISTS idx_maps_published_updated ON maps(published, updated_at)
`);

const sessionSecret = process.env.SESSION_SECRET || 'contrails-secret-change-me';

app.use(bodyParser.json());
app.use(session({
    secret: sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 7 * 24 * 60 * 60 * 1000 } // 1 week
}));

function requireAuth(req, res, next) {
    if (req.session && req.session.userId) {
        return next();
    }
    return res.status(401).json({ error: 'Not logged in' });
}

app.post('/api/register', (req, res) => {
    const { username, password } = req.body || {};
    if (!username || !password) {
        return res.status(400).json({ error: 'Username and password required' });
    }
    if (username.length < 2 || username.length > 32) {
        return res.status(400).json({ error: 'Username must be 2-32 characters' });
    }
    if (password.length < 4) {
        return res.status(400).json({ error: 'Password must be at least 4 characters' });
    }

    const normalized = username.trim().toLowerCase();
    const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(normalized);
    if (existing) {
        return res.status(409).json({ error: 'Username already taken' });
    }

    const hash = bcrypt.hashSync(password, 10);
    const result = db.prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)').run(normalized, hash);
    req.session.userId = result.lastInsertRowid;
    req.session.username = normalized;
    res.json({ success: true, user: { id: result.lastInsertRowid, username: normalized } });
});

app.post('/api/login', (req, res) => {
    const { username, password } = req.body || {};
    if (!username || !password) {
        return res.status(400).json({ error: 'Username and password required' });
    }

    const normalized = username.trim().toLowerCase();
    const user = db.prepare('SELECT id, username, password_hash FROM users WHERE username = ?').get(normalized);
    if (!user || !bcrypt.compareSync(password, user.password_hash)) {
        return res.status(401).json({ error: 'Invalid username or password' });
    }

    req.session.userId = user.id;
    req.session.username = user.username;
    res.json({ success: true, user: { id: user.id, username: user.username } });
});

app.post('/api/logout', (req, res) => {
    req.session.destroy();
    res.json({ success: true });
});

app.get('/api/me', (req, res) => {
    if (req.session && req.session.userId) {
        res.json({ loggedIn: true, user: { id: req.session.userId, username: req.session.username } });
    } else {
        res.json({ loggedIn: false });
    }
});

app.post('/api/maps/save', requireAuth, (req, res) => {
    const { id, name, image, spawns } = req.body || {};
    if (!name || !image || !Array.isArray(spawns)) {
        return res.status(400).json({ error: 'Name, image and spawns required' });
    }
    const data = JSON.stringify({ image, spawns });

    if (id) {
        const map = db.prepare('SELECT id, owner_id FROM maps WHERE id = ?').get(id);
        if (!map) return res.status(404).json({ error: 'Map not found' });
        if (map.owner_id !== req.session.userId) return res.status(403).json({ error: 'Not your map' });
        db.prepare('UPDATE maps SET name = ?, data = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
            .run(name.trim(), data, id);
        return res.json({ success: true, map: { id, name: name.trim(), spawns } });
    }

    const result = db.prepare('INSERT INTO maps (owner_id, name, data) VALUES (?, ?, ?)')
        .run(req.session.userId, name.trim(), data);
    res.json({ success: true, map: { id: result.lastInsertRowid, name: name.trim(), spawns } });
});

app.post('/api/maps/publish', requireAuth, (req, res) => {
    const { id, name, image, spawns } = req.body || {};
    if (!name || !image || !Array.isArray(spawns)) {
        return res.status(400).json({ error: 'Name, image and spawns required' });
    }
    if (spawns.length !== 8) {
        return res.status(400).json({ error: 'Exactly 8 spawn points are required to publish' });
    }

    const user = db.prepare('SELECT username FROM users WHERE id = ?').get(req.session.userId);
    const author = user ? user.username : 'Unknown';
    const data = JSON.stringify({ image, spawns, author });
    let mapId = id;

    if (mapId) {
        const map = db.prepare('SELECT id, owner_id FROM maps WHERE id = ?').get(mapId);
        if (!map) return res.status(404).json({ error: 'Map not found' });
        if (map.owner_id !== req.session.userId) return res.status(403).json({ error: 'Not your map' });
    } else {
        const result = db.prepare('INSERT INTO maps (owner_id, name, data) VALUES (?, ?, ?)')
            .run(req.session.userId, name.trim(), data);
        mapId = result.lastInsertRowid;
    }

    // Public id is the 7-digit zero-padded hex representation of the map row id.
    const publicId = mapId.toString(16).toUpperCase().padStart(7, '0');

    db.prepare('UPDATE maps SET name = ?, data = ?, public_id = ?, published = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
        .run(name.trim(), data, publicId, mapId);
    res.json({ success: true, publicId, author, map: { id: mapId, name: name.trim(), spawns } });
});

app.get('/api/maps/mine', requireAuth, (req, res) => {
    const rows = db.prepare('SELECT id, public_id, name, published, created_at FROM maps WHERE owner_id = ? ORDER BY updated_at DESC')
        .all(req.session.userId);
    res.json({ maps: rows });
});

app.get('/api/maps', (req, res) => {
    const q = (req.query.q || '').trim();
    const field = req.query.field || 'all';
    const sort = req.query.sort || 'updated';
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const offset = (page - 1) * limit;

    const allowedFields = { all: true, name: true, author: true, id: true };
    const safeField = allowedFields[field] ? field : 'all';

    const allowedSorts = { updated: 'm.updated_at DESC', name: 'm.name COLLATE NOCASE ASC', author: 'u.username COLLATE NOCASE ASC' };
    const orderBy = allowedSorts[sort] || allowedSorts.updated;

    let where = 'WHERE m.published = 1';
    const params = [];

    if (q) {
        const term = '%' + q.toLowerCase() + '%';
        if (safeField === 'name') {
            where += ' AND LOWER(m.name) LIKE ?';
            params.push(term);
        } else if (safeField === 'author') {
            where += ' AND LOWER(u.username) LIKE ?';
            params.push(term);
        } else if (safeField === 'id') {
            where += ' AND LOWER(m.public_id) LIKE ?';
            params.push(term);
        } else {
            where += ' AND (LOWER(m.name) LIKE ? OR LOWER(m.public_id) LIKE ? OR LOWER(COALESCE(u.username, \'\')) LIKE ?)';
            params.push(term, term, term);
        }
    }

    const countSql = `SELECT COUNT(*) as total FROM maps m LEFT JOIN users u ON m.owner_id = u.id ${where}`;
    const total = db.prepare(countSql).get(...params).total;

    const listSql = `
        SELECT m.public_id as publicId, m.name, m.updated_at as updatedAt, COALESCE(u.username, 'Unknown') as author
        FROM maps m
        LEFT JOIN users u ON m.owner_id = u.id
        ${where}
        ORDER BY ${orderBy}
        LIMIT ? OFFSET ?
    `;
    const rows = db.prepare(listSql).all(...params, limit, offset);

    res.json({ maps: rows, total, page, limit });
});

app.get('/api/maps/:publicId', (req, res) => {
    const publicId = req.params.publicId.toUpperCase();
    const map = db.prepare(`
        SELECT m.id, m.public_id, m.name, m.data, m.owner_id, m.published, u.username as author
        FROM maps m
        LEFT JOIN users u ON m.owner_id = u.id
        WHERE m.public_id = ?
    `).get(publicId);
    if (!map || !map.published) return res.status(404).json({ error: 'Map not found' });
    const parsed = JSON.parse(map.data);
    res.json({
        publicId: map.public_id,
        name: map.name,
        author: parsed.author || map.author || 'Unknown',
        image: parsed.image,
        spawns: parsed.spawns
    });
});

// Serve the game client as static files.
app.use(express.static(__dirname));

app.listen(PORT, () => {
    console.log('Contrails server running on http://localhost:' + PORT);
});
