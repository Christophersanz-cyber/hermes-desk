# My Bot for Android

Version 1.0.10. Pairs once with My Bot on the laptop over Tailscale (companion port 18791) and then reconnects on its own. The chat composer has a paperclip to attach a PDF, Word document, Excel sheet, text file, CSV, or photo, including a picture from the camera. The file is sent to the laptop and that bot reads it. A file over 4 MB is declined. If the laptop is offline, the chat says the file was not sent.

CI builds a signed release APK as the `MyBot-android` artifact (`MyBot-1.0.10.apk`). Install it on the phone (allow install from unknown sources), open the app, and scan the QR code or type the short code from Settings > Mobile on the laptop. The phone and the laptop both need Tailscale, signed in with the same account. The laptop must be on.
