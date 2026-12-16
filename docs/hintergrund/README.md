# ZUNO-Hintergrund für andere Projekte

Der atmosphärische Hintergrund aus ZUNO (lila/lime Farbwolken mit
Hell- und Dunkelmodus), herausgelöst zum Weiterverwenden.

| Hell | Dunkel |
|---|---|
| ![Hell](vorschau-hell.png) | ![Dunkel](vorschau-dunkel.png) |

## Dateien

| Datei | Inhalt |
|---|---|
| `zuno-hintergrund.css` | Der komplette Hintergrund, eigenständig, ohne Abhängigkeiten |
| `demo.html` | Vorschau-Seite mit einer Glas-Karte, im Browser öffnen |
| `vorschau-*.png` | Screenshots hell, dunkel und Handy |

Original im ZUNO-Code: `css/app.css`, Farbwerte in Abschnitt 1 und 2
(`--bg`, `--bg-iris` … `--bg-flow-purple`), die Ebenen im letzten
Abschnitt „ZUNO · ADAPTIVE ATMOSPHERIC BACKGROUND“.

## So funktioniert er

- **Reines CSS**: keine Bilder, kein JavaScript, keine Animation.
- **Ebene 1 (`body::before`)**: fünf weiche, elliptische Farbflecken
  (Iris-Lila oben links, Lila oben rechts, Lime unten rechts,
  Lavendel unten links, helles Zentrum), weichgezeichnet und um −12°
  gedreht.
- **Ebene 2 (`body::after`)**: ein kegelförmiger Farbschleier
  (`conic-gradient`) in organischer Form, stärker weichgezeichnet und
  um −18° gedreht.
- **Grundfarbe**: `html` trägt `--bg` (#f5f5f8 hell, #111019 dunkel).
- **Hell/Dunkel**: automatisch über `prefers-color-scheme`, nur die
  Variablen wechseln.
- **Handy (≤ 760 px)**: die Ebenen werden größer gezogen, damit keine
  Kanten sichtbar werden.

### Damit es klappt (wichtig)

1. `body` braucht `position: relative` und `isolation: isolate`, sonst
   rutschen die Ebenen mit negativem `z-index` hinter `html` und sind
   unsichtbar.
2. `body` muss **durchsichtig** sein (`background: transparent`). Auch
   große Container direkt darüber (App-Hülle, Layout-Wrapper) dürfen
   keine deckende Hintergrundfarbe haben.
3. `body::before` und `body::after` dürfen im Zielprojekt nicht schon
   anderweitig benutzt werden.
4. Am schönsten wirkt er mit halbtransparenten „Glas“-Flächen
   (`backdrop-filter: blur(...)`), siehe `demo.html`.
