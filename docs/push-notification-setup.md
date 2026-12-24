# Delhi Delicious staff notifications

## Deployment

- Apply supabase/migrations/20261224000000_staff_alerts.sql once. It is installed on the current Supabase project. It starts with new status changes and does not backfill old orders.
- Deploy the Next.js application to delhi-delicious.vercel.app. Supabase calls /api/staff-alerts there. If that hostname changes, update public.wake_staff_alerts in a new migration. Keep the route reachable by Supabase. Each wake-up requires an unexpired, single-use database ticket.
- Set NEXT_PUBLIC_VAPID_PUBLIC_KEY at build time, VAPID_PRIVATE_KEY and VAPID_SUBJECT on the server. Keep the original matching pair across deployments. Use a valid mailto address or HTTPS URL for VAPID_SUBJECT. The application also requires its existing Supabase keys, including the server-only service role.
- A public key change requires rebuilding and re-registering devices. Never place private keys in browser code or logs.

## Shift setup

1. Choose one HTTPS origin for each phone. On iPhone install the site from Safari using Share → Add to Home Screen and launch the installed app. Android can use the browser or installed app.
2. Sign in as manager or owner. Open Settings → Notifications, enable background alerts, and allow notifications, sounds and lock-screen visibility in system settings.
3. Give each device a recognizable name. Leave at least one primary device with new orders enabled. Designate secondary devices as backups if desired. Owners receive order alerts from the start by default and an urgent escalation at 90 seconds.
4. Send a test and lock the phone. Check the actual notification and tap it. The test only targets this device. A sent log means push service acceptance. Confirm reception on the phone.
5. Keep the counter dashboard awake with audio enabled for a repeating alarm. The device volume, browser suspension, network, OS power policy and Focus settings can affect alerts.
6. Disable push or sign out at shift end. Owners can revoke other devices. Remote registration status cannot confirm phone sound or permission settings.

## Monitoring

Supabase Cron wakes every five seconds. HTTP requests require queued work and a registered device. Orders get an immediate attempt and scheduled reminders at 15, 30 and 60 seconds, then according to the configured interval and owner threshold. Timing is approximate. Pending reminders end on a status change. Notifications already handed to a provider may still appear briefly.

Review recent attempts and the scheduler timestamp in Settings → Notifications. A queued test with no scheduler activity warrants checking cron.job_run_details, pg_net response status and deployment logs. Monitor quotas and failed attempts. New push logs expire after 30 days. Run node --test tests/staff-alerts.test.cjs for offline checks.
