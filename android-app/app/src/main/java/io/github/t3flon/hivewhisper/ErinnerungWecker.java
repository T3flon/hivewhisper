package io.github.t3flon.hivewhisper;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * Wird vom Wecker (AlarmManager) geweckt – einmal am Tag zur Uhrzeit der Erinnerung –
 * und nach Neustart des Handys, Update der App oder Wechsel von Uhrzeit/Zeitzone.
 *
 * Wecker: frische Liste vom Server holen, Benachrichtigung zeigen und den Wecker für morgen stellen.
 * Alles andere: nur den Wecker neu stellen (Android vergisst Wecker beim Neustart).
 */
public class ErinnerungWecker extends BroadcastReceiver {

    @Override
    public void onReceive(Context ctx, Intent intent) {
        if (intent.getAction() != null) {
            Erinnerungen.planen(ctx);
            return;
        }
        // Ohne „Action“ kommt der Aufruf vom eigenen Wecker (siehe Erinnerungen.weckerAusloeser).
        // Netz geht nicht im Haupt-Thread: Android gibt uns mit goAsync() bis zu 10 Sekunden im Hintergrund.
        PendingResult fertig = goAsync();
        Context app = ctx.getApplicationContext();
        new Thread(() -> {
            try {
                Erinnerungen.auffrischen(app); // frische Liste vom Server, sonst die vom letzten Öffnen
                Erinnerungen.anzeigen(app);
                Erinnerungen.planen(app);
            } finally {
                fertig.finish();
            }
        }, "erinnerung").start();
    }
}
