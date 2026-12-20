# Tabla Taal Metronome

A web-based metronome for practicing Indian classical percussion (tabla) taals. Select from authentic beat cycles, adjust tempo and volume, and practice with visual beat markers for sam (beat 1), tali (clap), and khali (wave).

## Features

- **7 Authentic Taals**: Teentaal, Ektaal, Jhaptaal, Rupak, Dadra, Kehrawa, Bhajani
- **Visual Beat Display**: 2×8 grid showing each beat with theka syllables (bols)
- **Beat Marking**: Sam (gold), Tali (orange), Khali (teal) automatically highlighted
- **Tempo Control**: 20–300 BPM with ÷2 / ×2, ±1 and ±5 buttons, Vilambit / Madhya / Dhrut presets, or tap the BPM to type a tempo
- **Volume Control**: ±5 steps and mute; tabla samples, synthesized clicks or manjira
- **Elapsed Time**: Shown in hh:mm:ss at the right of the bottom bar
- **Sound Profiles**: Choose from 'Default', 'Bright', 'Mellow', or 'Melodic' sound characteristics.
- **Lead-in**: Playback starts a few beats before sam (beat 13 in Teentaal) so you have time to get ready and come in on sam
- **Kayda Practice**: Drop a kayda PDF on the page (or type the bols in). The taal, tempo, theme, variations and tihais are read from it, and the bols are shown as a grid that follows the beat while the theka plays. Practice runs the theme twice, then each variation followed by the theme (untick "Theme between variations" to go straight from one variation to the next, and choose how many times to "Play each variation" before moving on), then the tihai, and stops. Turn on "Repeat section" to loop the theme, a variation or the tihai; pick another section to loop that instead, or turn it off to go on from there. Jump to any section at any time; the change happens on a sam, once the current section has finished. Restart takes effect at once, with a short lead-in. Two example kaydas are included in the dropdown; editing one saves your own copy. If the PDF's layout isn't recognised cleanly, an editor opens so you can check and correct the bols first. Every kayda you add is saved in the browser (local storage — only the bols, not the PDF), so you can switch between them from the dropdown, edit them, or remove them. The PDF is read in the browser and never uploaded.
- **Kayda Tempo**: Picking a kayda leaves the tempo as it is. If it is outside the kayda's range, a "Play at …" button next to the range sets the slowest tempo.
- **Play Kayda Bols**: On whenever you pick or add a kayda: you hear the kayda or tukra itself in place of the theka (untick it for the theka); with the click or manjira sound, both play. A word such as "DhaSGheGhe" is split into its bols, each given an equal share of the beat (S and - are rests). Where that doesn't fit the section's count, "Dhin" may take two shares ("NageDhin") and runs such as "Titkit" go at double speed ("DhageTitkit"). "TitKit" and "TitKiTe" are played as TiReKiTe. If a beat is timed wrongly, put dots between its equal parts in the editor: "Dha.TiTe". Every bol in it is played from recordings, and a quick TiReKiTe or TiTe from a recording of the whole phrase. "Dhin Dhinagina" and "Tin Tinakina" are played as they are in a kayda, also when they run over two beats ("NageDhin Dhinagina"): the first stroke rings open and is stopped halfway. When two Ghes or two Kes come together, tick "Paired Ghe/Ke" to have the first played with the pointer finger and the second with the others; tap a beat in the grid to switch only that one (two dots mark the paired ones). In TiTa (or TiTe) the Ti is played with three fingers and the Ta with the pointer; tap a beat with one to reverse it (two arrows mark the reversed ones). Each kayda remembers its own choice.
- **Tukra Practice**: A PDF (or typed text) with a set of tukras, such as "1. (Delhi Gharana)" or "# Tukra 1", loads as tukras. Pick one and it loops: it starts on sam, lands on the next sam, the theka plays the rest of that cycle, and it starts again. Untick "Theka between repeats" to start the next round on the landing sam instead, for drilling the bols. Picking another switches after the current tukra has landed.
- **Layout**: A control bar at the bottom of the screen holds Start/Stop, tempo, volume, the current section and the elapsed time. The taal, sound and tempo presets sit above the beat circles. Each panel can be folded, and the beat cycle turns compact while a kayda is loaded.
- **Hand Positions**: Press "Show the hands" under the beat circles (or H) to see 3D hands play the theka in time, or the kayda when "Play kayda bols" is ticked. The fingertips that strike light up, the skin glows where they land, and a strip beside them (below, on a phone) shows the beat being played and the next ones. Drag to turn it, or switch to the player's view. Below it, play one bol at a time (Back, Again, Next, or the arrow keys) and choose half or quarter speed for slow motion. With the metronome stopped, tap any bol of the theka or kayda to hear it and see it played. Dha, Dhin, Tin, Tun, Na, Ge, Ti, Re and Ki were tracked from recordings with two cameras, and so were the movements between them in Dha TiReKiTe Dha and Dha TiTe Dha; Ta is shown as Na, Ra as Re, and Ka as Ki.
- **Colour Themes**: Rosewood (the default), Holi, Midnight, Charcoal or Classic from the dropdown at the top, each in light and dark; the choice is remembered
- **Keyboard Shortcuts**: Space to start/stop, M to mute, ↑/↓ for the tempo (Shift: by 5), H to show the hands, ←/→ to step through the bols. Press ? or the ? button for the list.
- **Settings**: Page size, colour theme and light/dark are under the ⚙ button.
- **Phones**: The bottom bar is one row (Start, tempo, time); the ··· button opens volume and the ÷2 / ×2 / ±5 tempo steps.

## Try It

[Open the metronome](https://selfmodify.github.io/tabla-metronome/)

Or run it locally with `npm run dev` and open http://localhost:3000. Reading kayda PDFs uses a bundled copy of [pdf.js](https://github.com/mozilla/pdf.js) (`vendor/pdfjs/`), which browsers only load from a web server, not from a file opened directly. The hands in the "Show hand positions" view (`hand-model.js`) are made from the [MakeHuman](http://www.makehumancommunity.org/) base mesh and skins, which are CC0.

## Notes

The theka syllables shown are simplified, commonly-taught versions. Actual bol phrasing varies by gharana tradition.
