(function(){
  "use strict";

  const USE_AUDIO_SAMPLES = false;

  // ---------- Taal data ----------
  const TAALS = {
    teentaal: {
      name: "Teentaal", vibhags: [4,4,4,4],
      vibhagAccents: ["sam","tali","khali","tali"],
      bols: ["Dha","Dhin","Dhin","Dha","Dha","Dhin","Dhin","Dha","Dha","Tin","Tin","Ta","Ta","Dhin","Dhin","Dha"]
    },
    ektaal: {
      name: "Ektaal", vibhags: [2,2,2,2,2,2],
      vibhagAccents: ["sam","tali","khali","tali","tali","tali"],
      bols: ["Dhin","Dhin","Dha","Ge","Ti","Ra","Ki","Ta","Dhin","Dhin","Dha","Ge"]
    },
    jhaptaal: {
      name: "Jhaptaal", vibhags: [2,3,2,3],
      vibhagAccents: ["sam","tali","khali","tali"],
      bols: ["Dhin","Na","Dhin","Dhin","Na","Tin","Na","Dhin","Dhin","Na"]
    },
    rupak: {
      name: "Rupak", vibhags: [3,2,2],
      vibhagAccents: ["khali","tali","tali"],
      bols: ["Tin","Tin","Na","Dhin","Na","Dhin","Na"]
    },
    dadra: {
      name: "Dadra", vibhags: [3,3],
      vibhagAccents: ["sam","khali"],
      bols: ["Dha","Dhin","Na","Dha","Tin","Na"]
    },
    kehrawa: {
      name: "Kehrawa", vibhags: [4,4],
      vibhagAccents: ["sam","khali"],
      bols: ["Dha","Ge","Na","Ti","Na","Ka","Dhin","Na"]
    },
    bhajani: {
      name: "Bhajani", vibhags: [4,4],
      vibhagAccents: ["sam","khali"],
      bols: ["Dhin","Ka","Dhin","Na","Tin","Ka","Tin","Na"]
    }
  };

  function totalBeats(taal){ return taal.vibhags.reduce((a,b)=>a+b,0); }

  function beatInfoTable(taal){
    const table = [];
    for (let i=0;i<taal.vibhags.length;i++){
      for (let j=0;j<taal.vibhags[i];j++){
        const isStart = j===0;
        let accent = "plain";
        if (i===0 && isStart) accent = "sam";
        else if (isStart) accent = taal.vibhagAccents[i];
        table.push({ vibhagIndex:i, isVibhagStart:isStart, accent });
      }
    }
    return table;
  }

  // Default sound parameters
  // All tones share TONE_DURATION so every beat sounds for the same length;
  // accents differ only in pitch and loudness.
  const TONE_DURATION = 0.15;
  const DEFAULT_SOUND_PROFILE = {
    samFreq1: 1046, samPeak1: 1.0,
    samFreq2: 196, samPeak2: 0.7,
    taliFreq: 784, taliPeak: 0.9,
    khaliFilterFreq: 1400, khaliPeak: 0.7,
    plainFreq: 440, plainPeak: 0.5
  };

  // ---------- State ----------
  let currentTaalKey = localStorage.getItem('tablaTaal') || "teentaal";
  let soundStyle = localStorage.getItem('tablaSound') || "tabla";
  let bpm = parseInt(localStorage.getItem('tablaBpm'), 10) || 80;
  let volume = parseFloat(localStorage.getItem('tablaVol')) || 0.8;
  let muted = localStorage.getItem('tablaMuted') === 'true';
  let currentTheme = localStorage.getItem('tablaTheme') || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

  let audioBuffers = {};
  let isLoading = USE_AUDIO_SAMPLES;
  let isPlaying = false;
  let beatTable = beatInfoTable(TAALS[currentTaalKey]);
  let beatCircleEls = [];

  let audioCtx = null;
  let masterGain = null;
  let currentBeatNumber = 0;
  let nextNoteTime = 0;
  let timerID = null;
  let beatQueue = [];
  let rafID = null;
  let playbackStartCtxTime = 0;
  let elapsedAccum = 0;

  const LOOKAHEAD_MS = 25;
  const SCHEDULE_AHEAD = 0.12, SCHEDULE_BUSY = 0.8; // further ahead while something heavy loads
  let scheduleAhead = SCHEDULE_AHEAD;

  // ---------- DOM refs ----------
  const taalSelector = document.getElementById("taalSelector");
  const soundSelector = document.getElementById("soundSelector");
  const taalTitle = document.getElementById("taalTitle");
  const beatStrip = document.getElementById("beatStrip");
  const bigBol = document.getElementById("bigBol");
  const elapsedEl = document.getElementById("elapsedTime");
  const themeToggle = document.getElementById("themeToggle");
  const dock = document.getElementById("dock");
  const dockPlay = document.getElementById("dockPlay");
  const dockBpm = document.getElementById("dockBpm");
  const dockVol = document.getElementById("dockVol");
  const dockMute = document.getElementById("dockMute");
  const dockStatus = document.getElementById("dockStatus");

  // ---------- Theme ----------
  function applyTheme(theme){
    currentTheme = theme;
    localStorage.setItem('tablaTheme', theme);
    document.documentElement.setAttribute('data-theme', theme);
    themeToggle.textContent = theme === 'dark' ? '☀️ Light' : '🌙 Dark';
    themeToggle.title = theme === 'dark' ? 'Switch to light' : 'Switch to dark';
  }

  themeToggle.addEventListener('click', ()=> {
    applyTheme(currentTheme === 'dark' ? 'light' : 'dark');
    themeToggle.blur(); // so Space starts and stops
  });

  // Colour theme: works with either light or dark. The colours are in style.css.
  const paletteSelect = document.getElementById("paletteSelect");
  function applyPalette(name){
    paletteSelect.value = name;
    if (!paletteSelect.value) paletteSelect.value = name = "rosewood"; // unknown saved name
    document.documentElement.setAttribute('data-palette', name);
  }
  paletteSelect.addEventListener('change', ()=> {
    applyPalette(paletteSelect.value);
    localStorage.setItem('tablaColourTheme', paletteSelect.value); // only when chosen
    paletteSelect.blur(); // so Space starts and stops
  });
  // The first version saved "classic" for everyone under another name, chosen
  // or not, so only the other themes are carried over from it.
  const oldPalette = localStorage.getItem('tablaPalette');
  localStorage.removeItem('tablaPalette');
  if (oldPalette && oldPalette !== "classic" && !localStorage.getItem('tablaColourTheme')){
    localStorage.setItem('tablaColourTheme', oldPalette);
  }
  applyPalette(localStorage.getItem('tablaColourTheme') || "rosewood");

  // ---------- Page size ----------
  // Enlarge the whole page so it can be read from the drum, a few feet from
  // the screen, or shrink it to fit more in. Zooming the root element reflows
  // the layout like browser zoom, so nothing overflows on narrow screens.
  const ZOOM_LEVELS = [75, 90, 100, 110, 125, 150, 175, 200];
  const zoomOut = document.getElementById("zoomOut"), zoomReset = document.getElementById("zoomReset"), zoomIn = document.getElementById("zoomIn");
  let zoomLevel = parseInt(localStorage.getItem('tablaZoom'), 10);
  if (!ZOOM_LEVELS.includes(zoomLevel)) zoomLevel = 100;

  function applyZoom(level){
    zoomLevel = level;
    localStorage.setItem('tablaZoom', level);
    document.documentElement.style.zoom = level === 100 ? "" : String(level / 100);
    zoomReset.textContent = `${level}%`;
    zoomReset.title = level === 100 ? "Page size" : "Back to 100%";
    zoomOut.disabled = level === ZOOM_LEVELS[0];
    zoomIn.disabled = level === ZOOM_LEVELS[ZOOM_LEVELS.length - 1];
  }

  const stepZoom = by => applyZoom(ZOOM_LEVELS[ZOOM_LEVELS.indexOf(zoomLevel) + by] || zoomLevel);
  for (const [btn, act] of [[zoomOut, ()=> stepZoom(-1)], [zoomReset, ()=> applyZoom(100)], [zoomIn, ()=> stepZoom(1)]])
    btn.addEventListener('click', ()=>{ act(); btn.blur(); }); // so Space starts and stops
  applyZoom(zoomLevel);

  // ---------- Settings menu ----------
  // Page size and colours are set once and left: they sit under the ⚙ button.
  const settingsOpen = document.getElementById("settingsOpen"), settingsMenu = document.getElementById("settingsMenu");
  function showSettings(on){
    settingsMenu.hidden = !on;
    settingsOpen.setAttribute("aria-expanded", on);
  }
  settingsOpen.addEventListener("click", ()=>{ showSettings(settingsMenu.hidden); settingsOpen.blur(); });
  document.addEventListener("click", e => {
    if (!settingsMenu.hidden && !settingsMenu.contains(e.target) && !settingsOpen.contains(e.target)) showSettings(false);
  });
  document.addEventListener("keydown", e => { // focus goes back to the page, so Space starts and stops
    if (e.key === "Escape" && !settingsMenu.hidden){ showSettings(false); document.activeElement.blur(); }
  });

  // ---------- Keyboard shortcuts list ----------
  const keysDialog = document.getElementById("keysDialog");
  // Closed, it hands the focus back to what had it: the page, not the ? button,
  // so that Space and the arrows work again at once.
  const showKeys = () => { if (!keysDialog.open){ document.activeElement.blur(); keysDialog.showModal(); } };
  document.getElementById("keysOpen").addEventListener("click", showKeys);
  document.addEventListener("keydown", e => {
    if (e.key === "?" && !e.ctrlKey && !e.metaKey && !e.altKey && !["INPUT", "SELECT", "TEXTAREA"].includes(e.target.tagName)){ e.preventDefault(); showKeys(); }
  });

  // ---------- Build taal selector ----------
  function buildTaalSelector(){
    taalSelector.innerHTML = "";
    Object.keys(TAALS).forEach(key=>{
      const t = TAALS[key];
      const opt = document.createElement("option");
      opt.value = key;
      opt.textContent = `${t.name} (${totalBeats(t)} beats)`;
      if (key === currentTaalKey) opt.selected = true;
      taalSelector.appendChild(opt);
    });
  }
  taalSelector.addEventListener("change", (e)=> selectTaal(e.target.value));

  soundSelector.addEventListener("change", (e)=>{
    soundStyle = e.target.value;
    localStorage.setItem('tablaSound', soundStyle);
  });

  function selectTaal(key){
    if (key === currentTaalKey) return;
    currentTaalKey = key;
    localStorage.setItem('tablaTaal', key);
    taalSelector.value = key;
    beatTable = beatInfoTable(TAALS[key]);
    stopPlayback(true);
    buildBeatStrip();
    updateStatsIdle();
    renderKaydaIdle(); // grid markers follow the taal's cycle
  }

  // ---------- Build beat strip ----------
  function buildBeatStrip(){
    const taal = TAALS[currentTaalKey];
    taalTitle.textContent = ` · ${taal.name}`;
    beatStrip.innerHTML = "";
    beatCircleEls = [];
    let beatIdx = 0;
    taal.vibhags.forEach((len, vI)=>{
      const group = document.createElement("div");
      group.className = "vibhag-group";
      for (let j=0;j<len;j++){
        const info = beatTable[beatIdx];
        const wrap = document.createElement("div");
        wrap.className = "beat";
        const dot = document.createElement("div");
        dot.className = "dot " + info.accent;
        dot.textContent = info.accent === "sam" ? "X" : (info.isVibhagStart ? (info.accent==="khali" ? "O" : String(vI+1)) : "");
        const bol = document.createElement("div");
        bol.className = "bol";
        bol.textContent = taal.bols[beatIdx] || "";
        wrap.appendChild(dot);
        wrap.appendChild(bol);
        const beat = beatIdx;
        wrap.addEventListener("click", ()=> playBeat(null, beat, wrap));
        group.appendChild(wrap);
        beatCircleEls.push(wrap);
        beatIdx++;
      }
      beatStrip.appendChild(group);
    });
    // Mark the cycle's final beat so the player can see where the turnaround is.
    if (beatCircleEls.length) beatCircleEls[beatCircleEls.length - 1].classList.add("cycle-end");
  }

  function updateStatsIdle(){
    bigBol.innerHTML = "&nbsp;";
    elapsedEl.textContent = "00:00:00";
    beatCircleEls.forEach(el=> el.classList.remove("current"));
  }

  // ---------- Audio ----------
  function ensureAudio(){
    if (!audioCtx){
      // An iPhone's silent switch mutes web audio unless the page says that it
      // plays sound the way a music app does.
      if (navigator.audioSession) try { navigator.audioSession.type = "playback"; } catch (e) { /* stays as it was */ }
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      masterGain = audioCtx.createGain();
      masterGain.gain.value = muted ? 0 : volume;
      // Fixed loudness boost, driven into the compressor below — the
      // compressor absorbs the extra peak level, so this raises overall
      // volume without distortion. Turn this up/down to taste.
      const boost = audioCtx.createGain();
      boost.gain.value = 1.8;
      // Gentle limiting so layered strokes (ring + bass + tick) don't clip.
      const compressor = audioCtx.createDynamicsCompressor();
      compressor.threshold.value = -10;
      compressor.knee.value = 15;
      compressor.ratio.value = 8;
      compressor.attack.value = 0.002;
      compressor.release.value = 0.1;
      masterGain.connect(boost).connect(compressor).connect(audioCtx.destination);
      if (USE_AUDIO_SAMPLES) loadAudioSamples();
    }
  }

  function tone(freq, time, dur, peak){
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = "triangle";
    // Start above the target pitch and drop quickly — the falling pitch is
    // what makes a synthesized hit read as a drum strike rather than a beep.
    osc.frequency.setValueAtTime(freq * 1.4, time);
    osc.frequency.exponentialRampToValueAtTime(freq, time + 0.035);
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(peak, time + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    osc.connect(gain).connect(masterGain);
    osc.start(time);
    osc.stop(time + dur + 0.02);
  }

  // Short high-frequency noise burst layered under each hit for a sharp,
  // stick-like attack; too brief to alter the perceived note length.
  function attackTick(time, peak){
    noiseHit(time, 0.02, peak, 3500);
  }

  // ---------- Synthesized tabla strokes ----------
  // Each bol is modeled on how the stroke is physically played:
  // - ring: dayan (right drum) partials as [harmonic, amplitude] pairs — the
  //   syahi patch makes tabla overtones near-harmonic, so a small stack of
  //   sine partials rings convincingly. Na/Ta strike the rim (upper partials
  //   dominate); Tin favors the fundamental.
  // - bass: bayan (left drum) with its characteristic downward pitch glide.
  // - slap: closed, damped stroke — a short filtered noise burst.
  // Compound bols (Dha = Na + Ge, Dhin = Tin + Ge) layer components.
  const TABLA_F0 = 330; // dayan tuning, ~E4

  const BOL_SOUNDS = {
    na:   { ring: [[1,0.12],[2,0.85],[3,0.3],[4,0.12]], tick: 0.3 },
    ta:   { ring: [[1,0.12],[2,0.85],[3,0.3],[4,0.12]], tick: 0.3 },
    tin:  { ring: [[1,0.8],[2,0.25],[3,0.08]], tick: 0.18 },
    tun:  { ring: [[1,0.95],[2,0.12],[3,0.04]], tick: 0.1 },
    ti:   { slap: 0.55, slapFreq: 2200 },
    ra:   { slap: 0.5, slapFreq: 2600 },
    ki:   { slap: 0.5, slapFreq: 1500 },
    ka:   { slap: 0.6, slapFreq: 700 },
    ge:   { bass: 0.95, tick: 0.12 },
    dha:  { ring: [[1,0.12],[2,0.85],[3,0.3],[4,0.12]], bass: 0.8, tick: 0.3 },
    dhin: { ring: [[1,0.8],[2,0.25],[3,0.08]], bass: 0.8, tick: 0.18 }
  };

  function partial(freq, time, dur, peak){
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(peak, time + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    osc.connect(gain).connect(masterGain);
    osc.start(time);
    osc.stop(time + dur + 0.02);
  }

  function bayanBass(time, peak){
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(150, time);
    osc.frequency.exponentialRampToValueAtTime(82, time + 0.12);
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(peak, time + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.3);
    osc.connect(gain).connect(masterGain);
    osc.start(time);
    osc.stop(time + 0.32);
  }

  // ---------- Recorded tabla strokes ----------
  // tabla-sounds.js holds a recording of some strokes; they replace the
  // synthesized ones for the bols below. A bol made of strokes on both drums
  // can be played as two recordings at once.
  const RECORDED = {
    Dha: ["Dha"], Tin: ["Tin"], Na: ["Na"], Ta: ["Na"], Ge: ["Ge"], Dhin: ["Dhin"], Tun: ["Tun"],
    Ti: ["Ti"], Ra: ["Re"], Ki: ["Ki"], Ka: ["Ki"],
    Ge1: ["Ge1"], Ge2: ["Ge2"], Ki1: ["Ki1"], Ki2: ["Ki2"] // see markPairs
  };
  const STROKE_DRUMS = { Dha: ["dayan", "bayan"], Tin: ["dayan"], Na: ["dayan"], Ge: ["bayan"], Ti: ["dayan"], Re: ["dayan"], Ki: ["bayan"], Tun: ["dayan"], Dhin: ["dayan", "bayan"],
    Ge1: ["bayan"], Ge2: ["bayan"], Ki1: ["bayan"], Ki2: ["bayan"] };
  // Phrases recorded as a whole: where each bol starts in the recording, and
  // the longest time between bols it suits (seconds); slower, they are played singly.
  const RUNS = {
    TiReKiTe: { bols: ["Ti", "Ra", "Ki", "Ti"], starts: [0, 0.101, 0.19, 0.293], slowest: 0.2 },
    TiTe: { bols: ["Ti", "Ra"], starts: [0, 0.255], slowest: 0.55 }
  };
  // "Dhin Dhinagina" and "Tin Tinakina" aren't played as their bols are singly:
  // the first stroke rings open and is stopped halfway, the second is open too. They
  // often run over two beats ("NageDhin Dhinagina"). `unit`: the time between
  // the last bols in the recording; `hands`: what hand-view.js calls each bol.
  // Where that time is longer than `slowest`, only the first two strokes come from
  // the recording. Each rings on until the next (ringOn), however slow.
  const PHRASES = {
    DhinDhinagina: { bols: ["Dhin", "Dhin", "Na", "Ge", "Na"], hands: ["Dhin1", "Dhin2"], slowest: 0.3, takes: [
      { name: "DhinDhinagina", unit: 0.279, starts: [0.001, 0.55, 0.814, 1.102, 1.384] },
      { name: "DhinDhinaginaFast", unit: 0.172, starts: [0.001, 0.33, 0.51, 0.675, 0.834] }] },
    TinTinakina: { bols: ["Tin", "Tin", "Na", "Ki", "Na"], hands: ["Tin1", "Tin2"], slowest: 0.3, takes: [
      { name: "TinTinakina", unit: 0.254, starts: [0.001, 0.489, 0.737, 1.01, 1.258] },
      { name: "TinTinakinaFast", unit: 0.145, starts: [0.001, 0.274, 0.433, 0.571, 0.706] }] }
  };
  for (const { bols, takes } of Object.values(PHRASES))
    for (const { name, starts } of takes) RUNS[name] = { bols, starts, slowest: 0, whole: true }; // found by markPhrases
  const strokeBuffers = {};
  let ringing = []; // strokes still sounding: { gain, level, drums, end }

  function loadStrokes(){
    const s = document.createElement("script");
    s.src = "tabla-sounds.js?v=1.6.0";
    s.onload = () => {
      const decoder = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 1, 44100);
      Object.entries(window.TABLA_SOUNDS).forEach(([stroke, base64]) => {
        const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
        decoder.decodeAudioData(bytes.buffer, buffer => {
          if (RUNS[stroke] && RUNS[stroke].whole) RUNS[stroke].rings = RUNS[stroke].starts.map((_, i) => ringOn(buffer, RUNS[stroke].starts, i));
          strokeBuffers[stroke] = buffer;
        },
          e => console.error(`Could not decode the recording of ${stroke}`, e));
      });
    };
    document.head.appendChild(s); // if it fails to load, the synthesized strokes stay
  }
  if (document.readyState === "complete") loadStrokes();
  else window.addEventListener("load", loadStrokes);

  // Bol `i` of a whole phrase, ringing on past where the recording has the next
  // one, for when that comes later. The last moments before it, already touched
  // by the fingers, are left out; the ones before those repeat in step with the
  // sound's own waves, dying away as fast as the stroke was.
  function ringOn(buffer, starts, i){
    const rate = buffer.sampleRate, all = buffer.getChannelData(0), n = s => Math.round(s * rate);
    const from = n(starts[i]), last = i === starts.length - 1;
    const len = (last ? all.length : n(starts[i + 1])) - from;
    const cut = len - n(0.04), blend = n(0.025), longest = Math.min(n(0.09), len - n(0.1));
    const out = new Float32Array(last ? len : cut + n(1.3));
    out.set(all.subarray(from, from + (last ? len : cut)));
    if (!last){
      const loudness = (a, b) => { let sum = 0; for (let j = a; j < b; j++) sum += out[j] * out[j]; return Math.sqrt(sum / (b - a)) + 1e-9; };
      const open = cut - blend - longest, half = (cut - open) >> 1;
      // How fast it dies away, per sample (30 to 45 dB a second; the first moments of a short one fade faster than the rest).
      const decay = Math.min(45, Math.max(30, 20 * Math.log10(loudness(open, open + half) / loudness(open + half, cut)) * rate / half)) / rate * Math.LN10 / 20;
      const even = out.slice(open, cut).map((x, j) => x * Math.exp(decay * (j - (cut - open)))); // as loud all through as at the end
      let back = longest, best = -Infinity; // how far back it matches its end best
      for (let lag = longest >> 1; lag <= longest; lag++){
        let match = 0, power = 1e-9;
        for (let j = even.length - blend; j < even.length; j++){ match += even[j] * even[j - lag]; power += even[j - lag] ** 2; }
        if (match / Math.sqrt(power) > best){ best = match / Math.sqrt(power); back = lag; }
      }
      const loop = even.slice(even.length - back);
      for (let j = 0; j < blend; j++){ // its end runs into its start
        const k = back - blend + j, t = (j + 1) / blend;
        loop[k] = loop[k] * (1 - t) + even[even.length - blend - back + j] * t;
      }
      for (let j = cut - blend; j < out.length; j++)
        out[j] = loop[(((j - cut) % back) + back) % back] * Math.exp(-decay * (j - cut)) * Math.min(1, (out.length - j) / n(0.05));
    }
    const ring = new AudioBuffer({ length: out.length, sampleRate: rate });
    ring.copyToChannel(out, 0);
    return ring;
  }

  // Returns false if this bol has no recording (yet).
  function playRecorded(bol, accent, time){
    const strokes = RECORDED[bol];
    if (!strokes || !strokes.every(s => strokeBuffers[s])) return false;
    // Striking a drum stops what it was sounding.
    const struck = strokes.flatMap(s => STROKE_DRUMS[s]);
    ringing = ringing.filter(r => {
      if (r.end <= time) return false;
      if (!r.drums.every(d => struck.includes(d))) return true;
      r.gain.gain.setTargetAtTime(0, time, 0.012);
      return false;
    });
    // Set to peak slightly below the synthesized strokes.
    const level = accent === "sam" ? 0.95 : accent === "tali" ? 0.84 : 0.76;
    strokes.forEach(s => {
      const source = audioCtx.createBufferSource(), gain = audioCtx.createGain();
      source.buffer = strokeBuffers[s];
      gain.gain.value = level;
      source.connect(gain).connect(masterGain);
      source.start(time);
      ringing.push({ gain, level, drums: STROKE_DRUMS[s], end: time + source.buffer.duration });
    });
    return true;
  }

  // Bol `i` of a recorded phrase. Returns false if it isn't loaded.
  function playRunBol({ name, i }, accent, time){
    const { bols, starts, rings } = RUNS[name], buffer = rings ? rings[i] : strokeBuffers[name];
    if (!buffer) return false;
    const source = audioCtx.createBufferSource(), fade = audioCtx.createGain(), gain = audioCtx.createGain();
    const start = rings ? 0 : starts[i], length = rings ? buffer.duration : (starts[i + 1] || buffer.duration) - start;
    const level = accent === "sam" ? 0.95 : accent === "tali" ? 0.84 : 0.76;
    // Each bol of a whole phrase was recorded with the ones before still ringing.
    if (RUNS[name].whole) ringing = ringing.filter(r => {
      if (r.run !== name) return true;
      // In TiNaKiNa the Na rings on through the Ki, which is on the other drum;
      // the recording of the Ki has too little of it left.
      if (bols[i] === "Ki" && r.drums.every(d => d === "dayan")) return true;
      r.gain.gain.setTargetAtTime(0, time, 0.008);
      return false;
    });
    source.buffer = buffer;
    gain.gain.value = level;
    fade.gain.setValueAtTime(1, time);
    fade.gain.setValueAtTime(1, time + length - 0.012);
    fade.gain.linearRampToValueAtTime(0, time + length);
    source.connect(fade).connect(gain).connect(masterGain);
    source.start(time, start, length);
    ringing.push({ gain, level, drums: STROKE_DRUMS[bols[i]] || ["dayan"], end: time + length, run: name });
    return true;
  }

  // For fast phrases: strikes on `drums` at `time` also cut strokes that have
  // no recording of their own, and quieten a recording of both drums when only
  // one of them is struck again (the other drum is still ringing in it).
  function dampDrums(drums, time){
    ringing = ringing.filter(r => {
      const left = r.drums.filter(d => !drums.includes(d));
      if (left.length === r.drums.length) return true;
      r.gain.gain.setTargetAtTime(left.length ? r.level * 0.45 : 0, time, 0.012);
      r.drums = left;
      r.level *= 0.45;
      return left.length > 0;
    });
  }

  function silenceStrokes(){
    kaydaStrokes = [];
    ringing.forEach(r => {
      r.gain.gain.cancelScheduledValues(audioCtx.currentTime);
      r.gain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.03);
    });
    ringing = [];
  }

  function playBol(bol, accent, time){
    if (playRecorded(bol, accent, time)) return;
    const spec = BOL_SOUNDS[(bol || "").toLowerCase()];
    if (!spec){ playClick(accent, time); return; }
    let mult = 1.0;
    if (accent === "sam") mult = 1.25;
    else if (accent === "tali") mult = 1.1;

    if (spec.tick) attackTick(time, spec.tick * mult);
    if (spec.ring){
      // Higher partials decay faster, as on the real drum.
      spec.ring.forEach(([h, amp]) => {
        partial(TABLA_F0 * h, time, 0.4 / Math.sqrt(h), amp * 0.5 * mult);
      });
    }
    if (spec.bass) bayanBass(time, spec.bass * mult);
    if (spec.slap) noiseHit(time, 0.07, spec.slap * mult, spec.slapFreq);
  }

  // Manjira: the small hand cymbals that keep taal alongside tabla. Metal
  // sounds metallic because its partials are inharmonic (non-integer
  // ratios), so the "ting" is a stack of detuned sines. Accented beats ring
  // open and long; plain beats are the damped closed "tik"; khali is a low,
  // muted chick.
  function playManjira(accent, time){
    const partials = [1, 2.71, 4.95, 6.99];
    let base = 2400, ring = 0.5, peak = 0.5;
    if (accent === "sam"){ base = 2600; ring = 0.9; peak = 0.7; }
    else if (accent === "tali"){ base = 2500; ring = 0.6; peak = 0.6; }
    else if (accent === "khali"){ base = 1400; ring = 0.08; peak = 0.5; }
    else { ring = 0.09; }
    attackTick(time, 0.25);
    partials.forEach((ratio, i)=>{
      partial(base * ratio, time, ring / (1 + i * 0.5), peak / (1 + i));
    });
  }

  function noiseHit(time, dur, peak, filterFreq){
    const bufferSize = Math.floor(audioCtx.sampleRate * dur);
    const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i=0;i<bufferSize;i++){ data[i] = (Math.random()*2-1) * (1 - i/bufferSize); }
    const src = audioCtx.createBufferSource();
    src.buffer = buffer;
    const filter = audioCtx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = filterFreq;
    filter.Q.value = 1.2;
    const gain = audioCtx.createGain();
    gain.gain.setValueAtTime(peak, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    src.connect(filter).connect(gain).connect(masterGain);
    src.start(time);
  }

  function playClick(accent, time){
    const profile = DEFAULT_SOUND_PROFILE;
    let volume_mult = 1.0;
    if (accent === "sam") volume_mult = 1.2;
    else if (accent === "tali") volume_mult = 1.1;

    if (accent === "sam"){
      attackTick(time, 0.5 * volume_mult);
      tone(profile.samFreq1, time, TONE_DURATION, profile.samPeak1 * volume_mult);
      tone(profile.samFreq2, time, TONE_DURATION, profile.samPeak2 * volume_mult);
    }
    else if (accent === "tali"){
      attackTick(time, 0.4 * volume_mult);
      tone(profile.taliFreq, time, TONE_DURATION, profile.taliPeak * volume_mult);
    }
    else if (accent === "khali"){
      noiseHit(time, TONE_DURATION, profile.khaliPeak, profile.khaliFilterFreq);
    }
    else {
      attackTick(time, 0.25);
      tone(profile.plainFreq, time, TONE_DURATION, profile.plainPeak);
    }
  }

  async function loadAudioSamples(){
    const uniqueBols = [...new Set(Object.values(TAALS).flatMap(t => t.bols))];
    dockPlay.disabled = true;
    dockPlay.textContent = "Loading...";
    const promises = uniqueBols.map(async bol => {
      try {
        const response = await fetch(`audio/${bol}.mp3`);
        const arrayBuffer = await response.arrayBuffer();
        audioBuffers[bol] = await audioCtx.decodeAudioData(arrayBuffer);
      } catch (e) { console.error(`Could not load audio for bol: ${bol}`, e); }
    });
    await Promise.all(promises);
    isLoading = false;
    dockPlay.disabled = false;
    dockPlay.textContent = "Start";
  }

  function playSample(bol, time, accent){
    const buffer = audioBuffers[bol];
    if (!buffer) {
      playClick(accent, time);
      return;
    }
    const source = audioCtx.createBufferSource();
    source.buffer = buffer;
    if (accent === 'sam' || accent === 'tali'){
      const gain = audioCtx.createGain();
      gain.gain.value = 1.2;
      source.connect(gain).connect(masterGain);
    } else {
      source.connect(masterGain);
    }
    source.start(time);
  }

  // Soft rising double-ping layered onto the cycle's last beat so the
  // player hears the sam coming, in every sound style. Kept quiet enough
  // not to mask the beat's own stroke.
  function cycleEndCue(time){
    partial(1976, time, 0.12, 0.18);
    partial(2637, time + 0.04, 0.1, 0.13);
  }

  // ---------- Scheduler ----------
  let handRate = 1; // slow motion: 1/2 or 1/4, chosen under the hands
  function secondsPerBeat(){ return 60.0 / bpm / handRate; }

  // "Play kayda bols": the strokes of each beat wait here until they are due,
  // so that Stop also stops the rest of the beat.
  let playKaydaBols = localStorage.getItem("tablaKaydaPlayBols") === "true";
  let kaydaStrokes = []; // { time, accent, sounds, run, play }
  const sectionStrokes = new WeakMap(); // section -> strokes of each beat

  function strokesFor(section){
    if (!sectionStrokes.has(section)) sectionStrokes.set(section, markTitas(markPairs(markPhrases(KP.strokesOf(section.beats)))));
    return sectionStrokes.get(section);
  }

  // Finds the PHRASES in a section, across its beats; `phrase` is a bol's place
  // in one, and the beats between its last bols.
  function markPhrases(beats){
    const all = beats.flatMap((strokes, b) => strokes ? strokes.filter(s => s.sounds.length).map(s => ({ s, at: b + s.at })) : [{ s: { sounds: ["?"] }, at: b }]);
    for (let i = 0; i + 4 < all.length; i++){
      const five = all.slice(i, i + 5), unit = five[2].at - five[1].at, first = five[1].at - five[0].at;
      if (first < 2 * unit - 0.001 || first > 4 * unit + 0.001) continue;
      if (Math.abs(five[3].at - five[2].at - unit) > 0.001 || Math.abs(five[4].at - five[3].at - unit) > 0.001) continue;
      const name = Object.keys(PHRASES).find(n => PHRASES[n].bols.every((bol, j) => five[j].s.sounds.length === 1 && five[j].s.sounds[0] === bol));
      if (name) five.forEach(({ s }, j) => { s.phrase = { name, i: j, unit }; });
    }
    return beats;
  }

  // Finds two Ghes or two Kes in a row. Some players strike the first with the
  // pointer and the second with the other fingers. `pair`: which of the two a
  // bol is, and where its pair starts (the beat, and the stroke in that beat).
  function markPairs(beats){
    let last = null; // the stroke before, if a pair can start on it
    beats.forEach((strokes, b) => {
      if (!strokes) last = null;
      else strokes.forEach((s, i) => {
        const bol = s.sounds.length === 1 && (s.sounds[0] === "Ge" || s.sounds[0] === "Ki") ? s.sounds[0] : null;
        if (bol && last && last.bol === bol){
          last.s.pair = { i: 0, beat: last.beat, at: last.at };
          s.pair = { i: 1, beat: last.beat, at: last.at };
          last = null; // of three in a row, the third is single
        } else last = bol ? { s, bol, beat: b, at: i } : null;
      });
    });
    return beats;
  }

  // Finds each TiTa (or TiTe, TeTe): three fingers, then the pointer. Reversed,
  // the pointer comes first. It is written the same, so the player chooses.
  // `tita`: which of the two a bol is, and the beat its TiTa starts on.
  function markTitas(beats){
    const all = beats.flatMap((strokes, b) => strokes ? strokes.filter(s => s.sounds.length).map(s => ({ s, b })) : [{ s: { sounds: [] }, b }]);
    const is = (n, bol) => !!all[n] && all[n].s.sounds.length === 1 && all[n].s.sounds[0] === bol;
    for (let n = 0; n + 1 < all.length; n++){
      if (!is(n, "Ti") || !is(n + 1, "Ra") || !/^t[ea]$/i.test(all[n + 1].s.text)) continue;
      if (is(n + 2, "Ki") && is(n + 3, "Ti")) continue; // TiTeKiTe is a TiReKiTe
      [0, 1].forEach(i => { all[n + i].s.tita = { i, beat: all[n].b }; });
    }
    return beats;
  }
  function isReversed(sec, beat){
    const item = currentItem();
    return !!item && (item.reversed || []).includes(`${sec}:${beat}`);
  }
  const titaStroke = (sec, { tita }) => tita && isReversed(sec, tita.beat) ? { sounds: [tita.i ? "Ti" : "Ra"] } : {};
  // The beats' two-way bols: "Ge" or "Ki" for a pair, "Ti" for a TiTa, starting on beat b.
  const choicesOn = (strokes, b) => [...new Set((strokes || []).flatMap(s => s.pair && s.pair.beat === b ? [s.sounds[0]] : s.tita && s.tita.beat === b ? ["Ti"] : []))];
  const isOther = (sec, beat, bol) => bol === "Ti" ? isReversed(sec, beat) : isPaired(sec, beat);

  // Each kayda remembers whether its pairs are played that way (`on`), and the
  // beats tapped to be the other way round (`except`: "section:beat").
  function pairStyle(){
    const item = currentItem();
    return (item && item.pairs) || { on: false, except: [] };
  }
  function isPaired(sec, beat){
    const { on, except } = pairStyle();
    return on !== except.includes(`${sec}:${beat}`);
  }
  function pairStroke(sec, { pair, sounds }){
    if (!pair || !isPaired(sec, pair.beat)) return {};
    const play = sounds[0] + (pair.i + 1);
    return { play, hand: play };
  }

  // How to play a bol of a phrase at this tempo.
  function phraseRun({ phrase }, spb){
    if (!phrase) return {};
    const { takes, hands, slowest } = PHRASES[phrase.name], gap = phrase.unit * spb, hand = hands[phrase.i];
    if (gap > slowest) return phrase.i > 1 ? {} : { run: { name: takes[0].name, i: phrase.i }, hand };
    const off = t => Math.abs(Math.log(gap / t.unit)), take = takes.reduce((best, t) => off(t) < off(best) ? t : best);
    return { run: { name: take.name, i: phrase.i }, hand };
  }

  const DRUM_OF = { Dha: ["dayan", "bayan"], Dhin: ["dayan", "bayan"], Ge: ["bayan"], Ki: ["bayan"], Ka: ["bayan"] };
  function playKaydaStrokes(until){
    while (kaydaStrokes.length && kaydaStrokes[0].time < until){
      const { time, accent, sounds, run, play } = kaydaStrokes.shift();
      dampDrums(sounds.flatMap(s => DRUM_OF[s] || ["dayan"]), time);
      if (run && playRunBol(run, accent, time)) continue;
      if (!play || !playRecorded(play, accent, time)) sounds.forEach(s => playBol(s, accent, time));
    }
  }

  // The kayda's strokes on this beat: [{ time, at, text, sounds }]. Null if the
  // theka is heard instead (or the word can't be read as bols).
  function kaydaBeatStrokes(k, time){
    if (!playKaydaBols || !k || k.rest) return null;
    return beatStrokes(k.sec, k.beat, time, secondsPerBeat());
  }
  function beatStrokes(sec, beat, time, spb){
    const strokes = strokesFor(kayda.sections[sec])[beat];
    return strokes && markRuns(strokes.map(s => ({ ...s, ...phraseRun(s, spb), ...pairStroke(sec, s), ...titaStroke(sec, s), time: time + s.at * spb })));
  }

  // Finds the evenly spaced phrases in RUNS; `run` is a bol's place in one.
  function markRuns(strokes){
    for (let i = 0; i + 1 < strokes.length; i++){
      const gap = strokes[i + 1].time - strokes[i].time;
      const name = Object.keys(RUNS).find(n => gap <= RUNS[n].slowest && RUNS[n].bols.every((bol, j) => {
        const s = strokes[i + j];
        return s && s.sounds.length === 1 && s.sounds[0] === bol && Math.abs(s.time - strokes[i].time - j * gap) < 0.001;
      }));
      if (!name) continue;
      RUNS[name].bols.forEach((_, j) => { strokes[i + j].run = { name, i: j }; });
      i += RUNS[name].bols.length - 1;
    }
    return strokes;
  }

  function scheduleNote(beatNumber, time){
    playKaydaStrokes(time); // what is left of the beat before
    const k = nextKaydaBeat(beatNumber, time);
    // The kayda replaces the theka; a click or manjira keeps time alongside it.
    const kaydaPlays = kaydaBeatStrokes(k, time);
    beatQueue.push({ beatNumber, time, k, strokes: kaydaPlays });
    addHandMoves(handMoves, beatNumber, time, kaydaPlays);
    const accent = beatTable[beatNumber].accent;
    const bol = TAALS[currentTaalKey].bols[beatNumber];
    if (kaydaPlays) kaydaPlays.forEach(({ time, at, sounds, run, play }) => {
      if (sounds.length) kaydaStrokes.push({ time, accent: at === 0 ? accent : "", sounds, run, play });
    });
    if (USE_AUDIO_SAMPLES){
      if (!kaydaPlays) playSample(bol, time, accent);
    } else if (soundStyle === "click"){
      playClick(accent, time);
    } else if (soundStyle === "manjira"){
      playManjira(accent, time);
    } else if (!kaydaPlays){
      playBol(bol, accent, time);
    }
    if (beatNumber === beatTable.length - 1) cycleEndCue(time);
  }

  function advanceBeat(){
    nextNoteTime += secondsPerBeat();
    currentBeatNumber = (currentBeatNumber + 1) % beatTable.length;
  }

  function scheduler(){
    // Once the kayda's final beat is scheduled, nothing more plays.
    while (kEndTime === null && nextNoteTime < audioCtx.currentTime + scheduleAhead){
      scheduleNote(currentBeatNumber, nextNoteTime);
      advanceBeat();
    }
    playKaydaStrokes(audioCtx.currentTime + scheduleAhead);
    timerID = setTimeout(scheduler, LOOKAHEAD_MS);
  }

  // ---------- UI sync loop ----------
  function uiLoop(){
    if (!isPlaying) return;
    const now = audioCtx.currentTime;
    let latest = null;
    while (beatQueue.length && beatQueue[0].time <= now){
      latest = beatQueue.shift();
    }
    if (latest){
      handsBeat = latest;
      renderBeat(latest.beatNumber);
      renderKaydaBeat(latest.k);
      renderDockStatus(latest);
    }
    drawHands(now);
    const elapsed = elapsedAccum + (now - playbackStartCtxTime);
    elapsedEl.textContent = formatTime(elapsed);
    if (kEndTime !== null && now >= kEndTime){
      finishKayda();
      return;
    }
    rafID = requestAnimationFrame(uiLoop);
  }

  function renderBeat(beatNumber){
    const taal = TAALS[currentTaalKey];
    beatCircleEls.forEach((el,i)=> el.classList.toggle("current", i===beatNumber));
    bigBol.textContent = taal.bols[beatNumber] || "";
  }

  function formatTime(totalSeconds){
    const s = Math.max(0, Math.floor(totalSeconds));
    const hh = String(Math.floor(s/3600)).padStart(2,"0");
    const mm = String(Math.floor((s%3600)/60)).padStart(2,"0");
    const ss = String(s%60).padStart(2,"0");
    return `${hh}:${mm}:${ss}`;
  }

  // ---------- Transport ----------
  // Start a few beats before sam (beat 13 of Teentaal: 13, 14, 15, 16, sam)
  // so the player has time to get their hands on the drum and comes in on
  // sam, instead of having to strike the instant they press Start.
  const LEAD_IN_FROM_END = 3; // start on beat (cycle length - 3)
  function leadInStartBeat(){
    return Math.max(0, beatTable.length - 1 - LEAD_IN_FROM_END);
  }

  // `at`: audio time of the first beat, if it should not be right away.
  function startPlayback(at = 0){
    ensureAudio();
    if (isLoading) return;
    audioCtx.resume();
    endStudy();
    isPlaying = true;
    currentBeatNumber = leadInStartBeat();
    beatQueue = [];
    nextNoteTime = Math.max(at, audioCtx.currentTime + 0.06);
    playbackStartCtxTime = audioCtx.currentTime;
    elapsedAccum = 0;
    resetKaydaRun();
    dockPlay.textContent = "Stop";
    dockPlay.classList.add("playing");
    renderBeat(currentBeatNumber); // before scheduler() advances past the first beat
    scheduler();
    rafID = requestAnimationFrame(uiLoop);
    syncWakeLock();
    showBols();
  }

  // Keep the screen on while playing, in browsers that support it: the
  // player's hands are on the drum. The browser drops the lock whenever the
  // page is hidden, so it is asked for again on return.
  let wakeLock = null, wakeBusy = false;
  async function syncWakeLock(){
    if (!navigator.wakeLock || wakeBusy) return;
    wakeBusy = true;
    try {
      let want;
      while ((want = isPlaying && !document.hidden) !== !!wakeLock){
        if (want){
          const lock = await navigator.wakeLock.request("screen");
          wakeLock = lock;
          lock.addEventListener("release", ()=>{ if (wakeLock === lock) wakeLock = null; });
        } else {
          const lock = wakeLock;
          wakeLock = null;
          await lock.release();
        }
      }
    } catch (e) { /* refused, e.g. battery saver: carry on without it */ }
    wakeBusy = false;
  }
  document.addEventListener("visibilitychange", syncWakeLock);

  // On Start, scroll the bols into view if any are hidden behind the bottom
  // bar or above the screen, keeping as much as possible of what is above.
  function showBols(){
    if (!kayda || !kEls.grid.clientHeight) return;
    const bottom = dock.getBoundingClientRect().top - 12;
    const grid = kEls.grid.getBoundingClientRect();
    const top = kEls.status.getBoundingClientRect().top - 8;
    if (top >= 0 && grid.bottom <= bottom) return;
    window.scrollBy({ top: Math.min(top, grid.bottom - bottom), behavior: "smooth" });
  }

  function stopPlayback(silent){
    endStudy();
    isPlaying = false;
    syncWakeLock();
    if (timerID) clearTimeout(timerID);
    if (rafID) cancelAnimationFrame(rafID);
    beatQueue = [];
    dockPlay.textContent = "Start";
    dockPlay.classList.remove("playing");
    dockStatus.textContent = "";
    if (!silent) { updateStatsIdle(); }
    kaydaStopped();
    silenceStrokes();
    restHands();
  }

  // ---------- Hand positions ----------
  // 3D hands playing the theka, or the kayda while its bols are heard. hand-view.js (code and movements, 100 KB; it loads the 120 KB hand-model.js itself) is
  // fetched only when this is first switched on.
  const handsToggle = document.getElementById("handsToggle");
  const handsViewBtn = document.getElementById("handsView");
  const handsCloseBtn = document.getElementById("handsClose");
  const handsBox = document.getElementById("handsBox");
  const handsNote = document.getElementById("handsNote");
  let hands = null, handsOn = false, handsBeat = null, handsLoading = null, handsPlayer = false, handsClose = localStorage.getItem("tablaHandsClose") !== "false";

  // Strokes of each hand (0 on the dayan, 1 on the bayan), in time order:
  // { time, bol, rate }. The theka gives both hands a move on every beat, so a hand
  // it doesn't use goes back to rest; a kayda's strokes move only the hand
  // that plays them.
  let handMoves = [[], []];
  function pushMoves(moves, { sounds, hand, theka }, time, rate){
    for (const bol of sounds) for (const drum of theka ? ["dayan", "bayan"] : DRUM_OF[bol] || ["dayan"])
      moves[drum === "dayan" ? 0 : 1].push({ time, bol: hand || bol, rate });
  }
  function addHandMoves(moves, beatNumber, time, strokes){
    for (const s of strokes || [{ time, sounds: [TAALS[currentTaalKey].bols[beatNumber]], theka: true }]) pushMoves(moves, s, s.time, handRate);
    moves.forEach(m => { while (m.length > 1 && m[1].time <= audioCtx.currentTime) m.shift(); });
  }

  // What each hand is doing at `now`, as hand-view.js takes it: in seconds at full
  // speed. `gap`: the time taken for a first stroke or a last one.
  function handsAt(moves, now, gap){
    return moves.map(m => {
      const i = m.findIndex(s => s.time > now);
      const next = i < 0 ? null : m[i], prev = i < 0 ? m[m.length - 1] : m[i - 1], rate = (prev || next || { rate: 1 }).rate;
      const from = prev ? prev.time : (next ? next.time - gap / rate : now);
      return { prev: prev && prev.bol, next: next && next.bol, since: Math.max(0, now - from) * rate,
        until: next ? (next.time - now) * rate : 1, beat: next ? Math.max(.05, (next.time - from) * rate) : gap, rate };
    });
  }

  const HANDS_AHEAD = 0.9; // seconds: a hand lifts up to 0.7 s before its stroke
  function drawHands(now){
    if (!hands || !handsOn) return;
    const moves = handMoves.map(m => [...m]);
    peekKaydaBeats(Math.ceil(HANDS_AHEAD * bpm / 60) + 1)
      .forEach(b => addHandMoves(moves, b.beatNumber, b.time, kaydaBeatStrokes(b.k, b.time)));
    hands.draw(handsAt(moves, now, 60 / bpm));
    showCaption(now);
  }
  // With the hands: the beat being played with its bol lit, and the next beats. On
  // wide screens a column that scrolls up, with the beat before on top; else a row.
  const handsNext = document.getElementById("handsStrip"), STRIP_HINT = handsNext.innerHTML, STRIP_BEATS = 5;
  let stripShown = STRIP_HINT, stripAt = null; // { key, list, before }: the beat shown and the one before it
  function showStrip(html, single){
    if (html === stripShown) return;
    stripShown = handsNext.innerHTML = html;
    handsNext.classList.toggle("single", !!single);
    // A beat too long for its place gets just as much smaller as it needs.
    const tight = [...handsNext.querySelectorAll("span")].filter(s => s.scrollWidth > s.clientWidth).map(s => [s, (s.clientWidth - 14) / (s.scrollWidth - 12)]);
    tight.forEach(([s, share]) => { s.style.fontSize = `${Math.max(.6, share).toFixed(3)}em`; });
  }
  function scrollStrip(by){
    if (handsNext.offsetHeight < 100 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return; // a row
    const rowHeight = handsNext.firstElementChild.offsetHeight;
    handsNext.animate([{ transform: `translateY(${by * rowHeight}px)` }, { transform: "none" }], { duration: Math.min(180, 400 * secondsPerBeat()), easing: "ease-out" });
  }
  function showCaption(now){
    const thekaBol = b => TAALS[currentTaalKey].bols[b.beatNumber];
    const bols = b => b.strokes ? b.strokes.filter(s => s.text) : [{ text: thekaBol(b), time: -Infinity }];
    const beats = [handsBeat, ...beatsAhead(now)].map(b => b ? bols(b) : []);
    const at = beats[0].filter(s => s.time <= now).length - 1;
    // `key`: the beat's number while stepping through, or else the beat itself.
    const key = study ? study.beat : handsBeat, was = stripAt;
    let scroll = 0;
    if (!was || was.key !== key){
      const n = study ? (study.sec === null ? beatTable.length : kayda.sections[study.sec].beats.length) : 0;
      scroll = !was ? 0 : !study ? 1 : key === (was.key + 1) % n ? 1 : was.key === (key + 1) % n ? -1 : 0;
      stripAt = { key, list: beats[0], before: study ? bols(studyBeat(key - 1)) : was ? was.list : [] };
    }
    beats.unshift(stripAt.before);
    showStrip(beats.map((list, n) => "<span>" + list.map((s, i) => {
      const text = s.text[0].toUpperCase() + s.text.slice(1);
      return n === 1 && i === at ? `<b>${text}</b>` : text;
    }).join(" ") + "</span>").join(""), beats.every(list => list.length < 2));
    if (scroll) scrollStrip(scroll);
    const played = !handsBeat ? [] : handsBeat.strokes ? handsBeat.strokes.flatMap(s => s.sounds) : [thekaBol(handsBeat)];
    const missing = [...new Set(played)].filter(b => !hands.knows(b));
    const note = missing.length ? `${missing.join(", ")} not recorded yet, so the hand rests` : "";
    if (handsNote.textContent !== note) handsNote.textContent = note;
  }

  function studyBeat(b){ // of the theka or section being stepped through, going round
    const { sec } = study, n = sec === null ? beatTable.length : kayda.sections[sec].beats.length;
    b = (b + n) % n;
    return { beatNumber: b % beatTable.length, strokes: sec === null ? null : beatStrokes(sec, b, 0, 100) };
  }

  // The beats after the one on screen, up to STRIP_BEATS: { beatNumber, strokes }.
  function beatsAhead(now){
    if (study) return Array.from({ length: STRIP_BEATS }, (_, i) => studyBeat(study.beat + 1 + i));
    const queued = beatQueue.filter(b => b.time > now);
    const later = peekKaydaBeats(Math.max(0, STRIP_BEATS - queued.length)).map(b => ({ beatNumber: b.beatNumber, strokes: kaydaBeatStrokes(b.k, b.time) }));
    return [...queued, ...later, ...Array(STRIP_BEATS).fill(null)].slice(0, STRIP_BEATS);
  }

  function restHands(){
    handsBeat = null;
    handMoves = [[], []];
    handsNote.textContent = "";
    showStrip(STRIP_HINT);
    stripAt = null;
    if (hands && handsOn) hands.rest();
  }

  function loadHands(){
    if (!handsLoading){
      // Setting up the hands can hold the page up for a moment: have the next beats ready first.
      scheduleAhead = SCHEDULE_BUSY;
      const calm = ()=> setTimeout(()=>{ scheduleAhead = SCHEDULE_AHEAD; }, 4000);
      handsLoading = new Promise(resolve => setTimeout(resolve, 3 * LOOKAHEAD_MS)).then(()=> new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = "hand-view.js?v=1.49.0";
        s.onload = resolve;
        s.onerror = () => { handsLoading = null; s.remove(); reject(new Error("hand-view.js didn't load")); };
        document.head.appendChild(s);
      })).finally(calm);
    }
    return handsLoading;
  }

  async function showHands(on){
    handsOn = on;
    handsToggle.checked = on;
    handsBox.hidden = handsViewBtn.hidden = handsCloseBtn.hidden = !on;
    if (!on){ setHandRate(1); endStudy(); return; }
    try {
      await loadHands();
      if (!hands){
        hands = window.HandView.create(document.getElementById("handsCanvas"));
        hands.close(handsClose);
      }
      if (!isPlaying) restHands();
    } catch (e){
      console.error(e);
      handsNote.textContent = "Couldn't load the hands. Check your connection, then untick and tick the box.";
    }
  }
  function setHands(on){
    localStorage.setItem("tablaShowHands", on);
    showHands(on);
  }
  handsToggle.addEventListener("change", ()=>{
    setHands(handsToggle.checked);
    handsToggle.blur(); // so Space starts and stops
  });
  document.addEventListener("keydown", e => {
    if (e.code !== "KeyH" || e.ctrlKey || e.metaKey || e.altKey || ["INPUT", "SELECT", "TEXTAREA"].includes(e.target.tagName)) return;
    setHands(!handsOn);
  });
  handsViewBtn.addEventListener("click", ()=>{
    handsPlayer = !handsPlayer;
    if (hands) hands.view(handsPlayer ? "player" : "front");
    handsViewBtn.textContent = handsPlayer ? "Front view" : "Player's view";
    handsViewBtn.blur();
  });
  // Close up on the hands, or the whole drums.
  const labelHandsClose = () => { handsCloseBtn.textContent = handsClose ? "Full drums" : "Closer view"; };
  labelHandsClose();
  handsCloseBtn.addEventListener("click", ()=>{
    handsClose = !handsClose;
    localStorage.setItem("tablaHandsClose", handsClose);
    if (hands) hands.close(handsClose);
    labelHandsClose();
    handsCloseBtn.blur();
  });
  // ---------- Slow motion, one bol at a time, tap a bol ----------
  // Slow motion stretches the time between bols and the hands' movements with
  // it; the recordings themselves are never stretched.
  const handsBar = document.getElementById("handsBar"), rateBtns = [...handsBar.querySelectorAll("[data-rate]")];
  const dockUnit = document.querySelector(".dock-unit");
  function setHandRate(rate){ // from the next beat
    handRate = rate;
    rateBtns.forEach(b => b.setAttribute("aria-pressed", +b.dataset.rate === rate));
    const name = rateBtns.find(b => +b.dataset.rate === rate).textContent;
    dockUnit.textContent = rate === 1 ? "BPM" : `\u00d7 ${name}`;
    dockUnit.title = rate === 1 ? "" : `Slow motion: playing at ${name} of this tempo`;
  }
  rateBtns.forEach(b => b.addEventListener("click", ()=>{ setHandRate(+b.dataset.rate); b.blur(); }));

  // With the metronome stopped, the hands can play one beat (tapped) or one bol
  // (stepped to). `sec`: the kayda's section, null for the theka; `i`: the bol
  // played last, among those that sound; `chain`: how many were stepped through
  // in a row, so that the hands carry on from one to the next.
  let study = null; // { sec, i, beat, chain, raf }
  const STEP_LEAD = 0.3, STEP_HOLD = 0.05; // seconds: lift before a first stroke; a step stops just after landing
  const STEP_GAP = [0.35, 0.8]; // between two steps, whatever the tempo

  // Every stroke of the theka or a section, timed at full speed. `spb`: the
  // seconds between beats that its recordings are chosen for.
  function studyStrokes(sec, spb){
    const beat = 60 / bpm;
    if (sec === null) return TAALS[currentTaalKey].bols.map((bol, b) => ({ beat: b, time: b * beat, text: bol, sounds: [bol], theka: true }));
    return kayda.sections[sec].beats.flatMap((_, b) =>
      (beatStrokes(sec, b, b * spb, spb) || []).map(s => ({ ...s, beat: b, time: (b + s.at) * beat })));
  }

  function endStudy(){
    if (!study) return;
    cancelAnimationFrame(study.raf);
    study = null;
    dockHands();
    kaydaStrokes = [];
    bigBol.innerHTML = "&nbsp;";
    beatCircleEls.forEach(el => el.classList.remove("current"));
    if (kayda) kCells.forEach(c => c.classList.remove("current"));
    restHands();
  }

  function markStudy(){
    if (!study) return;
    const { sec, beat } = study;
    renderBeat(beat % beatTable.length);
    if (kayda) kCells.forEach((c, i) => c.classList.toggle("current", sec !== null && sec === parseInt(kGridKey, 10) && i === beat));
  }

  // Plays `strokes` with the hands going through `moves`, from time `from` to
  // `end`, and leaves the hands there. `shown`: the beat's bols, for the strip.
  function playStudy(next, { strokes, moves, shown, from, end }){
    if (study) cancelAnimationFrame(study.raf);
    study = next;
    ensureAudio();
    audioCtx.resume();
    const rate = handRate, start = audioCtx.currentTime + 0.03;
    kaydaStrokes = strokes.map(s => ({ ...s, accent: "", time: start + (s.time - from) / rate }));
    handsBeat = { beatNumber: next.beat % beatTable.length, strokes: next.sec === null ? null : shown };
    markStudy();
    (function play(){
      if (study !== next) return;
      const now = Math.min(end, from + Math.max(0, audioCtx.currentTime - start) * rate);
      playKaydaStrokes(audioCtx.currentTime + SCHEDULE_AHEAD);
      if (hands && handsOn){
        const pose = handsAt(moves, now, 60 / bpm).map(m => ({ ...m, rate }));
        hands.draw(pose);
        if (now === end) hands.draw(pose); // once more without the blur of moving
        showCaption(now);
      }
      if (now < end) next.raf = requestAnimationFrame(play);
    })();
  }

  // The bols of one beat, at the tempo (and in slow motion if that is on).
  function playBeat(sec, beat, el){
    if (isPlaying) return;
    const all = studyStrokes(sec, secondsPerBeat()), sounding = all.filter(s => s.sounds.length);
    const first = sounding.find(s => s.beat === beat);
    if (!first) return;
    const shown = all.filter(s => s.beat === beat).map(s => ({ ...s, time: s.time - first.time }));
    const strokes = shown.filter(s => s.sounds.length), moves = [[], []];
    strokes.forEach(s => pushMoves(moves, s, s.time, 1));
    keepHandsInView(el);
    playStudy({ sec, beat, chain: 0, i: sounding.indexOf(first) + strokes.length - 1 },
      { strokes, moves, shown, from: handsOn ? -STEP_LEAD : 0, end: strokes[strokes.length - 1].time + 0.6 });
  }

  // `by`: 1 for the next bol, -1 for the one before, 0 for the same again.
  // While the metronome plays, it stops and goes on from the bol it was at.
  function stepBol(by){
    let sec = study ? study.sec : kayda && playKaydaBols && kGridKey ? parseInt(kGridKey, 10) : null, at = study ? study.i : null;
    if (isPlaying){
      const { strokes, k, beatNumber } = handsBeat || { beatNumber: 0 };
      const done = strokes && strokes.filter(s => s.sounds.length && s.time <= audioCtx.currentTime).pop();
      stopPlayback(false);
      sec = strokes ? k.sec : null;
      at = studyStrokes(sec, 100).filter(s => s.sounds.length)
        .findIndex(s => strokes ? s.beat === k.beat && (!done || Math.abs(s.at - done.at) < 0.001) : s.beat === beatNumber);
      if (at < 0) at = null;
    }
    const all = studyStrokes(sec, 100), bols = all.filter(s => s.sounds.length), n = bols.length; // 100: never a whole recorded phrase
    if (!n) return;
    const i = at === null ? (by < 0 ? n - 1 : 0) : (at + by + n) % n, bol = bols[i];
    const chain = by > 0 && study && study.chain ? study.chain + 1 : 1;
    const length = (sec === null ? TAALS[currentTaalKey].bols : kayda.sections[sec].beats).length * 60 / bpm;
    const gap = j => { // from bol j to the one after it
      const a = ((j % n) + n) % n, g = a + 1 < n ? bols[a + 1].time - bols[a].time : length - bols[a].time + bols[0].time;
      return Math.max(STEP_GAP[0], Math.min(STEP_GAP[1], g));
    };
    const moves = [[], []], back = Math.min(16, chain - 1);
    let time = 0;
    for (let j = 1; j <= back; j++) time -= gap(i - j);
    for (let j = -back; j <= 16; j++){
      pushMoves(moves, bols[(((i + j) % n) + n) % n], time, 1);
      time += gap(i + j);
    }
    // A pause in the beat counts with the bol after it.
    const inBeat = all.filter(s => s.beat === bol.beat);
    const shown = inBeat.map((s, j) => {
      const next = inBeat.slice(j).find(x => x.sounds.length), k = next ? bols.indexOf(next) : n;
      return { ...s, time: k < i ? -9 : k === i ? 0 : 9 };
    });
    playStudy({ sec, i, beat: bol.beat, chain }, { strokes: [{ ...bol, time: 0 }], moves, shown,
      from: chain > 1 ? STEP_HOLD - gap(i - 1) : -STEP_LEAD, end: STEP_HOLD });
  }
  for (const [id, by] of [["handsBack", -1], ["handsAgain", 0], ["handsNext", 1]]){
    const btn = document.getElementById(id);
    btn.addEventListener("click", ()=>{ if (by === 0 && study && !study.chain) playBeat(study.sec, study.beat); else stepBol(by); btn.blur(); });
  }
  document.addEventListener("keydown", e => {
    if (!handsOn || e.target !== document.body || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    stepBol(e.key === "ArrowLeft" ? -1 : 1);
  });

  // Shows the hands with the bol just tapped: scrolls if both fit on the screen,
  // otherwise floats the hands over the page, clear of the bol.
  const handsInner = document.getElementById("handsInner");
  const handsFloat = () => handsInner.parentNode !== handsBox;
  function floatHands(el){
    if (!handsFloat()){
      handsBox.style.height = handsBox.offsetHeight + "px"; // the page stays as it was
      document.body.append(handsInner); // "fixed" wouldn't be, inside the page's container
      handsInner.classList.add("floating");
      handsInner.classList.remove("low");
    }
    const a = handsInner.getBoundingClientRect(), b = el.getBoundingClientRect();
    if (a.top < b.bottom + 4 && a.bottom > b.top - 4) handsInner.classList.toggle("low");
  }
  function dockHands(){
    if (!handsFloat()) return;
    handsInner.classList.remove("floating", "low");
    handsBox.append(handsInner);
    handsBox.style.height = "";
  }
  document.getElementById("handsUnfloat").addEventListener("click", ()=> endStudy());
  window.addEventListener("scroll", ()=>{
    if (!handsFloat()) return;
    const a = handsBox.getBoundingClientRect();
    if (a.top > -40 && a.bottom < dock.getBoundingClientRect().top + 40) dockHands();
  }, { passive: true });
  function keepHandsInView(el){
    if (!handsOn || !el) return;
    const a = handsBox.getBoundingClientRect(), b = el.getBoundingClientRect(), floor = dock.getBoundingClientRect().top - 8;
    const top = Math.min(a.top, b.top) - 8, bottom = Math.max(a.bottom, b.bottom);
    if (top >= 0 && bottom <= floor) return;
    if (bottom - top > floor) return floatHands(el);
    dockHands();
    window.scrollBy({ top: top < 0 ? top : bottom - floor, behavior: "smooth" });
  }

  if (localStorage.getItem("tablaShowHands") === "true") showHands(true);

  function togglePlayback(){
    if (isPlaying) stopPlayback(false);
    else startPlayback();
  }

  document.addEventListener("keydown", (e)=>{
    if (e.code === "Space" && e.target === document.body){
      e.preventDefault();
      togglePlayback();
    }
    // Up and down change the tempo; with Shift, by 5.
    if ((e.key === "ArrowUp" || e.key === "ArrowDown") && e.target === document.body && !e.ctrlKey && !e.metaKey && !e.altKey){
      e.preventDefault();
      setBpm(bpm + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 5 : 1));
    }
  });

  // ---------- Tempo controls ----------
  function setBpm(v){
    bpm = Math.min(300, Math.max(20, Math.round(v)));
    localStorage.setItem('tablaBpm', bpm);
    dockBpm.value = bpm;
    updatePresetButtons();
    updateKaydaTempo();
  }

  function updatePresetButtons(){
    document.querySelectorAll('.preset-btn').forEach(btn => {
      btn.classList.toggle('active', Math.abs(bpm - btn.dataset.bpm) < 0.1);
    });
  }
  document.querySelectorAll('.preset-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const presetBpm = parseInt(btn.dataset.bpm, 10);
      setBpm(presetBpm);
    });
  });

  // ---------- Volume ----------
  function setVolume(v){
    volume = Math.min(100, Math.max(0, v)) / 100;
    localStorage.setItem('tablaVol', volume);
    applyGain();
  }

  // Mute silences output without touching the saved volume level, so
  // unmuting restores exactly what was there. Adjusting volume unmutes.
  function setMuted(m){
    muted = m;
    localStorage.setItem('tablaMuted', muted);
    applyGain();
  }

  function applyGain(){
    dockVol.textContent = muted ? "Muted" : `${Math.round(volume*100)}%`;
    dockMute.textContent = muted ? "🔇" : "🔊";
    dockMute.classList.toggle("muted", muted);
    dockMute.setAttribute("aria-pressed", muted);
    dockMute.title = muted ? "Unmute (M)" : "Mute (M)";
    if (masterGain) masterGain.gain.value = muted ? 0 : volume;
  }

  function adjustVolume(v){
    if (muted) setMuted(false);
    setVolume(v);
  }
  document.addEventListener("keydown", (e)=>{
    if (e.code === "KeyM" && !e.ctrlKey && !e.metaKey && !e.altKey &&
        !["INPUT","SELECT","TEXTAREA"].includes(e.target.tagName)){
      setMuted(!muted);
    }
  });

  // ---------- Kayda practice ----------
  // A kayda loaded from a PDF (or typed in) is shown as a grid below the beat
  // cycle while the theka keeps playing. Practice order: theme twice, then
  // each variation followed by the theme, then the tihai, then stop.
  // Jumping to another section takes effect on the next sam.
  const KP = window.KaydaParser;
  const kEls = {
    panel: document.getElementById("kaydaPanel"),
    empty: document.getElementById("kaydaEmpty"),
    file: document.getElementById("kaydaFile"),
    typeIn: document.getElementById("kaydaTypeIn"),
    msg: document.getElementById("kaydaMsg"),
    loaded: document.getElementById("kaydaLoaded"),
    picker: document.getElementById("kaydaPicker"),
    fileAdd: document.getElementById("kaydaFileAdd"),
    typeInAdd: document.getElementById("kaydaTypeInAdd"),
    sub: document.getElementById("kaydaSub"),
    edit: document.getElementById("kaydaEdit"),
    close: document.getElementById("kaydaClose"),
    nav: document.getElementById("kaydaNav"),
    status: document.getElementById("kaydaStatus"),
    grid: document.getElementById("kaydaGrid"),
    editor: document.getElementById("kaydaEditor"),
    problems: document.getElementById("kaydaProblems"),
    edTitle: document.getElementById("kedTitle"),
    edTaal: document.getElementById("kedTaal"),
    edMin: document.getElementById("kedTempoMin"),
    edMax: document.getElementById("kedTempoMax"),
    edText: document.getElementById("kedText"),
    edApply: document.getElementById("kedApply"),
    edCancel: document.getElementById("kedCancel")
  };

  let kayda = null;        // { title, taalKey, tempo, sections: [{ name, type, beats }] }
  let kPlan = [];          // practice order: [{ sec, label }]
  let kPos = { step: 0, beat: 0 }; // next kayda beat to schedule
  let kStarted = false;    // the run has reached its first sam (lead-in over)
  let kPending = null;     // { plan, step } to switch to at the next sam
  let kEndTime = null;     // audio time at which the final beat has sounded
  let kShown = null;       // kayda position currently on screen
  let kGridKey = "";       // which section/taal the grid was built for
  let kCells = [];
  let kEditorIsNew = false;
  let kFinished = false;
  let kWait = null;        // after a piece that lands on sam: { step, sec, plan } shown while the theka plays to the next sam
  let themeBetween = localStorage.getItem("tablaKaydaThemeBetween") !== "false";
  // Tukras: play the theka after each landing, or start the next round on the
  // landing sam itself.
  let thekaBetween = localStorage.getItem("tablaTukraThekaBetween") !== "false";
  const thekaBetweenCb = document.getElementById("tukraThekaBetween");
  thekaBetweenCb.checked = thekaBetween;
  thekaBetweenCb.addEventListener("change", ()=>{
    thekaBetween = thekaBetweenCb.checked;
    localStorage.setItem("tablaTukraThekaBetween", thekaBetween);
    thekaBetweenCb.blur(); // so Space goes back to Start/Stop
    if (kayda) renderKaydaStatus(kShown);
  });
  const themeBetweenCb = document.getElementById("kaydaThemeBetween");
  themeBetweenCb.checked = themeBetween;
  themeBetweenCb.addEventListener("change", ()=>{
    themeBetween = themeBetweenCb.checked;
    localStorage.setItem("tablaKaydaThemeBetween", themeBetween);
    replan();
  });
  // How many times each variation is played before going on.
  const timesSel = document.getElementById("kaydaTimes");
  timesSel.value = localStorage.getItem("tablaKaydaTimes") || "1";
  if (!timesSel.value) timesSel.value = "1";
  let variationTimes = +timesSel.value;
  timesSel.addEventListener("change", ()=>{
    variationTimes = +timesSel.value;
    localStorage.setItem("tablaKaydaTimes", variationTimes);
    timesSel.blur(); // so Space starts and stops
    replan();
  });
  const playBolsCb = document.getElementById("kaydaPlayBols");
  playBolsCb.checked = playKaydaBols;
  playBolsCb.addEventListener("change", ()=>{ // from the next beat
    playKaydaBols = playBolsCb.checked;
    localStorage.setItem("tablaKaydaPlayBols", playKaydaBols);
  });
  const pairsCb = document.getElementById("kaydaPairs");
  pairsCb.addEventListener("change", ()=> setPairs({ on: pairsCb.checked, except: [] }));
  let repeatOn = localStorage.getItem("tablaKaydaRepeat") === "true"; // loop the chosen section

  function cycleLen(){ return beatTable.length; }
  // Beats per grid row: half a Teentaal cycle (8) normally; on narrow
  // screens, halved again at a vibhag boundary (4) while a row of the
  // longest bol groups ("DhageTitkit") wouldn't fit.
  function gridRowLen(sec){
    const n = cycleLen();
    let len = n <= 8 ? n : (n % 2 === 0 ? n / 2 : n);
    const width = kEls.grid.clientWidth;
    if (!width) return len; // hidden (folded or editing): keep the default
    // Shorten the row (at a vibhag boundary) until the widest bol fits on one
    // line. Counts the column gaps and the wider gaps at vibhag bars.
    const minCell = widestBolWidth(sec);
    const gs = getComputedStyle(kEls.grid);
    const colGap = parseFloat(gs.columnGap) || 0;
    const barGap = parseFloat(gs.getPropertyValue("--kayda-vibhag-gap")) || 0;
    const fits = cols => {
      let bars = 0;
      for (let c = 1; c < cols; c++) if (beatTable[c % n].isVibhagStart) bars++;
      return cols * minCell + (cols - 1) * colGap + bars * (barGap + colGap) <= width;
    };
    // The next shorter row that divides the cycle only at vibhag boundaries
    // (8 to 4 in Teentaal, 6 to 4 in Ektaal); 0 if there is none.
    const shorter = from => {
      for (let d = from - 1; d > 1; d--){
        if (n % d === 0 && beatTable.every((b, i) => i % d !== 0 || b.isVibhagStart)) return d;
      }
      return 0;
    };
    while (!fits(len) && shorter(len)) len = shorter(len);
    return len;
  }

  // Width of the widest bol group in a section, measured in a hidden cell so
  // it uses the cell's real font, padding and border (which differ on
  // phones). Cached per kayda, section and font size.
  let widestCache = { kayda: null, px: {}, pad: 0, font: 0 };
  function widestBolWidth(sec){
    const probe = document.createElement("div");
    probe.className = "kayda-cell";
    probe.style.cssText = "position:absolute;visibility:hidden;left:0;top:0;width:auto;white-space:nowrap";
    kEls.grid.appendChild(probe);
    const key = `${sec}|${getComputedStyle(probe).fontSize}`;
    const ps = getComputedStyle(probe);
    if (widestCache.kayda !== kayda) widestCache = { kayda, px: {} };
    widestCache.font = parseFloat(ps.fontSize);
    widestCache.pad = ["paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth"]
      .reduce((sum, p) => sum + parseFloat(ps[p]), 0);
    if (widestCache.px[key] === undefined){
      let px = 0;
      for (const group of kayda.sections[sec].beats){
        probe.innerHTML = bolHtml(group);
        px = Math.max(px, probe.getBoundingClientRect().width);
      }
      widestCache.px[key] = Math.ceil(px);
    }
    probe.remove();
    return widestCache.px[key];
  }

  // Phones: the largest text (up to 17px) at which the kayda's widest bol
  // still fits its cell. The same for every section, so it doesn't change
  // while playing. Only the phone styles use --bol-size.
  function fitBolSize(rowLen){
    const width = kEls.grid.clientWidth;
    if (!width) return;
    const widest = Math.max(...kayda.sections.map((s, i) => widestBolWidth(i)));
    const gs = getComputedStyle(kEls.grid);
    const colGap = parseFloat(gs.columnGap) || 0;
    const barGap = parseFloat(gs.getPropertyValue("--kayda-vibhag-gap")) || 0;
    let bars = 0;
    for (let c = 1; c < rowLen; c++) if (beatTable[c % cycleLen()].isVibhagStart) bars++;
    const cell = (width - (rowLen - 1) * colGap - bars * (barGap + colGap)) / rowLen;
    const { font, pad } = widestCache;
    const size = Math.min(15, font * (cell - pad - 2) / (widest - pad));
    if (size > font) kEls.grid.style.setProperty("--bol-size", `${size.toFixed(1)}px`);
  }

  function shortName(sec){
    const m = sec.name.match(/^Variation (\d+)/);
    if (m) return "V" + m[1];
    const piece = sec.name.match(/^(?:Tuk\w*|Paran|Piece)\s+(\S+)/i);
    if (piece) return piece[1];
    return sec.name.replace(/ Tihai$/, "");
  }

  // Each step carries `ord`, its place in the full order (theme 0 and 1,
  // variation k at 2+2k and its repeats 0.1 apart, the theme after it at 3+2k,
  // the tihai last), so that plans can be lined up when the in-between themes
  // or the number of repeats change mid-practice.
  // A page of tukras (independent pieces) is practised one at a time: the
  // chosen tukra loops, with the theka filling the rest of the cycle after
  // its landing on sam. Pick another to switch.
  function isTukraSet(k){
    return !!k && k.sections.length > 0 && k.sections.every(s => s.type === "piece");
  }
  function loopPlan(sec, ord){
    const plan = [{ sec, ord, label: kayda.sections[sec].name }];
    plan.loop = true;
    return plan;
  }

  function buildPlan(){
    if (isTukraSet(kayda)) return loopPlan(kPlan && kPlan.loop ? kPlan[0].sec : 0);
    const secs = kayda.sections;
    const theme = Math.max(0, secs.findIndex(s => s.type === "theme"));
    const variations = secs.map((s, i) => i)
      .filter(i => i !== theme && (secs[i].type === "variation" || secs[i].type === "other"));
    const ending = secs.findIndex(s => s.type === "tihai");
    const themeName = secs[theme].name;
    const plan = [
      { sec: theme, ord: 0, label: `${themeName} · 1 of 2` },
      { sec: theme, ord: 1, label: `${themeName} · 2 of 2` }
    ];
    variations.forEach((v, k) => {
      for (let i = 0; i < variationTimes; i++)
        plan.push({ sec: v, ord: 2 + 2 * k + i / 10, label: secs[v].name + (variationTimes > 1 ? ` · ${i + 1} of ${variationTimes}` : "") });
      if (themeBetween) plan.push({ sec: theme, ord: 3 + 2 * k, label: `${themeName} (after ${shortName(secs[v])})` });
    });
    if (ending >= 0) plan.push({ sec: ending, ord: 2 + 2 * variations.length, label: secs[ending].name });
    return plan;
  }

  // Apply a change of the in-between themes or the repeats without disturbing
  // what is playing: steps up to the current one stay, the rest follow the new
  // order. A step that is next up but no longer wanted is skipped.
  function replan(){
    if (!kayda) return;
    const cur = kPlan[kPos.step];
    // Stopped on a variation: stay on it, though it may now have fewer repeats.
    const same = !isPlaying && cur && cur.ord !== undefined && !kPlan.loop && buildPlan().filter(s => s.sec === cur.sec && s.ord <= cur.ord && s.ord > cur.ord - 1).pop();
    if (same){
      kPlan = buildPlan();
      kPos = { step: kPlan.findIndex(s => s.ord === same.ord), beat: 0 };
    } else if (cur && cur.ord !== undefined && !kPlan.loop){
      // kPos is the next beat to schedule: past beat 0 means this step has
      // begun and must finish; at beat 0 it hasn't, so it may be dropped.
      const keepCurrent = kPos.beat > 0;
      const tail = buildPlan().filter(s => keepCurrent ? s.ord > cur.ord : s.ord >= cur.ord);
      const relabel = s => buildPlan().find(p => p.ord === s.ord && p.sec === s.sec) || s; // "1 of 2" is now "1 of 3"
      kPlan = kPlan.slice(0, keepCurrent ? kPos.step + 1 : kPos.step).map(relabel).concat(tail);
      if (kPos.step >= kPlan.length) kPos = { step: kPlan.length, beat: 0 };
    }
    if (kPending) kPending = applyRepeat(kPending.plan, kPending.step);
    if (isPlaying){
      renderKaydaStatus(kShown);
      renderKaydaNav(kShown);
    } else {
      renderKaydaIdle();
    }
  }

  // The plan for a step under the current "Repeat section" setting: the
  // section on a loop, or its place in the practice order. The loop keeps the
  // step's `ord`, so turning repeat off carries on from the same place.
  // `began`: the section has been playing, so a looped theme counts as its
  // second time through and the first variation comes next.
  function applyRepeat(plan, step, began){
    const { sec, ord, label } = plan[step];
    if (repeatOn || isTukraSet(kayda)) return { plan: loopPlan(sec, ord), step: 0 };
    if (ord === undefined) return { plan: [{ sec, label }], step: 0 };
    const at = began && ord === 0 ? 1 : ord;
    const full = buildPlan();
    const i = full.findIndex(p => p.ord === at);
    if (i >= 0) return { plan: full, step: i };
    // An in-between theme that the order no longer includes: finish it first.
    return { plan: [{ sec, ord, label }].concat(full.filter(p => p.ord > at)), step: 0 };
  }

  // Turn "Repeat section" on or off without interrupting what is playing.
  function setRepeat(on){
    repeatOn = on;
    localStorage.setItem("tablaKaydaRepeat", on);
    if (!kayda) return;
    if (!isPlaying){
      const t = applyRepeat(kPlan, kPos.step);
      kPlan = t.plan;
      kPos = { step: t.step, beat: 0 };
      kFinished = false;
      renderKaydaIdle();
      return;
    }
    if (kPending) kPending = applyRepeat(kPending.plan, kPending.step);
    else repeatInPlace();
    renderKaydaStatus(kShown);
    renderKaydaNav(kShown);
  }

  function repeatInPlace(){
    // Beats are scheduled slightly ahead. At beat 0 the section on screen has
    // been scheduled to its end, and that is the one to repeat or go on from.
    const queued = beatQueue.length ? beatQueue[beatQueue.length - 1].k : null;
    const last = kStarted && kPos.beat === 0 ? (queued || kShown) : null;
    const old = last ? { plan: last.plan, step: last.step } : { plan: kPlan, step: kPos.step };
    const t = applyRepeat(old.plan, old.step, kStarted);
    const sec = t.plan[t.step].sec;
    kPlan = t.plan;
    if (last){
      kPos = { step: t.plan.loop ? 0 : t.step + 1, beat: 0 };
      const done = kPos.step >= kPlan.length;
      kEndTime = done ? nextNoteTime : null;
      kWait = !done && currentBeatNumber !== 0 ? { step: t.step, sec, plan: t.plan } : null;
    } else {
      kPos = { step: t.step, beat: kPos.beat };
    }
    // Beats on screen or about to be shown now belong to the new plan.
    const move = k => (k && k.plan === old.plan && k.step === old.step) ? { ...k, plan: t.plan, step: t.step } : k;
    beatQueue.forEach(q => { q.k = move(q.k); });
    kShown = move(kShown);
  }

  // Where a jump to section `sec` lands: its place in the practice order, or
  // (for extra sections such as a second tihai) a one-off plan that plays it
  // and stops. The theme jumps back to the very start.
  function jumpTarget(sec){
    if (isTukraSet(kayda)) return { plan: loopPlan(sec), step: 0 };
    const plan = buildPlan();
    const step = plan.findIndex(p => p.sec === sec);
    if (step >= 0) return applyRepeat(plan, step);
    return applyRepeat([{ sec, label: kayda.sections[sec].name }], 0);
  }

  function nextKaydaBeat(beatNumber, time){
    if (!kayda || !kPlan.length) return null;
    if (beatNumber === 0){
      kWait = null;
      // No theka between repeats: the next round's first bol takes the place
      // of the landing. With a switch queued, the landing is played.
      if (!thekaBetween && !kPending && kPlan.loop && isTukraSet(kayda) && kPos.beat > 0 &&
          kPos.beat === kayda.sections[kPlan[kPos.step].sec].beats.length - 1) kPos = { step: kPos.step, beat: 0 };
      // Switch only between steps, so a piece landing on this sam keeps its
      // final beat; the switch then happens at the following sam.
      if (kPending && kPos.beat === 0){ kPlan = kPending.plan; kPos = { step: kPending.step, beat: 0 }; kPending = null; }
      kStarted = true;
    }
    if (!kStarted) return null;
    // Theka between a landing and the next sam: the piece stays on screen.
    if (kWait) return { step: kWait.step, sec: kWait.sec, plan: kWait.plan, beat: kayda.sections[kWait.sec].beats.length, rest: true };
    if (kPos.step >= kPlan.length) return null;
    const step = kPlan[kPos.step];
    const k = { step: kPos.step, sec: step.sec, beat: kPos.beat, plan: kPlan };
    kPos.beat++;
    if (kPos.beat >= kayda.sections[step.sec].beats.length){
      let next = kPos.step + 1;
      if (next >= kPlan.length && kPlan.loop) next = 0;
      kPos = { step: next, beat: 0 };
      // A queued switch keeps the theka going past the last section.
      if (next >= kPlan.length && !kPending) kEndTime = time + secondsPerBeat() * 0.9;
      // Ended part-way into a cycle (a landing on sam): wait for the next sam.
      else if ((beatNumber + 1) % cycleLen() !== 0) kWait = { step: k.step, sec: k.sec, plan: kPlan };
    }
    return k;
  }

  // What nextKaydaBeat() will return, without moving on.
  function peekKaydaBeats(count){
    const saved = [kWait, kPlan, { ...kPos }, kPending, kStarted, kEndTime];
    const out = [];
    let beatNumber = currentBeatNumber, time = nextNoteTime;
    while (out.length < count && kEndTime === null){
      out.push({ beatNumber, time, k: nextKaydaBeat(beatNumber, time) });
      beatNumber = (beatNumber + 1) % beatTable.length;
      time += secondsPerBeat();
    }
    [kWait, kPlan, kPos, kPending, kStarted, kEndTime] = saved;
    return out;
  }

  function resetKaydaRun(){
    kStarted = false;
    kWait = null;
    kEndTime = null;
    kShown = null;
    kFinished = false;
    if (kayda && kPos.step >= kPlan.length) kPos = { step: 0, beat: 0 };
    if (kayda) renderKaydaIdle();
  }

  // Stopping (by the user or a taal change) restarts the section that was
  // on screen from its first beat next time; a queued jump is taken now.
  function kaydaStopped(){
    if (!kayda) return;
    kEndTime = null;
    kStarted = false;
    kWait = null;
    if (kPending){ kPlan = kPending.plan; kPos = { step: kPending.step, beat: 0 }; kPending = null; }
    else if (kShown){ kPlan = kShown.plan; kPos = { step: kShown.step, beat: 0 }; }
    else kPos = { step: kPos.step, beat: 0 };
    // Stopped just as a repeat change was taking effect: keep to the setting.
    if (!isTukraSet(kayda) && kPlan[kPos.step] && !!kPlan.loop !== repeatOn){
      const t = applyRepeat(kPlan, kPos.step);
      kPlan = t.plan;
      kPos = { step: t.step, beat: 0 };
    }
    kShown = null;
    renderKaydaIdle();
  }

  function finishKayda(){
    stopPlayback(false);
    kPlan = applyRepeat(buildPlan(), 0).plan;
    kPos = { step: 0, beat: 0 };
    kFinished = true;
    renderKaydaIdle();
  }

  function requestJump(target){
    if (isPlaying){
      kPending = target;
      renderKaydaStatus(kShown);
      renderKaydaNav(kShown);
    } else {
      kPlan = target.plan;
      kPos = { step: target.step, beat: 0 };
      kFinished = false;
      renderKaydaIdle();
    }
  }

  // ---------- Kayda rendering ----------
  function bolHtml(group){
    const esc = group.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return esc.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
  }

  function buildKaydaGrid(sec){
    kEls.grid.style.removeProperty("--bol-size"); // measure at the normal size
    const rowLen = gridRowLen(sec);
    fitBolSize(rowLen);
    const key = `${sec}|${currentTaalKey}|${rowLen}`;
    if (key === kGridKey){ showPairs(); return; }
    kGridKey = key;
    const beats = kayda.sections[sec].beats;
    const strokes = strokesFor(kayda.sections[sec]);
    const n = cycleLen();
    // Vibhags within a row are separated by a narrow empty column, so the
    // row reads as its sections (4 + 4 in Teentaal). Spacer elements fill
    // those columns; kCells holds only the beat cells.
    const spacerCols = new Set();
    for (let c = 1; c < rowLen; c++) if (beatTable[c % n].isVibhagStart) spacerCols.add(c);
    const tracks = [];
    for (let c = 0; c < rowLen; c++){
      if (spacerCols.has(c)) tracks.push("var(--kayda-vibhag-gap)");
      tracks.push("minmax(0, 1fr)");
    }
    kEls.grid.style.gridTemplateColumns = tracks.join(" ");
    kEls.grid.innerHTML = "";
    kCells = beats.map((group, i) => {
      const pos = i % n;
      const info = beatTable[pos];
      // A little extra space where a new cycle starts on a new row.
      if (i > 0 && pos === 0 && i % rowLen === 0){
        const brk = document.createElement("div");
        brk.className = "kayda-cycle-break";
        kEls.grid.appendChild(brk);
      }
      if (spacerCols.has(i % rowLen)){
        const gap = document.createElement("div");
        gap.className = "kayda-gap";
        kEls.grid.appendChild(gap);
      }
      const cell = document.createElement("div");
      cell.className = "kayda-cell";
      if (info.accent === "sam") cell.classList.add("sam");
      if (info.accent === "khali") cell.classList.add("khali");
      let mark = "";
      if (info.isVibhagStart){
        mark = info.accent === "sam" ? "X" : (info.accent === "khali" ? "O" : String(info.vibhagIndex + 1));
      }
      // How "Play kayda bols" reads this beat.
      cell.title = strokes[i] ? strokes[i].map(s => s.text).filter(Boolean).join(" · ") : "Not read as bols";
      cell.innerHTML = (mark ? `<span class="mark">${mark}</span>` : "") + bolHtml(group);
      cell.addEventListener("click", ()=>{ playBeat(sec, i, cell); cell.blur(); });
      const choices = choicesOn(strokes[i], i);
      if (choices.length){
        cell.classList.add("has-pair");
        cell.tabIndex = 0;
        cell.setAttribute("role", "button");
        const show = ()=> showPairTip(cell, sec, i, choices);
        cell.addEventListener("click", show);
        cell.addEventListener("keydown", e => { if (e.key === "Enter"){ playBeat(sec, i, cell); show(); } });
        cell.addEventListener("pointerenter", e => { if (e.pointerType === "mouse") waitPairTip(show, 350); });
        cell.addEventListener("pointerleave", e => { if (e.pointerType === "mouse") waitPairTip(hidePairTip, 250); });
      }
      kEls.grid.appendChild(cell);
      return cell;
    });
    showPairs();
  }

  // ---------- Two Ghes or two Kes together ----------
  // Marks the pairs and TiTas on screen that are played with the pointer first.
  function showPairs(){
    const sec = parseInt(kGridKey, 10);
    pairsCb.checked = pairStyle().on;
    kCells.forEach((cell, i) => {
      if (!cell.classList.contains("has-pair")) return;
      const choices = choicesOn(strokesFor(kayda.sections[sec])[i], i);
      const reversed = choices.includes("Ti") && isReversed(sec, i), paired = choices.some(bol => bol !== "Ti") && isPaired(sec, i);
      cell.classList.toggle("paired", paired);
      cell.classList.toggle("reversed", reversed);
      cell.removeAttribute("title"); // the two ways are shown instead
      cell.setAttribute("aria-description", ([paired && "Paired: pointer finger, then the others.", reversed && "Reversed TiTa: pointer finger, then three fingers."].filter(Boolean).join(" ") || "Played the usual way.") + " Press to choose between the two.");
    });
    markPairTip();
    markStudy();
  }

  // The two ways to play a pair or a TiTa, side by side, next to the beat pointed at (or
  // tapped). Filmed once with the 3D hands, then played back as pictures, so
  // that it takes nothing from the metronome.
  const pairTip = document.getElementById("pairTip"), pairWays = [...pairTip.querySelectorAll(".pair-way")], pairNote = document.getElementById("pairTipNote"), pairOther = document.getElementById("pairTipOther");
  const PAIR_TEXT = { // title, the usual way, the other way and what it is
    Ge: ["Ghe Ghe", "same fingers, twice", "Paired <i>&bull;&bull;</i>", "pointer, then the others"],
    Ki: ["Ke Ke", "flat hand, twice", "Paired <i>&bull;&bull;</i>", "pointer, then the others"],
    Ti: ["TiTa", "three fingers, then pointer", "Reversed <i>&#8644;</i>", "pointer, then three fingers"]
  };
  const pairFilms = {}; // by bol
  let pairAt = null, pairWait = 0; // { cell, sec, beat, bol, choices }
  function waitPairTip(what, ms){ clearTimeout(pairWait); pairWait = setTimeout(what, ms); }
  function hidePairTip(){ clearTimeout(pairWait); pairAt = null; pairTip.hidden = true; }
  function markPairTip(){
    if (!pairAt) return;
    const on = isOther(pairAt.sec, pairAt.beat, pairAt.bol);
    pairWays.forEach((way, i) => way.setAttribute("aria-pressed", on === !!i));
  }
  function placePairTip(){
    const { cell } = pairAt, panel = pairTip.offsetParent, box = cell.getBoundingClientRect(), scale = box.width / cell.offsetWidth || 1;
    const high = pairTip.offsetHeight + 8, dock = document.querySelector(".dock").getBoundingClientRect().top;
    const below = box.bottom + high * scale < dock || box.top < high * scale;
    pairTip.style.top = (below ? cell.offsetTop + cell.offsetHeight + 8 : cell.offsetTop - high) + "px";
    pairTip.style.left = Math.max(6, Math.min(panel.clientWidth - pairTip.offsetWidth - 6, cell.offsetLeft + (cell.offsetWidth - pairTip.offsetWidth) / 2)) + "px";
  }
  async function showPairTip(cell, sec, beat, choices, bol = choices[0]){
    clearTimeout(pairWait);
    if (pairAt && pairAt.cell === cell && pairAt.bol === bol) return;
    const at = pairAt = { cell, sec, beat, bol, choices }, [name, usual, other, how] = PAIR_TEXT[bol];
    document.getElementById("pairTipTitle").textContent = `${name}: two ways to play it`;
    pairWays[0].querySelector("small").textContent = usual;
    pairWays[1].querySelector("span").innerHTML = other;
    pairWays[1].querySelector("small").textContent = how;
    const rest = choices[(choices.indexOf(bol) + 1) % choices.length]; // a beat can hold both a pair and a TiTa
    pairOther.hidden = choices.length < 2;
    pairOther.textContent = `Show ${PAIR_TEXT[rest][0]}`;
    pairOther.onclick = () => showPairTip(at.cell, sec, beat, choices, rest);
    pairWays.forEach(way => { const c = way.querySelector("canvas"); c.getContext("2d").clearRect(0, 0, c.width, c.height); });
    pairNote.textContent = "Loading the hands\u2026";
    pairTip.hidden = false;
    markPairTip();
    placePairTip();
    let film;
    try {
      await loadHands();
      film = await (pairFilms[bol] = pairFilms[bol] || window.HandView.film(bol, 380, 300));
    } catch (e){
      console.error(e);
      delete pairFilms[bol];
      if (pairAt === at) pairNote.textContent = "Couldn't load the hands.";
      return;
    }
    if (pairAt !== at) return;
    pairNote.textContent = "Tap one to choose it for this beat.";
    const began = performance.now(), calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let shown = -1;
    (function play(){
      if (pairAt !== at) return;
      if (!at.cell.isConnected){ // the grid was built again: stay with the beat, if it is still there
        const again = parseInt(kGridKey, 10) === sec && kCells[beat];
        if (!again || !again.classList.contains("has-pair")) return hidePairTip();
        at.cell = again;
        placePairTip();
      }
      const i = calm ? 1 : Math.floor((performance.now() - began) / 1000 * film.fps) % film.count;
      if (i !== shown) pairWays.forEach((way, n) => {
        const c = way.querySelector("canvas");
        if (c.width !== film.w){ c.width = film.w; c.height = film.h; }
        const g = c.getContext("2d");
        g.clearRect(0, 0, film.w, film.h);
        g.drawImage(film.sheets[n], i % film.cols * film.w, Math.floor(i / film.cols) * film.h, film.w, film.h, 0, 0, film.w, film.h);
      });
      shown = i;
      requestAnimationFrame(play);
    })();
  }
  pairWays.forEach((way, i) => way.addEventListener("click", ()=>{
    if (!pairAt) return;
    if (isOther(pairAt.sec, pairAt.beat, pairAt.bol) !== !!i) (pairAt.bol === "Ti" ? toggleTita : togglePair)(pairAt.sec, pairAt.beat);
    playBeat(pairAt.sec, pairAt.beat, pairAt.cell);
  }));
  pairTip.addEventListener("pointerenter", ()=> clearTimeout(pairWait));
  pairTip.addEventListener("pointerleave", e => { if (e.pointerType === "mouse") waitPairTip(hidePairTip, 250); });
  document.addEventListener("pointerdown", e => { if (pairAt && !pairTip.contains(e.target) && !pairAt.cell.contains(e.target)) hidePairTip(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape") hidePairTip(); });

  function setPairs(pairs){ // from the next beat
    const item = currentItem();
    if (!item) return;
    item.pairs = pairs;
    saveLibrary();
    showPairs();
  }

  function toggleTita(sec, beat){ // from the next beat
    const item = currentItem(), key = `${sec}:${beat}`, now = (item && item.reversed) || [];
    if (!item) return;
    item.reversed = now.includes(key) ? now.filter(k => k !== key) : [...now, key];
    saveLibrary();
    showPairs();
  }

  function togglePair(sec, beat){
    const { on, except } = pairStyle(), key = `${sec}:${beat}`;
    setPairs({ on, except: except.includes(key) ? except.filter(k => k !== key) : [...except, key] });
  }

  function renderKaydaNav(k){
    const activeSec = k ? k.sec : (kPlan[kPos.step] || {}).sec;
    const pendingSec = kPending ? kPending.plan[kPending.step].sec : null;
    kEls.nav.innerHTML = "";
    const restart = document.createElement("button");
    restart.type = "button";
    restart.className = "kayda-chip restart";
    restart.textContent = "⟲ Restart";
    const tukras = isTukraSet(kayda);
    restart.title = tukras ? "Start this tukra again"
      : repeatOn ? "Start this section again" : "Back to the start (theme twice)";
    restart.addEventListener("click", ()=>{
      restart.blur();
      // Restarts at once: the lead-in, then the beginning on sam. The lead-in
      // starts on the next beat, since a beat may already be scheduled.
      const wasPlaying = isPlaying;
      const nextBeat = nextNoteTime;
      if (wasPlaying) stopPlayback(false);
      requestJump(kPlan.loop ? { plan: loopPlan(kPlan[0].sec, kPlan[0].ord), step: 0 } : applyRepeat(buildPlan(), 0));
      if (wasPlaying) startPlayback(nextBeat);
    });
    kEls.nav.appendChild(restart);
    if (!tukras){ // tukras always repeat
      const rep = document.createElement("button");
      rep.type = "button";
      rep.className = "kayda-chip repeat";
      rep.classList.toggle("on", repeatOn);
      rep.innerHTML = `🔁 Repeat section: <span class="state">${repeatOn ? "on" : "off"}</span>`;
      rep.title = repeatOn ? "Stop repeating and go on from this section" : "Keep repeating the chosen section";
      rep.addEventListener("click", ()=>{ rep.blur(); setRepeat(!repeatOn); });
      kEls.nav.appendChild(rep);
      const brk = document.createElement("div");
      brk.className = "kayda-nav-break";
      kEls.nav.appendChild(brk);
    }
    const repeatSec = repeatOn && !tukras ? (pendingSec !== null ? pendingSec : activeSec) : null;
    kayda.sections.forEach((s, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "kayda-chip";
      b.textContent = shortName(s);
      b.classList.toggle("repeating", i === repeatSec);
      b.title = `${s.name} — ${s.beats.length} beats`;
      if (i === activeSec && !kFinished) b.classList.add("active");
      if (i === pendingSec) b.classList.add("pending");
      b.addEventListener("click", ()=>{
        b.blur();
        requestJump(jumpTarget(i));
      });
      kEls.nav.appendChild(b);
    });
  }

  function renderKaydaStatus(k){
    const nextOf = (plan, step) => (plan[step + 1] ? plan[step + 1].label : "end");
    let html;
    if (kPending && isPlaying){
      const now = k ? k.plan[k.step].label : "Lead-in";
      html = `<b>${now}</b> <span class="dim">· switching to</span> <b>${kPending.plan[kPending.step].label}</b> <span class="dim">at the next sam</span>`;
    } else if (k && k.rest){
      html = `<b>${k.plan[k.step].label}</b> <span class="dim">· theka, then ${k.plan.loop ? "again" : nextOf(k.plan, k.step)} on sam</span>`;
    } else if (k && k.plan.loop){
      const hint = isTukraSet(kayda) ? `repeats ${thekaBetween ? "after the theka" : "without a break"} — pick another tukra to switch` : "repeating — turn off Repeat section to go on";
      html = `<b>${k.plan[k.step].label}</b> <span class="dim">· ${hint}</span>`;
    } else if (k){
      html = `<b>${k.plan[k.step].label}</b> <span class="dim">· next: ${nextOf(k.plan, k.step)}</span>`;
    } else if (isPlaying){
      html = `<span class="dim">Lead-in —</span> <b>${kPlan[kPos.step].label}</b> <span class="dim">starts on sam</span>`;
    } else if (kFinished){
      html = `<span class="dim">Finished. Press Start to play it again from the theme.</span>`;
    } else {
      const step = kPlan[kPos.step];
      html = `<span class="dim">Ready:</span> <b>${step ? step.label : ""}</b> <span class="dim">· press Start<span class="key-hint"> (Space)</span></span>`;
    }
    kEls.status.innerHTML = html;
  }

  function renderKaydaBeat(k){
    if (!kayda) return;
    const prevStep = kShown ? kShown.step : -1;
    if (k){
      buildKaydaGrid(k.sec);
      kCells.forEach((c, i) => {
        c.classList.toggle("current", i === k.beat);
        c.classList.toggle("played", i < k.beat);
      });
    }
    const changed = !k || !kShown || k.step !== prevStep || k.plan !== kShown.plan || !!k.rest !== !!kShown.rest;
    kShown = k;
    if (changed){
      renderKaydaStatus(k);
      renderKaydaNav(k);
    }
  }

  function renderKaydaIdle(){
    if (!kayda) return;
    endStudy();
    kGridKey = "";
    const step = kPlan[kPos.step] || kPlan[0];
    if (step) buildKaydaGrid(step.sec);
    kCells.forEach(c => c.classList.remove("current", "played"));
    renderKaydaStatus(null);
    renderKaydaNav(null);
  }

  // Rebuild the grid when its width changes enough to alter the beats per
  // row (window resized, page zoom, panel unfolded); keep the highlight.
  if ("ResizeObserver" in window){
    new ResizeObserver(()=>{
      if (!kayda || !kEls.grid.clientWidth) return;
      const step = kPlan[kPos.step] || kPlan[0];
      const sec = kShown ? kShown.sec : (step && step.sec);
      if (sec === undefined) return;
      const before = kGridKey;
      buildKaydaGrid(sec);
      if (kGridKey !== before && kShown){
        kCells.forEach((c, i) => {
          c.classList.toggle("current", i === kShown.beat);
          c.classList.toggle("played", i < kShown.beat);
        });
      }
    }).observe(kEls.grid);
  }

  function showKaydaView(view){
    endStudy();
    kEls.empty.hidden = view !== "empty";
    kEls.loaded.hidden = view !== "loaded";
    kEls.editor.hidden = view !== "editor";
  }

  function setKaydaMsg(text, isError){
    kEls.msg.textContent = text || "";
    kEls.msg.classList.toggle("error", !!isError);
  }

  // ---------- Saved kaydas ----------
  // Every kayda added (from a PDF or typed in) is kept in localStorage as
  //   { items: [{ id, kayda, added }], current: id }
  // so the player can switch between them. Only the parsed bols are kept,
  // never the PDF itself; each kayda is a few KB. An item can also hold how its
  // bols are fingered (`pairs`, `reversed`); `examples` holds that for the examples.
  const LIB_KEY = "tablaKaydaLibrary";
  let library = { items: [], current: null };

  function loadLibrary(){
    try {
      const saved = JSON.parse(localStorage.getItem(LIB_KEY) || "null");
      if (saved && Array.isArray(saved.items)){
        library = { items: saved.items.filter(it => it && it.id && it.kayda && Array.isArray(it.kayda.sections)),
          current: saved.current || null };
        for (const it of exampleItems) Object.assign(it, (saved.examples || {})[it.id]);
      }
    } catch (e) { /* corrupt entry: start empty */ }
    // One-time move of the single kayda saved by the earlier version.
    try {
      const old = JSON.parse(localStorage.getItem("tablaKayda") || "null");
      if (old && Array.isArray(old.sections) && old.sections.length){
        library.current = addToLibrary(old).id;
      }
    } catch (e) { /* ignore */ }
    localStorage.removeItem("tablaKayda");
    saveLibrary();
  }

  function saveLibrary(){
    try {
      const examples = Object.fromEntries(exampleItems.filter(it => it.pairs || it.reversed).map(({ id, pairs, reversed }) => [id, { pairs, reversed }]));
      localStorage.setItem(LIB_KEY, JSON.stringify({ ...library, examples }));
      return true;
    } catch (e){
      setKaydaMsg("Couldn't save: this browser's storage for the page is full. Remove a kayda you no longer need.", true);
      return false;
    }
  }

  const sameKayda = (a, b) => a.title === b.title && JSON.stringify(a.sections) === JSON.stringify(b.sections);

  // Adds a kayda, or returns the saved copy if the same one is already there.
  function addToLibrary(k){
    const existing = library.items.find(it => sameKayda(it.kayda, k));
    if (existing) return { id: existing.id, existed: true };
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    library.items.push({ id, kayda: k, added: new Date().toISOString() });
    return { id, existed: false };
  }

  // library.current is an item's id, or NO_KAYDA when the player has put the
  // kaydas away for now (they stay saved).
  const NO_KAYDA = "none";
  // The example kaydas (examples.js) are listed after the saved ones. They are
  // read-only: editing one saves a copy among your own.
  const exampleItems = (window.KAYDA_EXAMPLES || []).map(e => ({
    id: "ex:" + e.id,
    example: true,
    kayda: { title: e.title, taalKey: e.taalKey, tempo: e.tempo, sections: KP.fromText(e.text) }
  }));
  const findItem = id => library.items.find(it => it.id === id) || exampleItems.find(it => it.id === id) || null;
  function currentItem(){ return findItem(library.current); }

  function renderPicker(){
    const taalName = k => (k.taalKey && TAALS[k.taalKey] ? TAALS[k.taalKey].name : "");
    const option = it => {
      const t = taalName(it.kayda);
      const title = it.kayda.title.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      return `<option value="${it.id}">${title}${t ? " — " + t : ""}</option>`;
    };
    const saved = library.items.map(option).join("");
    kEls.picker.innerHTML = `<option value="${NO_KAYDA}">— No kayda —</option>` +
      (saved && exampleItems.length ? `<optgroup label="Your kaydas">${saved}</optgroup>` : saved) +
      (exampleItems.length ? `<optgroup label="Examples">${exampleItems.map(option).join("")}</optgroup>` : "");
    kEls.picker.value = currentItem() ? library.current : NO_KAYDA;
    kEls.picker.title = "Choose one of your saved kaydas or an example, or No kayda";
  }

  function selectKayda(id, setTempo){
    const item = findItem(id);
    if (!item) return;
    library.current = id;
    saveLibrary();
    applyKayda(item.kayda, setTempo);
  }

  // Saves a new kayda (or picks the identical saved one) and opens it.
  function addAndSelect(k){
    const { id, existed } = addToLibrary(k);
    selectKayda(id, true);
    if (existed) setKaydaMsg(`"${k.title}" was already saved, so that copy is selected.`);
  }

  function removeCurrentKayda(){
    const item = currentItem();
    if (!item || item.example) return;
    if (!window.confirm(`Remove "${item.kayda.title}" from your saved kaydas?`)) return;
    const idx = library.items.indexOf(item);
    library.items.splice(idx, 1);
    const next = library.items[idx] || library.items[idx - 1] || null;
    library.current = next ? next.id : null;
    saveLibrary();
    setKaydaMsg("");
    if (next){
      applyKayda(next.kayda, true);
    } else {
      unloadKayda();
    }
  }

  // "No kayda": stop practising, keeping every saved kayda so one can be
  // picked again from the dropdown. The metronome keeps playing: only the
  // kayda is put away. The beat cycle stays compact so the page doesn't jump.
  function selectNoKayda(){
    library.current = NO_KAYDA;
    saveLibrary();
    kayda = null;
    kPlan = [];
    kPending = null;
    kEndTime = null;
    kWait = null;
    kShown = null;
    kGridKey = "";
    document.body.classList.add("kayda-active"); // same compact cycle as with a kayda, also after a reload
    renderPicker();
    kEls.loaded.classList.add("is-none");
    showKaydaView("loaded");
  }

  // "Play at 120 BPM": the kayda's slowest tempo, offered while the metronome
  // is outside its range.
  function updateKaydaTempo(){
    const useTempoBtn = document.getElementById("kaydaUseTempo");
    const t = kayda && kayda.tempo;
    useTempoBtn.hidden = !t || (bpm >= t.min && bpm <= t.max);
    if (t) useTempoBtn.textContent = `Play at ${t.min} BPM`;
  }
  document.getElementById("kaydaUseTempo").addEventListener("click", e =>{ if (kayda && kayda.tempo) setBpm(kayda.tempo.min); e.currentTarget.blur(); });

  function unloadKayda(){
    if (isPlaying) stopPlayback(false);
    kayda = null;
    kPlan = [];
    kPending = null;
    kGridKey = "";
    document.body.classList.remove("kayda-active");
    showKaydaView("empty");
  }

  // ---------- Loading ----------
  // `chosen`: picked or added just now, rather than brought back on loading
  // the page. Then its bols are played. Its tempo is offered, not set.
  function applyKayda(k, chosen){
    if (isPlaying) stopPlayback(false);
    kayda = k;
    if (k.taalKey && TAALS[k.taalKey] && k.taalKey !== currentTaalKey) selectTaal(k.taalKey);
    if (chosen && !playKaydaBols){ playBolsCb.checked = true; playBolsCb.dispatchEvent(new Event("change")); }
    kPlan = []; // the previous item's plan must not carry over
    kPlan = applyRepeat(buildPlan(), 0).plan;
    kPos = { step: 0, beat: 0 };
    kPending = null;
    kFinished = false;
    renderPicker();
    const taalName = k.taalKey && TAALS[k.taalKey] ? TAALS[k.taalKey].name : "Taal not set";
    const tempo = k.tempo ? ` · ${k.tempo.min === k.tempo.max ? k.tempo.min : `${k.tempo.min}–${k.tempo.max}`} BPM` : "";
    const tukras = isTukraSet(k);
    const n = tukras ? k.sections.length : k.sections.filter(s => s.type === "variation" || s.type === "other").length;
    const what = tukras ? "tukra" : "variation";
    kEls.sub.textContent = `${taalName}${tempo} · ${n} ${what}${n === 1 ? "" : "s"}`;
    themeBetweenCb.closest("label").hidden = tukras; // no theme in a set of tukras
    thekaBetweenCb.closest("label").hidden = !tukras;
    timesSel.closest("label").hidden = tukras || !k.sections.some(s => s.type === "variation");
    pairsCb.closest("label").hidden = !k.sections.some(s => strokesFor(s).some(strokes => strokes && strokes.some(b => b.pair)));
    const item = currentItem(), isExample = !!item && !!item.example;
    if (isExample) kEls.sub.textContent += " · Example: check the bols with your teacher";
    updateKaydaTempo();
    kEls.loaded.classList.toggle("is-example", isExample);
    kEls.loaded.classList.remove("is-none");
    document.body.classList.add("kayda-active"); // compact beat cycle
    showKaydaView("loaded");
    renderKaydaIdle();
  }

  let pdfjsPromise = null;
  function loadPdfJs(){
    if (!pdfjsPromise){
      pdfjsPromise = import("./vendor/pdfjs/pdf.min.mjs").then(lib => {
        lib.GlobalWorkerOptions.workerSrc = new URL("vendor/pdfjs/pdf.worker.min.mjs", document.baseURI).href;
        return lib;
      });
      pdfjsPromise.catch(() => { pdfjsPromise = null; });
    }
    return pdfjsPromise;
  }

  async function loadKaydaFile(file){
    if (!file) return;
    if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf"){
      setKaydaMsg(`"${file.name}" isn't a PDF.`, true);
      return;
    }
    setKaydaMsg(`Reading "${file.name}"…`);
    let k;
    try {
      const lib = await loadPdfJs();
      const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
      k = await KP.parsePdf(doc, file.name);
    } catch (e){
      console.error("Kayda PDF error", e);
      setKaydaMsg("Couldn't read that PDF. " + (location.protocol === "file:" ? "Open the page through a web server (npm run dev), not as a file." : "It may be damaged or password-protected."), true);
      return;
    }
    if (!k.sections.length){
      setKaydaMsg("No bols found in that PDF — it may be a scanned image, which has no readable text. You can type the bols in instead.", true);
      return;
    }
    setKaydaMsg("");
    const problems = KP.validate(k, k.taalKey && TAALS[k.taalKey] ? totalBeats(TAALS[k.taalKey]) : cycleLen());
    if (problems.length) openKaydaEditor(k, true);
    else addAndSelect(k);
  }

  // ---------- Review / edit ----------
  function editorKayda(){
    const taalKey = kEls.edTaal.value || null;
    const a = parseInt(kEls.edMin.value, 10), b = parseInt(kEls.edMax.value, 10);
    let tempo = null;
    if (a > 0 || b > 0){
      const lo = a > 0 ? a : b, hi = b > 0 ? b : a;
      tempo = { min: Math.min(lo, hi), max: Math.max(lo, hi) };
    }
    return {
      title: kEls.edTitle.value.trim() || "Kayda",
      taalKey,
      tempo,
      sections: KP.fromText(kEls.edText.value)
    };
  }

  function refreshEditorProblems(){
    const k = editorKayda();
    const n = k.taalKey && TAALS[k.taalKey] ? totalBeats(TAALS[k.taalKey]) : cycleLen();
    const problems = KP.validate(k, n);
    kEls.problems.innerHTML = problems.map(p => `<li>${bolHtml(p)}</li>`).join("");
    kEls.edApply.disabled = !k.sections.length;
  }

  function openKaydaEditor(k, isNew){
    if (isPlaying) stopPlayback(false);
    kEditorIsNew = isNew;
    kEls.edTaal.innerHTML = `<option value="">— choose —</option>` +
      Object.keys(TAALS).map(key => `<option value="${key}">${TAALS[key].name} (${totalBeats(TAALS[key])} beats)</option>`).join("");
    kEls.edTaal.value = k.taalKey && TAALS[k.taalKey] ? k.taalKey : "";
    kEls.edTitle.value = k.title || "";
    kEls.edMin.value = k.tempo ? k.tempo.min : "";
    kEls.edMax.value = k.tempo ? k.tempo.max : "";
    const n = k.taalKey && TAALS[k.taalKey] ? totalBeats(TAALS[k.taalKey]) : cycleLen();
    const rowLen = n <= 8 ? n : (n % 2 === 0 ? n / 2 : n);
    kEls.edText.value = k.sections.length ? KP.toText(k, rowLen) : "# Theme\n";
    showKaydaView("editor");
    refreshEditorProblems();
  }

  kEls.edText.addEventListener("input", refreshEditorProblems);
  kEls.edTaal.addEventListener("change", refreshEditorProblems);
  kEls.edApply.addEventListener("click", ()=>{
    const k = editorKayda();
    if (!k.sections.length) return;
    setKaydaMsg("");
    if (kEditorIsNew){
      addAndSelect(k);
    } else {
      // Editing saves over the kayda being edited.
      const item = currentItem();
      // A tapped pair or TiTa stays tapped if its beat is still there.
      const beatAt = (kayda, key) => { const [s, b] = key.split(":"); return ((kayda.sections[s] || {}).beats || [])[b]; };
      const kept = keys => keys.filter(key => beatAt(k, key) && beatAt(k, key) === beatAt(item.kayda, key));
      const fingering = { ...(item && item.pairs && { pairs: { ...item.pairs, except: kept(item.pairs.except) } }), ...(item && item.reversed && { reversed: kept(item.reversed) }) };
      if (item && !item.example) Object.assign(item, fingering, { kayda: k });
      else { // an edited example becomes your own copy
        const { id, existed } = addToLibrary(k);
        library.current = id;
        if (!existed) Object.assign(currentItem(), fingering);
      }
      saveLibrary();
      applyKayda(k, false);
    }
  });
  kEls.edCancel.addEventListener("click", ()=>{
    if (kayda){ showKaydaView("loaded"); renderKaydaIdle(); }
    else showKaydaView("empty");
  });
  kEls.edit.addEventListener("click", ()=> openKaydaEditor(kayda, false));
  const startTypeIn = ()=>{
    setKaydaMsg("");
    openKaydaEditor({ title: "", taalKey: currentTaalKey, tempo: null, sections: [] }, true);
  };
  kEls.typeIn.addEventListener("click", startTypeIn);
  kEls.typeInAdd.addEventListener("click", startTypeIn);
  const tryExample = document.getElementById("kaydaTryExample");
  tryExample.closest("p").hidden = !exampleItems.length;
  tryExample.addEventListener("click", ()=>{ setKaydaMsg(""); tryExample.blur(); selectKayda(exampleItems[0].id, true); });
  kEls.close.addEventListener("click", removeCurrentKayda);
  kEls.picker.addEventListener("change", ()=>{
    setKaydaMsg("");
    if (kEls.picker.value === NO_KAYDA) selectNoKayda();
    else selectKayda(kEls.picker.value, true);
    kEls.picker.blur(); // so Space goes back to Start/Stop
  });
  for (const input of [kEls.file, kEls.fileAdd]){
    input.addEventListener("change", ()=>{
      loadKaydaFile(input.files[0]);
      input.value = ""; // allow choosing the same file again
    });
  }

  // Drop a PDF anywhere on the page.
  let dragDepth = 0;
  const hasFiles = e => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files");
  document.addEventListener("dragenter", e => {
    if (!hasFiles(e)) return;
    dragDepth++;
    document.body.classList.add("kayda-dragging");
  });
  document.addEventListener("dragleave", e => {
    if (!hasFiles(e)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) document.body.classList.remove("kayda-dragging");
  });
  document.addEventListener("dragover", e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  });
  document.addEventListener("drop", e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth = 0;
    document.body.classList.remove("kayda-dragging");
    loadKaydaFile(e.dataTransfer.files[0]);
    kEls.panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
  });

  function restoreKayda(){
    loadLibrary();
    if (library.current === NO_KAYDA && (library.items.length || exampleItems.length)){ selectNoKayda(); return; }
    const item = currentItem() || library.items[0];
    if (item){
      library.current = item.id;
      applyKayda(item.kayda, false);
    } else {
      showKaydaView("empty");
    }
  }

  // ---------- Bottom control bar ----------
  // The only home of Start/Stop, tempo and volume, so they stay in reach
  // wherever the page is scrolled.
  function renderDockStatus(q){
    if (q.k && q.k.rest){
      dockStatus.innerHTML = `<b>Theka</b> · ${q.beatNumber + 1}/${beatTable.length}`;
    } else if (q.k){
      const step = q.k.plan[q.k.step];
      const len = kayda.sections[q.k.sec].beats.length;
      // "Theme · 1 of 2", "Theme (after V5)": the extra detail is dropped on
      // phones to fit; the Kayda panel still shows it.
      const m = /^(.*?)( · \d+ of \d+| \(after .*\)| · [A-Za-z][^·]*)$/.exec(step.label);
      const label = (m ? `${bolHtml(m[1])}<span class="dock-extra">${bolHtml(m[2])}</span>` : bolHtml(step.label))
        .replace(/^Variation (?=\d)/, 'V<span class="dock-extra">ariation </span>'); // "V1" on phones
      dockStatus.innerHTML = `<b>${label}</b> · ${q.k.beat + 1}/${len}`;
    } else if (kayda && isPlaying && !kStarted){
      dockStatus.textContent = "Lead-in";
    } else {
      dockStatus.textContent = `Beat ${q.beatNumber + 1}/${beatTable.length}`;
    }
  }

  const dockAction = (id, fn) => {
    const b = document.getElementById(id);
    // blur so Space keeps toggling Start/Stop instead of re-pressing this button
    b.addEventListener("click", ()=>{ fn(); b.blur(); });
  };
  dockAction("dockPlay", togglePlayback);
  dockAction("dockBpmHalf", ()=> setBpm(bpm / 2));
  dockAction("dockBpmDouble", ()=> setBpm(bpm * 2));
  dockAction("dockBpmDown5", ()=> setBpm(bpm - 5));
  dockAction("dockBpmDown", ()=> setBpm(bpm - 1));
  dockAction("dockBpmUp", ()=> setBpm(bpm + 1));
  dockAction("dockBpmUp5", ()=> setBpm(bpm + 5));
  dockAction("dockVolDown", ()=> adjustVolume(Math.round(volume * 100) - 5));
  dockAction("dockVolUp", ()=> adjustVolume(Math.round(volume * 100) + 5));
  dockAction("dockMute", ()=> setMuted(!muted));

  // Tap the BPM to type a tempo. Enter or leaving the box applies it; Escape
  // puts back the current tempo. Out-of-range values are clamped by setBpm.
  dockBpm.addEventListener("focus", ()=> dockBpm.select());
  dockBpm.addEventListener("change", ()=>{
    const v = parseInt(dockBpm.value, 10);
    if (Number.isFinite(v)) setBpm(v); else dockBpm.value = bpm;
  });
  dockBpm.addEventListener("keydown", (e)=>{
    if (e.key === "Enter"){ dockBpm.blur(); }
    else if (e.key === "Escape"){ dockBpm.value = bpm; dockBpm.blur(); }
  });

  // The bar is always shown. Its height (one row wide, two on phones) goes
  // to CSS as --dock-h, so the end of the page stays clear of it.
  const fitPageToDock = () => {
    document.documentElement.style.setProperty("--dock-h", `${Math.ceil(dock.getBoundingClientRect().height)}px`);
  };
  // On phones the ··· button shows volume and the bigger tempo steps.
  const dockMore = document.getElementById("dockMore");
  dockMore.addEventListener("click", ()=>{
    const open = dock.classList.toggle("more-open");
    dockMore.setAttribute("aria-expanded", open);
    dockMore.blur();
  });
  if ("ResizeObserver" in window) new ResizeObserver(fitPageToDock).observe(dock);
  fitPageToDock();

  // ---------- Foldable panels ----------
  // Each panel's ▾ button folds it to just its title; remembered per panel.
  const FOLD_KEY = "tablaFoldedPanels";
  let foldedPanels = [];
  try { foldedPanels = JSON.parse(localStorage.getItem(FOLD_KEY) || "[]"); } catch (e) { foldedPanels = []; }
  document.querySelectorAll(".panel[data-panel]").forEach(panel => {
    const name = panel.dataset.panel;
    const btn = panel.querySelector(":scope > .panel-toggle");
    const apply = folded => {
      panel.classList.toggle("folded", folded);
      btn.setAttribute("aria-expanded", String(!folded));
      btn.title = folded ? "Unfold this panel" : "Fold this panel";
    };
    apply(foldedPanels.includes(name));
    btn.addEventListener("click", ()=>{
      const folded = !panel.classList.contains("folded");
      foldedPanels = foldedPanels.filter(n => n !== name);
      if (folded) foldedPanels.push(name);
      localStorage.setItem(FOLD_KEY, JSON.stringify(foldedPanels));
      apply(folded);
      btn.blur();
    });
  });

  // ---------- Build info ----------
  // The site deploys straight from main (no build step), so the latest
  // commit on main is exactly what is being served. Fetch its hash and
  // date from the GitHub API; stay blank when offline or rate-limited.
  async function showBuildInfo(){
    const el = document.getElementById("buildInfo");
    if (!el) return;
    try {
      const res = await fetch("https://api.github.com/repos/selfmodify/tabla-metronome/commits/main");
      if (!res.ok) return;
      const c = await res.json();
      const short = c.sha.slice(0, 7);
      const when = new Date(c.commit.committer.date).toLocaleString();
      el.innerHTML = `Updated ${when} &middot; <a href="${c.html_url}" target="_blank" rel="noopener">${short}</a>`;
    } catch (e) { /* offline — leave blank */ }
  }

  // ---------- Init ----------
  applyTheme(currentTheme);
  if (!soundSelector.querySelector(`input[value="${soundStyle}"]`)){ // stale/unknown saved value
    soundStyle = "tabla";
    localStorage.setItem('tablaSound', soundStyle);
  }
  soundSelector.querySelector(`input[value="${soundStyle}"]`).checked = true;
  buildTaalSelector();
  buildBeatStrip();
  updateStatsIdle();
  setBpm(bpm);
  setVolume(volume*100);
  setMuted(muted);
  restoreKayda();

  ensureAudio();
  showBuildInfo();
})();
