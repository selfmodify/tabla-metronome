// Kayda parser: turns the text of a kayda PDF into
//   { title, taalKey, tempo: {min, max} | null, sections: [{ name, type, beats }] }
// where each entry of `beats` is the bol group played on one beat, e.g.
// "DhaSGheGhe". Bold text in the PDF (used to mark landing points) is kept
// as **markup** inside the group: "**DhaS**GheGhe".
//
// Works in the browser (window.KaydaParser) and in Node (globalThis), so it
// can be tested without a page. PDF text comes from pdf.js; everything after
// extractItems() is plain data and doesn't depend on pdf.js.
(function (root) {
  "use strict";

  // ---------- Bol recognition ----------
  // A word counts as bols if it splits entirely into known tabla syllables
  // ("DhageTitkit" -> dha ge tit kit). This is what separates bol rows from
  // titles, footers and remarks without relying on one publisher's layout.
  // "S" is the rest/avagraha written inside groups ("DhaSGheGhe").
  const SYLLABLES = [
    "dha", "dhi", "dhin", "dhit", "dhet", "dhe", "dhu", "dhum", "dhun", "dhir",
    "gha", "ghe", "ghen", "ghi", "ga", "ge", "gi", "gu", "gin", "gan", "gat", "gad", "gen",
    "ka", "ke", "ki", "ku", "kat", "kit", "kin", "kr", "kra", "kre", "kri", "kran",
    "na", "ne", "ni", "nu", "nna", "n",
    "ta", "te", "ti", "tu", "tin", "tit", "tet", "tun", "tir", "tra", "tre", "tri", "trak", "tak",
    "tha", "the", "thi", "thun",
    "da", "de", "di", "du", "din", "dir",
    "ra", "re", "ri", "ran",
    // Lone consonants written inside groups: "NDhaSN", "SKaST", "KrdheTite".
    "s", "t"
  ];
  const SYLLABLE_SET = new Set(SYLLABLES);
  const MAX_SYL = Math.max(...SYLLABLES.map(s => s.length));

  function plainText(group) { return group.replace(/\*\*/g, ""); }

  function isBolWord(word) {
    const w = plainText(word).toLowerCase().replace(/[-'’.]/g, "");
    if (!w || !/^[a-z]+$/.test(w)) return false;
    // Dynamic programming: can w[0..i) be split into syllables?
    const ok = new Array(w.length + 1).fill(false);
    ok[0] = true;
    for (let i = 1; i <= w.length; i++) {
      for (let k = 1; k <= Math.min(MAX_SYL, i) && !ok[i]; k++) {
        if (ok[i - k] && SYLLABLE_SET.has(w.slice(i - k, i))) ok[i] = true;
      }
    }
    return ok[w.length];
  }

  // ---------- Strokes within a beat ----------
  // strokesOf(["DhaSGheGhe", ...]) gives, for each beat of a section,
  //   [{ text, at, sounds }]
  // `at` is the place within the beat (0 to 1) and `sounds` the basic bols to
  // play there (none for a rest), or null if the word can't be read as bols.
  //
  // Each syllable takes an equal share of the beat. If that doesn't fit the
  // section's count (4, 8... or 3, 6...), a syllable like "Dhin" may take two
  // shares ("NageDhin"), or a run like "Titkit" goes at double speed
  // ("DhageTitkit"). Dots settle it by hand: the parts between them get equal
  // time ("Dha.Ti.Te"). S and "-" are rests.

  // Syllables that are two strokes (or a stroke and its closing consonant).
  const TWO_STROKES = {
    tit: ["ti", "t"], tet: ["te", "t"], kit: ["ki", "t"], tir: ["ti", "r"], dir: ["di", "r"],
    dhir: ["dhi", "r"], dhit: ["dhi", "t"], dhet: ["dhe", "t"], tak: ["ta", "k"], trak: ["tra", "k"]
  };
  // Two strokes squeezed into one share.
  const FLAMS = { tra: ["ti", "ra"], tre: ["ti", "ra"], tri: ["ti", "ra"], kra: ["ka", "ra"],
    kre: ["ka", "ra"], kri: ["ka", "ra"], kran: ["ka", "na"] };
  const MAY_STRETCH = /^([a-z]+[aeiu][nm]|kat|gat|gad)$/;
  const QUICK = /^(ti|te|t|ta|r|ra|re|ri|ki|ka|k|tra|tre|tri)$/;

  // Split one word into syllables: as few lone consonants, then as few
  // pieces, as possible. A capital letter starts a syllable.
  function syllablesOf(word, useCapitals) {
    const w = word.toLowerCase().replace(/-/g, "s");
    const best = [{ cost: 0, list: [] }];
    for (let i = 1; i <= w.length; i++) {
      for (let k = 1; k <= Math.min(MAX_SYL, i); k++) {
        const syl = w.slice(i - k, i), from = best[i - k];
        if (!from || !SYLLABLE_SET.has(syl)) continue;
        if (useCapitals && /[A-Z]/.test(word.slice(i - k + 1, i))) continue;
        const cost = from.cost + (syl === "t" || syl === "n" ? 10 : 1);
        if (!best[i] || cost < best[i].cost) best[i] = { cost, list: from.list.concat(syl) };
      }
    }
    return best[w.length] ? best[w.length].list : null;
  }

  // One share of the beat per entry: { text, len, stretch, quick }.
  function sharesOf(word) {
    // "DhiN" and "TiN" are Dhin and Tin, not a stroke and a separate Na.
    const clean = word.replace(/['’]/g, "").replace(/–/g, "-").replace(/([Dd]hi|[Tt]i)N(?![aeiou])/g, "$1n");
    const mixed = /[a-z]/.test(clean);
    const syls = (mixed && syllablesOf(clean, true)) || syllablesOf(clean, false);
    if (!syls || !syls.length) return null;
    const shares = syls.flatMap(s => TWO_STROKES[s] || [s])
      .map(text => ({ text, len: 1, stretch: MAY_STRETCH.test(text), quick: false }));
    // Quick strokes come in runs: "Titkit", "Tirakita", "Tite".
    for (let i = 0; i < shares.length;) {
      let j = i;
      while (j < shares.length && QUICK.test(shares[j].text)) j++;
      if (j - i >= 2) for (let k = i; k < j; k++) shares[k].quick = true;
      i = Math.max(j, i + 1);
    }
    return shares;
  }

  const total = shares => shares.reduce((sum, s) => sum + s.len, 0);
  const isPowerOf2 = n => n >= 1 && Number.isInteger(Math.log2(n));

  // "Dhinagina", "Tinnakina": played in fours, after a long Dhin or Tin.
  const OPENS = /^(dhin|tin)$/;
  const isDhinagina = s => s.length >= 4 && /^(dhin?|tin?)$/.test(s[0].text) && /^n+a$/.test(s[1].text) && /^[gk]h?[aei]$/.test(s[2].text) && /^na$/.test(s[3].text);

  function fitShares(shares, inThrees) {
    const fits = list => isPowerOf2(total(list)) || (inThrees && total(list) % 3 === 0);
    if (fits(shares)) return shares;
    const stretched = shares.map(s => ({ ...s }));
    for (let i = stretched.length - 1; i >= 0; i--) {
      if (!stretched[i].stretch) continue;
      // In "NageDhinDhinagina" it is the first Dhin that is long.
      if (i && isDhinagina(stretched.slice(i)) && OPENS.test(stretched[i - 1].text)) continue;
      stretched[i].len = 2;
      if (fits(stretched)) return stretched;
    }
    for (const len of [0.5, 0.25]) {
      const sped = shares.map(s => s.quick ? { ...s, len } : s);
      if (fits(sped)) return sped;
    }
    return shares;
  }

  // The basic bols that make up a stroke, given its neighbours. `second`: it
  // follows the first stroke of a TiTa (or TiTe, TeTe).
  function soundsOf(text, prev, next, second) {
    if (text === "s") return [];
    if (text === "dha") return ["Dha"];
    // A closed dayan stroke with the open bayan: "dhiTe", "dhiRa".
    if (text === "dhe" || (text === "dhi" && /^(t|te|ti|ta|r|ra)$/.test(next || ""))) return ["Ge", "Ti"];
    if (/^dh/.test(text)) return ["Dhin"];
    if (/^g/.test(text)) return ["Ge"];
    if (/^k[ei]/.test(text) || text === "k") return ["Ki"];
    if (/^k/.test(text)) return ["Ka"];
    if (/^n/.test(text) || text === "da" || text === "ran") return ["Na"];
    if (/^r/.test(text)) return ["Ra"];
    // TiTa: three fingers, then the pointer on the same spot, as for Ra.
    if (second && (text === "ta" || text === "te")) return ["Ra"];
    if (text === "ta") return /^(ki|k)$/.test(prev || "") ? ["Ti"] : ["Ta"]; // TiRaKiTa ends with the three fingers
    if (text === "ti" && /^n/.test(next || "")) return ["Tin"]; // "TinaKena"
    if (text === "di" && /^r/.test(next || "")) return ["Ti"];
    // "TitKit" is another way to write TiReKiTe: its first small t is the Re.
    if (text === "t" && /^(ti|te)$/.test(prev || "") && /^k/.test(next || "")) return ["Ra"];
    if (/^(ti|te|t)$/.test(text)) return ["Ti"];
    if (/^th?u/.test(text)) return ["Tun"];
    return ["Tin"]; // tin, tha, din...
  }

  function strokesOf(beats) {
    const words = beats.map(group => {
      const parts = plainText(group).split(".").filter(Boolean).map(sharesOf);
      return parts.length && parts.every(Boolean) ? parts : null;
    });
    // Does the section count in threes? Only beats that read one way vote.
    let threes = 0, twos = 0;
    for (const parts of words) {
      if (!parts || parts.length > 1) continue;
      const n = total(parts[0]);
      if (n > 1 && isPowerOf2(n)) twos++;
      else if (n % 3 === 0 && fitShares(parts[0], false) === parts[0]) threes++;
    }
    const inThrees = threes > twos;
    // The strokes just before, also on the beat before: a TiTa may be split
    // over two beats ("DhaTi TaDha").
    let last = [], opened = false; // opened: the last one is the first of a TiTa
    return words.map((parts, w) => parts ? parts.flatMap((part, p) => {
      const after = parts[p + 1] || (words[w + 1] || [])[0]; // what follows, perhaps on the next beat
      const shares = fitShares(part, inThrees && !(after && OPENS.test(part[part.length - 1].text) && isDhinagina(after)));
      const unit = 1 / parts.length / total(shares);
      let at = p / parts.length;
      return shares.flatMap((s, i) => {
        const start = at;
        at += s.len * unit;
        const flam = FLAMS[s.text];
        if (flam) { last = []; opened = false; }
        if (flam) return flam.map((text, f) => ({ text: f ? "" : s.text, at: start + f * s.len * unit / 2,
          sounds: soundsOf(text) }));
        const sounds = soundsOf(s.text, i ? shares[i - 1].text : undefined,
          i + 1 < shares.length ? shares[i + 1].text : s.text === "t" && after ? after[0].text : undefined, opened);
        const ends = /^k/.test(last[1] || "") && /^(r|t$)/.test(last[0] || ""); // the Te of TiReKiTe
        opened = /^(ti|te)$/.test(s.text) && sounds[0] === "Ti" && !ends;
        last = [last[1], s.text];
        return [{ text: s.text, at: start, sounds }];
      });
    }) : (last = [], opened = false, null));
  }

  // ---------- Headings, taal and tempo ----------
  const SECTION_PATTERNS = [
    { type: "tihai", re: /\bchak+a?r+a?dar\b|\bchakradar\b/i, name: () => "Chakardar Tihai" },
    { type: "tihai", re: /\bti(h|y)a?(i|yi)\b/i, name: () => "Tihai" },
    { type: "variation", re: /\b(variation|palta|palata|paltaa|prastar|vistar)\s*(no\.?\s*)?(\d+)\b/i,
      name: m => `Variation ${m[3]}` },
    // Only a bare heading ("Theme", "Main Qaida", "Kayda No. 1"); a title such
    // as "Qaida in Tintal" names the piece, not a section.
    { type: "theme", re: /^(main\s+)?(theme|mukh(da)?|kayda|kaida|qaida|qayda)(\s+no\.?\s*\d+)?$/i, name: () => "Theme" },
    // Independent pieces (a page of tukras): "Tukra 3a", "Tukda No. 2", or
    // the name they get here, "Tukra 3a · Punjab".
    { type: "piece", re: /^(tuk(a)?(r|d)a|paran|piece)\s*(no\.?\s*)?(\d+\s*[a-z]?)\b(.*)$/i,
      name: m => `Tukra ${m[5].replace(/\s+/g, "")}${m[6].trim() ? " " + m[6].trim() : ""}` },
    // A numbered heading with a note in brackets: "1. (Delhi Gharana)",
    // "3(a). (Punjab Gharana)". Named after the page's kind of piece later.
    { type: "piece", re: /^(\d+)\s*(?:\(([a-z])\))?\s*[.)]?\s*\(([^)]*)\)$/i,
      name: m => `${m[1]}${m[2] || ""} · ${m[3].replace(/\s*gharana\s*/i, " ").trim()}` }
  ];

  // Section heading: a short line naming a section ("Variation 3", "Tihai").
  // Long lines that merely mention one are remarks, not headings.
  function matchHeading(text) {
    const t = text.trim().replace(/[:\-–]+$/, "").trim();
    if (!t || t.split(/\s+/).length > 4) return null;
    for (const p of SECTION_PATTERNS) {
      const m = t.match(p.re);
      if (m) {
        let name = p.name(m);
        if (p.type === "tihai" && !/chak/i.test(name)) name = t.replace(/\s+/g, " ");
        return { type: p.type, name };
      }
    }
    return null;
  }

  function sectionType(name) {
    const h = matchHeading(name);
    return h ? h.type : "other";
  }

  const TAAL_PATTERNS = [
    ["teentaal", /\b(teen|tin|tri)\s*-?\s*taa?la?\b|\b(teen|tin|tri)taa?la?\b/i],
    ["ektaal", /\bek\s*-?\s*taa?la?\b/i],
    ["jhaptaal", /\bjhap\s*-?\s*taa?la?\b/i],
    ["rupak", /\broo?pa?k\b/i],
    ["dadra", /\bdadra\b/i],
    ["kehrawa", /\bke(h)?a?r(a)?wa\b/i],
    ["bhajani", /\bbhajani\b/i]
  ];

  function detectTaal(text) {
    for (const [key, re] of TAAL_PATTERNS) if (re.test(text)) return key;
    return null;
  }

  function detectTempo(text) {
    let m = text.match(/(\d{2,3})\s*[-–to]+\s*(\d{2,3})\s*bpm/i);
    if (m) {
      const a = +m[1], b = +m[2];
      return { min: Math.min(a, b), max: Math.max(a, b) };
    }
    m = text.match(/tempo\s*:?\s*(\d{2,3})/i) || text.match(/(\d{2,3})\s*bpm/i);
    return m ? { min: +m[1], max: +m[1] } : null;
  }

  // ---------- PDF text extraction (pdf.js) ----------
  // Returns positioned text items: { str, x, y, w, size, bold, page }.
  async function extractItems(pdfDoc) {
    const items = [];
    for (let p = 1; p <= pdfDoc.numPages; p++) {
      const page = await pdfDoc.getPage(p);
      const tc = await page.getTextContent();
      // Font names (which reveal "-Bold") are only resolved once the page's
      // operators have been loaded.
      await page.getOperatorList();
      const boldFont = {};
      for (const it of tc.items) {
        if (!it.fontName || it.fontName in boldFont) continue;
        let name = "";
        try { name = page.commonObjs.get(it.fontName).name || ""; } catch (e) { /* unknown font */ }
        boldFont[it.fontName] = /bold|black|heavy|semibold/i.test(name);
      }
      for (const it of tc.items) {
        if (!it.str || !it.str.trim()) continue;
        const [a, b, , d, x, y] = it.transform;
        if (Math.abs(b) > Math.abs(a) * 0.2) continue; // rotated text (watermarks)
        items.push({ str: it.str, x, y, w: it.width, size: Math.abs(d) || it.height || 10,
          bold: !!boldFont[it.fontName], page: p });
      }
    }
    return items;
  }

  // Group items into lines and lines into words. Pieces of one word printed
  // in different fonts (bold "DhaS" + regular "GheGhe") touch each other, so
  // they are joined back together, with **markup** around the bold part.
  function toLines(items) {
    const byPage = {};
    for (const it of items) (byPage[it.page] = byPage[it.page] || []).push(it);
    const lines = [];
    for (const page of Object.keys(byPage).map(Number).sort((a, b) => a - b)) {
      const sorted = byPage[page].slice().sort((a, b) => b.y - a.y || a.x - b.x);
      let cur = null;
      for (const it of sorted) {
        const tol = Math.max(2, it.size * 0.4);
        if (!cur || Math.abs(cur.y - it.y) > tol) {
          cur = { page, y: it.y, items: [] };
          lines.push(cur);
        }
        cur.items.push(it);
      }
    }
    for (const line of lines) {
      line.items.sort((a, b) => a.x - b.x);
      const words = [];
      // near[i]: word i was printed a single space after word i-1, as two
      // separate pieces of text ("Katite" "Dha" in one column). Bol columns
      // are much further apart, so such words may be one beat.
      const near = [];
      let gapBefore = Infinity;
      let pieces = [];
      const flush = () => {
        if (!pieces.length) return;
        let word = "";
        let i = 0;
        while (i < pieces.length) {
          let j = i, text = "";
          while (j < pieces.length && pieces[j].bold === pieces[i].bold) text += pieces[j++].text;
          word += pieces[i].bold ? `**${text}**` : text;
          i = j;
        }
        words.push(word);
        near.push(gapBefore);
        gapBefore = Infinity;
        pieces = [];
      };
      let prevEnd = null;
      for (const it of line.items) {
        if (prevEnd !== null && it.x - prevEnd > it.size * 0.25){
          flush();
          gapBefore = (it.x - prevEnd) / it.size;
        }
        for (const part of it.str.split(/(\s+)/)) {
          if (!part) continue;
          if (/^\s+$/.test(part)) flush();
          else pieces.push({ text: part, bold: it.bold });
        }
        prevEnd = it.x + it.w;
      }
      flush();
      line.words = words;
      line.near = near.map(g => g < 0.5);
      line.text = words.map(plainText).join(" ");
    }
    return lines;
  }

  // ---------- Structure ----------
  // Join bol words printed a single space apart into one beat.
  function joinNearBols(line) {
    const out = [];
    line.words.forEach((w, i) => {
      if (i > 0 && line.near && line.near[i] && out.length && isBolWord(w) && isBolWord(out[out.length - 1])) {
        out[out.length - 1] += w;
      } else out.push(w);
    });
    return out;
  }

  function cleanFileName(fileName) {
    return (fileName || "Kayda").replace(/\.pdf$/i, "").replace(/^\s*\d+\s*[.)-]\s*/, "").trim();
  }

  function parseItems(items, fileName) {
    const lines = toLines(items);
    const allText = lines.map(l => l.text).join("\n");
    const sections = [];
    let current = null;
    let titleLine = null;

    for (const line of lines) {
      const heading = matchHeading(line.text);
      const words = joinNearBols(line).filter(w => !/^\|+$/.test(plainText(w))); // vibhag bars
      const bolWords = words.filter(isBolWord);
      const isBolLine = bolWords.length > 0 && bolWords.length / words.length >= 0.8;

      if (heading && !isBolLine) {
        current = { name: heading.name, type: heading.type, beats: [] };
        sections.push(current);
        continue;
      }
      if (isBolLine) {
        if (!current) {
          // Bols before any heading are the main theme.
          current = { name: "Theme", type: "theme", beats: [] };
          sections.push(current);
        }
        current.beats.push(...bolWords);
        continue;
      }
      if (!titleLine && /\b(kayda|kaida|qaida|qayda|tuk(a)?(r|d)a)\b/i.test(line.text)) titleLine = line.text;
    }

    // Numbered pieces ("1 · Delhi") are named after the page's kind of
    // composition: "Tukra 1 · Delhi".
    const kindWord = (titleLine || cleanFileName(fileName)).match(/\b(tuk(a)?(r|d)a|paran)\b/i);
    const prefix = kindWord ? kindWord[0][0].toUpperCase() + kindWord[0].slice(1).toLowerCase() : "Tukra";
    for (const s of sections) if (s.type === "piece" && /^\d/.test(s.name)) s.name = `${prefix} ${s.name}`;

    const kept = sections.filter(s => s.beats.length);
    // Give repeated names a number so every section can be told apart.
    const seen = {};
    for (const s of kept) {
      seen[s.name] = (seen[s.name] || 0) + 1;
      if (seen[s.name] > 1) s.name = `${s.name} ${seen[s.name]}`;
    }

    let title = titleLine ? titleLine.replace(/\s*tempo\b.*$/i, "").trim() : "";
    if (!title) title = cleanFileName(fileName);
    return {
      title,
      taalKey: detectTaal(titleLine || "") || detectTaal(allText),
      tempo: detectTempo(allText),
      sections: kept
    };
  }

  async function parsePdf(pdfDoc, fileName) {
    return parseItems(await extractItems(pdfDoc), fileName);
  }

  // ---------- Checks ----------
  // Every section should fill whole cycles; a tihai should also land on sam,
  // i.e. end one beat into the next cycle. Mismatches usually mean a beat was
  // misread, so they're shown in the review step.
  function validate(kayda, cycleLen) {
    const problems = [];
    if (!kayda.sections.length) problems.push("No bols were found.");
    if (!kayda.taalKey) problems.push("The taal couldn't be identified — choose it above.");
    for (const s of kayda.sections) {
      const n = s.beats.length;
      if (s.type === "tihai" || s.type === "piece") {
        if ((n - 1) % cycleLen !== 0 && n % cycleLen !== 0) {
          const what = s.type === "piece" ? "a tukra" : "a tihai";
          problems.push(`${s.name}: ${n} beats — ${what} usually fills whole cycles of ${cycleLen} plus the final beat on sam.`);
        }
      } else if (n % cycleLen !== 0) {
        problems.push(`${s.name}: ${n} beats — expected a multiple of ${cycleLen}.`);
      }
    }
    return problems;
  }

  // ---------- Text form for reviewing and editing ----------
  //   # Theme
  //   DhaSGheGhe NageDhin Dhinagina ...
  //   # Variation 1
  //   ...
  // One word per beat; line breaks are only for readability.
  function toText(kayda, rowLen) {
    const out = [];
    for (const s of kayda.sections) {
      out.push(`# ${s.name}`);
      for (let i = 0; i < s.beats.length; i += rowLen) out.push(s.beats.slice(i, i + rowLen).join(" "));
      out.push("");
    }
    return out.join("\n").trim() + "\n";
  }

  function fromText(text) {
    const sections = [];
    let current = null;
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) continue;
      if (line.startsWith("#")) {
        const name = line.replace(/^#+\s*/, "").trim() || "Section";
        current = { name, type: sectionType(name), beats: [] };
        sections.push(current);
        continue;
      }
      if (!current) {
        current = { name: "Theme", type: "theme", beats: [] };
        sections.push(current);
      }
      current.beats.push(...line.split(/\s+/).filter(w => w && !/^\|+$/.test(w)));
    }
    const kept = sections.filter(s => s.beats.length);
    if (kept.length && !kept.some(s => s.type === "theme" || s.type === "piece")) kept[0].type = "theme";
    return kept;
  }

  root.KaydaParser = { isBolWord, strokesOf, matchHeading, detectTaal, detectTempo, extractItems, toLines,
    parseItems, parsePdf, validate, toText, fromText, sectionType };
})(typeof window !== "undefined" ? window : globalThis);
