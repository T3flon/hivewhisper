# HiveWhisper (Stockkarte)

Eine Web-App für die Völkerführung, angelehnt an die D.I.B.-Imker-App – läuft im Browser,
lässt sich wie eine App auf den Startbildschirm legen und funktioniert am Bienenstand
auch ohne Netz.

## Was die App kann

- **Völker & Stände:** Volknummer und Beutenfarbe wie am Stand, Königin mit Jahrgang und
  Zeichenfarbe (international: weiß, gelb, rot, grün, blau), Beute, Herkunft, Status.
- **Stockkarte je Volk:** Durchsicht, Varroa-Diagnose, Behandlung, Fütterung, Honigernte,
  Gewicht und Notizen, chronologisch. Per Sprache Erfasstes zeigt darunter dezent den
  erkannten Wortlaut („Gesprochen: „…““).
- **Gewicht (Stockwaage):** Gewicht der ganzen Beute in kg (0,1er-Schritte, plausibel
  1–150 kg), über die Kachel „Gewicht“ auf der Stockkarte oder per Sprache („Volk 1 wiegt
  32 Kilo“, „Gewicht 32,5 kg“, „Stockwaage 32 kg“, „32 Kilo schwer“). Die Stockkarte zeigt
  die letzte Wägung mit Veränderung („−1,2 kg seit 12.10.“), die Auswertung eine Spalte
  Gewicht je Volk. Aufgaben wie „Futtervorrat wiegen“ haben den Knopf „Wiegen“ und sind mit
  der Wägung erledigt. Ohne Stichwort bleibt eine Kilozahl Fütterung bzw. Ernte („5 Kilo
  Futterteig“, „14 Kilo Raps“).
- **Eingaben gehen nicht verloren:** Geht die App mitten in einem Eintrag in den Hintergrund
  (Anruf, Kamera), sichert sie die ungespeicherten Eingaben in der Sitzung. Öffnet man denselben
  Eintrag innerhalb von 12 Stunden wieder – auch nachdem der Browser den Tab neu geladen hat –,
  sind sie mit „Eingaben von vorhin wiederhergestellt“ und „Verwerfen“ wieder da. Das gilt
  auch für Werte, die ein Sprachbefehl ins Formular gesetzt hat. Speichern oder Verwerfen
  löscht den Entwurf (der Standrundgang hat seinen eigenen).
- **Durchsicht:** Weiselrichtigkeit, Königin, Stifte, Brut, besetzte Wabengassen,
  Brutwaben, Futter, Platz, Weiselzellen, Beurteilung nach den D.I.B.-Zuchtrichtlinien
  (Sanftmut, Wabensitz, Schwarmtrieb) und Maßnahmen. Zu den Maßnahmen legt die App
  passende Wiedervorlagen an (z. B. „in 7 Tagen erneut auf Schwarmzellen kontrollieren“).
  Dazu Brutbild (geschlossen / leicht lückig / lückig) und Krankheitszeichen (Kalkbrut,
  Sackbrut, verkrüppelte Flügel, Kotspuren, Räuberei, Wachsmotte, Faulbrut-Verdacht,
  drohnenbrütig), auch per Diktat („lückiges Brutbild“, „Kalkbrut“); eine Fehlerkennung nimmt
  „Faulbrut nein“ bzw. „Kalkbrut streichen“ wieder zurück.
- **Faulbrut-Verdacht (anzeigepflichtig):** Das Formular zeigt sofort, was zu tun ist;
  „Heute“ und die Stockkarte zeigen eine dringende Karte mit „Veterinäramt anrufen“.
  Die Nummer stammt aus den Einstellungen (Feld Veterinäramt, z. B. „Kreis Musterland,
  05551 18-0“) – ohne Nummer führt der Knopf dorthin. Per Sprachbefehl wird ein
  Faulbrut-Verdacht nie direkt gespeichert, sondern immer erst im Formular geprüft.
  Der Verdacht bleibt bestehen, bis eine Durchsicht ihn ausräumt: Die nächste Durchsicht
  übernimmt den Chip, erst das Abwählen (z. B. nach dem Befund des Veterinäramts) beendet
  ihn. Nach dem Speichern geht es nicht automatisch zum nächsten Volk weiter (auch nicht
  per „weiter“), sondern zur Stockkarte – mit dem Hinweis, vorher Handschuhe zu wechseln
  und Stockmeißel und Geräte zu reinigen. Im Rundgang fragt die App, ob er weitergehen
  oder für die Stockkarte unterbrochen werden soll.
- **Standrundgang:** Auf der Stand-Karte „Rundgang starten“ (oder „Freihändig“, oder per
  Sprache „Rundgang Hausgarten“): Die aktiven Völker des Standes kommen nacheinander, mit
  großer Beutenkachel, letzter Durchsicht, offenen Aufgaben und – bei „Wetter abrufen“ –
  dem Flugwetter von heute. „Speichern · weiter“ öffnet das nächste Volk, „überspringen“,
  „zurück zu Volk 3“ und „Rundgang beenden“ gehen auch per Diktat; „verwerfen“ verwirft nur
  die Eingaben zum offenen Volk. Geht die App in den Hintergrund (Anruf, Kamera), sind
  ungespeicherte Eingaben gesichert und nach einem Neuladen wieder da. Am Ende eine
  Zusammenfassung mit Handlungsbedarf und angelegten Erinnerungen. Aufgelöste oder
  umgestellte Völker fallen aus dem laufenden Rundgang heraus, neue Ableger sind beim
  nächsten Rundgang ihres Standes dabei.
  Die Reihenfolge folgt der Aufstellung am Stand: „Reihenfolge“ auf der Stand-Karte
  (Mehr → Stände) zeigt die Völker als Beuten mit „nach oben“/„nach unten“; „Nach Nummer“
  setzt sie zurück. Später dazugekommene Völker reihen sich hinten nach Nummer ein;
  vorübergehend inaktive oder weggewanderte Völker behalten ihren Platz für die Rückkehr.
- **Wanderung / Umstellen:** „Völker umstellen“ auf der Stand-Karte oder „Umstellen /
  Wandern“ auf der Stockkarte (auch per Sprache: „Volk 3 und 4 auf Obstwiese gewandert“,
  „Wanderung Volk 1 zur Obstwiese“).
  Jede Wanderung wird mit Datum, von/nach und Anlass vermerkt; das Bestandsbuch nennt den
  Stand am Behandlungstag. Optional mit Gültigkeit der Gesundheitsbescheinigung und
  Erinnerung vor Ablauf.
- **Volk auflösen:** eingegangen, aufgelöst, vereinigt oder verkauft – mit Datum, Ursache und
  Befunden; offene Aufgaben des Volkes (auch die Ableger-Erinnerungen) lassen sich dabei
  schließen. Bei offenem Faulbrut-Verdacht ist „vereinigt“ gesperrt („Bei Faulbrut-Verdacht
  nicht vereinigen – Veterinäramt entscheidet“), und Völker mit Verdacht stehen nicht als Ziel
  einer Vereinigung zur Wahl. Ebenso ist die Durchsicht-Maßnahme „Vereinigt“ gesperrt, und
  die Empfehlungen zu weisellosen oder drohnenbrütigen Völkern raten dann nicht zum
  Vereinigen; „verkauft“ braucht eine Bestätigung. „Wieder aktivieren“ holt es zurück. Die Auswertung zeigt die Winterbilanz
  (1.11./1.4.) und den Höchstbesatz; im Januar erinnert die App an die Meldung an die
  Tierseuchenkasse (NRW: bis 31.1.).
- **Wetter je Stand (optional):** Flugwetter-Ampel für heute und morgen und Hinweise zum
  Behandlungsfenster für Ameisensäure, siehe „Datenschutz → Wetter“.
- **Neues Volk per Sprache:** „Neues Volk 6 am Hausgarten, Kunstschwarm, Zander, blaue Beute.
  Königin von 2025, Carnica, gezeichnet, Flügel beschnitten“ legt das Volk sofort an (auch „Volk 6 anlegen“,
  „Lege Volk Nummer 12 an …“). Erkannt werden Nummer, Name („Name Berta“), Stand, Herkunft (Schwarm,
  Kunstschwarm, Ableger aus Volk N, Begattungsvolk, gekauft), Beute und Beutenfarbe sowie bei der Königin
  Jahr (auch „letztes Jahr“ oder nur die Zeichenfarbe), Rasse, Herkunft (gekauft, unbegattet, eigene
  Nachzucht, Nachschaffung, Schwarm), gezeichnet, beschnitten und Linie/Belegstelle; Übriges wird Notiz.
  Nicht Genanntes: nächste freie Nummer, Stand und Beute wie zuletzt. Die Karte zeigt, was erkannt und was
  übernommen wurde, mit „Rückgängig“ und „Bearbeiten“. Ist die Nummer schon vergeben, wird nichts angelegt.
  Nennt ein Eintrag ein Volk, das es noch nicht gibt („Volk 9 wiegt 30 Kilo“), legt „Volk 9 anlegen“ es an
  und der Eintrag gilt gleich dafür.
- **Angaben zu vorhandenen Völkern per Sprache:** „Volk 10 bis 13 sind alles Ableger von diesem Jahr,
  alles Buckfast“ oder „Volk 2 ist Carnica, Königin von 2024“ trägt Herkunft, Rasse und Jahr der Königin in die
  Völker ein (abwählbare Zeile „Volkdaten“ im Sprach-Fenster, auch neben Einträgen derselben Nachricht).
- **Ableger bilden:** Auf der Stockkarte („Ableger bilden“) oder nach einer Durchsicht mit
  „Ableger gebildet“/„Zwischenableger“ legt die App jeden Ableger als eigenes Volk an –
  nächste freie Nummer, Ziel-Stand, Beutenfarbe, Beweiselung (Nachschaffung, reife Zelle,
  unbegattete oder begattete Königin mit Schlupfjahr, oder die Königin des Muttervolkes –
  Standard beim Zwischenableger; sie wird dann in der Königinnen-Chronik der Mutter
  vermerkt) und Verweis auf das Muttervolk. Die Erinnerungen
  hängen am Ableger (z. B. bei Nachschaffung: Tag 9 Zellen reduzieren, Tag 21–24 brutfrei
  behandeln, Tag 28–30 Stifte prüfen; unbegattete Königin nach 3 Wochen auf Eilage prüfen,
  nach dem Merkblatt Ablegerbildung der LWG Bayern). Die Stockkarte zeigt „Abstammung: aus
  Volk 2“ bzw. „Ableger: Volk 6, Volk 7“ als Links. Wird der Ableger (noch) nicht als
  Volk angelegt – per Sprachbefehl, im Rundgang oder mit „Später“ –, stehen seine
  Erinnerungen so lange am Muttervolk („Ableger: …“) und ziehen beim Anlegen um.
  Per Sprache: „Ableger aus Volk 2, drei Brutwaben, eine Futterwabe, auf Obstwiese“
  (auch „zwei Ableger“, „Zwischenableger“, „Nachschaffung“, „reife Zelle“, „begattete
  Königin“, „gestern“) öffnet den Dialog vorbelegt – angelegt wird erst nach „Anlegen“.
  Der Satz beginnt dafür mit dem Ableger („Ableger aus …“, „Volk 2 Ableger bilden“).
  „Volk 2 Ableger gebildet“ bleibt eine Durchsicht mit dieser Maßnahme, und wer weitere
  Befunde mitspricht („Volk 2 Futter knapp, Ableger bilden“), bekommt die Durchsicht.
- **Varroa-Ampel:** Gemülldiagnose (Milben/Tag) oder Puderzucker/Auswaschen (% Befall),
  bewertet nach dem schadschwellenorientierten Varroamanagement der LWG Bayern, mit
  Maßnahme je Jahreszeit und Verlaufsdiagramm.
- **Empfehlungen:** Schwarmkontrolle fällig, Schwarmzellen, Weisellosigkeit, Futter knapp,
  Platzbedarf, Varroa-Kontrolle, Restentmilbung, Einfütterung, alte Königin,
  lückiges Brutbild (bei Varroa gelb/rot: Verdacht auf Varroose), wiederholte Kalkbrut.
- **Aufgaben & Erinnerungen:** mit Export in den Handy-Kalender (.ics).
- **Bienenjahr:** Arbeiten, Trachtpflanzen und Varroa-Schwellen für jeden Monat.
- **Bienengesundheit:** Krankheiten erkennen (mit Hinweis auf anzeigepflichtige Seuchen),
  Glossar, eigene Notfallkontakte.
- **Bestandsbuch:** Nachweis der Tierarzneimittel-Anwendungen je Jahr, als Tabelle,
  CSV oder Ausdruck. Fehlt eine Chargen-Nr., steht dort „Charge fehlt“ (auch in CSV und Druck);
  antippen fragt nach der Charge.
- **Charge später nachtragen:** Am Bienenstand ist die Chargen-Nr. oft nicht zur Hand – eine
  Behandlung lässt sich ohne sie speichern (Formular, Sprache, Rundgang). Je Präparat und
  Behandlungstag entsteht eine Aufgabe „Charge nachtragen: Oxuvar 5,7 % vom 29.10. (Völker 1, 2)“,
  fällig heute und mit den Einträgen verknüpft. Auf „Heute“ steht sie als Frage-Karte, solange sie
  offen ist. „Welche Charge hatte …?“ trägt die Charge in alle verknüpften Behandlungen ein und
  erledigt die Aufgabe („Später“ lässt sie offen). Charge direkt in der Behandlung eingetragen
  oder Behandlungen gelöscht: Die Aufgabe erledigt sich bzw. verschwindet. Im Sprach-Fenster
  beantwortet „Charge 4711“ die offene Frage (bei mehreren wird gefragt, welche).
- **Auswertung:** Honig, Futter, Beurteilung, Varroa und Krankheitszeichen je Volk – Grundlage für die
  Auswahl der Zuchtvölker.
- **Sprachbefehle – alles in einem Rutsch:** Mikrofon antippen und am Stock einfach
  erzählen, auch mit Pausen; die App schreibt live mit und hört weiter zu, bis du
  **„fertig“** (oder „das war's“, „Ende“, „speichern“) sagst oder Stopp tippst. Erst dann
  wertet sie alles aus, z. B. „Volk 1 wiegt 32 Kilo, Königin gesehen, ruhig. Volk 2 28 Kilo,
  Futter knapp. Volk 3 mit Oxuvar geträufelt, 30 Milliliter, Charge 12345“.
  - Jedes neu genannte Volk („Volk 3“, „Völker 1 bis 3“, ein Volkname am Satzanfang, „alle
    Völker“, „alle am Stand Obstwiese“) beginnt einen Abschnitt; was danach kommt, gehört zu
    diesem Volk. „aus Volk 2“ oder „mit Volk 5 vereinigt“ nennen ein Volk nur als Gegenstand.
  - Je Volk und Thema eine Karte (Gewicht, Durchsicht, Behandlung …), jede mit Haken und
    „Ändern“ (Werte, Präparat, Charge, Notiz direkt in der Karte oder im Formular). Ein
    „Speichern“ legt alle gewählten Einträge samt Erinnerungen an, „Rückgängig“ nimmt sie
    gemeinsam zurück.
  - **Nichts geht verloren:** Was keiner Angabe zugeordnet werden kann („ruhig“,
    „Beutendeckel undicht“), steht vor dem Speichern als „Wird als Notiz gespeichert: …“ auf
    der Karte und kommt in die Notiz des Eintrags (oder als eigene Notiz zum Volk). Im
    Zweifel lieber Notiz als geraten. Der erkannte Wortlaut wird mit gespeichert.
  - Sicherheit wie bisher: Faulbrut-Verdacht nur über das Formular, Behandlungen nur mit
    Präparat (die Charge kann später nachgetragen werden), unbekannte Völker werden erfragt,
    aufgelöste Völker sind markiert und nur mit Haken dabei.
  - Kurze Befehle gehen wie gewohnt: „Erinnere mich in 7 Tagen an Schwarmkontrolle Volk 2“,
    „Öffne Volk 4“ (ein ausdrücklicher Befehl am Anfang läuft sofort).
  - Im Formular hört das Diktat dauerhaft zu und übernimmt Satz für Satz, bis du
    „speichern“ oder „fertig“ sagst. Im Freihand-Modus liest die App das Ergebnis vor
    („3 Völker, 5 Einträge … – speichern?“, samt Notizen) und wartet auf „ja“.
- **Eigener Server (optional):** Abgleich zwischen Geräten, nächtliche Sicherung, Whisper –
  siehe [`../pi-server/README.md`](../pi-server/README.md).
- **QR-Codes an den Beuten:** Jede Beute bekommt einen Aufkleber mit QR-Code und Kennung
  wie `BV-7KX3P` (fünf Zufallszeichen ohne 0/O, 1/I und L). Mit der Handy-Kamera gescannt,
  öffnet er die Stockkarte des Volkes („QR BV-7KX3P: Volk 3“). Der Aufkleber bleibt an der
  Beute, in der App hängt der Code am Volk: Zieht ein Volk in eine andere Beute oder wird
  aufgelöst, ordnest du den Code neu zu – das bisherige Volk verliert ihn (mit Rückfrage,
  die beide Völker nennt). Ein noch unbekannter Code zeigt die aktiven Völker zum Antippen,
  ein Code eines aufgelösten Volkes bietet das Umhängen an. Auf der Stockkarte steht der
  Code dezent unter der Königin („QR-Code drucken“, „Anderen Code zuordnen“, „Code
  entfernen“), ohne Code „QR-Code erstellen“.
  **Drucken** (Mehr → Daten → „QR-Codes drucken“ oder von der Stockkarte): A4-Bogen mit
  12 Etiketten – für alle aktiven Völker (fehlende Codes entstehen beim Drucken), als leere
  Codes zum späteren Zuordnen oder für ein Volk. Im Druckdialog die Größe auf 100 % lassen,
  dann ist jeder Code über 3 cm groß; für draußen wetterfeste Etiketten nehmen oder
  laminieren. Im Code steht nur die Adresse der App, wie sie gerade läuft (z. B. der Server über
  Tailscale), und die Kennung – nichts Geheimes. Codes deshalb in der App unter der Adresse
  drucken, unter der das Handy sie installiert hat.
- **QR in der App scannen:** Knopf **QR** im Sprachfenster (neben dem Mikrofon), in der
  Völker-Liste („QR-Aufkleber scannen“), auf Heute bei „Deine Völker“ oder per Sprache
  („QR scannen“, „Scannen“). Die Kamera zeigt das Bild im Vollbild, „Abbrechen“ unten, bei
  Handys mit Taschenlampe ein Knopf **Licht**. Erkannt (kurzes Vibrieren) öffnet ein
  zugeordneter Aufkleber das Sprachfenster mit diesem Volk („Volk 3 · Name erkannt – sprich
  los“): „Königin gesehen, acht Waben“ gilt dann für dieses Volk; das Mikrofon geht von selbst
  an, solange der Fingertipp auf „QR“ frisch ist (Chrome erlaubt das nur wenige Sekunden),
  sonst einmal aufs Mikrofon tippen. Oder **Stockkarte öffnen**. Läuft gerade ein Rundgang an
  diesem Stand, springt die App dort zum Volk. Ein unbekannter Code führt zur Zuordnung, ein
  aufgelöstes Volk zum Hinweis – wie beim Scannen mit der Handy-Kamera.
  Geöffnet wird nur ein eigener Code: die Kennung (`BV-7KX3P`) oder genau die Adresse dieser
  App mit `#/qr/…`. Fremde Codes (andere Seiten, WLAN-Daten, Text) zeigt die App nur als
  Text („Fremder Code – wird nicht geöffnet“) und ruft nichts davon ab. Aufkleber, die unter
  einer anderen Adresse der App gedruckt wurden (z. B. Website statt Server), gelten ebenfalls als
  fremd. Die Kamera geht beim Erkennen, Abbrechen, Seitenwechsel und wenn die App in den
  Hintergrund geht sofort aus. Braucht Chrome auf Android (BarcodeDetector); ohne heißt es
  „Dieser Browser kann keine QR-Codes lesen – nimm die Handy-Kamera“.

## Bereitstellen

Die App braucht einen **eigenen Origin** (Schema und Host, z. B. `https://app.example.com`), auf
dem sonst nichts läuft. Der Browser trennt Speicher, Offline-Speicher und Service Worker nur nach
Origin, nicht nach Ordner.

**Empfohlen: die App vom eigenen Server.** Der Server liefert die App selbst aus (siehe
[`../pi-server/README.md`](../pi-server/README.md), Abschnitte 2 und 3). Mit Tailscale ist sie
unter `https://<name-des-servers>.<dein-tailnet>.ts.net` erreichbar: gültiges Zertifikat, nicht
öffentlich, Abgleich und Whisper ohne weitere Einstellung. Updates kommen mit
`git pull && sudo ./pi-server/install.sh` auf den Server.

**Alternative: eine eigene Subdomain ohne WordPress**, z. B. `app.example.com`:

1. Beim Hoster die Subdomain mit einem **eigenen, leeren Verzeichnis** anlegen – nicht das
   WordPress-Verzeichnis und kein Ordner darin – und HTTPS (Let's Encrypt) einschalten.
2. Den Inhalt von `imker-app/` samt `.htaccess` per SFTP in dieses Verzeichnis hochladen.
3. Auf dem Server in `/etc/imker-app/imker.env` `IMKER_CORS=https://app.example.com` eintragen und
   `sudo systemctl restart imker-app` ausführen.
4. Die Server-Adresse muss die Content-Security-Policy erlauben (siehe unten). `https://*.ts.net` ist schon
   eingetragen, eine eigene Subdomain in `.htaccess` und `index.html` ergänzen.

### Nicht ins WordPress-Verzeichnis

Den Ordner **nicht** in das Verzeichnis einer WordPress-Seite hochladen. Unter
`https://www.example.com/imker-app/` teilt sich die App den Origin mit WordPress,
dem Theme und allen Plugins. Eine einzige Lücke dort – ein verwundbares oder gekapertes Plugin,
eingeschleustes Skript in einem Beitrag – genügt dann für:

- **Zugangsschlüssel und alle Daten auf dem Gerät lesen:** Server-Adresse und Schlüssel, Name,
  Anschrift und Registriernummer der Imkerei, die Koordinaten aller Stände, Völker und
  Behandlungen. Mit dem Schlüssel lassen sich über den Server auch alle Daten herunterladen oder per
  Abgleich auf allen Geräten löschen. Das gilt auch **ohne Server**: Was auf dem Gerät liegt, ist für
  WordPress-Code lesbar.
- **eine dauerhafte Hintertür:** Ein solches Skript kann im Offline-Speicher des Service Workers
  eine veränderte `js/app.js` ablegen. Die läuft danach unauffällig bei jedem Start der App, auch
  wenn die Lücke in WordPress längst geschlossen ist – bis zur nächsten neuen `VERSION`. Eine
  Content-Security-Policy hilft dagegen nicht, denn das Skript kommt vom selben Origin.

Höchstens als Vorführung mit Beispieldaten, **ohne Zugangsschlüssel zum Server und ohne echte Daten**.
Läuft die App dort schon mit echten Daten: Sicherung herunterladen, die App vom Server oder von der
Subdomain neu installieren und die Sicherung dort einspielen (oder mit dem Server abgleichen). Danach
auf dem Server einen neuen Zugangsschlüssel erzeugen (siehe pi-server/README.md: Schlüssel nach
`/etc/imker-app/token` schreiben, Dienst neu starten) und im Browser die Website-Daten dieser Adresse löschen
(Chrome: Schloss-Symbol → Website-Einstellungen → Daten löschen) – damit verschwinden auch
Service Worker und Offline-Speicher.

### Sicherheits-Kopfzeilen und Content-Security-Policy

Die mitgelieferte `.htaccess` (Apache mit `mod_headers`) setzt die richtigen Dateitypen, sorgt
dafür, dass Updates sofort ankommen, und setzt: Content-Security-Policy, `X-Frame-Options: DENY`
(nicht einbettbar), `Referrer-Policy: no-referrer`, `Permissions-Policy` (Mikrofon, Kamera, Standort
und Bildschirm-wach nur für die App; Zahlung, USB aus), `Cross-Origin-Opener-Policy` und
`nosniff`. Versteckte Dateien und Anleitungen (`*.md`) liefert sie nicht aus. HSTS gilt für den
ganzen Host und gehört deshalb bewusst beim Hoster eingeschaltet.

Dieselbe Content-Security-Policy steht als `<meta http-equiv>` in `index.html`. So gilt sie auch
dort, wo kein Kopf gesetzt wird (eigener Server, `python3 -m http.server`), und für die Seite aus dem
Offline-Speicher. Sie erlaubt nur eigene Skripte, Stile und Schriften (kein Inline-Code) und als
Verbindungen (`connect-src`):

| Ziel | Wofür |
|---|---|
| `'self'` | Abgleich und Whisper, wenn die App vom Server kommt (empfohlen) |
| `https://api.open-meteo.com` | Wetter je Stand |
| `https://*.ts.net` | Server über Tailscale, wenn die App von einer Subdomain kommt |
| `http://localhost:*`, `http://127.0.0.1:*` | nur in `index.html`, zum Entwickeln (http erlaubt die App ohnehin nur für diesen Rechner) |

Bewusst nicht `https:` (jede Adresse): Kommt die App vom Server, genügt `'self'`; die Liste deckt die
beschriebenen Wege ab. Liegt der Server unter einer anderen Adresse, diese in `index.html` und
`.htaccess` ergänzen – sonst meldet die App „Server nicht erreichbar“. `frame-ancestors` wirkt nur im
HTTP-Kopf, nicht im `<meta>`.

### Updates ausliefern

**Bei jeder Änderung `VERSION` in `sw.js` erhöhen**, ebenso in
`js/app.js`, dann auf den Server bringen bzw. alle Dateien in
das Verzeichnis der Subdomain hochladen.

Die installierte App liefert ihre Dateien immer aus dem Offline-Speicher der aktuellen
Version. Neue Dateien holt sie nur gemeinsam, wenn sich `VERSION` ändert – so entstehen
keine Mischstände aus alten und neuen Modulen. Ohne neue `VERSION` bleibt die alte Fassung
in Gebrauch. Liegt eine neue Version bereit, zeigt die App das Band „Neue Version bereit –
jetzt neu laden“. Ein offenes Formular wird dabei nicht neu geladen, sondern erst nach dem
Speichern bzw. Verlassen. Neue Dateien (z. B. Bilder) mit je einer Zeile in `DATEIEN` in
`sw.js` eintragen.

Die App speichert **keine Daten auf dem Webserver**. Alles bleibt auf dem jeweiligen Gerät bzw.
auf deinem Server. Wer die Adresse kennt, kann die App öffnen, sieht aber nur seine eigenen (leeren)
Daten.

## Auf dem Handy installieren

- **Android-App (empfohlen, seit 1.13.0):** eigene App „HiveWhisper“ aus `android-app/` – Daten in der
  App statt im Browser, tägliche Erinnerung, Widget, Sprache ohne Netz. Bauen und Installieren:
  `android-app/README.md`.
- **Android (Chrome):** Seite öffnen → Menü ⋮ → „App installieren“ bzw. „Zum
  Startbildschirm hinzufügen“.
- **iPhone (Safari):** Seite öffnen → Teilen → „Zum Home-Bildschirm“.

Danach startet die App wie jede andere, auch ohne Netz. Lange auf das App-Symbol drücken
zeigt (unter Android) die Abkürzung **„Sprachbefehl“**.

### Android und Samsung (Galaxy)

- **Chrome empfohlen.** Bietet Chrome die Installation an, erscheint unter **Mehr** (und auf
  der Willkommensseite) der Eintrag **„App installieren“**. In der installierten App
  verschwindet er.
- **Samsung Internet:** Menü ≡ → „Seite hinzufügen zu“ → „Startbildschirm“. Samsung Internet
  unterstützt die Spracherkennung nur teilweise – reagiert das Mikrofon nicht, die Seite in
  Chrome öffnen. Ausweg: im Eingabefeld des Sprach-Fensters das Mikrofon der
  Samsung-Tastatur nutzen; der diktierte Text wird wie ein Sprachbefehl ausgewertet.
- **Browser wechseln?** Jeder Browser hat seine eigenen Daten (in Chrome ist die App zunächst
  leer). Vorher unter **Mehr → Daten** eine Sicherung erstellen und im neuen Browser
  einspielen – oder den Server-Abgleich nutzen.
- **Dunkelmodus:** Die App hat einen eigenen dunklen Modus und meldet das dem Browser
  (`color-scheme`), damit Samsung Internet die Seite nicht zusätzlich invertiert.
- **Vibration:** kurz = Befehl erkannt/Feld übernommen, doppelt = gespeichert,
  lang = Fehler oder nicht verstanden. Abschaltbar unter **Mehr → Einstellungen → Vibration**
  (gilt nur für dieses Gerät).
- **Mikrofon gesperrt?** Schloss-Symbol neben der Adresse → Berechtigungen → Mikrofon.
- **Kamera gesperrt?** (QR in der App) Ebenso → Berechtigungen → Kamera; für die installierte
  App Chrome → Einstellungen → Website-Einstellungen → Kamera.
- **QR-Code an der Beute scannen:** Die Samsung-Kamera (oder Google Lens) zeigt den Link,
  Antippen öffnet ihn im **Standardbrowser**. Die installierte App startet nur, wenn Chrome
  der Standardbrowser ist (Einstellungen → Apps → Standard-Apps → Browser-App → Chrome) –
  Chrome reicht Adressen im Bereich der App an sie weiter. Mit Samsung Internet als
  Standard öffnet sich die Seite dort, mit eigenen (meist leeren) Daten. Der Code muss
  außerdem mit derselben Adresse gedruckt sein, unter der die App installiert ist.
- Öffnet sich die Tastatur, schiebt die App das aktive Feld über die Speichern-Leiste.

### Server-Umzug

Zieht der Server auf einen Rechner mit anderem Tailscale-Namen um, hat die App eine neue Adresse
(`https://<neuer-name>.<tailnet>.ts.net:8443`). Für den Browser ist das eine andere App mit eigenen,
zunächst leeren Daten. Die alte App erreicht den neuen Server nicht: Sie darf nur ihre eigene Adresse
ansprechen (CSP-Kopf des Servers `connect-src 'self'`, mit der Seite zwischengespeichert), und der neue
Server nimmt keine fremde Adresse an (`IMKER_CORS`). Die Adresse in der alten App umzustellen hilft
deshalb nicht. So geht es:

1. **Alte App:** Mehr → Daten ansehen. Steht dort „… noch nicht abgeglichen“ oder ist unklar, ob alles
   beim Server ist: **„Sicherung herunterladen“**. Sonst liegt schon alles auf dem Server.
2. **Neue Adresse in Chrome öffnen**, Menü ⋮ → **„App installieren“**. In der neuen App unter
   Mehr → Daten die neue Adresse und **denselben Zugangsschlüssel** eintragen, „Jetzt abgleichen“.
3. Gab es in Schritt 1 eine Sicherung: in der neuen App Mehr → Daten → „Sicherung einspielen“ →
   **„Zusammenführen“**, dann noch einmal abgleichen.
4. Neue App kurz prüfen (Völker, letzte Einträge), dann die **alte App deinstallieren**.

**QR-Aufkleber:** Der Scanner in der App erkennt Aufkleber mit der früheren Adresse (https auf
`*.ts.net`, genau `#/qr/<Kennung>`), nimmt nur die Kennung und zeigt einmal je App-Start den Hinweis,
sie neu zu drucken; die alte Adresse ruft er nie auf. Die Handy-Kamera öffnet dagegen die alte, tote
Adresse, bis die Aufkleber neu gedruckt sind (Mehr → Daten → QR-Codes drucken).

## Datensicherung

Ohne eigenen Server liegen die Daten nur im Browser des Geräts. Deshalb:

- regelmäßig **Mehr → Daten → Sicherung herunterladen** (JSON-Datei), oder
- den **eigenen Server** einrichten – dann wird automatisch abgeglichen und nachts gesichert.

Beim Einspielen einer Sicherung und beim Abgleich prüft die App jeden Datensatz: bekannte
Sammlung, Id, Zeitstempel (`geaendert`: ganze Zahl, höchstens einen Tag in der Zukunft – beim
Abgleich nach der Uhr des Servers, wenn die App vom Server kommt) und die Typen der bekannten Felder
(z. B. Datum als `JJJJ-MM-TT`, Zahlen, Listen). Beschädigte Datensätze werden übersprungen und
gemeldet, alle anderen übernommen; unplausible Zeitstempel in einer Sicherung ersetzt die App
durch „jetzt“. Ändert sich die Nummer des Veterinäramts über Abgleich oder Sicherung, zeigt
„Heute“ einen Hinweis und die Notfallkarten „Nummer geändert am …“, bis du sie unter
Einstellungen speicherst.

Safari (iPhone/iPad) löscht die Daten einer Webseite, die 7 Tage nicht geöffnet wurde –
außer die App liegt auf dem Home-Bildschirm. Dabei geht auch der Merker verloren, mit dem
die App einen Datenverlust erkennt; eine Warnung erscheint dann nicht. Auf dem iPhone die
App daher immer über den Home-Bildschirm nutzen und Sicherungen herunterladen.

## Datenschutz

Die App lädt beim Öffnen nichts von fremden Servern. Auch die Schrift Geist liegt in `fonts/` und kommt
vom eigenen Webspace bzw. vom eigenen Server, nicht von Google Fonts. Das Einbinden von Google Fonts
über Googles Server überträgt die IP-Adresse an Google und gilt in Deutschland als
Datenschutzverstoß (LG München I, Urteil vom 20.01.2022, Az. 3 O 17493/20).

### Wiederverbinden nach gelöschten Browserdaten

Adresse, Zugangsschlüssel und Geräte-Einstellungen liegen im Speicher des Browsers. Löschst du dort
„Cookies und Websitedaten“, verbindet sich die App beim nächsten Öffnen von selbst wieder mit dem
Server – über dein Tailscale-Konto ohne Eingabe oder mit deinem eigenen Passwort (Daten → „Nach
gelöschten Browserdaten“). Daten und Geräte-Einstellungen (Farbschema, Sprache, KI …) kommen vom
Server zurück; die Einstellungen sichert die App dafür je Gerätetyp (Handy/PC) mit. Details:
pi-server/README.md.

### Spracherkennung

- **Chrome/Android** schickt die Sprachaufnahme zur Erkennung an Google und braucht dafür
  Internet. **Safari/iOS** nutzt die Erkennung von Apple.
- Mit **Whisper auf dem Server** bleibt alles in deinem Netz. Im Sprach-Fenster nimmt die App dann
  die ganze Nachricht am Stück auf (ohne Live-Text, mit Restzeit, höchstens 4 Minuten) und
  lässt sie nach dem Stopp erkennen. **„Auto“** (Einstellungen → Sprache)
  nimmt Whisper, sobald der Server die Spracherkennung meldet und erreichbar ist, und sonst die
  Erkennung des Browsers. Welche gerade aktiv ist, steht unter Einstellungen.
- Das Mikrofon hört nur nach einem Tippen zu. Die Abkürzung „Sprachbefehl“ und Links (z. B.
  mit `?aktion=sprache` oder ein freihändiger Rundgang nach dem Neuladen) öffnen höchstens das
  Sprach-Fenster bzw. das Formular; zugehört wird erst, wenn du das Mikrofon antippst.
- Befehle lassen sich im Sprach-Fenster auch eintippen.

### KI-Deutung

Läuft auf deinem Server eine KI (`POST /api/deuten`, siehe `pi-server/README.md`), deutet das
Sprach-Fenster eine Nachricht zusätzlich mit ihr. Einstellungen → Sprache → **„Mit KI verstehen
(Server)“** – von selbst an, sobald der Server die KI meldet; dort stehen auch Modell und Zustand
(„bereit“, „nicht eingerichtet“, „nicht erreichbar“, aus derselben Statusabfrage wie Whisper).

- Die Regeln der App antworten wie bisher sofort. Daneben geht der Text mit der Liste der Völker und
  Stände an den eigenen Server („KI prüft … 12 s“, höchstens 100 s; „Ohne KI weiter“ bricht ab).
- Die Antwort wird gegen `ki-schema.json` geprüft und in dieselben Karten verwandelt wie bei den
  Regeln – alle Sicherungen gelten unverändert (Faulbrut-Verdacht nur über das Formular, Präparat
  Pflicht, fehlende Charge als Aufgabe, inaktive und unbekannte Völker fragen nach, Messwerte je Volk).
- Gleiches Ergebnis: „KI bestätigt“. Abweichungen: „KI hat N Unterschiede gefunden“ mit Umschalter
  **Regeln | KI** (die Wahl steht auch als Text da); an den Karten „Anders als Regeln: …“, „Nur KI
  erkannt“ und – ohne Haken – „Nur Regeln erkannt“. Nichts wird still verworfen; was die KI keinem
  Volk zuordnen kann, wird eine Notiz (beim Kontextvolk sichtbar, sonst mit Volkwahl).
- Wer vor der Antwort speichert, bricht die Anfrage ab. Fehler oder Zeitüberschreitung: eine leise
  Zeile („KI nicht erreichbar – Regeln verwendet“); Speichern geht immer.
- Freihand: Das Ergebnis der Regeln wird sofort vorgelesen. Findet die KI danach Unterschiede, sagt die
  App einmal „Die KI sieht N Unterschiede – bitte auf dem Bildschirm prüfen“ und speichert nicht per „ja“.
- Gespeicherte Einträge tragen `deutung: 'ki'` oder `'regeln'` (Abgleich und Sicherung nehmen es mit);
  die Stockkarte zeigt es klein hinter „Gesprochen: …“. Das Diktat im Formular bleibt bei den Regeln.

**Seit 1.9.0: am Stand sprechen, zu Hause klären.** Meldet der Server `ki.hintergrund`, fragt das
Sprach-Fenster die KI nicht mehr: Die Regeln speichern sofort, und zu jeder gesprochenen Nachricht entsteht
ein Diktat (Sammlung `diktate`), das der Server im Hintergrund gründlich deutet. Unter **Mehr →
Nachbearbeiten** (und als Hinweis auf „Heute“) steht je Diktat der Wortlaut, was gespeichert wurde, der
Vorschlag der KI und die Unterschiede. Rückfragen der KI („1 oder 3 Milben?“) beantwortest du per Tipp oder
Zahl; fehlt ein Pflichtwert (Milben, Tage, Futtermenge, Gewicht), fragt die App selbst. **Vorschlag
übernehmen** ersetzt die gespeicherten Einträge (mit Rückgängig), **Gespeichertes behalten** lässt alles,
wie es ist. Hat die KI es genauso verstanden, wird das Diktat still abgeschlossen. Faulbrut-Verdacht und
Behandlungen ohne Arzneimittel gehen nur über das Formular.

**Seit 1.10.0: die KI berichtigt selbst.** Nach jedem Abgleich (und beim Start) übernimmt die App einen
Vorschlag ohne Nachfrage, wenn er sicher ist: keine Rückfrage, nichts Unklares, dieselben Völker wie gespeichert,
kein gespeichertes Feld fiele weg (eine Notiz zählt nicht – der Wortlaut bleibt am Eintrag), keine Behandlung
(Bestandsbuch), kein Faulbrut-Verdacht und seit dem Stand nichts von Hand geändert. Auf „Heute“ steht dann
„N Diktate hat die KI berichtigt“; unter **Nachbearbeiten → Von der KI berichtigt** stehen 14 Tage lang
Wortlaut, vorher, jetzt und was sich geändert hat, mit **Rückgängig** (geht nicht mehr, wenn die neuen Einträge
seitdem geändert wurden). Ein zurückgenommenes Übernehmen berichtigt die App nie wieder selbst.

### Wetter (open-meteo.com)

- Standardmäßig **aus**. Erst mit Einstellungen → „Wetter abrufen“ fragt die App das Wetter
  je Stand bei `api.open-meteo.com` ab (ohne Konto und ohne API-Schlüssel); beim ersten
  Einschalten erklärt ein Hinweis, was gesendet wird.
- Die Beispieldaten haben Beispiel-Koordinaten (Hausgarten, Obstwiese
  rund 2 km entfernt), damit sich das Wetterband zum Ausprobieren zeigt – auch dort erst nach
  „Wetter abrufen“.
- Gesendet werden nur die Koordinaten der Stände, auf zwei Nachkommastellen (etwa 1 km)
  gerundet, dazu wie bei jedem Abruf die IP-Adresse des Geräts. Keine Namen, keine Völker,
  keine Einträge.
- Abgefragt wird nur für Stände mit Koordinaten, höchstens alle 3 Stunden je Stand. Die letzte
  Vorhersage bleibt auf dem Gerät (nicht im Server-Abgleich und nicht in der Sicherung) und wird ohne
  Netz mit „Stand: heute 7:12“ gezeigt. Der Service Worker speichert open-meteo nicht.
- Abgerufen werden 10 Tage Vorhersage und die letzten 7 Tage. Ab Oktober merkt sich die App je
  Stand die erste Frostnacht (ebenfalls nur auf dem Gerät); daraus folgt im November/Dezember der
  Hinweis zur Restentmilbung, auch wenn der Frosttag schon vorbei ist.
- Ist der Schalter aus, geht keine Anfrage an open-meteo.

## Entwicklung

- Reines HTML/CSS/JavaScript (ES-Module), kein Build-Schritt, keine Abhängigkeiten außer dem
  eingebundenen QR-Code-Generator in `js/vendor/` (siehe Lizenzhinweis).
- Lokal starten: `python3 -m http.server -d imker-app 8000` → `http://localhost:8000`
- Tests: `node --test tests/*.test.mjs` (Fachlogik und Sprachbefehle) und
  `python3 -m unittest discover -s tests -p 'test_*.py'` (Server).
- Nach jeder Änderung die `VERSION` in `sw.js` erhöhen, sonst
  kommt die Änderung bei installierten Apps nicht an (siehe „Updates ausliefern“).

| Datei | Inhalt |
|---|---|
| `js/app.js` | Start, Navigation, Ansichten |
| `js/formulare.js`, `js/entwurf.js` | Erfassungsformulare, Diktat, Entwurf bei ungespeicherten Eingaben |
| `js/sprachpanel.js`, `js/sprache.js`, `js/sprachbefehle.js` | Sprach-Fenster, Spracherkennung, Deutung der Befehle |
| `js/nachricht.js` | Längere Nachricht in Einträge je Volk und Thema zerlegen, Rest als Notiz |
| `js/logik.js` | Fachlogik: Varroa-Ampel, Empfehlungen, Bestandsbuch |
| `js/charge.js` | Charge später nachtragen: Aufgabe je Präparat und Tag, Frage-Karte, Dialog |
| `js/inhalte.js` | Bienenjahr, Bienengesundheit, Glossar |
| `js/kern.js`, `js/ui.js`, `js/haptik.js` | Zustand und Navigation, Bausteine (Dialoge, Toasts), Vibration |
| `js/volkaktionen.js` | Aktionen der Stockkarte: Königin wechseln, Ableger bilden, Umstellen, Volk auflösen |
| `js/rundgang.js` | Standrundgang: alle Völker eines Standes nacheinander |
| `js/wanderung.js` | Völker umstellen / Wanderung mit Historie |
| `js/ableger.js` | Ableger als eigenes Volk mit Abstammung und Zeitleiste |
| `js/wetter.js` | Wetter je Stand (open-meteo): Flugwetter, Behandlungsfenster, Frostbeginn |
| `js/qr.js`, `js/vendor/qrcode-generator.js` | QR-Codes an den Beuten: Zuordnung, Scan-Adresse `#/qr/…`, Prüfung gescannter Codes, Etikettenbogen `#/qr-druck` |
| `js/scanner.js` | QR in der App scannen: Kamera-Vorschau, BarcodeDetector, Licht, Weiterleitung ins Sprachfenster |
| `js/db.js`, `js/sync.js`, `js/export.js` | Speicher (IndexedDB), Abgleich mit dem Server, Sicherung/CSV/ICS |
| `css/app.css` | Gestaltung „Sachlich“: Farben als Variablen für hell und dunkel, Druckansicht; am Ende die Tab-Leiste „Flach“ (fünf gleiche Reiter, Mikrofon im blauen Quadrat) |
| `icons/` | Bienen-Logo (`biene.svg`) und daraus erzeugte App-Symbole |
| `fonts/` | Schrift Geist (WOFF2, latin und latin-ext), `geist.css`, Lizenz `OFL.txt` |

## Gestaltung

- Marke: Biene auf heller Plakette, Wortmarke „HiveWhisper“, Honig- und Cremetöne, im Dunkelmodus ein warmes Honigbraun.
- Schrift: [Geist](https://github.com/vercel/geist-font) von Vercel –
  selbst gehostet in `fonts/` (siehe „Datenschutz“).
- Das Mikrofon sitzt in der Mitte der Tab-Leiste. Auf Formularseiten startet und beendet es
  das Freihand-Diktat, sonst öffnet es das Sprach-Fenster (am PC: Taste M).

## Lizenzhinweis

Schrift Geist: © 2024 The Geist Project Authors (https://github.com/vercel/geist-font),
SIL Open Font License 1.1, siehe `fonts/OFL.txt`.

Bienen-Grafik: Twemoji, CC-BY 4.0 (© Twitter, Inc. und weitere,
https://github.com/twitter/twemoji). Die App-Symbole in `icons/` sind daraus abgeleitet.

QR-Code-Erzeugung: [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator)
1.4.4 von Kazuhiko Arase, © 2009, MIT-Lizenz (Lizenzkopf in der Datei). Eingebunden als
`js/vendor/qrcode-generator.js` aus `npm pack qrcode-generator@1.4.4`:

| | SHA-256 |
|---|---|
| Paket `qrcode-generator-1.4.4.tgz` | `ab6ed47d378877441deae95972e07b2716c26545a735a23aa6b9d442b33026ed` |
| Original `package/qrcode.js` (56 694 Byte) | `18ae399f81182bc9de916e9c77b195df20cc58d6f2d55a62b085a299f1bf1780` |
| `js/vendor/qrcode-generator.js` | `c959d90947198eff6bb56a035cbb0d6c3a8e37abe773a0129f2891f404a05da0` |

Die eingebundene Datei ist das Original, nur am Ende um `export default qrcode;` (ES-Modul)
ergänzt. Prüfen: `head -c 56694 js/vendor/qrcode-generator.js | sha256sum`.
„QR Code“ ist eine eingetragene Marke der DENSO WAVE INCORPORATED.
