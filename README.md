# AetherDrop

AetherDrop is a cross-platform Peer-to-Peer (P2P) file transfer application for **PC (Windows `.exe`)** and **Mobile (Android Capacitor project / PWA)** built with **WebRTC DataChannels**, **Node.js + Socket.io**, and a **Dark Liquid Glass** UI. It streams files up to **10 GB** directly between devices without uploading to cloud storage.

---

## Simple Quick Start (PC & Mobile)

### 1. Windows PC Desktop App (`AetherDrop.exe`)
- Double-click **`AetherDrop.exe`** in the project root (`c:\Users\vinay\Documents\VINAYAK\AetherDrop\AetherDrop.exe`).
- It automatically starts the embedded signaling & UI server on dedicated port **`45678`** (avoiding `5173` / `3000` / `3001` conflicts with other apps), opens AetherDrop in a standalone desktop window, and stops the server cleanly when closed.
- *(Alternative)* Double-click **`Start-AetherDrop.bat`** or run `npm start` to launch in your browser at `http://localhost:45678`.

### 2. Android Mobile App (`.apk`)
The native Android Gradle project is ready in `client/android/` (configured with Camera QR scanning, storage permissions, and local Wi-Fi HTTP/HTTPS support):

- **Option A — Build `.apk` automatically with GitHub Actions (Zero local SDK required):**
  1. Push this repository to GitHub.
  2. Open the **Actions** tab → run **Build Android APK & Windows EXE** (`.github/workflows/build-apk.yml`).
  3. Download **`AetherDrop-Android-APK`** (`app-debug.apk`) and install it on your Android phone.
- **Option B — Build `.apk` locally with Android Studio / JDK 17:**
  ```powershell
  npm run build --prefix client
  npx --prefix client cap sync android
  cd client\android
  .\gradlew.bat assembleDebug
  ```
  Output APK: `client/android/app/build/outputs/apk/debug/app-debug.apk`.
- **Option C — Install directly as a Mobile App (PWA) without compiling an APK:**
  Expose `http://localhost:45678` over HTTPS (e.g. `cloudflared tunnel --url http://localhost:45678` or deploy to Vercel + Render) and tap **Install App** in Chrome (Android) or **Share → Add to Home Screen** in Safari (iOS).

---

## Sharing Files Between PC & Phone on Wi-Fi

1. Open **`AetherDrop.exe`** on your PC and click **Create Server**.
2. AetherDrop automatically detects your PC's Wi-Fi LAN IP (via `/api/server-info`) and embeds `http://<YOUR_PC_IP>:45678/room/AETH-XXXX` into the **QR Code**.
3. On your phone (in the Android app or mobile browser), tap **Join Server → Scan QR Code** and point your camera at the PC's QR code—it connects directly over Wi-Fi!

---

## Project Structure

```text
AetherDrop/
├── AetherDrop.exe               # Compiled Windows desktop launcher (port 45678)
├── Start-AetherDrop.bat         # One-click local browser launcher (port 45678)
├── desktop/
│   ├── AetherDropLauncher.cs    # Native C# Win32 launcher source
│   └── aetherdrop.ico           # Windows executable icon
├── client/                      # Vite + React + TypeScript + Tailwind + Capacitor
│   ├── android/                 # Native Android Studio / Gradle project for .apk
│   ├── public/                  # manifest.webmanifest, sw-download.js, icons
│   └── src/                     # Liquid Glass UI, WebRTC 10GB engine, QR scanner
├── server/                      # Express + Socket.io signaling server (port 45678)
│   └── src/
│       ├── index.js             # Unified server (API + signaling + client static UI)
│       └── rooms.js             # Room code generator & cleanup
└── .github/workflows/
    └── build-apk.yml            # Automated Android APK build workflow
```

---

## Development Scripts

```powershell
# Recompile AetherDrop.exe
npm run build:exe --prefix desktop

# Rebuild frontend & sync to Android project
npm run build --prefix client
npx --prefix client cap sync android

# Run server tests
npm test --prefix server
```
