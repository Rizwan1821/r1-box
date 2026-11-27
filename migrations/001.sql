PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS bays (number INTEGER PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)));
CREATE TABLE IF NOT EXISTS handovers (
 id INTEGER PRIMARY KEY, courier TEXT NOT NULL, resident TEXT NOT NULL, reference TEXT NOT NULL,
 bay INTEGER NOT NULL REFERENCES bays(number), status TEXT NOT NULL CHECK(status IN ('reserved','ready','collected','expired')),
 arrived INTEGER NOT NULL, deposited INTEGER, collected INTEGER, pass_hash TEXT UNIQUE, expires INTEGER,
 dispute TEXT, dispute_closed INTEGER, UNIQUE(courier,reference)
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_bay ON handovers(bay) WHERE status IN ('reserved','ready');
CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, handover INTEGER NOT NULL REFERENCES handovers(id), at INTEGER NOT NULL, kind TEXT NOT NULL, actor TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS events_by_order ON events(handover,id);
INSERT OR IGNORE INTO bays(number) VALUES (1),(2),(3),(4);
PRAGMA user_version=1;
