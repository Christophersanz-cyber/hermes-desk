# My Bot for Android

Version 1.0.15 (versionCode 16). A coding job typed on the phone still runs on the laptop, including T3 Code when the laptop is connected to it. Pairs once with My Bot on the laptop over Tailscale (companion port 18791) and then reconnects on its own. The chat composer has a paperclip to attach a PDF, Word document, Excel sheet, text file, CSV, or photo, including a picture from the camera. The file is sent to the laptop and that bot reads it. A file over 4 MB is declined. If the laptop is offline, the chat says the file was not sent.

Settings shows this version and Check for updates. The app also checks on launch, at most once a day, and shows an Update available banner. The check reads the public GitHub Release (tags v*). It compares versionCode and versionName from `version.json` on that release, then the release body, then the tag. It does not read the version from the APK file name. Download opens the Android package installer. No GitHub token is in the app.

CI builds a signed release APK as the `MyBot-android` artifact and attaches that APK plus `version.json` to the GitHub Release. Install it on the phone (allow install from unknown sources), open the app, and scan the QR code or type the short code from Settings > Mobile on the laptop. The phone and the laptop both need Tailscale, signed in with the same account. The laptop must be on.
