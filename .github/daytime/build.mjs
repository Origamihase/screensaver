// Tageszeit für den Screensaver – ohne JavaScript im Browser.
//
// Der Browser des TVs führt kein JavaScript aus, kann also die Uhrzeit nicht lesen.
// Deshalb läuft der Tagesablauf als 24-Stunden-CSS-Animation. Dieses Skript wird beim
// Deploy (alle 30 Minuten) ausgeführt und schreibt in index.html:
//   * die Keyframes passend zu Sonnenauf- und -untergang in Wien am heutigen Tag,
//   * die animation-delay, die die Animation auf die aktuelle Wiener Uhrzeit setzt.
// Die Zeitzone Europe/Vienna berücksichtigt Sommer- und Winterzeit automatisch.
//
// Aufruf:
//   node build.mjs <index.html>                 aktuelle Zeit (für den Deploy)
//   node build.mjs <index.html> --at <ISO-Zeit>  bestimmte Zeit (zum Testen)
//   node build.mjs <index.html> --default        Standardblock fürs Repo (12:00, Sonne 07:00–17:00)

import fs from 'node:fs';

const TZ = 'Europe/Vienna';
const LAT = 48.2082, LON = 16.3738;          // Wien
const LEAD_SECONDS = 10 * 60;                // Vorlauf: Seite ist beim Laden im Schnitt ~10 min alt (Deploy alle 15 min + Cache)
const START = '/* @daytime:start */', END = '/* @daytime:end */';
const MOON_START = '<!-- @moon:start -->', MOON_END = '<!-- @moon:end -->';

const rad = (d) => (d * Math.PI) / 180, deg = (r) => (r * 180) / Math.PI;

// Sonnenauf-/-untergang (UTC-Millisekunden) nach der „Sunrise equation“
export function sunTimes(date, lat = LAT, lon = LON) {
  const jDate = date.getTime() / 86400000 + 2440587.5;
  const n = Math.round(jDate - 2451545.0 + 0.0008);
  const jStar = n - lon / 360;
  const M = (357.5291 + 0.98560028 * jStar) % 360;
  const C = 1.9148 * Math.sin(rad(M)) + 0.02 * Math.sin(rad(2 * M)) + 0.0003 * Math.sin(rad(3 * M));
  const lambda = (M + C + 180 + 102.9372) % 360;
  const jTransit = 2451545.0 + jStar + 0.0053 * Math.sin(rad(M)) - 0.0069 * Math.sin(rad(2 * lambda));
  const sinD = Math.sin(rad(lambda)) * Math.sin(rad(23.4397));
  const cosD = Math.cos(Math.asin(sinD));
  const cosW = (Math.sin(rad(-0.833)) - Math.sin(rad(lat)) * sinD) / (Math.cos(rad(lat)) * cosD);
  const w = deg(Math.acos(Math.max(-1, Math.min(1, cosW))));
  const toMs = (j) => (j - 2440587.5) * 86400000;
  return { rise: new Date(toMs(jTransit - w / 360)), set: new Date(toMs(jTransit + w / 360)) };
}

// Sonnenstand (Höhe und Azimut in Grad, Azimut von Nord über Ost) nach dem NOAA-Algorithmus.
// Genauigkeit etwa 0,1° – mehr als genug für die Darstellung.
export function solarPosition(date, lat = LAT, lon = LON) {
  const jc = (date.getTime() / 86400000 + 2440587.5 - 2451545) / 36525;
  const L0 = (280.46646 + jc * (36000.76983 + jc * 0.0003032)) % 360;
  const M = 357.52911 + jc * (35999.05029 - 0.0001537 * jc);
  const e = 0.016708634 - jc * (0.000042037 + 0.0000001267 * jc);
  const C = Math.sin(rad(M)) * (1.914602 - jc * (0.004817 + 0.000014 * jc))
    + Math.sin(rad(2 * M)) * (0.019993 - 0.000101 * jc) + Math.sin(rad(3 * M)) * 0.000289;
  const omega = 125.04 - 1934.136 * jc;
  const lambda = L0 + C - 0.00569 - 0.00478 * Math.sin(rad(omega));
  const eps0 = 23 + (26 + (21.448 - jc * (46.815 + jc * (0.00059 - jc * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(rad(omega));
  const decl = deg(Math.asin(Math.sin(rad(eps)) * Math.sin(rad(lambda))));
  const y = Math.tan(rad(eps / 2)) ** 2;
  const eqTime = 4 * deg(y * Math.sin(2 * rad(L0)) - 2 * e * Math.sin(rad(M))
    + 4 * e * y * Math.sin(rad(M)) * Math.cos(2 * rad(L0))
    - 0.5 * y * y * Math.sin(4 * rad(L0)) - 1.25 * e * e * Math.sin(2 * rad(M)));   // Minuten
  const utcMin = (date.getTime() / 60000) % 1440;
  const ha = ((((utcMin + eqTime + 4 * lon) / 4) % 360) + 360) % 360 - 180;                  // Stundenwinkel
  const cosZ = Math.sin(rad(lat)) * Math.sin(rad(decl)) + Math.cos(rad(lat)) * Math.cos(rad(decl)) * Math.cos(rad(ha));
  const zen = Math.acos(Math.max(-1, Math.min(1, cosZ)));
  const alt = 90 - deg(zen);
  let az = deg(Math.acos(Math.max(-1, Math.min(1,
    (Math.sin(rad(lat)) * Math.cos(zen) - Math.sin(rad(decl))) / (Math.cos(rad(lat)) * Math.sin(zen))))));
  az = ha > 0 ? (az + 180) % 360 : (540 - az) % 360;
  return { alt, az };
}

// Sonnenstand → Bildschirm. Blick nach Süden: Osten links, Westen rechts.
// x: 0,25 vw pro Grad Azimut (Sommeraufgang bei 52° → −32 vw).
// y: Höhe mit Wurzel-Skala, damit die tiefe Wintersonne (18° zu Mittag) frei über den Hügeln
// steht; 65° Mittagshöhe im Juni → −21 vh. Unter dem Horizont sinkt sie rasch hinter die Hügel.
export function sunScreen({ alt, az }) {
  const x = (az - 180) * 0.25;
  const y = alt >= 0 ? 2 - 23 * Math.sqrt(alt / 65) : Math.min(26, 2 - alt * 3);
  return `translate(${x.toFixed(1)}vw,${y.toFixed(1)}vh)`;
}

// Mondphase: Alter seit Neumond (Tage) und beleuchteter Anteil, aus dem mittleren synodischen Monat.
// Bezug: Neumond am 6. Januar 2000, 18:14 UTC. Genauigkeit etwa ±0,5 Tage – für die Darstellung genügt das.
const SYNODIC = 29.530588853;
const NEW_MOON_REF = Date.UTC(2000, 0, 6, 18, 14);
export function moonPhase(date) {
  const age = ((((date.getTime() - NEW_MOON_REF) / 86400000) % SYNODIC) + SYNODIC) % SYNODIC;
  const fraction = (1 - Math.cos((2 * Math.PI * age) / SYNODIC)) / 2;
  return { age, fraction, waxing: age < SYNODIC / 2 };
}

// SVG-Form des beleuchteten Teils (Kreis mit Radius 50 um 0,0), wie man ihn von der
// Nordhalbkugel sieht: zunehmend rechts beleuchtet, abnehmend links.
export function moonShape({ fraction, waxing }) {
  if (fraction < 0.02) return '';                                 // Neumond: nichts zu sehen
  if (fraction > 0.98) return '<circle r="50"/>';                 // Vollmond
  const r = 50, rx = +(r * Math.abs(1 - 2 * fraction)).toFixed(2);
  const s = waxing ? 1 : 0;                                       // Außenkante auf der beleuchteten Seite
  const t = (fraction < 0.5) === waxing ? 0 : 1;                  // Schattengrenze: Sichel oder Dreiviertel
  return `<path d="M0,-${r} A${r},${r} 0 0 ${s} 0,${r} A${rx},${r} 0 0 ${t} 0,-${r} Z"/>`;
}

// Stunde (mit Nachkommastellen) in Wiener Ortszeit – inkl. Sommerzeit
export function localHours(date) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ, hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(date).map((p) => [p.type, p.value]));
  return (+parts.hour % 24) + +parts.minute / 60 + +parts.second / 3600;
}

const pct = (h) => `${(+((h / 24) * 100).toFixed(3))}%`;
const fmt = (h) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;

function keyframes(name, stops, prop) {
  const rows = stops.map(([h, v]) => `      ${pct(h)}{ ${prop}:${v} }`).join('\n');
  return `    @keyframes ${name}{\n${rows}\n    }`;
}

// Bahn über den Himmel: von links unten über den Scheitel nach rechts unten
function arc(from, to, steps = 8) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = -32 + 64 * t, y = 2 - 21 * Math.sin(Math.PI * t);
    pts.push([from + (to - from) * t, `translate(${x.toFixed(1)}vw,${y.toFixed(1)}vh)`]);
  }
  return pts;
}

export function buildBlock({ rise, set, nowHours, lead = LEAD_SECONDS, sunAt }) {
  const R = rise, S = set;
  const HIDE_L = 'translate(-35vw,26vh)', HIDE_R = 'translate(35vw,26vh)';
  const ch = '#282828' /* charcoal-100 */;

  const sky = [[0, ch], [R - 0.75, ch], [R, '#E7E4E2' /* haze-100 */], [R + 0.75, '#F3F1F0' /* haze-50 */],
    [S - 1, '#F3F1F0' /* haze-50 */], [S - 0.25, '#E7E4E2' /* haze-100 */], [S + 0.25, '#E7E4E2' /* haze-100 */], [S + 1, ch], [24, ch]];
  const stars = [[0, 1], [R - 0.75, 1], [R, 0], [S + 0.25, 0], [S + 1, 1], [24, 1]];
  const birds = [[0, 0], [R - 0.5, 0], [R, 1], [S, 1], [S + 0.75, 0], [24, 0]];
  let sun;
  if (sunAt) {
    // Echter Sonnenstand: Stützpunkt jede Viertelstunde von ½ h vor Aufgang bis ½ h nach Untergang
    const path = [];
    for (let h = R - 0.5; h < S + 0.5; h += 0.25) path.push([h, sunScreen(sunAt(h))]);
    path.push([S + 0.5, sunScreen(sunAt(S + 0.5))]);
    sun = [[0, path[0][1]], ...path, [24, path[path.length - 1][1]]];
  } else {
    sun = [[0, HIDE_L], [R - 0.5, HIDE_L], ...arc(R, S), [S + 0.5, HIDE_R], [24, HIDE_R]];
  }

  // Mond: Bahn von kurz nach Sonnenuntergang bis kurz vor Sonnenaufgang (über Mitternacht)
  const m0 = S + 0.75, m1 = R + 24 - 0.75;
  const moonArc = arc(m0, m1, 12);
  const at = (h) => { // Position auf der Mondbahn zur Stunde h (m0 <= h <= m1)
    const t = (h - m0) / (m1 - m0), x = -32 + 64 * t, y = 2 - 21 * Math.sin(Math.PI * t);
    return `translate(${x.toFixed(1)}vw,${y.toFixed(1)}vh)`;
  };
  const moon = [[0, at(24)], ...moonArc.filter(([h]) => h > 24).map(([h, v]) => [h - 24, v]),
    [R - 0.25, HIDE_R], [S + 0.25, HIDE_L], ...moonArc.filter(([h]) => h < 24), [24, at(24)]];

  const delay = Math.round(nowHours * 3600 + lead) % 86400;
  return [
    START,
    `    /* Erzeugt von .github/daytime/build.mjs – Sonne ${fmt(R)}–${fmt(S)}, Stand ${fmt(nowHours)} (Wiener Zeit) */`,
    keyframes('tod-sky', sky, 'background-color'),
    keyframes('tod-stars', stars, 'opacity'),
    keyframes('tod-birds', birds, 'opacity'),
    keyframes('tod-sun', sun, 'transform'),
    keyframes('tod-moon', moon, 'transform'),
    `    body,.sun,.moon,.night,.fireflies,.birds{ animation-delay:-${delay}s }`,
    `    ${END}`,
  ].join('\n');
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop());
if (isMain) {
  const [file, ...args] = process.argv.slice(2);
  if (!file) { console.error('Aufruf: node build.mjs <index.html> [--at ISO | --default]'); process.exit(2); }
  let opts, moon;
  if (args[0] === '--default') {
    opts = { rise: 7, set: 17, nowHours: 12, lead: 0 };
    moon = { fraction: 1, waxing: true };
  } else {
    const now = args[0] === '--at' ? new Date(args[1]) : new Date();
    moon = moonPhase(now);
    const noon = new Date(now); noon.setUTCHours(11, 0, 0, 0);
    const { rise, set } = sunTimes(noon);
    const R = localHours(rise);
    // Ortszeit h → Zeitpunkt (zwischen Auf- und Untergang gibt es keine Zeitumstellung)
    const sunAt = (h) => solarPosition(new Date(rise.getTime() + (h - R) * 3600000));
    opts = { rise: R, set: localHours(set), nowHours: localHours(now), sunAt };
    const p = solarPosition(now);
    console.log(`Sonnenstand jetzt: Höhe ${p.alt.toFixed(1)}°, Azimut ${p.az.toFixed(1)}°`);
  }
  const html = fs.readFileSync(file, 'utf8');
  const a = html.indexOf(START), b = html.indexOf(END);
  if (a < 0 || b < 0) { console.error(`Marker ${START} … ${END} fehlen in ${file}`); process.exit(1); }
  const block = buildBlock(opts);
  let out = html.slice(0, a) + block.trimStart() + html.slice(b + END.length);
  const ma = out.indexOf(MOON_START), mb = out.indexOf(MOON_END);
  if (ma < 0 || mb < 0) { console.error(`Marker ${MOON_START} … ${MOON_END} fehlen in ${file}`); process.exit(1); }
  out = out.slice(0, ma + MOON_START.length) + moonShape(moon) + out.slice(mb);
  fs.writeFileSync(file, out);
  console.log(block.split('\n')[1].trim());
  console.log(`Mond: ${Math.round(moon.fraction * 100)} % beleuchtet, ${moon.waxing ? 'zunehmend' : 'abnehmend'}`);
}
