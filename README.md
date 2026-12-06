# Home Power Dashboard

Monitor home power outages with a **Tuya or Smart Life Wi-Fi plug**. Get outage alerts in Telegram, view history in an installable web app, and look up published restoration estimates from **DTEK Dnipro**.

A Cloudflare Worker checks Tuya every three minutes and stores readings in D1. Keep the router online during outages and plug the Tuya device into the circuit you want to monitor. An unreachable plug can indicate a power outage or a network problem.

## Features

- Telegram alerts when the plug goes offline and comes back online, plus a 24-hour summary at 22:00 Kyiv time.
- Installable dashboard with current outage duration, recent outages, daily history, and 3-, 7-, and 30-day averages.
- Planned DTEK outage windows for today and tomorrow in Dnipro, sourced from YASNO.
- On-demand DTEK address lookup through GitHub Actions, with the reason, outage start, and estimated restoration time when DTEK publishes them. Available in the PWA and via `/dtek` in Telegram.
- Optional ESP32 and JBD BMS battery telemetry with a live dashboard card.

## Telegram commands

- `/status` shows the latest observation.
- `/today` shows observed offline intervals since local midnight.
- `/dtek` asks DTEK for its current address-level outage notice on demand.
- The bot serves the configured private chat and one linked private group.

## Link a private group

Add the bot to the private group. From the owner account, send `/link@YourBotUsername` in that group. Keep Telegram group privacy mode enabled. Once linked, the group receives automatic alerts and summaries. The owner can still use commands in the private chat.

## DTEK address lookup

The Worker authorizes `/dtek` and dispatches the `DTEK address lookup` GitHub Actions workflow on `main`. The runner opens the public form, selects the configured building from the address response, and replies in the originating Telegram chat. It makes up to three attempts for request failures. A valid response with no estimate is reported immediately. The lookup can take up to 13.5 seconds, plus GitHub queue and runner setup time.

Configure `DTEK_ADDRESS` (a JSON object containing `city`, `street`, and `house`) and `TELEGRAM_TOKEN` as GitHub Actions secrets. Set `DTEK_GITHUB_REPOSITORY` to the repository's `owner/name` and `DTEK_GITHUB_TOKEN` to a fine-grained token scoped to that repository with Actions write permission in Workers Secrets. Deploy the Worker after both sides are configured.

If the bot reports that it could not start the lookup, check the Worker's GitHub repository and token settings. If the bot reports that DTEK data is unavailable, check the latest DTEK workflow run for the lookup failure. For a private group, send `/dtek@YourBotUsername`.

## Project layout

| Path                               | Responsibility                                        |
| ---------------------------------- | ----------------------------------------------------- |
| `src/index.mjs`                    | Cloudflare Cron and HTTP entry points                 |
| `src/monitor.mjs`                  | Polling, state changes, summaries, and delivery queue |
| `src/domain.mjs`, `src/report.mjs` | Status labels, time handling, and reporting           |
| `src/tuya.mjs`, `src/telegram.mjs` | API clients and Telegram commands                     |
| `src/store.mjs`, `schema.sql`      | D1 queries and schema                                 |
| `src/dtek-dispatch.mjs`            | Dispatches the lookup workflow from Cloudflare        |
| `src/dtek.mjs`                     | DTEK form session, address lookup, and retry policy   |
| `scripts/dtek-reply.mjs`           | Runs the lookup on GitHub and delivers the reply      |

## Installable dashboard

Open `/app/` on the Worker's HTTPS origin and unlock it with the configured access key. For a first-use link, append `#key=<access-key>`. The app clears the fragment after reading it and uses an HTTP-only session cookie. Use the browser's home screen or install action to install the dashboard.

The dashboard shares the Worker and D1 database with Telegram. The API exposes current power status, a rolling 24-hour outage summary, and the latest five outage intervals. The main Refresh button and a browser reload refresh both the dashboard and DTEK. GitHub Actions posts DTEK results to a separate authenticated endpoint. A failed refresh leaves the last successful response visible with its check time. Dashboard refreshes use headless Chrome on the third attempt if the direct HTTP requests fail. Telegram requests continue to use direct HTTP. The service worker caches only the app shell.

Set `PWA_ACCESS_KEY` and `DTEK_RESULT_SECRET` to independently generated random secrets in the Worker. Add the same `DTEK_RESULT_SECRET` as a GitHub Actions secret and set the repository variable `DTEK_RESULT_URL` to the full Worker URL ending in `/app/api/dtek-result`. Include the `[assets]` section from `wrangler.example.toml` in your deployment configuration.

Daily statistics use calendar days in `Europe/Kyiv`. The 3-, 7-, and 30-day averages include only completed calendar days with full measurement coverage. The calendar offers dates with data, including partial days and today's readings so far. An outage crossing midnight contributes to both days.

## Local development

Use Node.js 22.13+ in the 22.x series, or Node.js 24 or later. Run `npm ci` and `npm test`. Copy `.env.example` to `.env` and `wrangler.example.toml` to `wrangler.local.toml`. Fill in the environment variables and set the D1 database ID. Git ignores both local configuration files.

```sh
npm run db:local
npm run dev
```

Use a separate test bot when sending real local test messages. The Worker uses Tuya's Central Europe API. Get the chat ID from a private message sent to the bot. Generate a separate random webhook secret using letters, digits, hyphens, or underscores.

## Deployment

1. Sign in with `npx wrangler login`. For a new deployment, run `npx wrangler d1 create home-power-history` and put its ID in `wrangler.local.toml`. Keep the current Worker name and database binding when updating an existing deployment.
2. Run `npm run db:remote`, then `npm run deploy`. Wrangler uploads `.env` values as Worker secrets.
3. Register the Telegram webhook with Bot API `setWebhook`. Pass the full Worker URL ending in `/telegram`, `TELEGRAM_WEBHOOK_SECRET` as `secret_token`, and `["message"]` as `allowed_updates`.
4. Check `getWebhookInfo`, confirm that a scheduled run adds a new D1 sample, and try `/status` in Telegram.

See `AGENTS.md` for project maintenance guidance.

## CI checks

GitHub Actions uses Node.js 24 and runs these commands on pull requests and pushes to `main`.

```sh
npm ci
npm run audit
npm run lint
npm run typecheck
npm run format:check
npm test
```

Run `npm run format` to apply Prettier before committing. TypeScript checks the JavaScript sources and Worker bindings through JSDoc. The audit includes development dependencies and fails on high or critical findings. The Miniflare `ws` override pins a patched release for [GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr) while Wrangler still resolves an affected version.

## Continuous deployment

An optional production workflow can pass a Telegram chat ID through GitHub Actions. Use a separate private repository for your household deployment so that its workflow inputs and logs stay private.

After the checks pass on a push to `main`, the same workflow deploys the current head to Cloudflare if the production deployment variables are configured. Pull requests run checks only. Use the manual deployment steps while automatic deployment is unconfigured.

Configure these settings under the repository's **Settings → Secrets and variables → Actions**.

| Setting                    | Kind     | Value                                                                                          |
| -------------------------- | -------- | ---------------------------------------------------------------------------------------------- |
| `CLOUDFLARE_ACCOUNT_ID`    | Variable | The account that owns the production Worker                                                    |
| `CLOUDFLARE_DEPLOY_CONFIG` | Variable | Contents of the production `wrangler.local.toml`, with the existing Worker name and D1 binding |
| `CLOUDFLARE_API_TOKEN`     | Secret   | A Cloudflare API token restricted to the production Worker where available                     |

Keep the production Worker and D1 binding names in the deployment config, and explicitly set `workers_dev` and `preview_urls` to match the live deployment. The deploy job keeps existing Worker variables and secrets. It does not change the Telegram webhook or apply database migrations.

An existing database created before group support needs `migrations/001-outbox-chat-id.sql` once, before deploying the group-capable Worker. New databases include the column in `schema.sql`.

## Battery telemetry

An optional ESP32 bridge reads a compatible four-cell JBD BMS over Bluetooth
using ESPHome and the pinned JBD component. It polls every 15 seconds and sends
fresh readings over authenticated HTTPS every 30 seconds. The firmware only
reads BMS telemetry and runs without Home Assistant, MQTT, or a local server.

1. Apply [the battery migration](migrations/002-battery-samples.sql) to the
   Worker database, or use `schema.sql` for a new database. For a separate
   database, apply the migration there and bind it as `BATTERY_DB`.
2. Set the Worker secret `BMS_INGEST_TOKEN` to a dedicated random device token.
   A dashboard-only Worker can read a shared `BATTERY_DB` binding while a
   separate Worker receives readings.
3. Copy [the ESPHome example secrets](firmware/secrets.example.yaml) to
   `firmware/secrets.yaml`. Fill in the BMS Bluetooth address, the HTTPS Worker
   URL ending in `/telemetry`, and the same token prefixed with `Bearer `.
4. With ESPHome 2026.11.2, build and flash
   `esphome run firmware/battery-bridge.yaml`. Use ESPHome Web over USB to
   configure Wi-Fi. The board resumes collection after power returns as soon
   as Wi-Fi and the BMS are reachable.

The Worker stores charge, voltage, current, remaining capacity, four cell
voltages, and timestamps. The authenticated dashboard shows the latest reading,
including charge, charge or discharge mode, power, voltage, current, and
remaining capacity. Readings are marked outdated after two minutes.

## Planned outages

Set the Worker variable `DTEK_SCHEDULE_GROUP` to the verified DTEK group for the
building. The Worker fetches public YASNO schedule data for Dnipro. The PWA
shows today's and tomorrow's planned windows beneath the DTEK address lookup
with the schedule update time and current or next planned window highlighted.
Times use `Europe/Kyiv`. The smart plug card shows independently measured
power status.
