# MMK Enterprises hosted mobile shell

Android 2.0.0 (version code 14) opens [mmkenterprises.in](https://mmkenterprises.in) directly in Capacitor. The storefront, BOQ and Store Manager use the same HTTPS origin, sessions and CSRF protection as the live browser. Website changes reach the app when the live page reloads. Native changes still require an APK update.

The build packages a local offline page with retry, WhatsApp and call actions. Native Android file inputs support JPEG camera capture where accepted, document selection for images and PDFs, and multiple selection where requested. HTTPS links outside the two MMK hosts and supported contact schemes open externally. The Android back button traverses WebView history. Old bundled-only features, including on-device AI and locally stored Project Lists, are not shipped by this shell. Features present on the live site remain available when online.

## Build and test

Use Node.js 24, JDK 21 and the Android SDK with Platform 36 and Build Tools 36.0.0. Configure `ANDROID_HOME` and `JAVA_HOME` as needed.

```bash
cd mobile
npm ci
npm run build
npm test
npm run android:debug
```

The debug APK is at `android/app/build/outputs/apk/debug/app-debug.apk`. For a phone smoke test, start online, sign in at `/admin`, open Products, choose a photo from camera and gallery, and verify the session survives regular navigation. Check `/boq` image/PDF selection, cancellation, back navigation, WhatsApp and dialing. Relaunch with the network off to exercise the offline page, then reconnect and retry. Test with authorized staff credentials and safe test data.

## Release

The **Android APK** GitHub Actions workflow creates a debug artifact on mobile pull requests and whenever signing secrets are incomplete. Download it from the workflow run’s **Artifacts** section. Signed builds from a manual run or a tag matching `mobile-v<versionName>` publish the APK, its SHA-256 file and `android-update.json` to GitHub Releases.

Configure `MMK_ANDROID_KEYSTORE_BASE64`, `MMK_ANDROID_STORE_PASSWORD`, `MMK_ANDROID_KEY_ALIAS`, and `MMK_ANDROID_KEY_PASSWORD` as Actions secrets. For local signed builds, supply the matching passwords and alias plus `MMK_ANDROID_KEYSTORE` as a keystore file path, sync Android, then run `./gradlew :app:assembleRelease` from `mobile/android`. Preserve the existing signing certificate for in-place upgrades. A differently signed APK cannot replace an existing install using the same package ID. The legacy 1.x in-app updater points to the old distribution branch, so direct users to the new GitHub Release for 2.0.0.

The shared Capacitor config also points future iOS builds at the live site. iOS archiving and device verification require macOS and Xcode and are outside this Android release.
