# Android app

The Android app is the AllStarGuitar website packaged with [Capacitor](https://capacitorjs.com). Same screens, same features.
The project lives in `apps/web/android`.

## How the phone gets your songs

| | How | Needs |
|---|---|---|
| **Sync** | App → ⚙ Settings → connect to your computer → **Sync now** | Phone and computer on the same Wi-Fi |
| **Library file** | Computer: ⚙ Settings → **Export library file**. Send it to the phone (Drive, email, USB). App: ⚙ Settings → **Import library file** | Nothing |

Songs are stored on the phone and work offline (chords, diagrams, capo, strumming, play-along).
Changes you make on the phone go back to the computer on the next sync. Where both changed a song, the newer change wins.

Searching for new songs and importing from Ultimate Guitar run on the computer, so in the app they work only while connected.
Import your UG list on the computer (bookmarklet), then sync.

## Build and install

Needs Android Studio installed (it provides the Android SDK and Java; Gradle downloads the Java 21 that the plugins need).

```bash
npm run android:build     # builds the website + the APK -> apps/web/android/app/build/outputs/apk/debug/app-debug.apk
npm run android:install   # installs it on the connected phone
```

Connect the phone first, either way:
- **Wi-Fi (Android 11+):** phone Settings → About phone → tap Build number 7× → Developer options → **Wireless debugging** on →
  "Pair device with pairing code", then on the Mac:
  ```bash
  ~/Library/Android/sdk/platform-tools/adb pair IP:PAIR_PORT      # enter the 6-digit code
  ~/Library/Android/sdk/platform-tools/adb connect IP:PORT        # address on the main Wireless debugging screen
  ```
- **USB:** Developer options → **USB debugging** on, plug in, tap Allow on the phone.

Or open it in Android Studio (`npm run android:open`), pick the phone, and press Run ▶.

Build notes: the project uses Gradle 9.5.1 because Android Studio's Java 25 needs Gradle 9, and Capacitor 8's Android plugin
(AGP 8.13) doesn't work with Gradle 9.6+. `settings.gradle` enables the foojay toolchain resolver so Gradle can fetch Java 21.

## Connect the phone to your computer

1. On the computer, start AllStarGuitar so the phone can reach it:
   ```bash
   npm run dev:lan
   ```
   macOS may ask whether to allow incoming connections for `node`: choose **Allow**.
2. `npm run android:build` bakes the Mac's current Wi-Fi address into the app as the default, so it connects by itself.
   If the Mac's address changes, enter the new one in the app's ⚙ Settings (the computer's ⚙ Settings shows it),
   or rebuild. To bake a different address: `ASG_SERVER=http://192.168.1.20:8790 npm run android:build`.
3. In the app: ⚙ Settings → **Connect** → choose **On this phone** → **Sync now**.

`dev:lan` makes the AllStarGuitar server reachable from your home network (it has no password). Use plain `npm run dev` when you don't need the phone.
