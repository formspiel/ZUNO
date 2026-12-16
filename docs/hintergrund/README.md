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

## Übergabe an eine neue Claude-Code-Session

Den folgenden Text in die Session des anderen Projekts kopieren.
Variante A, wenn die Session Zugriff auf GitHub-Repo `formspiel/zuno`
hat; sonst Variante B (die Datei `zuno-hintergrund.css` vorher ins
Projekt legen).

---

> **Aufgabe:** Übernimm den atmosphärischen Hintergrund aus meinem
> Projekt ZUNO in dieses Projekt. Mein Sohn hat ihn gestaltet, er soll
> genau so aussehen wie dort.
>
> **Quelle (Variante A):** Repository `formspiel/zuno`, Ordner
> `docs/hintergrund/` auf Branch `claude/hopeful-cori-4xo8k9` (bzw.
> `main`, falls dorthin übernommen). Dort liegen
> `zuno-hintergrund.css` (eigenständig), `demo.html` und Screenshots
> als Sollbild. Hänge das Repo mit add_repo an und lies die Dateien.
>
> **Quelle (Variante B):** Die Datei `zuno-hintergrund.css` liegt
> bereits in diesem Projekt (Pfad: ______).
>
> **Was der Hintergrund ist:** Reines CSS ohne Bilder oder JS. Zwei
> feste Ebenen: `body::before` mit fünf weichgezeichneten radialen
> Farbflecken (Lila #7d69e8, #6351c7, Lime #c9ef9a, Lavendel #ac9dff,
> helles Zentrum), um −12° gedreht; `body::after` mit einem
> weichgezeichneten `conic-gradient`-Schleier, um −18° gedreht.
> Grundfarbe auf `html`: #f5f5f8 (hell) bzw. #111019 (dunkel). Hell-
> und Dunkelmodus über `prefers-color-scheme`, alle Farben als
> CSS-Variablen `--bg-*`.
>
> **Bitte so vorgehen:**
> 1. Schau dir an, wie dieses Projekt Styles einbindet (globales CSS,
>    Tailwind, CSS-Module, Framework-Layout …) und baue das CSS dort
>    passend ein. Farbwerte, Positionen, Blur und Drehwinkel nicht
>    verändern.
> 2. Stelle sicher: `body` hat `position: relative; isolation:
>    isolate; background: transparent`, `html` trägt `--bg`. Prüfe,
>    ob Layout-Container darüber eine deckende Hintergrundfarbe haben,
>    und mach sie durchsichtig, sonst ist der Hintergrund verdeckt.
> 3. Prüfe, ob `body::before`/`body::after` schon belegt sind; falls
>    ja, nimm stattdessen ein eigenes festes Element
>    (`<div class="zuno-bg" aria-hidden="true">` mit zwei Kindern).
> 4. Falls das Projekt einen eigenen Dunkelmodus-Schalter hat (z. B.
>    Klasse `.dark` oder `data-theme`), hänge die Dunkel-Variablen
>    zusätzlich daran.
> 5. Starte die App und mach Screenshots in hell und dunkel, Desktop
>    und Handy-Breite, und vergleiche mit den Vorschau-Bildern aus
>    ZUNO. Zeig mir das Ergebnis.

---
