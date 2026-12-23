package io.github.t3flon.hivewhisper;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;

import java.io.IOException;
import java.io.OutputStream;

/**
 * Dateien zwischen Web-App und Handy.
 *
 *  - Auswählen: „Sicherung einspielen“ öffnet die Android-Dateiauswahl.
 *  - Speichern: Sicherung, CSV-Export und Kalender landen unter Download/HiveWhisper.
 *  - Teilen: die gerade gespeicherte Datei per E-Mail, Messenger usw. weitergeben.
 *  - Automatisch: einmal pro Woche eine Sicherung (immer dieselbe Datei) – auch ohne Server ein Stand auf dem Handy.
 *    (Im Browser macht das der Download; in einer WebView gibt es den nicht, deshalb der Weg über
 *    AppBruecke.speichern.)
 */
final class Dateien {

    private static final int ANFRAGE_DATEI = 20;
    static final String ORDNER = Environment.DIRECTORY_DOWNLOADS + "/HiveWhisper";

    private final Activity activity;
    private ValueCallback<Uri[]> offeneAuswahl;
    private Uri zuletztGespeichert; // für „Teilen“ direkt nach dem Speichern
    private String zuletztArt;

    Dateien(Activity activity) {
        this.activity = activity;
    }

    /** Öffnet die Dateiauswahl. Rückgabe false: ging nicht, die WebView bricht dann selbst ab. */
    @SuppressWarnings("deprecation")
    boolean auswaehlen(ValueCallback<Uri[]> rueckruf) {
        if (offeneAuswahl != null) offeneAuswahl.onReceiveValue(null);
        Intent auswahl = new Intent(Intent.ACTION_GET_CONTENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType("*/*");
        try {
            activity.startActivityForResult(Intent.createChooser(auswahl, "Datei wählen"), ANFRAGE_DATEI);
            offeneAuswahl = rueckruf;
            return true;
        } catch (ActivityNotFoundException e) {
            offeneAuswahl = null;
            return false;
        }
    }

    /** Die Dateiauswahl ist zu (aus MainActivity.onActivityResult). */
    void ergebnis(int anfrage, int ergebnis, Intent daten) {
        if (anfrage != ANFRAGE_DATEI || offeneAuswahl == null) return;
        offeneAuswahl.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(ergebnis, daten));
        offeneAuswahl = null;
    }

    /**
     * Speichert eine Datei unter Download/HiveWhisper.
     * Rückgabe: Ort für die Meldung („Download/HiveWhisper/…“) oder null, wenn es nicht geklappt hat.
     * Braucht keine Speicher-Berechtigung (Android 10+ erlaubt das Schreiben in Download über MediaStore).
     */
    String speichern(String dateiname, String art, byte[] inhalt) {
        String name = sichererName(dateiname);
        ContentResolver speicher = activity.getContentResolver();

        ContentValues angaben = new ContentValues();
        angaben.put(MediaStore.Downloads.DISPLAY_NAME, name);
        angaben.put(MediaStore.Downloads.MIME_TYPE, art == null || art.isEmpty() ? "application/octet-stream" : art);
        angaben.put(MediaStore.Downloads.RELATIVE_PATH, ORDNER);
        angaben.put(MediaStore.Downloads.IS_PENDING, 1); // andere Apps sehen die Datei erst, wenn sie fertig ist

        Uri ziel = speicher.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, angaben);
        if (ziel == null) return null;
        try (OutputStream aus = speicher.openOutputStream(ziel)) {
            if (aus == null) throw new IOException("kein Ausgabestrom");
            aus.write(inhalt);
        } catch (IOException e) {
            speicher.delete(ziel, null, null);
            return null;
        }
        angaben.clear();
        angaben.put(MediaStore.Downloads.IS_PENDING, 0);
        speicher.update(ziel, angaben, null, null);
        zuletztGespeichert = ziel;
        zuletztArt = art;
        return "Download/HiveWhisper/" + name;
    }

    /** Die zuletzt gespeicherte Datei teilen (E-Mail, Messenger, Drive …). Rückgabe: false, wenn es keine gibt. */
    boolean teilen() {
        if (zuletztGespeichert == null) return false;
        Intent senden = new Intent(Intent.ACTION_SEND)
                .setType(zuletztArt == null || zuletztArt.isEmpty() ? "application/octet-stream" : zuletztArt)
                .putExtra(Intent.EXTRA_STREAM, zuletztGespeichert)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        activity.startActivity(Intent.createChooser(senden, "Teilen"));
        return true;
    }

    /**
     * Automatische Sicherung: immer dieselbe Datei Download/HiveWhisper/HiveWhisper-Sicherung-automatisch.json,
     * die jedes Mal überschrieben wird (sonst sammeln sich mit der Zeit viele Dateien an).
     * Rückgabe: Ort oder null.
     */
    String automatisch(byte[] inhalt) {
        android.content.SharedPreferences s = activity.getSharedPreferences("dateien", Activity.MODE_PRIVATE);
        String alt = s.getString("autoSicherung", null);
        if (alt != null) {
            try (OutputStream aus = activity.getContentResolver().openOutputStream(Uri.parse(alt), "wt")) {
                if (aus != null) {
                    aus.write(inhalt);
                    return "Download/HiveWhisper/" + AUTO_NAME;
                }
            } catch (IOException | SecurityException | IllegalArgumentException e) {
                // Datei gelöscht oder verschoben: neu anlegen
            }
        }
        String ort = speichern(AUTO_NAME, "application/json", inhalt);
        if (ort != null && zuletztGespeichert != null) s.edit().putString("autoSicherung", zuletztGespeichert.toString()).apply();
        return ort;
    }

    private static final String AUTO_NAME = "HiveWhisper-Sicherung-automatisch.json";

    // Keine Schrägstriche oder Sonderzeichen, die Android als Pfad deuten würde
    private static String sichererName(String dateiname) {
        String name = dateiname == null ? "" : dateiname.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_").trim();
        return name.isEmpty() || name.startsWith(".") ? "imker-app-datei" + name : name;
    }
}
