# Flux

<p align="center">
  <img src="assets/images/favicon.svg" width="120" alt="App Icon" />
</p>

A React Native app for writing and managing blog posts on Markdown-based GitHub-hosted static site generators and Tildeverse/pubnix servers over SFTP/SSH.

Connect to GitHub to create and edit Markdown posts in your repo, or add any pubnix/SSH server over SFTP without requiring GitHub sign-in.

<p align="center">
  <a href="https://apps.obtainium.imranr.dev/redirect?r=obtainium://add/https://github.com/scientiac/flux">
    <img src="https://raw.githubusercontent.com/ImranR98/Obtainium/main/assets/graphics/badge_obtainium.png" alt="Get it on Obtainium" height="60" />
  </a>
</p>

Or grab the latest APK from [Releases](https://github.com/scientiac/flux/releases/latest).

#### Looks

|        |        |        |
| :----: | :----: | :----: |
| ![1](images/dashboard.png) | ![2](images/repos.png) | ![3](images/assets.png) | 
| ![4](images/settings.png) | ![5](images/editor.png) | ![6](images/preview.png) | 

## Why?

My sister didn't want to learn git and GitHub just to post some posts and blogs on her portfolio. So, I wanted to make it easy for her to just write and push to publish, leveraging GitHub pages and static site generators without having to know how they work under the hood. 

And importantly, without having to pay a subscription to something not very essential while struggling to sustain life as a student.

## SFTP / Pubnix Support

Flux also supports browsing, editing, and managing files directly on pubnix and SSH servers over SFTP (kept completely separate from GitHub flows). See [`sftp.md`](sftp.md) for implementation details.

- **Editing & ASCII art parity**: Uses [Joon](https://github.com/scientiac/joon)'s exact **JetBrains Mono** setup (`fontSize: 14`, `lineHeight: floor(fontSize * 1.31)`, `letterSpacing: 0`, `includeFontPadding: false`) with horizontal scrolling identically across both editor and live preview modes (`.gmi` Gemtext and monospace files like `gophermap`, `.plan`, `.project`, and Spartan), plus a quick-insert syntax bar (`H1`–`H3`, `=>`, ```` ``` ````, `>`, `*`).
- **Improved card previews**: Gemtext snippets include preformatted/ASCII blocks and secondary headings, Markdown files reuse frontmatter stripping, plain-text/ASCII snippets render in monospace, and uncached files show clean human-readable sizes.
- **Navigation & context**: Unified sites list with `Continue Writing` hero tracking across both GitHub repos and SFTP servers, an inline editable breadcrumb path bar (edit on tap, navigate on Enter, cancel with `×`), a `..` parent directory chip, and preserved active directory context across opening/closing files and reconnects.
- **Quick commands & terminal drawer**: A console FAB (beside the open-link button, above New File) runs SSH commands bound directly to the active SFTP directory, with quick-insert presets, saved history, error-only toast notifications, and an expandable monospace terminal output drawer that stays collapsed by default.
- **Security & reliability**: Ed25519 key generation/import or password auth stored only in `expo-secure-store`, strict TOFU host-key pinning with mismatch protection, complete masking of SSH and host keys in Settings after setup, atomic temp-file + rename saves, silent auto-reconnect on dropped connections, and pre-save remote timestamp conflict warnings.

## Development (Expo Go)

```sh
npm ci
npx expo start --go --tunnel   # --tunnel because the phone can't reach WSL2 directly
```

Open the URL from inside the Expo Go app (its own QR scanner), not the phone camera. For GitHub login, set the OAuth App's callback URL to the `exp://…` redirect URI printed in the terminal, and set it back to `flux://` before installing a release APK. Material You colours aren't available in Expo Go; the app falls back to the default palette there. The native SFTP module requires a dev client or release APK (not Expo Go).

## Building

Flux builds on GitHub Actions; no Expo/EAS account is needed. See [`.github/workflows/android.yml`](.github/workflows/android.yml).

- **Push to `master`**: builds a signed APK. If the `version` in `app.json` hasn't been released yet, it's published automatically as GitHub Release `vX.Y.Z` (the tag is created for you). Pushes that don't change the version only build.
- **Pull requests**: build only; the APK is attached to the workflow run.
- **Tag `vX.Y.Z`** (optional): builds and publishes that version.

To ship an update, bump `version` and `android.versionCode` in `app.json` and push:

```sh
git commit -am "chore!(version): 2.0.1" && git push
```

`android.versionCode` must increase with every release. The convention is `major*10000 + minor*100 + patch` (2.0.0 → 20000).

### Signing

Release APKs are signed by an Expo config plugin ([`plugins/withReleaseSigning.js`](plugins/withReleaseSigning.js)) that reads the key from these env vars or Gradle properties:
`FLUX_KEYSTORE_PATH`, `FLUX_KEYSTORE_PASSWORD`, `FLUX_KEY_ALIAS`, `FLUX_KEY_PASSWORD`.

1. Get a keystore:
   - **Keep existing installs updatable:** download the keystore EAS used, via `npx eas-cli credentials -p android` → *Keystore* → *Download existing keystore*. Android only installs an update when it's signed with the same key.
   - **Or start fresh:** `./scripts/create-keystore.sh`. Anyone with an EAS-signed build then has to uninstall it once.
2. Add the repository secrets `ANDROID_KEYSTORE_BASE64` (`base64 -w0 your.jks`), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`.

Back up the keystore and its password: if you lose them, you can never ship an update to existing installs again.

### Local build

```sh
npm ci
npx expo prebuild -p android --clean
# put FLUX_* in ~/.gradle/gradle.properties, or export them
cd android && ./gradlew assembleRelease
# → android/app/build/outputs/apk/release/app-release.apk
```

For development, run `npx expo run:android`.
