package io.github.t3flon.hivewhisper;

import android.text.TextUtils;
import android.webkit.WebView;

/**
 * Hinweis, wenn die Imker-App gar nicht geladen werden konnte.
 *
 * Das kommt nur vor, wenn die App noch nie geladen war (erster Start) oder der Zwischenspeicher
 * gelöscht wurde – und der Server gerade nicht erreichbar ist. Sonst startet die Web-App auch
 * ohne Netz aus dem Zwischenspeicher (Service Worker) und gleicht später ab.
 */
final class Fehlerseite {

    private Fehlerseite() {
    }

    static void zeigen(WebView web, String grund) {
        String html = "<!doctype html><html lang=\"de\"><head><meta charset=\"utf-8\">"
                + "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
                + "<style>"
                + "body{font-family:sans-serif;background:#1e1e2e;color:#cdd6f4;margin:0;padding:32px 20px;line-height:1.5}"
                + "h1{font-size:1.4em;margin:0 0 12px}"
                + "li{margin:6px 0}"
                + ".grund{color:#a6adc8;font-size:.85em;margin-top:24px}"
                + "button{font:inherit;font-size:1.1em;font-weight:bold;padding:14px 22px;margin-top:20px;"
                + "border:2px solid #f9e2af;border-radius:10px;background:#f9e2af;color:#1e1e2e;min-width:60%}"
                + "</style></head><body>"
                + "<h1>Server nicht erreichbar</h1>"
                + "<p>Die Imker-App lädt beim ersten Start vom eigenen Server. Bitte prüfen:</p>"
                + "<ul><li>Ist <strong>Tailscale</strong> auf dem Handy eingeschaltet?</li>"
                + "<li>Hat das Handy Netz (WLAN oder mobil)?</li>"
                + "<li>Läuft der Server?</li></ul>"
                + "<button type=\"button\" onclick=\"HiveWhisperApp.neuLaden()\">Erneut versuchen</button>"
                + "<p class=\"grund\">Meldung: " + TextUtils.htmlEncode(grund == null ? "" : grund) + "</p>"
                + "</body></html>";
        web.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
    }
}
