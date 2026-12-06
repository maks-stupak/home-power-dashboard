CREATE TABLE IF NOT EXISTS battery_samples (
  id INTEGER PRIMARY KEY,
  received_at INTEGER NOT NULL,
  measured_at INTEGER NOT NULL,
  charge_percent REAL NOT NULL,
  voltage_volts REAL NOT NULL,
  current_amps REAL NOT NULL,
  remaining_ah REAL NOT NULL,
  cell_volts TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS battery_samples_received_at
  ON battery_samples (received_at DESC, id DESC);
