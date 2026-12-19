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

export function buildBlock({ rise, set, nowHours, lead = LEAD_SECONDS }) {
  const R = rise, S = set;
  const HIDE_L = 'translate(-35vw,26vh)', HIDE_R = 'translate(35vw,26vh)';
  const ch = '#282828' /* charcoal-100 */;

  const sky = [[0, ch], [R - 0.75, ch], [R, '#E7E4E2' /* haze-100 */], [R + 0.75, '#F3F1F0' /* haze-50 */],
    [S - 1, '#F3F1F0' /* haze-50 */], [S - 0.25, '#E7E4E2' /* haze-100 */], [S + 0.25, '#E7E4E2' /* haze-100 */], [S + 1, ch], [24, ch]];
  // Bergketten: tagsüber Haze, nachts im Himmelston (dunkle Silhouette, die Mond und Sterne verdeckt)
  const mn = ch;
  const band = (day) => [[0, mn], [R - 0.75, mn], [R, day], [S + 0.25, day], [S + 1, mn], [24, mn]];
  const glow = [[0, mn], [R - 0.75, mn], [R, '#F9C6C4' /* ember-40 */], [R + 0.75, '#ECE9E7' /* haze-80 */],
    [S - 1, '#ECE9E7' /* haze-80 */], [S - 0.25, '#F9C6C4' /* ember-40 */], [S + 0.25, '#F9C6C4' /* ember-40 */], [S + 1, mn], [24, mn]];
  const stars = [[0, 1], [R - 0.75, 1], [R, 0], [S + 0.25, 0], [S + 1, 1], [24, 1]];
  const birds = [[0, 0], [R - 0.5, 0], [R, 1], [S, 1], [S + 0.75, 0], [24, 0]];
  const sun = [[0, HIDE_L], [R - 0.5, HIDE_L], ...arc(R, S), [S + 0.5, HIDE_R], [24, HIDE_R]];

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
    keyframes('tod-c1', band('#ECE9E7' /* haze-80 */), 'color'),
    keyframes('tod-c2', band('#E7E4E2' /* haze-100 */), 'color'),
    keyframes('tod-c3', glow, 'color'),
    keyframes('tod-stars', stars, 'opacity'),
    keyframes('tod-birds', birds, 'opacity'),
    keyframes('tod-sun', sun, 'transform'),
    keyframes('tod-moon', moon, 'transform'),
    `    body,.sun,.moon,.night,.fireflies,.birds,.c1 svg,.c2 svg,.c3 svg{ animation-delay:-${delay}s }`,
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
    opts = { rise: localHours(rise), set: localHours(set), nowHours: localHours(now) };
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
