# Congkak Warisan — Release Guide

A traditional Malay *congkak* (mancala) game. The game is a single React app
(`src/App.jsx`) built with **Vite** and wrapped for the app stores with
**Capacitor**, so one codebase ships to both **Google Play** and the **Apple App Store**.

Everything that made the artifact non-portable has been fixed for release:

- `window.storage` (a Claude-artifact-only API) is replaced by `src/storage.js`,
  which uses Capacitor **Preferences** (and `localStorage` as a fallback).
- Fonts are **bundled offline** via `@fontsource` (no Google Fonts CDN call), so
  the app looks correct with no network and collects no third-party data.
- Mobile niceties added: notch-safe viewport, dark status bar, splash screen,
  and Android hardware **back-button** navigation.

The web build is verified to compile (`npm run build` → ~71 KB gzipped) with
Capacitor-ready relative asset paths.

---

## 1. Prerequisites

- **Node.js 18+** and npm.
- **Android:** [Android Studio](https://developer.android.com/studio) (includes the SDK + JDK 17).
- **iOS:** a **Mac** with **Xcode 15+** and CocoaPods (`sudo gem install cocoapods`).
- **Accounts:**
  - Google Play Developer — one-time **$25** fee.
  - Apple Developer Program — **$99/year** (required to ship to the App Store).

You can build/submit Android on Windows, macOS, or Linux. **iOS submission requires a Mac.**

---

## 2. Install & run locally

```bash
npm install
npm run dev        # open the printed http://localhost:5173 in a browser
```

Build the production web bundle any time with:

```bash
npm run build      # outputs to dist/
npm run preview    # serve the production build locally
```

---

## 3. Set your app identity (do this BEFORE adding native platforms)

Edit **`capacitor.config.json`**:

- `appId` — your reverse-domain id, e.g. `com.yourname.congkak`. **This is permanent on the stores; choose carefully.**
- `appName` — the display name (currently `Congkak Warisan`).

The `appId` is baked into the native projects when you create them, so set it first.

---

## 4. Add the native platforms

```bash
npm run build
npx cap add android
npx cap add ios       # Mac only
npx cap sync          # copies the web build + plugins into the native projects
```

Re-run `npx cap sync` (or `npm run sync`) **every time** you change the web code,
add a plugin, or before each release build.

---

## 5. App icon & splash screen

Source art is in `resources/icon.svg`. Ready-made assets are already in `assets/`
(`icon.png` 1024×1024, `splash.png` / `splash-dark.png` 2732×2732). Generate every
platform size from them:

```bash
npm run assets       # runs @capacitor/assets, writes icons/splash into android/ + ios/
```

To restyle the icon, edit `resources/icon.svg`, re-export `assets/icon.png` (1024×1024),
then run `npm run assets` again.

---

## 6. Release on Google Play (Android)

1. Open the project: `npm run open:android` (launches Android Studio).
2. In **`android/app/build.gradle`** set:
   - `applicationId` (must match your `appId`),
   - `versionCode` (integer, **increment for every upload**: 1, 2, 3, …),
   - `versionName` (e.g. `"1.0.0"`).
3. **Create an upload key** (one time):
   ```bash
   keytool -genkey -v -keystore upload-keystore.jks -keyalg RSA -keysize 2048 \
     -validity 10000 -alias upload
   ```
   Keep `upload-keystore.jks` and its passwords **safe and backed up** — losing it
   blocks future updates. Do not commit it to git.
4. In Android Studio: **Build → Generate Signed Bundle / APK → Android App Bundle (.aab)**,
   select your keystore, and build the **release** bundle. Output:
   `android/app/release/app-release.aab`.
5. In the [Play Console](https://play.google.com/console): **Create app**, then fill
   **Store listing**, **Content rating** (this game = *Everyone*; it has no real-money
   gambling — the “wildcard” is a free in-game effect), **Data safety** (declare *no data
   collected* — see `PRIVACY_POLICY.md`), **Target audience**, and **App access**.
6. Create a **Production** (or start with **Internal testing**) release, upload the `.aab`,
   add release notes, **Review**, and **Roll out**.

Google enables Play App Signing automatically; your upload key signs the bundle you upload.

---

## 7. Release on the Apple App Store (iOS — Mac required)

1. Open the project: `npm run open:ios` (launches Xcode on `ios/App/App.xcworkspace`).
2. Select the **App** target → **Signing & Capabilities**:
   - tick **Automatically manage signing**,
   - choose your **Team**,
   - confirm the **Bundle Identifier** matches your `appId`.
3. Set **Version** (e.g. `1.0.0`) and **Build** (increment for every upload).
4. In [App Store Connect](https://appstoreconnect.apple.com): **My Apps → +** to register
   the app and its bundle id.
5. In Xcode pick **Any iOS Device (arm64)**, then **Product → Archive**. When the Organizer
   opens, **Distribute App → App Store Connect → Upload**.
6. Back in App Store Connect, attach the build to a version, fill the listing
   (description, keywords, screenshots, **App Privacy** = *Data Not Collected*, age rating
   *4+*), and **Submit for Review**.

---

## 8. Store-listing assets you’ll need

See `STORE_LISTING.md` for ready-to-paste copy (titles, descriptions, keywords).
You also need:

- **Screenshots** — run the app on a device/emulator and capture the menu, a mid-game
  board, the settings screen, and the game-over screen. Phone screenshots are required;
  tablet screenshots are recommended.
  - Apple wants 6.7″ (1290×2796) and 6.5″ sizes; Google wants 2–8 phone screenshots.
- **Feature graphic (Google, 1024×500)** — optional but recommended.
- **Privacy policy URL** — host `PRIVACY_POLICY.md` somewhere public (GitHub Pages, your
  site) and paste the link into both consoles.

---

## 9. Shipping updates later

1. Change code → `npm run build` → `npx cap sync`.
2. Bump versions: `versionCode`/`versionName` (Android) and Version/Build (iOS).
3. Rebuild the signed AAB / re-archive, upload, submit.

---

## 10. Troubleshooting

- **`@capacitor/assets` install fails downloading `sharp`/libvips** — only happens on
  locked-down networks. On a normal machine it installs fine; otherwise the prebuilt
  `assets/icon.png` and `assets/splash.png` here can be dropped into the native projects
  manually, or generate sizes with any icon tool.
- **White screen in the app** — almost always a non-relative asset path. `vite.config.js`
  sets `base: "./"`; keep it. Re-run `npx cap sync` after every web build.
- **Audio silent until first tap** — intended; mobile browsers block autoplay, so the
  gamelan music starts on the first touch (already handled).
- **Android Gradle/JDK errors** — use the JDK bundled with Android Studio (JDK 17).

---

## 11. Alternatives (if you don’t want native builds)

- **Android only, fastest:** deploy `dist/` as a PWA and wrap it with
  [PWABuilder](https://www.pwabuilder.com/) into a Trusted Web Activity for Play.
- **Full rewrite:** port `App.jsx` to React Native / Expo — more work, not necessary here.

Capacitor (above) is the recommended path: minimal changes, both stores, real native apps.
