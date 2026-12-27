# PandaTube

Videoplayer für YouTube mit Werbeblocker und Downloads, für Windows und Android.

- **YouTube** mit Suche, Kommentaren, Abos und Vollbild
- **Werbeblocker**, jederzeit ein- und ausschaltbar
- **Downloads** in bester Qualität, 1080p, 720p, 480p oder nur als MP3. Es gehen auch Links anderer Seiten, die [yt-dlp](https://github.com/yt-dlp/yt-dlp) unterstützt.
- **Meine Videos**: heruntergeladene Dateien offline abspielen und löschen
- **Android**: Link in der YouTube-App oder im Browser teilen, PandaTube auswählen, herunterladen

## Installieren

Die fertigen Dateien liegen unter [Releases](https://github.com/Pandonymous-0x20/claude-shenanigans/releases).

| System | Datei |
| --- | --- |
| Windows 10/11 | `PandaTube-Setup-….exe` (Installation) oder `PandaTube-Portable-….exe` |
| Android ab 10 | `PandaTube-Android-…-arm64-v8a.apk` für fast alle Handys, `armeabi-v7a` für sehr alte |

- Windows zeigt eventuell eine SmartScreen-Warnung, weil die App nicht signiert ist: „Weitere Informationen“, dann „Trotzdem ausführen“.
- Android fragt nach der Erlaubnis, Apps aus dieser Quelle zu installieren.
- Die APK trägt einen Testschlüssel, der bei jedem Build neu entsteht. Vor einem Update muss die alte Version deshalb deinstalliert werden. Heruntergeladene Videos bleiben auf dem Gerät, erscheinen danach aber nicht mehr unter „Meine Videos“.

## Grenzen

- YouTube ändert seine Seite laufend und geht gegen Werbeblocker vor. Einzelne Werbung kann durchkommen, oder YouTube zeigt einen Hinweis. Anpassungen gehören nach `shared/`.
- Google kann die Anmeldung in eingebetteten Browsern ablehnen. Ohne Konto funktioniert alles bis auf Abos, Kommentieren und altersbeschränkte Videos.
- Meldet ein Download „Sign in to confirm you’re not a bot“, hält YouTube den Internetanschluss für automatisiert (häufig bei VPNs). Dann später oder ohne VPN erneut versuchen.
- Nicht herunterladen lassen sich DRM-geschützte Videos (Kauf- und Leihfilme) sowie private, altersbeschränkte und Mitglieder-Videos.
- Downloads und Werbeblocker verstoßen gegen die Nutzungsbedingungen von YouTube. Lade nur Videos herunter, bei denen du das darfst, etwa eigene oder frei lizenzierte.

## Entwicklung

```
shared/    Werbeblocker (Skript und Sperrliste) für beide Apps
desktop/   Windows-App (Electron)
android/   Android-App (Kotlin)
```

```sh
cd desktop && npm install && npm start    # starten
cd desktop && npm test                    # Tests
cd desktop && npm run dist                # .exe bauen (unter Windows)
cd android && ./gradlew assembleDebug     # APKs bauen (Android SDK nötig)
```

yt-dlp wird von beiden Apps alle drei Tage aktualisiert. Die Windows-App lädt yt-dlp und FFmpeg beim ersten Download, die Android-App bringt beides mit.

Neues Release: Version in `desktop/package.json` und `android/app/build.gradle.kts` erhöhen, dann auf GitHub ein Release mit passendem Tag wie `v1.0.1` anlegen (oder den Tag pushen). Der Workflow baut die Dateien und hängt sie an.

## Lizenz

GPL-3.0, siehe [LICENSE](LICENSE). Die Android-App nutzt [youtubedl-android](https://github.com/JunkFood02/youtubedl-android), das unter derselben Lizenz steht.
