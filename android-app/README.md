# GridShift Android app

The Capacitor project that turns the game in the folder above into the Android app
(`com.ysgames.gridshift`). The original project was lost, so this one was rebuilt from the
release files of build 33.

## What you need

- [Node.js](https://nodejs.org) 20 or newer
- [Android Studio](https://developer.android.com/studio), which includes Java 21 and the Android SDK

## Try a change on a phone

```
npm ci
npm run sync
npx cap open android
```

Then press Run in Android Studio. This installs "GridShift Test" beside the version from Google
Play, with its own save. Google Play purchases do not work in it. Run `npm run sync` again after
every change to the game files.

## Make a release

1. In `build-config.js`, raise `version` and `code`. Google Play refuses a `code` it has already
   seen, and 33 is used. The app version is read from this file.
2. Run `npm ci` and `npm run sync`.
3. In Android Studio choose Build > Generate Signed App Bundle, and pick your upload key. The
   result is an `.aab` file for Play Console.

To build from a terminal instead, create `android/keystore.properties` with `storeFile`,
`storePassword`, `keyAlias` and `keyPassword`, then run `./gradlew bundleRelease` in `android/`.
Without that file the bundle is unsigned.

**Never commit the key or its passwords.** Git ignores `*.jks`, `*.keystore` and
`keystore.properties`. Keep a copy of the key somewhere other than your computer.

## Turn on Google sign-in

The button stays hidden until these steps are done.

1. In [Google Cloud](https://console.cloud.google.com/auth/clients), make a project called GridShift
   and fill in the app name and support email it asks for.
2. Create a client of type **Web application**. No addresses are needed. Copy its client ID.
3. Create a client of type **Android** for each signing key. The package name is
   `com.ysgames.gridshift`. The SHA-1 values are in Play Console, on the app signing page: use the
   "App signing key" and the "Upload key". For the test app, use package
   `com.ysgames.gridshift.test` and the SHA-1 of the key that signed it.
4. Put the **Web** client ID in `GOOGLE_CLIENT_ID` in `build-config.js`, and in the server's
   `Auth__Google__ClientId` setting on Render. The Android client IDs are not pasted anywhere.
5. While the Google project is in testing, only listed test users may sign in. Publish it before the
   public launch.

Client IDs are public. The web client's **secret** is not used: never put it in the game.

## Upload key

Build 33 was signed with an upload key whose SHA-1 starts `4B:CB:25:11` and ends `03:C0:A8`.
If that key is lost, make a new one and
[ask Google Play for a reset](https://support.google.com/googleplay/android-developer/answer/9842756).

## Kept from build 33

- The Java package is `com.babayaga.gridshift`, unlike the app ID. Home screen shortcuts depend on it.
- `MainActivity` runs the game full screen and gives it the navigation bar height.
- The advertising ID permissions are removed on purpose.
