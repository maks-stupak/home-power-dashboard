# Home Power Dashboard

Monitor home power outages with a **Tuya or Smart Life Wi-Fi plug**. Get outage alerts in Telegram, view history in an installable web app, and look up published restoration estimates from **DTEK Dnipro**.

A Cloudflare Worker checks Tuya every three minutes and stores readings in D1. Keep the router online during outages and plug the Tuya device into the circuit you want to monitor. An unreachable plug can indicate a power outage or a network problem.

## Features

- Telegram power outage and restoration alerts, plus a 24-hour summary at 22:00 Kyiv time.
- If Tuya keeps reporting the plug offline for six minutes without a confirmed outage, the bot sends one connection warning and a recovery when Tuya reports it online again. An API error interrupts a pending warning. These alerts reuse normal checks and do not create outage records.
- Installable dashboard with current outage duration, recent outages, daily history, and 3-, 7-, and 30-day averages.
- Planned DTEK outage windows for today and tomorrow in Dnipro, sourced from YASNO.
- On-demand DTEK address lookup through GitHub Actions. The PWA and Telegram show the reason, start time, and restoration estimate when published.
- Optional ESP32 and JBD BMS telemetry with cell-level diagnostics and PWA protection alerts.
- Optional Tapo P110 charger power, outlet state, manual switching, and low-power cut-off.

## Telegram commands

- `/status` shows the latest observation.
- `/today` shows observed offline intervals since local midnight.
- `/dtek` asks DTEK for its current address-level outage notice on demand.
- The bot serves the configured private chat and one linked private group.

## Link a private group

Add the bot to the private group. From the owner account, send `/link@YourBotUsername` in that group. Keep Telegram group privacy mode enabled. Once linked, the group receives automatic alerts and summaries. The owner can still use commands in the private chat.

## DTEK address lookup

The Worker authorizes `/dtek` and dispatches the `DTEK address lookup` GitHub Actions workflow on `main`. The runner opens the public form, selects the configured building from the address response, and replies in the originating Telegram chat. It makes up to three attempts for request failures. A valid response with no estimate is reported immediately. Direct lookups allow up to ten seconds per attempt, plus GitHub queue and runner setup time. Dashboard lookups can take longer when the browser fallback is needed. Legitimate HTTPS redirects on the provider site are followed; redirects to other origins are rejected.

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

See the [dashboard API reference](docs/dashboard-api.md) for client contracts and polling.

Open `/app/` on the Worker's HTTPS origin and unlock it with the configured access key. For a first-use link, append `#key=<access-key>`. The app clears the fragment after reading it and uses an HTTP-only session cookie. Use the browser's home screen or install action to install the dashboard.

The dashboard shares the Worker and D1 database with Telegram. The API exposes current power status, a rolling 24-hour outage summary, and outage history grouped by Kyiv date. Planned outages are visible on the main page. Open **View DTEK info** to request the address lookup. Close and reopen the panel to request another lookup, or use Retry after a failure. All address details appear in the same disclosure. GitHub Actions posts DTEK results to a separate authenticated endpoint. While a lookup is pending the dashboard shows only a loading indicator. A failed or expired lookup shows an error and a link to the official website; it never displays an old address notice. Dashboard refreshes use headless Chrome on the third attempt if the direct HTTP requests fail. Telegram requests continue to use direct HTTP. The service worker caches only the app shell. The PWA loads detailed outage history when opened and checks its first page every 10 minutes while visible. Daily statistics and planned outages use a shared 15-minute server cache. For a frequently polled dashboard, use `/app/api/dashboard?dtek=0&history=0` to skip the address notice and detailed outage list.

Opening the dashboard, returning to it, or pressing Refresh can request a fresh
Tuya observation. The Worker shares a one-minute cooldown and a 60-check daily
budget across dashboard sessions. The result updates the live status and can publish a verified restoration.
Scheduled polling records outage history and delivers Telegram
notifications. A failed live check leaves the latest saved observation visible.

Set `PWA_ACCESS_KEY` and `DTEK_RESULT_SECRET` to independently generated random secrets in the Worker. Add the same `DTEK_RESULT_SECRET` as a GitHub Actions secret and set the repository variable `DTEK_RESULT_URL` to the full Worker URL ending in `/app/api/dtek-result`. Include the `[assets]` section from `wrangler.example.toml` in your deployment configuration.

Daily statistics use calendar days in `Europe/Kyiv`. The 3-, 7-, and 30-day averages include only completed calendar days with enough measurement coverage. Small gaps are left out of the measured totals. The calendar offers dates with data, including partial days and today's readings so far. An outage crossing midnight contributes to both days.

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

CI also performs a Cloudflare Worker dry run and scans the checked-out Git history for secrets with Gitleaks. Secret values are redacted in logs.

GitHub CodeQL analyzes JavaScript on pull requests and pushes to `main`. Findings appear in the repository Security tab.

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

1. Use `schema.sql` for a new database. For an existing deployment, apply any missing battery migrations in order: [002](migrations/002-battery-samples.sql), [003](migrations/003-battery-diagnostics.sql), and [004](migrations/004-battery-cell-spread.sql). Bind a dedicated battery database as `BATTERY_DB` if you use one.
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

When the ESP32 bridge is configured, a sustained change in battery current can
trigger an extra Tuya check within the shared refresh budget. An initial offline
response needs a second offline response and a newer bridge heartbeat before
the bot announces an outage. If both signals are unavailable, the dashboard
shows that the home connection is unavailable.

The Worker stores charge, voltage, current, remaining capacity, four cell
voltages, and timestamps. The authenticated dashboard shows the latest reading,
including charge, charge or discharge mode, power, voltage, current, and
remaining capacity. The dashboard estimates time to 100% while charging and time
to a 10% reserve while discharging. The discharge estimate uses the last 24 hours of discharge as its baseline.
Up to 20% of the blend comes from the latest two hours of the active discharge.
The charging estimate uses the latest ten minutes of the active charge. The reserve is for display only.
Readings are marked outdated after two minutes. Open
**View UPS details → Advanced BMS details** for individual cell voltages, their current spread in volts
and the lowest and highest spread across retained samples.
Active protection flags are highlighted and a **B** marks cells currently balancing. The current
bridge firmware also reports balancing, cycle count, the first reported
temperature, MOS status and protection flags when the BMS provides them.
Previously stored readings still show cell voltages.

The **Outage history** section shows up to three dates with recorded outages on
each page. Use **Older** and **Newer** to move between pages.

## Indoor Climate

Configure [the BTHome sensors and the ESP32 gateway](docs/indoor-climate.md)
for Bedroom Korney and Living Room in the PWA and Kindle Edition.

## Planned outages

Set the Worker variable `DTEK_SCHEDULE_GROUP` to the verified DTEK group for the
building. The Worker fetches public YASNO schedule data for Dnipro. The PWA
shows today's and tomorrow's planned windows beneath the DTEK address lookup
with the schedule update time and current or next planned window highlighted.
Times use `Europe/Kyiv`. The smart plug card shows independently measured
power status.

## Battery alerts

Apply [migration 005](migrations/005-battery-push.sql) to an existing battery database. A database initialized with the current `schema.sql` already has the subscription table.
Set `PUSH_PUBLIC_KEY`, `PUSH_PRIVATE_KEY`, and `PUSH_SUBJECT` on the dashboard
and telemetry Workers, using the same long-lived VAPID key pair and subject.
Use a contact email with a `mailto:` prefix or a public HTTPS contact page.
Keep the private key in Workers Secrets. If the Workers are separate, point
them to the same battery database.

Open the authenticated PWA, select **Enable battery alerts** on each device, and use **Send test alert** to verify delivery.
A newly active BMS protection flag triggers one push. A second push is sent
when all flags have cleared. The dashboard highlights active protections in red,
low charge (20% or below) in yellow, and old or missing BMS readings in gray.

## Pause the BMS connection

Apply migration 006 to the battery database. Set `bridge_control_url` in the
ESPHome secrets to the telemetry URL with `/bridge` appended. The ESP32
checks for commands over HTTPS every 15 seconds. **Pause Bluetooth for 10 min**
temporarily releases the BLE link. Once Home Power confirms the pause, open the
battery manufacturer's app. Close it before resuming, so the bridge can reconnect.
The timer runs on the bridge and the commands only affect its BLE connection.

## Tapo P110 charger monitoring

The optional Bluetti card at the bottom of the PWA reports charger input power
and the relay state reported by a Tapo P110. Green means the outlet is on,
neutral means it is off, and a dim icon means the current relay state is
unavailable. The switch is available when relay state is known.

Deploy `integrations/tapo` as a Node.js 24 Vercel project. Set these Production
environment variables using the selected plug and an authorized Tapo session.

- `TAPO_THING_HOST`, `TAPO_THING_NAME` and `TAPO_TERMINAL_ID`
- `TAPO_REFRESH_TOKEN`, `TAPO_APP_KEY_ID` and `TAPO_APP_SIGNING_KEY`
- `TAPO_AUTH_CA_PEM` and `TAPO_THING_CA_PEM` for TLS verification
- `BLUETTI_READER_TOKEN` as a dedicated random secret shared with the Worker

Configure the Worker with `BLUETTI_READER_URL` pointing to the Node service's
`/api/power` route and the same `BLUETTI_READER_TOKEN`. The Node service talks
to TP-Link's Thing Cloud directly and verifies its TLS certificates. The Worker
keeps the latest reading in D1 without exposing the Tapo or reader credentials
to browsers. This integration uses an unofficial TP-Link cloud interface.

Use `BLUETTI_CONTROL_ENABLED=true` to enable manual switching inside the signed-in
PWA. The button requests the opposite of the displayed relay state and checks
the state reported by Tapo after sending the command.

To enable automatic cut-off, also set `BLUETTI_AUTO_CUTOFF=true` and add
`"* * * * *"` alongside `"*/2 * * * *"` in the Worker's cron triggers.
The minute trigger samples the charger separately from the existing outage
monitor. It requests relay off if two readings at least one minute apart show
less than 10 W with the relay on. A failed reading or an interruption resets
the low-power window. Enable it on a dedicated charger outlet.

### Optional grid corroboration

When the Tapo outlet is powered directly from the mains, set
`TAPO_GRID_SOURCE_ENABLED=true` in the Worker. If Tuya does not confirm grid
power, the Worker asks the existing Tapo reader for independent evidence.
Tapo must report the configured outlet online and return a successful power
reading. Zero watts is valid. An offline Tapo outlet or an API error supplies
no positive evidence, and the existing Tuya and ESP32 checks decide whether
to record an outage.

With the existing one-minute Tapo trigger enabled, loss of recently available
Tapo telemetry can also start an early Tuya check. The early check requires a
reachable ESP32 bridge, skips the minute of a regular Tuya poll and shares the
existing Tuya live-refresh budget. A second early check is allowed for a pending
outage confirmation. Once an outage is confirmed, regular polling takes over.

### Heating · Beok BOT-R9HB-WIFI

The authenticated dashboard shows room temperature, target, battery level, demand and the time of the last check. Open **Settings** to adjust the sliders in 0.5 °C steps. Moving a slider only previews a value. With Automatic enabled, saving rechecks the thermostat and applies the active preset even if the sliders have not changed. Matching targets are never resent. With Automatic off, saving only stores the presets. **Set manually** applies the manual target and disables automation until explicitly re-enabled.

| Mode    | When active                | Default                   |
| ------- | -------------------------- | ------------------------- |
| Comfort | Grid available             | 22 °C                     |
| Eco     | Running on backup          | 18 °C                     |
| Manual  | Automatic control disabled | Current thermostat target |

**Child lock** in Heating → Settings immediately requests a lock or unlock of the thermostat buttons. The switch is confirmed by reading the device again. No preset save is needed. If confirmation fails, refresh before trying again. This is a keypad control, not access protection for the dashboard.

**Automatic control starts off.** Leave it off until the boiler has been connected and tested. Use Celsius and manual mode on the thermostat itself. Home Power never switches the relay, power or thermostat program. Comfort and Eco are app presets. A Smart Life adjustment is preserved until a grid transition or an explicit save with Automatic enabled.

- **Heating** (orange) means the thermostat requests heat (`work_state=open`). **Idle** (teal) means no demand (`close`). Neither confirms contact position, flame or boiler operation.
- **Off** means the thermostat switch is off. **Offline** means Tuya reported the device unreachable. **Unknown** means status could not be verified. **Fault** indicates a device fault.
- Refresh checks Tuya again. Confirmed power changes trigger heating immediately, with the existing cron as fallback. The card shows the requested preset separately from the reported target during the transition and checks again after 4 and 8 seconds before backing off. A preset is shown as active only after the reported target matches. Unknown grid status holds the current target. A pending command is checked before retrying on the existing cron, with at most three attempts. Check the thermostat and save again if confirmation fails.

#### Setup and implementation

Link one thermostat named `Floor Heating` (category `wk`) to the Smart Life account that owns the monitored plug. The existing Tuya project needs access to device details, the owner's device list, shadow properties and commands. Discovery caches the device ID in D1 settings. The adapter reads temperatures in tenths of a degree, intersects the device limits with 5–35 °C and writes only `temp_set` for temperature or `child_lock` for an explicit keypad request. No extra service, migration, Telegram integration or firmware update is required.

The dashboard and scheduler share `grid-status.mjs`. The HTTP adapter validates requests, `heating-policy.ts` handles mode transitions, `heating.ts` coordinates the D1 lock, retries and readback, and `tuya-thermostat.ts` maps device data through the shared signed client. The dashboard session and same-origin POST checks apply to `/app/api/heating`. Run `npm test` for simulated grid transitions and device failures without accessing a real thermostat.

## Kindle PW4

See the [Kindle client and device checklist](kindle/README.md) for setup, tests, limitations and rollback.
