// Fachinhalte: Bienenjahr (Arbeitskalender), Bienengesundheit, Glossar.
// Allgemeine Hinweise für Mitteleuropa – je nach Lage und Witterung um Wochen verschoben.

export const BIENENJAHR = [
  {
    monat: 1, phase: 'Winterruhe',
    kern: 'Völker in Ruhe lassen und nur von außen kontrollieren.',
    arbeiten: [
      'Fluglöcher frei halten (Schnee, tote Bienen), Mäusegitter prüfen.',
      'Beuten nach Sturm kontrollieren, Deckel beschweren; Spechtschutz bei Bedarf.',
      'Futtervorrat durch Anheben oder Wiegen von hinten abschätzen.',
      'Nach der Restentmilbung: Erfolgskontrolle über die Windel.',
      'Material vorbereiten: Rähmchen drahten, Mittelwände besorgen, Wachs verarbeiten.',
      'Stockkarten auswerten und Völkerplanung fürs neue Jahr machen.',
      // § 1 TSBekVO NRW: Meldung bis 31. Januar, maßgeblich ist der Höchstbesatz im Beitragsjahr
      'NRW: Bis 31. Januar den Höchstbesatz bei der Tierseuchenkasse melden – die höchste Zahl an Völkern, die du im Jahr halten willst, Ableger mitgerechnet.',
    ],
    tracht: [],
  },
  {
    monat: 2, phase: 'Winterruhe',
    kern: 'Reinigungsflug beobachten, Futter im Blick behalten.',
    arbeiten: [
      'An Tagen über ca. 10 °C den Reinigungsflug beobachten: Kotspuren an der Beute können auf Ruhr oder Nosema hinweisen.',
      'Windel kurz einlegen: Das Gemüll zeigt Sitz und Stärke des Volkes.',
      'Futterkontrolle durch Anheben – das Futter wird mit dem Brutbeginn schnell knapp.',
      'Völkerzahl bei der Tierseuchenkasse melden – Frist je nach Bundesland, in NRW bis 31. Januar.',
    ],
    tracht: ['Hasel', 'Erle', 'Schneeglöckchen', 'Winterling'],
  },
  {
    monat: 3, phase: 'Trachtzeit beginnt',
    kern: 'Erste kurze Durchsicht bei Flugwetter: weiselrichtig? genug Futter?',
    arbeiten: [
      'Frühjahrsdurchsicht nur bei Flugwetter (ab ca. 12–15 °C), zügig und ohne das Brutnest auseinanderzureißen.',
      'Weiselrichtigkeit prüfen (Stifte, junge Brut). Weisellose Völker mit einem weiselrichtigen vereinigen.',
      'Futternot vermeiden: Futterwaben an den Sitz hängen oder Futterteig geben.',
      'Tote Völker sofort bienendicht schließen (Räuberei) und die Ursache klären.',
      'Bodenbretter säubern, Gemülldiagnose starten (Ampel „Trachtzeit“).',
      'Wasserstelle in Standnähe anbieten.',
    ],
    tracht: ['Salweide', 'Krokus', 'Blaustern', 'Kornelkirsche', 'Pestwurz'],
  },
  {
    monat: 4, phase: 'Trachtzeit',
    kern: 'Volk wächst: rechtzeitig Platz geben, Drohnenrahmen einhängen.',
    arbeiten: [
      'Mit Mittelwänden erweitern, wenn die Völker bauen (weiße Wachsränder).',
      'Drohnenrahmen geben – das bindet Varroamilben in der Drohnenbrut.',
      'Honigraum aufsetzen, sobald die Bienen die Wabengassen im Brutraum gut besetzen und die Tracht einsetzt.',
      'Ab Mitte/Ende April Schwarmkontrolle alle 7–9 Tage.',
      'Varroa: natürlichen Milbenfall regelmäßig prüfen.',
    ],
    tracht: ['Kirsche', 'Obstblüte', 'Löwenzahn', 'Ahorn', 'Raps (ab Ende April)'],
  },
  {
    monat: 5, phase: 'Trachtzeit · Schwarmzeit',
    kern: 'Hauptschwarmzeit: wöchentlich kontrollieren und Ableger bilden.',
    arbeiten: [
      'Schwarmkontrolle alle 7 Tage. Bei bestifteten Weiselzellen handeln: Zwischenableger oder Ableger bilden.',
      'Ableger zur Vermehrung und Schwarmvorbeugung bilden; nach 9 Tagen Nachschaffungszellen prüfen.',
      'Verdeckelte Drohnenbrut schneiden, bevor die Drohnen schlüpfen.',
      'Rapshonig rechtzeitig ernten: kandiert schnell. Wassergehalt unter 18 %.',
      'Schwärme einfangen und in eine neue Beute einschlagen.',
    ],
    tracht: ['Raps', 'Apfel', 'Weißdorn', 'Rosskastanie', 'Robinie (Ende Mai)'],
  },
  {
    monat: 6, phase: 'Trachtzeit · Schwarmzeit endet',
    kern: 'Frühtracht ernten, Sommertracht nutzen, Ableger pflegen.',
    arbeiten: [
      'Frühtrachthonig ernten, wenn die Waben überwiegend verdeckelt sind (Spritzprobe).',
      'Schwarmkontrolle fortsetzen, bis die Schwarmstimmung abklingt.',
      'Ableger mit Futter versorgen und weiselrichtig halten.',
      'Trachtlücke („Junilücke“) beachten – Futterstand prüfen.',
      'Umweiselung mit jungen Königinnen einplanen.',
    ],
    tracht: ['Linde (Ende Juni)', 'Brombeere', 'Himbeere', 'Klee', 'Kornblume'],
  },
  {
    monat: 7, phase: 'Beginn der Sommerpflege',
    kern: 'Letzte Ernte, danach sofort Varroa-Sommerbehandlung.',
    arbeiten: [
      'Letzte Honigernte bei Trachtende; Honigräume abnehmen.',
      'Anfang Juli Gemülldiagnose oder Puderzuckerprobe – Ampel „Beginn der Sommerpflege“.',
      'Varroabehandlung direkt nach der letzten Ernte: Brutentnahme, Brutpause oder Ameisensäure. Varroawetter beachten.',
      'Völker auf die Bienenmasse einengen und anfüttern.',
      'Räuberei vermeiden: Fluglöcher verkleinern, kein Futter verkleckern.',
    ],
    tracht: ['Linde', 'Edelkastanie', 'Phacelia', 'Sonnenblume', 'Weißklee'],
  },
  {
    monat: 8, phase: 'Ende der Sommerpflege',
    kern: 'Zügig einfüttern, Behandlungserfolg kontrollieren.',
    arbeiten: [
      'Einfüttern mit Zuckerlösung 3:2 oder Sirup – bis Anfang September abschließen.',
      'Mindestens 14 Tage nach Behandlungsende den Befall erneut prüfen.',
      'Weiselrichtigkeit prüfen; schwache oder weisellose Völker vereinigen.',
      'Wespen und Räuberei: Fluglöcher eng halten.',
      'Auf die Asiatische Hornisse achten und Sichtungen melden.',
    ],
    tracht: ['Heide', 'Springkraut', 'Goldrute', 'Phacelia (Zwischenfrucht)'],
  },
  {
    monat: 9, phase: 'Ende der Sommerpflege',
    kern: 'Einfütterung abschließen und Völker winterfest machen.',
    arbeiten: [
      'Einfütterung abschließen; Futtervorrat durch Wiegen prüfen.',
      'Varroa-Kontrolle: Ampel „Ende der Sommerpflege“.',
      'Volksstärke für den Winter beurteilen; zu schwache Völker vereinigen.',
      'Mäusegitter anbringen.',
      'Leere Waben aussortieren und gegen Wachsmotten geschützt lagern.',
    ],
    tracht: ['Efeu (ab Ende September)', 'Senf', 'Herbstastern'],
  },
  {
    monat: 10, phase: 'Reinvasionsphase',
    kern: 'Alle 14 Tage Milbenfall kontrollieren – Reinvasion möglich.',
    arbeiten: [
      'Gemülldiagnose alle 14 Tage: Milben können aus zusammenbrechenden Völkern der Umgebung eingetragen werden.',
      'Bei Bedarf Behandlung nach Ampel „Reinvasionsphase“.',
      'Beuten sturmsicher machen, Mäusegitter kontrollieren.',
      'Wachs schmelzen, Honig abfüllen und etikettieren.',
    ],
    tracht: ['Efeu'],
  },
  {
    monat: 11, phase: 'Restentmilbung',
    kern: 'Brutfreiheit abwarten, Milbenfall prüfen.',
    arbeiten: [
      'Ab 1. November Gemülldiagnose: über 0,5 Milben pro Tag ist eine Restentmilbung angezeigt.',
      'Restentmilbung mit Oxalsäure nur bei Brutfreiheit – meist etwa drei Wochen nach den ersten Frostnächten.',
      'Am Stand Ruhe halten.',
    ],
    tracht: [],
  },
  {
    monat: 12, phase: 'Restentmilbung · Winterruhe',
    kern: 'Restentmilbung bei Brutfreiheit, Jahresauswertung.',
    arbeiten: [
      'Restentmilbung durchführen, falls noch nicht geschehen (Brutfreiheit!).',
      'Behandlungserfolg über die Windel kontrollieren.',
      'Bestandsbuch für Tierarzneimittel vervollständigen.',
      'Jahresauswertung: Honigertrag, Sanftmut, Schwarmtrieb – Grundlage für die Auswahl der Zuchtvölker.',
    ],
    tracht: [],
  },
];

export const GESUNDHEIT = [
  {
    titel: 'Varroose', anzeige: false,
    erkennen: 'Milben auf Bienen und in der Brut, Bienen mit verkrüppelten Flügeln, lückiges Brutnest, schwächer werdendes Volk im Spätsommer.',
    tun: 'Befall regelmäßig messen (Gemülldiagnose, Puderzucker) und nach der Ampel handeln. Behandlungen im Bestandsbuch festhalten.',
  },
  {
    titel: 'Amerikanische Faulbrut (AFB)', anzeige: true,
    erkennen: 'Lückiges Brutbild, eingesunkene, dunkle, teils löchrige Zelldeckel. Die zersetzte Larve ist braun und zieht Fäden (Streichholzprobe). Später schuppenförmige, fest anhaftende Reste am Zellboden.',
    tun: 'Anzeigepflichtige Tierseuche: bei Verdacht sofort das Veterinäramt informieren. Keine Waben, keinen Honig und kein Material abgeben oder verstellen.',
  },
  {
    titel: 'Europäische Faulbrut', anzeige: false,
    erkennen: 'Offene Larven verfärben sich gelblich bis braun, liegen verdreht in der Zelle und sterben meist vor der Verdeckelung. Oft säuerlicher Geruch.',
    tun: 'Bienensachverständigen hinzuziehen und eine Probe untersuchen lassen; Hygiene, Wabenerneuerung, Völker stärken.',
  },
  {
    titel: 'Kalkbrut', anzeige: false,
    erkennen: 'Mumifizierte, weiße bis graue Larven („Kalkstückchen“) in Zellen, auf dem Boden oder vor dem Flugloch.',
    tun: 'Pilzerkrankung, begünstigt durch Feuchtigkeit und Kälte. Volk stärken und einengen, trocken aufstellen, bei starkem Befall umweiseln.',
  },
  {
    titel: 'Sackbrut', anzeige: false,
    erkennen: 'Larven liegen gestreckt, sackartig mit Flüssigkeit gefüllt, Kopfende hochgebogen („Schiffchen“).',
    tun: 'Virusinfektion, heilt meist von selbst. Bei anhaltendem Befall umweiseln.',
  },
  {
    titel: 'Nosemose / Ruhr', anzeige: false,
    erkennen: 'Kotflecken auf Waben, Rähmchen und an der Beute, Volk entwickelt sich im Frühjahr schlecht.',
    tun: 'Für Reinigungsflüge sorgen, Waben erneuern, auf gute Wabenhygiene und geeignetes Winterfutter achten.',
  },
  {
    titel: 'Kleiner Beutenkäfer', anzeige: true,
    erkennen: 'Dunkle Käfer von etwa 5–7 mm, die schnell vor dem Licht flüchten. Larven mit Dornenreihen auf dem Rücken, schleimige, gärende Waben.',
    tun: 'Anzeigepflichtig: bei Verdacht sofort das Veterinäramt informieren und Proben sichern.',
  },
  {
    titel: 'Tropilaelaps-Milbe', anzeige: true,
    erkennen: 'Kleine, längliche, rotbraune Milben, schneller als Varroa, unregelmäßiges Brutbild.',
    tun: 'Anzeigepflichtig: bei Verdacht sofort das Veterinäramt informieren.',
  },
  {
    titel: 'Asiatische Hornisse', anzeige: false,
    erkennen: 'Dunkle Hornisse mit gelben Beinenden und einem orangefarbenen Hinterleibsring; jagt im Schwirrflug vor den Fluglöchern.',
    tun: 'Sichtungen über das Meldeportal des Bundeslandes melden; Fluglöcher eng halten.',
  },
  {
    titel: 'Weisellosigkeit · Drohnenbrütigkeit', anzeige: false,
    erkennen: 'Keine Stifte und keine junge Brut, unruhiges Volk („heulen“). Buckelbrut in Arbeiterinnenzellen und mehrere Eier pro Zelle deuten auf Drohnenbrütigkeit.',
    tun: 'Weiselzelle oder begattete Königin zusetzen bzw. mit einem weiselrichtigen Volk vereinigen. Drohnenbrütige Völker abseits abfegen.',
  },
  {
    titel: 'Vergiftung', anzeige: false,
    erkennen: 'Plötzlich viele tote oder zitternde Bienen vor dem Flugloch, oft nach Spritzungen in der Umgebung.',
    tun: 'Bienenprobe (mind. 1000 Bienen) und ggf. Pflanzenprobe nehmen, Fotos machen. Untersuchung über die Untersuchungsstelle für Bienenvergiftungen am Julius Kühn-Institut veranlassen.',
  },
];

export const GLOSSAR = [
  ['Absperrgitter', 'Gitter zwischen Brut- und Honigraum, das die Königin nicht passieren kann.'],
  ['Bannwabe', 'Biotechnisches Verfahren: Die Königin wird auf einer Wabe abgesperrt; die Milben gehen in diese Brut und werden mit ihr entfernt.'],
  ['Brutentnahme', 'Entnahme aller oder vieler Brutwaben zur Varroabekämpfung oder Vermehrung.'],
  ['Drohnenrahmen', 'Leerer Rahmen, in dem die Bienen Drohnenbau anlegen. Verdeckelte Drohnenbrut wird geschnitten, um Milben zu entfernen.'],
  ['Gemülldiagnose', 'Auszählen der natürlich abgefallenen Milben auf einer Windel unter dem Gitterboden, umgerechnet auf Milben pro Tag.'],
  ['Kunstschwarm', 'Bienen ohne Waben in eine neue Beute geben – nachgeahmter Schwarm, auch zur Varroabekämpfung.'],
  ['Mittelwand', 'Wachsplatte mit vorgeprägten Zellböden, auf der die Bienen Waben bauen.'],
  ['Nachschaffungszelle', 'Weiselzelle, die ein weiselloses Volk aus einer Arbeiterinnenlarve zieht.'],
  ['Puderzuckermethode', '50 g Bienen mit Puderzucker bestäuben und schütteln; die abgefallenen Milben × 10 ÷ Bienengewicht ergeben den Befall in %.'],
  ['Restentmilbung', 'Varroabehandlung im brutfreien Winter, meist mit Oxalsäure.'],
  ['Schied', 'Trennbrett, mit dem der Raum in der Beute auf die Bienenmasse eingeengt wird.'],
  ['Spielnäpfchen', 'Leere Weiselzellanfänge ohne Ei – noch kein Schwarmzeichen.'],
  ['Stifte', 'Frisch gelegte Eier. Wer Stifte sieht, weiß: Vor höchstens drei Tagen war eine legende Königin da.'],
  ['Wabengasse', 'Raum zwischen zwei Waben. Die Zahl der besetzten Gassen beschreibt die Volksstärke.'],
  ['Weiselrichtig', 'Das Volk hat eine legende, begattete Königin.'],
  ['Zwischenableger', 'Vorübergehender Ableger in der Schwarmzeit: bricht die Schwarmstimmung und wird später wieder mit dem Muttervolk vereinigt.'],
];
