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
  let rampOriginCtxTime = 0;
  let elapsedAccum = 0;

  // Practice features state
  let tapAlongMode = false;
  let loopMode = false;
  let loopStart = 0;
  let loopEnd = 0;
  let tempoRampMode = false;
  let tempoRampAmount = 2;
  let tempoRampInterval = 4;
  let tempoRampCounter = 0;
  let sessionTimerMode = false;
  let sessionTimerDuration = 10;
  let sessionTimerStart = 0;
  let lastTapTime = 0;
  let tapTimings = [];
  let tapStats = { totalTaps: 0, accuracyScores: [], avgAccuracy: 0, bestAccuracy: 100, worstAccuracy: 0 };
  let micStream = null;
  let audioAnalyser = null;
  let lastDetectedPeakTime = 0;
  let peakHistory = [];

  const LOOKAHEAD_MS = 25;
  const SCHEDULE_AHEAD = 0.12;
  const TAP_SYNC_TOLERANCE_MS = 100;
  const MIC_PEAK_THRESHOLD = 0.15;
  const MIC_PEAK_DEBOUNCE_MS = 150;

  // ---------- DOM refs ----------
  const taalSelector = document.getElementById("taalSelector");
  const soundSelector = document.getElementById("soundSelector");
  const taalTitle = document.getElementById("taalTitle");
  const beatStrip = document.getElementById("beatStrip");
  const bigBol = document.getElementById("bigBol");
  const beatCountEl = document.getElementById("beatCount");
  const vibhagCountEl = document.getElementById("vibhagCount");
  const elapsedEl = document.getElementById("elapsedTime");
  const bpmSlider = document.getElementById("bpmSlider");
  const bpmLabel = document.getElementById("bpmLabel");
  const bpmDown = document.getElementById("bpmDown");
  const bpmUp = document.getElementById("bpmUp");
  const bpmDown5 = document.getElementById("bpmDown5");
  const bpmUp5 = document.getElementById("bpmUp5");
  const bpmHalf = document.getElementById("bpmHalf");
  const bpmDouble = document.getElementById("bpmDouble");
  const volSlider = document.getElementById("volSlider");
  const volLabel = document.getElementById("volLabel");
  const volDown = document.getElementById("volDown");
  const volUp = document.getElementById("volUp");
  const muteBtn = document.getElementById("muteBtn");
  const playBtn = document.getElementById("playBtn");
  const themeToggle = document.getElementById("themeToggle");
  const tapAlongCb = document.getElementById("tapAlongMode");
  const loopModeCb = document.getElementById("loopMode");
  const tempoRampCb = document.getElementById("tempoRamp");
  const sessionTimerCb = document.getElementById("sessionTimer");
  const loopControls = document.getElementById("loopControls");
  const loopStartSel = document.getElementById("loopStart");
  const loopEndSel = document.getElementById("loopEnd");
  const tempoRampControls = document.getElementById("tempoRampControls");
  const rampAmount = document.getElementById("rampAmount");
  const rampInterval = document.getElementById("rampInterval");
  const sessionTimerControls = document.getElementById("sessionTimerControls");
  const timerDuration = document.getElementById("timerDuration");
  const timerDisplay = document.getElementById("timerDisplay");
  const tapFeedback = document.getElementById("tapFeedback");

  // ---------- Theme ----------
  function applyTheme(theme){
    currentTheme = theme;
    localStorage.setItem('tablaTheme', theme);
    document.documentElement.setAttribute('data-theme', theme);
    themeToggle.textContent = theme === 'dark' ? '☀️' : '🌙';
  }

  themeToggle.addEventListener('click', ()=> {
    applyTheme(currentTheme === 'dark' ? 'light' : 'dark');
  });

  // ---------- Page size ----------
  // Enlarge the whole page (+10%, +25%, +50%, +100%) so it can be read from
  // the drum, a few feet from the screen. Zooming the root element reflows
  // the layout like browser zoom, so nothing overflows on narrow screens.
  const ZOOM_LEVELS = [100, 110, 125, 150, 200];
  const zoomToggle = document.getElementById("zoomToggle");
  let zoomLevel = parseInt(localStorage.getItem('tablaZoom'), 10);
  if (!ZOOM_LEVELS.includes(zoomLevel)) zoomLevel = 100;

  function applyZoom(level){
    zoomLevel = level;
    localStorage.setItem('tablaZoom', level);
    document.documentElement.style.zoom = level === 100 ? "" : String(level / 100);
    zoomToggle.textContent = `${level}%`;
    const next = ZOOM_LEVELS[(ZOOM_LEVELS.indexOf(level) + 1) % ZOOM_LEVELS.length];
    zoomToggle.title = `Page size ${level}% — click for ${next}%`;
  }

  zoomToggle.addEventListener('click', ()=> {
    applyZoom(ZOOM_LEVELS[(ZOOM_LEVELS.indexOf(zoomLevel) + 1) % ZOOM_LEVELS.length]);
  });
  applyZoom(zoomLevel);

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
    beatTable = beatInfoTable(TAALS[key]);
    stopPlayback(true);
    buildBeatStrip();
    updateLoopSelects();
    updateStatsIdle();
  }

  // ---------- Build beat strip ----------
  function buildBeatStrip(){
    const taal = TAALS[currentTaalKey];
    taalTitle.textContent = `Beat Cycle — ${taal.name}`;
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
    const taal = TAALS[currentTaalKey];
    beatCountEl.textContent = `— / ${totalBeats(taal)}`;
    vibhagCountEl.textContent = `— / ${taal.vibhags.length}`;
    bigBol.innerHTML = "&nbsp;";
    elapsedEl.textContent = "00:00:00";
    beatCircleEls.forEach(el=> el.classList.remove("current"));
  }

  function updateLoopSelects(){
    const taal = TAALS[currentTaalKey];
    const totalBeats = beatTable.length;
    loopStartSel.innerHTML = "";
    loopEndSel.innerHTML = "";
    for (let i=0;i<totalBeats;i++){
      const optStart = document.createElement("option");
      optStart.value = i;
      optStart.textContent = `Beat ${i+1}`;
      loopStartSel.appendChild(optStart);

      const optEnd = document.createElement("option");
      optEnd.value = i;
      optEnd.textContent = `Beat ${i+1}`;
      loopEndSel.appendChild(optEnd);
    }
    loopEnd = totalBeats - 1;
    loopEndSel.value = loopEnd;
  }

  // ---------- Audio ----------
  function ensureAudio(){
    if (!audioCtx){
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

  function playBol(bol, accent, time){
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
    playBtn.disabled = true;
    playBtn.textContent = "Loading...";
    const promises = uniqueBols.map(async bol => {
      try {
        const response = await fetch(`audio/${bol}.mp3`);
        const arrayBuffer = await response.arrayBuffer();
        audioBuffers[bol] = await audioCtx.decodeAudioData(arrayBuffer);
      } catch (e) { console.error(`Could not load audio for bol: ${bol}`, e); }
    });
    await Promise.all(promises);
    isLoading = false;
    playBtn.disabled = false;
    playBtn.textContent = "Start";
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
  function secondsPerBeat(){ return 60.0 / bpm; }

  function scheduleNote(beatNumber, time){
    if (loopMode && (beatNumber < loopStart || beatNumber > loopEnd)) return;
    beatQueue.push({ beatNumber, time });
    const accent = beatTable[beatNumber].accent;
    const bol = TAALS[currentTaalKey].bols[beatNumber];
    if (USE_AUDIO_SAMPLES){
      playSample(bol, time, accent);
    } else if (soundStyle === "click"){
      playClick(accent, time);
    } else if (soundStyle === "manjira"){
      playManjira(accent, time);
    } else {
      playBol(bol, accent, time);
    }
    const lastBeat = loopMode ? loopEnd : beatTable.length - 1;
    if (beatNumber === lastBeat) cycleEndCue(time);
  }

  function advanceBeat(){
    nextNoteTime += secondsPerBeat();
    if (loopMode){
      currentBeatNumber++;
      if (currentBeatNumber > loopEnd) currentBeatNumber = loopStart;
    } else {
      currentBeatNumber = (currentBeatNumber + 1) % beatTable.length;
    }
  }

  function scheduler(){
    while (nextNoteTime < audioCtx.currentTime + SCHEDULE_AHEAD){
      scheduleNote(currentBeatNumber, nextNoteTime);
      advanceBeat();
    }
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
      renderBeat(latest.beatNumber);
    }
    const elapsed = elapsedAccum + (now - playbackStartCtxTime);
    elapsedEl.textContent = formatTime(elapsed);

    if (sessionTimerMode){
      const sessionElapsed = elapsed - sessionTimerStart;
      const sessionRemaining = Math.max(0, sessionTimerDuration * 60 - sessionElapsed);
      timerDisplay.textContent = formatTime(sessionRemaining);
      if (sessionRemaining <= 0){
        stopPlayback(false);
        alert("Practice session complete!");
      }
    }

    if (tempoRampMode){
      const cycleElapsed = Math.floor(Math.max(0, now - rampOriginCtxTime) / (secondsPerBeat() * beatTable.length));
      if (cycleElapsed > tempoRampCounter){
        tempoRampCounter = cycleElapsed;
        if (tempoRampCounter % tempoRampInterval === 0 && tempoRampCounter > 0){
          setBpm(bpm + tempoRampAmount);
        }
      }
    }

    rafID = requestAnimationFrame(uiLoop);
  }

  function renderBeat(beatNumber){
    const taal = TAALS[currentTaalKey];
    beatCircleEls.forEach((el,i)=> el.classList.toggle("current", i===beatNumber));
    const info = beatTable[beatNumber];
    beatCountEl.textContent = `${beatNumber+1} / ${beatTable.length}`;
    vibhagCountEl.textContent = `${info.vibhagIndex+1} / ${taal.vibhags.length}`;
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
  // sam, instead of having to strike the instant they press Start. In loop
  // mode the lead-in is the end of the loop, since that precedes its start.
  const LEAD_IN_FROM_END = 3; // start on beat (cycle length - 3)
  function leadInStartBeat(){
    if (loopMode) return Math.max(loopStart, loopEnd - LEAD_IN_FROM_END);
    return Math.max(0, beatTable.length - 1 - LEAD_IN_FROM_END);
  }

  function startPlayback(){
    ensureAudio();
    if (isLoading) return;
    audioCtx.resume();
    isPlaying = true;
    currentBeatNumber = leadInStartBeat();
    beatQueue = [];
    nextNoteTime = audioCtx.currentTime + 0.06;
    playbackStartCtxTime = audioCtx.currentTime;
    // Count tempo-ramp cycles from the first sam, not from the lead-in.
    const firstCycleBeat = loopMode ? loopStart : 0;
    const leadInBeats = currentBeatNumber === firstCycleBeat ? 0
      : (loopMode ? loopEnd : beatTable.length - 1) - currentBeatNumber + 1;
    rampOriginCtxTime = nextNoteTime + leadInBeats * secondsPerBeat();
    elapsedAccum = 0;
    tempoRampCounter = 0;
    if (sessionTimerMode) sessionTimerStart = 0;
    playBtn.textContent = "Stop";
    playBtn.classList.add("playing");
    scheduler();
    renderBeat(currentBeatNumber);
    rafID = requestAnimationFrame(uiLoop);
    if (tapAlongMode) {
      startMicDetection();
    }
  }

  function stopPlayback(silent){
    isPlaying = false;
    if (timerID) clearTimeout(timerID);
    if (rafID) cancelAnimationFrame(rafID);
    beatQueue = [];
    playBtn.textContent = "Start";
    playBtn.classList.remove("playing");
    stopMicDetection();
    if (!silent) { updateStatsIdle(); }
  }

  playBtn.addEventListener("click", ()=>{
    if (isPlaying) stopPlayback(false);
    else startPlayback();
  });

  document.addEventListener("keydown", (e)=>{
    if (e.code === "Space" && e.target === document.body){
      e.preventDefault();
      playBtn.click();
    }
  });

  // ---------- Tap-along mode ----------
  function detectTapSync(){
    const now = performance.now();
    tapTimings.push(now);
    tapTimings = tapTimings.filter(t => now - t < 3000);

    const feedbackEl = document.getElementById("tapIndicator");
    if (feedbackEl) {
      feedbackEl.classList.add("tap-flash");
      setTimeout(() => feedbackEl?.classList.remove("tap-flash"), 200);
    }

    if (tapTimings.length < 2){
      tapFeedback.textContent = "Tap again to sync...";
      tapFeedback.className = "tap-feedback";
      tapFeedback.style.display = "block";
      return;
    }

    const intervals = [];
    for (let i=1;i<tapTimings.length;i++){
      intervals.push(tapTimings[i] - tapTimings[i-1]);
    }
    const avgTapInterval = intervals.reduce((a,b)=>a+b,0) / intervals.length;
    const expectedInterval = secondsPerBeat() * 1000;
    const diffMs = Math.abs(avgTapInterval - expectedInterval);
    const accuracy = Math.max(0, 100 - (diffMs / expectedInterval) * 100);

    tapStats.totalTaps++;
    tapStats.accuracyScores.push(accuracy);
    tapStats.avgAccuracy = tapStats.accuracyScores.reduce((a,b)=>a+b,0) / tapStats.accuracyScores.length;
    tapStats.bestAccuracy = Math.max(tapStats.bestAccuracy, accuracy);
    tapStats.worstAccuracy = tapStats.accuracyScores.length === 1 ? accuracy : Math.min(...tapStats.accuracyScores);

    if (diffMs < TAP_SYNC_TOLERANCE_MS){
      tapFeedback.textContent = `✓ In sync! (${accuracy.toFixed(0)}%)`;
      tapFeedback.className = "tap-feedback good";
    } else if (diffMs < TAP_SYNC_TOLERANCE_MS * 2){
      tapFeedback.textContent = `${diffMs < expectedInterval ? "→ Speed up" : "← Slow down"} (${accuracy.toFixed(0)}%)`;
      tapFeedback.className = "tap-feedback";
    } else {
      tapFeedback.textContent = `${diffMs < expectedInterval ? "→ Speed up more" : "← Slow down more"} (${accuracy.toFixed(0)}%)`;
      tapFeedback.className = "tap-feedback bad";
    }
    tapFeedback.style.display = "block";
    updateTapStats();
  }

  function updateTapStats(){
    const statsEl = document.getElementById("tapStats");
    if (statsEl && tapStats.totalTaps > 0){
      statsEl.innerHTML = `
        <div style="font-size:.75rem;color:var(--text-dim);">
          Taps: ${tapStats.totalTaps} | Avg: ${tapStats.avgAccuracy.toFixed(0)}% | Best: ${tapStats.bestAccuracy.toFixed(0)}% | Worst: ${tapStats.worstAccuracy.toFixed(0)}%
        </div>
      `;
    }
  }

  document.addEventListener("keydown", (e)=>{
    if (tapAlongMode && isPlaying && (e.code === "KeyT" || e.code === "Enter")){
      e.preventDefault();
      detectTapSync();
    }
  });

  // Test: Mouse click to manually trigger tap feedback (for testing)
  document.addEventListener("click", (e)=>{
    if (tapAlongMode && isPlaying && e.target.id !== "playBtn"){
      detectTableaTap();
    }
  });

  // Microphone-based tabla beat detection using ScriptProcessorNode
  async function startMicDetection(){
    if (!window.isSecureContext) {
      const msg = "Microphone input requires a secure context (HTTPS).";
      console.error(msg);
      tapFeedback.textContent = msg;
      tapFeedback.className = "tap-feedback bad";
      tapFeedback.style.display = "block";
      return;
    }

    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        console.error("getUserMedia not supported");
        tapFeedback.textContent = "Your browser does not support microphone access.";
        tapFeedback.className = "tap-feedback bad";
        tapFeedback.style.display = "block";
        return;
      }

      // Request both audio and video (video won't be displayed, but this helps with permissions)
      micStream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: false
      });
      console.log("Microphone stream acquired");

      // Use the existing metronome AudioContext
      ensureAudio();
      console.log("Using existing AudioContext:", audioCtx.constructor.name);
      console.log("AudioContext state:", audioCtx.state);

      // Resume the audio context if it's suspended
      if (audioCtx.state === 'suspended') {
        console.log("AudioContext suspended, resuming...");
        await audioCtx.resume();
        console.log("AudioContext resumed, state:", audioCtx.state);
      }

      const source = audioCtx.createMediaStreamSource(micStream);
      console.log("MediaStream source created successfully");

      audioAnalyser = audioCtx.createAnalyser();
      audioAnalyser.fftSize = 512;
      source.connect(audioAnalyser);
      console.log("Microphone pipeline connected successfully");

      function detectTableaHits(){
        if (!tapAlongMode || !isPlaying) return;

        let rms = 0;
        // Ensure audioAnalyser is still valid
        if (audioAnalyser && micStream?.active) {
            const timeDomain = new Uint8Array(audioAnalyser.fftSize);
            audioAnalyser.getByteTimeDomainData(timeDomain);
            for (let i = 0; i < timeDomain.length; i++){
                const normalized = (timeDomain[i] - 128) / 128;
                rms += normalized * normalized;
            }
            rms = Math.sqrt(rms / timeDomain.length);
        } else {
            // Stop the loop if the stream is gone
            stopMicDetection();
            return;
        }

        const now = performance.now();
        if (rms > MIC_PEAK_THRESHOLD && now - lastDetectedPeakTime > MIC_PEAK_DEBOUNCE_MS){
          detectTableaTap();
          lastDetectedPeakTime = now;
        }
        requestAnimationFrame(detectTableaHits);
      }
      detectTableaHits();
      console.log("Microphone listening started");
    } catch (err) {
      console.error("Mic error:", err.name, err.message);
      let message = "Microphone access denied or not supported.";
      if (err.name === 'NotAllowedError') {
        message = "Microphone permission was denied. Please allow it in your browser settings.";
      } else if (err.name === 'NotFoundError') {
        message = "No microphone was found on your device.";
      } else if (err.name === 'NotReadableError') {
        message = "A hardware error occurred. Please try again or restart your browser.";
      } else if (err.name === 'SecurityError') {
        message = "Microphone access is blocked by your browser's security settings.";
      }
      tapFeedback.textContent = message;
      tapFeedback.className = "tap-feedback bad";
      tapFeedback.style.display = "block";
    }
  }

  function detectTableaTap(){
    // Use the AudioContext's clock for an accurate comparison with note schedule times.
    // performance.now() and audioCtx.currentTime have different origins and are not comparable.
    const now = audioCtx.currentTime;
    const expectedInterval = secondsPerBeat() * 1000;
    const timeSincePlaybackStart = now - playbackStartCtxTime;
    const beatDurationSec = secondsPerBeat();
    
    // Find the closest beat time to the current tap time
    const offsetFromBeat = timeSincePlaybackStart % beatDurationSec;
    const timingOffset = offsetFromBeat > beatDurationSec / 2 ? offsetFromBeat - beatDurationSec : offsetFromBeat;
    const accuracy = Math.max(0, 100 - (Math.abs(timingOffset) / beatDurationSec) * 100);

    tapStats.totalTaps++;
    tapStats.accuracyScores.push(accuracy);
    tapStats.avgAccuracy = tapStats.accuracyScores.reduce((a,b)=>a+b,0) / tapStats.accuracyScores.length;
    tapStats.bestAccuracy = Math.max(tapStats.bestAccuracy, accuracy);
    tapStats.worstAccuracy = Math.min(...tapStats.accuracyScores);

    const feedbackEl = document.getElementById("tapIndicator");
    if (feedbackEl) {
      feedbackEl.classList.add("tap-flash");
      setTimeout(() => feedbackEl?.classList.remove("tap-flash"), 150);
    }

    if (Math.abs(timingOffset) < TAP_SYNC_TOLERANCE_MS){
      tapFeedback.textContent = `✓ Perfect! (${accuracy.toFixed(0)}%)`;
      tapFeedback.className = "tap-feedback good";
    } else if (timingOffset > 0){
      tapFeedback.textContent = `→ Late by ${(timingOffset * 1000).toFixed(0)}ms (${accuracy.toFixed(0)}%)`;
      tapFeedback.className = "tap-feedback";
    } else {
      tapFeedback.textContent = `← Ahead by ${Math.abs(timingOffset * 1000).toFixed(0)}ms (${accuracy.toFixed(0)}%)`;
      tapFeedback.className = "tap-feedback";
    }
    tapFeedback.style.display = "block";
    updateTapStats();
  }

  function stopMicDetection(){
    if (micStream){
      micStream.getTracks().forEach(t => t.stop());
      micStream = null;
      audioAnalyser = null;
    }
  }

  // ---------- Practice features setup ----------
  tapAlongCb.addEventListener("change", (e)=> {
    tapAlongMode = e.target.checked;
    tapFeedback.style.display = tapAlongMode && isPlaying ? "block" : "none";
    tapTimings = [];
    tapStats = { totalTaps: 0, accuracyScores: [], avgAccuracy: 0, bestAccuracy: 100, worstAccuracy: 0 };
    const statsEl = document.getElementById("tapStats");
    if (statsEl) statsEl.innerHTML = "";
    if (tapAlongMode && isPlaying){
      startMicDetection();
    } else {
      stopMicDetection();
    }
  });

  loopModeCb.addEventListener("change", (e)=> {
    loopMode = e.target.checked;
    loopControls.style.display = loopMode ? "flex" : "none";
  });

  loopStartSel.addEventListener("change", (e)=> {
    loopStart = parseInt(e.target.value, 10);
    loopEnd = Math.max(loopStart, loopEnd);
    loopEndSel.value = loopEnd;
  });

  loopEndSel.addEventListener("change", (e)=> {
    loopEnd = parseInt(e.target.value, 10);
    loopStart = Math.min(loopStart, loopEnd);
    loopStartSel.value = loopStart;
  });

  tempoRampCb.addEventListener("change", (e)=> {
    tempoRampMode = e.target.checked;
    tempoRampControls.style.display = tempoRampMode ? "flex" : "none";
  });

  rampAmount.addEventListener("change", (e)=> {
    tempoRampAmount = Math.max(1, parseInt(e.target.value, 10));
  });

  rampInterval.addEventListener("change", (e)=> {
    tempoRampInterval = Math.max(1, parseInt(e.target.value, 10));
  });

  sessionTimerCb.addEventListener("change", (e)=> {
    sessionTimerMode = e.target.checked;
    sessionTimerControls.style.display = sessionTimerMode ? "flex" : "none";
  });

  timerDuration.addEventListener("change", (e)=> {
    sessionTimerDuration = Math.max(1, parseInt(e.target.value, 10));
  });

  // ---------- Tempo controls ----------
  function setBpm(v){
    bpm = Math.min(300, Math.max(20, Math.round(v)));
    bpmSlider.value = bpm;
    localStorage.setItem('tablaBpm', bpm);
    bpmLabel.textContent = `${bpm} BPM`;
    updatePresetButtons();
  }

  function updatePresetButtons(){
    document.querySelectorAll('.preset-btn').forEach(btn => {
      btn.classList.toggle('active', Math.abs(bpm - btn.dataset.bpm) < 0.1);
    });
  }
  bpmSlider.addEventListener("input", e=> setBpm(e.target.value));
  bpmDown.addEventListener("click", ()=> setBpm(bpm-1));
  bpmUp.addEventListener("click", ()=> setBpm(bpm+1));
  bpmDown5.addEventListener("click", ()=> setBpm(bpm-5));
  bpmUp5.addEventListener("click", ()=> setBpm(bpm+5));
  bpmHalf.addEventListener("click", ()=> setBpm(bpm/2));
  bpmDouble.addEventListener("click", ()=> setBpm(bpm*2));
  document.querySelectorAll('.preset-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const presetBpm = parseInt(btn.dataset.bpm, 10);
      setBpm(presetBpm);
    });
  });

  // ---------- Volume ----------
  function setVolume(v){
    volume = Math.min(100, Math.max(0, v)) / 100;
    volSlider.value = v;
    localStorage.setItem('tablaVol', volume);
    applyGain();
  }

  // Mute silences output without touching the saved volume level, so
  // unmuting restores exactly what was there. Adjusting volume unmutes.
  function setMuted(m){
    muted = m;
    localStorage.setItem('tablaMuted', muted);
    muteBtn.textContent = muted ? "🔇" : "🔊";
    muteBtn.classList.toggle("muted", muted);
    muteBtn.setAttribute("aria-pressed", muted);
    muteBtn.title = muted ? "Unmute (M)" : "Mute (M)";
    applyGain();
  }

  function applyGain(){
    volLabel.textContent = muted ? "Muted" : `${Math.round(volume*100)}%`;
    if (masterGain) masterGain.gain.value = muted ? 0 : volume;
  }

  function adjustVolume(v){
    if (muted) setMuted(false);
    setVolume(v);
  }
  volSlider.addEventListener("input", e=> adjustVolume(e.target.value));
  volDown.addEventListener("click", ()=> adjustVolume(parseInt(volSlider.value,10)-5));
  volUp.addEventListener("click", ()=> adjustVolume(parseInt(volSlider.value,10)+5));
  muteBtn.addEventListener("click", ()=> setMuted(!muted));
  document.addEventListener("keydown", (e)=>{
    if (e.code === "KeyM" && !e.ctrlKey && !e.metaKey && !e.altKey &&
        !["INPUT","SELECT","TEXTAREA"].includes(e.target.tagName)){
      setMuted(!muted);
    }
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
  updateLoopSelects();
  updateStatsIdle();
  setBpm(bpm);
  setVolume(volume*100);
  setMuted(muted);

  ensureAudio();
  showBuildInfo();
})();
