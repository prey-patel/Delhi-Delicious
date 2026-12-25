# Physical Android Device Acceptance Testing Checklist & Report

Use this checklist to verify the signed `app-release.apk` on physical Android phones and tablets **before** deploying to live restaurant operations.

**Environment Details**
- Build Run / APK Version: `_______________________`
- Staging / Test URL: `_______________________`
- KDS Tablet (Model & Android OS): `_______________________`
- Manager Phone (Model & Android OS): `_______________________`
- Driver / Waiter Phone (Model & Android OS): `_______________________`
- Tester Name & Date: `_______________________`

---

## Pre-Test Setup Verification
- [ ] Supabase migration `20261228000000_native_android_alerts.sql` applied cleanly.
- [ ] Firebase FCM credentials configured on backend; **Admin → Settings → Notifications** shows `Firebase FCM: Configured`.
- [ ] All test devices show **Registered (FCM)**, **Online**, and **Battery: Unrestricted** in Notification & Device Health.
- [ ] 6-digit Kitchen Manager PIN configured in **Admin → Settings → Notifications**.

---

## Acceptance Scenarios (Section 8)

| # | Scenario | Expected Result | Pass / Fail | Notes |
|---|----------|----------------|-------------|-------|
| 1 | **App Open (Foreground)** — Place new website order | Manager device rings with custom loud alarm; tapping notification opens order detail **without stopping alarm** until accepted/rejected or explicitly acknowledged. | [ ] Pass / [ ] Fail | |
| 2 | **App Minimized (Background)** — Place new website order | High-priority notification + custom repeating alarm rings every 30s; escalates at 60s. | [ ] Pass / [ ] Fail | |
| 3 | **App Closed (Swiped from Recents, NOT Force-Stopped)** | FCM wakes `MyFirebaseMessagingService` -> `OrderAlarmService` displays notification and plays repeating alarm. | [ ] Pass / [ ] Fail | |
| 4 | **Screen Locked** — Lock manager phone & KDS tablet, send order | Screen wakes / shows lock-screen notification + audible repeating alarm. | [ ] Pass / [ ] Fail | |
| 5 | **Extended KDS Inactivity (60+ minutes)** | KDS screen stays continuously awake without staff touching screen; no `"Tap to enable sound"` banner; new approved order rings immediately. | [ ] Pass / [ ] Fail | |
| 6 | **Wi-Fi ↔ Mobile Data Switching** | Realtime reconnects automatically; missed orders sync on reconnect without manual refresh. | [ ] Pass / [ ] Fail | |
| 7 | **Internet Disconnection & Reconnection** | KDS clearly displays **Offline (Cached)** banner with cached active tickets, prevents invalid offline status bumps, and auto-reconciles when back online. | [ ] Pass / [ ] Fail | |
| 8 | **Device Restart (Reboot)** | KDS tablet configured with Always-On/Kiosk restores into KDS on restart (verify OEM Autostart enabled on MIUI/Samsung). | [ ] Pass / [ ] Fail | |
| 9 | **Multiple Simultaneous Orders (Order A & Order B)** | Both Order A and Order B trigger independent alarms. Accepting/acknowledging Order A stops **only** Order A; Order B continues alarming until handled. | [ ] Pass / [ ] Fail | |
| 10 | **Cross-Device Acknowledgment** — Accept Order A on Phone 1 while Phone 2 is ringing | Phone 2 stops ringing for Order A within seconds (`order_acknowledged` FCM + Realtime), without silencing Order B. | [ ] Pass / [ ] Fail | |
| 11 | **Order Types Coverage** — Delivery, Takeaway, QR Dine-In, Waiter Call, Driver Ready | Notifications display order `#reference`, type, table number (if dine-in), dish names & quantities; tapping opens `/admin/orders/[id]`, `/admin/kds`, `/admin/tables`, or `/admin/delivery`. | [ ] Pass / [ ] Fail | |
| 12 | **Kiosk Exit Security** — Tap Kiosk Lock on KDS | Requires valid 6-digit Kitchen PIN or Manager password; 6 invalid tries trigger rate limit; wake lock releases when KDS mode disabled. | [ ] Pass / [ ] Fail | |
| 13 | **No Duplicate Native + Browser Alarms** | Android app plays ONLY native `OrderAlarmService` sound (no overlapping browser Web Audio double-ring). | [ ] Pass / [ ] Fail | |
| 14 | **Battery Optimization / Denied Permission Detection** | Revoking permission or enabling battery optimization surfaces clear warning and working Android settings shortcut in Health Dashboard. | [ ] Pass / [ ] Fail | |
| 15 | **Notification Lifecycle Tracking** | `push_notification_logs` records `queued -> sent -> received -> displayed -> acknowledged` (or `failed` with retry info). | [ ] Pass / [ ] Fail | |

---

## Sign-Off
- **All Critical Scenarios Passed:** [ ] Yes  [ ] No
- **Blocking Issues Observed:** `_______________________`
- **Approved for Production Rollout:** `_______________________`
