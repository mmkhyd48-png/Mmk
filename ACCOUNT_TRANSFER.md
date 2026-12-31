# MMK Enterprises — account migration handoff

Checkpoint: 2026-12-30. This handoff preserves existing storefront and mobile work; it does not alter production code, deployment, release feeds or data.

## Current source

- Website: https://mmkenterprises.in
- Repository: https://github.com/mmkhyd48-png/Mmk (maintainer owns this repo)
- Website main checkpoint: `74bfa9e2b790a94bc3bae3b611872343abb60292`.
- **Current mobile source is also in this repository:** [feature/hosted-capacitor-shell](https://github.com/mmkhyd48-png/Mmk/tree/feature/hosted-capacitor-shell), [commit 37e59f7](https://github.com/mmkhyd48-png/Mmk/commit/37e59f7dafa8bf0b2ebb0a661b580dbf6d8fa0b2), [PR #1](https://github.com/mmkhyd48-png/Mmk/pull/1) into `feature/native-mobile`, not main.
- The formerly referenced LuciferMorningStar733/mmk-enterprises repo was an older project reference; it is not required to resume this current mobile branch.
- README describes the architectural electrical storefront, 3D showroom, switch plate configurator, role-based store manager and A4 Quotation Studio. Website code uses Vinext-related tooling, Next/React, Three, Drizzle, Netlify and Wrangler.

## Mobile application

MMK wants **Shop, Admin and Updates in one main app**, not a separate Store Manager app. The Capacitor hosted shell loads the live site; live site changes appear after reload, while native changes require an app update. Latest Android change previews catalogue PDF and confirms before upload. Tablet test remains outstanding. The Updates tab exists but there is not a verified live signed release feed. Do not publish a release without permission. Old bundled on-device AI and locally stored Project Lists are not included in the hosted shell; the maintainer wants a workable local AI in future.

### Builds verified from GitHub Actions

| Platform | Version | Run | Artifact |
| --- | --- | --- | --- |
| Android debug | 2.0.4, version code 18 | [50333664737](https://github.com/mmkhyd48-png/Mmk/actions/runs/50333664737) | MMK-Enterprises-Android-debug, ID 17242782973 |
| iOS unsigned | 2.0.0, build 14 | [50333652693](https://github.com/mmkhyd48-png/Mmk/actions/runs/50333652693) | MMK-Enterprises-SideStore, ID 17244295127 |

Both built from 37e59f7. Original Action artifact archives were downloaded, SHA-256 matched GitHub's recorded digests, and ZIP integrity passed. Both temporary artifacts expire March 18, 2027 at about 16:04 UTC.

- Android CI artifact: `MMK-Enterprises-2.0.4-CI-debug.apk`, 3,973,039 bytes, SHA-256 `42ba3443fd32ad691967dafa8dd49893080e3b27379d1096cd28c737fc014364`. APK v2 certificate SHA-256 `fee1ce39fd423c039e392bf1497c20bee3c9424b518faf490b0c3d8a9cae16c3` (Android Debug). **Original locally built 2.0.4 APK and its signing certificate have not been recovered.** Do not claim this CI build can upgrade the user's existing install. Compare installed APK certificate with this fingerprint; a different signing key cannot upgrade the same package. Keep keystores and secrets private. 
- iOS unsigned artifact: `MMK-Enterprises-2.0.0-unsigned.ipa`, 476,910 bytes, SHA-256 `bbcb62074d27a24de6b57b151510d488c32f6738e20d0d9b62ac25d2f944d603`. Verified arm64 Mach-O, bundle `in.mmkenterprises.app`, minimum iOS 16.4. No embedded provisioning profile. Needs authorized signing for device testing.
- Physical install and runtime not tested here. The earlier full local CHANGELOG.md was not accessible in the current workspace; do not pretend a reconstructed file is the original. Use branch history and the mobile README as source of record.

Build instructions and limitations: [mobile README](https://github.com/mmkhyd48-png/Mmk/blob/37e59f7dafa8bf0b2ebb0a661b580dbf6d8fa0b2/mobile/README.md). Keep production main and updater unchanged unless authorized.

## Other owner projects

- [Aura MP](https://github.com/mmkhyd48-png/Aura-mp/tree/native/gameplay-controller) — mobile gameplay and multiplayer development.
- [JARVIS assistant continuity](https://github.com/mmkhyd48-png/Aura-mp/blob/native/gameplay-controller/JARVIS_TRANSFER.md).
- [Creative project continuity](https://github.com/mmkhyd48-png/Aura-mp/blob/native/gameplay-controller/CREATIVE_PROJECT_HANDOFF.md).

Account migration cannot automatically transfer deploy credentials, environment variables, databases, cloud connections or private files. Reconnect them via authorized access when needed. No secrets, signing keys or customer records are included in this handoff.

## Durable build copies

Both verified CI binaries are now stored in [transfer/mobile-builds](transfer/mobile-builds/) on this handoff branch, independently of expiring Actions artifacts. These copies are for development/testing, not a release or an assertion of in-place upgrade compatibility.

## Live business data and update-feed boundaries (December 31)

A ChatGPT account switch is not a storefront migration: the storefront's own owner and manager authentication is independent of ChatGPT. Do not reset the existing team accounts, relink hosting, or change production without instruction. The GitHub handoff contains code and build files, not live customer or operational records.

The existing owner-only backup route in the source is [Admin → Team → Download store backup](https://mmkenterprises.in/admin#team). Its JSON export covers products, business settings, inventory, and up to the latest 5,000 orders; it contains sensitive customer records and belongs in private storage only. It does not export quotations, team accounts, or the actual uploaded photo/PDF bytes. A complete disaster-recovery backup would require an authorized current database snapshot, the upload store, and validation of a private restore; no live-store backup was taken for this handoff. The deployed backup UI and Netlify-to-GitHub production linkage are unverified; older configuration notes do not establish the current linkage.

At mobile source commit `37e59f7`, Android Updates requests `releases/latest/download/android-update.json` and opens the GitHub release if a newer version exists; it does not itself install the APK. The public release list was reported empty December 31. The older `mobile-downloads` branch is an earlier build (Android 1.9.3, code 13); backups on this handoff branch are not an active update feed. Before any future release, compare the installed Android signing certificate against the intended signing key and test a data-preserving upgrade. Never publish the CI debug artifact as a signed production update.
