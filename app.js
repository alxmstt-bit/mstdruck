'use strict';
(() => {
  // Adresse der Schnittstelle. Sie allein gibt keine Daten heraus, dafür braucht es den Schlüssel.
  const SCHNITTSTELLE = 'https://script.google.com/macros/s/AKfycbyZieBw9pkQ0Ig_yTSOiu_vjoRPwoIqg1bOwMIqCmDsN1jr5WpAm3Gcs2UitDCjEzf9/exec';
  const ABLAGE = 'mstdruck_schluessel';
  let schluessel = localStorage.getItem(ABLAGE);
  const REITER = [
    { id: 'uebersicht', titel: 'Übersicht', kurz: 'Übersicht', icon: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z' },
    { id: 'buchhaltung', titel: 'Buchhaltung', kurz: 'Buch\u00adhaltung', icon: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
      deckblatt: 'gesamtjahr', seiten: [['buchungen', 'Buchungen'], ['monate', 'Monate'], ['ausgaben', 'Auswertung']] },
    { id: 'produktuebersicht', titel: 'Produktübersicht', kurz: 'Produkt\u00adübersicht', icon: 'M4 20V10M10 20V4M16 20v-7M21 20H3',
      deckblatt: 'produktblatt', seiten: [['vergleich', 'Vergleich']] },
    { id: 'produkte', titel: 'Produkte', kurz: 'Produkte', icon: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9' },
    { id: 'kostenrechner', titel: 'Kalkulation', kurz: 'Kalku\u00adlation', icon: 'M6 3h12v18H6zM9 7h6M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01',
      deckblatt: 'rechner', seiten: [['deckungsbeitrag', 'Deckungsbeitrag']] },
    { id: 'einstellungen', titel: 'Einstellungen', kurz: 'Einstel\u00adlungen', icon: 'M3 7h9M18 7h3M3 17h3M12 17h9M12 7a3 3 0 1 0 6 0a3 3 0 1 0-6 0M6 17a3 3 0 1 0 6 0a3 3 0 1 0-6 0' },
  ];
  const OHNE_FILTER = { monat: '', art: '', suche: '' };
  // produktMonat: der Monat im Reiter Produkte, produktZeitraum: ob dessen Auswertungen für 'monat' oder 'jahr' gelten.
  // monat und laufend: "JJJJ-MM", der gewählte und der aktuelle Monat. jahre: aufsteigend.
  const zustand = { reiter: 'uebersicht', jahre: [], jahr: null, monat: null, laufend: null, seite: { buchhaltung: 'gesamtjahr', produktuebersicht: 'produktblatt', kostenrechner: 'rechner' }, produkt: null, produktMonat: null, produktZeitraum: 'monat', filter: OHNE_FILTER, vorgaben: { stundensatz: null, bestandKnapp: 2, ablaufTage: 14 } };
  const speicher = new Map();
  const inhalt = document.getElementById('inhalt');
  let auftrag = 0;

  // ---------- Hilfen ----------
  function el(name, attribute, ...kinder) {
    const e = document.createElement(name);
    fuelle(e, attribute);
    e.append(...kinder.flat().filter((k) => k !== null && k !== undefined && k !== false));
    return e;
  }
  function svg(name, attribute, ...kinder) {
    const e = document.createElementNS('http://www.w3.org/2000/svg', name);
    fuelle(e, attribute);
    e.append(...kinder.flat());
    return e;
  }
  function fuelle(e, attribute) {
    for (const [k, v] of Object.entries(attribute || {})) {
      if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'style') e.style.cssText = v; // Als Attribut sperrt es die Content-Security-Policy.
      else if (v !== null && v !== undefined && v !== false) e.setAttribute(k, v === true ? '' : v);
    }
  }
  const euroFormat = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
  const euro = (z) => (typeof z === 'number' ? euroFormat.format(z) : '–');
  const ganz = (z) => (typeof z === 'number' ? z.toLocaleString('de-DE') : '–');
  const prozent = (a, b) => (typeof a === 'number' && b > 0 ? (a / b).toLocaleString('de-DE', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '–');

  const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

  class KeinZugriff extends Error {}

  /** Der Schlüssel steht nur im Inhalt der Anfrage, nie in der Adresse. */
  async function server(aktion, werte, probe) {
    let antwort;
    try {
      // text/plain, weil Apps Script die Vorabanfrage des Browsers für JSON nicht beantwortet.
      const r = await fetch(SCHNITTSTELLE, { method: 'POST', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ schluessel: probe || schluessel, aktion, ...werte }) });
      antwort = await r.json();
    } catch (f) {
      throw new Error('Keine Verbindung zur Schnittstelle. Bitte prüfe das Internet und versuche es noch einmal.');
    }
    if (antwort.ok) return antwort.daten;
    if (antwort.fehler === 'Kein Zugriff') throw new KeinZugriff('Der Schlüssel wurde nicht angenommen.');
    throw new Error(antwort.fehler || 'Unbekannter Fehler');
  }
  const OHNE_JAHR = ['produkte', 'angebote', 'fotoauswahl', 'artikelaufrufe', 'versand', 'bewertungen', 'belege', 'saetze', 'kalkulationen', 'steuerfristen', 'steuerwerte', 'verbindung', 'adressen'];
  // Ansichten, die anders heißen als ihr Abruf. null: Die Ansicht lädt selbst oder braucht keine Daten.
  const ABRUF = { uebersicht: null, einstellungen: null, gesamtjahr: 'uebersicht', ausgaben: 'buchungen', produktblatt: 'diagramm', vergleich: 'diagramm', produkt: null, produkte: 'artikelaufrufe', rechner: 'saetze' };
  /** jahrMonat ("JJJJ-MM") nur für Werte eines Monats, sonst gilt das genannte oder das gewählte Jahr. */
  async function hole(teil, jahrMonat, nurJahr) {
    const [jahr, monat] = jahrMonat ? jahrMonat.split('-').map(Number) : [nurJahr || zustand.jahr];
    const name = OHNE_JAHR.includes(teil) ? teil : teil + (jahrMonat || jahr);
    if (!speicher.has(name)) {
      const benutzt = schluessel;
      const abruf = server('laden', { teil, jahr, monat });
      speicher.set(name, abruf);
      abruf.catch((f) => {
        if (speicher.get(name) === abruf) speicher.delete(name);
        if (f instanceof KeinZugriff && benutzt === schluessel) zeigeAnmeldung('Der gespeicherte Schlüssel gilt nicht mehr. Bitte gib den neuen ein.');
      });
    }
    return speicher.get(name);
  }

  // ---------- Navigation ----------
  const menueknopf = document.getElementById('menueknopf');
  const menue = document.getElementById('menue');
  const daneben = document.getElementById('daneben');
  const jahrliste = document.getElementById('jahre');
  function oeffneMenue(offen) {
    menue.hidden = daneben.hidden = !offen;
    menueknopf.setAttribute('aria-expanded', String(offen));
  }
  menueknopf.addEventListener('click', () => oeffneMenue(menue.hidden));
  daneben.addEventListener('click', () => oeffneMenue(false));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !menue.hidden) { oeffneMenue(false); menueknopf.focus(); }
  });
  document.getElementById('neu').addEventListener('click', () => { oeffneMenue(false); aktualisiere(); });
  const markiereJahr = () => jahrliste.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.value) === zustand.jahr)));
  function waehleJahr(jahr) {
    oeffneMenue(false);
    if (jahr === zustand.jahr) return;
    wechsleJahr(jahr);
    zeige();
  }
  function wechsleJahr(jahr) {
    setzeJahr(jahr);
    // Der Monat in der Übersicht folgt dem Jahr. Hat es noch nicht begonnen, bleibt er stehen.
    if (jahr === jahrVon(zustand.laufend)) zustand.monat = zustand.laufend;
    else if (jahr < jahrVon(zustand.laufend)) zustand.monat = `${jahr}-12`;
    if (jahr <= jahrVon(zustand.laufend)) zustand.produktMonat = jahr === jahrVon(zustand.laufend) ? vormonat(zustand.laufend) : `${jahr}-12`;
  }
  /** Der Monat davor, höchstens zurück bis zum Januar des ersten Jahres. */
  function vormonat(jahrMonat) {
    const [j, m] = jahrMonat.split('-').map(Number);
    if (m > 1) return `${j}-${String(m - 1).padStart(2, '0')}`;
    return j > zustand.jahre[0] ? `${j - 1}-12` : jahrMonat;
  }
  const jahrVon = (jahrMonat) => Number(jahrMonat.slice(0, 4));
  function setzeJahr(jahr) {
    zustand.jahr = jahr;
    zustand.filter = OHNE_FILTER;
    markiereJahr();
  }

  const tagesdatum = (d = new Date()) => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((z) => String(z).padStart(2, '0')).join('-');
  let geladenAm = tagesdatum();
  /** Alles neu abrufen. Hat inzwischen ein neuer Monat begonnen, springt eine Ansicht des laufenden Monats mit. */
  async function aktualisiere() {
    speicher.clear();
    geladenAm = tagesdatum();
    zeige();
    pruefeBelege();
    pruefeSteuer();
    const start = await server('start', {}).catch(() => null); // Einen Fehler zeigen schon die Ansichten.
    if (!start || !schluessel) return;
    const neueVorgaben = uebernimmVorgaben(start.vorgaben);
    if (start.monat !== zustand.laufend) uebernimm(start, zustand.monat === zustand.laufend);
    else if (!neueVorgaben || document.activeElement.tagName === 'INPUT') return; // Nicht mitten im Tippen neu zeichnen.
    zeige();
  }
  // Die App bleibt auf dem iPhone oft tagelang offen. Beim Zurückkehren an einem neuen Tag frisch laden.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !schluessel || !zustand.jahr) return;
    if (geladenAm !== tagesdatum()) {
      gesehen = Number(localStorage.getItem(GESEHEN));
      aktualisiere();
    } else if (Date.now() - belegeGeprueft > 60000) {
      for (const name of speicher.keys()) if (name.startsWith('buchungen')) speicher.delete(name); // Sonst passt die Liste nicht zum neuen Hinweis.
      pruefeBelege();
      pruefeSteuer();
    }
  });

  const navigation = document.getElementById('reiter');
  REITER.forEach((r) => navigation.append(el('button', { type: 'button', 'data-id': r.id, onclick: () => { zustand.reiter = r.id; if (r.deckblatt) zustand.seite[r.id] = r.deckblatt; zeige(); } },
    svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svg('path', { d: r.icon })), r.kurz)));

  // ---------- Fehlende Belege ----------
  const belegHinweis = el('div'); // Steht auf dem Deckblatt der Buchhaltung und wird unabhängig von ihm erneuert.
  let belegeGeprueft = 0;
  /** Prüft beim Start, beim Neuladen und bei der Rückkehr in die App. Setzt Hinweis und Ausrufezeichen. */
  function pruefeBelege() {
    belegeGeprueft = Date.now();
    speicher.delete('belege');
    const knopf = navigation.querySelector('[data-id="buchhaltung"]');
    hole('belege').then(({ buchungen, jahre }) => {
      const n = buchungen.length;
      knopf.classList.toggle('achtung', n > 0);
      if (n) knopf.setAttribute('aria-label', `Buchhaltung, ${n} ohne Beleg`);
      else knopf.removeAttribute('aria-label');
      belegHinweis.replaceChildren(...jahre.map((j) => [j, buchungen.filter((b) => b.jahr === j).length]).filter(([, anzahl]) => anzahl).map(([j, anzahl]) =>
        el('button', { class: 'belege', type: 'button', onclick: () => {
          if (j !== zustand.jahr) wechsleJahr(j);
          oeffneSeite('buchungen', { art: 'fehlt' });
        } }, el('span', {}, `${anzahl === 1 ? '1 Buchung' : `${anzahl} Buchungen`} ${j} ohne Beleg`))));
    }).catch(() => belegHinweis.replaceChildren(el('p', { class: 'leise' }, 'Fehlende Belege konnten gerade nicht geprüft werden.')));
  }

  /** Ausrufezeichen am Reiter Einstellungen, wenn eine Steuerfrist bald endet oder vorbei ist. Braucht Etsy nicht. */
  function pruefeSteuer() {
    speicher.delete('steuerfristen');
    hole('steuerfristen').then(markiereSteuer).catch(() => {}); // Den Fehler zeigt der Reiter selbst.
  }
  function markiereSteuer({ quartale }) {
    const knopf = navigation.querySelector('[data-id="einstellungen"]');
    const dringend = quartale.some((q) => q.dringend);
    knopf.classList.toggle('achtung', dringend);
    if (dringend) knopf.setAttribute('aria-label', 'Einstellungen, Umsatzsteuer fällig');
    else knopf.removeAttribute('aria-label');
  }

  /** Unterseite des gewählten Reiters öffnen, Buchungen ohne Angabe ungefiltert. */
  function oeffneSeite(seite, filter) {
    zustand.seite[zustand.reiter] = seite;
    zustand.filter = { ...OHNE_FILTER, ...filter };
    zeige();
  }
  function oeffneProdukt(name) {
    zustand.produkt = name;
    oeffneSeite('produkt');
  }
  const SEITENICON = {
    vergleich: 'M4 4v16M4 7h14M4 12h9M4 17h12',
    buchungen: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
    monate: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
    ausgaben: 'M4 6h15M4 12h10M4 18h6',
    deckungsbeitrag: 'M4 20V10M10 20V4M16 20v-7M21 20H3',
  };
  const wege = (reiter) => el('div', { class: 'wege' }, reiter.seiten.map(([id, name]) => el('button', { type: 'button', onclick: () => oeffneSeite(id) },
    svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svg('path', { d: SEITENICON[id] })), name)));
  /** Deckblatt der Buchhaltung: Kacheln zu den Unterseiten. Unterseite: Weg zurück und ihr Name. */
  function seitenkopf(reiter, teil) {
    if (teil === reiter.deckblatt) return reiter.id === 'buchhaltung' ? el('div', {}, wege(reiter), belegHinweis) : null; // Produktübersicht und Kalkulation setzen ihre Kachel selbst.
    const seite = reiter.seiten.find(([id]) => id === teil);
    return el('div', { class: 'seitenkopf' }, el('button', { type: 'button', onclick: () => oeffneSeite(reiter.deckblatt) }, `‹ ${reiter.titel}`),
      el('h2', {}, teil === 'produkt' ? zustand.produkt : reiter.id === 'buchhaltung' ? `${seite[1]} ${zustand.jahr}` : seite[1]));
  }

  async function zeige() {
    const nummer = ++auftrag;
    const reiter = REITER.find((r) => r.id === zustand.reiter);
    document.getElementById('titel').textContent = reiter.titel;
    navigation.querySelectorAll('button').forEach((b) => {
      if (b.dataset.id === reiter.id) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    window.scrollTo(0, 0);

    const teil = reiter.seiten ? zustand.seite[reiter.id] : reiter.id;
    const kopf = reiter.deckblatt ? seitenkopf(reiter, teil) : null;
    const setze = (...teile) => inhalt.replaceChildren(...[kopf, ...teile].filter(Boolean));

    setze(el('p', { class: 'leise' }, 'Wird geladen …'));
    try {
      const abruf = teil in ABRUF ? ABRUF[teil] : teil;
      const daten = abruf && await hole(abruf);
      if (nummer !== auftrag) return;
      setze(...ANSICHT[teil](daten));
    } catch (f) {
      if (nummer !== auftrag) return;
      setze(el('div', { class: 'karte fehler' }, el('p', {}, 'Die Daten konnten nicht geladen werden.'),
        el('p', { class: 'leise' }, f.message || String(f)), el('button', { class: 'knopf', type: 'button', onclick: zeige }, 'Erneut versuchen')));
    }
  }

  // ---------- Ansichten ----------
  const kachel = (name, wert, zusatz, farbe) => el('div', { class: 'kachel' + (zusatz || '') }, el('span', {}, name), el('b', { class: farbe }, wert));
  const vorzeichen = (z) => (z > 0 ? 'plus' : z < 0 ? 'minus' : null);
  const jahreshinweis = (d) => d.jahr !== zustand.jahr &&
    el('p', { class: 'hinweis' }, `Für ${zustand.jahr} gibt es dieses Blatt noch nicht. Du siehst die Werte von ${d.jahr}.`);

  const geld = (betrag, waehrung) => betrag.toLocaleString('de-DE', { style: 'currency', currency: waehrung });
  const MARKENHINWEIS = "The term 'Etsy' is a trademark of Etsy, Inc. This application uses the Etsy API but is not endorsed or certified by Etsy, Inc.";
  const markenhinweis = () => el('p', { class: 'leise', lang: 'en' }, MARKENHINWEIS);
  /** Etsy liefert Titel teils mit HTML-Zeichen wie &amp;quot;. Der Parser führt nichts aus. */
  const klartext = (t) => new DOMParser().parseFromString(t || '', 'text/html').documentElement.textContent;

  /** Karte für den Einrichtungsschritt, der noch fehlt, sonst null. */
  function etsyEinrichtung(d) {
    if (d.status === 'ok') return null;
    if (d.status === 'schluessel') {
      return el('div', { class: 'karte' }, el('p', {}, 'Etsy ist noch nicht eingerichtet.'),
        el('p', { class: 'leise' }, 'Trage zuerst Keystring und Shared Secret in den Skripteigenschaften ein. Danach oben rechts im Menü auf ↻ tippen. Die Schritte stehen in der Anleitung.'));
    }
    if (d.status === 'google') {
      return el('div', { class: 'karte' }, el('p', {}, 'Für Etsy fehlt noch eine Berechtigung bei Google.'),
        el('p', { class: 'leise' }, 'Setze bei Google das Häkchen für die Verbindung zu einem externen Dienst und bestätige. Danach oben rechts im Menü auf ↻ tippen.'),
        el('a', { class: 'knopf', href: d.link, target: '_blank', rel: 'noopener noreferrer' }, 'Bei Google freigeben'));
    }
    return el('div', { class: 'karte' }, el('p', {}, 'Verbinde die App mit deinem Etsy-Shop, am besten am PC. Sie darf nur lesen. Danach oben rechts im Menü auf ↻ tippen.'),
      el('a', { class: 'knopf', href: d.link, target: '_blank', rel: 'noopener noreferrer' }, 'Mit Etsy verbinden'));
  }

  const monatsname = (jahrMonat) => {
    const [jahr, monat] = jahrMonat.split('-').map(Number);
    return new Date(jahr, monat - 1, 1).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
  };

  /** Wischbare Leiste. eintraege: { wert, text, klein, name }. zentriere wirkt erst, wenn sie sichtbar in der Seite steht. */
  function monatsleiste(eintraege, waehle) {
    const leiste = el('div', { class: 'leiste', role: 'group', 'aria-label': 'Monat wählen' }, eintraege.map((x) =>
      el('button', { type: 'button', 'data-monat': x.wert, 'aria-label': x.name, onclick: () => waehle(x.wert) }, x.text, el('small', {}, x.klein))));
    return {
      leiste,
      markiere: (wert) => leiste.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.monat === wert))),
      zentriere: () => {
        const aktiv = leiste.querySelector('[aria-pressed="true"]');
        leiste.scrollLeft = aktiv.offsetLeft - (leiste.clientWidth - aktiv.offsetWidth) / 2;
      },
    };
  }

  /** Überschrift (titel) und Monat mit Pfeilen. Tippen auf den Monat blendet darunter die Monatsleiste ein. */
  function monatszeile(wechsle, titel = 'Etsy im', start = zustand.monat) {
    const alle = [];
    for (let [j, m] = zustand.laufend.split('-').map(Number); j >= zustand.jahre[0]; m === 1 ? (j--, m = 12) : m--) alle.unshift(`${j}-${String(m).padStart(2, '0')}`);
    let gewaehlt;
    const name = el('span');
    const knopf = el('button', { class: 'monat', type: 'button', 'aria-expanded': 'false', onclick: () => oeffne(leiste.hidden) }, name);
    const { leiste, markiere, zentriere } = monatsleiste(alle.map((x) => ({ wert: x, text: MONATE[Number(x.slice(5)) - 1].slice(0, 3), klein: x.slice(0, 4), name: monatsname(x) })),
      (x) => { oeffne(false); if (x !== gewaehlt) waehle(x); });
    leiste.hidden = true;
    const schicht = el('div', { class: 'schicht', hidden: true, onclick: () => oeffne(false) }); // Fängt das Tippen daneben ab.
    const oeffne = (offen) => {
      leiste.hidden = schicht.hidden = !offen;
      knopf.setAttribute('aria-expanded', String(offen));
      if (offen) zentriere();
    };
    const pfeil = (richtung, text, pfad) => el('button', { type: 'button', 'aria-label': text, onclick: () => waehle(alle[alle.indexOf(gewaehlt) + richtung]) },
      svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svg('path', { d: pfad })));
    const frueher = pfeil(-1, 'Vorheriger Monat', 'M15 5l-7 7 7 7');
    const spaeter = pfeil(1, 'Nächster Monat', 'M9 5l7 7-7 7');
    const setze = (x) => {
      gewaehlt = x;
      name.textContent = monatsname(x);
      markiere(x);
      frueher.disabled = x === alle[0];
      spaeter.disabled = x === alle[alle.length - 1];
      if (!leiste.hidden) zentriere();
    };
    const waehle = (x) => { setze(x); wechsle(x); };
    setze(start);
    return el('div', { class: 'monatswahl', onkeydown: (e) => { if (e.key === 'Escape' && !leiste.hidden) { oeffne(false); knopf.focus(); } } },
      schicht, el('div', { class: 'monatszeile' }, el('h2', {}, titel), knopf, frueher, spaeter), leiste);
  }

  /** Bestellungen, Versand und Gewinn des gewählten Monats. Die Abrufe laufen unabhängig, der Versand gilt immer für heute. */
  function monatsBlock() {
    const block = el('div');
    let stand;
    let aufgeklappt = false;
    const zeichne = () => {
      const details = block.querySelector('details');
      if (details) aufgeklappt = details.open;
      block.replaceChildren(...monatsansicht(stand, aufgeklappt).filter(Boolean));
    };
    const lade = () => {
      const meiner = stand = {}; // Antworten zu einem früher gewählten Monat landen im alten Stand.
      const hier = (name, abruf) => abruf.then((d) => { meiner[name] = d; }, (f) => { meiner[name] = { fehler: f.message || String(f) }; })
        .then(() => { if (meiner === stand) zeichne(); });
      zeichne();
      hier('gewinn', hole('gewinn', zustand.monat));
      hier('etsy', hole('monatswerte', zustand.monat));
      hier('versand', hole('versand'));
    };
    lade();
    return { block, lade };
  }

  const wertfeld = (name, wert) => el('div', {}, el('span', {}, name), el('b', {}, wert));
  const fehlerkarte = (text, f) => el('div', { class: 'karte fehler' }, el('p', {}, text), el('p', { class: 'leise' }, f.message || String(f)));

  /** Die Teile von stand fehlen beim Laden, haben "fehler" oder die Daten samt status. */
  function monatsansicht({ gewinn, etsy, versand }, aufgeklappt) {
    const einrichtung = [etsy, gewinn, versand].filter((d) => d && !d.fehler).map(etsyEinrichtung).find(Boolean);
    if (einrichtung) return [einrichtung];
    const da = (d) => (d && !d.fehler ? d : null);
    const g = da(gewinn), e = da(etsy), v = da(versand);
    const oder = (quelle, wert) => (da(quelle) ? wert(quelle) : quelle ? '–' : '…');
    const wenn = (d, text) => d && d.fehler && fehlerkarte(text, d.fehler);
    const name = monatsname(zustand.monat);
    const laufend = zustand.monat === zustand.laufend;
    const titel = laufend ? `Gewinn diesen Monat (vorläufig) · ${name}` : `Gewinn im ${name}${g ? (g.abgeschlossen ? ' (laut Buchhaltung)' : ' (vorläufig)') : ''}`;
    const abweichung = g && g.abgeschlossen && e && Math.abs(e.einnahmen.reduce((s, x) => s + x.betrag, 0) - g.einnahmen) >= 0.005;
    return [
      el('div', { class: 'werte wichtig' },
        wertfeld('Bestellungen', oder(etsy, (d) => ganz(d.bestellungen))),
        wertfeld(`Offene Bestellungen (${laufend ? '' : 'Stand heute, '}noch nicht versendet)`, oder(versand, (d) => ganz(d.offen.length)))),
      wenn(etsy, 'Bestellungen und Einnahmen konnten nicht geladen werden.'),
      wenn(versand, 'Die offenen Bestellungen konnten nicht geladen werden.'),
      v && versandKarte(v.offen),
      el('div', { class: 'haupt' },
        el('div', { class: 'spitze' }, el('span', {}, titel), el('b', {}, oder(gewinn, (d) => euro(d.gewinn)))),
        g && gewinnDetails(g, aufgeklappt)),
      g && !laufend && !g.abgeschlossen && el('p', { class: 'hinweis' }, 'Dieser Monat ist in der Buchhaltung noch nicht vollständig gebucht. Der Gewinn ist deshalb vorläufig gerechnet.'),
      g && g.umsatzsteuer > 0 && el('p', { class: 'hinweis' }, `Nicht abgezogen: 19 % Umsatzsteuer auf Etsy-Gebühren und Ads, geschätzt ${euro(g.umsatzsteuer)} (§13b).`),
      g && g.unbekannt.length > 0 && el('p', { class: 'hinweis' }, `Nicht berücksichtigt, unbekannte Etsy-Buchungsart: ${g.unbekannt.join(', ')}.`),
      wenn(gewinn, 'Der Monatsgewinn konnte nicht berechnet werden.'),
      el('div', { class: 'werte' },
        wertfeld('Einnahmen', oder(etsy, (d) => (d.einnahmen.length ? d.einnahmen.map((x) => geld(x.betrag, x.waehrung)).join(' + ') : euro(0)))),
        wertfeld('Etsy-Ads-Kosten', oder(gewinn, (d) => euro(d.ads)))),
      el('p', { class: 'leise' }, 'Einnahmen mit Versand, abzüglich Erstattungen, vor Etsy-Gebühren.',
        g && g.ads > 0 && g.einnahmen > 0 && ` Ads: ${prozent(g.ads, g.einnahmen)} vom gesamten Umsatz, ${euro(g.einnahmen / g.ads)} Umsatz je 1 €.`),
      g && g.ausBuchhaltung && el('p', { class: 'hinweis' }, 'Ads-Kosten laut Buchhaltung, evtl. unvollständig.'),
      abweichung && el('p', { class: 'leise' }, `In der Buchhaltung stehen für diesen Monat ${euro(g.einnahmen)} Einnahmen. Unterschiede entstehen zum Beispiel durch spätere Erstattungen.`),
    ];
  }

  const datum = (tag) => tag.split('-').reverse().join('.');
  const tageBis = (tag) => Math.round((Date.parse(tag) - Date.parse(tagesdatum())) / 864e5);
  const balken = (anteil, farbe) => el('div', { class: 'balken', 'aria-hidden': 'true' }, anteil > 0 && el('i', { style: `width:${Math.min(100, Math.max(0, anteil * 100))}%;background:${farbe}` }));

  /** Offene Bestellungen mit spätestem Versanddatum, dringendste zuerst. */
  function versandKarte(offen) {
    if (!offen.length) return el('div', { class: 'karte versand' }, el('h3', {}, 'Versand fällig'), el('p', { class: 'leise' }, 'Alles versendet, keine offene Bestellung.'));
    const frist = (tag) => {
      if (!tag) return ['ohne Datum', ''];
      const t = tageBis(tag);
      if (t < 0) return [`überfällig seit ${-t === 1 ? 'gestern' : `${-t} Tagen`}`, 'rot'];
      return [t === 0 ? 'heute' : t === 1 ? 'morgen' : `in ${t} Tagen`, t < 2 ? 'bald' : ''];
    };
    return el('div', { class: 'karte versand' }, el('h3', {}, 'Versand fällig'),
      el('ul', {}, offen.map((b) => {
        const [text, art] = frist(b.faellig);
        return el('li', { class: art }, el('div', {}, b.artikel.map((a) => el('div', {}, el('b', {}, `${ganz(a.anzahl)} × `), klartext(a.titel)))),
          el('div', { class: 'frist' }, b.faellig ? datum(b.faellig) : '–', el('small', {}, text)));
      })),
      el('p', { class: 'leise' }, 'Spätestes Versanddatum laut Etsy, Stand heute.'));
  }

  /** Zusammensetzung des Monatsgewinns, aufklappbar. */
  function gewinnDetails(d, offen) {
    const ab = (z) => euro(z ? -z : 0);
    const quelle = d.ausBuchhaltung && 'laut Buchhaltung, evtl. unvollständig';
    return el('details', { open: offen },
      el('summary', {}, `So setzt sich der Gewinn zusammen${d.ausBuchhaltung ? ' (evtl. unvollständig)' : ''}`),
      werteliste([
        ['Etsy-Einnahmen', euro(d.einnahmen)],
        ...(d.aeltereErstattungen ? [['Erstattungen zu älteren Bestellungen', ab(d.aeltereErstattungen)]] : []),
        ['Etsy-Gebühren', ab(d.gebuehren), quelle],
        ['Etsy Ads', ab(d.ads), quelle],
        ...d.uebrige.map((p) => [p.name, ab(p.betrag)]),
        ['Anschaffungen', ab(d.anschaffungen)],
      ]));
  }

  const WERTE = [['bestellungen', 'Bestellungen', ganz], ['einnahmen', 'Einnahmen', euro], ['gewinn', 'Gewinn', euro]];
  let vergleichswert = 'bestellungen';

  /** Gewählter Monat gegen den Vormonat und die letzten 6 Monate. Ein Abruf je Jahr, der Rest der Seite wartet nicht darauf. */
  function vergleichBlock() {
    const block = el('div');
    const kopf = () => el('h2', {}, 'Vergleich zum Vormonat');
    const lade = () => {
      const monat = zustand.monat;
      block.replaceChildren(kopf(), el('p', { class: 'leise' }, 'Vergleich wird geladen …'));
      hole('verlauf', null, jahrVon(monat)).then((d) => {
        if (monat !== zustand.monat) return;
        if (d.status !== 'ok') return block.replaceChildren(); // Den fehlenden Schritt nennt schon der Bereich oben.
        const i = d.monate.findIndex((m) => m.monat === monat);
        block.replaceChildren(kopf(), ...vergleich(d.monate[i], d.monate[i - 1], d.monate.slice(Math.max(0, i - 5), i + 1)).filter(Boolean));
      }).catch((f) => { if (monat === zustand.monat) block.replaceChildren(kopf(), fehlerkarte('Der Vergleich konnte nicht geladen werden.', f)); });
    };
    lade();
    return { block, lade };
  }

  function vergleich(jetzt, vorher, monate) {
    const vormonat = vorher && monatsname(vorher.monat);
    const zeile = ([id, name, zeige]) => {
      const a = jetzt[id];
      const b = vorher ? vorher[id] : null;
      const d = a === null || b === null ? null : Math.round((a - b) * 100) / 100;
      const [pfeil, art] = d === null ? ['–', ''] : d > 0 ? ['▲', 'plus'] : d < 0 ? ['▼', 'minus'] : ['=', ''];
      return el('li', {}, el('div', {}, name, el('small', {}, b === null ? 'kein Vormonat mit Daten' : `${vormonat}: ${zeige(b)}`)), el('b', {}, a === null ? 'keine Daten' : zeige(a)),
        el('span', { class: 'unterschied ' + art, 'aria-label': d === null ? 'kein Vergleich' : `${d > 0 ? 'mehr' : d < 0 ? 'weniger' : 'gleich'} ${zeige(Math.abs(d))}` }, pfeil, d ? ` ${zeige(Math.abs(d))}` : ''));
    };
    const bild = el('div');
    const schalter = el('div', { class: 'schalter', role: 'group', 'aria-label': 'Wert im Diagramm' });
    const zeichne = () => {
      const [id, name, zeige] = WERTE.find((w) => w[0] === vergleichswert);
      schalter.replaceChildren(...WERTE.map((w) => el('button', { type: 'button', 'aria-pressed': String(w[0] === id), onclick: () => { vergleichswert = w[0]; zeichne(); } }, w[1])));
      bild.replaceChildren(diagramm(monate.map((m) => ({ ...m, name: monatsname(m.monat) })), [{ id, name, farbe: 'var(--text)' }], null, (n) => n.slice(0, 3), {
        ganzzahl: id === 'bestellungen',
        farbe: (m) => (m.laufend ? 'var(--unfertig)' : 'var(--text)'),
        text: (m) => (m[id] === null ? 'keine Daten' : zeige(m[id]) + (m.laufend ? ' (noch nicht vollständig)' : '')),
        titel: `${name}, letzte ${monate.length === 1 ? 'Monat' : `${monate.length} Monate`}`,
      }));
    };
    zeichne();
    return [
      jetzt.laufend && el('p', { class: 'hinweis' }, `${monatsname(jetzt.monat)} ist noch nicht vollständig.`),
      el('div', { class: 'karte vergleich' }, el('ul', {}, WERTE.map(zeile))),
      schalter, bild,
      jetzt.laufend && el('p', { class: 'leise' }, 'Der hellere Balken ist der laufende, noch nicht vollständige Monat.'),
    ];
  }

  // Zeitpunkt der neuesten Bewertung, die beim vorigen Öffnen schon da war. Nur auf diesem Gerät gespeichert.
  const GESEHEN = 'mstdruck_bewertung_gesehen';
  let gesehen = Number(localStorage.getItem(GESEHEN));

  function bewertungsBlock() {
    const block = el('div', {}, el('h2', {}, 'Bewertungen'), el('p', { class: 'leise' }, 'Bewertungen werden geladen …'));
    hole('bewertungen').then((d) => {
      if (d.status !== 'ok') return block.replaceChildren();
      const sterne = (n) => el('span', { class: 'sterne', role: 'img', 'aria-label': `${n} von 5 Sternen` }, '★'.repeat(n), el('i', {}, '★'.repeat(5 - n)));
      block.replaceChildren(el('h2', {}, 'Bewertungen'), el('div', { class: 'karte bewertungen' },
        el('div', { class: 'schnitt' }, el('b', {}, d.schnitt === null ? '–' : d.schnitt.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 2 })),
          el('span', {}, d.schnitt === null ? null : sterne(Math.round(d.schnitt)), el('small', {}, `${d.anzahl === 1 ? '1 Bewertung' : `${ganz(d.anzahl)} Bewertungen`} im letzten Jahr, laut Etsy`))),
        d.neueste.length ? el('ul', {}, d.neueste.map((b) => el('li', {},
          el('div', { class: 'zeile' }, sterne(b.sterne), el('small', {}, datum(b.datum)), gesehen > 0 && b.zeit > gesehen && el('span', { class: 'neu' }, 'Neu')),
          b.text ? el('p', {}, klartext(b.text)) : el('p', { class: 'leise' }, 'Ohne Text'),
          b.artikel && el('small', {}, klartext(b.artikel))))) : el('p', { class: 'leise' }, 'Noch keine Bewertungen.')));
      if (d.neueste.length) localStorage.setItem(GESEHEN, d.neueste[0].zeit);
    }).catch((f) => block.replaceChildren(el('h2', {}, 'Bewertungen'), fehlerkarte('Die Bewertungen konnten nicht geladen werden.', f)));
    return block;
  }

  /** Neue Aufrufe je aktivem Artikel seit dem letzten Tag, den die App gespeichert hat. Lädt für sich, ohne Bilder. */
  function aufrufeBlock(woanders = 'Die Gesamtaufrufe stehen im Reiter "Produkte".') {
    const block = el('div', {}, el('p', { class: 'leise' }, 'Artikelaufrufe werden geladen …'));
    hole('artikelaufrufe').then((d) => {
      if (d.status !== 'ok') return block.replaceChildren(); // Den fehlenden Schritt nennt schon der Etsy-Bereich.
      const kopf = (name, wert) => el('div', { class: 'summe' }, el('span', {}, name), el('b', {}, wert));
      if (!d.seit) {
        return block.replaceChildren(el('div', { class: 'karte aufrufe' }, kopf('Artikelaufrufe heute', '–'),
          el('p', { class: 'leise' }, `Der Stand von heute ist jetzt gespeichert. Ab morgen siehst du hier die neuen Aufrufe je Artikel. ${woanders || ''}`)));
      }
      const gestern = new Date();
      gestern.setDate(gestern.getDate() - 1);
      const seit = d.seit.split('-').reverse().join('.');
      const plus = (z) => (z === null ? '–' : z > 0 ? '+' + ganz(z) : '0');
      const liste = d.artikel.map((a) => ({ titel: klartext(a.titel), neu: a.neu })).sort((a, b) => (b.neu ?? -1) - (a.neu ?? -1));
      const bekannt = liste.filter((a) => a.neu !== null);
      block.replaceChildren(el('div', { class: 'karte aufrufe' },
        kopf(d.seit === tagesdatum(gestern) ? 'Artikelaufrufe heute' : `Neue Artikelaufrufe seit ${seit}`, plus(bekannt.length ? bekannt.reduce((s, a) => s + a.neu, 0) : null)),
        liste.length ? el('ul', {}, liste.map((a) => el('li', {}, el('span', { title: a.titel }, a.titel), el('b', {}, plus(a.neu))))) : el('p', { class: 'leise' }, 'Keine aktiven Artikel.'),
        el('p', { class: 'leise' }, `Neu gegenüber dem Stand vom ${seit}. Etsy zählt nur einmal täglich, nicht live. Aufrufe laut Etsy je Artikel, nicht die Besuche des Shops. ${woanders || ''}`)));
    }).catch((f) => block.replaceChildren(el('div', { class: 'karte fehler' }, el('p', {}, 'Die Artikelaufrufe konnten nicht geladen werden.'), el('p', { class: 'leise' }, f.message || String(f)))));
    return block;
  }

  // ---------- Einstellungen ----------
  const quartalsname = (q) => `${q.quartal}. Quartal ${q.jahr}`;
  /** Wie weit ein Quartal ist: [Text, Klasse]. */
  function quartalsstand(q) {
    if (q.laufend) return ['Läuft noch, Stand heute', ''];
    if (q.gemeldet) return [`Gemeldet und bezahlt am ${datum(q.gemeldet)}`, 'plus'];
    if (q.tage < 0) return ['Frist vorbei', 'minus'];
    return [q.tage === 0 ? 'Frist endet heute' : q.tage === 1 ? 'Frist endet morgen' : `Noch ${q.tage} Tage bis zur Frist`, q.dringend ? 'minus' : ''];
  }
  /** Beträge eines Quartals mit den Monaten zum Vergleich mit den Etsy-Abrechnungen. */
  const quartalsbetraege = (w) => [
    werteliste([...w.monate.map((m) => [monatsname(m.monat), euro(m.netto)]), ['Etsy-Gebühren und Ads netto', euro(w.netto)], ['19 % Umsatzsteuer', el('b', {}, euro(w.steuer))]]),
    w.gutschrift !== 0 && el('p', { class: 'leise' }, `Abgezogen sind ${euro(w.gutschrift)} Gutschrift von Etsy (Share & Save). Auf der Etsy-Rechnung steht der Betrag ohne diesen Abzug.`),
    w.mitSteuer && el('p', { class: 'hinweis' }, 'Etsy hat in diesem Quartal selbst Umsatzsteuer gebucht. Bitte prüfe die Etsy-Rechnungen.'),
    w.unbekannt.length > 0 && el('p', { class: 'hinweis' }, `Nicht berücksichtigt, unbekannte Etsy-Buchungsart: ${w.unbekannt.join(', ')}.`),
  ];

  /** Fristen und Schalter kommen ohne Etsy aus, die Beträge laden getrennt. */
  function steuerBlock() {
    const block = el('div');
    let fristen = null, werte = null, meldung = '';
    const zeichne = () => {
      const kopf = el('h2', {}, 'Umsatzsteuer auf Etsy-Gebühren');
      if (!fristen) return block.replaceChildren(kopf, el('p', { class: 'leise' }, 'Wird geladen …'));
      if (fristen.fehler) return block.replaceChildren(kopf, fehlerkarte('Die Steuerfristen konnten nicht geladen werden.', fristen.fehler));
      block.replaceChildren(...[kopf,
        werte && werte.fehler && fehlerkarte('Die Beträge konnten nicht berechnet werden, weil Etsy nicht geantwortet hat.', werte.fehler),
        ...fristen.quartale.map((q) => {
          const [text, farbe] = quartalsstand(q);
          const w = werte && !werte.fehler && werte.werte.find((x) => x.id === q.id);
          return el('div', { class: 'karte quartal' }, el('h3', {}, quartalsname(q)), el('p', { class: 'stand ' + farbe }, text),
            w ? quartalsbetraege(w) : el('p', { class: 'leise' }, werte ? 'Betrag gerade nicht bekannt.' : 'Betrag wird geladen …'),
            werteliste([['Frist', datum(q.frist)]]),
            !q.laufend && el('label', { class: 'haken' }, el('input', { type: 'checkbox', checked: Boolean(q.gemeldet), onchange: (e) => hake(q, e.target) }), 'Gemeldet und bezahlt'));
        }),
        el('p', { class: 'leise', role: 'status' }, meldung),
        el('p', { class: 'leise' }, 'Reverse Charge, § 13b UStG, ohne Vorsteuerabzug. Rechenhilfe aus den Etsy-Daten, keine Steuerberatung.')].filter(Boolean));
    };
    async function hake(q, feld) {
      feld.disabled = true;
      try {
        fristen = await server('steuerGemeldet', { quartal: q.id, gemeldet: feld.checked });
        speicher.set('steuerfristen', Promise.resolve(fristen));
        for (const name of speicher.keys()) if (name.startsWith('umsatzsteuer')) speicher.delete(name);
        markiereSteuer(fristen);
        meldung = '';
      } catch (f) {
        meldung = `Nicht gespeichert: ${f.message}`;
      }
      zeichne(); // Setzt den Haken nach einem Fehler auch wieder zurück.
    }
    zeichne();
    hole('steuerfristen').then((d) => { fristen = d; }, (f) => { fristen = { fehler: f }; }).then(zeichne);
    hole('steuerwerte').then((d) => { werte = d.status === 'ok' ? d : { fehler: 'Etsy ist nicht verbunden, siehe unten bei "Verbindung".' }; }, (f) => { werte = { fehler: f }; }).then(zeichne);
    return block;
  }

  function verbindungsBlock() {
    const block = el('div');
    const setze = (...teile) => block.replaceChildren(el('h2', {}, 'Verbindung'), ...teile.filter(Boolean));
    setze(el('p', { class: 'leise' }, 'Wird geprüft …'));
    hole('verbindung').then(({ etsy, lauf, buchhaltung }) => {
      const wert = (gut, text) => el('span', { class: gut ? 'plus' : 'minus' }, text);
      const alt = lauf !== null && Date.now() - lauf > 36 * 36e5;
      const zeit = lauf !== null && new Date(lauf).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
      setze(el('div', { class: 'karte' }, werteliste([
        ['Etsy verbunden', wert(etsy.status === 'ok', etsy.status === 'ok' ? 'ja' : etsy.status === 'fehler' ? 'nein, Fehler' : 'nein')],
        ['Letzter täglicher Lauf', lauf === null ? 'noch keiner gemerkt' : wert(!alt, zeit)],
        [`Buchhaltung ${buchhaltung.jahr}`, wert(buchhaltung.status === 'ok', buchhaltung.status === 'ok' ? 'erreichbar' : buchhaltung.status === 'fehlt' ? 'nicht hinterlegt' : 'nicht erreichbar')],
      ])),
      etsy.status === 'fehler' ? fehlerkarte('Etsy hat nicht richtig geantwortet.', etsy.text) : etsyEinrichtung(etsy),
      alt && el('p', { class: 'hinweis' }, 'Der letzte tägliche Lauf ist älter als 36 Stunden. Bitte prüfe den Trigger bei Google (siehe Anleitung, "Produkte").'),
      buchhaltung.status === 'fehlt' && el('p', { class: 'hinweis' }, `Für ${buchhaltung.jahr} ist in der App keine Buchhaltung hinterlegt. Sag Claude Bescheid und nenne die neue Tabelle.`),
      buchhaltung.status === 'fehler' && fehlerkarte(`Die Buchhaltung ${buchhaltung.jahr} ist nicht erreichbar.`, buchhaltung.text));
    }).catch((f) => setze(fehlerkarte('Die Verbindung konnte nicht geprüft werden.', f)));
    return block;
  }

  /** Die Adressen der Tabellen kommen von der Schnittstelle, weil diese Datei öffentlich ist. */
  function zugriffBlock() {
    const link = (name, adresse) => el('a', { class: 'knopf hell', href: adresse, target: '_blank', rel: 'noopener noreferrer' }, name);
    const liste = el('div', { class: 'zugriffe' });
    const meldung = el('p', { class: 'leise' }, 'Tabellen werden geladen …');
    const setze = (...tabellen) => liste.replaceChildren(link('Etsy Shop-Manager', 'https://www.etsy.com/your/shops/me/dashboard'), ...tabellen, link('ELSTER', 'https://www.elster.de/eportal/'));
    setze();
    hole('adressen').then((d) => {
      setze(...(d.buchhaltung ? [link(`Buchhaltung ${d.jahr}`, d.buchhaltung)] : []), link('MSTDruck Produktübersicht', d.produktuebersicht));
      meldung.textContent = d.buchhaltung ? '' : `Für ${d.jahr} ist keine Buchhaltung hinterlegt.`;
    }).catch((f) => { meldung.textContent = `Die Links zu den Tabellen konnten nicht geladen werden: ${f.message}`; });
    return el('div', {}, el('h2', {}, 'Schnellzugriffe'), liste, meldung);
  }

  /** Gelten auf jedem Gerät. */
  function vorgabenBlock() {
    const v = zustand.vorgaben;
    const meldung = el('p', { class: 'leise', role: 'status' });
    const eingabe = (wert, attribute) => el('input', { type: 'text', autocomplete: 'off', value: alsText(wert), ...attribute, oninput: (e) => e.target.setAttribute('aria-invalid', String(Number.isNaN(zahl(e.target.value)))) });
    const satz = eingabe(v.stundensatz, { inputmode: 'decimal', placeholder: 'darf leer sein' });
    const knapp = eingabe(v.bestandKnapp, { inputmode: 'numeric' });
    const ablauf = eingabe(v.ablaufTage, { inputmode: 'numeric' });
    const feld = (text, e) => el('label', { class: 'feld' }, el('span', {}, text), e);
    const knopf = el('button', { class: 'knopf', type: 'submit' }, 'Speichern');
    return el('div', {}, el('h2', {}, 'Meine Vorgaben'), el('form', { class: 'karte vorgaben', onsubmit: async (e) => {
      e.preventDefault();
      const werte = { stundensatz: zahl(satz.value), bestandKnapp: zahl(knapp.value), ablaufTage: zahl(ablauf.value) };
      if (Object.values(werte).some(Number.isNaN)) { meldung.textContent = 'Nicht gespeichert: Eine Zahl ist nicht lesbar. Bitte prüfe die Felder mit rotem Rand.'; return; }
      knopf.disabled = true;
      meldung.textContent = 'Wird gespeichert …';
      try {
        uebernimmVorgaben(await server('vorgabenSpeichern', { eingabe: werte }));
        speicher.delete('angebote'); // Den knappen Bestand bestimmt die Schnittstelle.
        meldung.textContent = 'Gespeichert, gilt auf allen Geräten.';
      } catch (f) {
        meldung.textContent = `Nicht gespeichert: ${f.message}`;
      }
      knopf.disabled = false;
    } },
    feld('Stundensatz für neue Kalkulationen (€)', satz), feld('Bestand knapp ab (Stück)', knapp), feld('Warnen, wenn ein Angebot in so vielen Tagen abläuft', ablauf), knopf, meldung,
    el('p', { class: 'leise' }, 'Gespeicherte Kalkulationen behalten ihren Stundensatz.')));
  }

  /** Übernimmt die Vorgaben der Schnittstelle. Liefert, ob sich etwas geändert hat. */
  function uebernimmVorgaben(v) {
    if (!v) return false;
    const { stundensatzOffen, ...werte } = v;
    const anders = JSON.stringify(werte) !== JSON.stringify(zustand.vorgaben);
    zustand.vorgaben = werte;
    if (unberuehrt) rechnung.satz = alsText(werte.stundensatz);
    if (stundensatzOffen) uebertrageStundensatz();
    return anders;
  }
  /** Einmalig: Bis Dezember 2026 merkte sich jedes Gerät den Stundensatz selbst. */
  function uebertrageStundensatz() {
    const alt = zahl(localStorage.getItem(STUNDENSATZ) || '');
    if (alt === null || Number.isNaN(alt)) return;
    zustand.vorgaben.stundensatz = alt;
    if (unberuehrt) rechnung.satz = alsText(alt);
    server('vorgabenSpeichern', { eingabe: { stundensatz: alt }, nurOffene: true }).then((v) => {
      localStorage.removeItem(STUNDENSATZ);
      uebernimmVorgaben({ ...v, stundensatzOffen: false });
    }).catch(() => {}); // Der alte Wert bleibt auf dem Gerät, beim nächsten Start kommt ein neuer Versuch.
  }

  /** Karte auf dem Deckblatt der Buchhaltung. Bewusst nicht in Ausgaben oder Gewinn eingerechnet. */
  function umsatzsteuerKarte(jahr) {
    return ladeblock('umsatzsteuer', (d) => {
      const einrichtung = etsyEinrichtung(d);
      if (einrichtung) return [einrichtung];
      const offen = d.quartale.filter((q) => !q.gemeldet);
      const summe = (liste) => liste.reduce((s, q) => s + Math.round(q.steuer * 100), 0) / 100;
      return [el('div', { class: 'karte quartal' },
        werteliste([
          [`Angefallen ${jahr}`, el('b', {}, d.quartale.length ? euro(summe(d.quartale)) : 'noch nichts'), '19 % auf Etsy-Gebühren und Ads netto'],
          ['Als Betriebsausgabe gebucht', euro(d.gebucht), 'Buchungen mit "§13b" in der Beschreibung'],
          ['Noch offen', offen.length ? euro(summe(offen)) : 'nichts', offen.map((q) => quartalsname(q) + (q.laufend ? ' (läuft noch)' : q.tage < 0 ? ' (Frist vorbei)' : '')).join(', ')],
        ]),
        d.quartale.map((q) => klappe(`${quartalsname(q)}: ${euro(q.steuer)}`, el('p', { class: 'stand ' + quartalsstand(q)[1] }, quartalsstand(q)[0]), ...quartalsbetraege(q))),
        el('p', { class: 'leise' }, 'Kein Vorsteuerabzug: Die 19 % sind in voller Höhe Kosten. Betriebsausgabe im Jahr der Zahlung.'),
        el('p', { class: 'leise' }, 'Hier nur zur Übersicht, nicht zu Ausgaben oder Gewinn addiert. Gebuchte Beträge stecken dort schon drin.'),
        el('p', { class: 'leise' }, 'Rechenhilfe aus den Etsy-Daten, keine Steuerberatung. Abhaken im Reiter "Einstellungen".'))];
    });
  }

  /** Schlüssel nur auf diesem Gerät löschen. Zweiter Tipp bestätigt. */
  function geraeteBlock() {
    let sicher = false;
    const knopf = el('button', { class: 'knopf', type: 'button', onclick: () => {
      if (!sicher) { sicher = true; knopf.textContent = 'Wirklich löschen?'; return; }
      localStorage.removeItem(ABLAGE);
      zeigeAnmeldung('Der Schlüssel wurde von diesem Gerät gelöscht.');
    } }, 'Schlüssel auf diesem Gerät löschen');
    return el('div', {}, el('h2', {}, 'Dieses Gerät'), el('div', { class: 'karte' },
      el('p', { class: 'leise' }, 'Der Schlüssel ist nur auf diesem Gerät gespeichert. Nach dem Löschen musst du ihn neu eingeben.'), knopf));
  }

  const ANSICHT = {
    produkte(d) {
      const einrichtung = etsyEinrichtung(d);
      if (einrichtung) return [einrichtung, markenhinweis()];
      return [warnBlock(), aufrufeBlock(null), ...zeitraumBloecke(d.artikel), markenhinweis()];
    },

    uebersicht() {
      const monat = monatsBlock();
      const vergleich = vergleichBlock();
      const zeile = monatszeile((jahrMonat) => {
        zustand.monat = jahrMonat;
        if (jahrVon(jahrMonat) !== zustand.jahr) setzeJahr(jahrVon(jahrMonat));
        monat.lade();
        vergleich.lade();
      });
      return [zeile, monat.block, vergleich.block, bewertungsBlock(), aufrufeBlock(), markenhinweis()];
    },

    einstellungen: () => [steuerBlock(), verbindungsBlock(), zugriffBlock(), vorgabenBlock(), geraeteBlock()],

    gesamtjahr(d) {
      return [
        el('h2', {}, `Buchhaltung ${d.jahr}`),
        el('div', { class: 'kacheln bilanz' },
          kachel(`${d.gewinn < 0 ? 'Verlust' : 'Gewinn'} ${d.jahr} laut Buchhaltung`, euro(d.gewinn), ' gross', vorzeichen(d.gewinn)),
          kachel('Einnahmen', euro(d.einnahmen)), kachel('Ausgaben', euro(d.ausgaben)),
          kachel('Bestellungen', ganz(d.bestellungen)),
          kachel('Ø je Bestellung', d.bestellungen ? euro(d.einnahmen / d.bestellungen) : '–'),
          kachel('Etsy Ads', euro(d.ads)), kachel('Ads-Anteil am Umsatz', prozent(d.ads, d.einnahmen))),
        d.bestellungen === null && el('p', { class: 'hinweis' }, `Die Produktübersicht enthält noch keine Bestellungen für ${d.jahr}.`),
        el('h2', {}, 'Verlauf nach Monat'),
        monatsdiagramm(d.monate, [REIHE.einnahmen, REIHE.ausgaben], REIHE.gewinn),
        el('h2', {}, 'Umsatzsteuer auf Etsy-Gebühren (§ 13b)'), umsatzsteuerKarte(d.jahr),
      ];
    },

    buchungen(d) {
      if (!d.buchungen.length) return [el('div', { class: 'karte' }, `In der Buchhaltung ${d.jahr} gibt es noch keine Buchungen.`)];
      const liste = el('div');
      const summe = el('div', { role: 'status' });
      const setze = (werte) => { zustand.filter = { ...zustand.filter, ...werte }; filtere(); };
      const suche = el('input', { class: 'suche', type: 'search', 'aria-label': 'Buchungen durchsuchen', placeholder: 'Suchen …', autocomplete: 'off', enterkeyhint: 'search',
        oninput: () => setze({ suche: suche.value }), onkeydown: (e) => { if (e.key === 'Enter') suche.blur(); } });
      suche.value = zustand.filter.suche;
      const { leiste, markiere, zentriere } = monatsleiste([{ wert: '', text: 'Alle', klein: d.jahr, name: 'Alle Monate' },
        ...MONATE.map((n, i) => ({ wert: String(i + 1), text: n.slice(0, 3), klein: d.jahr, name: n }))], (monat) => { setze({ monat }); zentriere(); });
      leiste.classList.add('randlos');
      const arten = el('div', { class: 'schalter', role: 'group', 'aria-label': 'Art' }, [['', 'Alle'], ['Einnahme', 'Einnahmen'], ['Ausgabe', 'Ausgaben'], ['fehlt', 'Ohne Beleg']].map(([art, name]) =>
        el('button', { type: 'button', value: art, onclick: () => setze({ art }) }, name)));
      const suchtext = new Map(d.buchungen.map((b) => [b, [b.datum, b.nr, b.typ, b.kategorie, b.haendler, b.beschreibung, b.rechnung, b.beleg, b.hinweis, euro(b.betrag)].join(' ').toLowerCase()]));
      function filtere() {
        const { monat, art, suche: text } = zustand.filter;
        const woerter = text.toLowerCase().split(/\s+/).filter(Boolean);
        const treffer = d.buchungen.filter((b) => (!monat || b.monat === Number(monat)) && (!art || (art === 'fehlt' ? !b.beleg : b.typ === art)) && woerter.every((w) => suchtext.get(b).includes(w)));
        const gesamt = (typ) => treffer.filter((b) => b.typ === typ).reduce((s, b) => s + (b.betrag || 0), 0);
        const ein = gesamt('Einnahme'), aus = gesamt('Ausgabe');
        const saldo = Math.round((ein - aus) * 100) / 100;
        markiere(monat);
        arten.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.value === art)));
        summe.replaceChildren(el('p', { class: 'leise anzahl' }, treffer.length === 1 ? '1 Buchung' : `${treffer.length} Buchungen`), dreiwerte(euro(ein), euro(aus), 'Summe', euro(saldo), saldo));
        liste.replaceChildren(...(treffer.length ? treffer.map(buchungskarte) : [el('div', { class: 'karte leise' }, 'Keine passenden Buchungen.')]));
      }
      filtere();
      queueMicrotask(zentriere); // Dann steht die Leiste in der Seite.
      return [suche, leiste, arten, summe, liste];
    },

    monate(d) {
      const i = (name) => d.spalten.indexOf(name);
      const [ein, aus, gewinn] = ['Einnahmen (€)', 'Ausgaben (€)', 'Gewinn (€)'].map(i);
      const kontrolle = d.spalten.findIndex((s) => s.startsWith('Kontrolle'));
      const abweichung = kontrolle >= 0 && [...d.monate, d.summe].some((m) => Math.abs(m.zahlen[kontrolle] || 0) >= 0.005);
      const block = (m, monat) => el('details', { class: 'aufklappbar' },
        el('summary', {}, el('div', {}, el('b', {}, m.name), dreiwerte(m.text[ein], m.text[aus], 'Gewinn', m.text[gewinn], m.zahlen[gewinn]))),
        werteliste(d.spalten.map((s, n) => [s.replace(' (€)', ''), m.text[n], n]).filter(([s, t, n]) => n > gewinn && n !== kontrolle && s && t && m.zahlen[n] !== 0)),
        el('div', { class: 'aktion' }, monat && !m.zahlen[ein] && !m.zahlen[aus] ? el('p', { class: 'leise' }, 'Keine Einnahmen und Ausgaben in diesem Monat.')
          : el('button', { class: 'knopf', type: 'button', onclick: () => oeffneSeite('buchungen', { monat }) }, monat ? `Buchungen im ${m.name}` : 'Alle Buchungen')));
      return [
        abweichung && el('p', { class: 'hinweis' }, 'Die Kontrollspalte ist nicht überall 0. Bitte die Kategorien in den Buchungen prüfen.'),
        el('p', { class: 'leise' }, 'Tippe auf einen Monat, um die Kategorien und Buchungen zu sehen.'),
        block(d.summe, ''), ...d.monate.map((m) => block(m, String(MONATE.indexOf(m.name) + 1))),
      ];
    },

    ausgaben(d) {
      const gesamt = (typ) => d.buchungen.filter((b) => b.typ === typ).reduce((s, b) => s + (b.betrag || 0), 0);
      const arten = new Map();
      d.buchungen.filter((b) => b.typ === 'Ausgabe').forEach((b) => arten.set(b.kategorie || 'Ohne Kategorie', (arten.get(b.kategorie || 'Ohne Kategorie') || 0) + (b.betrag || 0)));
      const liste = [...arten].sort((a, b) => b[1] - a[1]);
      const ausgaben = gesamt('Ausgabe'), einnahmen = gesamt('Einnahme');
      const GRENZE = 25000, HOECHSTENS = 100000;
      return [
        el('h2', {}, 'Wofür geht das Geld drauf?'),
        liste.length ? el('div', { class: 'karte arten' },
          el('div', { class: 'zeile' }, el('span', {}, `Ausgaben ${d.jahr}`), el('b', {}, euro(ausgaben))),
          el('ul', {}, liste.map(([name, betrag]) => el('li', {},
            el('div', { class: 'zeile' }, el('span', {}, name), el('span', {}, el('b', {}, euro(betrag)), el('small', {}, prozent(betrag, ausgaben)))),
            balken(betrag / liste[0][1], 'var(--ausgaben)'))))) : el('div', { class: 'karte leise' }, `Für ${d.jahr} sind noch keine Ausgaben gebucht.`),
        el('h2', {}, 'Kleinunternehmer-Grenze'),
        el('div', { class: 'karte arten' },
          el('div', { class: 'zeile' }, el('span', {}, `Einnahmen ${d.jahr}`), el('b', {}, euro(einnahmen))),
          balken(einnahmen / GRENZE, einnahmen > GRENZE ? 'var(--rot)' : 'var(--einnahmen)'),
          el('p', {}, einnahmen > GRENZE ? `${euro(einnahmen - GRENZE)} über der Grenze von 25.000 €.` : `${prozent(einnahmen, GRENZE)} von 25.000 €. Es bleiben ${euro(GRENZE - einnahmen)}.`),
          el('p', { class: 'leise' }, `Die 25.000 € gelten für ${d.jahr} als Vorjahr und entscheiden mit über ${d.jahr + 1}.`),
          el('p', { class: einnahmen > HOECHSTENS ? 'hinweis' : 'leise' }, `Im laufenden Jahr gilt zusätzlich eine Grenze von 100.000 €${einnahmen > HOECHSTENS ? ', sie ist überschritten' : ''}.`),
          el('p', { class: 'leise' }, 'Orientierung laut Buchhaltung, keine Steuerberatung.')),
      ];
    },

    rechner: rechnerAnsicht,

    deckungsbeitrag: (d) => [jahreshinweis(d), ...blattkarten(d)],

    produktblatt(d) {
      const reihe = nachGewinn(d.produkte);
      const bekannt = reihe.filter((p) => p.nachAds !== null);
      const rand = (name, p) => el('button', { class: 'kachel', type: 'button', onclick: () => oeffneProdukt(p.name) }, el('span', {}, name), p.name, el('b', { class: vorzeichen(p.nachAds) }, mitVorzeichen(p.nachAds)));
      const karten = el('div', {}, reihe.map(produktkarte));
      const ohneFoto = el('p', { class: 'leise', role: 'status' });
      produktnamen().then((namen) => {
        // Produkte, die nur in den anderen Blättern stehen, ohne Gewinn anhängen.
        karten.append(...namen.filter((n) => !d.produkte.some((p) => p.name === n)).map((name) => produktkarte({ name, nachAds: null })));
        ladeFotos(karten, namen, ohneFoto);
      });
      return [
        jahreshinweis(d),
        el('div', { class: 'kacheln bilanz' },
          kachel(`Gewinn nach Ads ${d.jahr} gesamt, laut Produktübersicht`, mitVorzeichen(d.summe.gewinn), ' gross', vorzeichen(d.summe.gewinn)),
          bekannt.length > 0 && rand('Bestes Produkt', bekannt[0]),
          bekannt.length > 1 && rand('Schwächstes Produkt', bekannt[bekannt.length - 1])),
        el('p', { class: 'leise' }, 'Die Produktübersicht rechnet anders als die Buchhaltung: ohne Drucker, Zubehör und Software. Bei den Produkten steht der Gewinn je Verkauf nach Etsy Ads.'),
        wege(REITER.find((r) => r.id === 'produktuebersicht')),
        karten, ohneFoto,
        el('h2', {}, 'Allgemeine Angaben'),
        klappe(`Monatswerte ${d.jahr}`, ladeblock('auswertung', (blatt) => [
          el('div', { class: 'kacheln' }, kachel(`Einnahmen ${d.jahr}`, euro(d.summe.einnahmen)), kachel('Ausgaben ohne Ads', euro(d.summe.ausgaben)),
            kachel('Etsy Ads', euro(d.summe.ads)), kachel('Gewinn nach Ads', euro(d.summe.gewinn))),
          monatsdiagramm(d.monate, [REIHE.einnahmen, REIHE.ausgaben, REIHE.ads], REIHE.gewinn),
          ...allgemeines(blatt)])),
        klappe('Grundlagen der Produktdaten', ladeblock('produktdaten', allgemeines)),
        klappe('Annahmen der Kalkulation', ladeblock('kalkulation', allgemeines)),
        markenhinweis(),
      ];
    },

    vergleich(d) {
      return [
        jahreshinweis(d),
        el('p', { class: 'leise' }, 'Gewinn je Verkauf laut Produktübersicht. Tippe auf ein Produkt, um alle Angaben zu sehen.'),
        produktbalken(nachGewinn(d.produkte)),
      ];
    },

    produkt() {
      const name = zustand.produkt;
      return [
        fotowahl(name),
        el('h2', {}, 'Produktdaten'), ladeblock('produktdaten', (d) => produktangaben(d, name)),
        el('h2', {}, 'Kalkulation je Verkauf'), ladeblock('kalkulation', (d) => [preisbalken(d, name), ...produktangaben(d, name)]),
        el('h2', {}, 'Auswertung mit Etsy Ads'), ladeblock('auswertung', (d) => [nurJahr(d), ...produktangaben(d, name)]),
        markenhinweis(),
      ];
    },
  };

  // ---------- Produkte ----------
  const QUOTE_AB = { tage: 7, aufrufe: 20 }; // Darunter sagt "Verkäufe je 100 Aufrufe" nichts aus.
  const OHNE_ANGABE = 'Ohne Angabe';
  const mitArt = (art, titel) => (art ? `${art} · ${titel}` : titel);
  const verkauft = (n) => `${ganz(n)} verkauft`;
  const summiere = (liste, feld) => liste.reduce((s, p) => s + p[feld], 0);

  /** Knapper Bestand und bald ablaufende Angebote. Ohne Treffer bleibt der Platz leer. */
  function warnBlock() {
    const block = el('div');
    hole('angebote').then((d) => {
      if (d.status !== 'ok') return;
      const warnungen = d.artikel.flatMap((a) => {
        const titel = klartext(a.titel);
        const tage = a.ablauf ? tageBis(a.ablauf) : Infinity;
        return [
          ...a.knapp.map((k) => [k.anzahl ? `Bestand knapp: noch ${ganz(k.anzahl)} auf Lager` : 'Ausverkauft', k.name ? `${klartext(k.name)} · ${titel}` : titel]),
          ...(tage <= zustand.vorgaben.ablaufTage ? [[`Angebot läuft ${tage < 1 ? 'heute' : tage === 1 ? 'morgen' : `in ${tage} Tagen`} ab (${datum(a.ablauf)})${a.verlaengert ? ', Etsy verlängert es automatisch' : ''}`, titel]] : []),
        ];
      });
      if (warnungen.length) block.replaceChildren(el('ul', { class: 'warnungen' }, warnungen.map(([text, titel]) => el('li', {}, el('b', {}, text), el('small', {}, titel)))));
    }).catch(() => block.replaceChildren(el('p', { class: 'leise' }, 'Bestand und Ablauf der Angebote konnten gerade nicht geprüft werden.')));
    return block;
  }

  /** Monat, Jahr und darunter alles, was dem gewählten Zeitraum folgt. aktive: die aktiven Artikel. */
  function zeitraumBloecke(aktive) {
    const monat = el('div'), jahrtitel = el('h2'), jahr = el('div'), auswertung = el('div');
    const schalter = el('div', { class: 'schalter', role: 'group', 'aria-label': 'Zeitraum der Auswertung' });
    /** Füllt block, sobald die Zahlen da sind. Ist inzwischen ein anderer Zeitraum gewählt, verfällt die Antwort. */
    const fuelleBlock = (block, zeitraum, baue) => {
      const meiner = block.dataset.zeitraum = zeitraum;
      block.replaceChildren(el('p', { class: 'leise' }, 'Wird geladen …'));
      hole('produktzahlen', null, jahrVon(zeitraum)).then((d) => {
        if (block.dataset.zeitraum !== meiner) return;
        const einrichtung = etsyEinrichtung(d);
        block.replaceChildren(...(einrichtung ? [einrichtung] : baue(auszug(d, zeitraum))).filter(Boolean));
      }).catch((f) => { if (block.dataset.zeitraum === meiner) block.replaceChildren(fehlerkarte('Die Verkäufe konnten nicht geladen werden.', f)); });
    };
    const zeichneAuswertung = () => {
      const wahl = [['monat', monatsname(zustand.produktMonat)], ['jahr', `Jahr ${zustand.jahr}`]];
      schalter.replaceChildren(...wahl.map(([id, name]) => el('button', { type: 'button', 'aria-pressed': String(id === zustand.produktZeitraum), onclick: () => { zustand.produktZeitraum = id; zeichneAuswertung(); } }, name)));
      fuelleBlock(auswertung, zustand.produktZeitraum === 'monat' ? zustand.produktMonat : String(zustand.jahr), (z) => auswertungen(z, aktive));
    };
    const zeichneJahr = () => {
      jahrtitel.textContent = `Jahr ${zustand.jahr}`;
      fuelleBlock(jahr, String(zustand.jahr), zahlenkarte);
    };
    const zeichneMonat = () => fuelleBlock(monat, zustand.produktMonat, zahlenkarte);
    const zeile = monatszeile((x) => {
      if (jahrVon(x) !== zustand.jahr) { wechsleJahr(jahrVon(x)); zeichneJahr(); }
      zustand.produktMonat = x;
      zeichneMonat();
      zeichneAuswertung();
    }, 'Monat', zustand.produktMonat);
    zeichneMonat();
    zeichneJahr();
    zeichneAuswertung();
    return [el('div', { class: 'abstand' }, zeile), monat, jahrtitel, jahr, el('h2', {}, 'Auswertung'), schalter, auswertung];
  }

  /** Alles, was zu einem Zeitraum ("JJJJ-MM" oder "JJJJ") gehört. aufrufe fehlt, wenn nichts erfasst ist. */
  const auszug = (d, zeitraum) => ({
    zeitraum, seit: d.aufrufe.seit, aufrufe: d.aufrufe.zeitraeume[zeitraum],
    positionen: d.positionen.filter((p) => p.tag.startsWith(zeitraum)),
    bestellungen: d.bestellungen.filter((tag) => tag.startsWith(zeitraum)).length,
  });

  function zahlenkarte({ aufrufe, seit, positionen, bestellungen }) {
    const erfasst = seit ? `Aufrufe seit ${datum(seit)} erfasst` : 'Aufrufe noch nicht erfasst';
    return [
      el('div', { class: 'drei zahlen' }, wertfeld('Verkäufe', ganz(summiere(positionen, 'anzahl'))), wertfeld('Umsatz', euro(summiere(positionen, 'umsatz'))), wertfeld('Aufrufe', aufrufe ? ganz(aufrufe.aufrufe) : '–')),
      el('p', { class: 'leise' }, `Verkaufte Stück aus ${bestellungen === 1 ? '1 Bestellung' : `${ganz(bestellungen)} Bestellungen`}. ${erfasst}${
        aufrufe ? (aufrufe.erfasst < aufrufe.tage ? `, für diesen Zeitraum an ${aufrufe.erfasst} von ${aufrufe.tage} Tagen` : '') : seit ? ', für diesen Zeitraum fehlen sie' : ''}.`),
      aufrufe && aufrufe.tageswerte && aufrufe.tageswerte.length > 0 && klappe('Aufrufe je Tag', werteliste([...aufrufe.tageswerte].reverse().map(([tag, n]) => [datum(tag), n === null ? 'fehlt' : ganz(n)])),
        aufrufe.tageswerte.some((t) => t[1] === null) && el('p', { class: 'leise' }, 'Fehlt ein Tag, wurde an ihm oder am Vortag kein Stand gespeichert. Seine Aufrufe stecken dann in der Summe des Monats, aber nicht in dieser Liste.')),
    ];
  }

  /** Produktliste, Varianten, Bestseller und Verkäufe je 100 Aufrufe für einen Zeitraum. */
  function auswertungen(z, aktive) {
    const { positionen } = z;
    const nach = (schluessel) => {
      const gruppen = new Map();
      positionen.forEach((p) => {
        const g = gruppen.get(schluessel(p)) || { anzahl: 0, umsatz: 0 };
        gruppen.set(schluessel(p), { anzahl: g.anzahl + p.anzahl, umsatz: g.umsatz + p.umsatz, art: p.art, artikel: p.artikel, titel: p.titel });
      });
      return [...gruppen].map(([name, g]) => ({ ...g, name })).sort((a, b) => b.anzahl - a.anzahl || b.umsatz - a.umsatz);
    };
    const gesamt = summiere(positionen, 'anzahl');
    const leer = () => el('div', { class: 'karte leise' }, 'In diesem Zeitraum gibt es keine Verkäufe.');
    const verteilung = (titel, gruppen, farbe) => el('div', { class: 'karte arten' }, el('h3', {}, titel), el('ul', {}, gruppen.map((g) => el('li', {},
      el('div', { class: 'zeile' }, el('span', {}, klartext(g.name)), el('span', {}, el('b', {}, `${ganz(g.anzahl)} Stück`), el('small', {}, prozent(g.anzahl, gesamt)))),
      balken(g.anzahl / gruppen[0].anzahl, farbe)))));
    const titelVon = (id) => { const a = aktive.find((x) => String(x.id) === String(id)); return a ? a.titel : (positionen.find((p) => String(p.artikel) === String(id)) || {}).titel; };
    const bestseller = nach((p) => `${p.artikel || p.titel}|${p.art}`);
    return [
      el('h2', {}, 'Produktliste'), produktliste(positionen),
      el('h2', {}, 'Varianten'),
      ...(gesamt ? [verteilung('Nach Single und Duo', nach((p) => p.art || OHNE_ANGABE), 'var(--einnahmen)'), verteilung('Nach Farbe', nach((p) => p.farbe || OHNE_ANGABE), 'var(--ads)')] : [leer()]),
      el('h2', {}, 'Bestseller'),
      gesamt ? el('ol', { class: 'karte rang' }, bestseller.map((g) => el('li', {}, el('span', {}, mitArt(g.art, klartext(titelVon(g.artikel) || g.titel))),
        el('b', {}, `${ganz(g.anzahl)} Stück`, el('small', {}, euro(g.umsatz)))))) : leer(),
      el('h2', {}, 'Verkäufe je 100 Aufrufe'), quotenkarte(z, aktive, titelVon),
      el('p', { class: 'leise' }, 'Umsatz wie in der Übersicht: mit Versand, abzüglich Erstattungen, vor Etsy-Gebühren. Enthält eine Bestellung mehrere Artikel, wird er nach Warenwert aufgeteilt. Stornierte und voll erstattete Bestellungen zählen nicht.'),
    ];
  }

  function quotenkarte({ aufrufe }, aktive, titelVon) {
    const werte = aufrufe ? aufrufe.artikel : {};
    const ids = [...new Set([...aktive.map((a) => String(a.id)), ...Object.keys(werte)])].filter(titelVon);
    if (!ids.length) return el('div', { class: 'karte leise' }, 'Keine aktiven Artikel.');
    return el('div', { class: 'karte rang' }, el('ul', {}, ids.map((id) => {
      const w = werte[id];
      const reicht = w && w.tage >= QUOTE_AB.tage && w.aufrufe >= QUOTE_AB.aufrufe;
      return el('li', {}, el('span', {}, klartext(titelVon(id)), w && el('small', {}, `${ganz(w.verkauft)} verkauft, ${ganz(w.aufrufe)} Aufrufe an ${w.tage === 1 ? '1 Tag' : `${w.tage} Tagen`}`)),
        el('b', { class: reicht ? null : 'wenig' }, reicht ? ((w.verkauft / w.aufrufe) * 100).toLocaleString('de-DE', { maximumFractionDigits: 1 }) : 'noch zu wenig Daten'));
    })), el('p', { class: 'leise' }, `Zählt nur Verkäufe an Tagen, für die auch Aufrufe erfasst sind. Ein Wert erscheint ab ${QUOTE_AB.tage} Tagen und ${QUOTE_AB.aufrufe} Aufrufen.`));
  }

  /** Ein Eintrag je aktivem Artikel und Single/Duo. Preis und Bestand gelten heute, die Verkäufe im Zeitraum. */
  function produktliste(positionen) {
    const block = el('div', {}, el('p', { class: 'leise' }, 'Produkte werden geladen …'));
    Promise.all([hole('angebote'), hole('produkte')]).then(([angebote, d]) => {
      const einrichtung = etsyEinrichtung(angebote) || etsyEinrichtung(d);
      if (einrichtung) return block.replaceChildren(einrichtung);
      const gezeigt = new Set();
      const fotos = [];
      const karten = angebote.artikel.flatMap((l) => {
        const a = d.artikel.find((x) => x.id === l.id) || {};
        return l.eintraege.map((e) => {
          const eigene = positionen.filter((p) => p.artikel === l.id && (p.art === e.art || (l.eintraege.length === 1 && !e.art)));
          eigene.forEach((p) => gezeigt.add(p));
          const platz = fotoplatz('');
          setzeFoto(platz, e.bild || a.bild);
          fotos.push({ platz, eintrag: e, artikel: a, titel: klartext(l.titel) });
          const preis = geld(e.von, l.waehrung) + (e.bis > e.von ? ` bis ${geld(e.bis, l.waehrung)}` : '');
          return el('a', { class: 'karte artikel', href: a.link, target: '_blank', rel: 'noopener noreferrer' }, platz,
            el('div', {}, e.art && el('b', { class: 'art' }, e.art), klartext(l.titel),
              el('small', {}, el('strong', {}, preis), ` · ${ganz(e.bestand)} auf Lager${e.geteilt ? ' (Single und Duo zusammen)' : ''}`),
              el('small', {}, `${verkauft(summiere(eigene, 'anzahl'))} · ${euro(summiere(eigene, 'umsatz'))} Umsatz`),
              a.id && el('small', {}, `${l.eintraege.length > 1 ? 'Ganzer Artikel: ' : ''}${ganz(a.aufrufe)} Aufrufe · ${ganz(a.favoriten)} Favoriten`)));
        });
      });
      const uebrig = summiere(positionen.filter((p) => !gezeigt.has(p)), 'anzahl');
      block.replaceChildren(...karten, !karten.length ? el('div', { class: 'karte leise' }, 'Keine aktiven Artikel.') : '',
        uebrig ? el('p', { class: 'hinweis' }, `${uebrig === 1 ? '1 weiterer Verkauf gehört' : `${ganz(uebrig)} weitere Verkäufe gehören`} zu keinem dieser Einträge, zum Beispiel weil der Artikel nicht mehr aktiv ist oder Etsy keine Variante nennt.`) : '',
        el('p', { class: 'leise' }, 'Preis und Bestand gelten heute, Verkäufe und Umsatz im gewählten Zeitraum. Aufrufe und Favoriten nennt Etsy nur für den ganzen Artikel, seit Beginn. Ganz ausverkaufte Angebote sind bei Etsy nicht mehr aktiv und fehlen hier.'));
      setzeAngebotsfotos(fotos, d);
    }).catch((f) => block.replaceChildren(fehlerkarte('Die Produktliste konnte nicht geladen werden.', f)));
    return block;
  }

  /** Ersetzt die Bilder durch die Fotos der Produktübersicht (gewählt oder der Variante zugeordnet), wo ein Produkt eindeutig passt. */
  async function setzeAngebotsfotos(fotos, d) {
    const namen = await produktnamen();
    const varianten = await holeVarianten(namen, d);
    const zuordnung = ordneFotosZu(namen, d, varianten);
    const festgelegt = namen.filter((n) => Object.prototype.hasOwnProperty.call(d.fotos, n) || varianten.some((v) => v.name === n));
    const einziges = (liste) => (liste.length === 1 ? liste[0] : null);
    fotos.forEach(({ platz, eintrag, artikel, titel }) => {
      if (!eintrag.art) return;
      const imTitel = new Set(woerter(titel));
      const passend = namen.filter((n) => woerter(n).pop() === eintrag.art.toLowerCase());
      const name = einziges(passend.filter((n) => woerter(n).slice(0, -1).every((w) => imTitel.has(w))))
        || einziges(passend.filter((n) => zuordnung.get(n) && zuordnung.get(n).artikel === artikel.id));
      if (!name || !festgelegt.includes(name) || !zuordnung.has(name)) return;
      const foto = zuordnung.get(name);
      setzeFoto(platz, foto && (foto.bild || eintrag.bild || artikel.bild));
    });
  }

  // ---------- Produktübersicht ----------
  const mitVorzeichen = (z) => (typeof z === 'number' ? (z > 0 ? '+' : z < 0 ? '−' : '') + euro(Math.abs(z)) : '–');
  const nachGewinn = (produkte) => [...produkte].sort((a, b) => (b.nachAds ?? -Infinity) - (a.nachAds ?? -Infinity) || 0);

  /** Lädt einen Teil für sich, damit ein Fehler oder langsamer Abruf den Rest der Seite nicht aufhält. */
  function ladeblock(teil, baue) {
    const block = el('div', {}, el('p', { class: 'leise' }, 'Wird geladen …'));
    hole(teil).then((d) => {
      const teile = baue(d).filter(Boolean);
      block.replaceChildren(...(teile.length ? teile : [el('p', { class: 'leise' }, 'In diesem Blatt steht dazu nichts.')]));
      if (block.querySelector('.schaetzung')) block.append(el('p', { class: 'leise' }, el('span', { class: 'schaetzung' }, 'Gelb'), ' = Schätzung, bitte prüfen.'));
    }).catch((f) => block.replaceChildren(fehlerkarte('Dieser Teil konnte nicht geladen werden.', f)));
    return block;
  }
  const klappe = (name, ...kinder) => el('details', { class: 'aufklappbar' }, el('summary', {}, el('div', {}, el('b', {}, name))), el('div', { class: 'innen' }, kinder));

  const fotoplatz = (name) => el('span', { class: 'foto', 'data-produkt': name }, svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svg('path', { d: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9' })));
  const produktkarte = (p) => el('button', { class: 'karte produkt', type: 'button', onclick: () => oeffneProdukt(p.name) }, fotoplatz(p.name),
    el('div', {}, el('b', {}, p.name), el('small', {}, 'Gewinn nach Ads je Verkauf')), el('b', { class: vorzeichen(p.nachAds) }, mitVorzeichen(p.nachAds)));

  // In diesen Tabellen gehört jede Zeile (Produkt) oder jede Spalte (Kennzahl) zu einem Produkt.
  const istProdukttabelle = (t) => t && t.art === 'tabelle' && ['Produkt', 'Kennzahl'].includes(t.kopf[0]);
  /** Alle Produkte aus allen Blättern. Ein Blatt, das gerade nicht lädt, fehlt nur. */
  async function produktnamen() {
    const [d, ...blaetter] = await Promise.all(['diagramm', 'produktdaten', 'kalkulation', 'auswertung'].map((teil) => hole(teil).catch(() => null)));
    const tabellen = blaetter.filter(Boolean).flatMap((b) => zerlege(b).filter(istProdukttabelle));
    return [...new Set([...(d ? d.produkte.map((p) => p.name) : []),
      ...tabellen.flatMap((t) => (t.kopf[0] === 'Kennzahl' ? t.kopf.slice(1) : t.zeilen.map((z) => z.zellen && z.zellen[0])))].filter(Boolean))];
  }

  const woerter = (t) => t.normalize('NFC').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  /**
   * Foto je Produkt als { artikel, id, bild, fehler }. Die gespeicherte Wahl geht vor (null heißt "Kein Foto"), dann das Bild der
   * Etsy-Variante, dann der Name: genau ein Titel enthält alle seine Wörter und passt zu keinem anderen Produkt.
   * Gibt es den gewählten Artikel oder das Bild nicht mehr, zählt die Wahl nicht.
   */
  function ordneFotosZu(namen, { artikel, fotos, weitere }, varianten) {
    const wahl = new Map(Object.entries(fotos));
    const erstes = (a) => ({ artikel: a.id, id: a.bildId, bild: a.bild, fehler: a.bildfehler });
    const gewaehlt = ({ artikel: id, bild }) => {
      const a = artikel.find((x) => x.id === id);
      return a && (bild === null || bild === a.bildId ? erstes(a) : weitere.find((b) => b.artikel === id && b.id === bild));
    };
    const titel = artikel.map((a) => new Set(woerter(klartext(a.titel))));
    const treffer = namen.map((n) => titel.flatMap((t, i) => (woerter(n).every((w) => t.has(w)) ? [i] : [])));
    return new Map(namen.flatMap((n, k) => {
      if (wahl.get(n) === 0) return [[n, null]];
      const [i] = treffer[k];
      const foto = (wahl.has(n) && gewaehlt(wahl.get(n))) || varianten.find((v) => v.name === n)
        || (treffer[k].length === 1 && treffer.filter((t) => t.includes(i)).length === 1 && erstes(artikel[i]));
      return foto ? [[n, foto]] : [];
    }));
  }
  /** Variantenbilder von Etsy, nur wenn ein Produkt noch keine Wahl hat. Sie sind ein Zusatz: Ein Fehler zählt als "keine". */
  async function holeVarianten(namen, d) {
    if (namen.every((n) => Object.prototype.hasOwnProperty.call(d.fotos, n))) return [];
    if (!speicher.has('variantenfotos')) speicher.set('variantenfotos', server('variantenfotos', { namen }).then((v) => v.fotos || [], () => { speicher.delete('variantenfotos'); return []; }));
    return speicher.get('variantenfotos');
  }
  /** Bild oder Platzhalter. Lässt sich das Bild nicht anzeigen, kommt der Platzhalter zurück. */
  function setzeFoto(platz, bild) {
    const leer = () => platz.replaceChildren(...fotoplatz('').childNodes);
    if (bild) platz.replaceChildren(el('img', { src: bild, alt: '', onerror: leer }));
    else leer();
  }
  /** Setzt die Fotos auf dem Deckblatt ein, sobald sie da sind, und nennt, was fehlt. */
  async function ladeFotos(wurzel, namen, meldung) {
    try {
      const d = await hole('produkte');
      if (d.status !== 'ok') { meldung.textContent = 'Fotos erscheinen, sobald Etsy verbunden ist (siehe Reiter "Produkte").'; return; }
      const zeichne = (varianten) => {
        const zuordnung = ordneFotosZu(namen, d, varianten);
        wurzel.querySelectorAll('.foto').forEach((platz) => { const f = zuordnung.get(platz.dataset.produkt); setzeFoto(platz, f && f.bild); });
        return zuordnung;
      };
      zeichne([]);
      const zuordnung = zeichne(await holeVarianten(namen, d));
      const offen = namen.filter((n) => !zuordnung.has(n));
      const kaputt = namen.filter((n) => zuordnung.get(n) && !zuordnung.get(n).bild);
      meldung.textContent = [offen.length && `Noch ohne Foto: ${offen.join(', ')}. Tippe auf das Produkt und dort auf "Foto wählen".`,
        kaputt.length && `Bild nicht geladen: ${kaputt.map((n) => `${n} (${zuordnung.get(n).fehler || 'unbekannter Grund'})`).join(', ')}.`].filter(Boolean).join(' ');
    } catch (f) {
      meldung.textContent = 'Die Fotos konnten gerade nicht geladen werden.';
    }
  }

  /** Foto der Detailseite. Antippen öffnet die Auswahl mit allen Bildern der aktiven Etsy-Artikel, erst dann werden sie geladen. */
  function fotowahl(name) {
    const platz = fotoplatz(name);
    const meldung = el('p', { class: 'leise', role: 'status' });
    const auswahl = el('div', { class: 'fotoauswahl', hidden: true });
    const knopf = el('button', { type: 'button', 'aria-expanded': 'false', onclick: () => { oeffne(auswahl.hidden); if (!auswahl.hidden) ladeAuswahl(); } }, platz, el('span', {}, 'Foto wählen'));
    const oeffne = (offen) => {
      auswahl.hidden = !offen;
      knopf.setAttribute('aria-expanded', String(offen));
    };
    let d, namen, varianten = [];
    const jetzt = () => ordneFotosZu(namen, d, varianten).get(name);
    const zeichne = () => { const f = jetzt(); setzeFoto(platz, f && f.bild); };
    const start = Promise.all([hole('produkte'), produktnamen()]).then(async (teile) => {
      [d, namen] = teile;
      if (d.status !== 'ok') return;
      zeichne();
      varianten = await holeVarianten(namen, d);
      zeichne();
    });
    start.catch(() => {}); // Den Fehler zeigt die Auswahl.

    async function ladeAuswahl() {
      auswahl.replaceChildren(el('p', { class: 'leise' }, 'Bilder werden geladen …'));
      try {
        const [alle] = await Promise.all([hole('fotoauswahl'), start]);
        const einrichtung = etsyEinrichtung(d) || etsyEinrichtung(alle);
        if (einrichtung) return auswahl.replaceChildren(einrichtung);
        const aktuell = jetzt();
        const eintrag = (foto, text, ...inhalt) => el('button', { type: 'button', 'aria-label': text, onclick: () => waehle(foto),
          'aria-pressed': String(foto ? Boolean(aktuell) && aktuell.id === foto.id && aktuell.artikel === foto.artikel : aktuell === null) }, inhalt);
        auswahl.replaceChildren(el('div', { class: 'ohne' }, eintrag(null, 'Kein Foto', 'Kein Foto')), ...d.artikel.flatMap((a) => {
          const bilder = [...(a.bildId ? [{ artikel: a.id, id: a.bildId, bild: a.bild, fehler: a.bildfehler }] : []), ...alle.bilder.filter((b) => b.artikel === a.id)];
          return [el('h3', { class: 'zwischen' }, klartext(a.titel)), bilder.length ? el('div', { class: 'bilder' }, bilder.map((b, i) => {
            const klein = fotoplatz('');
            setzeFoto(klein, b.bild);
            return eintrag(b, `Bild ${i + 1} von ${bilder.length}`, klein, !b.bild && el('small', {}, `Nicht geladen: ${b.fehler || 'unbekannter Grund'}`));
          })) : el('p', { class: 'leise' }, 'Etsy nennt zu diesem Artikel kein Bild.')];
        }));
      } catch (f) {
        auswahl.replaceChildren(fehlerkarte('Die Etsy-Bilder konnten nicht geladen werden.', f));
      }
    }
    async function waehle(foto) {
      const vorher = d.fotos;
      if (foto && !d.weitere.some((b) => b.id === foto.id)) d.weitere.push(foto);
      d.fotos = { ...vorher, [name]: foto ? { artikel: foto.artikel, bild: foto.id } : 0 }; // Sofort zeigen. d liegt im Speicher, deshalb gilt es auch für die Karte.
      zeichne();
      oeffne(false);
      knopf.disabled = true;
      meldung.textContent = 'Wird gespeichert …';
      knopf.scrollIntoView({ block: 'nearest' });
      try {
        d.fotos = (await server('foto', { produkt: name, artikel: foto ? foto.artikel : 0, bild: foto ? foto.id : null })).fotos;
        meldung.textContent = 'Gespeichert.';
      } catch (f) {
        d.fotos = vorher;
        meldung.textContent = `Nicht gespeichert: ${f.message}`;
      }
      zeichne();
      knopf.disabled = false;
    }
    return el('div', { class: 'produktbild' }, knopf, meldung, auswahl);
  }

  const istEinleitung = (t) => t && (t.art === 'text' || t.art === 'titel') && !/^Übersicht \d/.test(t.text);
  const einleitung = (t) => (t.art === 'titel' ? el('h3', { class: 'zwischen' }, t.text) : el('p', { class: 'leise' }, t.text));

  /** Alles aus einem Blatt, das zu diesem Produkt gehört, samt der Zeile über der Tabelle. */
  function produktangaben(blatt, name) {
    const teile = zerlege(blatt);
    return teile.flatMap((t, i) => {
      if (!istProdukttabelle(t)) return [];
      const inhalte = t.kopf[0] === 'Kennzahl' ? kennzahlen(t, t.kopf.indexOf(name)) : produktzeilen(t, name);
      return inhalte.length && istEinleitung(teile[i - 1]) ? [einleitung(teile[i - 1]), ...inhalte] : inhalte;
    });
  }
  const zellpaare = (t, z, ab) => t.kopf.map((k, s) => [k, z.zellen[s], '', z.gelb[s]]).slice(ab).filter((p) => p[1]);
  function produktzeilen(t, name) {
    const zeilen = t.zeilen.filter((z) => z.zellen && z.zellen[0] === name);
    if (zeilen.length < 2) return zeilen.map((z) => el('div', { class: 'karte' }, werteliste(zellpaare(t, z, 1))));
    return zeilen.map((z) => el('details', { class: 'aufklappbar' }, el('summary', {}, el('div', {}, z.zellen[1])), werteliste(zellpaare(t, z, 2))));
  }
  function kennzahlen(t, spalte) {
    if (spalte < 1) return [];
    const gruppen = [{ werte: [] }];
    t.zeilen.forEach((z) => {
      if (z.abschnitt) gruppen.push({ titel: z.abschnitt, werte: [] });
      else if (z.zellen[spalte]) gruppen[gruppen.length - 1].werte.push([z.zellen[0], z.zellen[spalte], '', z.gelb[spalte]]);
    });
    return gruppen.filter((g) => g.werte.length).map((g) => el('div', { class: 'karte' }, g.titel && el('h3', {}, g.titel), werteliste(g.werte)));
  }

  /** Alles aus einem Blatt, das zu keinem Produkt gehört. */
  function allgemeines(blatt) {
    const teile = zerlege(blatt);
    return teile.flatMap((t, i) => {
      if (istProdukttabelle(t) || (istEinleitung(t) && istProdukttabelle(teile[i + 1])) || (t.art === 'titel' && !istEinleitung(t))) return [];
      if (t.art === 'werte') return [el('div', { class: 'karte' }, werteliste(t.werte))];
      return t.art === 'tabelle' ? zeilenkarten(t) : [einleitung(t)];
    });
  }
  /** Breite Tabelle ohne seitliches Schieben: je Zeile eine aufklappbare Karte. */
  function zeilenkarten(t) {
    const ab = t.kopf[0] === 'Nr.' ? 1 : 0;
    const gewinn = t.kopf.findIndex((k) => k.startsWith('Gewinn nach'));
    return t.zeilen.map((z) => (z.abschnitt ? el('h3', { class: 'zwischen' }, z.abschnitt) : el('details', { class: 'aufklappbar' },
      el('summary', {}, el('div', {}, z.zellen[ab]), gewinn > 0 && el('div', { class: 'betrag ' + (vorzeichen(alsZahl(z.zellen[gewinn])) || '') }, z.zellen[gewinn], el('small', {}, 'Gewinn nach Ads'))),
      werteliste(zellpaare(t, z, ab + 1)))));
  }

  /** "1.234,50 €" als Zahl, sonst null. Nur für Balken, angezeigt wird der Text der Tabelle. */
  function alsZahl(text) {
    const t = (text || '').replace(/−/g, '-').replace(/[^\d,-]/g, '').replace(',', '.');
    return t && !isNaN(t) ? Number(t) : null;
  }

  const KOSTENFARBEN = ['#2f78b7', '#d98e1f', '#6d55b5', '#dd6fa0', '#4a55a8']; // Feste Reihenfolge, auf Farbsehschwäche geprüft.
  /** Wohin geht der Verkaufspreis: Kosten und Gewinn aus "2 Kalkulation" als ein Balken mit Liste. */
  function preisbalken(blatt, name) {
    const t = zerlege(blatt).find((x) => x.art === 'tabelle' && x.kopf[0] === 'Kennzahl' && x.kopf.includes(name));
    if (!t) return null;
    const spalte = t.kopf.indexOf(name);
    const zeile = (anfang) => t.zeilen.find((z) => z.zellen && z.zellen[0].startsWith(anfang));
    const wert = (z) => (z ? alsZahl(z.zellen[spalte]) : null);
    const von = t.zeilen.findIndex((z) => z.abschnitt && z.abschnitt.startsWith('Kosten'));
    const bis = t.zeilen.findIndex((z) => z.zellen && z.zellen[0].startsWith('Kosten gesamt'));
    const posten = von < 0 ? [] : t.zeilen.slice(von + 1, bis).filter((z) => z.zellen).map((z, i) => ({ name: z.zellen[0].replace(' (€)', ''), text: z.zellen[spalte], wert: wert(z), farbe: KOSTENFARBEN[i] || 'var(--neutral)' }));
    const preis = wert(zeile('Einnahme je Verkauf'));
    const gewinnzeile = zeile('Voraussichtlicher Gewinn');
    const gewinn = wert(gewinnzeile);
    if (!(preis > 0) || gewinn === null || !posten.length || posten.some((p) => p.wert === null)) {
      return el('p', { class: 'hinweis' }, 'Der Balken "Wohin geht der Verkaufspreis" fehlt, weil Werte in der Kalkulation fehlen oder die Zeilen anders heißen.');
    }
    const verlust = gewinn < 0;
    const kosten = posten.reduce((s, p) => s + p.wert, 0);
    const stuecke = verlust ? posten : [...posten, { wert: gewinn, farbe: 'var(--gewinn)' }];
    const eintrag = (p, art) => el('li', { class: art }, el('span', {}, el('i', { style: `background:${p.farbe}` }), p.name), el('b', {}, p.text), el('small', {}, prozent(p.wert, preis)));
    return el('div', { class: 'karte preis' }, el('h3', {}, 'Wohin geht der Verkaufspreis?'),
      el('p', { class: 'leise' }, `Einnahme je Verkauf: ${zeile('Einnahme je Verkauf').zellen[spalte]}, vor Etsy Ads`),
      verlust && el('p', { class: 'verlust' }, `Verlust: Die Kosten sind höher als der Verkaufspreis. Je Verkauf fehlen ${euro(-gewinn)}.`),
      el('div', { class: 'preisbalken', 'aria-hidden': 'true' }, stuecke.filter((p) => p.wert > 0).map((p) => el('i', { style: `flex:${p.wert} 1 0;background:${p.farbe}` })),
        verlust && el('u', { style: `left:${(preis / kosten) * 100}%` })),
      verlust && el('p', { class: 'leise' }, 'Der rote Strich zeigt, wo der Verkaufspreis aufgebraucht ist.'),
      el('ul', {}, posten.map((p) => eintrag(p)), eintrag({ name: verlust ? 'Verlust' : 'Gewinn', text: gewinnzeile.zellen[spalte], wert: gewinn, farbe: verlust ? 'var(--rot)' : 'var(--gewinn)' }, verlust ? 'ergebnis minus' : 'ergebnis')));
  }

  /** Liegende Balken vor und nach Ads. Bei Verlusten rückt die Nulllinie nach rechts. */
  function produktbalken(produkte) {
    const werte = produkte.flatMap((p) => [p.vorAds, p.nachAds]).filter((z) => z !== null);
    if (!werte.length) return el('div', { class: 'karte leise' }, 'Noch keine Werte vorhanden.');
    const min = Math.min(0, ...werte), spanne = Math.max(0, ...werte) - min || 1;
    const ort = (z) => ((z - min) / spanne) * 100;
    const zeile = (name, z, farbe) => el('span', { class: 'liegend' }, el('small', {}, name),
      el('span', { class: 'bahn' }, z !== null && el('i', { class: z < 0 ? 'links' : null, style: `left:${ort(Math.min(z, 0))}%;width:${(Math.abs(z) / spanne) * 100}%;background:${z < 0 ? 'var(--rot)' : farbe}` }), el('u', { style: `left:${ort(0)}%` })),
      el('b', { class: z < 0 ? 'minus' : null }, mitVorzeichen(z)));
    return el('div', { class: 'karte produktbalken' }, produkte.map((p) => el('button', { type: 'button', onclick: () => oeffneProdukt(p.name) },
      el('b', {}, p.name), zeile('vor Ads', p.vorAds, 'var(--neutral)'), zeile('nach Ads', p.nachAds, 'var(--gewinn)'))));
  }

  /** Einnahmen, Ausgaben und deren Ergebnis nebeneinander. */
  const dreiwerte = (ein, aus, name, wert, zahl) => el('div', { class: 'drei' }, wertfeld('Einnahmen', ein), wertfeld('Ausgaben', aus),
    el('div', {}, el('span', {}, name), el('b', { class: vorzeichen(zahl) }, wert)));

  function buchungskarte(b) {
    const link = /^https:\/\//.test(b.belegLink || '') ? b.belegLink : /^https:\/\/\S+$/.test(b.beleg) ? b.beleg : null;
    const einnahme = b.typ === 'Einnahme';
    return el('details', { class: 'aufklappbar' },
      el('summary', {},
        el('div', {}, b.beschreibung || b.kategorie, el('small', {}, `${b.datum || 'ohne Datum'} · ${b.kategorie}`), !b.beleg && el('span', { class: 'marke-fehlt' }, 'Beleg fehlt')),
        el('div', { class: 'betrag ' + (einnahme ? 'plus' : 'minus') }, b.betrag === null ? '–' : (einnahme ? '+' : '−') + euro(b.betrag), el('small', {}, b.typ))),
      werteliste([['Beleg-Nr.', b.nr], ['Händler', b.haendler], ['Rechnungsnr. Händler', b.rechnung], ['Monat', MONATE[b.monat - 1]],
        ['Beleg', link ? el('a', { href: link, target: '_blank', rel: 'noopener noreferrer' }, link === b.beleg ? 'Beleg öffnen' : b.beleg || 'Beleg öffnen') : b.beleg], ['Hinweis', b.hinweis]].filter((z) => z[1])));
  }

  /** Hinweis, wenn die Auswertung zu einem anderen Jahr gehört (Jahr steht in "Summe 2026"). */
  function nurJahr(d) {
    const zelle = d.zeilen.flat().find((t) => /^Summe \d{4}$/.test(t));
    return zelle && jahreshinweis({ jahr: Number(zelle.slice(6)) });
  }

  function werteliste(paare) {
    return el('dl', {}, paare.map(([name, wert, notiz, gelb]) => el('div', {},
      el('dt', {}, name, typeof notiz === 'string' && notiz && el('small', {}, notiz)),
      el('dd', {}, gelb === true ? el('span', { class: 'schaetzung' }, wert) : wert))));
  }

  // ---------- Blatt allgemein darstellen ----------
  const KOPFWOERTER = ['Produkt', 'Kennzahl', 'Pro Verkauf', 'Nr.'];
  /** Zerlegt ein Blatt in Stücke: titel, text, werte (Name und Wert) und tabelle. */
  function zerlege({ zeilen, geschaetzt }) {
    const teile = [];
    let tabelle = null;
    let werte = null;
    const beende = () => {
      if (tabelle) teile.push(tabelle);
      if (werte) teile.push({ art: 'werte', werte });
      tabelle = werte = null;
    };
    zeilen.forEach((z, i) => {
      const belegt = z.filter(Boolean);
      if (!belegt.length) return beende();
      if (z[0] === 'MSTDruck' || z[0].startsWith('SCHICHT FÜR') || z[0].startsWith('Blaue Schrift')) return;
      if (belegt.length > 2 && KOPFWOERTER.includes(z[0])) {
        beende();
        let breite = z.length;
        while (!z[breite - 1]) breite--;
        tabelle = { art: 'tabelle', kopf: z.slice(0, breite), zeilen: [] };
        return;
      }
      if (belegt.length === 1 && z[0]) {
        if (tabelle && z[0].length <= 60) return tabelle.zeilen.push({ abschnitt: z[0] });
        beende();
        teile.push(z[0].length <= 60 ? { art: 'titel', text: z[0] } : { art: 'text', text: z[0].replace(/^Alle Angaben(.*?)Blaue Schrift.*$/, 'Alle Angaben$1') });
        return;
      }
      const notiz = z.slice(1).find((t) => t.length > 40 || t.startsWith('Quelle:'));
      if (tabelle && !(notiz && belegt.length <= tabelle.kopf.length / 2)) {
        tabelle.zeilen.push({ zellen: z.slice(0, tabelle.kopf.length), gelb: geschaetzt[i] });
        return;
      }
      if (tabelle) beende();
      const s = z.findIndex((t, n) => n > 0 && t && t !== notiz);
      (werte = werte || []).push([z[0], s < 0 ? '' : z[s], notiz || '', s >= 0 && geschaetzt[i][s]]);
    });
    beende();
    return teile;
  }

  // ---------- Kalkulation ----------
  const STUNDENSATZ = 'mstdruck_stundensatz'; // Nur noch für die einmalige Übernahme in die Vorgaben.
  /**
   * DHL national, online frankiert, Privatkunden. Es gilt der jüngste Stand, dessen "ab" erreicht ist. Neue Preise: einen Stand anhängen.
   * Je Marke: Name, Preis, Höchstmaße in cm, Höchstgewicht in kg, Haftung bis € (0 heißt ohne Sendungsverfolgung und Haftung).
   * Quellen: dhl.de und deutschepost.de/de/a/aenderungen2027.html, gelesen am 29.12.2026. Die Kennungen prüft src/Kalkulation.js.
   */
  const MARKEN = [
    { ab: '2026-01-01', marken: {
      'paeckchen-s': ['DHL Päckchen S', 4.19, '35 x 25 x 10', 2, 0],
      'paeckchen-m': ['DHL Päckchen M', 5.19, '60 x 30 x 15', 2, 0],
      'paket-2': ['DHL Paket bis 2 kg', 6.19, '60 x 30 x 15', 2, 500],
      'paket-5': ['DHL Paket bis 5 kg', 7.69, '120 x 60 x 60', 5, 500],
      'paket-10': ['DHL Paket bis 10 kg', 10.49, '120 x 60 x 60', 10, 500],
      'paket-20': ['DHL Paket bis 20 kg', 18.99, '120 x 60 x 60', 20, 500],
      'paket-31': ['DHL Paket bis 31,5 kg', 23.99, '120 x 60 x 60', 31.5, 500],
    } },
    { ab: '2027-01-01', marken: {
      'paeckchen-s': ['DHL Päckchen S', 4.49, '35 x 25 x 5', 1, 20],
      'paeckchen-m': ['DHL Päckchen M', 5.19, '60 x 30 x 15', 1, 20],
      'paket-2': ['DHL Paket bis 2 kg', 6.19, '60 x 30 x 15', 2, 500],
      'paket-5': ['DHL Paket bis 5 kg', 7.69, '120 x 60 x 60', 5, 500],
      'paket-10': ['DHL Paket bis 10 kg', 11.49, '120 x 60 x 60', 10, 500],
      'paket-20': ['DHL Paket bis 20 kg', 19.99, '120 x 60 x 60', 20, 500],
      'paket-31': ['DHL Paket bis 31,5 kg', 24.99, '120 x 60 x 60', 31.5, 500],
    } },
  ];
  const MARKE_STANDARD = 'paeckchen-m';
  /** Die heute in Deutschland gültigen Marken. Jedes Mal neu bestimmt, weil die App über den Jahreswechsel offen bleiben kann. */
  function gueltigeMarken() {
    const heute = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date()); // JJJJ-MM-TT
    return (MARKEN.filter((s) => s.ab <= heute).pop() || MARKEN[0]).marken;
  }
  const neuesTeil = () => ({ name: '', material: 'PLA', sorte: '', preisKg: '', menge: '', einheit: 'g', std: '', min: '' });
  const neueRechnung = () => ({ id: null, name: '', art: 'etsy', versand: true, marke: MARKE_STANDARD, teile: [neuesTeil()], stueck: '1', arbeit: '', satz: alsText(zustand.vorgaben.stundensatz), weg: 'preis', preis: '', wunsch: '', porto: '' });
  // Die Eingaben (rechnung) bleiben beim Wechsel der Reiter stehen. Zahlen stehen dort so, wie sie getippt wurden.

  /** Getippte Zahl. Leer ist null, Unlesbares NaN. "1.234" ohne Komma ist mehrdeutig und gilt deshalb als unlesbar. */
  function zahl(text) {
    const t = String(text).trim();
    if (!t) return null;
    if (/^(\d+|\d{1,3}(\.\d{3})+),\d*$/.test(t)) return Number(t.replace(/\./g, '').replace(',', '.'));
    return /^\d+(\.\d{1,2})?$/.test(t) ? Number(t) : NaN;
  }
  const alsText = (z) => (z === null || z === undefined ? '' : z.toLocaleString('de-DE', { useGrouping: false, maximumFractionDigits: 4 }));
  let rechnung = neueRechnung();
  let ungespeichert = false;
  let unberuehrt = true; // Solange nichts eingegeben oder geöffnet ist, folgt der Stundensatz den Vorgaben.

  /**
   * Rechnet wie das Blatt "2 Kalkulation", dazu gewählte Paketmarke, Arbeitszeit, Stückzahl und der Weg vom Wunschgewinn zum Preis.
   * Alle Beträge gelten für die ganze Bestellung, preis je Stück. fehlt: Sätze ohne Wert. falsch: unlesbare Eingaben.
   */
  function kalkuliere(r, saetze) {
    const fehlt = new Set(), falsch = [];
    const satz = (id) => {
      const s = saetze.find((x) => x.id === id);
      if (!s || s.wert === null) fehlt.add(s ? `${s.name} (Blatt "${s.blatt}")` : id);
      return s && s.wert !== null ? s.wert : 0;
    };
    const lies = (text, name) => {
      const z = zahl(text);
      if (Number.isNaN(z)) falsch.push(name);
      return z || 0;
    };
    const stueck = lies(r.stueck, 'Stückzahl');
    if (!Number.isNaN(zahl(r.stueck)) && !(Number.isInteger(stueck) && stueck >= 1)) falsch.push('Stückzahl');
    let filament = 0, gramm = 0, stunden = 0;
    r.teile.forEach((t, i) => {
      const name = t.name.trim() || `Bauteil ${i + 1}`;
      const menge = lies(t.menge, `Menge bei ${name}`);
      stunden += lies(t.std, `Stunden bei ${name}`) + lies(t.min, `Minuten bei ${name}`) / 60;
      const kg = t.material === 'andere' ? lies(t.preisKg, `Preis je kg bei ${name}`) : 0;
      if (!menge) return;
      if (t.material === 'andere' && zahl(t.preisKg) === null) falsch.push(`Preis je kg bei ${name}`);
      const g = t.einheit === 'm' ? menge * satz('gramm') : menge;
      gramm += g;
      filament += (g / 1000) * (t.material === 'PLA' ? satz('pla') : t.material === 'TPU' ? satz('tpu') : kg);
    });
    const etsy = r.art === 'etsy', versand = etsy && r.versand;
    const minuten = lies(r.arbeit, 'Arbeitszeit'), stundensatz = lies(r.satz, 'Stundensatz');
    const porto = versand ? lies(r.porto, 'Versand vom Käufer') : 0;
    const posten = [
      { name: 'Filament', wert: filament * stueck, farbe: KOSTENFARBEN[0] },
      { name: 'Etsy-Gebühren', wert: 0, farbe: KOSTENFARBEN[1] },
      { name: 'Paketmarke', wert: versand ? gueltigeMarken()[r.marke][1] : 0, farbe: KOSTENFARBEN[2] },
      { name: 'Verpackung', wert: versand ? satz('verpackung') : 0, farbe: KOSTENFARBEN[3] },
      { name: 'Strom und Verschleiß', wert: stunden ? stunden * stueck * satz('strom') : 0, farbe: KOSTENFARBEN[4] },
      { name: 'Arbeitszeit', wert: (minuten / 60) * stundensatz, farbe: 'var(--neutral)' },
    ];
    const anteil = etsy ? satz('transaktion') + satz('zahlungAnteil') : 0;
    const fest = etsy ? satz('zahlungFest') + stueck * satz('einstellen') : 0;
    const eingabe = r.weg === 'preis' ? lies(r.preis, 'Preis') : lies(r.wunsch, 'Wunschgewinn');
    const offen = zahl(r[r.weg === 'preis' ? 'preis' : 'wunsch']) === null; // Noch kein Preis oder Wunschgewinn.
    let preis = null;
    if (!offen) {
      const ohneAnteil = posten.reduce((s, p) => s + p.wert, 0) + fest;
      // Die Prozente fallen auf den Preis selbst an, deshalb teilen statt aufschlagen. Auf ganze Cent aufrunden, damit der Wunschgewinn erreicht wird.
      preis = r.weg === 'preis' ? eingabe : Math.max(0, Math.ceil((((eingabe + ohneAnteil) / (1 - anteil) - porto) / stueck) * 100 - 1e-6) / 100);
    }
    const einnahme = preis === null ? null : preis * stueck + porto;
    posten[1].wert = etsy ? fest + anteil * (einnahme || 0) : 0;
    const kosten = posten.reduce((s, p) => s + p.wert, 0);
    return { fehlt: [...fehlt], falsch: [...new Set(falsch)], posten, kosten, preis, einnahme, gewinn: einnahme === null ? null : einnahme - kosten, stueck, gramm: gramm * stueck, stunden: stunden * stueck, minuten, stundensatz, etsy };
  }

  /** Ergebnis als Karten. Fehlt ein Satz oder ist eine Eingabe unlesbar, gibt es bewusst keine Zahl. */
  function ergebnis(r, saetze) {
    const e = kalkuliere(r, saetze);
    if (e.fehlt.length || e.falsch.length) {
      return [
        e.fehlt.length > 0 && el('div', { class: 'karte fehler' }, el('p', {}, el('b', {}, 'Kein Ergebnis, weil Sätze fehlen:')), el('ul', {}, e.fehlt.map((n) => el('li', {}, n))),
          el('p', { class: 'leise' }, 'Die Zeile fehlt in der Produktübersicht, ist leer, keine gültige Zahl oder kommt mehrfach vor. Bitte dort prüfen und danach im Menü auf ↻ tippen.')),
        e.falsch.length > 0 && el('p', { class: 'hinweis' }, `Bitte prüfe: ${e.falsch.join(', ')}. Schreibe Zahlen mit Komma und ohne Tausenderpunkt.`),
      ];
    }
    const mehrere = e.stueck > 1;
    const spitze = e.preis === null ? ['Kosten', e.kosten] : r.weg === 'gewinn' ? [mehrere ? 'Nötiger Preis je Stück' : 'Nötiger Preis', e.preis] : [e.gewinn < 0 ? 'Verlust' : mehrere ? 'Gewinn gesamt' : 'Gewinn', e.gewinn];
    const luecke = [!e.gramm && 'das Gewicht', !e.stunden && 'die Druckzeit'].filter(Boolean);
    return [
      el('div', { class: 'haupt' }, el('div', { class: 'spitze' }, el('span', {}, spitze[0]), el('b', {}, euro(spitze[1])))),
      luecke.length > 0 && el('p', { class: 'hinweis' }, `Noch nicht enthalten: ${luecke.join(' und ')}.`),
      e.preis === null && el('p', { class: 'leise' }, `${r.weg === 'preis' ? 'Gib einen Preis ein, dann siehst du den Gewinn.' : 'Gib einen Wunschgewinn ein, dann siehst du den nötigen Preis.'}${e.etsy ? ' Bis dahin fehlen die prozentualen Etsy-Gebühren in den Kosten.' : ''}`),
      e.minuten > 0 && !e.stundensatz && el('p', { class: 'hinweis' }, 'Die Arbeitszeit zählt nicht mit, weil kein Stundensatz eingetragen ist.'),
      e.preis !== null && el('div', { class: 'werte' },
        wertfeld(mehrere ? 'Einnahme gesamt' : 'Einnahme', euro(e.einnahme)), wertfeld(mehrere ? 'Kosten gesamt' : 'Kosten', euro(e.kosten)),
        wertfeld(mehrere ? 'Gewinn gesamt' : 'Gewinn', euro(e.gewinn)), wertfeld('Gewinn vom Umsatz', prozent(e.gewinn, e.einnahme))),
      mehrere && el('p', { class: 'leise' }, `Je Stück: ${euro(e.kosten / e.stueck)} Kosten${e.gewinn === null ? '' : `, ${euro(e.gewinn / e.stueck)} Gewinn`}.`),
      r.weg === 'gewinn' && e.preis !== null && el('p', { class: 'leise' }, 'Der Preis ist auf den nächsten Cent aufgerundet.'),
      r.art === 'privat' && e.gewinn > 0.004 && el('p', { class: 'hinweis' }, 'Einnahme in der Buchhaltung erfassen.'),
      e.kosten > 0 && el('div', { class: 'karte preis' }, el('h3', {}, 'Kosten'),
        el('div', { class: 'preisbalken', 'aria-hidden': 'true' }, e.posten.filter((p) => p.wert > 0).map((p) => el('i', { style: `flex:${p.wert} 1 0;background:${p.farbe}` }))),
        el('ul', {}, e.posten.filter((p) => p.wert > 0).map((p) => el('li', {}, el('span', {}, el('i', { style: `background:${p.farbe}` }), p.name), el('b', {}, euro(p.wert)), el('small', {}, prozent(p.wert, e.kosten)))),
          el('li', { class: 'ergebnis' }, el('span', {}, 'Kosten gesamt'), el('b', {}, euro(e.kosten)), el('small', {}, ''))),
        el('p', { class: 'leise' }, `${alsText(Math.round(e.gramm * 10) / 10)} g Filament, ${alsText(Math.round(e.stunden * 100) / 100)} Druckstunden${mehrere ? ` für ${e.stueck} Stück` : ''}.`)),
    ];
  }

  /** Knopf, der vor dem Ausführen nachfragt, wenn noetig() es verlangt. Der zweite Tipp bestätigt. */
  function sicherKnopf(text, frage, tue, noetig = () => true) {
    let sicher = false;
    const setze = (an) => { sicher = an; knopf.textContent = an ? frage : text; };
    const knopf = el('button', { class: 'knopf hell', type: 'button', onblur: () => setze(false), onclick: () => {
      if (!sicher && noetig()) return setze(true);
      setze(false);
      tue(knopf);
    } }, text);
    return knopf;
  }

  /** Deckblatt der Kalkulation. Nur das Ergebnis wird beim Tippen neu gezeichnet, die Felder behalten so den Cursor. */
  function rechnerAnsicht({ saetze }) {
    const r = rechnung;
    const ausgabe = el('div'), teile = el('div'), etsyFelder = el('div'), wegFelder = el('div'), speicherblock = el('div');
    const meldung = el('p', { class: 'leise', role: 'status' });
    const rechne = () => ausgabe.replaceChildren(...ergebnis(r, saetze).filter(Boolean));
    const geaendert = () => { ungespeichert = true; unberuehrt = false; rechne(); };
    const eingabe = (ziel, name, attribute = {}) => el('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', value: ziel[name], ...attribute, oninput: (e) => {
      ziel[name] = e.target.value;
      if (e.target.inputMode === 'decimal') e.target.setAttribute('aria-invalid', String(Number.isNaN(zahl(ziel[name]))));
      geaendert();
    } });
    const feld = (text, ...inhalt) => el('label', { class: 'feld' }, el('span', {}, text), inhalt);
    const textfeld = { inputmode: 'text', maxlength: 60 };
    const auswahl = (ziel, name, werte, danach = () => {}, titel) => el('select', { 'aria-label': titel, onchange: (e) => { ziel[name] = e.target.value; danach(); geaendert(); } },
      werte.map(([wert, text]) => el('option', { value: wert, selected: ziel[name] === wert }, text)));
    const umschalter = (titel, name, werte, danach) => {
      const block = el('div', { class: 'schalter', role: 'group', 'aria-label': titel }, werte.map(([wert, text]) => el('button', { type: 'button', value: wert, onclick: () => { r[name] = wert; markiere(); danach(); geaendert(); } }, text)));
      const markiere = () => block.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.value === r[name])));
      markiere();
      return block;
    };

    const markenwahl = () => {
      const marken = gueltigeMarken();
      const angaben = el('p', { class: 'leise' });
      const beschreibe = () => {
        const [, , masse, kg, haftung] = gueltigeMarken()[r.marke];
        angaben.textContent = `Höchstens ${masse} cm, bis ${alsText(kg)} kg, ${haftung ? `mit Sendungsverfolgung, Haftung bis ${haftung} €` : 'ohne Sendungsverfolgung'}.`;
      };
      beschreibe();
      return el('div', { class: 'karte marke', hidden: !r.versand }, feld('Paketmarke', auswahl(r, 'marke', Object.entries(marken).map(([id, [name, preis]]) => [id, `${name}, ${euro(preis)}`]), beschreibe)),
        angaben, el('p', { class: 'leise' }, 'Online-Preise, Stand 29.12.2026. In der Filiale teurer.'));
    };
    const zeichneEtsy = () => {
      if (r.art !== 'etsy') return etsyFelder.replaceChildren(el('p', { class: 'leise' }, 'Ohne Paketmarke, Verpackung und Etsy-Gebühren.'));
      const marke = markenwahl();
      etsyFelder.replaceChildren(el('label', { class: 'haken' }, el('input', { type: 'checkbox', checked: r.versand, onchange: (e) => { r.versand = e.target.checked; marke.hidden = !r.versand; zeichneWeg(); geaendert(); } }), 'mit Versand (Paketmarke und Verpackung)'), marke);
    };
    const zeichneWeg = () => wegFelder.replaceChildren(el('div', { class: 'karte felder' },
      r.weg === 'preis' ? feld('Preis je Stück (€)', eingabe(r, 'preis')) : feld('Wunschgewinn gesamt (€)', eingabe(r, 'wunsch')),
      r.art === 'etsy' && r.versand ? feld('Versand, vom Käufer gezahlt (€)', eingabe(r, 'porto', { placeholder: '0' })) : ''));
    const zeichneTeile = () => teile.replaceChildren(...r.teile.map((t, i) => {
      const andere = el('div', { class: 'felder ganz', hidden: t.material !== 'andere' }, feld('Welches Material?', eingabe(t, 'sorte', { ...textfeld, placeholder: 'z. B. PETG' })), feld('Preis je kg (€)', eingabe(t, 'preisKg')));
      return el('div', { class: 'karte felder', role: 'group', 'aria-label': `Bauteil ${i + 1}` },
        feld(`Bauteil ${i + 1}`, eingabe(t, 'name', { ...textfeld, placeholder: 'z. B. Box' })),
        feld('Material', auswahl(t, 'material', [['PLA', 'PLA'], ['TPU', 'TPU'], ['andere', 'Anderes']], () => { andere.hidden = t.material !== 'andere'; })),
        andere,
        el('div', { class: 'feld' }, el('span', {}, t.einheit === 'm' ? 'Länge' : 'Gewicht'), el('div', { class: 'paar' }, eingabe(t, 'menge', { 'aria-label': `Menge Bauteil ${i + 1}` }),
          auswahl(t, 'einheit', [['g', 'g'], ['m', 'm']], zeichneTeile, 'Gramm oder Meter'))),
        el('div', { class: 'feld' }, el('span', {}, 'Druckzeit (Std. : Min.)'), el('div', { class: 'paar' }, eingabe(t, 'std', { 'aria-label': `Stunden Bauteil ${i + 1}`, placeholder: 'Std.' }), eingabe(t, 'min', { 'aria-label': `Minuten Bauteil ${i + 1}`, placeholder: 'Min.' }))),
        r.teile.length > 1 && el('button', { class: 'entfernen', type: 'button', 'aria-label': `Bauteil ${i + 1} entfernen`, onclick: () => { r.teile.splice(i, 1); zeichneTeile(); geaendert(); } }, 'Entfernen'));
    }));

    const datei = el('input', { type: 'file', class: 'verdeckt', onchange: async () => {
      const [f] = datei.files;
      if (!f) return;
      meldung.className = 'leise';
      meldung.textContent = 'Datei wird gelesen …';
      try {
        const platten = await lies3mf(f);
        const neue = platten.flatMap((p) => p.teile);
        const vorhanden = r.teile.filter((t) => t.name || t.menge || t.std || t.min);
        if (vorhanden.length + neue.length > 50) throw new Error('Mehr als 50 Bauteile sind nicht möglich.');
        r.teile = [...vorhanden, ...neue];
        if (r === rechnung && !ausgabe.isConnected) return zeige(); // Die Ansicht wurde inzwischen neu gezeichnet.
        zeichneTeile();
        geaendert();
        meldung.textContent = `Übernommen aus "${f.name}": ${platten.length === 1 ? '1 Platte' : `${platten.length} Platten`}. Die Werte gelten für 1 Stück und bleiben änderbar.${
          neue.some((t) => t.material === 'andere') ? ' Bitte trage beim anderen Material den Preis je kg ein.' : ''}`;
      } catch (x) {
        meldung.className = 'hinweis';
        meldung.textContent = x instanceof Lesefehler || x.message.startsWith('Mehr als') ? x.message : 'Die Datei konnte nicht gelesen werden. Liegt sie in Google Drive oder iCloud, lade sie zuerst auf das Gerät und versuche es noch einmal.';
      } finally {
        datei.value = ''; // Sonst löst dieselbe Datei kein zweites Mal aus.
      }
    } });

    const leeren = () => { rechnung = neueRechnung(); ungespeichert = false; unberuehrt = true; zeige(); };
    zeichneEtsy();
    zeichneWeg();
    zeichneTeile();
    rechne();
    zeichneSpeicher(speicherblock, r);
    const anzeige = (s) => (s.wert === null ? 'fehlt' : s.art === 'prozent' ? s.wert.toLocaleString('de-DE', { style: 'percent', maximumFractionDigits: 2 }) : s.art === 'gramm' ? `${alsText(s.wert)} g` : euro(s.wert));
    const benutzt = saetze.filter((s) => s.id !== 'paketmarke'); // Die Paketmarke wird oben gewählt.
    return [
      umschalter('Art der Kalkulation', 'art', [['etsy', 'Etsy-Bestellung'], ['privat', 'Privat']], () => { zeichneEtsy(); zeichneWeg(); }),
      etsyFelder,
      el('h2', {}, 'Bauteile für 1 Stück'), teile,
      el('div', { class: 'knoepfe' }, el('button', { class: 'knopf hell', type: 'button', onclick: () => { if (r.teile.length >= 50) return; r.teile.push(neuesTeil()); zeichneTeile(); geaendert(); } }, 'Bauteil hinzufügen'),
        el('label', { class: 'knopf hell' }, datei, 'Datei einlesen')),
      meldung,
      el('p', { class: 'leise' }, 'Einlesen geht mit geslicten Dateien aus Bambu Studio (".gcode.3mf"). Die Datei bleibt auf deinem Gerät.'),
      el('h2', {}, 'Bestellung'),
      el('div', { class: 'karte felder' }, feld('Stückzahl', eingabe(r, 'stueck')), feld('Arbeitszeit gesamt (Min.)', eingabe(r, 'arbeit')), feld('Stundensatz (€)', eingabe(r, 'satz', { placeholder: 'darf leer sein' }))),
      umschalter('Rechenweg', 'weg', [['preis', 'Preis → Gewinn'], ['gewinn', 'Wunschgewinn → Preis']], zeichneWeg),
      wegFelder,
      el('h2', {}, 'Ergebnis'), ausgabe,
      klappe('Verwendete Sätze', werteliste(benutzt.map((s) => [s.name, anzeige(s), '', s.geschaetzt])),
        benutzt.some((s) => s.geschaetzt) && el('p', { class: 'leise' }, el('span', { class: 'schaetzung' }, 'Gelb'), ' = Schätzung, bitte prüfen.'),
        el('p', { class: 'leise' }, 'Aus deiner Produktübersicht, Blätter "2 Kalkulation" und "1 Produktdaten". Etsys Prozente gelten für Preis und Versand vom Käufer, die Einstellgebühr je Stück. Die Paketmarke wählst du oben. Etsy Ads sind nicht enthalten.')),
      el('h2', {}, 'Speichern'), speicherblock,
      sicherKnopf('Neue Kalkulation', 'Eingaben verwerfen?', leeren, () => ungespeichert),
      el('div', { class: 'abstand' }, wege(REITER.find((x) => x.id === 'kostenrechner'))),
    ];
  }

  /** Name, Speichern und die Liste der gespeicherten Kalkulationen. */
  function zeichneSpeicher(block, r) {
    const status = el('p', { class: 'leise', role: 'status' });
    const liste = el('div');
    let alle = null;
    const gleich = () => alle && alle.find((k) => k.name.toLowerCase() === r.name.trim().toLowerCase());
    const name = el('input', { type: 'text', maxlength: 60, autocomplete: 'off', value: r.name, 'aria-label': 'Name der Kalkulation', placeholder: 'Name, z. B. Rillenbox Single', oninput: () => { r.name = name.value; } });
    /** Führt eine Änderung am Server aus und zeigt danach dessen Liste. */
    const sende = async (knopf, aktion, werte, fertig) => {
      knopf.disabled = true;
      status.textContent = 'Einen Moment …';
      try {
        const d = await server(aktion, werte);
        speicher.set('kalkulationen', Promise.resolve(d));
        alle = d.kalkulationen;
        zeichne();
        status.textContent = fertig;
        return true;
      } catch (f) {
        status.textContent = f.message;
        return false;
      } finally {
        knopf.disabled = false;
      }
    };
    const speichern = sicherKnopf('Speichern', 'Vorhandene überschreiben?', async (knopf) => {
      const titel = r.name.trim();
      if (!titel) { status.textContent = 'Bitte gib zuerst einen Namen ein.'; return name.focus(); }
      const n = (text) => zahl(text);
      const werte = { name: titel, art: r.art, versand: r.versand, marke: r.marke, weg: r.weg, stueck: n(r.stueck), arbeit: n(r.arbeit), satz: n(r.satz), preis: n(r.preis), wunsch: n(r.wunsch), porto: n(r.porto),
        teile: r.teile.map((t) => ({ ...t, preisKg: n(t.preisKg), menge: n(t.menge), std: n(t.std), min: n(t.min) })) };
      // JSON macht aus NaN ein leeres Feld. Eine unlesbare Zahl darf aber nicht still verloren gehen.
      if ([werte, ...werte.teile].some((o) => Object.values(o).some(Number.isNaN))) { status.textContent = 'Nicht gespeichert: Eine Zahl ist nicht lesbar. Bitte prüfe die Felder mit rotem Rand.'; return; }
      const vorhanden = gleich();
      ungespeichert = false;
      if (!await sende(knopf, 'kalkulationSpeichern', { id: vorhanden ? vorhanden.id : null, eingabe: werte }, `"${titel}" ist gespeichert.`)) ungespeichert = true;
    }, () => Boolean(gleich()));
    const oeffne = (k) => {
      rechnung = { ...neueRechnung(), name: k.name, art: k.art, versand: k.versand, marke: k.marke in gueltigeMarken() ? k.marke : MARKE_STANDARD, weg: k.weg, stueck: alsText(k.stueck), arbeit: alsText(k.arbeit), satz: alsText(k.satz), preis: alsText(k.preis), wunsch: alsText(k.wunsch), porto: alsText(k.porto),
        teile: k.teile.map((t) => ({ ...t, preisKg: alsText(t.preisKg), menge: alsText(t.menge), std: alsText(t.std), min: alsText(t.min) })) };
      ungespeichert = false;
      unberuehrt = false;
      zeige();
    };
    const zeichne = () => liste.replaceChildren(...(alle.length ? alle.map((k) => el('div', { class: 'karte gespeichert' },
      el('div', {}, el('b', {}, k.name), el('small', {}, `${k.art === 'etsy' ? 'Etsy' : 'Privat'} · ${new Date(k.zeit).toLocaleDateString('de-DE')}`)),
      sicherKnopf('Öffnen', 'Eingaben verwerfen?', () => oeffne(k), () => ungespeichert),
      sicherKnopf('Löschen', 'Wirklich löschen?', (knopf) => sende(knopf, 'kalkulationLoeschen', { id: k.id }, `"${k.name}" ist gelöscht.`)))) : [el('p', { class: 'leise' }, 'Noch nichts gespeichert.')]));
    liste.append(el('p', { class: 'leise' }, 'Gespeicherte Kalkulationen werden geladen …'));
    // Erst nach dem Laden ist bekannt, welche Namen es schon gibt.
    speichern.disabled = true;
    const lade = () => hole('kalkulationen').then((d) => { alle = d.kalkulationen; speichern.disabled = false; zeichne(); })
      .catch((f) => liste.replaceChildren(fehlerkarte('Die gespeicherten Kalkulationen konnten nicht geladen werden.', f), el('button', { class: 'knopf hell', type: 'button', onclick: lade }, 'Erneut versuchen')));
    lade();
    block.replaceChildren(el('div', { class: 'eingabe' }, name, speichern), status, liste, el('p', { class: 'leise' }, 'Gespeichert werden deine Eingaben. Beim Öffnen rechnet die App mit den aktuellen Sätzen.'));
  }

  // ---------- Datei aus Bambu Studio ----------
  class Lesefehler extends Error {}
  const KEINE_3MF = 'Das ist keine lesbare 3MF-Datei. Wähle eine Datei mit der Endung ".gcode.3mf" aus Bambu Studio.';
  const NICHT_GESLICT = 'In dieser Datei stehen kein Gewicht und keine Druckzeit. Slice das Modell in Bambu Studio und exportiere dort die geslicte Datei (Endung ".gcode.3mf"). Eine normal gespeicherte Projektdatei reicht nicht.';

  /**
   * Liest Gewicht, Druckzeit und Material je Platte. Eine 3MF-Datei ist ein ZIP-Archiv, gebraucht wird nur "Metadata/slice_info.config".
   * Vom Rest wird nichts geladen, auch große Dateien gehen deshalb schnell. Liefert [{ teile }] mit Bauteilen für den Rechner.
   */
  async function lies3mf(datei) {
    const xml = await liesAusZip(datei, 'Metadata/slice_info.config', 2e6);
    if (xml === null) throw new Lesefehler(NICHT_GESLICT);
    const dokument = new DOMParser().parseFromString(xml, 'application/xml');
    if (dokument.querySelector('parsererror')) throw new Lesefehler('Die Angaben zum Druck in dieser Datei sind beschädigt.');
    const platten = [...dokument.querySelectorAll('plate')];
    if (!platten.length) throw new Lesefehler(NICHT_GESLICT);
    const wert = (text) => { const z = text ? Number(text) : NaN; return z >= 0 && z < 1e6 ? z : null; };
    return platten.map((platte, i) => {
      const angabe = (name) => { const m = [...platte.querySelectorAll('metadata')].find((x) => x.getAttribute('key') === name); return m ? m.getAttribute('value') : null; };
      const sekunden = wert(angabe('prediction'));
      const filamente = [...platte.querySelectorAll('filament')].map((f) => ({ typ: (f.getAttribute('type') || '').trim(), g: wert(f.getAttribute('used_g')), m: wert(f.getAttribute('used_m')) })).filter((f) => f.g || f.m);
      if (!sekunden || !filamente.length) throw new Lesefehler(`Bei Platte ${i + 1} fehlen Gewicht oder Druckzeit. Bitte slice in Bambu Studio alle Platten neu und exportiere die Datei noch einmal.`);
      const objekte = [...new Set([...platte.querySelectorAll('object')].map((o) => (o.getAttribute('name') || '').replace(/\.(stl|step|stp|3mf|obj)$/i, '').trim()).filter(Boolean))];
      const name = objekte.length === 1 ? objekte[0] : `Platte ${angabe('index') || i + 1}`;
      const minuten = Math.round(sekunden / 6) / 10;
      return { teile: filamente.map((f, n) => {
        const material = f.typ.toUpperCase() === 'PLA' ? 'PLA' : /^TPU/i.test(f.typ) ? 'TPU' : 'andere';
        return { ...neuesTeil(), name: (filamente.length > 1 ? `${name.slice(0, 44)}, Filament ${n + 1}` : name).slice(0, 60), material, sorte: material === 'andere' ? f.typ.slice(0, 60) : '',
          menge: alsText(f.g || f.m), einheit: f.g ? 'g' : 'm',
          std: n ? '' : alsText(Math.floor(minuten / 60)), min: n ? '' : alsText(Math.round((minuten % 60) * 10) / 10) }; // Die Druckzeit gilt für die ganze Platte und zählt nur einmal.
      }) };
    });
  }

  /** Text einer Datei im ZIP-Archiv, null, wenn sie fehlt. grenze: höchste Größe in Byte, auch nach dem Entpacken. */
  async function liesAusZip(datei, gesucht, grenze) {
    const lies = async (von, laenge) => {
      if (!(von >= 0) || !(laenge >= 0) || von + laenge > datei.size) throw new Lesefehler(KEINE_3MF);
      return new DataView(await datei.slice(von, von + laenge).arrayBuffer());
    };
    const lang = (d, i) => Number(d.getBigUint64(i, true));
    const VOLL = 0xffffffff; // Der echte Wert steht dann im Zusatz für große Archive (ZIP64).
    // Das Verzeichnis steht am Ende, dahinter höchstens noch ein Kommentar.
    const beginn = Math.max(0, datei.size - 65557);
    const ende = await lies(beginn, datei.size - beginn);
    let e = ende.byteLength - 22;
    while (e >= 0 && ende.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Lesefehler(KEINE_3MF);
    let groesse = ende.getUint32(e + 12, true), ort = ende.getUint32(e + 16, true);
    if (e >= 20 && ende.getUint32(e - 20, true) === 0x07064b50) {
      const z = await lies(lang(ende, e - 12), 56);
      if (z.getUint32(0, true) !== 0x06064b50) throw new Lesefehler(KEINE_3MF);
      groesse = lang(z, 40);
      ort = lang(z, 48);
    }
    if (groesse > 2e7) throw new Lesefehler(KEINE_3MF);
    const v = await lies(ort, groesse);
    for (let i = 0; i < v.byteLength;) {
      if (i + 46 > v.byteLength || v.getUint32(i, true) !== 0x02014b50) throw new Lesefehler(KEINE_3MF);
      const n = v.getUint16(i + 28, true), zusatz = v.getUint16(i + 30, true), kommentar = v.getUint16(i + 32, true);
      if (i + 46 + n + zusatz > v.byteLength) throw new Lesefehler(KEINE_3MF);
      const name = new TextDecoder().decode(new Uint8Array(v.buffer, i + 46, n)).replace(/\\/g, '/').replace(/^\//, '');
      if (name.toLowerCase() === gesucht.toLowerCase()) {
        const art = v.getUint16(i + 10, true);
        const werte = [v.getUint32(i + 24, true), v.getUint32(i + 20, true), v.getUint32(i + 42, true)]; // Größe entpackt, gepackt, Ort
        for (let p = i + 46 + n; p + 4 <= i + 46 + n + zusatz; p += 4 + v.getUint16(p + 2, true)) {
          if (v.getUint16(p, true) !== 1) continue;
          const bis = Math.min(p + 4 + v.getUint16(p + 2, true), i + 46 + n + zusatz);
          let q = p + 4;
          werte.forEach((w, k) => { if (w === VOLL && q + 8 <= bis) { werte[k] = lang(v, q); q += 8; } });
        }
        if ((v.getUint16(i + 8, true) & 1) || ![0, 8].includes(art) || werte[1] > grenze) throw new Lesefehler(KEINE_3MF);
        const kopf = await lies(werte[2], 30);
        if (kopf.getUint32(0, true) !== 0x04034b50) throw new Lesefehler(KEINE_3MF);
        const start = werte[2] + 30 + kopf.getUint16(26, true) + kopf.getUint16(28, true);
        const roh = await lies(start, werte[1]);
        return new TextDecoder().decode(art === 0 ? roh : await entpacke(roh, grenze));
      }
      i += 46 + n + zusatz + kommentar;
    }
    return null;
  }

  /** Entpackt mit den Mitteln des Browsers und bricht ab, sobald mehr als grenze Byte herauskommen. */
  async function entpacke(roh, grenze) {
    let strom;
    try {
      strom = new DecompressionStream('deflate-raw');
    } catch (f) {
      throw new Lesefehler('Dieses Gerät kann die Datei nicht entpacken. Nötig ist iOS 16.4 oder neuer. Du kannst die Werte von Hand eintragen.');
    }
    const leser = new Blob([roh]).stream().pipeThrough(strom).getReader();
    const stuecke = [];
    let summe = 0;
    try {
      for (let s = await leser.read(); !s.done; s = await leser.read()) {
        summe += s.value.byteLength;
        if (summe > grenze) { leser.cancel().catch(() => {}); break; }
        stuecke.push(s.value);
      }
    } catch (f) {
      throw new Lesefehler('Diese Datei ist beschädigt und lässt sich nicht entpacken.');
    }
    if (summe > grenze) throw new Lesefehler(KEINE_3MF);
    return new Uint8Array(await new Blob(stuecke).arrayBuffer());
  }

  // ---------- Deckungsbeitrag ----------
  /** Ganzes Blatt als Karten. Bei "Pro Verkauf" steht jede Spalte für ein Produkt. */
  function blattkarten(blatt) {
    const teile = zerlege(blatt).flatMap((t) => {
      if (t.art === 'tabelle') return t.kopf[0] === 'Pro Verkauf' ? spaltenkarten(t) : zeilenkarten(t);
      return t.art === 'werte' ? [el('div', { class: 'karte' }, werteliste(t.werte))] : [t.art === 'titel' ? el('h2', {}, t.text) : el('p', { class: 'leise' }, t.text)];
    });
    if (blatt.geschaetzt.some((z, i) => z.some((g, s) => g && blatt.zeilen[i][s]))) teile.splice(1, 0, el('p', { class: 'leise' }, el('span', { class: 'schaetzung' }, 'Gelb'), ' = Schätzung, bitte prüfen.'));
    return teile;
  }
  function spaltenkarten(t) {
    const zeilen = t.zeilen.filter((z) => z.zellen);
    const beitrag = zeilen.find((z) => z.zellen[0].startsWith('Deckungsbeitrag pro Verkauf'));
    return [el('h2', {}, 'Pro Verkauf'), ...t.kopf.slice(1).map((name, i) => el('details', { class: 'aufklappbar' },
      el('summary', {}, el('div', {}, el('b', {}, name)), beitrag && el('div', { class: 'betrag ' + (vorzeichen(alsZahl(beitrag.zellen[i + 1])) || '') }, beitrag.zellen[i + 1], el('small', {}, 'vor Werbung'))),
      werteliste(zeilen.filter((z) => z.zellen[i + 1]).map((z) => [z.zellen[0], z.zellen[i + 1], '', z.gelb[i + 1]]))))];
  }

  // ---------- Diagramme ----------
  const REIHE = {
    einnahmen: { id: 'einnahmen', name: 'Einnahmen', farbe: 'var(--einnahmen)' },
    ausgaben: { id: 'ausgaben', name: 'Ausgaben', farbe: 'var(--ausgaben)' },
    ads: { id: 'ads', name: 'Etsy Ads', farbe: 'var(--ads)' },
    gewinn: { id: 'gewinn', name: 'Gewinn', farbe: 'var(--gewinn)' },
  };
  const monatsdiagramm = (monate, balken, linie) => diagramm(monate, balken, linie, (n) => n.slice(0, 1));

  /** optionen: ganzzahl (Achse ohne Nachkommastellen), titel, farbe und text (Ablesung) je Punkt. Der Wert null gilt als fehlend. */
  function diagramm(punkte, balken, linie, kurz, optionen = {}) {
    const reihen = linie ? [...balken, linie] : balken;
    const alle = punkte.flatMap((p) => reihen.map((r) => p[r.id] || 0));
    if (!alle.some(Boolean)) return el('div', { class: 'karte leise' }, 'Noch keine Werte vorhanden.');
    const B = 340, H = 220, links = 42, oben = 10, unten = 32;
    const schritt = Math.max(schrittweite(Math.max(...alle, 0) - Math.min(...alle, 0)), optionen.ganzzahl ? 1 : 0);
    const max = Math.ceil(Math.max(...alle, 0) / schritt) * schritt;
    const min = Math.floor(Math.min(...alle, 0) / schritt) * schritt;
    const y = (v) => oben + ((max - v) / (max - min)) * (H - oben - unten);
    const feld = (B - links) / punkte.length;
    const breite = Math.min(22, (feld - 5) / balken.length - 1);
    const mitte = (i) => links + feld * (i + 0.5);
    const bild = svg('svg', { viewBox: `0 0 ${B} ${H}`, role: 'group', 'aria-label': reihen.map((r) => r.name).join(', ') });

    for (let n = Math.round(min / schritt); n <= Math.round(max / schritt); n++) {
      const v = n * schritt;
      bild.append(svg('line', { x1: links, x2: B, y1: y(v), y2: y(v), stroke: n ? 'var(--linie)' : 'var(--leise)', 'stroke-width': 1 }),
        svg('text', { x: links - 5, y: y(v) + 4, 'text-anchor': 'end' }, v.toLocaleString('de-DE')));
    }
    const auswahl = svg('rect', { y: oben, width: feld, height: H - oben - unten, fill: 'var(--text)', opacity: 0.07 });
    bild.append(auswahl);
    punkte.forEach((p, i) => {
      balken.forEach((r, n) => {
        const v = p[r.id] || 0;
        if (p[r.id] === null && optionen.titel) bild.append(svg('text', { x: mitte(i), y: y(0) - 5, 'text-anchor': 'middle' }, 'k. D.'));
        if (!v) return;
        const x = mitte(i) + (n - balken.length / 2) * (breite + 1);
        const h = Math.abs(y(v) - y(0));
        const rund = Math.min(4, h, breite / 2);
        const s = v > 0 ? -1 : 1;
        bild.append(svg('path', { fill: optionen.farbe ? optionen.farbe(p) : r.farbe, d: `M${x} ${y(0)}v${s * (h - rund)}q0 ${s * rund} ${rund} ${s * rund}h${breite - 2 * rund}q${rund} 0 ${rund} ${-s * rund}v${-s * (h - rund)}z` }));
      });
      const woerter = kurz(p.name).split(' ');
      woerter.forEach((w, n) => bild.append(svg('text', { x: mitte(i), y: H - unten + 14 + n * 12, 'text-anchor': 'middle' }, w)));
    });
    if (linie) {
      bild.append(svg('polyline', { points: punkte.map((p, i) => `${mitte(i)},${y(p[linie.id] || 0)}`).join(' '), fill: 'none', stroke: linie.farbe, 'stroke-width': 2, 'stroke-linejoin': 'round' }));
      punkte.forEach((p, i) => bild.append(svg('circle', { cx: mitte(i), cy: y(p[linie.id] || 0), r: 4, fill: linie.farbe, stroke: 'var(--flaeche)', 'stroke-width': 2 })));
    }

    const ablesung = el('div', { class: 'ablesung', role: 'status' });
    const waehle = (i) => {
      auswahl.setAttribute('x', links + feld * i);
      ablesung.replaceChildren(el('strong', {}, punkte[i].name), ': ' + (optionen.text ? optionen.text(punkte[i]) : reihen.map((r) => `${r.name} ${euro(punkte[i][r.id])}`).join(' · ')));
    };
    punkte.forEach((p, i) => bild.append(svg('rect', { x: links + feld * i, y: 0, width: feld, height: H, fill: 'transparent', tabindex: 0, role: 'button', 'aria-label': p.name,
      onclick: () => waehle(i), onpointerenter: () => waehle(i), onfocus: () => waehle(i) })));
    let letzter = punkte.length - 1;
    while (letzter > 0 && reihen.every((r) => !punkte[letzter][r.id])) letzter--;
    waehle(letzter);

    return el('div', { class: 'karte' }, reihen.length > 1 ? el('div', { class: 'legende' }, reihen.map((r) =>
      el('span', {}, el('i', { class: r === linie ? 'linie' : null, style: `background:${r.farbe}` }), r.name)))
      : el('div', { class: 'leise' }, `${optionen.titel || reihen[0].name}${punkte.some((p) => p[reihen[0].id] === null) ? ' (k. D. = keine Daten)' : ''}`), bild, ablesung);
  }

  function schrittweite(spanne) {
    const roh = spanne / 5;
    const zehner = 10 ** Math.floor(Math.log10(roh));
    return [1, 2, 5, 10].find((f) => f * zehner >= roh) * zehner;
  }

  // ---------- Start ----------
  function bedienung(sichtbar) {
    oeffneMenue(false);
    [menueknopf, navigation].forEach((e) => { e.hidden = !sichtbar; });
  }

  function uebernimm({ jahre, jahr, monat }, springe) {
    const folgt = !zustand.laufend || zustand.produktMonat === vormonat(zustand.laufend);
    zustand.jahre = jahre;
    zustand.laufend = monat;
    if (folgt) zustand.produktMonat = vormonat(monat); // Standard ist der letzte abgeschlossene Monat.
    jahrliste.replaceChildren(...jahre.map((j) => el('button', { type: 'button', value: j, onclick: () => waehleJahr(Number(j)) }, String(j))));
    if (springe) {
      zustand.monat = monat;
      setzeJahr(jahr);
    } else markiereJahr();
  }

  function starte(start) {
    geladenAm = tagesdatum();
    uebernimmVorgaben(start.vorgaben);
    uebernimm(start, true);
    bedienung(true);
    zeige();
    pruefeBelege();
    pruefeSteuer();
  }

  function zeigeAnmeldung(text) {
    auftrag++; // Laufende Ansichten verwerfen.
    schluessel = null;
    speicher.clear();
    bedienung(false);
    document.getElementById('titel').textContent = 'Zugang';
    const feld = el('input', { id: 'schluessel', type: 'password', autocomplete: 'current-password', autocapitalize: 'off', spellcheck: 'false', required: true });
    const meldung = el('p', { class: 'leise', role: 'status' }, text || 'Du findest ihn in deinem Passwort-Manager.');
    const knopf = el('button', { class: 'knopf', type: 'submit' }, 'Öffnen');
    inhalt.replaceChildren(el('form', { class: 'karte', onsubmit: async (e) => {
      e.preventDefault();
      const probe = feld.value.trim();
      knopf.disabled = true;
      meldung.textContent = 'Wird geprüft …';
      try {
        const start = await server('start', {}, probe);
        localStorage.setItem(ABLAGE, probe);
        schluessel = probe;
        starte(start);
      } catch (f) {
        meldung.textContent = f.message;
        knopf.disabled = false;
      }
    } }, el('label', { for: 'schluessel' }, 'Schlüssel eingeben'), el('div', { class: 'eingabe' }, feld, knopf), meldung));
  }

  async function beginne() {
    if (!schluessel) return zeigeAnmeldung();
    inhalt.replaceChildren(el('p', { class: 'leise' }, 'Wird geladen …'));
    try {
      starte(await server('start', {}));
    } catch (f) {
      if (f instanceof KeinZugriff) return zeigeAnmeldung('Der gespeicherte Schlüssel gilt nicht mehr. Bitte gib den neuen ein.');
      inhalt.replaceChildren(el('div', { class: 'karte fehler' }, el('p', {}, f.message),
        el('button', { class: 'knopf', type: 'button', onclick: beginne }, 'Erneut versuchen')));
    }
  }

  beginne();
})();
