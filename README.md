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
