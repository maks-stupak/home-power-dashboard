CREATE TABLE IF NOT EXISTS samples (
  ts INTEGER PRIMARY KEY,
  state INTEGER CHECK (state IN (0, 1) OR state IS NULL)
);

CREATE TABLE IF NOT EXISTS settings (
  name TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS outbox (
  id TEXT PRIMARY KEY,
  ts INTEGER NOT NULL,
  message TEXT NOT NULL,
  chat_id TEXT
);

CREATE TABLE IF NOT EXISTS battery_samples (
  id INTEGER PRIMARY KEY,
  received_at INTEGER NOT NULL,
  measured_at INTEGER NOT NULL,
  charge_percent REAL NOT NULL,
  voltage_volts REAL NOT NULL,
  current_amps REAL NOT NULL,
  remaining_ah REAL NOT NULL,
  cell_volts TEXT NOT NULL,
  diagnostics TEXT
);

CREATE INDEX IF NOT EXISTS battery_samples_received_at
  ON battery_samples (received_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS battery_samples_cell_spread
  ON battery_samples (CAST(ROUND(1000 * (
  MAX(cell_volts ->> 0, cell_volts ->> 1, cell_volts ->> 2, cell_volts ->> 3)
  - MIN(cell_volts ->> 0, cell_volts ->> 1, cell_volts ->> 2, cell_volts ->> 3)
)) AS INTEGER));

CREATE VIEW IF NOT EXISTS battery_cell_spreads AS
  SELECT CAST(ROUND(1000 * (
  MAX(cell_volts ->> 0, cell_volts ->> 1, cell_volts ->> 2, cell_volts ->> 3)
  - MIN(cell_volts ->> 0, cell_volts ->> 1, cell_volts ->> 2, cell_volts ->> 3)
)) AS INTEGER) AS spread_mv FROM battery_samples;

CREATE TABLE IF NOT EXISTS battery_push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  subscription TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS battery_bridge_control (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  pause_until INTEGER NOT NULL DEFAULT 0,
  last_seen INTEGER,
  bridge_status TEXT
);
INSERT OR IGNORE INTO battery_bridge_control (id) VALUES (1);
