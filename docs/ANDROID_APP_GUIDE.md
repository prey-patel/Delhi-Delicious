# Delhi Delicious — Native Android App Setup, Firebase & Device Guide

This guide explains how to configure Firebase (free Spark tier), build the signed Android `.apk` and `.aab` via GitHub Actions, install the app on restaurant Android tablets and phones, and configure Android settings for reliable 24/7 operation.

---

## 1. Architecture Summary

- **Frontend / SSR:** Existing Next.js `/admin` & `/admin/kds` hosted on Vercel (`https://delhi-delicious.vercel.app/admin`) loaded inside a trusted-origin Capacitor WebView with disk-flushed cookie persistence.
- **Native Android Capabilities (`android/`):**
  - `MyFirebaseMessagingService`: Receives high-priority **data-only** FCM messages even when minimized or screen-locked, triggers `OrderAlarmService`, reports `received`/`displayed` lifecycle telemetry, and cancels ringing alarms across all devices upon `order_acknowledged`.
  - `OrderAlarmService`: Foreground service (`mediaPlayback`) playing custom loud order alarms per active order independently (`alertKey = kind:entityId`) every **30 seconds** until acknowledged or transitioned, escalating after **60 seconds**.
  - `KdsKioskPlugin` & `BootReceiver`: Native `FLAG_KEEP_SCREEN_ON`, managed-device Lock Task Mode (with immersive fullscreen + back-guard fallback), 6-digit Kitchen PIN / Manager Password unlock, and automatic KDS restoration after reboot or interruption.
  - `DeviceHealthPlugin`: Checks Android `POST_NOTIFICATIONS`, notification channels, battery optimization exemption, and `USE_FULL_SCREEN_INTENT` readiness.

---

## 2. Free Firebase Cloud Messaging (FCM) Setup (\$0 Spark Tier)

1. Go to [Firebase Console](https://console.firebase.google.com/) and create a project (e.g., `delhi-delicious-admin`) on the **Spark (Free)** plan. (Disable Google Analytics if you don't need it.)
2. **Add Android App:**
   - Android package name: **`pl.delhidelicious.admin`** (must match `capacitor.config.ts` and `android/app/build.gradle` `applicationId`).
   - App nickname: `Delhi Delicious Staff`.
   - Download **`google-services.json`**.
3. **Generate Server Credentials (FCM HTTP v1):**
   - Open **Project Settings → Service Accounts** → click **Generate new private key**.
   - Download the JSON file safely. **NEVER commit this JSON or `google-services.json` to git.**
4. **Configure Server Environment Variables (Vercel & `.env.local`):**
   Add these server-only variables (do **NOT** prefix with `NEXT_PUBLIC_`):
   - `FIREBASE_PROJECT_ID` — value of `project_id` from the service account JSON.
   - `FIREBASE_CLIENT_EMAIL` — value of `client_email` from the service account JSON.
   - `FIREBASE_PRIVATE_KEY` — value of `private_key` from the service account JSON (keep `\n` newlines).
   *(Alternatively, set `FIREBASE_SERVICE_ACCOUNT_JSON` to the single-line JSON string.)*

---

## 3. Supabase Database Migration

Apply [20261228000000_native_android_alerts.sql](file:///d:/Antigravity/Delhi%20Delicious/supabase/migrations/20261228000000_native_android_alerts.sql) to your staging/production Supabase database before deploying the updated backend:

- Adds `order_items`, `reservations`, `contact_inquiries`, and `table_service` to `supabase_realtime`.
- Extends `push_subscriptions` with `transport` (`webpush` / `fcm`), `platform`, heartbeat timestamps, battery exemption, and KDS always-on telemetry.
- Extends `push_notification_logs` with full lifecycle columns (`queued_at`, `sent_at`, `received_at`, `displayed_at`, `acknowledged_at`, `failed_at`).
- Sets `alert_runtime` defaults to **30s repeat** and **60s manager escalation**, plus secure hashed `kiosk_pin_hash`.
- Adds `table-service`, `delivery-ready`, and cross-device `order-acknowledged` jobs.

---

## 4. Generating Signed APK & AAB via GitHub Actions

1. **Create an Android Release Keystore (once, on any computer with JDK or OpenSSL/keytool):**
   ```bash
   keytool -genkeypair -v -keystore delhi-delicious-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias delhidelicious
   ```
   Back up `delhi-delicious-release.jks` securely! You must use the same keystore for future updates.
2. **Base64-encode files for GitHub Secrets:**
   - PowerShell:
     ```powershell
     [Convert]::ToBase64String([IO.File]::ReadAllBytes("google-services.json"))
     [Convert]::ToBase64String([IO.File]::ReadAllBytes("delhi-delicious-release.jks"))
     ```
3. **Add GitHub Repository Secrets** (*Settings → Secrets and variables → Actions*):
   - `FIREBASE_GOOGLE_SERVICES_JSON_B64`
   - `ANDROID_KEYSTORE_B64`
   - `ANDROID_KEYSTORE_PASSWORD`
   - `ANDROID_KEY_ALIAS` (`delhidelicious`)
   - `ANDROID_KEY_PASSWORD`
4. **Run Workflow:**
   - Go to **Actions → Build Android APK & AAB → Run workflow**.
   - Download the artifact ZIP containing:
     - `app-release.apk` (install directly on restaurant tablets & phones)
     - `app-release.aab` (for optional future Google Play Store upload)

---

## 5. Restaurant Tablet & Phone Installation & Setup

1. **Install APK:**
   - Download `app-release.apk` onto the device and open it. Allow **Install unknown apps** when prompted.
2. **First Login & Permissions:**
   - Sign in with the staff/kitchen/manager account.
   - Allow **Notifications** when prompted.
   - Open **Settings → Notifications** in the admin panel and verify status shows **Native Android device registered (FCM)**.
3. **Mandatory Battery & Background Configuration (Per Device):**
   - Tap **Battery Optimization Settings** in the admin panel (or open *Android Settings → Apps → Delhi Delicious → Battery*) and choose **Unrestricted**.
   - **Samsung:** *Device Care → Battery → Background usage limits* → add **Delhi Delicious** to **Never auto sleeping apps**.
   - **Xiaomi / Redmi / POCO (MIUI / HyperOS):** Enable **Autostart** and set Battery Saver to **No restrictions**.
   - **Oppo / Realme / OnePlus:** Enable **Allow background activity** and **Allow auto-launch**.
4. **KDS Kitchen Tablet Lock / Kiosk Setup:**
   - Owner/Manager sets a **6-digit Kitchen Manager PIN** under **Admin → Settings → Notifications**.
   - On the kitchen tablet, sign in with the `kitchen` account and open `/admin/kds`.
   - KDS automatically locks screen awake (`FLAG_KEEP_SCREEN_ON`) and activates Immersive Kiosk Mode.
   - **Optional Dedicated Managed Device (True Lock Task Mode):** If using a dedicated kitchen Android tablet with zero apps other than Delhi Delicious, factory-reset the tablet and provision it as Device Owner via ADB (or your MDM) so `DevicePolicyManager.setLockTaskPackages` enables full hardware-button locking:
     ```bash
     adb shell dpm set-device-owner pl.delhidelicious.admin/.kiosk.KdsDeviceAdminReceiver
     ```
   - To exit Kiosk Mode on the tablet, tap **Kiosk Lock** (top bar) and enter the **6-digit Kitchen PIN** or any **Manager/Owner email & password**.

---

## 6. Updating the App

- **Web/UI/Notification Schedule Changes:** Deploy normally to Vercel — the Android app loads live UI updates automatically with **no APK reinstall required**.
- **Native Android Code Changes** (icons, alarm audio, native plugins): Bump `versionCode` / `versionName` in `android/app/build.gradle`, re-run the GitHub Actions workflow, and install the new signed `app-release.apk` over the existing app (all logins and settings are preserved).

---

## 7. Known Android OS Limitations (Documented)

- **Force Stop (`Force Stop` in System Settings):** Android completely blocks background services and FCM delivery for force-stopped apps until a user manually launches the app icon again. Staff should never force-stop the app.
- **Manufacturer Aggressive Battery Killers:** Some budget Chinese-ROM tablets ignore standard Android exemptions unless *Autostart* and *Unrestricted battery* are toggled manually in OEM settings.
- **Do Not Disturb (DND) Override:** Standard notifications respect DND unless the user grants the app DND exception in Android Settings (*Apps → Delhi Delicious → Notifications → Override Do Not Disturb*).
- **Offline Outage:** If the restaurant router has zero internet, remote orders cannot reach the device until network returns; KDS displays cached active tickets safely and automatically reconciles missed orders when internet reconnects.
