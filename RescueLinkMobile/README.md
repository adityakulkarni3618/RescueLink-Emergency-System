# RescueLinkMobile (React Native / Expo)

Mobile field client for RescueLink patients, ambulance paramedics, and dispatch drivers.

## Prerequisites

- Node.js `>= 20`
- Expo CLI / EAS CLI (`npm install -g eas-cli`)
- Physical Android device for GPS drive testing & BLE oximeter validation (GPS/background services do not reflect real signal quality on emulators).

---

## 1. Environment Configuration

Copy `.env.example` (or create `.env`) before local testing or EAS builds:

```bash
cp .env.example .env
# Set your deployed backend URL:
# EXPO_PUBLIC_SERVER_URL=https://your-rescuelink-backend.onrender.com
```

`src/config/api.ts` reads `EXPO_PUBLIC_SERVER_URL` via Expo public env injection and falls back to `http://localhost:5000` only in local development.

---

## 2. Typecheck & Project Health Verification

Run these checks locally before submitting an EAS build:

```bash
cd RescueLinkMobile
npm install
npx tsc --noEmit
npx expo-doctor
```

---

## 3. Building the Preview Android APK via EAS

EAS build profiles are defined in [`eas.json`](./eas.json):

- `development`: Internal dev client
- `preview`: Installable Android `.apk` (`distribution: internal`, `buildType: apk`)
- `production`: Signed Play Store `.aab` (`app-bundle`)

Steps to generate the preview APK on your machine:

```bash
cd RescueLinkMobile

# 1. Authenticate with your Expo account
npx eas login

# 2. Link this directory to your EAS project (first time only; populates extra.eas.projectId in app.json)
npx eas init

# 3. Set your backend URL secret/env if overriding eas.json default
npx eas env:create --name EXPO_PUBLIC_SERVER_URL --value https://your-backend-url --environment preview

# 4. Trigger cloud Android APK build
npx eas build --platform android --profile preview
```

Once complete, EAS prints a download URL and QR code to sideload the APK onto Android test devices.

---

## 4. Paramedic Background GPS & `GPSProvider` Truth States

`src/screens/paramedic/ActiveIncidentScreen.tsx` + `src/services/gpsProvider.ts` implement strict `GPSProvider` telemetry rules:

- Explicit runtime requests for **Device Location Services**, **Foreground Location**, and **Background Location ("Allow all the time")**, with a direct **Open Settings** recovery action when denied.
- Zero coordinate fabrication: if permissions are denied, services are disabled, or no GPS fix has been received yet, coordinates remain `null` and telemetry status shows `UNAVAILABLE`.
- Staleness detection: if no new fix arrives for `> 15s`, UI & status transition from `LIVE` to `STALE`.
