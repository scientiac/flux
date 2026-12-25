# SFTP / SSH Implementation in Flux

Flux supports connecting to **pubnix / SSH servers** over SFTP alongside GitHub repositories. You can browse your remote home directory (default `~`) and create, rename, delete, and edit any text file—`.gmi` (Gemtext), `gophermap`, `.plan`, `.project`, Spartan files, `.md`, etc.

This feature is isolated inside `modules/sftp-client/` and `src/sftp/`, with minimal changes to the rest of the app. It does not require GitHub sign-in, does not add any npm dependencies, does not change `app.json` or release signing, and adds no extra Android permissions.

---

## File Map

### Native Android Module (`modules/sftp-client/`)
Compiled automatically via Expo autolinking (`expo-module.config.json`). Not present in Expo Go or web.

- `modules/sftp-client/package.json` — Local package metadata (`flux-sftp-client`).
- `modules/sftp-client/expo-module.config.json` — Registers `expo.modules.fluxsftp.FluxSftpModule` on Android.
- `modules/sftp-client/src/index.ts` — Safe JS wrapper using `requireOptionalNativeModule('FluxSftp')`. Returns `null` if the native module isn't built in (so Expo Go never crashes).
- `modules/sftp-client/android/build.gradle` — Pulls in `com.github.mwiede:jsch:2.28.9`, `org.bouncycastle:bcprov-jdk18on:1.84` (needed for Ed25519/Curve25519 on Android `minSdk 31`), and `kotlinx-coroutines`.
- `modules/sftp-client/android/consumer-rules.pro` — R8/ProGuard keep rules for JSch + BouncyCastle and `-dontwarn` rules for optional desktop-only JSch classes (`jna`, `log4j`, `slf4j`, `junixsocket`, `jgss`).
- `modules/sftp-client/android/src/main/AndroidManifest.xml` — Empty manifest (uses the app's existing `INTERNET` permission).
- `modules/sftp-client/android/src/main/java/expo/modules/fluxsftp/FluxSftpModule.kt` — All native SSH/SFTP work, run on `Dispatchers.IO`.

### TypeScript Layer & Screens (`src/sftp/`)
- `src/sftp/types.ts` — Shared types (`SftpAccount`, `SftpEntry`, `SftpAuthMethod`, `HostFingerprint`, `SftpCredentials`) and typed errors (`SftpUnavailableError`, `HostKeyUntrustedError`, `HostKeyMismatchError`).
- `src/sftp/store.ts` — Account CRUD + reactive `useSftpAccounts()` hook.
  - Non-secret server metadata lives in `AsyncStorage` (`flux_sftp_accounts_v1`).
  - Secrets (private key, passphrase, password) live **only** in `expo-secure-store` (`flux_sftp_cred_<id>_<kind>`).
- `src/sftp/hostKeys.ts` — Pins server `SHA256:...` host-key fingerprints in `expo-secure-store` (`flux_sftp_hostkey_<host>_<port>`).
- `src/sftp/path.ts` — Normalizes remote POSIX paths, expands `~`, validates filenames (allows dotfiles like `.plan` and extensionless names like `gophermap`), and blocks `..` traversal outside the configured base directory.
- `src/sftp/redact.ts` — Strips passwords, passphrases, and `-----BEGIN ... PRIVATE KEY-----` blocks from error messages.
- `src/sftp/client.ts` — High-level SFTP calls (`probeHostKey`, `generateEd25519KeyPair`, `ensureConnected`, `trustHostKey`, `listDir`, `readFile`, `writeFile`, `makeDir`, `renamePath`, `deleteEntry`, `disconnect`, `disconnectAll`). Also keeps an in-memory LRU cache of recently opened files (60 max, 2 MB file size limit) and disconnects on `AppState` background/inactive.
- `src/sftp/preview.ts` — Lightweight Gemtext (`.gmi`) parser, card snippet helper (`gemtextSnippet`), and `<GemtextPreview />` component (written with `React.createElement` so the file stays `.ts`). Opens `http`, `https`, `gemini`, `gopher`, `spartan`, `finger`, and `mailto` links.
- `src/sftp/adapter.ts` — Minimal `SourceProvider` / `SourceEntry` / `SourceDescriptor` interface used by `createSftpProvider(accountId)` in `client.ts`.
- `src/sftp/index.ts` — Re-exports the `src/sftp/` modules.
- `src/sftp/screens/HostKeyDialogs.tsx` — Two reusable dialogs:
  - `HostKeyTrustDialog` — First-connect prompt to verify and pin a server's SHA-256 fingerprint.
  - `HostKeyMismatchDialog` — Blocks connection when a server's fingerprint changes, showing pinned vs. received side-by-side (hold-to-replace if the admin intentionally rotated keys).
- `src/sftp/screens/SftpSetupScreen.tsx` — Add/edit server screen (display name, host, port `22`, username, base directory default `~`, optional Site URL, SSH key generate/import or password, default monospace toggle, pinned fingerprint viewer/reset, Test connection, Remove server).
- `src/sftp/screens/SftpBrowserScreen.tsx` — Directory browser reusing Flux's existing `TopBar`, `SearchField`, `PostCard`, `FolderChip`, `ItemMenu`, `ConfirmDialog`, and `ExpressiveFab`. Creates files with the exact name entered (never forces `.gmi`), shows dotfiles by default.

### Route Wrappers & Minimal App Edits
- `app/sftp-setup.tsx` — 1-line re-export of `SftpSetupScreen`.
- `app/sftp.tsx` — 1-line re-export of `SftpBrowserScreen`.
- `app/edit.tsx` — Handles `flux://edit?host=<host>&path=<remotePath>` deep links, finds the matching configured server by host, and redirects to the editor.
- `lib/file-types.ts` — Added `'gemtext'` file kind for `.gmi` / `.gemini` and included it in `isEditable`. Dotfiles and extensionless files already classify as `'text'` (editable).
- `app/index.tsx` — Loads SFTP accounts alongside GitHub repos; shows a standalone "Add SFTP / Pubnix Server" button on the signed-out screen; renders Flux's monochrome icon (`assets/images/android-icon-monochrome.png`) instead of the feather icon; lets users use SFTP without signing into GitHub.
- `app/add-repo.tsx` — Adds an "Add SFTP / Pubnix Server" card at the top of the list.
- `app/editor/[path].tsx` — Adds an optional `?sftp=<accountId>` mode:
  - When `sftp` param is **absent**: existing GitHub/draft behavior is unchanged.
  - When `sftp` param is **present**: reads/writes directly over SFTP (no GitHub commit dialog, no Assets tab, no "Save as draft"), uses local autosave keyed by `sftp:<accountId>::<path>`, shows host-key dialogs if needed, and falls back to `/sftp?id=<accountId>` on back/discard if opened cold from a deep link.
  - Adds a **monospace toggle** button in the top bar for all SFTP files and all `.gmi` files.
  - Renders `<GemtextPreview />` on the Preview tab for `.gmi` files.

---

## How It Works (Runtime Flow)

1. **Setup / Key Auth:**
   - User adds a server (default base dir `~`).
   - Either generates an Ed25519 keypair natively (OpenSSH v1 private key + copyable `ssh-ed25519 ...` public key), imports an existing key file/text, or enters a password (supports both `password` and `keyboard-interactive`).
   - Private keys are loaded straight from memory into JSch (`addIdentity`) and never written to disk; credential byte arrays are zeroed in `finally`.

2. **Host Key Verification (TOFU):**
   - `StrictHostKeyChecking` is always `yes`.
   - On first connect, `probeHostKey` connects with `PreferredAuthentications=none`, grabs the server host key, and aborts before sending any credentials. The user taps **Trust & pin**.
   - On every later connect, the presented fingerprint is compared in constant time (`MessageDigest.isEqual`) against the pinned value in `expo-secure-store`. If it differs, the handshake aborts with `HOST_KEY_MISMATCH`.

3. **Connection Reuse & Backgrounding:**
   - `FluxSftpModule` pools one `Session` + `ChannelSftp` per account, guarded by a per-session `Mutex` (JSch channels aren't thread-safe).
   - Sessions are reused across list/read/write/mkdir/rename/delete calls, auto-retried once if dropped, closed after 90 seconds idle, and closed immediately when the app goes to `background` or `inactive` (and on `OnDestroy`).

4. **Atomic Writes:**
   - Saves upload UTF-8 bytes to `.flux-tmp-<random>-<filename>` in the **same** directory, then call `channel.rename(tmp, target)` (`mwiede/jsch` uses `posix-rename@openssh.com` automatically when supported).
   - If the server rejects overwriting on rename, it only removes the target after the temp upload has already completed, then renames into place. Any failed temp file is cleaned up.

5. **Path Safety:**
   - `~` is expanded using `channel.home` on first connect and cached as `resolvedBaseDir`.
   - Both JS (`src/sftp/path.ts`) and Kotlin (`resolveAndGuard`) normalize paths and reject anything escaping `resolvedBaseDir` or containing NUL bytes.

6. **Lazy Directory Listing & Caching:**
   - Only the opened directory is fetched (`channel.ls`), never a recursive tree crawl.
   - Symlinks to directories are followed via `stat` so linked folders work.
   - Opened files are cached in memory (not on disk, aside from temporary unsaved edits in Flux's existing `lib/autosave.ts`).

---

## Current Limitations / Not Yet Implemented

- No binary/image upload or download over SFTP (text editor only; max file size 2 MB).
- No offline queue/outbox for SFTP (unlike GitHub's `lib/repo-store.ts`). Saves go directly to the server and keep unsaved text in autosave on failure.
- No recursive search across subdirectories (search filters the currently opened directory).
- No iOS native module implementation (Android only; `FluxSftpNative` safely returns `null` elsewhere).
- `SftpSetupScreen` and `SftpBrowserScreen` do not currently show/edit permissions (`chmod`).

---

## Build & CI Notes

- Version bumped to `2.10.0` (`android.versionCode: 21000`).
- Local Android Gradle build runs in GitHub Actions (`.github/workflows/android.yml`), which runs `npx expo prebuild --platform android --clean --no-install` and `./gradlew assembleRelease`.
- `consumer-rules.pro` is merged automatically by AGP into the release R8 pass.

---

## How to Remove SFTP Cleanly

1. Delete:
   - `src/sftp/`
   - `modules/sftp-client/`
   - `app/sftp.tsx`
   - `app/sftp-setup.tsx`
   - `app/edit.tsx`
2. Revert the small SFTP blocks in:
   - `lib/file-types.ts` (remove `'gemtext'` if you don't want `.gmi` support either)
   - `app/index.tsx`
   - `app/add-repo.tsx`
   - `app/editor/[path].tsx`
