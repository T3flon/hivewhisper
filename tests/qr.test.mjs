import test from 'node:test';
import assert from 'node:assert/strict';

const warn = console.warn;
console.warn = () => {};
const db = await import('../imker-app/js/db.js');
await db.initDb();
console.warn = warn;
const {
  QR_ZEICHEN, qrGueltig, qrNormalisieren, qrCodeErzeugen, qrUrl, volkMitQr, qrZuordnen, ohneQr, qrPfad, scanCode, scanZiel,
} = await import('../imker-app/js/qr.js');
const { sicherungErstellen, sicherungPruefen, FORMAT } = await import('../imker-app/js/export.js');

// Liefert die Bytes der Reihe nach (für vorhersagbare Codes)
function folge(...bytes) {
  let i = 0;
  return (a) => { for (let j = 0; j < a.length; j += 1) a[j] = bytes[i++ % bytes.length]; return a; };
}

test('Zeichenvorrat ohne verwechselbare Zeichen 0/O, 1/I, L', () => {
  assert.equal(QR_ZEICHEN.length, 31);
  assert.equal(new Set(QR_ZEICHEN).size, 31);
  for (const z of '0O1IL') assert.ok(!QR_ZEICHEN.includes(z), z);
  for (const z of QR_ZEICHEN) assert.ok(qrGueltig(`BV-${z.repeat(5)}`), z);
  for (const z of '0O1IL') assert.ok(!qrGueltig(`BV-${z}AAAA`), z);
});

test('Erzeugte Codes sind gültig, zufällig und eindeutig', () => {
  const codes = new Set();
  for (let i = 0; i < 500; i += 1) {
    const c = qrCodeErzeugen(codes);
    assert.match(c, /^BV-[A-HJKMNP-Z2-9]{5}$/);
    assert.ok(!codes.has(c));
    codes.add(c);
  }
});

test('Code-Erzeugung: Bytes ab 248 werden verworfen (keine Verzerrung)', () => {
  // 255 und 248 verworfen, 0 → A, 30 → 9, 31 → wieder A (31 % 31)
  assert.equal(qrCodeErzeugen([], folge(255, 248, 0, 30, 31, 1, 2)), 'BV-A9ABC');
});

test('Code-Erzeugung: vergebener Code wird übersprungen, ohne freien Code ein Fehler', () => {
  const zufall = folge(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1);
  assert.equal(qrCodeErzeugen(['BV-AAAAA'], zufall), 'BV-BBBBB');
  assert.throws(() => qrCodeErzeugen(['BV-AAAAA'], folge(0)), /Kein freier QR-Code/);
  assert.throws(() => qrCodeErzeugen([], folge(250)), /Zufallsquelle/);
});

test('Code aus Adresse oder Eingabe normalisieren', () => {
  assert.equal(qrNormalisieren('BV-7KX3P'), 'BV-7KX3P');
  assert.equal(qrNormalisieren(' bv-7kx3p '), 'BV-7KX3P');
  assert.equal(qrNormalisieren('bv 7kx3p'), 'BV-7KX3P');
  assert.equal(qrNormalisieren('BV7KX3P'), 'BV-7KX3P');
  assert.equal(qrNormalisieren('7kx3p'), 'BV-7KX3P');
  assert.equal(qrNormalisieren('BV-7KX3P%20'), 'BV-7KX3P');
  assert.equal(qrGueltig(qrNormalisieren('BV-0O1IL')), false);
  assert.equal(qrGueltig(qrNormalisieren('%E0%A4%A')), false);
  assert.equal(qrGueltig(qrNormalisieren(undefined)), false);
  assert.equal(qrGueltig(qrNormalisieren('BV-7KX3PX')), false);
  assert.equal(qrGueltig(null), false);
});

test('Adresse im Code: aus der laufenden App, ohne index.html', () => {
  assert.equal(qrUrl('BV-7KX3P', { origin: 'https://imker-pi.tail1234.ts.net', pathname: '/' }), 'https://imker-pi.tail1234.ts.net/#/qr/BV-7KX3P');
  assert.equal(qrUrl('BV-7KX3P', { origin: 'https://hivewhisper.example', pathname: '/imker-app/index.html' }), 'https://hivewhisper.example/imker-app/#/qr/BV-7KX3P');
});

test('Volk zu einem Code: aktives und zuletzt geändertes gewinnt', () => {
  const v = [
    { id: 'a', qr: 'BV-AAAAA', status: 'aufgeloest', geaendert: 30 },
    { id: 'b', qr: 'BV-AAAAA', status: 'aktiv', geaendert: 10 },
    { id: 'c', qr: 'BV-AAAAA', geaendert: 20 },
    { id: 'd', qr: 'BV-BBBBB', geaendert: 40 },
  ];
  assert.equal(volkMitQr(v, 'BV-AAAAA').id, 'c');
  assert.equal(volkMitQr(v.slice(0, 1), 'BV-AAAAA').id, 'a');
  assert.equal(volkMitQr(v, 'BV-CCCCC'), null);
  assert.equal(volkMitQr([], 'BV-AAAAA'), null);
});

test('Zuordnen: Code zieht um, das alte Volk verliert ihn', () => {
  const v3 = { id: 'v3', nummer: '3', qr: 'BV-AAAAA' };
  const v5 = { id: 'v5', nummer: '5', status: 'aufgeloest', qr: 'BV-BBBBB' };
  const v7 = { id: 'v7', nummer: '7' };
  const alle = [v3, v5, v7];
  // Neuer Code für ein Volk ohne Code
  let r = qrZuordnen(alle, v7, 'BV-CCCCC');
  assert.deepEqual(r.neu, [{ ...v7, qr: 'BV-CCCCC' }]);
  assert.deepEqual(r.vorher, [v7]);
  // Code des aufgelösten Volkes 5 an Volk 3 (dessen bisheriger Code wird ersetzt)
  r = qrZuordnen(alle, v3, 'BV-BBBBB');
  assert.deepEqual(r.neu, [{ id: 'v5', nummer: '5', status: 'aufgeloest' }, { ...v3, qr: 'BV-BBBBB' }]);
  assert.deepEqual(r.vorher, [v5, v3]);
  assert.ok(!('qr' in r.neu[0]));
  // Schon zugeordnet: nichts zu tun
  r = qrZuordnen(alle, v3, 'BV-AAAAA');
  assert.deepEqual(r, { neu: [], vorher: [] });
  // Doppelt vergeben (Abgleich): beide anderen verlieren ihn
  r = qrZuordnen([...alle, { id: 'v9', qr: 'BV-AAAAA' }], v7, 'BV-AAAAA');
  assert.deepEqual(r.neu.map((x) => [x.id, x.qr]), [['v3', undefined], ['v9', undefined], ['v7', 'BV-AAAAA']]);
  assert.deepEqual(ohneQr({ id: 'x', qr: 'BV-AAAAA', nummer: '1' }), { id: 'x', nummer: '1' });
});

test('QR-Grafik: Fehlerkorrektur Q, Ruhezone, nur Rechtecke', () => {
  const { d, module, groesse } = qrPfad('https://imker-pi.tail1234.ts.net/#/qr/BV-7KX3P');
  assert.equal(module, 33); // 47 Zeichen: Version 4 bei Q
  assert.equal(groesse, 41);
  assert.match(d, /^(M\d+ \d+h\d+v1h-\d+z)+$/);
  // Suchmuster oben links beginnt nach der Ruhezone mit 7 dunklen Modulen
  assert.ok(d.startsWith('M4 4h7v1h-7z'));
  // Längere Adresse → größere Version, Grafik bleibt quadratisch mit Ruhezone
  const lang = qrPfad(`https://${'a'.repeat(60)}.ts.net/imker-app/#/qr/BV-7KX3P`);
  assert.ok(lang.module > 33);
  assert.equal(lang.groesse, lang.module + 8);
});

test('db: Feld qr nur im Format BV-XXXXX, sonst wird der Datensatz abgewiesen', () => {
  const v = { id: 'v1', nummer: '1', geaendert: Date.now() };
  assert.equal(db.datensatzPruefen('voelker', { ...v, qr: 'BV-7KX3P' }), null);
  assert.equal(db.datensatzPruefen('voelker', v), null);
  assert.equal(db.datensatzPruefen('voelker', { ...v, qr: null }), null);
  for (const falsch of ['BV-7KX3', 'bv-7kx3p', 'BV-0AAAA', 'BV-OAAAA', 'BV-1AAAA', 'BV-IAAAA', 'BV-LAAAA', 'XX-7KX3P', ' BV-7KX3P', '', 42, ['BV-7KX3P'], { c: 1 }]) {
    assert.match(db.datensatzPruefen('voelker', { ...v, qr: falsch }) || '', /Feld qr/, String(falsch));
  }
});

test('Abgleich/Sicherung: qr wird übernommen, ungültiges qr nicht', async () => {
  const jetzt = Date.now();
  assert.equal(await db.uebernehme('voelker', { id: 'qr-gut', nummer: '11', qr: 'BV-GUT22', geaendert: jetzt }), true);
  assert.equal(db.hole('voelker', 'qr-gut').qr, 'BV-GUT22');
  assert.equal(await db.uebernehme('voelker', { id: 'qr-schlecht', nummer: '12', qr: 'BV-0000O', geaendert: jetzt }), false);
  assert.equal(db.hole('voelker', 'qr-schlecht'), null);
  // Sicherung trägt den Code mit
  const s = sicherungErstellen();
  assert.equal(s.daten.voelker.find((x) => x.id === 'qr-gut').qr, 'BV-GUT22');
  const p = sicherungPruefen({ format: FORMAT, daten: { voelker: [{ id: 'a', nummer: '1', qr: 'BV-AAAAA', geaendert: jetzt }, { id: 'b', nummer: '2', qr: 'B-1', geaendert: jetzt }] } });
  assert.equal(p.voelker, 1);
  assert.equal(p.ungueltig, 1);
});

test('Code entfernen: gespeicherter Datensatz hat danach kein Feld qr', async () => {
  const r = await db.speichere('voelker', { nummer: '13', qr: 'BV-ENTF2' });
  await db.speichere('voelker', ohneQr(db.hole('voelker', r.id)));
  assert.ok(!('qr' in db.hole('voelker', r.id)));
  assert.equal(db.datensatzPruefen('voelker', db.hole('voelker', r.id)), null);
});

// ---------------------------------------------------------------------------
// Scan in der App: nur eigene Codes werden geöffnet
// ---------------------------------------------------------------------------

const APP = { origin: 'https://imker.hivewhisper.example', pathname: '/imker-app/' };
const eigen = (code) => ({ art: 'eigen', code });

test('Scan: eigene Adresse in allen Schreibweisen', () => {
  for (const pfad of ['/imker-app/', '/imker-app/index.html', '/imker-app']) {
    assert.deepEqual(scanCode(`https://imker.hivewhisper.example${pfad}#/qr/BV-7KX3P`, APP), eigen('BV-7KX3P'), pfad);
  }
  // Läuft die App selbst unter index.html oder ohne Schrägstrich, gilt dasselbe
  for (const pathname of ['/imker-app/index.html', '/imker-app']) {
    assert.deepEqual(scanCode('https://imker.hivewhisper.example/imker-app/#/qr/BV-7KX3P', { ...APP, pathname }), eigen('BV-7KX3P'), pathname);
  }
  assert.deepEqual(scanCode(qrUrl('BV-7KX3P', APP), APP), eigen('BV-7KX3P'));
  // Kleinbuchstaben, ohne Bindestrich, prozentkodiert, Leerraum drumherum
  assert.deepEqual(scanCode('https://imker.hivewhisper.example/imker-app/#/qr/bv-7kx3p', APP), eigen('BV-7KX3P'));
  assert.deepEqual(scanCode('https://imker.hivewhisper.example/imker-app/#/qr/BV7KX3P', APP), eigen('BV-7KX3P'));
  assert.deepEqual(scanCode('https://imker.hivewhisper.example/imker-app/#/qr/BV%2D7KX3P', APP), eigen('BV-7KX3P'));
  assert.deepEqual(scanCode('  https://imker.hivewhisper.example/imker-app/#/qr/BV-7KX3P\n', APP), eigen('BV-7KX3P'));
  // Wurzel und Server-Adresse mit Port
  const pi = { origin: 'http://127.0.0.1:8080', pathname: '/' };
  assert.deepEqual(scanCode('http://127.0.0.1:8080/#/qr/BV-7KX3P', pi), eigen('BV-7KX3P'));
  assert.deepEqual(scanCode('http://127.0.0.1:8080/index.html#/qr/BV-7KX3P', pi), eigen('BV-7KX3P'));
  assert.deepEqual(scanCode('http://127.0.0.1:8080#/qr/BV-7KX3P', pi), eigen('BV-7KX3P'));
});

test('Scan: Aufkleber von einer früheren Tailscale-Adresse – nur die Kennung zählt', () => {
  const neu = { origin: 'https://neu.tailnet-beispiel.ts.net:8443', pathname: '/' };
  const alt = (code) => ({ art: 'eigen', code, alteAdresse: true });
  for (const t of ['https://alt.tailnet-beispiel.ts.net:8443/#/qr/BV-7KX3P', 'https://alt.tailnet-beispiel.ts.net:8443#/qr/BV-7KX3P',
    'https://alt.tailnet-beispiel.ts.net/index.html#/qr/bv-7kx3p', 'https://ALT.Anderes-Netz.ts.net:8443/#/qr/BV%2D7KX3P']) {
    assert.deepEqual(scanCode(t, neu), alt('BV-7KX3P'), t);
  }
  // Die eigene Adresse bleibt ohne Hinweis
  assert.deepEqual(scanCode('https://neu.tailnet-beispiel.ts.net:8443/#/qr/BV-7KX3P', neu), eigen('BV-7KX3P'));
  const fremde = [
    'http://alt.tailnet-beispiel.ts.net:8443/#/qr/BV-7KX3P',
    'https://ts.net/#/qr/BV-7KX3P',
    'https://alt.tailnet-beispiel.ts.net.evil.com/#/qr/BV-7KX3P',
    'https://alt.tailnet-beispiel.ts.net./#/qr/BV-7KX3P',
    'https://evilts.net/#/qr/BV-7KX3P',
    'https://alt.example.com:8443/#/qr/BV-7KX3P',
    'https://alt.tailnet-beispiel.ts.net:8443/andere-app/#/qr/BV-7KX3P',
    'https://alt.tailnet-beispiel.ts.net:8443/?ziel=x#/qr/BV-7KX3P',
    'https://user:pw@alt.tailnet-beispiel.ts.net:8443/#/qr/BV-7KX3P',
    'https://alt.tailnet-beispiel.ts.net:8443/#/qr/BV-7KX30',
    'https://alt.tailnet-beispiel.ts.net:8443/#/qr/BV-7KX3P/../daten',
    'https://alt.tailnet-beispiel.ts.net:8443/#/volk/abc',
    'https://alt.tailnet-beispiel.ts.net:8443/',
    'javascript:alert(1)//alt.tailnet-beispiel.ts.net/#/qr/BV-7KX3P',
    'data:text/html,alt.tailnet-beispiel.ts.net#/qr/BV-7KX3P',
    'blob:https://alt.tailnet-beispiel.ts.net/1234#/qr/BV-7KX3P',
  ];
  for (const t of fremde) assert.deepEqual(scanCode(t, neu), { art: 'fremd', text: t }, t);
  // Andere Herkunft der App: ts.net-Adressen auf demselben Pfad zählen, fremde Hosts nicht
  assert.equal(scanCode('https://alt.tailnet-beispiel.ts.net/imker-app/#/qr/BV-7KX3P', APP).alteAdresse, true);
  assert.equal(scanCode('https://alt.tailnet-beispiel.ts.net/#/qr/BV-7KX3P', null).art, 'fremd');
});

test('Scan: Kennung allein', () => {
  assert.deepEqual(scanCode('BV-7KX3P', APP), eigen('BV-7KX3P'));
  assert.deepEqual(scanCode('bv-7kx3p', APP), eigen('BV-7KX3P'));
  assert.deepEqual(scanCode('BV7KX3P', APP), eigen('BV-7KX3P'));
  assert.deepEqual(scanCode(' BV-7KX3P ', APP), eigen('BV-7KX3P'));
  // Verwechselbare Zeichen (0, O, 1, I, L) gibt es nicht; ohne „BV“ ist es kein Aufkleber-Code
  for (const t of ['BV-7KX30', 'BV-OKX3P', 'BV-1KX3P', 'BV-LKX3P', '7KX3P', 'WATER', 'BV-7KX3PP', 'BV-7KX3', 'BV--7KX3P', 'BV 7KX3P']) {
    assert.equal(scanCode(t, APP).art, 'fremd', t);
  }
});

test('Scan: fremde Adressen und Texte werden nicht geöffnet', () => {
  const fremde = [
    'https://example.com/imker-app/#/qr/BV-7KX3P',
    'https://imker.hivewhisper.example.evil.com/imker-app/#/qr/BV-7KX3P',
    'http://imker.hivewhisper.example/imker-app/#/qr/BV-7KX3P',
    'https://imker.hivewhisper.example:444/imker-app/#/qr/BV-7KX3P',
    'https://imker.hivewhisper.example/andere-app/#/qr/BV-7KX3P',
    'https://imker.hivewhisper.example/imker-app/x/#/qr/BV-7KX3P',
    'https://imker.hivewhisper.example/#/qr/BV-7KX3P',
    'https://user:pw@imker.hivewhisper.example/imker-app/#/qr/BV-7KX3P',
    'https://imker.hivewhisper.example/imker-app/?ziel=https://evil.com#/qr/BV-7KX3P',
    'https://imker.hivewhisper.example/imker-app/#/volk/abc',
    'https://imker.hivewhisper.example/imker-app/#/qr/BV-7KX3P?neu',
    'https://imker.hivewhisper.example/imker-app/#/qr/BV-7KX3P/../../daten',
    'https://imker.hivewhisper.example/imker-app/#/qr/7KX3P',
    'https://imker.hivewhisper.example/imker-app/#/qr/%E0%A4%A',
    'https://imker.hivewhisper.example/imker-app/#/qr/',
    'https://imker.hivewhisper.example/imker-app/',
    'javascript:alert(1)//#/qr/BV-7KX3P',
    'JAVASCRIPT:location="https://evil.com"',
    'data:text/html,<script>alert(1)</script>#/qr/BV-7KX3P',
    'blob:https://imker.hivewhisper.example/1234#/qr/BV-7KX3P',
    'file:///imker-app/#/qr/BV-7KX3P',
    '//imker.hivewhisper.example/imker-app/#/qr/BV-7KX3P',
    '#/qr/BV-7KX3P',
    '/imker-app/#/qr/BV-7KX3P',
    'WIFI:S:Bienen;T:WPA;P:geheim;;',
    'Hallo Welt',
    '',
    '   ',
    'x'.repeat(5000),
  ];
  for (const t of fremde) {
    const r = scanCode(t, APP);
    assert.equal(r.art, 'fremd', t);
    assert.equal(r.text, t, 'Text bleibt unverändert zum Anzeigen');
    assert.equal(r.code, undefined);
  }
  for (const t of [null, undefined, 42, {}]) assert.equal(scanCode(t, APP).art, 'fremd');
  // Ohne bekannten Ort der App gilt keine Adresse als eigen, die Kennung allein schon
  assert.equal(scanCode('https://imker.hivewhisper.example/imker-app/#/qr/BV-7KX3P', null).art, 'fremd');
  assert.equal(scanCode('BV-7KX3P', null).art, 'eigen');
});

test('Scan: Ziel je nach Volk und Rundgang', () => {
  const voelker = [
    { id: 'a', nummer: 1, standId: 's1', qr: 'BV-AAAAA' },
    { id: 'b', nummer: 2, standId: 's1', qr: 'BV-BBBBB', status: 'aufgeloest' },
    { id: 'c', nummer: 3, standId: 's2', qr: 'BV-CCCCC' },
  ];
  assert.deepEqual(scanZiel('BV-ZZZZZ', voelker), { art: 'unbekannt', code: 'BV-ZZZZZ' });
  assert.equal(scanZiel('BV-BBBBB', voelker).art, 'inaktiv');
  assert.equal(scanZiel('BV-AAAAA', voelker).art, 'volk');
  assert.equal(scanZiel('BV-AAAAA', voelker).volk.id, 'a');
  const rg = { standId: 's1', ids: ['x', 'a'] };
  const fuer = (standId) => (standId === 's1' ? rg : null);
  assert.deepEqual(scanZiel('BV-AAAAA', voelker, fuer), { art: 'rundgang', code: 'BV-AAAAA', volk: voelker[0], ziel: '/rundgang/s1/1' });
  // Rundgang an einem anderen Stand oder ohne dieses Volk: Sprachfenster wie sonst
  assert.equal(scanZiel('BV-CCCCC', voelker, fuer).art, 'volk');
  assert.equal(scanZiel('BV-AAAAA', voelker, () => ({ standId: 's1', ids: ['x'] })).art, 'volk');
});

