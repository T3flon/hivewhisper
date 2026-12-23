package io.github.t3flon.hivewhisper;

import android.app.Activity;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.webkit.WebView;

/**
 * Meldet der WebView, ob das Handy Internet hat.
 *
 * In einer WebView bleibt navigator.onLine immer true (auch im Flugmodus), solange die App
 * WebView.setNetworkAvailable() nicht aufruft. Die Web-App entscheidet daran, ob der Server erreichbar ist.
 * setNetworkAvailable löst in der Seite die Ereignisse „online“ und „offline“ aus.
 *
 * „Online“ heißt: Es gibt ein Standardnetz mit INTERNET und VALIDATED.
 * Zu Tailscale (ein VPN): Ist ein VPN aktiv, ist DAS VPN das Standardnetz. Im Flugmodus hat es kein Netz
 * mehr darunter; Android kann es dann nicht prüfen und nimmt VALIDATED weg (oder meldet gar kein
 * Standardnetz → onLost). Mit INTERNET allein käme fälschlich „online“ heraus, weil ein VPN diese
 * Eigenschaft von Haus aus mitbringt. VALIDATED reicht also, ohne das VPN extra zu behandeln.
 */
final class Netzstatus extends ConnectivityManager.NetworkCallback {

    private final Activity activity;
    private final WebView web;
    private final ConnectivityManager verwaltung;
    private boolean registriert;
    private Boolean zuletzt; // null = noch nichts gemeldet

    Netzstatus(Activity activity, WebView web) {
        this.activity = activity;
        this.web = web;
        this.verwaltung = activity.getSystemService(ConnectivityManager.class);
    }

    /** Anfangszustand melden und auf Änderungen hören. */
    void starten() {
        if (registriert) return;
        melden(online(verwaltung.getNetworkCapabilities(verwaltung.getActiveNetwork())));
        try {
            verwaltung.registerDefaultNetworkCallback(this);
            registriert = true;
        } catch (RuntimeException e) {
            // Android verweigert (z. B. zu viele Rückrufe): dann bleibt es beim Anfangszustand
        }
    }

    /** In onDestroy der Activity aufrufen. */
    void beenden() {
        if (!registriert) return;
        registriert = false;
        try {
            verwaltung.unregisterNetworkCallback(this);
        } catch (RuntimeException e) {
            // war schon abgemeldet
        }
    }

    @Override
    public void onCapabilitiesChanged(Network netz, NetworkCapabilities eigenschaften) {
        melden(online(eigenschaften));
    }

    @Override
    public void onLost(Network netz) {
        melden(false); // das Standardnetz ist weg; kommt ein neues, folgt onCapabilitiesChanged
    }

    private static boolean online(NetworkCapabilities e) {
        return e != null
                && e.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                && e.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
    }

    // Rückrufe kommen in einem Hintergrund-Thread; die WebView darf nur im UI-Thread angefasst werden
    private void melden(boolean online) {
        activity.runOnUiThread(() -> {
            if (!registriert && zuletzt != null) return; // Activity schon beendet
            if (zuletzt != null && zuletzt == online) return; // nichts Neues
            zuletzt = online;
            web.setNetworkAvailable(online);
        });
    }
}
