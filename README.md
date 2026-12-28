# HERZWACHT – Tower Defense

Ein Pixel-Tower-Defense für den Browser, geschrieben in [Blood](https://github.com/anomalyco/blood).
Beschütze das Herz vor Flöhen, Egeln, Zecken, Mücken und Vampiren: drei Karten, je 20 Wellen, danach endlos.

| Eingabe | Wirkung |
|---|---|
| 1 – 5 oder Klick unten | Turm wählen, dann auf ein freies Feld klicken |
| Klick auf einen Turm | auswählen, dann aufwerten (U) oder verkaufen (X) |
| Leertaste | nächste Welle; wer sie früh ruft, bekommt extra Blut |
| F, P, M | Tempo, Pause, Ton |
| Esc oder Rechtsklick | abbrechen |

| Turm | Stärke |
|---|---|
| Nadel | schnell und billig, schwach gegen Panzer |
| Mörser | Flächenschaden, trifft keine Mücken |
| Kälte | bremst alles im Umkreis |
| Nerv | Blitz springt auf weitere Gegner |
| Auge | große Reichweite, durchbohrt Panzer und ganze Reihen |

## Auf GitHub Pages veröffentlichen

Das fertige Spiel liegt in `docs/`. GitHub Pages kann aus dem Hauptverzeichnis (die `index.html` dort leitet weiter)
oder aus dem Ordner `/docs` ausliefern. Ein Build auf GitHub ist nicht nötig.

## Entwickeln

```sh
curl -fsSL https://blood-lang.org/install.sh | sh   # Blood, braucht dazu clang und wasm-ld
./build.sh                                          # prüfen, testen, docs/herzwacht.wasm bauen
python3 -m http.server -d docs                      # http://localhost:8000
node tools/soak.mjs                                 # Bots spielen das gebaute Spiel
```

Gebaut mit Blood 0.0.25. Die Sprache ist noch Pre-Alpha, neuere Versionen können Anpassungen verlangen.

`game/` enthält das ganze Spiel in Blood: `types` (Werte aller Türme und Gegner), `world` (Karten und Wellen),
`sim` (Regeln), `draw`, `gfx` und `sprites` (Bild), `audio` (Synthesizer und Musik), `main` (WebAssembly-Exporte).
`docs/index.html` reicht nur Pixel, Ton und Eingaben durch.
