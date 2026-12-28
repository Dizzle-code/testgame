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

## NEBELMARK

Ein zweites Spiel im selben Repository: Dorf aufbauen, Krieger ausbilden, andere Dörfer erobern. Bis zu acht
Dörfer auf einer Karte mit 256 × 256 Feldern, gegen den Computer oder gegen Freunde.

**Spielen:** <https://dizzle-code.github.io/testgame/nebelmark/>

### Mehrspieler ohne Vermittlungsserver

Die Browser verbinden sich direkt über WebRTC. Es gibt keinen Signalisierungs-, STUN- oder TURN-Server:
Der Gastgeber zeigt einen Einladungs-Code (QR-Code, Link oder Text), das Gerät des Gastes antwortet mit einem
zweiten Code, und den liest der Gastgeber ein. GitHub Pages liefert nur die Dateien der Seite aus.

Deshalb müssen alle Geräte **im selben Netz** sein. Manche Schul- und Gäste-WLANs trennen Geräte voneinander
(„Client Isolation“). Dann hilft ein Handy-Hotspot, mit dem sich alle verbinden.

Jedes Gerät berechnet dieselbe Welt, übertragen werden nur Befehle. Wer später einsteigt, rechnet das Spiel im
Schnelldurchlauf nach. Prüfsummen erkennen Abweichungen, und das betroffene Gerät lädt dann neu.

### Aufbau

| Pfad | Inhalt |
| --- | --- |
| `nebelmark/blood/` | Welt, Wegsuche, Kämpfe, Computergegner, Grafik, Klang und QR-Codes in Blood |
| `nebelmark/net.js`, `session.js` | Direktverbindung und Gleichschritt der Welten |
| `nebelmark/app.js` | Menüs, Eingabe und Anzeige |
| `nebelmark/vendor/jsQR.js` | QR-Leser für Browser ohne eigenen ([jsQR](https://github.com/cozmo/jsQR), Apache-2.0) |

`nebelmark/build.sh` prüft, testet und baut alles, `node nebelmark/soak.mjs` lässt Computerdörfer gegeneinander spielen.
