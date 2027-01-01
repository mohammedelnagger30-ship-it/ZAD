# قُرّة (Qurra) — Quran & Daily Worship App

An offline-first Islamic app for Quran memorization, daily worship tracking, prayer times, and hadith library. The entire UI is in Arabic with full RTL support.

## Features

### Quran Reader (Offline)
- Browse by surah, juz, or page
- Adjustable font size for Quran text (Amiri font)
- Bookmark individual ayahs
- Listen to complete surahs or select and repeat a specific ayah with multiple reciters
- Download selected reciter/surah combinations for offline audio playback
- **Hifz Mode**: Select an ayah range, hide text to test yourself, or hide word-by-word

### Hifz Planner & Schedule
- Create multiple plans for new memorization (حفظ) and review (مراجعة)
- Choose days of the week and time for each plan
- Auto-suggest a plan from a goal (e.g., "finish Juz 30 in 2 months")
- Home screen shows today's tasks

### Daily Confirmation
- Confirmation cards: "هل حفظت؟ / هل راجعت؟" with ✅ Done, ❌ Couldn't, ⏰ Snooze (15/30 min)
- Rate memorization strength: ضعيف / متوسط / قوي for spaced repetition
- Missed tasks are marked at end of day

### Prayer Tracking
- Offline prayer times calculated using the [adhan](https://github.com/batoulapps/adhan-js) library
- 12 calculation methods (Egyptian General Authority default)
- Asr madhab selection (Shafi/Hanafi)
- Qibla direction
- Track 5 daily prayers: in time / late (qada) / missed
- Track Sunnah prayers: Witr, Duha, Rawatib
- Weekly/monthly prayer commitment stats
- Pre-prayer reminders (configurable)

### Hadith Library (Offline)
- Nine downloadable Arabic collections (about 36,064 hadiths in the upstream catalog), including Sahih al-Bukhari, Sahih Muslim, the four Sunan, Muwatta Malik, and two Forty-Hadith collections
- Browse by collection and section, with clear source, numbering, and source-provided grading
- Full-text Arabic search across downloaded books (diacritics-insensitive), with filters and paged results
- Favorites and offline reading
- Hadith of the day

The catalog is limited to collections published by the configured data source; it is not a claim to include every narration or hadith book. Grading and section titles are shown as supplied by the source and are not inferred by the app.

### Progress & Motivation
- Streak counter
- 30-day calendar heatmap
- % of Quran memorized
- Weekly prayer stats
- Achievement badges

### Settings
- Theme: light / dark / system
- Four coordinated color palettes: emerald, ocean, lilac, and sand
- Notification sounds toggle
- Adhan sound toggle
- Snooze duration
- Pre-prayer reminder minutes
- Prayer calculation method & madhab
- Location selection (city presets or auto)
- Quran font size
- Export/import backup as JSON

## Tech Stack

- **React 18** + **Vite** + **TypeScript**
- **Tailwind CSS** for styling with green/gold Islamic theme
- **Dexie** (IndexedDB) for offline-first local data storage
- **Supabase Auth + Postgres** for optional email/password accounts and per-record sync
- **adhan** library for offline prayer time calculations
- **@capacitor/local-notifications** for scheduled reminders
- **vite-plugin-pwa** for PWA support (service worker, offline caching)
- **Capacitor** for wrapping as a native Android/iOS app
- **Lucide React** for icons
- Arabic fonts: Amiri (Quran), Cairo/Tajawal (UI)

## Design System

- Identity: emerald/gold on a warm ivory surface, with a fully defined dark palette.
- Direction: Arabic RTL is the default; use logical CSS properties (`inline`, `block`, `start`, `end`) where layout has to adapt.
- Components: reuse `Card`, `Button`, `Badge`, `PageHeader`, and `SectionHeader` from `src/components/ui.tsx`.
- Tokens: prefer `--primary-*`, `--accent-*`, `--text-*`, `--surface-*`, and `--border` before ad-hoc colors.
- Icons: use Lucide React consistently; avoid emoji as interface icons.
- Interaction: keep touch targets at least 44px, preserve visible focus, and honor `prefers-reduced-motion`.
- Versioning: `package.json` is the local version source for web and Android builds; Android derives `versionCode` from `MAJOR.MINOR.PATCH`. Tagged releases override both from the tag, which must be newer than the package version. UI labels use `getAppVersion()` from `src/utils/appVersion.ts`.

## Project Structure

```
src/
├── components/         # Shared UI components
│   ├── BottomNav.tsx   # Bottom navigation bar
│   ├── Onboarding.tsx  # First-run onboarding flow
│   └── ui.tsx          # Card, Button, Badge, etc.
├── data/               # Static data (bundled offline)
│   ├── hadiths.ts      # Hadith collections
│   ├── quranText.ts    # Quran ayah text (Uthmani)
│   └── surahs.ts       # 114 surah metadata + juz/page mapping
├── db/
│   └── database.ts     # Dexie schema & settings
├── hooks/
│   └── useApp.ts       # Settings, theme, navigation hooks
├── screens/            # App screens
│   ├── HomeScreen.tsx
│   ├── QuranScreen.tsx
│   ├── PlannerScreen.tsx
│   ├── PrayerScreen.tsx
│   ├── HadithScreen.tsx
│   ├── ProgressScreen.tsx
│   └── SettingsScreen.tsx
└── utils/              # Business logic
    ├── dateUtils.ts
    ├── notifications.ts
    ├── prayerTimes.ts
    ├── prayerTracker.ts
    └── taskManager.ts
```

## Development

```bash
npm install
npm run dev        # Start dev server
npm run build      # Build for production
npm run typecheck  # Type checking
```

## Building the Android APK with Capacitor

### Prerequisites
- [Node.js](https://nodejs.org/) 22+
- [Android Studio](https://developer.android.com/studio) with Android SDK
- Java JDK 21+ (what Capacitor 8 and the CI workflow use)

### Steps

1. **Build the web app:**
   ```bash
   npm run build
   ```

2. **Add the Android platform:**
   ```bash
   npx cap add android
   ```

3. **Sync web assets to the native project:**
   ```bash
   npx cap sync android
   ```

4. **Open in Android Studio:**
   ```bash
   npx cap open android
   ```

5. **Build the APK in Android Studio:**
   - Go to **Build → Build Bundle(s) / APK(s) → Build APK(s)**
   - The debug APK will be generated at `android/app/build/outputs/apk/debug/app-debug.apk`

6. **For a release APK:**
   - Generate a signing key:
     ```bash
     keytool -genkey -v -keystore hifzi.keystore -alias hifzi -keyalg RSA -keysize 2048 -validity 10000
     ```
   - Configure `android/app/build.gradle` with the keystore
   - Go to **Build → Generate Signed Bundle / APK**

### Notification Permissions on Android

The app requests notification permissions during onboarding. For reliable scheduled reminders:

- **Exact alarm permission**: Android 12+ requires `SCHEDULE_EXACT_ALARM` permission (already in Capacitor Local Notifications plugin)
- **Battery optimization**: Users should disable battery optimization for the app in Settings → Apps → قُرّة → Battery → Unrestricted

### Building for iOS

1. ```bash
   npx cap add ios
   npx cap sync ios
   npx cap open ios
   ```
2. Configure signing in Xcode
3. Build and run on device or simulator

## Offline Data and Account Sync

App data is stored locally using IndexedDB (via Dexie), so the app remains usable offline:
- Plans, daily tasks, bookmarks
- Prayer records, sunnah tracking
- Hifz progress, hadith favorites
- Downloaded recitation audio and verse timings
- App settings

The Quran text and hadith collections are bundled as static data in the app — no network access needed after installation.

When Supabase is configured and a user signs in, account data is synchronized record by record between that user's devices. Local rows are retained offline and queued changes upload when connectivity returns. On first account use, existing local records are uploaded; records with the same stable ID use the latest modification timestamp, and deletions are synchronized as tombstones.

### Supabase setup

1. Copy `.env.example` to `.env.local` and set `VITE_SUPABASE_URL` and the project's **anon/publishable** key. These are client-side values; never put a Supabase `service_role` key in a `VITE_` variable or APK.
2. Run these in the Supabase SQL Editor before signing in, in order:
   - `supabase/migrations/20261005000000_user_record_sync.sql` — the sync tables, RLS and the owner-scoped write RPC.
   - `supabase/migrations/20261005010000_sync_adhkar_state.sql` — adds the adhkar counters to the synced set. A device running an older build must not meet a record it cannot name, so run this before that build is replaced.
   - `supabase/migrations/20261019000000_sync_khatmah_hifz_reviews.sql` — adds the reading plan (`khatmah`) and the memorisation schedule (`hifzReviews`) to the synced set, so both follow the account across devices instead of restarting per device. Same rule as above: run it before that build ships.
3. Keep Row Level Security enabled. The migrations restrict reads to the authenticated owner and permit writes only through an authenticated, owner-scoped RPC.
4. Configure email confirmation and redirect URLs in Supabase Auth for the deployed web app if email confirmation is enabled.

The app includes no Supabase credentials in source control. Builds without the two Vite environment variables continue to use local-only mode.

### Admin dashboard

An allow-listed account that signs in from the ordinary sign-in screen lands on the admin dashboard instead of the app: total accounts, accounts active in the last 7/30 days, new sign-ups, app opens, and entries made **without an account** — counted through a random per-device id that carries no personal data (one counted open per identity every 30 minutes, client and server both enforce it).

1. Open `supabase/migrations/20261015000000_admin_dashboard.sql`, replace `admin@example.com` in the final `INSERT` with the address you will sign in with, and run the file in the Supabase SQL Editor.
2. Run `supabase/migrations/20261016000000_track_app_open_limits.sql`. The anon key ships inside the published APK, so `track_app_open` is callable by anyone — and a guest's only identity is a device id the caller picks. Without this second file nothing stops minting unlimited ids: unbounded rows and a completely poisoned guest count. The file caps anonymous opens per network address and per device, and prunes events older than 180 days.
3. Create that account from the app's sign-in screen (sign up → confirm the email → sign in). Listing the address in `public.admin_emails` is the entire gate; every other account, including yours before the edit, gets the normal app.
4. To grant or revoke later, without touching code:
   ```sql
   insert into public.admin_emails (email) values ('someone@example.com');
   delete from public.admin_emails where email = 'someone@example.com';
   ```

Reading the numbers always goes through the `admin_stats()` function, which refuses anyone not on the list; both tables are closed to clients by RLS with no policies. From the dashboard, «فتح التطبيق» opens the ordinary app, and Settings → الحساب offers «لوحة الإدارة» to come back — no sign-out needed. Counts start from the moment the migration runs: opens recorded before it do not exist.

### GitHub releases and APK updates

Releases are cut on demand, not by pushing to `main`. The `Android APK release` workflow runs when a `vMAJOR.MINOR.PATCH` tag is pushed, or manually from the GitHub Actions tab with a version — a plain push publishes nothing, because run-numbered `v1.0.N` tags were filling the releases page with a build per commit. Whichever way it starts, a `verify` job runs first and the build waits for it: the release used to publish an APK while CI was red on that very commit, the two workflows sharing no gate. It then builds the signed APK and publishes it as a public GitHub release. In-app update checking reads the latest public GitHub release, then the `AppUpdater` Android plugin downloads the APK inside the app (progress bar, cancel) and hands it to the system installer; the user confirms the install in Android, granting "install unknown apps" for this app once if needed. Opening the release URL in the device browser remains as a fallback.

1. Create the stable release key once with `powershell -ExecutionPolicy Bypass -File scripts\create-release-key.ps1`. Back up both ignored files `android\app\zad-release.jks` and `android\app\keystore.properties` securely. Never replace or lose this key.
2. Authenticate `gh` with `gh auth login`, then run `powershell -ExecutionPolicy Bypass -File scripts\configure-github-release-secrets.ps1`. It uploads signing secrets and the Supabase build configuration without printing their values.
3. Push completed changes to `main`. CI runs there, but nothing is published: a release happens only when you push a `vMAJOR.MINOR.PATCH` tag or start the workflow manually from the GitHub Actions tab with a version.

The existing distributed APKs are debug-signed and cannot be upgraded in place with the new release key. Users must back up their app data, uninstall the old build once, and install the first release APK. Every later release signed with this preserved key can be installed as an update without removing app data.

## Backup & Restore

Use Settings → Backup to export all data as a JSON file. Import to restore on a new device.

## Testing

This project uses [Jest](https://jestjs.io/) with `ts-jest` for unit testing.

```bash
# Run all tests
npm test

# Run tests with coverage report
npx jest --coverage

# Run a specific test file
npx jest src/utils/__tests__/dateUtils.test.ts
```

Tests are located alongside their source files in `__tests__/` directories:
- `src/utils/__tests__/` — utility function tests
- `src/components/__tests__/` — component tests

## Contributing

1. **Fork** the repository
2. **Clone** your fork locally
3. **Install** dependencies: `npm install`
4. **Create** a feature branch: `git checkout -b feature/my-feature`
5. **Make** your changes
6. **Run** linting: `npm run lint`
7. **Run** tests: `npm test`
8. **Build** to verify: `npm run build`
9. **Commit** your changes with a descriptive message
10. **Push** to your fork and **open a Pull Request**

### Code Style

- The project uses **ESLint** for linting (`npm run lint`). There is no formatter installed; keep the surrounding style by hand.
- Arabic text is used for UI labels, written inline in the component that shows it — there is no string table. Keep a label next to the markup it belongs to, and keep user-facing wording in Arabic.

## CI / CD

This project uses **GitHub Actions** for continuous integration. On every push and pull request to `main`/`master`, two jobs run:

1. **Web (verify)** on `windows-latest`, against Node 22 and 24: `npm ci`, then the whole `npm run verify` chain — typecheck, lint, unit tests, the Quran text/data/page/flow/icon/timezone content checks, the production build, and the PWA precache asset audit. The Windows runner is deliberate: `check:icons` reads the generated PNGs through PowerShell + System.Drawing, so `verify` does not run on Linux or macOS.
2. **Android (assembleRelease)** on `ubuntu-latest`: `npm run build`, `npx cap sync android`, then `./android/gradlew assembleRelease`, so R8 and the manifest are exercised on every push. No keystore is configured there, so that APK comes out unsigned — the job exists to fail loudly, not to publish.

See [`.github/workflows/ci.yml`](.github/workflows/ci.yml) for details.
