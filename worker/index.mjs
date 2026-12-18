import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';

const sessionCookie = '__Host-contrails_session';
const sessionLifetime = 7 * 24 * 60 * 60;
const cookieSettings = 'Path=/; HttpOnly; Secure; SameSite=Lax';
const maxMapBytes = 1024 * 1024;
const pngPrefix = 'data:image/png;base64,';

function json(value, status = 200, headers = {}) {
    return Response.json(value, {
        status,
        headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
    });
}

class RequestError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

async function readJson(request, maxBodyBytes) {
    if (request.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/json') {
        throw new RequestError(415, 'Expected JSON');
    }
    let bytes = 0;
    let body = '';
    const decoder = new TextDecoder();
    for await (const chunk of request.body ?? []) {
        bytes += chunk.byteLength;
        if (bytes > maxBodyBytes) throw new RequestError(413, 'Request is too large');
        body += decoder.decode(chunk, { stream: true });
    }
    try {
        return JSON.parse(body + decoder.decode()) ?? {};
    } catch {
        throw new RequestError(400, 'Invalid JSON');
    }
}

function passwordKey(password, salt) {
    return new Promise((resolve, reject) => {
        scrypt(password, salt, 32, { N: 16384, r: 8, p: 5, maxmem: 32 * 1024 * 1024 },
            (error, key) => error ? reject(error) : resolve(key));
    });
}

function tokenHash(token) {
    return createHash('sha256').update(token).digest('hex');
}

function sessionToken(request) {
    const authorization = request.headers.get('Authorization');
    if (authorization) return /^Bearer ([a-f0-9]{64})$/.exec(authorization)?.[1] ?? null;
    const cookie = (request.headers.get('Cookie') ?? '').split(';')
        .map(part => part.trim()).find(part => part.startsWith(sessionCookie + '='));
    const token = cookie?.slice(sessionCookie.length + 1);
    return /^[a-f0-9]{64}$/.test(token ?? '') ? token : null;
}

async function currentUser(db, token) {
    if (!token) return null;
    return db.prepare(
        'SELECT u.id, u.username FROM sessions s JOIN users u ON u.id = s.user_id ' +
        'WHERE s.token_hash = ? AND s.expires_at > ?'
    ).bind(tokenHash(token), Date.now()).first();
}

async function signIn(db, user, previousToken, crossOrigin) {
    const token = randomBytes(32).toString('hex');
    const now = Date.now();
    const statements = [
        db.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now),
        db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
            .bind(tokenHash(token), user.id, now + sessionLifetime * 1000),
    ];
    if (previousToken) {
        statements.push(db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash(previousToken)));
    }
    await db.batch(statements);
    if (crossOrigin) return json({ success: true, user, token });
    return json({ success: true, user }, 200, {
        'Set-Cookie': `${sessionCookie}=${token}; Max-Age=${sessionLifetime}; ${cookieSettings}`,
    });
}

async function limitAuth(db, request, username) {
    const now = Date.now();
    const end = now + 10 * 60 * 1000;
    const increment = `
        INSERT INTO auth_attempts (bucket, attempts, expires_at) VALUES (?, 1, ?)
        ON CONFLICT(bucket) DO UPDATE SET attempts = attempts + 1
        RETURNING attempts`;
    const client = request.headers.get('CF-Connecting-IP');
    const counts = await db.batch([
        db.prepare('DELETE FROM auth_attempts WHERE expires_at <= ?').bind(now),
        db.prepare(increment).bind('user:' + username, end),
        db.prepare(increment).bind('ip:' + (client ?? 'unknown'), end),
    ]);
    if (counts[1].results[0].attempts > 12 || (client && counts[2].results[0].attempts > 30)) {
        throw new RequestError(429, 'Too many attempts. Try again in a few minutes.');
    }
}

async function authenticate(db, request, register, crossOrigin) {
    const { username, password } = await readJson(request, 4 * 1024);
    const name = typeof username === 'string' ? username.trim().toLowerCase() : '';
    if (name.length < 2 || name.length > 32) throw new RequestError(400, 'Username must be 2–32 characters');
    if (typeof password !== 'string' || !password || password.length > 256) {
        throw new RequestError(400, 'Enter a password of up to 256 characters');
    }
    if (register && password.length < 8) throw new RequestError(400, 'Password must be at least 8 characters');
    await limitAuth(db, request, name);

    if (register) {
        const salt = randomBytes(16);
        const key = await passwordKey(password, salt);
        const hash = salt.toString('hex') + ':' + key.toString('hex');
        const user = await db.prepare(
            'INSERT INTO users (username, password_hash) VALUES (?, ?) ' +
            'ON CONFLICT(username) DO NOTHING RETURNING id, username'
        ).bind(name, hash).first();
        if (!user) throw new RequestError(409, 'Username already taken');
        return signIn(db, user, sessionToken(request), crossOrigin);
    }

    const account = await db.prepare(
        'SELECT id, username, password_hash FROM users WHERE username = ?'
    ).bind(name).first();
    const [salt, key] = account?.password_hash.split(':') ?? ['0'.repeat(32), '0'.repeat(64)];
    const candidate = await passwordKey(password, Buffer.from(salt, 'hex'));
    if (!timingSafeEqual(candidate, Buffer.from(key, 'hex')) || !account) {
        throw new RequestError(401, 'Invalid username or password');
    }
    return signIn(db, { id: account.id, username: account.username }, sessionToken(request), crossOrigin);
}

async function saveMap(db, request, user, publish) {
    const { id, name, image, spawns } = await readJson(request, maxMapBytes);
    const title = typeof name === 'string' ? name.trim() : '';
    if (!title || title.length > 120) throw new RequestError(400, 'Map name must be 1–120 characters');
    if (typeof image !== 'string' || !/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(image)) {
        throw new RequestError(400, 'A PNG map image is required');
    }
    const header = Buffer.from(image.slice(pngPrefix.length, pngPrefix.length + 32), 'base64');
    if (header.length !== 24 || header.toString('ascii', 12, 16) !== 'IHDR' ||
        header.readUInt32BE(16) !== 1000 || header.readUInt32BE(20) !== 720) {
        throw new RequestError(400, 'The map image must be 1000 by 720 pixels');
    }
    if (!Array.isArray(spawns) || spawns.length > 8 || spawns.some(point =>
        !point || !Number.isFinite(point.cx) || !Number.isFinite(point.cy) || !Number.isFinite(point.angle ?? 0) ||
        point.cx < 0 || point.cx >= 1000 || point.cy < 0 || point.cy >= 720)) {
        throw new RequestError(400, 'Invalid spawn points');
    }
    if (publish && spawns.length !== 8) throw new RequestError(400, 'Exactly 8 spawn points are required to publish');
    if (id != null && (!Number.isSafeInteger(id) || id < 1)) throw new RequestError(400, 'Invalid map ID');

    const data = JSON.stringify({ image, spawns });
    let row;
    if (id == null && publish) {
        const results = await db.batch([
            db.prepare('INSERT INTO maps (owner_id, name, data) VALUES (?, ?, ?)').bind(user.id, title, data),
            db.prepare(`UPDATE maps SET public_id = printf('%07X', id), published = 1
                WHERE id = last_insert_rowid() RETURNING id, public_id`),
        ]);
        row = results[1].results[0];
    } else if (id == null) {
        row = await db.prepare(
            'INSERT INTO maps (owner_id, name, data) VALUES (?, ?, ?) RETURNING id, public_id'
        ).bind(user.id, title, data).first();
    } else {
        const publishChanges = publish ? ", public_id = printf('%07X', id), published = 1" : '';
        row = await db.prepare(`
            UPDATE maps SET name = ?, data = ?, updated_at = CURRENT_TIMESTAMP${publishChanges}
            WHERE id = ? AND owner_id = ? RETURNING id, public_id
        `).bind(title, data, id, user.id).first();
        if (!row) throw new RequestError(404, 'Map not found');
    }
    return json({
        success: true,
        ...(publish ? { publicId: row.public_id, author: user.username } : {}),
        map: { id: row.id, name: title, spawns },
    });
}

const mapAuthor = 'COALESCE(m.legacy_author, u.username)';

async function listMaps(db, params) {
    const columns = new Map([['name', 'm.name'], ['author', mapAuthor], ['id', 'm.public_id']]);
    const orders = new Map([
        ['name', 'm.name COLLATE NOCASE ASC'],
        ['author', `${mapAuthor} COLLATE NOCASE ASC`],
    ]);
    const column = columns.get(params.get('field'));
    const order = orders.get(params.get('sort')) ?? 'm.updated_at DESC';
    const query = (params.get('q') ?? '').trim().slice(0, 120).toLowerCase();
    const page = Math.min(100000, Math.max(1, Number.parseInt(params.get('page'), 10) || 1));
    const limit = Math.min(50, Math.max(1, Number.parseInt(params.get('limit'), 10) || 20));
    const from = 'FROM maps m JOIN users u ON u.id = m.owner_id WHERE m.published = 1';
    const fields = column ? [column] : [...columns.values()];
    const where = query ? ' AND (' + fields.map(field => `instr(LOWER(${field}), ?) > 0`).join(' OR ') + ')' : '';
    const values = query ? fields.map(() => query) : [];
    const [count, list] = await db.batch([
        db.prepare(`SELECT COUNT(*) AS total ${from}${where}`).bind(...values),
        db.prepare(`SELECT m.public_id AS publicId, m.name, m.updated_at AS updatedAt, ${mapAuthor} AS author
            ${from}${where} ORDER BY ${order}, m.id DESC LIMIT ? OFFSET ?`)
            .bind(...values, limit, (page - 1) * limit),
    ]);
    return json({ maps: list.results, total: count.results[0].total, page, limit });
}

async function mapDetail(db, sql, ...params) {
    const row = await db.prepare(`
        SELECT m.id, m.public_id AS publicId, m.name, m.data, ${mapAuthor} AS author
        FROM maps m JOIN users u ON u.id = m.owner_id WHERE ${sql}`
    ).bind(...params).first();
    if (!row) throw new RequestError(404, 'Map not found');
    const { data, ...map } = row;
    const { image, spawns } = JSON.parse(data);
    return json({ ...map, image, spawns });
}

async function api(request, url, db, crossOrigin) {
    const path = url.pathname;
    const method = request.method;
    if (method === 'POST') {
        const origin = request.headers.get('Origin');
        if (!crossOrigin && ((origin && origin !== url.origin) ||
            request.headers.get('Sec-Fetch-Site') === 'cross-site')) {
            throw new RequestError(403, 'Use the game website to make this request');
        }
        if (path === '/api/register' || path === '/api/login') {
            return authenticate(db, request, path === '/api/register', crossOrigin);
        }
        if (path === '/api/logout') {
            const token = sessionToken(request);
            if (token) await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash(token)).run();
            return json({ success: true }, 200, crossOrigin ? {} : {
                'Set-Cookie': `${sessionCookie}=; Max-Age=0; ${cookieSettings}`,
            });
        }
    }
    if (method === 'GET' && path === '/api/maps') return listMaps(db, url.searchParams);
    const publicMap = /^\/api\/maps\/([0-9a-f]{7,})$/i.exec(path);
    if (method === 'GET' && publicMap) {
        return mapDetail(db, 'm.public_id = ? AND m.published = 1', publicMap[1].toUpperCase());
    }

    const user = await currentUser(db, sessionToken(request));
    if (method === 'GET' && path === '/api/me') return json(user ? { loggedIn: true, user } : { loggedIn: false });
    const ownMap = /^\/api\/maps\/mine\/([1-9][0-9]*)$/.exec(path);
    if (method === 'GET' && (path === '/api/maps/mine' || ownMap)) {
        if (!user) throw new RequestError(401, 'Not logged in');
        if (ownMap) return mapDetail(db, 'm.id = ? AND m.owner_id = ?', ownMap[1], user.id);
        const result = await db.prepare(
            'SELECT id, public_id, name, published, created_at FROM maps WHERE owner_id = ? ORDER BY updated_at DESC, id DESC'
        ).bind(user.id).all();
        return json({ maps: result.results });
    }
    if (method === 'POST' && (path === '/api/maps/save' || path === '/api/maps/publish')) {
        if (!user) throw new RequestError(401, 'Not logged in');
        return saveMap(db, request, user, path === '/api/maps/publish');
    }
    throw new RequestError(404, 'Page not found');
}

export default {
    async fetch(request, env) {
        const url = new URL(request.url);
        if (!url.pathname.startsWith('/api/')) {
            return new Response('Page not found', { status: 404 });
        }
        const origin = request.headers.get('Origin');
        const crossOrigin = !!origin && origin === env.PAGES_ORIGIN && origin !== url.origin;
        if (origin && origin !== url.origin && !crossOrigin) {
            return json({ error: 'Use the Contrails website to make this request' }, 403, { Vary: 'Origin' });
        }
        if (request.method === 'OPTIONS') {
            if (!crossOrigin) return json({ error: 'Origin not allowed' }, 403, { Vary: 'Origin' });
            return new Response(null, { status: 204, headers: {
                Vary: 'Origin, Access-Control-Request-Method, Access-Control-Request-Headers',
                'Access-Control-Allow-Origin': origin,
                'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
                'Access-Control-Allow-Headers': 'Content-Type, Authorization',
                'Access-Control-Max-Age': '600',
            } });
        }
        let response;
        try {
            response = await api(request, url, env.DB, crossOrigin);
        } catch (error) {
            if (error instanceof RequestError) {
                response = json({ error: error.message }, error.status);
            } else {
                console.error('Contrails API request failed', error);
                response = json({ error: 'Something went wrong. Please try again.' }, 500);
            }
        }
        response.headers.set('Vary', 'Origin');
        if (crossOrigin) response.headers.set('Access-Control-Allow-Origin', origin);
        return response;
    },
};
