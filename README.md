# Tabla Taal Metronome

A web-based metronome for practicing Indian classical percussion (tabla) taals. Select from authentic beat cycles, adjust tempo and volume, and practice with visual beat markers for sam (beat 1), tali (clap), and khali (wave).

## Features

- **7 Authentic Taals**: Teentaal, Ektaal, Jhaptaal, Rupak, Dadra, Kehrawa, Bhajani
- **Visual Beat Display**: 2×8 grid showing each beat with theka syllables (bols)
- **Beat Marking**: Sam (gold), Tali (orange), Khali (teal) automatically highlighted
- **Tempo Control**: 20–300 BPM with slider, ±1 buttons, and tap-tempo
- **Volume Control**: Synthesized clicks (no audio files needed)
- **Stats**: Beat counter, vibhag counter, elapsed time in hh:mm:ss
- **Sound Profiles**: Choose from 'Default', 'Bright', 'Mellow', or 'Melodic' sound characteristics.
- **Lead-in**: Playback starts a few beats before sam (beat 13 in Teentaal) so you have time to get ready and come in on sam
- **Kayda Practice**: Drop a kayda PDF on the page (or type the bols in). The taal, tempo, theme, variations and tihais are read from it, and the bols are shown as a grid that follows the beat while the theka plays. Practice runs the theme twice, then each variation followed by the theme, then the tihai, and stops. Jump to any section or restart at any time; the change happens on the next sam. If the PDF's layout isn't recognised cleanly, an editor opens so you can check and correct the bols first. The PDF is read in the browser and never uploaded.
- **Keyboard Shortcuts**: Space bar to start/stop, M to mute/unmute

## Try It

[Open the metronome](https://selfmodify.github.io/tabla-metronome/)

Or run it locally with `npm run dev` and open http://localhost:3000. Reading kayda PDFs uses a bundled copy of [pdf.js](https://github.com/mozilla/pdf.js) (`vendor/pdfjs/`), which browsers only load from a web server, not from a file opened directly.

## Notes

The theka syllables shown are simplified, commonly-taught versions. Actual bol phrasing varies by gharana tradition.
