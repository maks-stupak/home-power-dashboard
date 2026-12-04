export type PlugState = 0 | 1 | null;

export interface Sample {
  ts: number;
  state: PlugState;
}

export interface Interval {
  from: number;
  to: number;
}

export interface Store {
  latest(): Promise<Sample | null>;
  latestBefore(timestamp: number): Promise<Sample | null>;
  offlineSince(timestamp: number, maxGap: number): Promise<number | null>;
  samplesBetween(start: number, end: number): Promise<Sample[]>;
  samplesBefore(before: number, limit: number): Promise<Sample[]>;
  setting(name: string): Promise<string | undefined>;
  putSetting(name: string, value: string): Promise<unknown>;
  claimDashboardRefresh(now: number): Promise<boolean>;
  linkGroup(chatId: string): Promise<boolean>;
  claimDtekUpdate(updateId: number, now: number): Promise<boolean>;
  recordSample(
    timestamp: number,
    state: PlugState,
    notice: string | null,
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
  DB: D1Database;
  TUYA_CLIENT_ID: string;
  TUYA_CLIENT_SECRET: string;
  TUYA_DEVICE_ID: string;
  TELEGRAM_CHAT_ID: string;
  TELEGRAM_TOKEN: string;
  TELEGRAM_WEBHOOK_SECRET: string;
  DTEK_GITHUB_REPOSITORY?: string;
  DTEK_GITHUB_TOKEN?: string;
  DTEK_RESULT_SECRET?: string;
  PWA_ACCESS_KEY?: string;
}
