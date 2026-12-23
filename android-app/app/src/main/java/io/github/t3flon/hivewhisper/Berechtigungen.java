package io.github.t3flon.hivewhisper;

import android.Manifest;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;

import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;

/**
 * Mikrofon, Kamera, Standort und Benachrichtigungen.
 *
 * Ablauf: Die Web-App fragt (z. B. Tippen aufs Mikrofon) → die WebView meldet das hier →
 * falls Android die Berechtigung noch nicht erteilt hat, kommt die bekannte Frage „Zulassen?“ →
 * die Web-App bekommt genau das, was erlaubt wurde.
 *
 * Fremde Seiten bekommen nie etwas (in der App öffnet sich ohnehin nur der eigene Server).
 */
final class Berechtigungen {

    private static final int ANFRAGE_WEB = 10;
    private static final int ANFRAGE_STANDORT = 11;
    private static final int ANFRAGE_BENACHRICHTIGUNG = 12;
    private static final int ANFRAGE_MIKROFON = 13;
    private static final String[] STANDORT = {
            Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION};

    private final Activity activity;

    // Anfragen, die gerade auf die Antwort von Android warten
    private PermissionRequest offeneWebAnfrage;
    private GeolocationPermissions.Callback offenerStandort;
    private String standortHerkunft;
    private Consumer<Boolean> offeneBenachrichtigung;
    private Consumer<Boolean> offenesMikrofon;

    Berechtigungen(Activity activity) {
        this.activity = activity;
    }

    /** Mikrofon oder Kamera für die Web-App. */
    void webAnfrage(PermissionRequest anfrage) {
        if (!Webansicht.eigeneAdresse(anfrage.getOrigin())) {
            anfrage.deny();
            return;
        }
        List<String> fehlend = new ArrayList<>();
        for (String quelle : anfrage.getResources()) {
            String recht = androidRecht(quelle);
            if (recht != null && !erteilt(recht)) fehlend.add(recht);
        }
        if (fehlend.isEmpty()) {
            erlaubtesFreigeben(anfrage);
            return;
        }
        if (offeneWebAnfrage != null) offeneWebAnfrage.deny();
        offeneWebAnfrage = anfrage;
        activity.requestPermissions(fehlend.toArray(new String[0]), ANFRAGE_WEB);
    }

    void webAnfrageAbgebrochen(PermissionRequest anfrage) {
        if (anfrage == offeneWebAnfrage) offeneWebAnfrage = null;
    }

    /** Standort für die Web-App (Lage eines Standes übernehmen). */
    void standort(String herkunft, GeolocationPermissions.Callback rueckruf) {
        if (!Webansicht.eigeneAdresse(Uri.parse(herkunft))) {
            rueckruf.invoke(herkunft, false, false);
            return;
        }
        if (standortErlaubt()) {
            rueckruf.invoke(herkunft, true, false);
            return;
        }
        offenerStandort = rueckruf;
        standortHerkunft = herkunft;
        activity.requestPermissions(STANDORT, ANFRAGE_STANDORT);
    }

    /** Dürfen Benachrichtigungen kommen? (Erst ab Android 13 muss man fragen.) */
    boolean benachrichtigungErlaubt() {
        return android.os.Build.VERSION.SDK_INT < 33 || erteilt(Manifest.permission.POST_NOTIFICATIONS);
    }

    /** Fragt „Benachrichtigungen erlauben?“; antwort bekommt true oder false. */
    void benachrichtigung(Consumer<Boolean> antwort) {
        if (benachrichtigungErlaubt()) {
            antwort.accept(true);
            return;
        }
        offeneBenachrichtigung = antwort;
        activity.requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, ANFRAGE_BENACHRICHTIGUNG);
    }

    /** Mikrofon für die Spracherkennung des Handys (HandySprache); antwort bekommt true oder false. */
    void mikrofon(Consumer<Boolean> antwort) {
        if (erteilt(Manifest.permission.RECORD_AUDIO)) {
            antwort.accept(true);
            return;
        }
        if (offenesMikrofon != null) offenesMikrofon.accept(false);
        offenesMikrofon = antwort;
        activity.requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, ANFRAGE_MIKROFON);
    }

    /** Android hat geantwortet (aus MainActivity.onRequestPermissionsResult). */
    void ergebnis(int anfrage) {
        if (anfrage == ANFRAGE_MIKROFON && offenesMikrofon != null) {
            offenesMikrofon.accept(erteilt(Manifest.permission.RECORD_AUDIO));
            offenesMikrofon = null;
            return;
        }
        if (anfrage == ANFRAGE_BENACHRICHTIGUNG && offeneBenachrichtigung != null) {
            offeneBenachrichtigung.accept(benachrichtigungErlaubt());
            offeneBenachrichtigung = null;
            return;
        }
        if (anfrage == ANFRAGE_WEB && offeneWebAnfrage != null) {
            erlaubtesFreigeben(offeneWebAnfrage);
            offeneWebAnfrage = null;
        } else if (anfrage == ANFRAGE_STANDORT && offenerStandort != null) {
            offenerStandort.invoke(standortHerkunft, standortErlaubt(), false);
            offenerStandort = null;
        }
    }

    // Gibt der Web-App nur frei, was Android auch erlaubt hat; der Rest wird abgelehnt
    private void erlaubtesFreigeben(PermissionRequest anfrage) {
        List<String> frei = new ArrayList<>();
        for (String quelle : anfrage.getResources()) {
            String recht = androidRecht(quelle);
            if (recht != null && erteilt(recht)) frei.add(quelle);
        }
        if (frei.isEmpty()) {
            anfrage.deny();
        } else {
            anfrage.grant(frei.toArray(new String[0]));
        }
    }

    // Welche Android-Berechtigung gehört zu dem, was die Web-App will?
    private static String androidRecht(String quelle) {
        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(quelle)) return Manifest.permission.RECORD_AUDIO;
        if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(quelle)) return Manifest.permission.CAMERA;
        return null; // anderes (z. B. Kopierschutz für Videos) braucht die Imker-App nicht
    }

    private boolean standortErlaubt() {
        return erteilt(STANDORT[0]) || erteilt(STANDORT[1]);
    }

    private boolean erteilt(String recht) {
        return activity.checkSelfPermission(recht) == PackageManager.PERMISSION_GRANTED;
    }
}
