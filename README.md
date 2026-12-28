# ADERLASS – Sturz ins Herz

Ein Pixel-Arcade-Spiel für den Browser, geschrieben in [Blood](https://github.com/anomalyco/blood).
Du stürzt als kleiner Vampir durch die Adern eines schlafenden Titanen, bis zu seinem Herzen.

| Taste | Wirkung |
|---|---|
| A D oder ← → | laufen |
| Leertaste | springen, in der Luft nach unten schießen (bremst den Fall) |
| P oder Esc | Pause |
| M | Ton an/aus |

Auf dem Handy erscheinen Knöpfe unter dem Spielfeld.

- Landen oder auf Gegner springen lädt die Munition nach. Stachelige Antikörper nur abschießen!
- Kills ohne Bodenkontakt zählen als Combo. Ab 5 gibt es einen Bonus, ab 12 ein Herz.
- 50 Blutstropfen heilen ein Herz.
- Nach jeder der ersten vier Ebenen wählst du eine von drei Gaben. In Ebene 5 wartet der Boss.

## Auf GitHub Pages veröffentlichen

Das fertige Spiel liegt in `docs/`. Unter **Settings → Pages** als Quelle **Deploy from a branch** wählen,
dann den Branch und den Ordner **/docs**. Ein Build auf GitHub ist nicht nötig.

## Entwickeln

```sh
curl -fsSL https://blood-lang.org/install.sh | sh   # Blood, braucht dazu clang und wasm-ld
./build.sh                                          # prüfen, testen, docs/aderlass.wasm bauen
python3 -m http.server -d docs                      # http://localhost:8000
node tools/soak.mjs                                 # ein Bot spielt das gebaute Spiel
```

Gebaut mit Blood 0.0.25. Die Sprache ist noch Pre-Alpha, neuere Versionen können Anpassungen verlangen.

`game/` enthält das ganze Spiel in Blood: `world` (Ebenen), `sim` (Regeln), `draw`, `gfx` und `sprites` (Bild),
`audio` (Synthesizer und Musik), `main` (WebAssembly-Exporte). `docs/index.html` reicht nur Pixel, Ton und Tasten durch.
