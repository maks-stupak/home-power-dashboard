CREATE TABLE IF NOT EXISTS battery_bridge_control (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  pause_until INTEGER NOT NULL DEFAULT 0,
  last_seen INTEGER,
  bridge_status TEXT
);
INSERT OR IGNORE INTO battery_bridge_control (id) VALUES (1);
