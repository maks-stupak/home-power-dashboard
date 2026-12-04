---
name: home-power-deployment
description: Deploy and verify Home Power Monitor on Cloudflare Workers, migrate D1 history, or configure its Telegram webhook.
---

# Deploy Home Power Monitor

Follow the deployment steps in the README. Before modifying production, verify the Worker name, D1 ID, and current Telegram webhook. Back up D1 history before migrating it.

1. Run `npm test`. Check that Git ignores `.env` and `wrangler.local.toml`.
2. Apply the schema to the selected D1 database, then deploy with Workers Secrets.
3. Verify that an invalid webhook secret returns 404. Point Telegram at the expected Worker only.
4. Confirm a new sample from Cloudflare Cron. During migration, then stop the previous poller and import any remaining history.
5. Verify `/status` and `/today` from the approved chat. If changing webhook targets, record the old target and use the agreed rollback procedure.
