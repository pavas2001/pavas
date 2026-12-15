# Shine Quotation Android app

This folder holds the Android app for the Shine Sign Makers Quotation Maker (`../shine`). It is a Capacitor app, it works offline, and it opens straight into the quotation maker.

## Download

Download **Shine-Quotation.apk** from the `shine-latest` release:
https://github.com/pavas2001/pavas/releases/download/shine-latest/Shine-Quotation.apk

Open it on your phone. If Android asks, allow installing apps from your browser or files app.

## In the app

- **⬇ Save as PDF** saves the PDF to `Documents/Shine` and opens the share sheet, so you can send it on WhatsApp, Gmail, Drive and so on.
- Backups work the same way.
- Printing isn't available inside the app. To print, save the PDF and print that.
- Quotations are saved on the phone. They are kept separate from the Signbay app and from the browser version.

## How it is built

- `.github/workflows/shine-android.yml` builds the APK on every push that changes `shine-app/` or `shine/`, and puts it on the release above.
- During the build, `node scripts/build-web.js` copies `../shine/shine-quotation.html` into `www/index.html` and adds `www/shine-native.js`, the helper that handles downloads in the app. Changes to the quotation maker therefore reach the app on the next build.
- The app id is `com.shinesignmakers.app` and the app name is "Shine Quotation". The icons and splash screen are made from the Shine logo on the green background (#123b3d).
- To sign a release `.aab` for Google Play, add the repository secrets `SHINE_KEYSTORE_BASE64`, `SHINE_KEYSTORE_PASSWORD`, `SHINE_KEY_ALIAS` and `SHINE_KEY_PASSWORD`.

To build it on a computer:

```
npm ci
npm run sync
cd android && ./gradlew assembleDebug
```
