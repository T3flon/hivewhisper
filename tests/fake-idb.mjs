// Minimales IndexedDB-Double für Node-Tests von db.js (nur was db.js benutzt).
// Schreibvorgänge werden erst beim Abschluss der Transaktion übernommen.

const spaeter = (fn) => setTimeout(fn, 0);

function anfrage(tx, ausfuehren) {
  const req = { result: undefined, error: null, onsuccess: null, onerror: null };
  tx.offen += 1;
  spaeter(() => {
    try {
      req.result = ausfuehren();
      if (req.onsuccess) req.onsuccess({ target: req });
    } catch (err) {
      req.error = err;
      if (req.onerror) req.onerror({ target: req });
      tx.abbrechen(err);
    }
    tx.offen -= 1;
    tx.pruefen();
  });
  return req;
}

class Transaktion {
  constructor(db, namen, modus) {
    this.db = db;
    this.modus = modus;
    this.offen = 0;
    this.fertig = false;
    this.error = null;
    this.oncomplete = null;
    this.onerror = null;
    this.onabort = null;
    this.kopie = new Map(namen.map((n) => [n, new Map(db.daten.get(n))]));
    spaeter(() => this.pruefen());
  }

  objectStore(name) {
    const tx = this;
    const daten = tx.kopie.get(name);
    if (!daten) throw new DOMException(`Store ${name} fehlt`, 'NotFoundError');
    const keyPath = tx.db.keyPaths.get(name);
    const klon = (v) => structuredClone(v);
    return {
      put(wert, key) { return anfrage(tx, () => { if (tx.db.server.putFehler) throw tx.db.server.putFehler; daten.set(keyPath ? wert[keyPath] : key, klon(wert)); return key; }); },
      get(key) { return anfrage(tx, () => klon(daten.get(key))); },
      getAll() { return anfrage(tx, () => [...daten.values()].map(klon)); },
      getAllKeys() { return anfrage(tx, () => [...daten.keys()]); },
      delete(key) { return anfrage(tx, () => { daten.delete(key); }); },
      clear() { return anfrage(tx, () => { daten.clear(); }); },
    };
  }

  abbrechen(err) {
    if (this.fertig) return;
    this.fertig = true;
    this.error = err;
    if (this.onabort) this.onabort();
  }

  pruefen() {
    if (this.fertig || this.offen > 0) return;
    spaeter(() => {
      if (this.fertig || this.offen > 0) return;
      this.fertig = true;
      if (this.modus === 'readwrite') for (const [n, m] of this.kopie) this.db.daten.set(n, m);
      if (this.oncomplete) this.oncomplete();
    });
  }
}

class Datenbank {
  constructor(server, eintrag) {
    this.server = server;
    this.daten = eintrag.daten;
    this.keyPaths = eintrag.keyPaths;
    this.geschlossen = false;
    this.onclose = null;
    this.onversionchange = null;
    this.objectStoreNames = { contains: (n) => this.daten.has(n) };
  }

  createObjectStore(name, { keyPath } = {}) {
    this.daten.set(name, new Map());
    this.keyPaths.set(name, keyPath || null);
  }

  transaction(namen, modus = 'readonly') {
    if (this.server.transaktionsFehler > 0 && modus === 'readwrite') {
      this.server.transaktionsFehler -= 1;
      throw new DOMException('Connection to Indexed Database server lost. Refresh the page to try again', 'UnknownError');
    }
    if (this.geschlossen) throw new DOMException('The database connection is closing.', 'InvalidStateError');
    return new Transaktion(this, Array.isArray(namen) ? namen : [namen], modus);
  }

  close() { this.geschlossen = true; }
}

export function fakeIndexedDB() {
  const server = { dbs: new Map(), transaktionsFehler: 0, putFehler: null, verbindungen: 0 };
  server.open = (name) => {
    const req = { result: null, error: null, onsuccess: null, onerror: null, onupgradeneeded: null, onblocked: null };
    spaeter(() => {
      let eintrag = server.dbs.get(name);
      const neu = !eintrag;
      if (neu) { eintrag = { daten: new Map(), keyPaths: new Map() }; server.dbs.set(name, eintrag); }
      req.result = new Datenbank(server, eintrag);
      server.verbindungen += 1;
      if (neu && req.onupgradeneeded) req.onupgradeneeded();
      if (req.onsuccess) req.onsuccess();
    });
    return req;
  };
  return server;
}
