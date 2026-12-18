// Prüft, ob die Seite im Ziel-Browser des Screensavers läuft:
// Samsung Internet 2.1 auf Tizen 4.0 (Samsung Smart TV) = Chromium 56, ohne JavaScript.
//
// 1. Kein JavaScript (<script>, on…-Attribute, javascript:-URLs).
// 2. Jede CSS-Eigenschaft, jeder Wert-Keyword, jede Funktion, jede At-Rule und jeder
//    Pseudo-Selektor muss laut MDN browser-compat-data in Chrome <= 56 unterstützt sein.
// 3. Keine var() in @keyframes (in alten Engines nicht verlässlich).
// 4. HTML- und SVG-Elemente müssen in Chrome <= 56 unterstützt sein.
//
// Aufruf: node check.mjs [Dateien…]   (Standard: alle .html-Dateien im Repo-Root)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';
import bcd from '@mdn/browser-compat-data' with { type: 'json' };

const TARGET = { label: 'Samsung Internet 2.1 / Tizen 4.0 (Chromium 56)', chrome: 56 };

// Media-Features, die ein alter Browser einfach als „trifft nicht zu“ wertet: harmlos.
const IGNORABLE_MEDIA_FEATURES = new Set(['prefers-reduced-motion', 'prefers-color-scheme', 'prefers-contrast']);
// Funktionen, die keine eigene BCD-Einträge brauchen oder seit jeher unterstützt sind.
const BASIC_FUNCTIONS = new Set(['url', 'rgb', 'rgba', 'hsl', 'hsla', 'attr', 'format', 'local']);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const files = process.argv.slice(2).length
  ? process.argv.slice(2)
  : fs.readdirSync(root).filter((f) => f.endsWith('.html')).map((f) => path.join(root, f));

let errors = 0;
let warnings = 0;
const report = (level, file, line, msg) => {
  const rel = path.relative(root, file);
  if (level === 'error') errors++; else warnings++;
  // GitHub-Actions-Annotation + lesbare Zeile
  console.log(`::${level} file=${rel},line=${line}::${msg}`);
};

// Liefert die erste Chrome-Version aus einem BCD-Eintrag (false = nie, null = unbekannt).
function chromeVersion(compat, prefix = '') {
  if (!compat) return null;
  let entries = compat.support?.chrome;
  if (!entries) return null;
  if (!Array.isArray(entries)) entries = [entries];
  const usable = entries.filter((e) => !e.flags && !e.partial_implementation_only && (e.prefix || '') === prefix && !e.alternative_name);
  if (!usable.length) return false;
  let best = false;
  for (const e of usable) {
    const v = e.version_added;
    if (v === true) return 0;
    if (v === false || v == null) { if (v == null && best === false) best = null; continue; }
    const n = parseFloat(String(v).replace('≤', ''));
    if (e.version_removed && parseFloat(e.version_removed) <= TARGET.chrome) continue;
    if (best === false || best === null || n < best) best = n;
  }
  return best;
}

function check(file, line, what, compat, prefix = '') {
  const v = chromeVersion(compat, prefix);
  if (v === null) { report('warning', file, line, `${what}: Unterstützung in Chrome unbekannt`); return; }
  if (v === false) { report('error', file, line, `${what}: in Chrome nicht unterstützt (Ziel: ${TARGET.label})`); return; }
  if (v > TARGET.chrome) report('error', file, line, `${what}: erst ab Chrome ${v}, Ziel ist ${TARGET.label}`);
}

const lineOf = (text, index) => text.slice(0, index).split('\n').length;

function checkCss(file, css, startLine) {
  let ast;
  try { ast = postcss.parse(css); } catch (e) {
    report('error', file, startLine + (e.line || 1) - 1, `CSS kann nicht gelesen werden: ${e.reason || e.message}`);
    return;
  }
  const at = (node) => startLine + (node.source?.start?.line || 1) - 1;

  ast.walkDecls((decl) => {
    const raw = decl.prop.toLowerCase();
    if (raw.startsWith('--')) return; // eigene Variablen
    const m = raw.match(/^(-webkit-|-moz-|-ms-|-o-)?(.*)$/);
    const prefix = m[1] || '';
    const prop = m[2];
    const pc = bcd.css.properties[prop];
    if (!pc) { report('warning', file, at(decl), `Unbekannte Eigenschaft „${raw}“`); return; }
    check(file, at(decl), `Eigenschaft „${raw}“`, pc.__compat, prefix);

    const value = decl.value.toLowerCase();
    // Funktionen wie clamp(), min(), translateX() …
    for (const [, fnRaw] of decl.value.matchAll(/([a-zA-Z-]+)\(/g)) {
      const fn = fnRaw.toLowerCase();
      if (BASIC_FUNCTIONS.has(fn) || fn.endsWith('-gradient') && bcd.css.types.gradient?.[fn]) {
        if (bcd.css.types.gradient?.[fn]) check(file, at(decl), `Funktion „${fn}()“`, bcd.css.types.gradient[fn].__compat);
        continue;
      }
      const tf = bcd.css.types['transform-function'] || {};
      const tfKey = Object.keys(tf).find((k) => k.toLowerCase() === fn);
      const t = bcd.css.types[fn] || (tfKey && tf[tfKey]) || bcd.css.types.color?.[fn] || bcd.css.types.image?.[fn];
      if (t?.__compat) check(file, at(decl), `Funktion „${fn}()“`, t.__compat);
      else report('warning', file, at(decl), `Unbekannte Funktion „${fn}()“`);
      if (fn === 'var' && decl.parent?.parent?.type === 'atrule' && /keyframes$/.test(decl.parent.parent.name)) {
        report('error', file, at(decl), 'var() in @keyframes ist in alten Engines nicht verlässlich');
      }
    }
    // Wert-Keywords mit eigenem BCD-Eintrag (z. B. display:grid, overflow:clip)
    const plain = value.replace(/[a-z-]+\([^)]*\)/g, ' ');
    for (const [kw] of plain.matchAll(/[a-z][a-z-]*/g)) {
      const sub = pc[kw.replace(/-/g, '_')] || pc[kw];
      if (sub?.__compat && kw !== '__compat') check(file, at(decl), `Wert „${raw}: ${kw}“`, sub.__compat);
    }
  });

  ast.walkAtRules((rule) => {
    const name = rule.name.toLowerCase().replace(/^-webkit-/, '');
    const ar = bcd.css['at-rules'][name];
    if (!ar) { report('warning', file, at(rule), `Unbekannte At-Rule „@${rule.name}“`); return; }
    check(file, at(rule), `At-Rule „@${rule.name}“`, ar.__compat);
    if (name === 'media') {
      for (const [, feat] of rule.params.toLowerCase().matchAll(/\(\s*([a-z-]+)/g)) {
        const f = feat.replace(/^(min|max)-/, '');
        if (IGNORABLE_MEDIA_FEATURES.has(f)) continue; // wird von alten Browsern einfach ignoriert
        if (ar[f]?.__compat) check(file, at(rule), `Media-Feature „${feat}“`, ar[f].__compat);
      }
    }
  });

  ast.walkRules((rule) => {
    if (rule.parent?.type === 'atrule' && /keyframes$/.test(rule.parent.name)) return;
    for (const [, pseudo] of rule.selector.toLowerCase().matchAll(/::?([a-z-]+)/g)) {
      const s = bcd.css.selectors[pseudo];
      if (s?.__compat) check(file, at(rule), `Selektor „:${pseudo}“`, s.__compat);
      else report('warning', file, at(rule), `Unbekannter Selektor „:${pseudo}“`);
    }
  });
}

for (const file of files) {
  const html = fs.readFileSync(file, 'utf8');

  // 1. Kein JavaScript
  for (const m of html.matchAll(/<script\b/gi)) report('error', file, lineOf(html, m.index), '<script> gefunden: Die Seite muss ohne JavaScript laufen');
  for (const m of html.matchAll(/<[^>]*\son[a-z]+\s*=/gi)) report('error', file, lineOf(html, m.index), 'Event-Handler-Attribut (on…) gefunden: Die Seite muss ohne JavaScript laufen');
  for (const m of html.matchAll(/javascript:/gi)) report('error', file, lineOf(html, m.index), 'javascript:-URL gefunden: Die Seite muss ohne JavaScript laufen');

  // 2./3. CSS in <style>-Blöcken und style-Attributen
  for (const m of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    const start = m.index + m[0].indexOf('>') + 1;
    checkCss(file, m[1], lineOf(html, start));
  }
  for (const m of html.matchAll(/\sstyle="([^"]*)"/gi)) {
    checkCss(file, `x{${m[1]}}`, lineOf(html, m.index));
  }

  // 4. HTML- und SVG-Elemente
  const seen = new Set();
  for (const m of html.matchAll(/<([a-zA-Z][a-zA-Z0-9]*)\b/g)) {
    const tag = m[1];
    if (seen.has(tag)) continue;
    seen.add(tag);
    const el = bcd.html.elements[tag.toLowerCase()] || bcd.svg.elements[tag];
    if (el?.__compat) check(file, lineOf(html, m.index), `Element <${tag}>`, el.__compat);
    else report('warning', file, lineOf(html, m.index), `Unbekanntes Element <${tag}>`);
  }
}

console.log(`\n${TARGET.label}: ${files.length} Datei(en) geprüft, ${errors} Fehler, ${warnings} Warnungen.`);
process.exit(errors ? 1 : 0);
