package io.github.t3flon.hivewhisper;

import android.app.Activity;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONArray;
import org.json.JSONException;

/**
 * Die Brücke zwischen Web-App und Android.
 *
 * In JavaScript heißt sie window.HiveWhisperApp; die Web-App benutzt sie nur über imker-app/js/android.js.
 * Gibt es window.HiveWhisperApp nicht (normaler Browser), läuft die Web-App wie bisher.
 *
 * Jede Methode mit @JavascriptInterface ist von der Seite aus aufrufbar. Deshalb steht hier nur Harmloses:
 * nichts, was Daten vom Handy liest (außer dem, was die Web-App selbst abgelegt hat, z. B. Sprachnachrichten).
 * Die Methoden laufen nicht im Haupt-Thread von Android – alles, was die Oberfläche ändert, geht über runOnUiThread.
 */
final class AppBruecke {

    static final String NAME = "HiveWhisperApp";

    private final Activity activity;
    private final WebView web;
    private final Dateien dateien;
    private final Systemleisten leisten;
    private final Berechtigungen berechtigungen;
    private final HandySprache sprache;

    AppBruecke(Activity activity, WebView web, Dateien dateien, Systemleisten leisten, Berechtigungen berechtigungen,
               HandySprache sprache) {
        this.activity = activity;
        this.web = web;
        this.dateien = dateien;
        this.leisten = leisten;
        this.berechtigungen = berechtigungen;
        this.sprache = sprache;
    }

    /** Version der Android-App (die Web-App zeigt sie unter Mehr an). */
    @JavascriptInterface
    public String version() {
        return BuildConfig.VERSION_NAME;
    }

    /**
     * Datei unter Download/HiveWhisper speichern.
     * inhaltBase64: Dateiinhalt als Base64 (Text lässt sich sicher über die Brücke reichen, Bytes nicht).
     * Rückgabe: Ort der Datei, leer wenn es nicht geklappt hat.
     */
    @JavascriptInterface
    public String speichern(String dateiname, String art, String inhaltBase64) {
        try {
            byte[] inhalt = Base64.decode(inhaltBase64 == null ? "" : inhaltBase64, Base64.DEFAULT);
            String ort = dateien.speichern(dateiname, art, inhalt);
            return ort == null ? "" : ort;
        } catch (IllegalArgumentException e) {
            return "";
        }
    }

    /** Die zuletzt gespeicherte Datei teilen (Knopf „Teilen“ in der Meldung nach dem Speichern). */
    @JavascriptInterface
    public boolean teilen() {
        activity.runOnUiThread(dateien::teilen);
        return true;
    }

    /** Wöchentliche automatische Sicherung (immer dieselbe Datei). Rückgabe: Ort, leer bei Fehler. */
    @JavascriptInterface
    public String sicherungAutomatisch(String inhaltBase64) {
        try {
            String ort = dateien.automatisch(Base64.decode(inhaltBase64 == null ? "" : inhaltBase64, Base64.DEFAULT));
            return ort == null ? "" : ort;
        } catch (IllegalArgumentException e) {
            return "";
        }
    }

    /** Farbe der Status- und Navigationsleiste, z. B. "#181825" (dunkel) oder "#e6e9ef" (hell). */
    @JavascriptInterface
    public void farbe(String farbe) {
        activity.runOnUiThread(() -> leisten.farbeSetzen(farbe));
    }

    // ---- Erinnerungen (Etappe 2), Gegenstück in imker-app/js/android.js ----

    /**
     * Offene Aufgaben und Einstellung der Erinnerung, z. B.
     * {"an":true,"zeit":"08:00","aufgaben":[{"datum":"2026-12-06","text":"Volk 5, 6: Gemülldiagnose"}]}
     */
    @JavascriptInterface
    public boolean erinnerungen(String angaben) {
        return Erinnerungen.speichern(activity, angaben == null ? "" : angaben);
    }

    /** Darf die App Benachrichtigungen zeigen? */
    @JavascriptInterface
    public boolean benachrichtigungErlaubt() {
        return berechtigungen.benachrichtigungErlaubt();
    }

    /**
     * Fragt „Benachrichtigungen erlauben?“. Die Antwort kommt als Ereignis in der Web-App an:
     * window „hivewhisper-benachrichtigung“ mit detail = true/false.
     */
    @JavascriptInterface
    public void benachrichtigungAnfragen() {
        activity.runOnUiThread(() -> berechtigungen.benachrichtigung((erlaubt) ->
                web.evaluateJavascript("window.dispatchEvent(new CustomEvent('hivewhisper-benachrichtigung',{detail:"
                        + erlaubt + "}))", null)));
    }

    /** Erinnerung sofort zeigen (Knopf „Probe“ in den Einstellungen). Rückgabe: Anzahl fälliger Aufgaben. */
    @JavascriptInterface
    public int erinnerungJetzt() {
        return Erinnerungen.anzeigen(activity);
    }

    // ---- Spracherkennung des Handys (Etappe 3), Gegenstück: HandyErkennung in imker-app/js/android.js ----

    /** Hat das Handy eine Spracherkennung? */
    @JavascriptInterface
    public boolean spracheVerfuegbar() {
        return sprache.verfuegbar();
    }

    /** Erkennt sie ohne Netz (auf dem Gerät)? */
    @JavascriptInterface
    public boolean spracheOhneNetz() {
        return sprache.aufDemGeraet();
    }

    /** Startet eine Erkennung; id ordnet die Ereignisse „hivewhisper-sprache“ zu. */
    @JavascriptInterface
    public void spracheStarten(String id) {
        spracheStartenIn(id, "de-DE");
    }

    /** Wie spracheStarten, in der Sprache der App („de-DE“ oder „en-GB“). */
    @JavascriptInterface
    public void spracheStartenIn(String id, String ort) {
        String erkannt = "en-GB".equals(ort) ? ort : "de-DE";
        activity.runOnUiThread(() -> sprache.starten(id, erkannt));
    }

    @JavascriptInterface
    public void spracheStoppen() {
        activity.runOnUiThread(sprache::stoppen);
    }

    @JavascriptInterface
    public void spracheAbbrechen() {
        activity.runOnUiThread(sprache::abbrechen);
    }

    // ---- Sprachnachrichten bei geschlossener App (Etappe 7), siehe SprachHochladen und Sprachablage ----

    /**
     * Eine Aufnahme an Android abgeben; Android lädt sie hoch, sobald Netz da ist – auch wenn die App zu ist.
     * id: nur Buchstaben, Ziffern, Bindestrich (höchstens 80). base64: die Aufnahme (höchstens 8 MB).
     * url, token: Zugang zum eigenen Server (überschreibt den bisherigen). Gibt es die id schon: true.
     * Rückgabe: false, wenn die Angaben nicht passen oder nicht gespeichert werden konnten.
     */
    @JavascriptInterface
    public boolean sprachAbgeben(String id, String base64, String mime, String url, String token) {
        if (!Sprachablage.gueltigeId(id) || base64 == null) return false;
        // Schon vor dem Dekodieren grob prüfen: 4 Zeichen Base64 = 3 Bytes (plus etwas Luft für Zeilenumbrüche)
        if (base64.length() > (Sprachablage.MAX_GROESSE / 3 + 1) * 4 + 4096) return false;
        byte[] aufnahme;
        try {
            aufnahme = Base64.decode(base64, Base64.DEFAULT);
        } catch (IllegalArgumentException e) {
            return false;
        }
        if (aufnahme.length > Sprachablage.MAX_GROESSE) return false;
        SprachHochladen.zugangMerken(activity, url, token);
        if (!Sprachablage.ablegen(activity, id, aufnahme, mimeOderStandard(mime))) return false;
        SprachHochladen.planen(activity);
        return true;
    }

    /** Alle Nachrichten auf dem Handy: [{"id","zustand":"wartet|erkannt|leer|fehler","text","fehler"}] */
    @JavascriptInterface
    public String sprachStand() {
        return Sprachablage.stand(activity).toString();
    }

    /** Die Web-App hat die Ergebnisse übernommen: diese Nachrichten löschen. idsJson: ["id1","id2"] */
    @JavascriptInterface
    public void sprachQuittieren(String idsJson) {
        try {
            JSONArray ids = new JSONArray(idsJson == null ? "[]" : idsJson);
            for (int i = 0; i < ids.length(); i++) Sprachablage.loeschen(activity, ids.optString(i));
        } catch (JSONException e) {
            // kaputte Liste: nichts löschen
        }
    }

    /** Sofort versuchen (z. B. Server wieder da) statt die Wartezeit nach einem Fehlversuch abzuwarten. */
    @JavascriptInterface
    public void sprachJetzt() {
        SprachHochladen.planen(activity);
    }

    /** Art der Aufnahme für den Server, z. B. "audio/webm;codecs=opus". Nichts Ungewöhnliches in den Kopf der Anfrage. */
    private static String mimeOderStandard(String mime) {
        return mime != null && mime.matches("[A-Za-z0-9!#$&^_.+=;/ -]{1,120}") ? mime : "application/octet-stream";
    }

    /** Die Imker-App neu vom Server laden (Knopf „Erneut versuchen“ auf der Fehlerseite). */
    @JavascriptInterface
    public void neuLaden() {
        activity.runOnUiThread(() -> web.loadUrl(BuildConfig.IMKER_URL));
    }
}
