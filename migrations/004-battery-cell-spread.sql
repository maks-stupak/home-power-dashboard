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
