# Home Power Dashboard

- `src/index.mjs` wires Cloudflare handlers to the store. Keep SQL changes in `src/store.mjs` and schema updates in `schema.sql`.
- Keep polling and delivery in `src/monitor.mjs`, reporting in `src/report.mjs`, and provider-specific logic in the Tuya and Telegram modules.
- Treat Tuya API errors as unknown state. Offline means the plug is unreachable.
- Telegram commands require a valid webhook secret and the configured private chat.
- Check the Tuya quota before changing the polling cadence. Use a single poller and a single Telegram delivery method when migrating.
- Keep credentials in the ignored `.env` and Workers Secrets. Run `npm test` before deploying.
- Use `.agents/skills/home-power-deployment/SKILL.md` for deployment and cutover checks.
- Read [the dashboard API reference](docs/dashboard-api.md) before changing API contracts, polling, or cache behavior.
