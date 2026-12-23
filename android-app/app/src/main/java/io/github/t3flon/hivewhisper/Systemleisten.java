package io.github.t3flon.hivewhisper;

import android.app.Activity;
import android.graphics.Color;
import android.graphics.Insets;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.widget.FrameLayout;

/**
 * Statusleiste (oben: Uhrzeit, Akku) und Navigationsleiste (unten).
 *
 * Die App zeichnet bis an den Rand; der Rahmen hier hält die Web-App aus den Leisten und der
 * Tastatur heraus. Der Rahmen hat die Farbe der Web-App-Leiste, damit oben und unten alles
 * aus einem Guss aussieht – hell oder dunkel, je nach Farbschema der Web-App.
 */
final class Systemleisten {

    private static final String START_FARBE = "#181825"; // wie <meta name="theme-color"> im Dunkelmodus

    private final Activity activity;
    private FrameLayout rahmen;

    Systemleisten(Activity activity) {
        this.activity = activity;
    }

    /** Legt den Rahmen um den Inhalt (die WebView) und gibt ihn für setContentView zurück. */
    @SuppressWarnings("deprecation") // ab Android 15 ohnehin Standard, für Android 11–14 noch nötig
    View rahmenUm(View inhalt) {
        Window fenster = activity.getWindow();
        fenster.setDecorFitsSystemWindows(false);

        rahmen = new FrameLayout(activity);
        rahmen.addView(inhalt, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        // Abstand zu Statusleiste, Kamera-Loch, Navigationsleiste und – wenn offen – Tastatur
        rahmen.setOnApplyWindowInsetsListener((v, raender) -> {
            Insets leisten = raender.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            Insets tastatur = raender.getInsets(WindowInsets.Type.ime());
            v.setPadding(leisten.left, leisten.top, leisten.right, Math.max(leisten.bottom, tastatur.bottom));
            return WindowInsets.CONSUMED;
        });

        fenster.getDecorView(); // stellt sicher, dass es den InsetsController schon gibt
        farbeSetzen(START_FARBE);
        return rahmen;
    }

    /** Neue Farbe der Leisten; helle Farbe → dunkle Symbole, dunkle Farbe → helle Symbole. */
    void farbeSetzen(String farbe) {
        int wert;
        try {
            wert = Color.parseColor(farbe.trim());
        } catch (RuntimeException e) {
            return; // unbekannte Angabe: Farbe bleibt
        }
        rahmen.setBackgroundColor(wert);
        activity.getWindow().getDecorView().setBackgroundColor(wert);

        WindowInsetsController steuerung = activity.getWindow().getInsetsController();
        if (steuerung == null) return;
        int helleLeisten = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
        boolean hell = Color.luminance(wert) > 0.5f;
        steuerung.setSystemBarsAppearance(hell ? helleLeisten : 0, helleLeisten);
    }
}
