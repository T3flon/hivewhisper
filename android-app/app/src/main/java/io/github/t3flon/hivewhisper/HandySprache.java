package io.github.t3flon.hivewhisper;

import android.app.Activity;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.webkit.WebView;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;

/**
 * Spracherkennung auf dem Handy – für den Stand ohne Netz (Etappe 3).
 *
 * Normalerweise erkennt Whisper auf dem eigenen Server die Sprache. Ist der Server nicht erreichbar,
 * nimmt die Web-App diese Erkennung (Einstellung „Automatisch“). Wenn das Handy es kann, läuft sie
 * ganz auf dem Gerät (Android 12+, Sprachpaket der App-Sprache), sonst über den Spracherkennungsdienst des Handys.
 *
 * Für die Web-App sieht das aus wie die Spracherkennung von Chrome: imker-app/js/android.js baut daraus
 * eine „SpeechRecognition“. Jede Erkennung ist ein Satz (eine Sitzung mit eigener Nummer); im Diktat startet
 * die Web-App nach jeder Pause neu, wie bei Chrome.
 *
 * Ereignisse an die Web-App: window „hivewhisper-sprache“ mit detail
 *   {id, art: "zwischen", text} | {id, art: "ergebnis", alternativen: [...]} | {id, art: "fehler", code} | {id, art: "ende"}
 */
final class HandySprache implements RecognitionListener {

    private final Activity activity;
    private final WebView web;
    private final Berechtigungen berechtigungen;

    private SpeechRecognizer erkenner;
    private String sitzung; // Nummer der laufenden Erkennung (von der Web-App vergeben)
    private boolean imHintergrund; // App nicht sichtbar: kein Mikrofon

    HandySprache(Activity activity, WebView web, Berechtigungen berechtigungen) {
        this.activity = activity;
        this.web = web;
        this.berechtigungen = berechtigungen;
    }

    /** Gibt es auf dem Handy überhaupt eine Spracherkennung? */
    boolean verfuegbar() {
        return aufDemGeraet() || SpeechRecognizer.isRecognitionAvailable(activity);
    }

    /** Kann das Handy ohne Netz erkennen? */
    boolean aufDemGeraet() {
        return Build.VERSION.SDK_INT >= 31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(activity);
    }

    /** App ist nicht mehr zu sehen (true) oder wieder da (false) – aus MainActivity.onStop/onStart. */
    void hintergrund(boolean ja) {
        imHintergrund = ja;
        if (ja) abbrechen();
    }

    /** Startet eine Erkennung (nur im Haupt-Thread aufrufen). */
    void starten(String id, String ort) {
        // Im Diktat startet die Web-App nach jedem Satz neu – im Hintergrund darf das Mikrofon nicht wieder angehen
        if (imHintergrund) {
            melden(id, "fehler", "code", "aborted");
            melden(id, "ende", null, null);
            return;
        }
        berechtigungen.mikrofon((erlaubt) -> {
            if (!erlaubt) {
                melden(id, "fehler", "code", "not-allowed");
                melden(id, "ende", null, null);
                return;
            }
            los(id, ort);
        });
    }

    private void los(String id, String ort) {
        if (imHintergrund) { // Erlaubnis-Frage kam zurück, als die App schon weg war
            melden(id, "fehler", "code", "aborted");
            melden(id, "ende", null, null);
            return;
        }
        aufraeumen();
        sitzung = id;
        erkenner = aufDemGeraet()
                ? SpeechRecognizer.createOnDeviceSpeechRecognizer(activity)
                : SpeechRecognizer.createSpeechRecognizer(activity);
        erkenner.setRecognitionListener(this);
        Intent auftrag = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE, ort)
                .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3)
                .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true);
        erkenner.startListening(auftrag);
    }

    /** Zuhören beenden; das bisher Gesagte wird noch erkannt. */
    void stoppen() {
        if (erkenner != null) erkenner.stopListening();
    }

    /** Sofort abbrechen, ohne Ergebnis (z. B. App geht in den Hintergrund). */
    void abbrechen() {
        if (erkenner == null) return;
        String id = sitzung;
        erkenner.cancel();
        aufraeumen();
        melden(id, "fehler", "code", "aborted");
        melden(id, "ende", null, null);
    }

    private void aufraeumen() {
        if (erkenner != null) {
            erkenner.destroy();
            erkenner = null;
        }
    }

    // ---- Rückmeldungen von Android (RecognitionListener) ----

    @Override
    public void onPartialResults(Bundle teil) {
        ArrayList<String> texte = teil.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        if (texte != null && !texte.isEmpty()) melden(sitzung, "zwischen", "text", texte.get(0));
    }

    @Override
    public void onResults(Bundle ergebnis) {
        ArrayList<String> texte = ergebnis.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        String id = sitzung;
        aufraeumen();
        melden(id, "ergebnis", "alternativen", new JSONArray(texte == null ? new ArrayList<String>() : texte));
        melden(id, "ende", null, null);
    }

    @Override
    public void onError(int fehler) {
        String id = sitzung;
        aufraeumen();
        melden(id, "fehler", "code", fehlerCode(fehler));
        melden(id, "ende", null, null);
    }

    @Override public void onReadyForSpeech(Bundle angaben) { }
    @Override public void onBeginningOfSpeech() { }
    @Override public void onRmsChanged(float pegel) { }
    @Override public void onBufferReceived(byte[] daten) { }
    @Override public void onEndOfSpeech() { }
    @Override public void onEvent(int art, Bundle angaben) { }

    // Android-Fehler → die Fehlernamen, die die Web-App von Chrome kennt (sprache.js, FEHLER)
    private static String fehlerCode(int fehler) {
        switch (fehler) {
            case SpeechRecognizer.ERROR_NO_MATCH:
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                return "no-speech";
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                return "not-allowed";
            case SpeechRecognizer.ERROR_AUDIO:
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY:
                return "audio-capture";
            case SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED:
            case SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE:
                return "language-not-supported";
            case SpeechRecognizer.ERROR_CLIENT:
                return "aborted";
            default: // Netz, Server, zu viele Anfragen
                return "network";
        }
    }

    private void melden(String id, String art, String feld, Object wert) {
        if (id == null) return;
        try {
            JSONObject d = new JSONObject().put("id", id).put("art", art);
            if (feld != null) d.put(feld, wert);
            web.evaluateJavascript("window.dispatchEvent(new CustomEvent('hivewhisper-sprache',{detail:" + d + "}))", null);
        } catch (JSONException e) {
            // kann bei diesen einfachen Werten nicht passieren
        }
    }
}
