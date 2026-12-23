package io.github.t3flon.hivewhisper;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Message;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/**
 * Die WebView – das „Browserfenster“ ohne Adressleiste, in dem die Web-App läuft.
 *
 * Regeln:
 *  - Nur Seiten vom eigenen Server (BuildConfig.IMKER_URL) öffnen sich in der App.
 *    Alles andere (GitHub, Karte, Quellen) geht im normalen Browser auf.
 *  - Mikrofon, Kamera und Standort bekommt nur der eigene Server, siehe Berechtigungen.
 *  - Die Daten der Web-App (IndexedDB) liegen im Speicher dieser App, nicht im Browser:
 *    „Browserdaten löschen“ in Chrome berührt sie nicht.
 */
final class Webansicht {

    private Webansicht() {
    }

    static void einrichten(Activity activity, WebView web, Berechtigungen berechtigungen,
                           Dateien dateien, AppBruecke bruecke) {
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);                 // localStorage und IndexedDB für die Völker-Daten
        s.setMediaPlaybackRequiresUserGesture(false); // Signalton vor dem Zuhören
        s.setGeolocationEnabled(true);
        s.setAllowFileAccess(false);                  // kein Zugriff auf Dateien des Handys über file://
        s.setAllowContentAccess(false);
        s.setSupportMultipleWindows(true);            // Links mit target="_blank" → onCreateWindow unten
        // Daran (und an window.HiveWhisperApp) erkennt die Web-App, dass sie in der Android-App läuft
        s.setUserAgentString(s.getUserAgentString() + " HiveWhisperApp/" + BuildConfig.VERSION_NAME);

        // Fehlersuche am PC über chrome://inspect – nur in Test-Versionen
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);

        web.addJavascriptInterface(bruecke, AppBruecke.NAME);
        web.setWebViewClient(new Seitenwechsel(activity));
        web.setWebChromeClient(new Browserfunktionen(activity, berechtigungen, dateien));
    }

    /** Gehört die Adresse zum eigenen Server (gleiches Protokoll, gleicher Rechner, gleicher Port)? */
    static boolean eigeneAdresse(Uri adresse) {
        if (adresse == null) return false;
        Uri server = Uri.parse(BuildConfig.IMKER_URL);
        return "https".equals(adresse.getScheme())
                && server.getHost() != null && server.getHost().equalsIgnoreCase(adresse.getHost())
                && server.getPort() == adresse.getPort();
    }

    /** Öffnet eine fremde Adresse im Browser bzw. in der passenden App (Karte, Telefon, E-Mail). */
    static void extern(Activity activity, Uri adresse) {
        try {
            activity.startActivity(new Intent(Intent.ACTION_VIEW, adresse));
        } catch (ActivityNotFoundException e) {
            // keine App dafür installiert – dann passiert eben nichts
        }
    }

    /** Was beim Laden von Seiten passiert. */
    private static final class Seitenwechsel extends WebViewClient {
        private final Activity activity;

        Seitenwechsel(Activity activity) {
            this.activity = activity;
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest anfrage) {
            if (eigeneAdresse(anfrage.getUrl())) return false; // bleibt in der App
            extern(activity, anfrage.getUrl());
            return true;
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest anfrage, WebResourceError fehler) {
            // Nur wenn die ganze Seite nicht kam. Mit gespeicherter App (Service Worker) passiert das
            // auch ohne Netz nicht – dann startet die App aus dem Zwischenspeicher.
            if (anfrage.isForMainFrame()) {
                Fehlerseite.zeigen(view, String.valueOf(fehler.getDescription()));
            }
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            // Der Teil von Android, der die Seite zeichnet, ist abgestürzt: Fenster neu aufbauen statt App-Absturz
            activity.recreate();
            return true;
        }
    }

    /** Was sonst ein Browser übernimmt: Berechtigungen, Dateiauswahl, neue Fenster. */
    private static final class Browserfunktionen extends WebChromeClient {
        private final Activity activity;
        private final Berechtigungen berechtigungen;
        private final Dateien dateien;

        Browserfunktionen(Activity activity, Berechtigungen berechtigungen, Dateien dateien) {
            this.activity = activity;
            this.berechtigungen = berechtigungen;
            this.dateien = dateien;
        }

        @Override
        public void onPermissionRequest(PermissionRequest anfrage) {
            berechtigungen.webAnfrage(anfrage);
        }

        @Override
        public void onPermissionRequestCanceled(PermissionRequest anfrage) {
            berechtigungen.webAnfrageAbgebrochen(anfrage);
        }

        @Override
        public void onGeolocationPermissionsShowPrompt(String herkunft, GeolocationPermissions.Callback rueckruf) {
            berechtigungen.standort(herkunft, rueckruf);
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> rueckruf, FileChooserParams angaben) {
            return dateien.auswaehlen(rueckruf);
        }

        // Link mit target="_blank": nicht in der App, sondern im Browser öffnen
        @Override
        public boolean onCreateWindow(WebView view, boolean dialog, boolean vomNutzer, Message nachricht) {
            WebView.HitTestResult getippt = view.getHitTestResult();
            String ziel = getippt != null ? getippt.getExtra() : null;
            if (ziel != null) {
                extern(activity, Uri.parse(ziel));
                return false;
            }
            // Ohne getippten Link: kurz ein unsichtbares Fenster annehmen und dessen Adresse weitergeben
            WebView unsichtbar = new WebView(activity);
            unsichtbar.setWebViewClient(new WebViewClient() {
                @Override
                public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest anfrage) {
                    extern(activity, anfrage.getUrl());
                    v.destroy();
                    return true;
                }
            });
            ((WebView.WebViewTransport) nachricht.obj).setWebView(unsichtbar);
            nachricht.sendToTarget();
            return true;
        }
    }
}
