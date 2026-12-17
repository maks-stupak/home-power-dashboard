# Home Power on Kindle PW4

## Native panel

The PW4 runtime is the Go X11 client in `kindle/native`. It reads touch events directly on PW4. It shares the [dashboard API](../docs/dashboard-api.md) with the PWA. The optional browser client in `web/kindle` uses a browser session and has separate polling settings. The native client never needs the PWA cookie or access key.

Build from `kindle/native` with Go and PowerShell. Run `go test ./...`, `go vet ./...` and `./build.ps1`. Copy all three matching files from dist to documents over USB. The launcher checks the ARM executable hash. Keep the previous set for rollback. Launch Home Power Dashboard from the library. The initial idle timeout is five minutes with a separate 330-second watchdog. Choose Stay awake immediately for continuous use. While awake a minute heartbeat feeds the watchdog. Exit closes the window and releases the sleep inhibitor. Boot startup and forced radio changes are disabled. Network requests resume on the next minute tick after connectivity returns.

## Device credential

Generate 32 cryptographically random bytes and write their 64 lowercase hexadecimal characters to `documents/.homepower/device.token`. Store only the SHA-256 digest of those ASCII characters as lowercase hex in the Worker secret `KINDLE_TOKEN_SHA256`. Use a trusted HTTPS origin. Anyone with USB access can copy the token. Remove or rotate the Worker secret to revoke it, then remove the file. Never commit either value. A private optional `snapshot.json` in the same folder provides a startup fallback. Generate it with `scripts/kindle-snapshot.mjs` on a trusted computer. Delete both private files on uninstall.

## Data and control

The native client requests dashboard?dtek=0&history=0, alerts and rooms every minute. It checks the shared heating reading every minute, weather every twelve minutes and the schedule every fifteen minutes or at Kyiv midnight. Older Workers without measuredAt retain five-minute heating checks. Refresh requests all sources immediately using the existing server caches. It never initiates a live power probe or address lookup. A failed dashboard request keeps the last readings with their age and disables controls. Unknown alerts must never be interpreted as an all-clear.

Temperature changes use a single half-degree step with the expected target and active profile. The Worker rechecks device limits and conflicts. Switching Bluetti off requires a second tap within eight seconds. The client reads the relay back and never retries a POST automatically. Verify new builds with mocked commands before any authorized equipment test.

- Set ALERTS_IN_UA_TOKEN through Workers secrets after obtaining a personal token from https://alerts.in.ua/api-request. Do not commit values. For each new provider validate and normalize responses at the Worker boundary and test failure, cache and freshness.
- Store stable IDs in settings climate_id_first and climate_id_second. A future authenticated ESP32 ingestion adapter must write climate_sample_<id> JSON with measuredAt in Unix milliseconds, online, temperature in Celsius and humidity in percent. A missing field does not erase the other. Five minutes marks a stale reading. No BLE ingestion is included.

## Hardware validation and rollback

The earlier Native 3 test passed on PW4. The first touch after 15 minutes 11 seconds was received, Exit closed the probe and the sleep inhibitor returned to zero. Battery readings of 100 and 99 percent do not establish long-term life.

Live Wi-Fi, long-term power use, reboot recovery and command readback still require device validation. Check that Refresh advances the sync time, loss of connectivity disables commands, and Exit restores sleep. Compare battery runs at matched brightness and signal strength. Restore the previous three files together after exiting. No firmware or startup changes are required.

## Development tools

The scripts under kindle/device are diagnostic prototypes. Do not install the probe launcher over the native dashboard. Run npm test, npm run typecheck and npm run lint from the repository root. Use scripts/kindle-smoke.mjs for the separate browser prototype.

## Configuration and module boundaries

Set the HTTPS origin and room labels in `native/site.go` before building. Use only a server you control. The browser fallback reads its labels from `web/kindle/index.html`. Set the Worker location in `src/kindle-site.ts` using decimal latitude, longitude and three Alerts.in.ua IDs in community, district, oblast order. Verify the IDs against the [location table](https://devs.alerts.in.ua/) before enabling alerts. An undefined site disables weather and alerts. Never infer a city all-clear from a partial regional alert.

| Module                                            | Responsibility                                                  |
| ------------------------------------------------- | --------------------------------------------------------------- |
| `src/kindle-auth.ts`                              | Device token verification and route permissions                 |
| `src/kindle-http.ts`                              | HTTP routing and minimal dashboard fields                       |
| `src/kindle.ts`                                   | Weather and alert providers, caching and response normalization |
| `src/kindle-clock.ts`, `src/kindle-rooms.ts`      | Kyiv time and stored sensor readings                            |
| `src/heating-cache.ts`                            | Shared reading lifetime and concurrent readers                  |
| `native/data.go`, `native/controls.go`            | HTTPS polling, command validation and readback                  |
| `native/main.go`, `native/paint.go`               | Input and timers, grayscale rendering by section                |
| `native/touch_linux_arm.go`, `native/power.go`    | Device calibration, touch frames and sleep ownership            |
| `web/kindle/api.js`, `platform.js`, `schedule.js` | Browser transport, platform hooks and outage calculations       |

Keep provider credentials in Worker secrets. Add new sources behind the Worker and test missing, stale, malformed and rate-limited responses before displaying them. A provider change should preserve the client response shape. Deploy the Worker before upgrading readers. Restore the previous Worker version and matching device files on rollback.

The bundled decimal glyphs are renamed subsets of Liberation Sans from go-fonts/liberation v0.3.3. Include the license file generated by the build with each installation.
