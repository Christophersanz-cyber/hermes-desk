# My Bot for Android

Version 1.0.7. Pairs once with My Bot on the laptop over Tailscale (companion port 18791) and then reconnects on its own.

CI builds a signed release APK as the `MyBot-android` artifact (`MyBot-1.0.7.apk`). Install it on the phone (allow install from unknown sources), open the app, and scan the QR code or type the short code from Settings > Mobile on the laptop. The phone and the laptop both need Tailscale, signed in with the same account. The laptop must be on.
