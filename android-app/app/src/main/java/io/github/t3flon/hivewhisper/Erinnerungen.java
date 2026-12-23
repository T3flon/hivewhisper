package io.github.t3flon.hivewhisper;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;

/**
 * Tägliche Erinnerung an fällige Aufgaben – auch wenn die App zu ist.
 *
 * Ablauf:
 *  1. Die Web-App schickt bei jeder Änderung die offenen Aufgaben (Datum + Text), ob die Erinnerung an ist
 *     und die Uhrzeit (AppBruecke.erinnerungen → speichern). Android merkt sich das in den App-Einstellungen.
 *  2. Ein Wecker (AlarmManager) klingelt einmal am Tag zur gewählten Uhrzeit (ErinnerungWecker).
 *  3. Sind dann Aufgaben fällig oder überfällig, kommt EINE Benachrichtigung mit allen auf einmal.
 *     Antippen öffnet die Aufgaben in der App.
 *
 * Kurz vor der Benachrichtigung holt Android die frische Liste vom eigenen Server (auffrischen) –
 * so kommen auch Aufgaben mit, die am PC angelegt wurden. Ohne Netz gilt die Liste vom letzten Öffnen der App.
 */
final class Erinnerungen {

    static final String KANAL = "aufgaben";
    private static final String SPEICHER = "erinnerungen";
    private static final int NUMMER = 1;            // Benachrichtigungs-Nummer (ersetzt jeweils die alte)
    private static final int MAX_ZEILEN = 6;        // mehr zeigt Android in einer Benachrichtigung nicht sinnvoll an

    private Erinnerungen() {
    }

    /** Neue Angaben aus der Web-App übernehmen und den Wecker neu stellen. Rückgabe: false bei kaputten Angaben. */
    static boolean speichern(Context ctx, String json) {
        try {
            JSONObject angaben = new JSONObject(json);
            JSONObject server = angaben.optJSONObject("server");
            ctx.getSharedPreferences(SPEICHER, Context.MODE_PRIVATE).edit()
                    // Zugang zum eigenen Server für die frische Liste (ErinnerungWecker); ohne Erinnerung gelöscht
                    .putString("url", server != null ? server.optString("url", "") : "")
                    .putString("token", server != null ? server.optString("token", "") : "")
                    .putBoolean("an", angaben.optBoolean("an", false))
                    .putString("zeit", angaben.optString("zeit", "08:00"))
                    .putString("aufgaben", angaben.optJSONArray("aufgaben") != null
                            ? angaben.getJSONArray("aufgaben").toString() : "[]")
                    .apply();
        } catch (JSONException e) {
            return false;
        }
        planen(ctx);
        StartWidget.auffrischen(ctx);
        return true;
    }

    /** Wecker für die nächste Erinnerung stellen – oder abschalten, wenn die Erinnerung aus ist. */
    static void planen(Context ctx) {
        SharedPreferences s = ctx.getSharedPreferences(SPEICHER, Context.MODE_PRIVATE);
        AlarmManager wecker = ctx.getSystemService(AlarmManager.class);
        PendingIntent ausloeser = weckerAusloeser(ctx);
        wecker.cancel(ausloeser);
        if (!s.getBoolean("an", false)) return;

        LocalTime uhrzeit = uhrzeit(s.getString("zeit", "08:00"));
        LocalDateTime naechste = LocalDate.now().atTime(uhrzeit);
        if (!naechste.isAfter(LocalDateTime.now())) naechste = naechste.plusDays(1);
        long zeitpunkt = naechste.atZone(ZoneId.systemDefault()).toInstant().toEpochMilli();
        // Nicht auf die Minute genau (dafür bräuchte die App eine Sonderberechtigung), aber auch im Ruhemodus
        wecker.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, zeitpunkt, ausloeser);
    }

    /**
     * Holt die frische Liste vom eigenen Server (GET /api/erinnerungen) und merkt sie sich.
     * Läuft im Hintergrund-Thread (Netz). Klappt es nicht (kein Netz, Server aus), bleibt die alte Liste.
     * Den Schlüssel bekommt nur der eigene Server: gleicher Rechner und Port wie BuildConfig.IMKER_URL, nur https.
     */
    static boolean auffrischen(Context ctx) {
        SharedPreferences s = ctx.getSharedPreferences(SPEICHER, Context.MODE_PRIVATE);
        String url = s.getString("url", "");
        String token = s.getString("token", "");
        if (url.isEmpty() || token.isEmpty() || !Webansicht.eigeneAdresse(android.net.Uri.parse(url))) return false;
        java.net.HttpURLConnection verbindung = null;
        try {
            verbindung = (java.net.HttpURLConnection) new java.net.URL(url.replaceAll("/+$", "") + "/api/erinnerungen").openConnection();
            verbindung.setConnectTimeout(4000); // zusammen unter den 10 Sekunden, die Android dem Wecker gibt
            verbindung.setReadTimeout(4000);
            verbindung.setRequestProperty("Authorization", "Bearer " + token);
            verbindung.setRequestProperty("Accept", "application/json");
            if (verbindung.getResponseCode() != 200) return false;
            String text;
            try (java.io.InputStream ein = verbindung.getInputStream()) {
                // Von Hand lesen: readAllBytes() gibt es erst ab Android 13
                java.io.ByteArrayOutputStream puffer = new java.io.ByteArrayOutputStream();
                byte[] stueck = new byte[8192];
                for (int n; (n = ein.read(stueck)) != -1; ) {
                    puffer.write(stueck, 0, n);
                    if (puffer.size() > 512 * 1024) return false; // so lang wird die Liste nie
                }
                text = puffer.toString("UTF-8");
            }
            JSONArray aufgaben = new JSONObject(text).getJSONArray("aufgaben");
            s.edit().putString("aufgaben", aufgaben.toString()).apply();
            StartWidget.auffrischen(ctx);
            return true;
        } catch (java.io.IOException | JSONException e) {
            return false;
        } finally {
            if (verbindung != null) verbindung.disconnect();
        }
    }

    /** Benachrichtigung mit allen heute fälligen und überfälligen Aufgaben. Rückgabe: Anzahl (0 = nichts gezeigt). */
    static int anzeigen(Context ctx) {
        List<String> faellig = faelligeTexte(ctx);
        if (faellig.isEmpty()) return 0;
        kanalAnlegen(ctx);

        int anzahl = faelligeAnzahl(ctx);
        String titel = titelFuer(anzahl);
        Notification.InboxStyle liste = new Notification.InboxStyle();
        for (int i = 0; i < Math.min(faellig.size(), MAX_ZEILEN); i++) liste.addLine(faellig.get(i));
        if (faellig.size() > MAX_ZEILEN) liste.setSummaryText("und " + (faellig.size() - MAX_ZEILEN) + " weitere");

        Notification n = new Notification.Builder(ctx, KANAL)
                .setSmallIcon(R.drawable.symbol_benachrichtigung)
                .setContentTitle(titel)
                .setContentText(faellig.get(0))
                .setStyle(liste)
                .setContentIntent(aufgabenOeffnen(ctx))
                .setAutoCancel(true)
                .setCategory(Notification.CATEGORY_REMINDER)
                .build();
        ctx.getSystemService(NotificationManager.class).notify(NUMMER, n);
        return anzahl;
    }

    /** „1 Aufgabe fällig“ / „16 Aufgaben fällig“ */
    static String titelFuer(int anzahl) {
        return anzahl == 1 ? "1 Aufgabe fällig" : anzahl + " Aufgaben fällig";
    }

    /**
     * Summe der fälligen Aufgaben. Eine Zeile kann mehrere Aufgaben sein (gleiche Aufgabe für mehrere Völker):
     * das Feld „anzahl“ sagt wie viele; fehlt es (alte Daten), zählt die Zeile als 1.
     */
    static int faelligeAnzahl(Context ctx) {
        int summe = 0;
        String heute = LocalDate.now().toString();
        try {
            JSONArray alle = new JSONArray(ctx.getSharedPreferences(SPEICHER, Context.MODE_PRIVATE).getString("aufgaben", "[]"));
            for (int i = 0; i < alle.length(); i++) {
                JSONObject a = alle.getJSONObject(i);
                String datum = a.optString("datum", "");
                if (!datum.isEmpty() && datum.compareTo(heute) <= 0) summe += Math.max(1, a.optInt("anzahl", 1));
            }
        } catch (JSONException e) {
            // kaputte Angaben: lieber keine Erinnerung als ein Absturz
        }
        return summe;
    }

    /** Einträge mit Datum bis einschließlich heute; die Web-App liefert sie schon sortiert und zusammengefasst. */
    static List<String> faelligeTexte(Context ctx) {
        List<String> texte = new ArrayList<>();
        String heute = LocalDate.now().toString(); // 2026-12-06 – gleiche Schreibweise wie in der Web-App
        try {
            JSONArray alle = new JSONArray(ctx.getSharedPreferences(SPEICHER, Context.MODE_PRIVATE).getString("aufgaben", "[]"));
            for (int i = 0; i < alle.length(); i++) {
                JSONObject a = alle.getJSONObject(i);
                String datum = a.optString("datum", "");
                if (!datum.isEmpty() && datum.compareTo(heute) <= 0) texte.add(a.optString("text", "Aufgabe"));
            }
        } catch (JSONException e) {
            // kaputte Angaben: lieber keine Erinnerung als ein Absturz
        }
        return texte;
    }

    /** „Kanal“ für die Android-Einstellungen: Dort lässt sich Ton, Vibration usw. für Erinnerungen einstellen. */
    static void kanalAnlegen(Context ctx) {
        NotificationChannel kanal = new NotificationChannel(KANAL, "Fällige Aufgaben", NotificationManager.IMPORTANCE_DEFAULT);
        kanal.setDescription("Tägliche Erinnerung an fällige Aufgaben (Behandlung, Kontrolle, Charge nachtragen …)");
        ctx.getSystemService(NotificationManager.class).createNotificationChannel(kanal);
    }

    private static PendingIntent weckerAusloeser(Context ctx) {
        Intent i = new Intent(ctx, ErinnerungWecker.class);
        return PendingIntent.getBroadcast(ctx, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent aufgabenOeffnen(Context ctx) {
        Intent i = new Intent(ctx, MainActivity.class)
                .putExtra(MainActivity.ZIEL, "/aufgaben")
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(ctx, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    // "08:00" → 8:00 Uhr; Unsinn → 8:00 Uhr
    private static LocalTime uhrzeit(String text) {
        try {
            return LocalTime.parse(text);
        } catch (RuntimeException e) {
            return LocalTime.of(8, 0);
        }
    }
}
