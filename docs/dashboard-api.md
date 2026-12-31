# Dashboard API and polling

The Cloudflare Worker serves `/app/`, the dashboard API, Telegram, and ESP32
telemetry. D1 stores grid observations, outage history, and shared snapshots.
See [the Worker entry point](../src/index.mjs) for scheduling and routing, and
[the dashboard handler](../src/dashboard-http.mjs) for the HTTP contract.

## Authentication

Send `POST /app/api/session` over HTTPS with JSON `{"key":"<access key>"}`,
`Content-Type: application/json`, and an `Origin` header matching the Worker
origin. Success is `204` with a Secure, HttpOnly, SameSite=Strict cookie scoped
to `/app/` and valid for 30 days. Keep the cookie in the client's cookie jar
and treat it as a credential. An invalid key or missing session on a protected
route returns `401`. Browser API writes require a matching `Origin`; a mismatch
returns `403`. `DELETE /app/api/session` clears the cookie and returns `204`.
Read requests use `Cache-Control: no-store` on responses even when the Worker
serves a shared snapshot from D1.

## Read endpoints

| GET path                              | Response and refresh cadence                                                                                                                                                                                   |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/app/api/dashboard?dtek=0&history=0` | Current grid state, latest battery and Bluetti readings, and rolling 24-hour totals. The PWA reads it every minute while visible. The two flags skip loading the address notice and the legacy last-five list. |
| `/app/api/dtek-schedule`              | Published YASNO schedule for the configured group. The PWA loads it on opening and checks every 15 minutes while visible. The Worker caches it for 15 minutes, with invalidation at Kyiv midnight.             |
| `/app/api/daily-statistics`           | Calendar-day totals and outage intervals. The Worker shares a 15-minute cache that expires at Kyiv midnight. The PWA checks every 15 minutes while visible.                                                    |
| `/app/api/outages`                    | A page of up to three Kyiv dates with outages. The PWA loads it on opening the history panel. It refreshes the first page every 10 minutes while visible.                                                      |
| `/app/api/dtek`                       | Latest saved address notice and lookup status. The PWA requests a lookup when the user opens the DTEK disclosure and polls this endpoint while the lookup is pending.                                          |

### Dashboard snapshot

- `status` is `online`, `offline`, or `unknown`. `homeUnreachable` describes
  a loss of confidence in the home connection. Keep it visible as a separate
  condition. `checkedAt` and `offlineSince` are Unix seconds or null.
- `windowStart` and `windowEnd` are Unix seconds for the rolling 24-hour window.
  `hasData`, `offlineSeconds`, and `intervals` describe the recorded portion
  of that window. Each interval is `{from, to}` in Unix seconds.
- `battery` and `bluetti` can be null. Battery `measuredAt` is Unix milliseconds
  and `battery.stale` is set after two minutes. Battery `forecast` is an
  estimate of time to 100% during charging or to the 10% reserve during
  discharge. The Bluetti snapshot comes from the Tapo reader.
- `history` is the legacy recent list. Use the paginated endpoint for the
  history screen. The address lookup fields are also available on their own
  endpoint.

### Planned outages

The response is `{group, today, tomorrow, updatedAt}`. Each day has
`{date, status, windows}` with a Kyiv date (`YYYY-MM-DD`) and a status of
`published`, `unpublished`, or `emergency`. Windows are `{start, end}` in
minutes from local midnight, with `1440` representing the end of the day.
A published day with an empty list has no planned outages. `updatedAt` is
the provider timestamp in Unix milliseconds or null. Missing group
configuration returns `404` and provider failures return `503`. Treat this
schedule as a forecast and show measured grid status separately.

### Daily statistics and history

`/app/api/daily-statistics` returns `{today, days}` across the last 30
completed Kyiv calendar days plus today. Days without known measurements are
omitted. Rows contain `date`, `start`, `end`, `onlineSeconds`, `offlineSeconds`,
`singlePollGapSeconds`, and `intervals`. The PWA averages eligible completed
days within the selected 3-, 7-, or 30-day window. It tolerates up to ten
minutes of missing coverage or the longer recorded single-poll gap allowance;
the average uses the measured totals. Day details can show partial days,
including today. An outage spanning midnight contributes to each affected day.

`/app/api/outages` returns `{intervals, nextCursor}`. Omit `before` on the first
request and pass `?before=<nextCursor>` on subsequent requests. A null cursor
indicates the end. Treat the cursor as opaque and group outages by their start
date in Kyiv. An invalid cursor returns `400`.

### DTEK address lookup

`POST /app/api/dtek` requests an address lookup through GitHub Actions.
`202` means accepted or already pending and `503` means dispatch failed.
`GET /app/api/dtek` returns `{dtek, dtekPending, dtekRefreshFailed, windowEnd}`.
The returned `dtek` is null or `{text, checkedAt}`, with `checkedAt` in Unix seconds.
Pending or failed lookups and snapshots older than five minutes return null.
The last successful notice may remain stored internally for diagnostics. The internal callback `POST /app/api/dtek-result` uses a separate bearer
secret. An expired lookup lease (four minutes without a callback) also reports
a failed refresh. The YASNO schedule loads independently of this workflow.

## Grid detection and device integration

Scheduled monitoring collects Tuya observations and can use Tapo and ESP32
signals to corroborate them when configured. A provider failure or a stale
home connection can leave the grid state uncertain. Grid decisions and
Telegram delivery live in the Worker.

Tuya connectivity warnings require six minutes of confirmed grid availability
with the plug offline; unknown grid observations do not advance the warning.
For historical reporting only, a run of unknown observations is inferred as
offline when it is bracketed by confirmed offline samples at most 30 minutes
apart and no adjacent polls are more than six minutes apart. Confirmed
restorations, longer gaps, and gaps without a later offline confirmation remain
separate. Telegram and dashboard history use the same inference, without
rewriting D1 samples or changing live grid status.

`POST /app/api/power/refresh` can request a live observation. It shares a
one-minute cooldown and a 60-check daily budget (UTC) across dashboard
sessions. A `204` can mean the budget or cooldown skipped the check. Read
the snapshot again for the result. A verified restoration can also trigger
Telegram delivery. Use the regular dashboard GET for periodic refreshes.

ESP32 sends BMS readings to `POST /telemetry` and bridge heartbeats to
`POST /telemetry/bridge` using the dedicated device bearer token. The dashboard
session is separate. The Worker stores battery readings and computes
forecasts from history. The Tapo reader provides Bluetti data and optional
relay control. See the README for the [battery bridge](../README.md#battery-telemetry),
[Tapo configuration](../README.md#tapo-p110-charger-monitoring),
and [heating integration](../README.md#heating--beok-bot-r9hb-wifi).
The device action handlers are
[BMS bridge control](../src/battery-bridge-http.mjs),
[battery push](../src/battery-push.mjs),
[Bluetti](../src/bluetti.mjs), and [heating](../src/heating-http.ts).

## Kindle and other read-only clients

Use the lightweight dashboard GET at a one-minute cadence for grid and battery
status, and load the schedule separately every 15 minutes. Load day statistics
and outage history only when the screen needs them. Keep the last successful
snapshot during request failures and show its age. Use the server's status
fields to distinguish missing data from a confirmed outage. Reserve live power
refresh and address lookup for user actions so an always-on screen leaves the
provider budgets available for monitoring.

## Native Kindle credential

The [native panel](../kindle/README.md) sends its own bearer token over HTTPS.
The Worker checks its SHA-256 digest against the optional KINDLE_TOKEN_SHA256
secret. Device reads are limited to dashboard, dtek-schedule, heating, bluetti
and kindle/{time,weather,alerts,rooms}. The dashboard response omits history
and address data. Device writes require a matching Origin and are limited to
a guarded heating step or a Bluetti relay change. Browser sessions are unchanged.
Refresh reads shared snapshots and does not consume the live power check budget.

## Shared thermostat readings

GET /app/api/heating returns measuredAt in Unix seconds for the Tuya attempt.
The Kindle and visible PWA check the same D1 entry each minute. A conditional
update grants a single reader a 30-second lease. Other readers briefly wait
or receive 409. An unavailable result is cached too. The Worker recomputes
the grid and profile for each request. Writes use fresh readings and invalidate
the shared sample, including pending reads, before releasing the writer lock.

The default provider interval is 300 seconds. Set HEATING_POLL_SECONDS to 60
only after verifying the account budget for all projects. Continuous polling
at two calls per minute uses 89,280 calls in 31 days before monitoring,
authentication, retries and commands. Remove the setting to restore the default.

### Shared Tuya polling

The scheduled plug check can read the linked Tuya device list once and share
the validated thermostat snapshot with the PWA and Kindle. The example
configuration polls every two minutes. Keep only one regular grid polling
trigger when upgrading. When the list omits heating demand, a separate shadow
read supplies that field at most approximately every 15 minutes during normal
scheduled polling. Temperature and setpoint come from each valid batch.
Command checks continue to read the thermostat directly. The Kindle dashboard
skips the rolling 24-hour outage calculation, which its display does not use.

### Tuya heating events

Set `TUYA_HEATING_EVENTS=event` after enabling an AES-GCM Tuya Message
Service subscription for thermostat property reports in Central Europe.
The minute trigger drains queued events over TLS. The shared heating endpoint
uses the latest `work_state` report while the consumer is reachable and
returns its provider timestamp as `demandEventAt` in Unix milliseconds.
Direct confirmations and thermostat fault or off readings take precedence.
The periodic shadow read remains available when the queue has no usable state.
Use `event-test` only with the matching test device and rules in Tuya.
