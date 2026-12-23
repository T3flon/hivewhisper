package io.github.t3flon.hivewhisper;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;

import java.util.List;

/**
 * Widget für den Startbildschirm (Etappe 4).
 *
 *   ┌───────────────────────────────────────┐
 *   │ HiveWhisper                            │
 *   │ 16 Aufgaben fällig                    │
 *   │ Völker 2, 3, 4: Gemülldiagnose        │
 *   │ [ Sprechen ]          [ Aufgaben ]    │
 *   └───────────────────────────────────────┘
 *
 * „Sprechen“ öffnet das Sprach-Fenster der App (das Mikrofon startet erst nach einem Tippen – so will es
 * die Web-App aus Sicherheitsgründen). Die Aufgaben kommen aus der Liste der Erinnerung (Erinnerungen.java);
 * aufgefrischt wird beim Öffnen der App, bei jeder Änderung und morgens mit der Erinnerung.
 */
public class StartWidget extends AppWidgetProvider {

    @Override
    public void onUpdate(Context ctx, AppWidgetManager verwaltung, int[] nummern) {
        RemoteViews ansicht = ansicht(ctx);
        for (int n : nummern) verwaltung.updateAppWidget(n, ansicht);
    }

    /** Alle Widgets neu zeichnen (nach neuer Aufgabenliste). */
    static void auffrischen(Context ctx) {
        AppWidgetManager verwaltung = AppWidgetManager.getInstance(ctx);
        int[] nummern = verwaltung.getAppWidgetIds(new ComponentName(ctx, StartWidget.class));
        if (nummern.length == 0) return;
        RemoteViews ansicht = ansicht(ctx);
        for (int n : nummern) verwaltung.updateAppWidget(n, ansicht);
    }

    private static RemoteViews ansicht(Context ctx) {
        RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget);
        List<String> faellig = Erinnerungen.faelligeTexte(ctx);
        if (faellig.isEmpty()) {
            v.setTextViewText(R.id.widget_anzahl, "Heute nichts fällig");
            v.setTextViewText(R.id.widget_aufgabe, "");
        } else {
            v.setTextViewText(R.id.widget_anzahl, Erinnerungen.titelFuer(Erinnerungen.faelligeAnzahl(ctx)));
            v.setTextViewText(R.id.widget_aufgabe, faellig.get(0));
        }
        v.setOnClickPendingIntent(R.id.widget_sprechen, oeffnen(ctx, "/sprechen", 1));
        v.setOnClickPendingIntent(R.id.widget_aufgaben, oeffnen(ctx, "/aufgaben", 2));
        v.setOnClickPendingIntent(R.id.widget_kopf, oeffnen(ctx, "/aufgaben", 2));
        return v;
    }

    private static PendingIntent oeffnen(Context ctx, String ziel, int nummer) {
        Intent i = new Intent(ctx, MainActivity.class)
                .putExtra(MainActivity.ZIEL, ziel)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(ctx, nummer, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
