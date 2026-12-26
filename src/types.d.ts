export type PlugState = 0 | 1 | null;

export interface Sample {
  ts: number;
  state: PlugState;
}

export interface Interval {
  from: number;
  to: number;
}

export interface BatteryDiagnostics {
  cycles?: number;
  temperatureC?: number;
  balanceMask?: number;
  mosMask?: number;
  protectionMask?: number;
  heating?: boolean;
}

export interface BatteryTelemetry {
  diagnostics?: BatteryDiagnostics;
  version: 1;
  chargePercent: number;
  voltageVolts: number;
  currentAmps: number;
  remainingAh: number;
  sampleAgeMs: number;
  cellVolts: number[];
}

export interface BatteryReading {
  cellVolts: number[];
  diagnostics: BatteryDiagnostics | null;
  minSpreadMv: number;
  maxSpreadMv: number;
  measuredAt: number;
  remainingAh: number;
  chargePercent: number;
  voltageVolts: number;
  currentAmps: number;
}

export type BatteryTrendSample = Pick<
  BatteryReading,
  "measuredAt" | "chargePercent" | "currentAmps" | "remainingAh"
>;

export interface Store {
  recordBatterySample(
    sample: BatteryTelemetry,
    receivedAt: number,
  ): Promise<number | null>;
  batteryTrendSince(
    from: number,
    before: number,
  ): Promise<BatteryTrendSample[]>;
  bridgeLastSeen(): Promise<number | null>;
  latestBatteryCurrents(
    since: number,
  ): Promise<{ currentAmps: number; measuredAt: number }[]>;
  latestBatterySample(): Promise<BatteryReading | null>;
  latest(): Promise<Sample | null>;
  latestKnownBefore(timestamp: number): Promise<Sample | null>;
  samplesBetween(start: number, end: number): Promise<Sample[]>;
  samplesBefore(before: number, limit: number): Promise<Sample[]>;
  claimHeatingRead(
    previous: string | undefined,
    next: string,
  ): Promise<boolean>;
  claimHeating(until: number, now: number): Promise<boolean>;
  releaseHeating(until: number): Promise<void>;
  setting(name: string): Promise<string | undefined>;
  putSetting(name: string, value: string): Promise<unknown>;
  claimDashboardRefresh(now: number): Promise<boolean>;
  claimLivePowerRefresh(now: number): Promise<boolean>;
  linkGroup(chatId: string): Promise<boolean>;
  claimDtekUpdate(updateId: number, now: number): Promise<boolean>;
  recordSample(
    timestamp: number,
    state: PlugState,
    notice: string | null,
    chatId: string,
  ): Promise<unknown>;
  savePlugLink(
    previous: string | undefined,
    next: string,
    timestamp: number,
    message: string | null,
    chatId: string,
  ): Promise<unknown>;
  queueReport(
    date: string,
    timestamp: number,
    message: string,
    chatId: string,
  ): Promise<unknown>;
  pendingMessages(
    chatId: string,
    includeLegacy: boolean,
  ): Promise<{ id: string; message: string }[]>;
  markDelivered(id: string): Promise<unknown>;
}

export interface Env {
  CLIMATE_SENSORS?: string;
  TUYA_HEATING_EVENTS?: string;
  CLIMATE_INGEST_TOKEN?: string;
  HEATING_POLL_SECONDS?: string;
  KINDLE_TOKEN_SHA256?: string;
  ALERTS_IN_UA_TOKEN?: string;
  DB: D1Database;
  BATTERY_DB?: D1Database;
  TUYA_CLIENT_ID: string;
  TUYA_CLIENT_SECRET: string;
  TUYA_DEVICE_ID: string;
  TELEGRAM_CHAT_ID: string;
  TELEGRAM_TOKEN: string;
  TELEGRAM_WEBHOOK_SECRET: string;
  DTEK_GITHUB_REPOSITORY?: string;
  DTEK_GITHUB_TOKEN?: string;
  DTEK_RESULT_SECRET?: string;
  BLUETTI_READER_URL?: string;
  BLUETTI_READER_TOKEN?: string;
  TAPO_GRID_SOURCE_ENABLED?: string;
  BLUETTI_CONTROL_ENABLED?: string;
  BLUETTI_AUTO_CUTOFF?: string;
  DTEK_SCHEDULE_GROUP?: string;
  PWA_ACCESS_KEY?: string;
  BMS_INGEST_TOKEN?: string;
  PUSH_PUBLIC_KEY?: string;
  PUSH_PRIVATE_KEY?: string;
  PUSH_SUBJECT?: string;
}
