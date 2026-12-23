package io.github.t3flon.hivewhisper;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/**
 * Ablage der Sprachnachrichten auf dem Handy (Etappe 7), bis die Web-App das Ergebnis abholt.
 *
 * Je Nachricht zwei Dateien unter getFilesDir()/sprachnachrichten/:
 *   <id>.audio   die Aufnahme, so wie die Web-App sie aufgenommen hat
 *   <id>.json    {id, mime, zeit, zustand, text, fehler, hochgeladen}
 *     zustand  "wartet"  noch nicht beim Server (fehler = letzter Grund, z. B. „Server nicht erreichbar“)
 *              "erkannt" Whisper hat Text erkannt (text)
 *              "leer"    Whisper hat nichts verstanden
 *              "fehler"  der Server lehnt die Aufnahme ab (fehler = Grund) – ein Neuversuch hilft nicht
 *     hochgeladen  true, sobald die Aufnahme als Auftrag beim Server liegt (dann nur noch nach dem Ergebnis fragen)
 *
 * Brücke (Web-App) und Hintergrund-Job (SprachHochladen) greifen gleichzeitig zu. Deshalb sind alle
 * Methoden klein und synchronized; die lange Übertragung zum Server liegt außerhalb.
 * Die .json-Datei wird atomar geschrieben (erst .tmp, dann umbenennen) – ein Absturz mittendrin
 * hinterlässt nie eine halbe Datei.
 */
final class Sprachablage {

    static final String WARTET = "wartet";
    static final String ERKANNT = "erkannt";
    static final String LEER = "leer";
    static final String FEHLER = "fehler";

    /** Größte Aufnahme (dekodiert). Eine Minute Opus sind rund 0,5 MB – 8 MB reichen dicke. */
    static final int MAX_GROESSE = 8 * 1024 * 1024;

    private static final String ORDNER = "sprachnachrichten";

    private Sprachablage() {
    }

    /** Nur Buchstaben, Ziffern und Bindestrich – die id wird Teil eines Dateinamens. */
    static boolean gueltigeId(String id) {
        return id != null && id.matches("[A-Za-z0-9-]{1,80}");
    }

    /**
     * Neue Aufnahme ablegen. Gibt es die id schon (Web-App hat doppelt abgegeben), bleibt alles, wie es ist.
     * Erst die Aufnahme, dann die .json: Der Job sieht eine Nachricht erst, wenn beides vollständig da ist.
     */
    static synchronized boolean ablegen(Context ctx, String id, byte[] aufnahme, String mime) {
        if (!gueltigeId(id)) return false;
        File meta = metaDatei(ctx, id);
        if (meta.exists()) return true;
        try {
            atomarSchreiben(audioDatei(ctx, id), aufnahme);
            JSONObject angaben = new JSONObject()
                    .put("id", id)
                    .put("mime", mime)
                    .put("zeit", System.currentTimeMillis())
                    .put("zustand", WARTET)
                    .put("text", "")
                    .put("fehler", "");
            atomarSchreiben(meta, angaben.toString().getBytes(StandardCharsets.UTF_8));
            return true;
        } catch (IOException | JSONException e) {
            //noinspection ResultOfMethodCallIgnored
            audioDatei(ctx, id).delete();
            return false;
        }
    }

    /** Alle Nachrichten für die Web-App: [{id, zustand, text, fehler}], älteste zuerst. */
    static synchronized JSONArray stand(Context ctx) {
        JSONArray liste = new JSONArray();
        for (JSONObject n : alle(ctx)) {
            try {
                liste.put(new JSONObject()
                        .put("id", n.optString("id"))
                        .put("zustand", n.optString("zustand", WARTET))
                        .put("text", n.optString("text", ""))
                        .put("fehler", n.optString("fehler", "")));
            } catch (JSONException e) {
                // kann bei Text-Werten nicht passieren
            }
        }
        return liste;
    }

    /** Die älteste Nachricht, die noch zum Server muss – null, wenn keine wartet. */
    static synchronized JSONObject naechsteWartende(Context ctx) {
        for (JSONObject n : alle(ctx)) {
            if (WARTET.equals(n.optString("zustand", WARTET))) return n;
        }
        return null;
    }

    /** Wartet noch mindestens eine Nachricht? */
    static boolean wartetEtwas(Context ctx) {
        return naechsteWartende(ctx) != null;
    }

    /**
     * Neuen Zustand merken. Hat die Web-App die Nachricht inzwischen quittiert (gelöscht),
     * wird sie nicht wieder angelegt.
     */
    static synchronized void zustandSetzen(Context ctx, String id, String zustand, String text, String fehler) {
        File meta = metaDatei(ctx, id);
        JSONObject n = lesen(meta);
        if (n == null) return;
        try {
            n.put("zustand", zustand).put("text", text).put("fehler", fehler);
            atomarSchreiben(meta, n.toString().getBytes(StandardCharsets.UTF_8));
        } catch (IOException | JSONException e) {
            // Speicher voll o. Ä.: der alte Zustand bleibt, der Job versucht es später noch einmal
        }
    }

    /**
     * Merken, ob die Aufnahme schon als Auftrag beim Server liegt („hochgeladen“). Dann fragt der nächste
     * Durchgang nur noch nach dem Ergebnis, statt sie noch einmal zu schicken.
     */
    static synchronized void hochgeladenSetzen(Context ctx, String id, boolean hochgeladen) {
        File meta = metaDatei(ctx, id);
        JSONObject n = lesen(meta);
        if (n == null) return;
        try {
            n.put("hochgeladen", hochgeladen);
            atomarSchreiben(meta, n.toString().getBytes(StandardCharsets.UTF_8));
        } catch (IOException | JSONException e) {
            // dann wird beim nächsten Mal eben noch einmal hochgeladen – der Server kennt die id schon
        }
    }

    /** Die Web-App hat das Ergebnis übernommen: Aufnahme und Angaben löschen. */
    static synchronized void loeschen(Context ctx, String id) {
        if (!gueltigeId(id)) return;
        for (String endung : new String[]{".audio", ".json", ".audio.tmp", ".json.tmp"}) {
            //noinspection ResultOfMethodCallIgnored
            new File(ordner(ctx), id + endung).delete();
        }
    }

    /** Die Aufnahme zu einer id (zum Hochladen). */
    static File audioDatei(Context ctx, String id) {
        return new File(ordner(ctx), id + ".audio");
    }

    // ---- intern ----

    private static File metaDatei(Context ctx, String id) {
        return new File(ordner(ctx), id + ".json");
    }

    private static File ordner(Context ctx) {
        File ordner = new File(ctx.getFilesDir(), ORDNER);
        //noinspection ResultOfMethodCallIgnored
        ordner.mkdirs();
        return ordner;
    }

    /** Alle lesbaren .json-Dateien, nach Zeit sortiert (älteste zuerst). */
    private static List<JSONObject> alle(Context ctx) {
        List<JSONObject> liste = new ArrayList<>();
        File[] dateien = ordner(ctx).listFiles((d, name) -> name.endsWith(".json"));
        if (dateien == null) return liste;
        for (File f : dateien) {
            JSONObject n = lesen(f);
            if (n != null && gueltigeId(n.optString("id"))) liste.add(n);
        }
        liste.sort(Comparator.comparingLong(n -> n.optLong("zeit", 0)));
        return liste;
    }

    /** .json lesen; null, wenn es sie nicht gibt oder sie kaputt ist. */
    private static JSONObject lesen(File datei) {
        if (!datei.isFile()) return null;
        try (InputStream ein = new FileInputStream(datei)) {
            // Von Hand lesen: readAllBytes() gibt es erst ab Android 13
            ByteArrayOutputStream puffer = new ByteArrayOutputStream();
            byte[] stueck = new byte[4096];
            for (int n; (n = ein.read(stueck)) != -1; ) {
                puffer.write(stueck, 0, n);
                if (puffer.size() > 256 * 1024) return null; // so groß wird eine Angabe nie
            }
            return new JSONObject(puffer.toString("UTF-8"));
        } catch (IOException | JSONException e) {
            return null;
        }
    }

    /** Erst in <name>.tmp schreiben, auf den Speicher bringen, dann umbenennen. */
    private static void atomarSchreiben(File ziel, byte[] inhalt) throws IOException {
        File tmp = new File(ziel.getPath() + ".tmp");
        try (FileOutputStream aus = new FileOutputStream(tmp)) {
            aus.write(inhalt);
            aus.getFD().sync();
        }
        if (!tmp.renameTo(ziel)) {
            //noinspection ResultOfMethodCallIgnored
            tmp.delete();
            throw new IOException("Umbenennen fehlgeschlagen");
        }
    }
}
