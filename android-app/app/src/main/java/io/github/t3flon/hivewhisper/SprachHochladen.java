package io.github.t3flon.hivewhisper;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.SystemClock;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/**
 * Lädt Sprachnachrichten im Hintergrund zum eigenen Server hoch – auch wenn die App zu ist (Etappe 7).
 *
 * Ablauf:
 *  1. Die Web-App gibt jede Aufnahme an Android ab (AppBruecke.sprachAbgeben → Sprachablage).
 *  2. Android startet diesen Job, sobald das Handy Netz hat (JobScheduler, übersteht auch einen Neustart).
 *  3. Der Job gibt jede wartende Aufnahme als Auftrag beim Server ab (POST /api/sprache/auftrag/<id>, kurz)
 *     und fragt dann alle 3 Sekunden nach dem Ergebnis (GET …/auftrag/<id>), bis Whisper fertig ist.
 *     Warum nicht eine lange Verbindung wie früher (POST /api/sprache)? Im Hintergrund bricht Android
 *     (Samsung schon nach rund 25 Sekunden) den Job ab – Whisper braucht aber oft länger. Mit dem Auftrag
 *     rechnet der Server weiter; der nächste Durchgang fragt nur noch nach. Alte Server ohne Aufträge
 *     (404) bekommen die Aufnahme wie früher über die lange Verbindung.
 *  4. Das Ergebnis bleibt in der Sprachablage, bis die Web-App es abholt (sprachStand, sprachQuittieren).
 *     Ist die App offen, bekommt sie das Ereignis „hivewhisper-sprachstand“; ist sie zu, eine Benachrichtigung.
 *
 * Server nicht erreichbar oder noch beschäftigt: Die Aufnahme bleibt „wartet“, Android versucht es später
 * wieder (erst nach 30 Sekunden, dann immer länger). Den Schlüssel bekommt nur der eigene Server
 * (Webansicht.eigeneAdresse) und er landet nie im Log.
 */
public class SprachHochladen extends JobService {

    static final String KANAL = "sprache";
    private static final String SPEICHER = "sprache";
    private static final int JOB_NUMMER = 7001;     // feste Job-Nummer: ein neuer Auftrag ersetzt den alten
    private static final int NUMMER = 2;            // Benachrichtigungs-Nummer (1 = Erinnerung)
    private static final int MAX_ANTWORT = 256 * 1024;
    private static final long ABFRAGE_ABSTAND = 3_000;      // alle 3 Sekunden nach dem Ergebnis fragen
    private static final long ABFRAGE_HOECHSTENS = 8 * 60_000; // je Durchgang höchstens 8 Minuten
    private static final String AUF_DEM_SERVER = "Wird auf dem Server erkannt";

    // Läuft gerade ein Durchgang? Dann holt er neue Aufnahmen selbst ab – kein neuer Auftrag nötig
    // (ein neuer Auftrag mit gleicher Nummer würde den laufenden abbrechen, mitten in der Übertragung).
    // Im statischen Feld steht nur eine schlichte Marke des laufenden Durchgangs (kein Context – sonst Speicherleck).
    private static final Object SPERRE = new Object();
    private static Object laufend;
    private static boolean nachholen; // während eines Durchgangs kam etwas Neues (oder „jetzt“) dazu

    private Durchgang aktuell; // Durchgang dieses Dienstes, damit onStopJob ihn abbrechen kann

    /** Zugang zum Server merken (kommt bei jeder Abgabe von der Web-App mit). */
    static void zugangMerken(Context ctx, String url, String token) {
        ctx.getSharedPreferences(SPEICHER, Context.MODE_PRIVATE).edit()
                .putString("url", url == null ? "" : url)
                .putString("token", token == null ? "" : token)
                .apply();
    }

    /** Auftrag an Android: hochladen, sobald Netz da ist. Ersetzt eine laufende Wartezeit (sofort neu versuchen). */
    static void planen(Context ctx) {
        synchronized (SPERRE) {
            if (laufend != null) {
                nachholen = true; // der laufende Durchgang nimmt neue Aufnahmen mit (oder plant am Ende neu)
                return;
            }
            JobInfo auftrag = new JobInfo.Builder(JOB_NUMMER, new ComponentName(ctx, SprachHochladen.class))
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .setPersisted(true) // übersteht einen Neustart des Handys (RECEIVE_BOOT_COMPLETED)
                    .setBackoffCriteria(30_000, JobInfo.BACKOFF_POLICY_EXPONENTIAL)
                    .build();
            ctx.getSystemService(JobScheduler.class).schedule(auftrag);
        }
    }

    /** Beim Öffnen der App: Warten Aufnahmen, aber Android hat keinen Auftrag mehr? Dann neu planen. */
    static void planenFallsNoetig(Context ctx) {
        if (ctx.getSystemService(JobScheduler.class).getPendingJob(JOB_NUMMER) == null && Sprachablage.wartetEtwas(ctx)) {
            planen(ctx);
        }
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        Durchgang d = new Durchgang(getApplicationContext(), params);
        synchronized (SPERRE) {
            if (aktuell != null) aktuell.abbrechen(); // sollte nicht vorkommen – sicher ist sicher
            aktuell = d;
            laufend = d.marke;
        }
        new Thread(d, "sprache-hochladen").start();
        return true; // Arbeit läuft im Hintergrund weiter, Ende meldet jobFinished
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        // Android nimmt das Netz oder die Zeit weg: Übertragung abbrechen, später neu
        synchronized (SPERRE) {
            if (aktuell != null) {
                aktuell.abbrechen();
                if (laufend == aktuell.marke) laufend = null;
                aktuell = null;
            }
        }
        return true;
    }

    /** Ein Durchgang: alle wartenden Aufnahmen nacheinander, älteste zuerst; neue, die währenddessen kommen, gleich mit. */
    private final class Durchgang implements Runnable {
        private final Context ctx;
        private final JobParameters params;
        private final Object marke = new Object();
        private final CountDownLatch stopp = new CountDownLatch(1); // weckt das Warten zwischen zwei Abfragen
        private final long frist = SystemClock.elapsedRealtime() + ABFRAGE_HOECHSTENS;
        private volatile boolean abgebrochen;
        private volatile HttpURLConnection verbindung;

        Durchgang(Context ctx, JobParameters params) {
            this.ctx = ctx;
            this.params = params;
        }

        void abbrechen() {
            abgebrochen = true;
            stopp.countDown();
            HttpURLConnection v = verbindung;
            if (v != null) v.disconnect();
        }

        @Override
        public void run() {
            int erkannt = 0;
            boolean nochmal = false;
            SharedPreferences s = ctx.getSharedPreferences(SPEICHER, Context.MODE_PRIVATE);
            while (!abgebrochen) {
                JSONObject n;
                synchronized (SPERRE) {
                    n = Sprachablage.naechsteWartende(ctx);
                    if (n == null) {
                        if (laufend == marke) laufend = null; // ab hier plant eine neue Abgabe wieder selbst
                        nachholen = false;                    // alles Neue ist schon mit erledigt
                        break;
                    }
                }
                String url = s.getString("url", "");
                String token = s.getString("token", "");
                if (url.isEmpty() || token.isEmpty() || !Webansicht.eigeneAdresse(Uri.parse(url))) {
                    // Ohne gültigen Zugang hilft Warten nicht – die nächste Abgabe bringt ihn wieder mit
                    Sprachablage.zustandSetzen(ctx, n.optString("id"), Sprachablage.WARTET, "", "Kein Zugang zum Server eingerichtet");
                    break;
                }
                Ergebnis e = bearbeiten(n, url.replaceAll("/+$", ""), token);
                // Abgebrochen: „wartet“ nicht merken (war nur der Abbruch). Ein fertiges Ergebnis aber schon –
                // der Server hat den Auftrag danach womöglich schon gelöscht.
                if (abgebrochen && Sprachablage.WARTET.equals(e.zustand)) break;
                Sprachablage.zustandSetzen(ctx, n.optString("id"), e.zustand, e.text, e.fehler);
                if (Sprachablage.WARTET.equals(e.zustand)) {
                    nochmal = true; // Server nicht erreichbar o. Ä.: später mit Wartezeit noch einmal
                    break;
                }
                if (Sprachablage.ERKANNT.equals(e.zustand)) erkannt++;
                MainActivity.sprachstandMelden();
            }
            boolean neu;
            synchronized (SPERRE) {
                if (laufend == marke) laufend = null;
                neu = nachholen;
                nachholen = false;
            }
            if (erkannt > 0) benachrichtigen(ctx, erkannt);
            if (abgebrochen) return;
            jobFinished(params, nochmal);
            // Ohne Neuversuch beendet (z. B. kein Zugang), aber inzwischen kam eine Abgabe mit neuem Zugang:
            // gleich wieder einplanen. Mit Neuversuch nimmt der nächste Durchgang sie ohnehin mit.
            if (neu && !nochmal) planen(ctx);
        }

        /**
         * Eine Aufnahme: als Auftrag abgeben (falls noch nicht geschehen), dann nach dem Ergebnis fragen.
         * Rückgabe „wartet“ = später noch einmal (Server weg, noch nicht fertig, Zeit um).
         */
        private Ergebnis bearbeiten(JSONObject n, String basis, String token) {
            String id = n.optString("id");
            String auftrag = basis + "/api/sprache/auftrag/" + id; // id nur [A-Za-z0-9-], passt so in die Adresse
            if (!n.optBoolean("hochgeladen", false)) {
                File aufnahme = Sprachablage.audioDatei(ctx, id);
                if (!aufnahme.isFile()) return new Ergebnis(Sprachablage.FEHLER, "", "Die Aufnahme fehlt auf dem Handy.");
                int code;
                try {
                    code = senden(auftrag, token, aufnahme, n.optString("mime", "application/octet-stream"), 60_000).code;
                } catch (IOException e) {
                    return new Ergebnis(Sprachablage.WARTET, "", "Server nicht erreichbar");
                }
                if (code == 404) return langeVerbindung(basis, token, aufnahme, n); // alter Server ohne Aufträge
                if (code != 200 && code != 202) return ergebnisFuer(code);
                // 202 = neuer Auftrag, 200 = gab es schon. Ab jetzt nur noch fragen, auch nach einer Unterbrechung.
                Sprachablage.hochgeladenSetzen(ctx, id, true);
                Sprachablage.zustandSetzen(ctx, id, Sprachablage.WARTET, "", AUF_DEM_SERVER);
            }
            return abfragen(auftrag, token, id);
        }

        /** GET …/auftrag/<id> alle 3 Sekunden, bis das Ergebnis da ist oder die 8 Minuten um sind. */
        private Ergebnis abfragen(String auftrag, String token, String id) {
            while (!abgebrochen && SystemClock.elapsedRealtime() < frist) {
                Antwort a;
                try {
                    a = holen(auftrag, token);
                } catch (IOException e) {
                    return new Ergebnis(Sprachablage.WARTET, "", "Server nicht erreichbar"); // nächstes Mal nur fragen
                }
                if (a.code == 404) {
                    // Server kennt den Auftrag nicht mehr (Neustart, aufgeräumt): beim nächsten Mal neu hochladen
                    Sprachablage.hochgeladenSetzen(ctx, id, false);
                    return new Ergebnis(Sprachablage.WARTET, "", "Server kennt die Aufnahme nicht mehr – wird neu geschickt");
                }
                if (a.code != 200) return wartendFuer(a.code);
                if (a.text == null) return new Ergebnis(Sprachablage.WARTET, "", "Server antwortet unerwartet");
                JSONObject stand;
                try {
                    stand = new JSONObject(a.text);
                } catch (JSONException e) {
                    return new Ergebnis(Sprachablage.WARTET, "", "Server antwortet unerwartet");
                }
                String zustand = stand.optString("zustand", "");
                if ("fertig".equals(zustand) || "fehler".equals(zustand)) {
                    abgeholt(auftrag, token);
                    if ("fehler".equals(zustand)) {
                        String grund = stand.optString("fehler", "").trim();
                        return new Ergebnis(Sprachablage.FEHLER, "",
                                grund.isEmpty() ? "Spracherkennung auf dem Server fehlgeschlagen." : grund);
                    }
                    String text = stand.optString("text", "").trim();
                    return text.isEmpty()
                            ? new Ergebnis(Sprachablage.LEER, "", "")
                            : new Ergebnis(Sprachablage.ERKANNT, text, "");
                }
                // "wartet" oder "laeuft": kurz warten (Abbruch weckt sofort)
                try {
                    if (stopp.await(ABFRAGE_ABSTAND, TimeUnit.MILLISECONDS)) break;
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    break;
                }
            }
            return new Ergebnis(Sprachablage.WARTET, "", AUF_DEM_SERVER); // Zeit um: nächster Durchgang fragt weiter
        }

        /** POST …/auftrag/<id>/fertig: Server darf den Auftrag löschen. Klappt es nicht, räumt der Server selbst auf. */
        private void abgeholt(String auftrag, String token) {
            HttpURLConnection v = null;
            try {
                v = oeffnen(auftrag + "/fertig", token, 10_000, 15_000);
                v.setRequestMethod("POST");
                v.setDoOutput(true);
                v.setFixedLengthStreamingMode(0);
                v.getOutputStream().close();
                v.getResponseCode();
            } catch (IOException e) {
                // egal
            } finally {
                verbindung = null;
                if (v != null) v.disconnect();
            }
        }

        /** Rückfall für alte Server: POST /api/sprache, die Antwort {"text": "..."} kommt erst nach der Erkennung. */
        private Ergebnis langeVerbindung(String basis, String token, File aufnahme, JSONObject n) {
            Antwort a;
            try {
                a = senden(basis + "/api/sprache", token, aufnahme, n.optString("mime", "application/octet-stream"), 7 * 60_000);
            } catch (IOException e) {
                return new Ergebnis(Sprachablage.WARTET, "", "Server nicht erreichbar");
            }
            if (a.code != 200) return ergebnisFuer(a.code);
            if (a.text == null) return new Ergebnis(Sprachablage.FEHLER, "", "Antwort des Servers ist zu lang.");
            try {
                String text = new JSONObject(a.text).optString("text", "").trim();
                return text.isEmpty()
                        ? new Ergebnis(Sprachablage.LEER, "", "")
                        : new Ergebnis(Sprachablage.ERKANNT, text, "");
            } catch (JSONException e) {
                return new Ergebnis(Sprachablage.FEHLER, "", "Antwort des Servers ist nicht lesbar.");
            }
        }

        /** Aufnahme per POST schicken (Body = Datei). */
        private Antwort senden(String adresse, String token, File aufnahme, String mime, int lesezeit) throws IOException {
            HttpURLConnection v = null;
            try {
                v = oeffnen(adresse, token, 15_000, lesezeit);
                v.setRequestMethod("POST");
                v.setDoOutput(true);
                v.setFixedLengthStreamingMode(aufnahme.length());
                v.setRequestProperty("Content-Type", mime);
                try (InputStream ein = new FileInputStream(aufnahme); OutputStream aus = v.getOutputStream()) {
                    byte[] stueck = new byte[16 * 1024];
                    for (int k; (k = ein.read(stueck)) != -1; ) aus.write(stueck, 0, k);
                }
                return antwort(v);
            } finally {
                verbindung = null;
                if (v != null) v.disconnect();
            }
        }

        /** GET (Stand eines Auftrags). */
        private Antwort holen(String adresse, String token) throws IOException {
            HttpURLConnection v = null;
            try {
                v = oeffnen(adresse, token, 10_000, 15_000);
                return antwort(v);
            } finally {
                verbindung = null;
                if (v != null) v.disconnect();
            }
        }

        /** Verbindung vorbereiten; onStopJob kann sie über „verbindung“ jederzeit trennen. */
        private HttpURLConnection oeffnen(String adresse, String token, int verbindungszeit, int lesezeit) throws IOException {
            HttpURLConnection v = (HttpURLConnection) new URL(adresse).openConnection();
            verbindung = v;
            if (abgebrochen) throw new IOException("abgebrochen");
            v.setInstanceFollowRedirects(false); // den Schlüssel nie an eine umgeleitete Adresse schicken
            v.setConnectTimeout(verbindungszeit);
            v.setReadTimeout(lesezeit);
            v.setRequestProperty("Authorization", "Bearer " + token);
            v.setRequestProperty("Accept", "application/json");
            return v;
        }
    }

    /** Code und Text einer Antwort (text nur bei 200; null, wenn länger als 256 KB). */
    private static final class Antwort {
        final int code;
        final String text;

        Antwort(int code, String text) {
            this.code = code;
            this.text = text;
        }
    }

    /** Antwort lesen – von Hand, höchstens 256 KB (readAllBytes() gibt es erst ab Android 13). */
    private static Antwort antwort(HttpURLConnection v) throws IOException {
        int code = v.getResponseCode();
        if (code != 200) return new Antwort(code, "");
        ByteArrayOutputStream puffer = new ByteArrayOutputStream();
        try (InputStream ein = v.getInputStream()) {
            byte[] stueck = new byte[8192];
            for (int k; (k = ein.read(stueck)) != -1; ) {
                puffer.write(stueck, 0, k);
                if (puffer.size() > MAX_ANTWORT) return new Antwort(code, null);
            }
        }
        return new Antwort(code, puffer.toString("UTF-8"));
    }

    /** Was beim Hochladen herauskam. */
    private static final class Ergebnis {
        final String zustand;
        final String text;
        final String fehler;

        Ergebnis(String zustand, String text, String fehler) {
            this.zustand = zustand;
            this.text = text;
            this.fehler = fehler;
        }
    }

    /** Antworten beim Abfragen außer 200 und 404: immer „wartet“, später noch einmal. */
    private static Ergebnis wartendFuer(int code) {
        if (code == 401 || code == 403) return new Ergebnis(Sprachablage.WARTET, "", "Zugangsschlüssel passt nicht");
        if (code == 503) return new Ergebnis(Sprachablage.WARTET, "", "Server ist noch beschäftigt");
        if (code >= 500) return new Ergebnis(Sprachablage.WARTET, "", "Server nicht erreichbar");
        return new Ergebnis(Sprachablage.WARTET, "", "Server antwortet unerwartet (" + code + ")");
    }

    /** Antworten beim Hochladen außer 200/202 (und 404 beim Auftrag). */
    private static Ergebnis ergebnisFuer(int code) {
        switch (code) {
            case 501:
                return new Ergebnis(Sprachablage.FEHLER, "", "Auf dem Server ist keine Spracherkennung (Whisper) eingerichtet.");
            case 400:
            case 413:
            case 415:
            case 422:
                // Ein Neuversuch hilft hier nicht: Aufnahme kaputt, zu lang oder falsches Format
                return new Ergebnis(Sprachablage.FEHLER, "", "Server lehnt die Aufnahme ab (" + code + ").");
            case 401:
            case 403:
                return new Ergebnis(Sprachablage.WARTET, "", "Zugangsschlüssel passt nicht");
            case 503:
                return new Ergebnis(Sprachablage.WARTET, "", "Server ist noch beschäftigt");
            default:
                if (code >= 500) return new Ergebnis(Sprachablage.WARTET, "", "Server nicht erreichbar");
                // z. B. 429 oder 404 beim alten Weg: Aufnahme behalten, später noch einmal
                return new Ergebnis(Sprachablage.WARTET, "", "Server antwortet unerwartet (" + code + ")");
        }
    }

    /** „Sprachnachricht erkannt“ – nur wenn die App nicht vorne ist und Benachrichtigungen erlaubt sind. */
    private static void benachrichtigen(Context ctx, int anzahl) {
        if (MainActivity.imVordergrund()) return; // dort zeigt die Web-App das Ergebnis selbst
        NotificationManager verwaltung = ctx.getSystemService(NotificationManager.class);
        if (!verwaltung.areNotificationsEnabled()) return;
        if (Build.VERSION.SDK_INT >= 33
                && ctx.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            return;
        }
        kanalAnlegen(ctx);
        Intent oeffnen = new Intent(ctx, MainActivity.class)
                .putExtra(MainActivity.ZIEL, "/aufgaben")
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        Notification b = new Notification.Builder(ctx, KANAL)
                .setSmallIcon(R.drawable.symbol_benachrichtigung)
                .setContentTitle(anzahl == 1 ? "Sprachnachricht erkannt" : anzahl + " Sprachnachrichten erkannt")
                .setContentText("Unter Aufgaben bearbeiten")
                .setContentIntent(PendingIntent.getActivity(ctx, NUMMER, oeffnen,
                        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE))
                .setAutoCancel(true)
                .setCategory(Notification.CATEGORY_STATUS)
                .build();
        verwaltung.notify(NUMMER, b);
    }

    /** Eigener „Kanal“: Ton usw. lässt sich in den Android-Einstellungen getrennt von den Erinnerungen einstellen. */
    private static void kanalAnlegen(Context ctx) {
        NotificationChannel kanal = new NotificationChannel(KANAL, "Sprachnachrichten", NotificationManager.IMPORTANCE_DEFAULT);
        kanal.setDescription("Meldung, wenn eine Sprachnachricht im Hintergrund erkannt wurde");
        ctx.getSystemService(NotificationManager.class).createNotificationChannel(kanal);
    }
}
