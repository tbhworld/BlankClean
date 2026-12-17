# BlankClean updates

In Settings → Updates, the default is to check for stable releases at launch and every 30 minutes while BlankClean is open. If the device sleeps through a check, the next wake or foreground event catches up. The check uses the public GitHub latest-release API. It sends no vacuum credentials, maps or device IDs. GitHub receives the normal HTTPS request, including the network address. Local network only mode blocks both manual and automatic checks and cancels in-flight transfers.

BlankClean announces a new release when the window is available. If you dismiss the prompt, a blue dot remains. Open Updates to see its size and changes. Background downloads are optional and off by default. Verified downloads live in memory until the app quits. Installation requires confirmation. Closing Settings or starting a cleaning job during the download cancels the pending restart. Return to Updates to confirm again. Older versions without an updater need one manual upgrade.

## Fedora and RPM

An older build such as 1.4.3 can show a second password dialog after the first installation attempt fails. Cancel the prompts. For a manual upgrade, download the matching RPM from [BlankClean Releases](https://github.com/tbhworld/BlankClean/releases), check it against the release checksums, quit BlankClean, then open a terminal in the download folder. For the 1.6.1 x86-64 release, run

```sh
sudo dnf install ./BlankClean-1.6.1-1.x86_64.rpm
```

From 1.6.0 onward, choose **Save RPM** in Updates. BlankClean verifies the Tauri signature, saves the file to Downloads and shows the exact command to use. It never prompts for an administrator password or restarts for an RPM install. DNF may request authentication in the terminal.

The Tauri signature and RPM OpenPGP signature serve different verifiers. BlankClean 1.6.1 has no embedded OpenPGP signature. If local policy requires one, keep signature checking enabled. Use the AppImage or wait for an RPM signed with a trusted key.

## Stable release checklist

1. Set the same stable version in Cargo, the lockfile and Tauri config. Update the platform titles and macOS bundle version. Run Desktop on main.
2. Keep the matching signing key in the repository Actions secret `TAURI_SIGNING_PRIVATE_KEY`. Only the public key belongs in the application. Retain a protected backup. Changing the public key requires a transition release signed by the previous key.
3. Run Draft release using the successful Desktop run ID and plain-text release notes. The workflow signs only validated build outputs in the release job. It generates `latest.json` with OS, architecture, installer type, size, URL and version-bound signatures. The macOS ZIP is for manual installation. Its companion app tarball is for updates.
4. Review the draft, its notes, the six signatures, checksums and manifest. Publish as the latest stable release only after testing. Drafts and prereleases do not trigger updates. For a correction, publish a higher version. Do not replace installers under a published version.

## Local verification

Run `cargo test --release --locked` and `node tests/updates.cjs` with Playwright and Chromium. On macOS, install the pinned signing CLI with `npm ci --prefix .github/sign --ignore-scripts`. After building the app under `build`, run `UPDATE_TEST_APP_DIR=build python tests/update_flow.py`. It uses a temporary key, a loopback server and a disposable target. It rejects modified bytes and incorrect version labels before exercising the real Tauri installer. No production key or published release is needed.
