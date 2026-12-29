'use strict';
(() => {
  // Adresse der Schnittstelle. Sie allein gibt keine Daten heraus, dafür braucht es den Schlüssel.
  const SCHNITTSTELLE = 'https://script.google.com/macros/s/AKfycbyZieBw9pkQ0Ig_yTSOiu_vjoRPwoIqg1bOwMIqCmDsN1jr5WpAm3Gcs2UitDCjEzf9/exec';
  const ABLAGE = 'mstdruck_schluessel';
  let schluessel = localStorage.getItem(ABLAGE);
  const REITER = [
    { id: 'uebersicht', titel: 'Übersicht', kurz: 'Übersicht', icon: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z' },
    { id: 'buchhaltung', titel: 'Buchhaltung', kurz: 'Buch\u00adhaltung', icon: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
      seiten: [['gesamtjahr', 'Gesamtjahr'], ['buchungen', 'Buchungen'], ['monate', 'Monatsübersicht']] },
    { id: 'produktuebersicht', titel: 'Produktübersicht', kurz: 'Produkt\u00adübersicht', icon: 'M4 20V10M10 20V4M16 20v-7M21 20H3',
      seiten: [['produktdaten', '1 Produktdaten'], ['kalkulation', '2 Kalkulation'], ['auswertung', '3 Auswertung mit Etsy Ads'], ['diagramm', '4 Diagramm']] },
    { id: 'produkte', titel: 'Produkte', kurz: 'Produkte', icon: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9' },
    { id: 'deckungsbeitrag', titel: 'Kalkulation', kurz: 'Kalku\u00adlation', icon: 'M6 3h12v18H6zM9 7h6M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01' },
    { id: 'einstellungen', titel: 'Einstellungen', kurz: 'Einstel\u00adlungen', icon: 'M3 7h9M18 7h3M3 17h3M12 17h9M12 7a3 3 0 1 0 6 0a3 3 0 1 0-6 0M6 17a3 3 0 1 0 6 0a3 3 0 1 0-6 0' },
  ];
  // monat und laufend: "JJJJ-MM", der gewählte und der aktuelle Monat. jahre: aufsteigend.
  const zustand = { reiter: 'uebersicht', jahre: [], jahr: null, monat: null, laufend: null, seite: { buchhaltung: 'gesamtjahr', produktuebersicht: 'produktdaten' }, filter: { monat: '', art: '' } };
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

  const prozentGenau = (a, b) => (b > 0 ? (a / b).toLocaleString('de-DE', { style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '–');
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
  const OHNE_JAHR = ['produkte', 'artikelaufrufe'];
  // Ansichten, die anders heißen als ihr Abruf. null: Die Ansicht lädt selbst oder braucht keine Daten.
  const ABRUF = { uebersicht: null, einstellungen: null, gesamtjahr: 'uebersicht' };
  /** jahrMonat ("JJJJ-MM") nur für Werte eines Monats, sonst gilt das gewählte Jahr. */
  async function hole(teil, jahrMonat) {
    const [jahr, monat] = jahrMonat ? jahrMonat.split('-').map(Number) : [zustand.jahr];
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
    setzeJahr(jahr);
    // Der Monat in der Übersicht folgt dem Jahr. Hat es noch nicht begonnen, bleibt er stehen.
    if (jahr === jahrVon(zustand.laufend)) zustand.monat = zustand.laufend;
    else if (jahr < jahrVon(zustand.laufend)) zustand.monat = `${jahr}-12`;
    zeige();
  }
  const jahrVon = (jahrMonat) => Number(jahrMonat.slice(0, 4));
  function setzeJahr(jahr) {
    zustand.jahr = jahr;
    zustand.filter = { monat: '', art: '' };
    markiereJahr();
  }

  const tagesdatum = (d = new Date()) => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((z) => String(z).padStart(2, '0')).join('-');
  let geladenAm = tagesdatum();
  /** Alles neu abrufen. Hat inzwischen ein neuer Monat begonnen, springt eine Ansicht des laufenden Monats mit. */
  async function aktualisiere() {
    speicher.clear();
    geladenAm = tagesdatum();
    zeige();
    const start = await server('start', {}).catch(() => null); // Einen Fehler zeigen schon die Ansichten.
    if (!start || !schluessel || start.monat === zustand.laufend) return;
    uebernimm(start, zustand.monat === zustand.laufend);
    zeige();
  }
  // Die App bleibt auf dem iPhone oft tagelang offen. Beim Zurückkehren an einem neuen Tag frisch laden.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && schluessel && zustand.jahr && geladenAm !== tagesdatum()) aktualisiere();
  });

  const navigation = document.getElementById('reiter');
  REITER.forEach((r) => navigation.append(el('button', { type: 'button', 'data-id': r.id, onclick: () => { zustand.reiter = r.id; zeige(); } },
    svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svg('path', { d: r.icon })), r.kurz)));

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
    const kopf = reiter.seiten ? el('div', { class: 'umschalter' }, reiter.seiten.map(([id, name]) =>
      el('button', { type: 'button', 'aria-pressed': String(id === teil), onclick: () => { zustand.seite[reiter.id] = id; zeige(); } }, name))) : null;
    const setze = (...teile) => {
      inhalt.replaceChildren(...[kopf, ...teile].filter(Boolean));
      const aktiv = kopf && kopf.querySelector('[aria-pressed="true"]');
      if (aktiv) kopf.scrollLeft = aktiv.offsetLeft - 16;
    };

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
  const kachel = (name, wert, zusatz) => el('div', { class: 'kachel' + (zusatz || '') }, el('span', {}, name), el('b', {}, wert));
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

  /** Überschrift "Etsy im …" mit Auswahl aller Monate, neuester zuerst, und Pfeilen zum Blättern. */
  function monatszeile(wechsle) {
    const alle = [];
    for (let [j, m] = zustand.laufend.split('-').map(Number); j >= zustand.jahre[0]; m === 1 ? (j--, m = 12) : m--) alle.push(`${j}-${String(m).padStart(2, '0')}`);
    const wahl = el('select', { 'aria-label': 'Monat wählen', onchange: () => waehle(wahl.value) }, alle.map((x) => el('option', { value: x }, monatsname(x))));
    const pfeil = (richtung, name, pfad) => el('button', { type: 'button', 'aria-label': name, onclick: () => waehle(alle[alle.indexOf(wahl.value) + richtung]) },
      svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svg('path', { d: pfad })));
    const frueher = pfeil(1, 'Vorheriger Monat', 'M15 5l-7 7 7 7');
    const spaeter = pfeil(-1, 'Nächster Monat', 'M9 5l7 7-7 7');
    const setze = (x) => {
      wahl.value = x;
      frueher.disabled = x === alle[alle.length - 1];
      spaeter.disabled = x === alle[0];
    };
    const waehle = (x) => { setze(x); wechsle(x); };
    setze(zustand.monat);
    return el('div', { class: 'monatszeile' }, el('h2', {}, 'Etsy im'), wahl, frueher, spaeter);
  }

  /** Gewählter Monat: "oben" mit Bestellungen und Gewinn, "ads" mit den Ads-Werten. Beide Abrufe laufen unabhängig. */
  function monatsBlock() {
    const oben = el('div');
    const ads = el('div');
    let stand;
    let aufgeklappt = false;
    const zeichne = () => {
      const details = oben.querySelector('details');
      if (details) aufgeklappt = details.open;
      oben.replaceChildren(...monatsansicht(stand, aufgeklappt).filter(Boolean));
      ads.replaceChildren(...adsAnsicht(stand.gewinn).filter(Boolean));
    };
    const lade = () => {
      const meiner = stand = {}; // Antworten zu einem früher gewählten Monat landen im alten Stand.
      const hier = (name, teil) => hole(teil, zustand.monat).then((d) => { meiner[name] = d; }, (f) => { meiner[name] = { fehler: f.message || String(f) }; })
        .then(() => { if (meiner === stand) zeichne(); });
      zeichne();
      hier('gewinn', 'gewinn');
      hier('etsy', 'etsyKennzahlen');
    };
    lade();
    return { oben, ads, lade, zeichne };
  }

  /** stand.gewinn und stand.etsy fehlen beim Laden, haben "fehler" oder die Daten samt status. */
  function monatsansicht({ gewinn, etsy }, aufgeklappt) {
    const einrichtung = [etsy, gewinn].filter((d) => d && !d.fehler).map(etsyEinrichtung).find(Boolean);
    if (einrichtung) return [einrichtung];
    const g = gewinn && !gewinn.fehler ? gewinn : null;
    const e = etsy && !etsy.fehler ? etsy : null;
    const oder = (quelle, d, wert) => (d ? wert(d) : quelle ? '–' : '…');
    const name = monatsname(zustand.monat);
    const laufend = zustand.monat === zustand.laufend;
    const titel = laufend ? `Gewinn diesen Monat (vorläufig) · ${name}` : `Gewinn im ${name}${g ? (g.abgeschlossen ? ' (laut Buchhaltung)' : ' (vorläufig)') : ''}`;
    const fehlerkarte = (d, text) => d && d.fehler && el('div', { class: 'karte fehler' }, el('p', {}, text), el('p', { class: 'leise' }, d.fehler));
    const besuche = g && g.statistik.besuche;
    const abweichung = g && g.abgeschlossen && e && Math.abs(e.einnahmen.reduce((s, x) => s + x.betrag, 0) - g.einnahmen) >= 0.005;
    return [
      el('div', { class: 'werte wichtig' },
        wertfeld('Bestellungen', oder(etsy, e, (d) => ganz(d.bestellungen))),
        wertfeld(`Offene Bestellungen (${laufend ? '' : 'Stand heute, '}noch nicht versendet)`, oder(etsy, e, (d) => ganz(d.offen)))),
      fehlerkarte(etsy, 'Etsy konnte nicht geladen werden.'),
      el('div', { class: 'haupt' },
        el('div', { class: 'spitze' }, el('span', {}, titel), el('b', {}, oder(gewinn, g, (d) => euro(d.gewinn)))),
        g && gewinnDetails(g, aufgeklappt)),
      g && !laufend && !g.abgeschlossen && el('p', { class: 'hinweis' }, 'Dieser Monat ist in der Buchhaltung noch nicht vollständig gebucht. Der Gewinn ist deshalb vorläufig gerechnet.'),
      g && g.umsatzsteuer > 0 && el('p', { class: 'hinweis' }, `Nicht abgezogen: 19 % Umsatzsteuer auf Etsy-Gebühren und Ads, geschätzt ${euro(g.umsatzsteuer)} (§13b).`),
      g && g.unbekannt.length > 0 && el('p', { class: 'hinweis' }, `Nicht berücksichtigt, unbekannte Etsy-Buchungsart: ${g.unbekannt.join(', ')}.`),
      fehlerkarte(gewinn, 'Der Monatsgewinn konnte nicht berechnet werden.'),
      el('div', { class: 'werte drei' },
        wertfeld('Einnahmen', oder(etsy, e, (d) => (d.einnahmen.length ? d.einnahmen.map((x) => geld(x.betrag, x.waehrung)).join(' + ') : euro(0)))),
        wertfeld('Besuche', oder(gewinn, g, () => (besuche === null ? 'nicht eingetragen' : ganz(besuche))), g && besuche === null),
        wertfeld('Kaufquote', g && e ? prozent(e.bestellungen, besuche) : oder(gewinn && etsy, null))),
      el('p', { class: 'leise' }, 'Einnahmen mit Versand, abzüglich Erstattungen, vor Etsy-Gebühren.'),
      abweichung && el('p', { class: 'leise' }, `In der Buchhaltung stehen für diesen Monat ${euro(g.einnahmen)} Einnahmen. Unterschiede entstehen zum Beispiel durch spätere Erstattungen.`),
    ];
  }

  const wertfeld = (name, wert, klein) => el('div', {}, el('span', {}, name), el('b', { class: klein ? 'klein' : null }, wert));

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

  /** Etsy Ads im gewählten Monat, mit denselben Zahlen wie der Gewinn weiter oben. Den Grund für fehlende Werte nennt monatsansicht. */
  function adsAnsicht(d) {
    if (!d) return [el('h2', {}, 'Etsy Ads'), el('p', { class: 'leise' }, 'Ads-Kosten werden geladen …')];
    if (d.status !== 'ok') return [el('h2', {}, 'Etsy Ads'), el('p', { class: 'leise' }, 'Die Ads-Kosten sind gerade nicht abrufbar.')];
    const { anzeigen, klicks, stand, standAds } = d.statistik;
    const kosten = d.offsiteAds === null ? d.ads : d.ads - d.offsiteAds;
    return [
      el('h2', {}, `Etsy Ads im ${monatsname(d.monat)}`),
      el('div', { class: 'werte' },
        wertfeld('Ads-Kosten', euro(d.ads)), wertfeld('Anteil am Umsatz', prozent(d.ads, d.einnahmen)),
        wertfeld('Umsatz je 1 € Ads (gesamter Umsatz)', d.ads > 0 ? euro(d.einnahmen / d.ads) : '–'),
        wertfeld(`Gewinn nach Ads${d.abgeschlossen ? '' : ' (vorläufig)'}`, euro(d.gewinn)),
        anzeigen !== null && klicks !== null && wertfeld('Klickrate', prozentGenau(klicks, anzeigen)),
        klicks > 0 && wertfeld('Kosten je Klick', euro(kosten / klicks))),
      d.ausBuchhaltung && el('p', { class: 'hinweis' }, 'Ads-Kosten laut Buchhaltung, evtl. unvollständig.'),
      el('p', { class: 'leise' }, 'Der Umsatz enthält alle Verkäufe, nicht nur die durch Anzeigen. Der Gewinn ist derselbe wie oben, die Ads sind darin schon abgezogen.'),
      klicks !== null || anzeigen !== null
        ? el('p', { class: 'leise' }, `Anzeigen und Klicks: Stand ${standAds || stand}.${d.laufend ? ' Die Kosten laufen täglich weiter.' : ''}${d.offsiteAds > 0 ? ' Kosten je Klick ohne Offsite Ads.' : ''}`)
        : el('p', { class: 'leise' }, 'Für Klickrate und Kosten je Klick hier Anzeigen und Klicks eintragen.'),
    ];
  }

  /** Neue Aufrufe je aktivem Artikel seit dem letzten Tag, den die App gespeichert hat. Lädt für sich, ohne Bilder. */
  function aufrufeBlock() {
    const block = el('div', {}, el('p', { class: 'leise' }, 'Artikelaufrufe werden geladen …'));
    hole('artikelaufrufe').then((d) => {
      if (d.status !== 'ok') return block.replaceChildren(); // Den fehlenden Schritt nennt schon der Etsy-Bereich.
      const kopf = (name, wert) => el('div', { class: 'summe' }, el('span', {}, name), el('b', {}, wert));
      const woanders = 'Die Gesamtaufrufe stehen im Reiter "Produkte".';
      if (!d.seit) {
        return block.replaceChildren(el('div', { class: 'karte aufrufe' }, kopf('Artikelaufrufe heute', '–'),
          el('p', { class: 'leise' }, `Der Stand von heute ist jetzt gespeichert. Ab morgen siehst du hier die neuen Aufrufe je Artikel. ${woanders}`)));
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
        el('p', { class: 'leise' }, `Neu gegenüber dem Stand vom ${seit}. Etsy zählt nur einmal täglich, nicht live. Aufrufe laut Etsy je Artikel, nicht die Besuche des Shops. ${woanders}`)));
    }).catch((f) => block.replaceChildren(el('div', { class: 'karte fehler' }, el('p', {}, 'Die Artikelaufrufe konnten nicht geladen werden.'), el('p', { class: 'leise' }, f.message || String(f)))));
    return block;
  }

  /** Eingabe je Monat. Schickt nur die eigenen Felder mit, alles andere im Monat bleibt gespeichert. felder: [Name, Beschriftung, Klasse] */
  function eingabeFormular(d, { felder, stand, gespeichert }) {
    const offen = d.monate.filter((m) => !m.zukunft);
    let gewaehlt;
    const setzeMonat = () => {
      gewaehlt = jahrVon(zustand.monat) === d.jahr ? Number(zustand.monat.slice(5)) : offen[offen.length - 1].monat;
      zeichne();
    };
    const formular = el('form', { class: 'karte' });
    const zeichne = (text) => {
      const m = d.monate[gewaehlt - 1];
      const monatswahl = el('select', { onchange: () => { gewaehlt = Number(monatswahl.value); zeichne(); } },
        offen.map((x) => el('option', { value: x.monat }, `${MONATE[x.monat - 1]} ${d.jahr}`)));
      monatswahl.value = gewaehlt;
      const eingaben = felder.map(([name]) => el('input', { name, inputmode: 'numeric', autocomplete: 'off', placeholder: 'nicht eingetragen', value: m[name] }));
      const meldung = el('p', { class: 'leise', role: 'status' }, text || (m[stand] ? `Zuletzt gespeichert am ${m[stand]}.` : 'Werte aus deinem Etsy-Dashboard eintragen. Leer heißt: nicht eingetragen.'));
      const knopf = el('button', { class: 'knopf', type: 'submit' }, 'Speichern');
      formular.onsubmit = async (e) => {
        e.preventDefault();
        knopf.disabled = monatswahl.disabled = true;
        meldung.textContent = 'Wird gespeichert …';
        try {
          const neu = await server('speichern', { jahr: d.jahr, monat: m.monat, eingabe: Object.fromEntries(eingaben.map((x) => [x.name, x.value])) });
          Object.assign(m, neu);
          zeichne('Gespeichert.');
          gespeichert(`${d.jahr}-${String(m.monat).padStart(2, '0')}`, neu);
        } catch (f) {
          meldung.textContent = 'Nicht gespeichert: ' + (f.message || f);
          knopf.disabled = monatswahl.disabled = false;
        }
      };
      formular.replaceChildren(el('div', { class: 'felder' }, el('label', {}, 'Monat', monatswahl),
        felder.map(([, beschriftung, zusatz], i) => el('label', { class: zusatz }, beschriftung, eingaben[i]))), knopf, meldung);
    };
    setzeMonat();
    return { formular, setzeMonat };
  }

  /** Besuche des gewählten Jahres und die Eingabe für Ads-Anzeigen und Ads-Klicks. Beide nutzen denselben Abruf. */
  function statistikBloecke(jahr, nachSpeichern) {
    const besucher = el('div', {}, el('h2', {}, `Besucher ${jahr}`), el('p', { class: 'leise' }, 'Besucher werden geladen …'));
    const adsEingabe = el('div');
    let formulare = [];
    hole('statistik').then((d) => {
      if (d.monate.every((m) => m.zukunft)) {
        const text = `Das Jahr ${jahr} hat noch nicht begonnen.`;
        adsEingabe.replaceChildren(el('div', { class: 'karte leise' }, `Anzeigen und Klicks ${jahr}: ${text}`));
        return besucher.replaceChildren(el('h2', {}, `Besucher ${jahr}`), el('div', { class: 'karte leise' }, text));
      }
      const kennzahlen = el('div');
      const zeichne = () => kennzahlen.replaceChildren(...besucherKennzahlen(d).filter(Boolean));
      zeichne();
      const besuche = eingabeFormular(d, {
        felder: [['besuche', 'Besuche', 'breit']], stand: 'stand', gespeichert: (monat, neu) => { zeichne(); nachSpeichern(monat, neu); } });
      const ads = eingabeFormular(d, {
        felder: [['anzeigen', 'Ads-Anzeigen (freiwillig)'], ['klicks', 'Ads-Klicks (freiwillig)']], stand: 'standAds', gespeichert: nachSpeichern });
      formulare = [besuche, ads];
      besucher.replaceChildren(el('h2', {}, `Besucher ${jahr}`), kennzahlen, besuche.formular);
      adsEingabe.replaceChildren(ads.formular);
    }).catch((f) => {
      const karte = (text) => el('div', { class: 'karte fehler' }, el('p', {}, text), el('p', { class: 'leise' }, f.message || String(f)));
      besucher.replaceChildren(el('h2', {}, `Besucher ${jahr}`), karte('Die Besucherzahlen konnten nicht geladen werden.'));
      adsEingabe.replaceChildren(karte('Anzeigen und Klicks konnten nicht geladen werden.'));
    });
    return { besucher, adsEingabe, setzeMonat: () => formulare.forEach((f) => f.setzeMonat()) };
  }

  /** Kennzahlen und Verlauf der Besuche eines Jahres. */
  function besucherKennzahlen(d) {
    const offen = d.monate.filter((m) => !m.zukunft);
    const mitBesuchen = offen.filter((x) => x.besuche !== null);
    const mitBeidem = mitBesuchen.filter((x) => x.bestellungen !== null);
    const summe = (liste, feld) => liste.reduce((s, x) => s + x[feld], 0);
    const wert = (z) => (z === null ? 'nicht eingetragen' : ganz(z));
    return [
      el('div', { class: 'kacheln' },
        kachel(`Besuche aus ${mitBesuchen.length} von ${offen.length} Monaten`, mitBesuchen.length ? ganz(summe(mitBesuchen, 'besuche')) : '–'),
        kachel('Kaufquote (Bestellungen je Besuch)', prozent(mitBeidem.length ? summe(mitBeidem, 'bestellungen') : null, summe(mitBeidem, 'besuche')))),
      d.ohneMonat !== null && el('p', { class: 'hinweis' }, `Ohne Monatszuordnung: ${ganz(d.ohneMonat)} Besuche. Das ist dein früherer Jahreswert, er zählt oben nicht mit.`),
      mitBesuchen.length > 0 && !mitBeidem.length && el('p', { class: 'hinweis' }, 'Die Bestellungen von Etsy sind gerade nicht abrufbar, deshalb fehlt die Kaufquote.'),
      diagramm(d.monate.map((x) => ({ name: MONATE[x.monat - 1], besuche: x.besuche, zukunft: x.zukunft, monat: x })), [REIHE.besuche], null, (n) => n.slice(0, 1), {
        ganzzahl: true,
        text: ({ monat: x }) => (x.zukunft ? 'noch nicht begonnen'
          : `Besuche ${wert(x.besuche)} · Bestellungen ${ganz(x.bestellungen)} · Kaufquote ${prozent(x.bestellungen, x.besuche)}`),
      }),
    ];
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
      return [
        el('div', { class: 'karte aufrufe' },
          el('div', { class: 'summe' }, el('span', {}, 'Artikelaufrufe gesamt'), el('b', {}, ganz(d.artikel.reduce((s, a) => s + (a.aufrufe || 0), 0)))),
          el('p', { class: 'leise' }, 'Aufrufe laut Etsy je Artikel, nicht die Besuche des Shops.')),
        el('p', { class: 'leise' }, `${d.artikel.length} aktive Artikel`),
        ...d.artikel.map((a) => el('a', { class: 'karte artikel', href: a.link, target: '_blank', rel: 'noopener noreferrer' },
          a.bild ? el('img', { src: a.bild, alt: '', loading: 'lazy' }) : el('span', { class: 'ohnebild' }),
          el('div', {}, klartext(a.titel), el('small', {}, el('strong', {}, geld(a.preis, a.waehrung)), ` · ${ganz(a.anzahl)} auf Lager`),
            el('small', {}, `${ganz(a.aufrufe)} Aufrufe · ${ganz(a.favoriten)} Favoriten`)))),
        markenhinweis(),
      ];
    },

    uebersicht() {
      const monat = monatsBlock();
      const statistik = statistikBloecke(zustand.jahr, async (jahrMonat, werte) => {
        const abruf = speicher.get('gewinn' + jahrMonat);
        const g = abruf && await abruf.catch(() => null);
        if (!g) return;
        g.statistik = werte;
        if (jahrMonat === zustand.monat) monat.zeichne();
      });
      const zeile = monatszeile((jahrMonat) => {
        zustand.monat = jahrMonat;
        if (jahrVon(jahrMonat) !== zustand.jahr) { setzeJahr(jahrVon(jahrMonat)); return zeige(); }
        monat.lade();
        statistik.setzeMonat();
      });
      return [zeile, monat.oben, aufrufeBlock(), statistik.besucher, monat.ads, statistik.adsEingabe, markenhinweis()];
    },

    einstellungen: () => [geraeteBlock()],

    gesamtjahr(d) {
      return [
        el('h2', {}, `Buchhaltung ${d.jahr}`),
        el('div', { class: 'kacheln' },
          kachel(`Gewinn ${d.jahr} laut Buchhaltung`, euro(d.gewinn), ' gross'),
          kachel('Einnahmen', euro(d.einnahmen)), kachel('Ausgaben', euro(d.ausgaben)),
          kachel('Bestellungen', ganz(d.bestellungen)),
          kachel('Ø je Bestellung', d.bestellungen ? euro(d.einnahmen / d.bestellungen) : '–'),
          kachel('Etsy Ads', euro(d.ads)), kachel('Ads-Anteil am Umsatz', prozent(d.ads, d.einnahmen))),
        d.bestellungen === null && el('p', { class: 'hinweis' }, `Die Produktübersicht enthält noch keine Bestellungen für ${d.jahr}.`),
        el('h2', {}, 'Verlauf nach Monat'),
        monatsdiagramm(d.monate, [REIHE.einnahmen, REIHE.ausgaben], REIHE.gewinn),
      ];
    },

    buchungen(d) {
      const liste = el('div');
      const summe = el('p', { class: 'leise', role: 'status' });
      const fehlt = (b) => !b.beleg;
      const wahl = (schluessel, name, optionen) => {
        const s = el('select', { 'aria-label': name, onchange: () => { zustand.filter[schluessel] = s.value; filtere(); } },
          optionen.map(([wert, text]) => el('option', { value: wert }, text)));
        s.value = zustand.filter[schluessel];
        return s;
      };
      function filtere() {
        const { monat, art } = zustand.filter;
        const treffer = d.buchungen.filter((b) => (!monat || b.monat === Number(monat)) && (!art || (art === 'fehlt' ? fehlt(b) : b.typ === art)));
        const gesamt = (typ) => treffer.filter((b) => b.typ === typ).reduce((s, b) => s + (b.betrag || 0), 0);
        summe.textContent = `${treffer.length} Buchungen · Einnahmen ${euro(gesamt('Einnahme'))} · Ausgaben ${euro(gesamt('Ausgabe'))}`;
        liste.replaceChildren(...treffer.map((b) => el('details', {},
          el('summary', {},
            el('div', {}, b.beschreibung || b.kategorie, el('small', {}, `${b.datum || 'ohne Datum'} · ${b.kategorie}`), fehlt(b) && el('span', { class: 'marke-fehlt' }, 'Beleg fehlt')),
            el('div', { class: 'betrag' }, b.betrag === null ? '–' : (b.typ === 'Einnahme' ? '+' : '−') + euro(b.betrag), el('small', {}, b.typ))),
          werteliste([['Beleg-Nr.', b.nr], ['Händler', b.haendler], ['Beleg', b.beleg], ['Hinweis', b.hinweis]].filter((z) => z[1])))));
      }
      filtere();
      if (!d.buchungen.length) return [el('div', { class: 'karte' }, `In der Buchhaltung ${d.jahr} gibt es noch keine Buchungen.`)];
      return [el('div', { class: 'filter' },
        wahl('monat', 'Monat', [['', 'Alle Monate'], ...MONATE.map((n, i) => [String(i + 1), n])]),
        wahl('art', 'Art', [['', 'Alle Buchungen'], ['Einnahme', 'Einnahmen'], ['Ausgabe', 'Ausgaben'], ['fehlt', 'Beleg fehlt']])), summe, liste];
    },

    monate(d) {
      const i = (name) => d.spalten.indexOf(name);
      const kontrolle = d.spalten.findIndex((s) => s.startsWith('Kontrolle'));
      const abweichung = kontrolle >= 0 && [...d.monate, d.summe].some((m) => Math.abs(m.zahlen[kontrolle] || 0) >= 0.005);
      const block = (m, offen) => el('details', { open: offen },
        el('summary', {}, el('div', {}, m.name, el('small', {}, `Einnahmen ${m.text[i('Einnahmen (€)')]} · Ausgaben ${m.text[i('Ausgaben (€)')]}`)),
          el('div', { class: 'betrag' }, m.text[i('Gewinn (€)')], el('small', {}, 'Gewinn'))),
        werteliste(d.spalten.map((s, n) => [s.replace(' (€)', ''), m.text[n], n]).filter(([s, t, n]) => n > i('Gewinn (€)') && n !== kontrolle && s && t && m.zahlen[n] !== 0)));
      return [
        abweichung && el('p', { class: 'hinweis' }, 'Die Kontrollspalte ist nicht überall 0. Bitte die Kategorien in den Buchungen prüfen.'),
        el('p', { class: 'leise' }, 'Tippe auf einen Monat, um die Kategorien zu sehen.'),
        block(d.summe, true), ...d.monate.map((m) => block(m, false)),
      ];
    },

    produktdaten: (d) => blattansicht(d),
    kalkulation: (d) => blattansicht(d),
    auswertung: (d) => [nurJahr(d),...blattansicht(d)],
    deckungsbeitrag: (d) => [jahreshinweis(d), ...blattansicht(d)],

    diagramm(d) {
      return [
        jahreshinweis(d),
        el('div', { class: 'kacheln' }, kachel(`Einnahmen ${d.jahr}`, euro(d.summe.einnahmen)), kachel('Ausgaben ohne Ads', euro(d.summe.ausgaben)),
          kachel('Etsy Ads', euro(d.summe.ads)), kachel('Gewinn nach Ads', euro(d.summe.gewinn))),
        el('p', { class: 'leise' }, 'Ohne Drucker, Zubehör und Software. Deshalb weicht der Gewinn von der Buchhaltung ab.'),
        el('h2', {}, `Monate ${d.jahr}`),
        monatsdiagramm(d.monate, [REIHE.einnahmen, REIHE.ausgaben, REIHE.ads], REIHE.gewinn),
        el('h2', {}, 'Gewinn je Verkauf'),
        produktdiagramm(d.produkte),
      ];
    },
  };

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
  function blattansicht({ zeilen, geschaetzt }) {
    const teile = [];
    let tabelle = null;
    let werte = null;
    const beende = () => {
      if (tabelle) teile.push(baueTabelle(tabelle));
      if (werte) teile.push(el('div', { class: 'karte' }, werteliste(werte)));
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
        tabelle = { kopf: z.slice(0, breite), zeilen: [] };
        return;
      }
      if (belegt.length === 1 && z[0]) {
        if (tabelle && z[0].length <= 60) return tabelle.zeilen.push({ abschnitt: z[0] });
        beende();
        teile.push(z[0].length <= 60 ? el('h2', {}, z[0]) : el('p', { class: 'leise' }, z[0].replace(/^Alle Angaben(.*?)Blaue Schrift.*$/, 'Alle Angaben$1')));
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
    if (geschaetzt.some((z, i) => z.some((g, s) => g && zeilen[i][s]))) {
      teile.splice(1, 0, el('p', { class: 'leise' }, el('span', { class: 'schaetzung' }, 'Gelb'), ' = Schätzung, bitte prüfen.'));
    }
    return teile;
  }

  function baueTabelle({ kopf, zeilen }) {
    const ab = kopf[0] === 'Nr.' ? 1 : 0;
    return el('div', { class: 'rollen', tabindex: '0', role: 'region', 'aria-label': 'Tabelle, seitlich verschiebbar' }, el('table', {},
      el('thead', {}, el('tr', {}, kopf.slice(ab).map((t) => el('th', { scope: 'col' }, t)))),
      el('tbody', {}, zeilen.map((z) => (z.abschnitt
        ? el('tr', { class: 'abschnitt' }, el('th', { scope: 'row' }, z.abschnitt), kopf.length > 1 && el('td', { colspan: kopf.length - 1 - ab }))
        : el('tr', { class: z.zellen[ab].startsWith('Summe') ? 'summe' : null }, z.zellen.slice(ab).map((t, n) =>
          (n ? el('td', { class: z.gelb[n + ab] && t ? 'schaetzung' : null }, t) : el('th', { scope: 'row' }, t)))))))));
  }

  // ---------- Diagramme ----------
  const REIHE = {
    einnahmen: { id: 'einnahmen', name: 'Einnahmen', farbe: 'var(--einnahmen)' },
    ausgaben: { id: 'ausgaben', name: 'Ausgaben', farbe: 'var(--ausgaben)' },
    ads: { id: 'ads', name: 'Etsy Ads', farbe: 'var(--ads)' },
    gewinn: { id: 'gewinn', name: 'Gewinn', farbe: 'var(--gewinn)' },
    besuche: { id: 'besuche', name: 'Besuche', farbe: 'var(--text)' },
  };
  const monatsdiagramm = (monate, balken, linie) => diagramm(monate, balken, linie, (n) => n.slice(0, 1));
  const produktdiagramm = (produkte) => diagramm(produkte, [
    { id: 'vorAds', name: 'vor Etsy Ads', farbe: 'var(--neutral)' },
    { id: 'nachAds', name: 'nach Etsy Ads', farbe: 'var(--gewinn)' },
  ], null, (n) => n);

  /** optionen: ganzzahl (Achse ohne Nachkommastellen), text (Ablesung zu einem Punkt). Der Wert null gilt als fehlend. */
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
        if (p[r.id] === null && !p.zukunft) bild.append(svg('text', { x: mitte(i), y: y(0) - 5, 'text-anchor': 'middle' }, '?'));
        if (!v) return;
        const x = mitte(i) + (n - balken.length / 2) * (breite + 1);
        const h = Math.abs(y(v) - y(0));
        const rund = Math.min(4, h, breite / 2);
        const s = v > 0 ? -1 : 1;
        bild.append(svg('path', { fill: r.farbe, d: `M${x} ${y(0)}v${s * (h - rund)}q0 ${s * rund} ${rund} ${s * rund}h${breite - 2 * rund}q${rund} 0 ${rund} ${-s * rund}v${-s * (h - rund)}z` }));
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
      : el('div', { class: 'leise' }, `${reihen[0].name} je Monat${punkte.some((p) => p[reihen[0].id] === null && !p.zukunft) ? ' (? = nicht eingetragen)' : ''}`), bild, ablesung);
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
    zustand.jahre = jahre;
    zustand.laufend = monat;
    jahrliste.replaceChildren(...jahre.map((j) => el('button', { type: 'button', value: j, onclick: () => waehleJahr(Number(j)) }, String(j))));
    if (springe) {
      zustand.monat = monat;
      setzeJahr(jahr);
    } else markiereJahr();
  }

  function starte(start) {
    geladenAm = tagesdatum();
    uebernimm(start, true);
    bedienung(true);
    zeige();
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
