CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX sessions_expires ON sessions(expires_at);
--> statement-breakpoint
CREATE TABLE auth_attempts (
    bucket TEXT PRIMARY KEY,
    attempts INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX auth_attempts_expires ON auth_attempts(expires_at);
--> statement-breakpoint
CREATE TABLE maps (
    id INTEGER PRIMARY KEY,
    owner_id INTEGER NOT NULL REFERENCES users(id),
    public_id TEXT UNIQUE,
    name TEXT NOT NULL,
    data TEXT NOT NULL,
    published INTEGER NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
--> statement-breakpoint
CREATE INDEX maps_by_owner ON maps(owner_id, updated_at);
--> statement-breakpoint
CREATE INDEX maps_published_updated ON maps(updated_at) WHERE published = 1;
