# Screensaver

Eine kleine HTML/CSS-Screensaver-Seite

## Online-Version

Das Projekt wird mit dem Workflow [`deploy-pages.yml`](.github/workflows/deploy-pages.yml) automatisch nach GitHub Pages veröffentlicht. So richtest du die Online-Version ein:

1. Aktiviere GitHub Pages in den Repository-Einstellungen (`Settings → Pages`) und wähle als Source die Option „GitHub Actions“.
2. Stelle sicher, dass deine Änderungen auf dem Branch `main` liegen (oder dort hin gemergt werden).
3. Warte, bis der Workflow in der Actions-Übersicht erfolgreich durchgelaufen ist.

Nach einem erfolgreichen Lauf findest du die Seite unter

```
https://<dein-github-benutzername>.github.io/screensaver/
```

Öffne die URL einfach in einem aktuellen Browser (z. B. Chrome, Firefox, Edge oder Safari) und der Screensaver lädt automatisch.


## Ziel-Browser

Der Screensaver läuft auf einem Samsung Smart TV mit **Samsung Internet 2.1 auf Tizen 4.0** (technisch Chromium 56, 1920×1080) und muss **ohne JavaScript** funktionieren.

Der Workflow [`browser-compat.yml`](.github/workflows/browser-compat.yml) prüft das bei jedem Pull Request und vor jedem Deploy. Er schlägt fehl, wenn die Seite JavaScript enthält oder CSS, HTML bzw. SVG nutzt, das Chrome 56 laut [MDN browser-compat-data](https://github.com/mdn/browser-compat-data) noch nicht kann (z. B. `clamp()`, `aspect-ratio`, `inset`, `display:grid`).

Lokal ausführen:

```
cd .github/compat
npm ci
npm run check
```

## Tageszeit

Die Szene folgt der Tageszeit in Wien: Morgen- und Abenddämmerung, Tag mit wandernder Sonne und Nacht mit Mond und Sternen. Sonnenauf- und -untergang entsprechen den echten Zeiten des jeweiligen Tages.

Auch der Sonnenstand ist echt: Beim Deploy wird für jede Viertelstunde des Tages die Höhe und Himmelsrichtung (Azimut) der Sonne über Wien berechnet (NOAA-Algorithmus). Der Blick geht nach Süden, Osten ist links. Im Sommer geht die Sonne weit links im Nordosten auf, steigt mittags hoch und geht weit rechts unter; im Winter zieht sie einen kurzen, flachen Bogen. Die Höhe ist mit einer Wurzel-Skala abgebildet, damit auch die tiefe Wintersonne frei über den Hügeln steht.

Weil der TV-Browser kein JavaScript ausführt, kennt die Seite die Uhrzeit nicht selbst. Der Tagesablauf ist deshalb eine 24-Stunden-CSS-Animation. Der Deploy-Workflow wird alle 15 Minuten von einem externen Taktgeber gestartet und setzt mit [`build.mjs`](.github/daytime/build.mjs) die Keyframes für die heutigen Sonnenzeiten und den Startpunkt auf die aktuelle Wiener Uhrzeit. Die Zeitzone `Europe/Vienna` berücksichtigt die Sommerzeit automatisch. Die Seite im Repo enthält einen Standardstand (12:00 Uhr, Sonne 07:00–17:00 Uhr).

### Externer Taktgeber einrichten

GitHub-Zeitpläne laufen oft verspätet oder fallen aus. Deshalb startet ein externer Dienst den Deploy:

1. Auf GitHub unter *Settings → Developer settings → Fine-grained personal access tokens* ein Token nur für dieses Repository anlegen, Berechtigung **Actions: Read and write**.
2. Bei [cron-job.org](https://cron-job.org) einen Cronjob anlegen: alle 15 Minuten, Methode `POST`, URL `https://api.github.com/repos/Origamihase/screensaver/actions/workflows/deploy-pages.yml/dispatches`.
3. Header: `Authorization: Bearer <Token>`, `Accept: application/vnd.github+json`. Body: `{"ref":"main"}`.

Der GitHub-Zeitplan (stündlich) bleibt als Rückfallebene. GitHub deaktiviert ihn, wenn im Repository 60 Tage lang nichts passiert; dann im Tab „Actions“ wieder aktivieren.

Zum Testen eine bestimmte Uhrzeit erzeugen:

```
node .github/daytime/build.mjs index.html --at 2026-06-21T19:30:00Z
node .github/daytime/build.mjs index.html --default   # zurück zum Standardstand
```

### Mondphase

Beim Deploy berechnet `build.mjs` auch die aktuelle Mondphase (aus dem mittleren synodischen Monat, Genauigkeit etwa ±½ Tag) und zeichnet nur den beleuchteten Teil des Mondes, so wie man ihn von Wien aus sieht: zunehmend rechts, abnehmend links. Bei Neumond ist kein Mond zu sehen.
