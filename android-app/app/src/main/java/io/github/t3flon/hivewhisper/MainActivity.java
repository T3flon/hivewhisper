package io.github.t3flon.hivewhisper;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.WebView;
import android.window.OnBackInvokedDispatcher;

import java.lang.ref.WeakReference;

/**
 * Einstiegspunkt der App: ein einziges Fenster, darin die Imker-App vom eigenen Server.
 *
 * Die eigentliche App (Völker, Sprachbefehle, Abgleich …) ist die Web-App aus dem Ordner imker-app/.
 * Diese Klasse verbindet nur die Bausteine:
 *
 *   Webansicht     zeigt die Web-App und entscheidet, welche Adressen in der App bleiben
 *   Berechtigungen Mikrofon, Kamera und Standort – erst, wenn die Web-App sie braucht
 *   Dateien        Datei auswählen (Sicherung einspielen) und speichern (Sicherung, Export)
 *   AppBruecke     Funktionen, die die Web-App über window.HiveWhisperApp aufrufen kann
 *   Systemleisten  Status- und Navigationsleiste passend zum Farbschema
 *   Fehlerseite    Hinweis, wenn der Server beim allerersten Start nicht erreichbar ist
 *   Erinnerungen   tägliche Benachrichtigung an fällige Aufgaben (mit ErinnerungWecker)
 *   HandySprache   Spracherkennung auf dem Handy, wenn der Server nicht erreichbar ist
 *   Netzstatus     meldet der WebView, ob das Handy online ist (navigator.onLine)
 *   StartWidget    Widget für den Startbildschirm: Knopf „Sprechen“ und fällige Aufgaben
 *   SprachHochladen Sprachnachrichten im Hintergrund zum Server (mit Sprachablage), auch bei geschlossener App
 */
public class MainActivity extends Activity {

    /** Extra im Intent: Seite der Web-App, die sich öffnen soll ("/aufgaben" aus der Erinnerung, "/sprechen" vom Widget). */
    static final String ZIEL = "ziel";

    private WebView web;
    private Berechtigungen berechtigungen;
    private Dateien dateien;
    private HandySprache sprache;
    private Netzstatus netzstatus;

    // Für SprachHochladen: Läuft das Fenster gerade (dann bekommt die Web-App das Ereignis „hivewhisper-sprachstand“)
    // und ist es sichtbar (dann keine Benachrichtigung)? Schwacher Verweis: hält das Fenster nicht im Speicher fest.
    private static volatile WeakReference<MainActivity> laufend = new WeakReference<>(null);
    private static volatile int sichtbar; // nur der Haupt-Thread zählt (onStart/onStop), der Job liest nur

    @Override
    protected void onCreate(Bundle gespeicherterZustand) {
        super.onCreate(gespeicherterZustand);

        Systemleisten leisten = new Systemleisten(this);
        web = new WebView(this);
        setContentView(leisten.rahmenUm(web));

        berechtigungen = new Berechtigungen(this);
        dateien = new Dateien(this);
        sprache = new HandySprache(this, web, berechtigungen);
        AppBruecke bruecke = new AppBruecke(this, web, dateien, leisten, berechtigungen, sprache);
        Webansicht.einrichten(this, web, berechtigungen, dateien, bruecke);

        netzstatus = new Netzstatus(this, web);
        netzstatus.starten();

        zurueckEinrichten();

        // Nach einem Neustart durch Android (z. B. Speicher knapp) dort weitermachen, wo man war
        if (gespeicherterZustand == null || web.restoreState(gespeicherterZustand) == null) {
            String ziel = adresseFuer(getIntent());
            web.loadUrl(ziel != null ? ziel : BuildConfig.IMKER_URL + "#/heute");
        }
        Erinnerungen.planen(this); // falls Android den Wecker vergessen hat
        laufend = new WeakReference<>(this);
        SprachHochladen.planenFallsNoetig(this); // falls Aufnahmen warten, aber Android keinen Auftrag mehr hat
    }

    // App war schon offen und wird über Erinnerung, Widget oder QR-Code nach vorne geholt
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String ziel = adresseFuer(intent);
        if (ziel != null) web.loadUrl(ziel);
    }

    /**
     * Welche Seite der Web-App soll sich öffnen? null = keine bestimmte.
     *   Erinnerung   Extra ZIEL "/aufgaben"  → Aufgaben
     *   Widget       Extra ZIEL "/sprechen"  → Sprach-Fenster (?aktion=sprache, Mikrofon erst nach Tippen)
     *   QR-Code      Adresse des eigenen Servers mit #/qr/BV-… → Stockkarte des Volkes
     * Nur diese – ein Intent kann auch von einer fremden App kommen.
     */
    private static String adresseFuer(Intent intent) {
        if (intent == null) return null;
        String ziel = intent.getStringExtra(ZIEL);
        if ("/aufgaben".equals(ziel)) return BuildConfig.IMKER_URL + "#/aufgaben";
        if ("/sprechen".equals(ziel)) return BuildConfig.IMKER_URL + "?aktion=sprache#/heute";
        Uri daten = intent.getData();
        if (Intent.ACTION_VIEW.equals(intent.getAction()) && Webansicht.eigeneAdresse(daten)) {
            String stelle = daten.getFragment();
            if (stelle != null && stelle.matches("/qr/[A-Za-z0-9-]{1,40}")) return BuildConfig.IMKER_URL + "#" + stelle;
        }
        return null;
    }

    @Override
    protected void onSaveInstanceState(Bundle zustand) {
        super.onSaveInstanceState(zustand);
        web.saveState(zustand);
    }

    // Sichtbar/unsichtbar. Im Hintergrund merkt die Web-App das (visibilitychange) und schaltet Mikrofon und
    // Kamera ab. onStart/onStop statt onResume/onPause: Die Frage „Mikrofon erlauben?“ pausiert die App kurz –
    // dabei soll nichts abbrechen.
    @Override
    protected void onStart() {
        super.onStart();
        sichtbar++;
        web.onResume();
        sprache.hintergrund(false);
    }

    @Override
    protected void onStop() {
        sprache.hintergrund(true); // Mikrofon der Handy-Erkennung aus
        web.onPause();
        sichtbar = Math.max(0, sichtbar - 1);
        super.onStop();
    }

    @Override
    protected void onDestroy() {
        if (laufend.get() == this) laufend = new WeakReference<>(null);
        netzstatus.beenden();
        web.destroy();
        super.onDestroy();
    }

    /** Ist die App gerade vorne zu sehen? (SprachHochladen: dann keine Benachrichtigung) */
    static boolean imVordergrund() {
        return sichtbar > 0;
    }

    /**
     * Meldet der Web-App „hivewhisper-sprachstand“: Eine Sprachnachricht ist fertig (erkannt, leer oder fehler),
     * sie soll sprachStand() neu abfragen. Darf aus jedem Thread kommen; ist die App zu, passiert nichts.
     */
    static void sprachstandMelden() {
        MainActivity a = laufend.get();
        if (a == null || a.isFinishing() || a.isDestroyed()) return;
        a.runOnUiThread(() -> {
            if (a.isDestroyed()) return;
            a.web.evaluateJavascript("window.dispatchEvent(new CustomEvent('hivewhisper-sprachstand'))", null);
        });
    }

    // Antwort auf „Mikrofon erlauben?“ usw. – weiter an Berechtigungen
    @Override
    public void onRequestPermissionsResult(int anfrage, String[] rechte, int[] ergebnisse) {
        super.onRequestPermissionsResult(anfrage, rechte, ergebnisse);
        berechtigungen.ergebnis(anfrage);
    }

    // Antwort der Dateiauswahl – weiter an Dateien
    @Override
    @SuppressWarnings("deprecation")
    protected void onActivityResult(int anfrage, int ergebnis, Intent daten) {
        super.onActivityResult(anfrage, ergebnis, daten);
        dateien.ergebnis(anfrage, ergebnis, daten);
    }

    // ---- Zurück-Taste bzw. Zurück-Wischgeste ----

    private void zurueckEinrichten() {
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::zurueck);
        }
    }

    // Für Android 11 und 12 (dort gibt es den neuen Weg oben noch nicht)
    @Override
    @SuppressWarnings("deprecation")
    @android.annotation.SuppressLint("GestureBackNavigation")
    public void onBackPressed() {
        zurueck();
    }

    /** Erst innerhalb der Web-App zurück (wie im Browser), auf der ersten Seite die App in den Hintergrund. */
    private void zurueck() {
        if (web.canGoBack()) {
            web.goBack();
        } else {
            moveTaskToBack(true);
        }
    }
}
