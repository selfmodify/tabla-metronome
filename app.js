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
  const SCHEDULE_AHEAD = 0.12;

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
    beatQueue.push({ beatNumber, time, k: nextKaydaBeat(beatNumber, time) });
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
    if (beatNumber === beatTable.length - 1) cycleEndCue(time);
  }

  function advanceBeat(){
    nextNoteTime += secondsPerBeat();
    currentBeatNumber = (currentBeatNumber + 1) % beatTable.length;
  }

  function scheduler(){
    // Once the kayda's final beat is scheduled, nothing more plays.
    while (kEndTime === null && nextNoteTime < audioCtx.currentTime + SCHEDULE_AHEAD){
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
      renderKaydaBeat(latest.k);
    }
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
  // sam, instead of having to strike the instant they press Start.
  const LEAD_IN_FROM_END = 3; // start on beat (cycle length - 3)
  function leadInStartBeat(){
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
    elapsedAccum = 0;
    resetKaydaRun();
    playBtn.textContent = "Stop";
    playBtn.classList.add("playing");
    renderBeat(currentBeatNumber); // before scheduler() advances past the first beat
    scheduler();
    rafID = requestAnimationFrame(uiLoop);
  }

  function stopPlayback(silent){
    isPlaying = false;
    if (timerID) clearTimeout(timerID);
    if (rafID) cancelAnimationFrame(rafID);
    beatQueue = [];
    playBtn.textContent = "Start";
    playBtn.classList.remove("playing");
    if (!silent) { updateStatsIdle(); }
    kaydaStopped();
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
    title: document.getElementById("kaydaTitle"),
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

  function cycleLen(){ return beatTable.length; }
  function gridRowLen(){
    const n = cycleLen();
    return n <= 8 ? n : (n % 2 === 0 ? n / 2 : n);
  }

  function shortName(sec){
    const m = sec.name.match(/^Variation (\d+)/);
    if (m) return "V" + m[1];
    return sec.name.replace(/ Tihai$/, "");
  }

  function buildPlan(){
    const secs = kayda.sections;
    const theme = Math.max(0, secs.findIndex(s => s.type === "theme"));
    const variations = secs.map((s, i) => i)
      .filter(i => i !== theme && (secs[i].type === "variation" || secs[i].type === "other"));
    const ending = secs.findIndex(s => s.type === "tihai");
    const themeName = secs[theme].name;
    const plan = [
      { sec: theme, label: `${themeName} · 1 of 2` },
      { sec: theme, label: `${themeName} · 2 of 2` }
    ];
    variations.forEach(v => {
      plan.push({ sec: v, label: secs[v].name });
      plan.push({ sec: theme, label: `${themeName} (after ${shortName(secs[v])})` });
    });
    if (ending >= 0) plan.push({ sec: ending, label: secs[ending].name });
    return plan;
  }

  // Where a jump to section `sec` lands: its place in the practice order, or
  // (for extra sections such as a second tihai) a one-off plan that plays it
  // and stops. The theme jumps back to the very start.
  function jumpTarget(sec){
    const plan = buildPlan();
    const step = plan.findIndex(p => p.sec === sec);
    if (step >= 0) return { plan, step };
    return { plan: [{ sec, label: kayda.sections[sec].name }], step: 0 };
  }

  function nextKaydaBeat(beatNumber, time){
    if (!kayda || !kPlan.length) return null;
    if (beatNumber === 0){
      if (kPending){ kPlan = kPending.plan; kPos = { step: kPending.step, beat: 0 }; kPending = null; }
      kStarted = true;
    }
    if (!kStarted || kPos.step >= kPlan.length) return null;
    const step = kPlan[kPos.step];
    const k = { step: kPos.step, sec: step.sec, beat: kPos.beat, plan: kPlan };
    kPos.beat++;
    if (kPos.beat >= kayda.sections[step.sec].beats.length){
      kPos = { step: kPos.step + 1, beat: 0 };
      if (kPos.step >= kPlan.length) kEndTime = time + secondsPerBeat() * 0.9;
    }
    return k;
  }

  function resetKaydaRun(){
    kStarted = false;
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
    if (kPending){ kPlan = kPending.plan; kPos = { step: kPending.step, beat: 0 }; kPending = null; }
    else if (kShown){ kPlan = kShown.plan; kPos = { step: kShown.step, beat: 0 }; }
    else kPos = { step: kPos.step, beat: 0 };
    kShown = null;
    renderKaydaIdle();
  }

  function finishKayda(){
    stopPlayback(false);
    kPlan = buildPlan();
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
    const key = `${sec}|${currentTaalKey}`;
    if (key === kGridKey) return;
    kGridKey = key;
    const beats = kayda.sections[sec].beats;
    const n = cycleLen();
    const rowLen = gridRowLen();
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
      cell.innerHTML = (mark ? `<span class="mark">${mark}</span>` : "") + bolHtml(group);
      kEls.grid.appendChild(cell);
      return cell;
    });
  }

  function renderKaydaNav(k){
    const activeSec = k ? k.sec : (kPlan[kPos.step] || {}).sec;
    const pendingSec = kPending ? kPending.plan[kPending.step].sec : null;
    kEls.nav.innerHTML = "";
    const restart = document.createElement("button");
    restart.type = "button";
    restart.className = "kayda-chip restart";
    restart.textContent = "⟲ Restart";
    restart.title = "Back to the start (theme twice)";
    restart.addEventListener("click", ()=>{ restart.blur(); requestJump({ plan: buildPlan(), step: 0 }); });
    kEls.nav.appendChild(restart);
    kayda.sections.forEach((s, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "kayda-chip";
      b.textContent = shortName(s);
      b.title = `${s.name} — ${s.beats.length} beats`;
      if (i === activeSec && !kFinished) b.classList.add("active");
      if (i === pendingSec) b.classList.add("pending");
      b.addEventListener("click", ()=>{ b.blur(); requestJump(jumpTarget(i)); });
      kEls.nav.appendChild(b);
    });
  }

  function renderKaydaStatus(k){
    const nextOf = (plan, step) => (plan[step + 1] ? plan[step + 1].label : "end");
    let html;
    if (kPending && isPlaying){
      const now = k ? k.plan[k.step].label : "Lead-in";
      html = `<b>${now}</b> <span class="dim">· switching to</span> <b>${kPending.plan[kPending.step].label}</b> <span class="dim">at the next sam</span>`;
    } else if (k){
      html = `<b>${k.plan[k.step].label}</b> <span class="dim">· next: ${nextOf(k.plan, k.step)}</span>`;
    } else if (isPlaying){
      html = `<span class="dim">Lead-in —</span> <b>${kPlan[kPos.step].label}</b> <span class="dim">starts on sam</span>`;
    } else if (kFinished){
      html = `<span class="dim">Finished. Press Start to play it again from the theme.</span>`;
    } else {
      const step = kPlan[kPos.step];
      html = `<span class="dim">Ready:</span> <b>${step ? step.label : ""}</b> <span class="dim">· press Start (Space)</span>`;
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
    const changed = !k || !kShown || k.step !== prevStep || k.plan !== kShown.plan;
    kShown = k;
    if (changed){
      renderKaydaStatus(k);
      renderKaydaNav(k);
    }
  }

  function renderKaydaIdle(){
    if (!kayda) return;
    kGridKey = "";
    const step = kPlan[kPos.step] || kPlan[0];
    if (step) buildKaydaGrid(step.sec);
    kCells.forEach(c => c.classList.remove("current", "played"));
    renderKaydaStatus(null);
    renderKaydaNav(null);
  }

  function showKaydaView(view){
    kEls.empty.hidden = view !== "empty";
    kEls.loaded.hidden = view !== "loaded";
    kEls.editor.hidden = view !== "editor";
  }

  function setKaydaMsg(text, isError){
    kEls.msg.textContent = text || "";
    kEls.msg.classList.toggle("error", !!isError);
  }

  // ---------- Loading ----------
  function applyKayda(k, setTempo){
    if (isPlaying) stopPlayback(false);
    kayda = k;
    localStorage.setItem("tablaKayda", JSON.stringify(k));
    if (k.taalKey && TAALS[k.taalKey] && k.taalKey !== currentTaalKey) selectTaal(k.taalKey);
    if (setTempo && k.tempo) setBpm((k.tempo.min + k.tempo.max) / 2);
    kPlan = buildPlan();
    kPos = { step: 0, beat: 0 };
    kPending = null;
    kFinished = false;
    kEls.title.textContent = k.title;
    const taalName = k.taalKey && TAALS[k.taalKey] ? TAALS[k.taalKey].name : "Taal not set";
    const tempo = k.tempo ? ` · ${k.tempo.min === k.tempo.max ? k.tempo.min : `${k.tempo.min}–${k.tempo.max}`} BPM` : "";
    const nVar = k.sections.filter(s => s.type === "variation" || s.type === "other").length;
    kEls.sub.textContent = `${taalName}${tempo} · ${nVar} variation${nVar === 1 ? "" : "s"}`;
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
      showKaydaView("empty");
      setKaydaMsg(`"${file.name}" isn't a PDF.`, true);
      return;
    }
    showKaydaView("empty");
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
    else applyKayda(k, true);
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
    applyKayda(k, kEditorIsNew);
  });
  kEls.edCancel.addEventListener("click", ()=>{
    if (kayda){ showKaydaView("loaded"); renderKaydaIdle(); }
    else showKaydaView("empty");
  });
  kEls.edit.addEventListener("click", ()=> openKaydaEditor(kayda, false));
  kEls.typeIn.addEventListener("click", ()=>{
    setKaydaMsg("");
    openKaydaEditor({ title: "", taalKey: currentTaalKey, tempo: null, sections: [] }, true);
  });
  kEls.close.addEventListener("click", ()=>{
    if (isPlaying) stopPlayback(false);
    kayda = null;
    kPlan = [];
    kPending = null;
    kGridKey = "";
    localStorage.removeItem("tablaKayda");
    setKaydaMsg("");
    showKaydaView("empty");
  });
  kEls.file.addEventListener("change", ()=>{
    loadKaydaFile(kEls.file.files[0]);
    kEls.file.value = ""; // allow choosing the same file again
  });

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
    try {
      const saved = JSON.parse(localStorage.getItem("tablaKayda") || "null");
      if (saved && Array.isArray(saved.sections) && saved.sections.length){
        applyKayda(saved, false);
        return;
      }
    } catch (e) { /* corrupt entry: ignore */ }
    showKaydaView("empty");
  }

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
