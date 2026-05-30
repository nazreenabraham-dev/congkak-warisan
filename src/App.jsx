import { useState, useRef, useEffect, useMemo } from "react";
import { storage } from "./storage";

/* ════════════════════════════════════════════════════════════════════════
   GAME ENGINE (unchanged - proven working)
════════════════════════════════════════════════════════════════════════ */
const SEEDS = 7;
const P1H = [0,1,2,3,4,5,6], P1S = 7;
const P2H = [8,9,10,11,12,13,14], P2S = 15;

const mkBoard = () => {
  const b = Array(16).fill(0);
  P1H.forEach(i => b[i] = SEEDS);
  P2H.forEach(i => b[i] = SEEDS);
  return b;
};

const nxt = (i, p) => {
  const n = (i + 1) % 16;
  if (p === 1 && n === P2S) return 0;
  if (p === 2 && n === P1S) return 8;
  return n;
};

const oppIdx = i => (i === P1S || i === P2S ? -1 : 14 - i);
const isMyH = (i, p) => (p === 1 ? i < P1S : i > P1S && i < P2S);
const myStore = p => (p === 1 ? P1S : P2S);

function computeMove(board, from, player) {
  const b = [...board], steps = [];
  let cur = from, result = "normal", captures = 0, relays = 0;
  steps.push({ board: [...b], hi: cur, type: "pick" });

  for (let it = 0; it < 300; it++) {
    const seeds = b[cur];
    if (!seeds) break;
    b[cur] = 0;
    let pos = cur;
    for (let s = 0; s < seeds; s++) {
      pos = nxt(pos, player);
      b[pos]++;
      steps.push({ board: [...b], hi: pos, type: "sow" });
    }
    if ((player === 1 && pos === P1S) || (player === 2 && pos === P2S)) { result = "extra"; break; }
    const op = oppIdx(pos);
    if (isMyH(pos, player) && b[pos] === 1 && op >= 0 && b[op] > 0) {
      const ms = myStore(player);
      const cap = b[op] + 1;
      b[ms] += cap; b[op] = 0; b[pos] = 0;
      captures += cap;
      steps.push({ board: [...b], hi: pos, type: "cap" });
      result = "capture"; break;
    }
    if (b[pos] > 1) { relays++; steps.push({ board: [...b], hi: pos, type: "relay" }); cur = pos; }
    else break;
  }
  return { steps, result, finalBoard: b, captures, relays };
}

const isGameOver = b => P1H.every(i => !b[i]) || P2H.every(i => !b[i]);
const collectAll = b => {
  const r = [...b];
  P1H.forEach(i => { r[P1S] += r[i]; r[i] = 0; });
  P2H.forEach(i => { r[P2S] += r[i]; r[i] = 0; });
  return r;
};

const scoreMove = (rs, fb, p) => {
  const myS = p === 1 ? P1S : P2S, opS = p === 1 ? P2S : P1S;
  let sc = fb[myS] - fb[opS];
  if (rs === "extra") sc += 14;
  if (rs === "capture") sc += 7;
  return sc;
};

const aiEasy = b => {
  const v = P2H.filter(i => b[i] > 0);
  return v.length ? v[Math.floor(Math.random() * v.length)] : -1;
};

const aiMedium = b => {
  let best = -Infinity, pick = -1;
  for (const i of P2H) {
    if (!b[i]) continue;
    const { result, finalBoard: fb } = computeMove(b, i, 2);
    let sc = scoreMove(result, fb, 2);
    P2H.forEach(j => { if (!fb[j] && fb[oppIdx(j)] > 0) sc -= 2; });
    if (sc > best) { best = sc; pick = i; }
  }
  return pick;
};

const aiHard = b => {
  let best = -Infinity, pick = -1;
  for (const i of P2H) {
    if (!b[i]) continue;
    const { result, finalBoard: fb } = computeMove(b, i, 2);
    let sc = scoreMove(result, fb, 2);
    if (isGameOver(fb)) {
      const f = collectAll(fb);
      sc = (f[P2S] - f[P1S]) * 5;
    } else if (result !== "extra") {
      let p1Best = -Infinity;
      for (const j of P1H) {
        if (!fb[j]) continue;
        const { result: r2, finalBoard: fb2 } = computeMove(fb, j, 1);
        const s = scoreMove(r2, fb2, 1);
        if (s > p1Best) p1Best = s;
      }
      sc -= p1Best * 0.7;
    } else sc += 5;
    P2H.forEach(j => { if (!fb[j] && fb[oppIdx(j)] > 0) sc -= 1.5; });
    if (sc > best) { best = sc; pick = i; }
  }
  return pick;
};

const AI = { easy: aiEasy, medium: aiMedium, hard: aiHard };

/* ════════════════════════════════════════════════════════════════════════
   AUDIO
════════════════════════════════════════════════════════════════════════ */
let audioCtx = null, audioEnabled = true;
const ensureAudio = () => {
  if (audioCtx) return audioCtx;
  try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {}
  return audioCtx;
};
const blip = ({ freq, dur, type = "sine", gain = 0.06, slide, freq2, attack = 0.005 }) => {
  if (!audioEnabled) return;
  const ctx = ensureAudio(); if (!ctx) return;
  if (ctx.state === "suspended") ctx.resume();
  const osc = ctx.createOscillator(), g = ctx.createGain();
  osc.connect(g); g.connect(ctx.destination);
  osc.type = type; osc.frequency.value = freq;
  if (slide && freq2) osc.frequency.exponentialRampToValueAtTime(freq2, ctx.currentTime + dur);
  g.gain.setValueAtTime(0.0001, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(gain, ctx.currentTime + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
  osc.start(); osc.stop(ctx.currentTime + dur + 0.02);
};
const sfx = {
  sow:     () => blip({ freq: 180 + Math.random() * 40, dur: 0.06, type: "triangle", gain: 0.04 }),
  pick:    () => blip({ freq: 320, dur: 0.08, gain: 0.05 }),
  store:   () => { blip({ freq: 660, dur: 0.18, type: "triangle", gain: 0.08 }); setTimeout(() => blip({ freq: 990, dur: 0.16, gain: 0.05 }), 30); },
  capture: () => { blip({ freq: 140, freq2: 60, slide: true, dur: 0.35, type: "sawtooth", gain: 0.09 }); setTimeout(() => blip({ freq: 880, freq2: 1320, slide: true, dur: 0.3, type: "triangle", gain: 0.06 }), 60); },
  extra:   () => { blip({ freq: 660, dur: 0.12, gain: 0.08 }); setTimeout(() => blip({ freq: 990, dur: 0.18, gain: 0.07 }), 80); },
  relay:   () => blip({ freq: 440, freq2: 660, slide: true, dur: 0.12, type: "triangle", gain: 0.05 }),
  click:   () => blip({ freq: 240, dur: 0.05, type: "square", gain: 0.04 }),
  win:     () => [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => blip({ freq: f, dur: 0.25, type: "triangle", gain: 0.08 }), i * 110)),
  lose:    () => [349, 311, 277].forEach((f, i) => setTimeout(() => blip({ freq: f, dur: 0.3, type: "triangle", gain: 0.07 }), i * 140)),
  wildcard:() => [523, 659, 784, 1047, 1319].forEach((f, i) => setTimeout(() => blip({ freq: f, dur: 0.18, type: "triangle", gain: 0.075 }), i * 55)),
};

/* ════════════════════════════════════════════════════════════════════════
   GAMELAN AMBIENT MUSIC — synthesized metallophone / gong loop
════════════════════════════════════════════════════════════════════════ */
const MUSIC_VOL = 0.16;
const GSCALE = [392.00, 440.00, 523.25, 587.33, 659.25]; // G A C D E pentatonic (slendro-ish)
const GMELODY = [0,null,2,null,1,null,3,null, 4,null,3,2,null,1,null,0,
                 2,null,1,null,3,null,4,null, 3,null,2,1,null,0,null,null];
const GBONANG = [null,4,null,3,null,2,null,4, null,2,null,null,3,null,2,null,
                 null,4,null,3,null,2,null,1, null,2,null,null,1,null,2,null];
const GSTEP = 0.36;
const musicState = { enabled:false, scheduling:false, timer:null, gain:null, step:0, nextTime:0 };

function gMetal(ctx, dest, freq, time, dur, gain) {
  [[1,1],[2.8,0.28]].forEach(([mult,g0]) => {
    const o = ctx.createOscillator(), o2 = ctx.createOscillator(), env = ctx.createGain();
    o.type="sine"; o.frequency.value = freq*mult;
    o2.type="sine"; o2.frequency.value = freq*mult*1.005; // beating shimmer (ombak)
    o.connect(env); o2.connect(env); env.connect(dest);
    env.gain.setValueAtTime(0.0001, time);
    env.gain.exponentialRampToValueAtTime(gain*g0, time+0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, time+dur);
    o.start(time); o.stop(time+dur+0.05);
    o2.start(time); o2.stop(time+dur+0.05);
  });
}
function gGong(ctx, dest, freq, time, dur, gain) {
  const o = ctx.createOscillator(), o2 = ctx.createOscillator(), env = ctx.createGain(), e2 = ctx.createGain();
  o.type="sine"; o.frequency.setValueAtTime(freq, time);
  o.frequency.exponentialRampToValueAtTime(freq*0.97, time+dur);
  o2.type="triangle"; o2.frequency.value = freq*2.01;
  e2.gain.value = 0.25;
  o.connect(env); o2.connect(e2); e2.connect(env); env.connect(dest);
  env.gain.setValueAtTime(0.0001, time);
  env.gain.exponentialRampToValueAtTime(gain, time+0.04);
  env.gain.exponentialRampToValueAtTime(0.0001, time+dur);
  o.start(time); o.stop(time+dur+0.1);
  o2.start(time); o2.stop(time+dur+0.1);
}
function gStep(ctx, dest, step, time) {
  const s = ((step % 32)+32)%32;
  if (s % 16 === 0) gGong(ctx, dest, 98, time, 4.6, 0.6);
  if (s % 8 === 4) gMetal(ctx, dest, GSCALE[0]/2, time, 2.0, 0.32);
  const m = GMELODY[s];
  if (m != null) gMetal(ctx, dest, GSCALE[m], time, 1.3, 0.34);
  const b = GBONANG[s];
  if (b != null) gMetal(ctx, dest, GSCALE[b]*2, time, 0.7, 0.16);
}
function musicSchedule() {
  const ctx = audioCtx;
  if (!ctx || !musicState.scheduling) return;
  while (musicState.nextTime < ctx.currentTime + 0.4) {
    gStep(ctx, musicState.gain, musicState.step, musicState.nextTime);
    musicState.nextTime += GSTEP;
    musicState.step++;
  }
  musicState.timer = setTimeout(musicSchedule, 90);
}
function startMusic() {
  const ctx = ensureAudio();
  if (!ctx) return;
  musicState.enabled = true;
  if (ctx.state === "suspended") ctx.resume();
  if (ctx.state !== "running") return; // will retry on next user gesture
  if (musicState.scheduling) return;
  musicState.gain = ctx.createGain();
  musicState.gain.gain.setValueAtTime(0.0001, ctx.currentTime);
  musicState.gain.gain.exponentialRampToValueAtTime(MUSIC_VOL, ctx.currentTime + 3);
  musicState.gain.connect(ctx.destination);
  musicState.step = 0;
  musicState.nextTime = ctx.currentTime + 0.15;
  musicState.scheduling = true;
  musicSchedule();
}
function stopMusic() {
  musicState.enabled = false;
  if (musicState.timer) { clearTimeout(musicState.timer); musicState.timer = null; }
  if (musicState.scheduling && musicState.gain && audioCtx) {
    const now = audioCtx.currentTime;
    try {
      musicState.gain.gain.cancelScheduledValues(now);
      musicState.gain.gain.setValueAtTime(Math.max(musicState.gain.gain.value, 0.0001), now);
      musicState.gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.2);
    } catch (e) {}
  }
  musicState.scheduling = false;
}

/* ════════════════════════════════════════════════════════════════════════
   WILDCARD MARBLE — random effects, difficulty-scaled spawn caps
════════════════════════════════════════════════════════════════════════ */
const WC_EFFECTS = ["minus", "add", "mult", "div"];
const WC_CAP = { easy: 5, medium: 9, hard: 13 };       // max wildcards spawned per game
const WC_CHANCE = { easy: 0.18, medium: 0.30, hard: 0.42 }; // spawn chance per completed move
const applyWC = (eff, n) => {
  switch (eff) {
    case "minus": return 0;
    case "add":   return n + 7;
    case "mult":  return n * 5;
    case "div":   return Math.max(0, Math.floor(n / 2));
    default:      return n;
  }
};
const WC_MSG_KEY = { minus: "wc_minus", add: "wc_add", mult: "wc_mult", div: "wc_div" };

/* ════════════════════════════════════════════════════════════════════════
   MALAY PROVERBS (peribahasa) — rotate in the message bubble during play
════════════════════════════════════════════════════════════════════════ */
const PROVERBS = [
  { ms: "Sedikit-sedikit, lama-lama menjadi bukit.", en: "Little by little, a hill is formed." },
  { ms: "Di mana ada kemahuan, di situ ada jalan.", en: "Where there's a will, there's a way." },
  { ms: "Berakit-rakit ke hulu, berenang-renang ke tepian.", en: "Raft upstream first, swim ashore later — endure now, enjoy later." },
  { ms: "Genggam bara api biar sampai jadi arang.", en: "Hold the ember till it turns to charcoal — persevere to the end." },
  { ms: "Alah bisa tegal biasa.", en: "Practice makes perfect." },
  { ms: "Biar lambat asalkan selamat.", en: "Better slow but safe." },
  { ms: "Bulat air kerana pembetung, bulat manusia kerana muafakat.", en: "Unity is forged through consensus." },
  { ms: "Bagai aur dengan tebing.", en: "Like bamboo and riverbank — mutual support." },
  { ms: "Ikut hati mati, ikut rasa binasa.", en: "Act on impulse and you come undone." },
  { ms: "Hujan emas di negeri orang, hujan batu di negeri sendiri.", en: "Golden rain abroad, stone rain at home — there's no place like home." },
  { ms: "Sehari selembar benang, lama-lama menjadi kain.", en: "A thread a day, in time becomes cloth." },
  { ms: "Yang bulat tidak datang bergolek, yang pipih tidak datang melayang.", en: "Nothing worthwhile arrives without effort." },
  { ms: "Kalau tidak dipecahkan ruyung, manakan dapat sagunya.", en: "No reward without the hard work first." },
  { ms: "Usaha tangga kejayaan.", en: "Effort is the ladder to success." },
  { ms: "Fikir itu pelita hati.", en: "Thought is the lamp of the heart." },
  { ms: "Berfikir sebelum berkata, bertimbang sebelum berbuat.", en: "Think before you speak, weigh before you act." },
];

/* ════════════════════════════════════════════════════════════════════════
   TRANSLATIONS
════════════════════════════════════════════════════════════════════════ */
const T = {
  ms: {
    title_sub: "WARISAN NUSANTARA",
    subtitle: "PERMAINAN TRADISIONAL",
    vs_computer: "VS KOMPUTER", two_player: "DUA PEMAIN",
    difficulty: "TAHAP KESUKARAN",
    easy: "MUDAH", medium: "SEDERHANA", hard: "SUKAR",
    settings: "TETAPAN",
    how_to_play: "CARA BERMAIN",
    rules: "Pilih lubang untuk mengagihkan biji satu-satu berlawanan arah jam. Jatuh di stor anda → giliran tambahan. Jatuh di lubang anda yang kosong → tangkap semua biji lawan di seberang. Jatuh di lubang berisi → terus mengedar. Pemain dengan biji terbanyak menang.",
    player: "PEMAIN", computer: "KOMPUTER",
    p_choose: (n) => `Pemain ${n} — pilih lubang anda`,
    thinking: "🤖 Komputer sedang berfikir...",
    extra_p: (n) => `⭐ Giliran tambahan! Pemain ${n}`,
    extra_c: "⭐ Komputer mendapat giliran tambahan!",
    moves: "LANGKAH", caps: "TANGKAPAN", chain: "RANTAI",
    menu: "MENU", restart: "MULAI SEMULA",
    win: "KEMENANGAN!", draw: "SERI!",
    p2_wins: "PEMAIN 2 MENANG!", c_wins: "KOMPUTER MENANG",
    cong_p1: "Tahniah, Pemain 1!", cong_p2: "Tahniah, Pemain 2!",
    cong_draw: "Pertandingan yang seimbang",
    try_again: "Cuba lagi — anda boleh!",
    play_again: "MAIN SEMULA", main_menu: "MENU UTAMA",
    moves_played: (n) => `${n} LANGKAH DIMAINKAN`,
    captured: (n) => `${n} ditangkap`,
    language: "BAHASA", sound: "BUNYI", music: "MUZIK", on: "BUKA", off: "TUTUP",
    background: "LATAR BELAKANG", board_design: "REKA BENTUK PAPAN", marbles_design: "BIJI / MARMAR",
    bg_kampung: "Kampung", bg_pantai: "Pantai", bg_sawah: "Sawah Padi",
    bg_jungle: "Hutan Hujan", bg_batik: "Batik", bg_plain: "Polos",
    bd_teak: "Kayu Jati", bd_ebony: "Kayu Hitam", bd_jade: "Batu Giok",
    bd_ivory: "Gading", bd_royal: "Merah Diraja", bd_nilam: "Nilam",
    mb_glass: "Manik Kaca", mb_saga: "Biji Saga", mb_cowrie: "Cangkerang",
    mb_pearl: "Mutiara", mb_gem: "Permata", mb_metal: "Logam",
    back: "KEMBALI", customize: "PERSONALISASI",
    rotate_hint: "Mod landskap disyorkan untuk pengalaman terbaik",
    preview: "PRATONTON",
    wc_appear: "✨ Biji Ajaib muncul di papan!",
    wc_minus: "💥 Biji Ajaib: semua biji lubang lenyap!",
    wc_add: "✨ Biji Ajaib: +7 biji!",
    wc_mult: "🌟 Biji Ajaib: biji × 5!",
    wc_div: "➗ Biji Ajaib: biji ÷ 2!",
    wc_label: "AJAIB",
  },
  en: {
    title_sub: "NUSANTARAN HERITAGE",
    subtitle: "A TRADITIONAL GAME",
    vs_computer: "VS COMPUTER", two_player: "TWO PLAYERS",
    difficulty: "DIFFICULTY",
    easy: "EASY", medium: "MEDIUM", hard: "HARD",
    settings: "SETTINGS",
    how_to_play: "HOW TO PLAY",
    rules: "Pick a hole to sow seeds one at a time counter-clockwise. Land in your own store → extra turn. Land in your own empty hole → capture seeds opposite. Land in a non-empty hole → keep sowing. Most seeds wins.",
    player: "PLAYER", computer: "COMPUTER",
    p_choose: (n) => `Player ${n} — choose your hole`,
    thinking: "🤖 Computer is thinking...",
    extra_p: (n) => `⭐ Extra turn! Player ${n}`,
    extra_c: "⭐ Computer gets an extra turn!",
    moves: "MOVES", caps: "CAPTURES", chain: "CHAIN",
    menu: "MENU", restart: "RESTART",
    win: "VICTORY!", draw: "DRAW!",
    p2_wins: "PLAYER 2 WINS!", c_wins: "COMPUTER WINS",
    cong_p1: "Congratulations, Player 1!", cong_p2: "Congratulations, Player 2!",
    cong_draw: "A balanced match",
    try_again: "Try again — you can do it!",
    play_again: "PLAY AGAIN", main_menu: "MAIN MENU",
    moves_played: (n) => `${n} MOVES PLAYED`,
    captured: (n) => `${n} captured`,
    language: "LANGUAGE", sound: "SOUND", music: "MUSIC", on: "ON", off: "OFF",
    background: "BACKGROUND", board_design: "BOARD DESIGN", marbles_design: "MARBLES",
    bg_kampung: "Village Night", bg_pantai: "Seaside", bg_sawah: "Rice Paddy",
    bg_jungle: "Rainforest", bg_batik: "Batik", bg_plain: "Plain",
    bd_teak: "Teak Wood", bd_ebony: "Ebony", bd_jade: "Jade Stone",
    bd_ivory: "Ivory", bd_royal: "Royal Red", bd_nilam: "Sapphire",
    mb_glass: "Glass Marbles", mb_saga: "Saga Seeds", mb_cowrie: "Cowrie Shells",
    mb_pearl: "Pearls", mb_gem: "Gemstones", mb_metal: "Precious Metal",
    back: "BACK", customize: "CUSTOMIZE",
    rotate_hint: "Landscape mode recommended for best experience",
    preview: "PREVIEW",
    wc_appear: "✨ A Magic Marble appeared on the board!",
    wc_minus: "💥 Magic Marble: all seeds in the hole vanish!",
    wc_add: "✨ Magic Marble: +7 seeds!",
    wc_mult: "🌟 Magic Marble: seeds × 5!",
    wc_div: "➗ Magic Marble: seeds ÷ 2!",
    wc_label: "MAGIC",
  },
};

/* ════════════════════════════════════════════════════════════════════════
   STYLE CONFIGS
════════════════════════════════════════════════════════════════════════ */
const BOARD_STYLES = {
  teak: {
    name: "bd_teak",
    bg: "linear-gradient(160deg, #5C2F18 0%, #3D1F0E 45%, #28140A 100%)",
    border: "#8B6020", accent: "#DAA520", accent2: "#FFE08A",
    holeBg: "radial-gradient(circle, #1E0804 25%, #0B0301)",
    holeBgAct: "radial-gradient(circle, #3D1A0A 25%, #1E0804)",
    holeBorder: "#8B6020", holeBorderDim: "#2A1005",
    storeBg: "radial-gradient(ellipse at 50% 30%, #1C0A04 0%, #0A0301 100%)",
    storeBgAct: "radial-gradient(ellipse at 50% 30%, #3A1A0A 0%, #0D0401 100%)",
    p1: "#DAA520", p2: "#5BA89E",
    grain: "rgba(0,0,0,.05)",
  },
  ebony: {
    name: "bd_ebony",
    bg: "linear-gradient(160deg, #1E0E2A 0%, #120820 45%, #0A0414 100%)",
    border: "#6B4480", accent: "#A678C9", accent2: "#D8B8F0",
    holeBg: "radial-gradient(circle, #100620 25%, #04020A)",
    holeBgAct: "radial-gradient(circle, #2E1648 25%, #100620)",
    holeBorder: "#6B4480", holeBorderDim: "#1A0E2E",
    storeBg: "radial-gradient(ellipse at 50% 30%, #14082A 0%, #04020A 100%)",
    storeBgAct: "radial-gradient(ellipse at 50% 30%, #2C1450 0%, #04020A 100%)",
    p1: "#D8B8F0", p2: "#7BD8C9",
    grain: "rgba(255,255,255,.03)",
  },
  jade: {
    name: "bd_jade",
    bg: "linear-gradient(160deg, #2C4A3E 0%, #1A2E26 45%, #0E1A14 100%)",
    border: "#7B9B6A", accent: "#B8D8A8", accent2: "#E8F0D8",
    holeBg: "radial-gradient(circle, #0E1A14 25%, #050A08)",
    holeBgAct: "radial-gradient(circle, #1F3A2E 25%, #0E1A14)",
    holeBorder: "#7B9B6A", holeBorderDim: "#1A2820",
    storeBg: "radial-gradient(ellipse at 50% 30%, #14241C 0%, #050A08 100%)",
    storeBgAct: "radial-gradient(ellipse at 50% 30%, #2C5040 0%, #050A08 100%)",
    p1: "#B8D8A8", p2: "#A8D8C8",
    grain: "rgba(0,0,0,.06)",
  },
  ivory: {
    name: "bd_ivory",
    bg: "linear-gradient(160deg, #5C4830 0%, #3D2E1E 45%, #2A1F14 100%)",
    border: "#C9A267", accent: "#E8C282", accent2: "#FFE8C0",
    holeBg: "radial-gradient(circle, #2A1F14 25%, #1A1208)",
    holeBgAct: "radial-gradient(circle, #4A3622 25%, #2A1F14)",
    holeBorder: "#C9A267", holeBorderDim: "#3A2818",
    storeBg: "radial-gradient(ellipse at 50% 30%, #2E2014 0%, #1A1208 100%)",
    storeBgAct: "radial-gradient(ellipse at 50% 30%, #4E3622 0%, #1A1208 100%)",
    p1: "#E8C282", p2: "#82B8C8",
    grain: "rgba(255,255,255,.03)",
  },
  royal_red: {
    name: "bd_royal",
    bg: "linear-gradient(160deg, #6B1A0E 0%, #4A0E08 45%, #2A0604 100%)",
    border: "#FFD700", accent: "#FFD700", accent2: "#FFEB80",
    holeBg: "radial-gradient(circle, #2A0604 25%, #150302)",
    holeBgAct: "radial-gradient(circle, #4A0E08 25%, #2A0604)",
    holeBorder: "#FFD700", holeBorderDim: "#4A0E08",
    storeBg: "radial-gradient(ellipse at 50% 30%, #2E0604 0%, #100201 100%)",
    storeBgAct: "radial-gradient(ellipse at 50% 30%, #5E1408 0%, #100201 100%)",
    p1: "#FFD700", p2: "#FFEB80",
    grain: "rgba(0,0,0,.08)",
  },
  nilam: {
    name: "bd_nilam",
    bg: "linear-gradient(160deg, #1E3A5F 0%, #14233F 45%, #08152A 100%)",
    border: "#6A9BD8", accent: "#7FB5E8", accent2: "#C8E8FF",
    holeBg: "radial-gradient(circle, #0A1628 25%, #04091A)",
    holeBgAct: "radial-gradient(circle, #1E3A5F 25%, #0A1628)",
    holeBorder: "#6A9BD8", holeBorderDim: "#16263E",
    storeBg: "radial-gradient(ellipse at 50% 30%, #0E1E3A 0%, #04091A 100%)",
    storeBgAct: "radial-gradient(ellipse at 50% 30%, #1E4470 0%, #04091A 100%)",
    p1: "#7FB5E8", p2: "#A8D4E8",
    grain: "rgba(255,255,255,.04)",
  },
};

const SC_DEFAULT = {
  0:["#FFB873","#FF6B1A","#8B2500"], 1:["#FFD27A","#E89020","#8B5500"],
  2:["#FF8A6E","#D63F1A","#7B0F00"], 3:["#FFE07A","#DAA520","#7B6000"],
  4:["#FFA577","#E55A2B","#7B2010"], 5:["#FFC470","#E27D14","#7B4000"],
  6:["#FFB070","#C75A20","#6B2800"],
  8:["#7BD8C9","#3A968C","#003E3A"], 9:["#7BB8E0","#3A6F95","#002940"],
  10:["#9AD68A","#4B8C3D","#0F4015"], 11:["#9DA0E8","#4B4FB0","#1A1E60"],
  12:["#8BC9A8","#3D8B5F","#0F4028"], 13:["#7DD4B0","#2F9070","#003F30"],
  14:["#8AB8D0","#3D7090","#102D45"],
};

/* ════════════════════════════════════════════════════════════════════════
   KEYFRAMES & GLOBAL CSS
════════════════════════════════════════════════════════════════════════ */
const FONTS = ``; /* fonts bundled offline via @fontsource (see src/main.jsx) */

const KF = `
@keyframes glow{0%,100%{filter:drop-shadow(0 0 6px rgba(255,200,80,.6))}50%{filter:drop-shadow(0 0 16px rgba(255,200,80,.95))}}
@keyframes glowB{0%,100%{box-shadow:0 0 10px 3px rgba(255,200,80,.6),inset 0 0 14px rgba(255,200,80,.3)}50%{box-shadow:0 0 30px 12px rgba(255,200,80,.95),inset 0 0 24px rgba(255,200,80,.55)}}
@keyframes capFx{0%,100%{box-shadow:0 0 12px 4px rgba(255,100,30,.7)}50%{box-shadow:0 0 36px 16px rgba(255,140,40,1),inset 0 0 20px rgba(255,200,100,.6)}}
@keyframes relayFx{0%,100%{box-shadow:0 0 10px 3px rgba(255,235,120,.6)}50%{box-shadow:0 0 28px 12px rgba(255,235,120,.95)}}
@keyframes storeGlow{0%,100%{box-shadow:0 0 14px 4px rgba(218,165,32,.4),inset 0 2px 12px rgba(0,0,0,.7)}50%{box-shadow:0 0 40px 16px rgba(218,165,32,.85),inset 0 2px 12px rgba(0,0,0,.7)}}
@keyframes previewPulse{0%,100%{box-shadow:0 0 0 0 rgba(218,165,32,.5),inset 0 0 0 0 rgba(218,165,32,.2)}50%{box-shadow:0 0 0 4px rgba(218,165,32,.4),inset 0 0 8px rgba(218,165,32,.3)}}
@keyframes fadeUp{from{opacity:0;transform:translateY(20px) scale(.98)}to{opacity:1;transform:translateY(0) scale(1)}}
@keyframes fadeIn{from{opacity:0}to{opacity:1}}
@keyframes shimmer{0%{background-position:-200% center}100%{background-position:200% center}}
@keyframes bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-4px)}}
@keyframes pop{0%{transform:scale(0) rotate(-20deg);opacity:0}60%{transform:scale(1.25) rotate(5deg)}100%{transform:scale(1) rotate(0deg);opacity:1}}
@keyframes drift{0%{background-position:0 0}100%{background-position:120px 120px}}
@keyframes countUp{from{opacity:0;transform:scale(.5)}to{opacity:1;transform:scale(1)}}
@keyframes twinkle{0%,100%{opacity:.3}50%{opacity:1}}
@keyframes float{0%,100%{transform:translateY(0) translateX(0) rotate(0)}50%{transform:translateY(-12px) translateX(8px) rotate(2deg)}}
@keyframes waveSurface{0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}}
@keyframes lastMovePulse{0%,100%{opacity:.4}50%{opacity:.9}}
@keyframes burstUp{0%{transform:translate(0,0) scale(1);opacity:1}100%{transform:translate(var(--dx),var(--dy)) scale(0);opacity:0}}
@keyframes wcSpin{from{transform:translate(-50%,-50%) rotate(0deg)}to{transform:translate(-50%,-50%) rotate(360deg)}}
@keyframes wcBadge{0%,100%{transform:translateX(-50%) scale(1);opacity:.85}50%{transform:translateX(-50%) scale(1.3);opacity:1}}
@keyframes wcGlow{0%{box-shadow:inset 0 2px 7px rgba(0,0,0,.8),0 0 10px 3px #ff5e62}25%{box-shadow:inset 0 2px 7px rgba(0,0,0,.8),0 0 13px 4px #ffd452}50%{box-shadow:inset 0 2px 7px rgba(0,0,0,.8),0 0 13px 4px #5effa3}75%{box-shadow:inset 0 2px 7px rgba(0,0,0,.8),0 0 13px 4px #5ed0ff}100%{box-shadow:inset 0 2px 7px rgba(0,0,0,.8),0 0 10px 3px #d05eff}}
`;

/* ════════════════════════════════════════════════════════════════════════
   HOOKS
════════════════════════════════════════════════════════════════════════ */
const useViewport = () => {
  const [vp, setVp] = useState(() => ({
    w: typeof window !== "undefined" ? window.innerWidth : 800,
    h: typeof window !== "undefined" ? window.innerHeight : 600,
  }));
  useEffect(() => {
    const h = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", h);
    window.addEventListener("orientationchange", h);
    return () => {
      window.removeEventListener("resize", h);
      window.removeEventListener("orientationchange", h);
    };
  }, []);
  return vp;
};

const useSettings = () => {
  const [s, setS] = useState({
    lang: "ms",
    sound: true,
    music: true,
    background: "kampung",
    boardStyle: "teak",
    marbleStyle: "glass",
    difficulty: "medium",
  });
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    (async () => {
      try {
        const v = await storage.get("congkak_settings_v4");
        if (v) {
          const parsed = JSON.parse(v);
          if (parsed.background === "wau") parsed.background = "jungle"; // migrate removed bg
          setS(prev => ({ ...prev, ...parsed }));
        }
      } catch (e) {}
      setLoaded(true);
    })();
  }, []);
  const update = async (patch) => {
    const newS = { ...s, ...patch };
    setS(newS);
    try { await storage.set("congkak_settings_v4", JSON.stringify(newS)); } catch (e) {}
  };
  return [s, update, loaded];
};

/* ════════════════════════════════════════════════════════════════════════
   BACKGROUND SCENES (inline SVG)
════════════════════════════════════════════════════════════════════════ */

const BgWrapper = ({ children, opacity = 0.42 }) => (
  <div style={{
    position: "fixed", inset: 0, zIndex: 0, opacity,
    pointerEvents: "none", overflow: "hidden",
  }}>
    {children}
  </div>
);

// ── Kampung night ────────────────────────────────────────────────────────
const KampungBg = () => (
  <BgWrapper opacity={0.45}>
    <svg width="100%" height="100%" viewBox="0 0 1200 800" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="sk-k" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1A1235"/><stop offset=".55" stopColor="#2A1A45"/><stop offset="1" stopColor="#1A0E2A"/>
        </linearGradient>
        <radialGradient id="mglow" cx=".5" cy=".5" r=".5"><stop offset="0" stopColor="#FFE08A" stopOpacity=".45"/><stop offset="1" stopColor="#FFE08A" stopOpacity="0"/></radialGradient>
      </defs>
      <rect width="1200" height="800" fill="url(#sk-k)"/>
      {/* Stars */}
      {[[80,90,1],[180,140,.8],[280,70,1.2],[400,160,.9],[520,100,.7],[640,180,1.1],[760,80,.8],[880,160,1],[1000,110,.9],[1100,180,1.1],[150,220,.6],[330,240,.7],[480,200,.8],[680,260,.7],[870,230,.6],[1080,250,.8]].map(([x,y,r],k)=>
        <circle key={k} cx={x} cy={y} r={r} fill="#FFE8A0" style={{animation:`twinkle ${3+k*0.3}s ease-in-out infinite`}}/>)}
      {/* Moon */}
      <circle cx="970" cy="120" r="90" fill="url(#mglow)"/>
      <circle cx="970" cy="120" r="36" fill="#FFE8A0" opacity=".92"/>
      <circle cx="985" cy="112" r="34" fill="#231840"/>
      {/* Distant mountain */}
      <path d="M 0 460 L 90 360 L 200 410 L 340 310 L 480 380 L 620 330 L 770 370 L 910 320 L 1060 360 L 1200 400 L 1200 800 L 0 800 Z" fill="#0E0822" opacity=".88"/>
      {/* Closer hills */}
      <path d="M 0 560 L 140 510 L 290 550 L 470 490 L 640 530 L 820 480 L 1000 520 L 1200 560 L 1200 800 L 0 800 Z" fill="#08041A" opacity=".95"/>
      {/* Palm tree left */}
      <g transform="translate(80 660)" stroke="#06030E" fill="none" strokeLinecap="round">
        <path d="M 0 0 Q 4 -50 -2 -100 Q 0 -140 -4 -180" strokeWidth="6"/>
        <path d="M -4 -180 Q -30 -195 -55 -180 Q -40 -188 -25 -175" strokeWidth="4"/>
        <path d="M -4 -180 Q 26 -195 50 -180 Q 36 -188 22 -175" strokeWidth="4"/>
        <path d="M -4 -180 Q -25 -208 -42 -212" strokeWidth="3.5"/>
        <path d="M -4 -180 Q 22 -208 38 -212" strokeWidth="3.5"/>
        <path d="M -4 -180 Q -10 -212 -16 -226" strokeWidth="3"/>
        <path d="M -4 -180 Q 6 -212 12 -226" strokeWidth="3"/>
      </g>
      {/* Palm tree right */}
      <g transform="translate(1130 640) scale(-1 1)" stroke="#06030E" fill="none" strokeLinecap="round">
        <path d="M 0 0 Q 4 -45 -2 -90 Q 0 -130 -4 -170" strokeWidth="6"/>
        <path d="M -4 -170 Q -28 -185 -52 -170" strokeWidth="4"/>
        <path d="M -4 -170 Q 24 -185 48 -170" strokeWidth="4"/>
        <path d="M -4 -170 Q -22 -198 -38 -202" strokeWidth="3.5"/>
        <path d="M -4 -170 Q 20 -198 36 -202" strokeWidth="3.5"/>
        <path d="M -4 -170 Q -8 -200 -14 -214" strokeWidth="3"/>
        <path d="M -4 -170 Q 6 -200 12 -214" strokeWidth="3"/>
      </g>
      {/* Stilt house 1 */}
      <g transform="translate(280 540)">
        <path d="M -55 0 L 0 -48 L 55 0 Z" fill="#06030E"/>
        <path d="M -52 0 L 52 0 L 42 -8 L -42 -8 Z" fill="#0A0512"/>
        <rect x="-32" y="0" width="64" height="38" fill="#06030E"/>
        <rect x="-18" y="10" width="9" height="12" fill="#FFC857" opacity=".75"/>
        <rect x="9" y="10" width="9" height="12" fill="#FFC857" opacity=".75"/>
        <line x1="-26" y1="38" x2="-26" y2="78" stroke="#06030E" strokeWidth="4"/>
        <line x1="0" y1="38" x2="0" y2="78" stroke="#06030E" strokeWidth="4"/>
        <line x1="26" y1="38" x2="26" y2="78" stroke="#06030E" strokeWidth="4"/>
      </g>
      {/* Stilt house 2 - smaller, distant */}
      <g transform="translate(620 580) scale(0.75)">
        <path d="M -50 0 L 0 -44 L 50 0 Z" fill="#06030E"/>
        <rect x="-28" y="0" width="56" height="34" fill="#06030E"/>
        <rect x="-16" y="9" width="8" height="11" fill="#FFC857" opacity=".7"/>
        <rect x="8" y="9" width="8" height="11" fill="#FFC857" opacity=".7"/>
        <line x1="-22" y1="34" x2="-22" y2="68" stroke="#06030E" strokeWidth="4"/>
        <line x1="22" y1="34" x2="22" y2="68" stroke="#06030E" strokeWidth="4"/>
      </g>
      {/* Stilt house 3 - far right */}
      <g transform="translate(920 600) scale(0.65)">
        <path d="M -50 0 L 0 -44 L 50 0 Z" fill="#06030E"/>
        <rect x="-28" y="0" width="56" height="34" fill="#06030E"/>
        <rect x="-10" y="9" width="20" height="11" fill="#FFC857" opacity=".7"/>
        <line x1="-22" y1="34" x2="-22" y2="68" stroke="#06030E" strokeWidth="4"/>
        <line x1="22" y1="34" x2="22" y2="68" stroke="#06030E" strokeWidth="4"/>
      </g>
    </svg>
  </BgWrapper>
);

// ── Seaside village ──────────────────────────────────────────────────────
const PantaiBg = () => (
  <BgWrapper opacity={0.5}>
    <svg width="100%" height="100%" viewBox="0 0 1200 800" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="sk-p" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2A1240"/><stop offset=".4" stopColor="#5A2050"/>
          <stop offset=".65" stopColor="#C04830"/><stop offset=".85" stopColor="#E07840"/><stop offset="1" stopColor="#0E0820"/>
        </linearGradient>
        <linearGradient id="wt-p" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#603030" stopOpacity=".9"/><stop offset="1" stopColor="#0A0418" stopOpacity="1"/>
        </linearGradient>
        <radialGradient id="sun" cx=".5" cy=".5" r=".5">
          <stop offset="0" stopColor="#FFE08A" stopOpacity=".7"/><stop offset="1" stopColor="#FFE08A" stopOpacity="0"/>
        </radialGradient>
      </defs>
      <rect width="1200" height="500" fill="url(#sk-p)"/>
      <rect y="500" width="1200" height="300" fill="url(#wt-p)"/>
      {/* Sun */}
      <circle cx="600" cy="490" r="160" fill="url(#sun)"/>
      <circle cx="600" cy="490" r="48" fill="#FFE08A" opacity=".85"/>
      {/* Sun reflection on water */}
      <ellipse cx="600" cy="540" rx="80" ry="6" fill="#FFE08A" opacity=".5"/>
      <ellipse cx="600" cy="560" rx="120" ry="4" fill="#FFE08A" opacity=".3"/>
      <ellipse cx="600" cy="580" rx="160" ry="3" fill="#FFE08A" opacity=".2"/>
      {/* Distant mountain */}
      <path d="M 0 470 L 100 420 L 250 460 L 400 410 L 600 450 L 800 420 L 980 460 L 1200 440 L 1200 510 L 0 510 Z" fill="#1A0E2A" opacity=".85"/>
      {/* Boats */}
      <g transform="translate(280 530)" fill="#06030E">
        <path d="M -30 0 Q 0 12 30 0 L 25 8 L -25 8 Z"/>
        <line x1="0" y1="-30" x2="0" y2="0" stroke="#06030E" strokeWidth="2"/>
        <path d="M 0 -30 L 18 -10 L 0 -10 Z"/>
      </g>
      <g transform="translate(850 540) scale(0.8)" fill="#06030E">
        <path d="M -30 0 Q 0 12 30 0 L 25 8 L -25 8 Z"/>
        <line x1="0" y1="-26" x2="0" y2="0" stroke="#06030E" strokeWidth="2"/>
        <path d="M 0 -26 L 16 -8 L 0 -8 Z"/>
      </g>
      {/* Water surface waves */}
      <g stroke="#FFE08A" strokeWidth=".8" opacity=".15" fill="none">
        <path d="M 0 620 Q 100 615 200 620 T 400 620 T 600 620 T 800 620 T 1000 620 T 1200 620"/>
        <path d="M 0 660 Q 100 655 200 660 T 400 660 T 600 660 T 800 660 T 1000 660 T 1200 660"/>
        <path d="M 0 700 Q 100 695 200 700 T 400 700 T 600 700 T 800 700 T 1000 700 T 1200 700"/>
      </g>
      {/* Palm trees */}
      <g transform="translate(100 720)" stroke="#06030E" fill="none" strokeLinecap="round">
        <path d="M 0 0 Q 6 -60 -2 -120 Q 0 -160 -4 -200" strokeWidth="7"/>
        <path d="M -4 -200 Q -30 -218 -55 -200" strokeWidth="4.5"/>
        <path d="M -4 -200 Q 26 -218 50 -200" strokeWidth="4.5"/>
        <path d="M -4 -200 Q -28 -232 -45 -236" strokeWidth="4"/>
        <path d="M -4 -200 Q 24 -232 40 -236" strokeWidth="4"/>
        <path d="M -4 -200 Q -10 -234 -18 -250" strokeWidth="3.5"/>
        <path d="M -4 -200 Q 6 -234 14 -250" strokeWidth="3.5"/>
      </g>
      <g transform="translate(1100 700) scale(-1 1)" stroke="#06030E" fill="none" strokeLinecap="round">
        <path d="M 0 0 Q 6 -55 -2 -110 Q 0 -145 -4 -180" strokeWidth="7"/>
        <path d="M -4 -180 Q -28 -198 -52 -180" strokeWidth="4.5"/>
        <path d="M -4 -180 Q 24 -198 48 -180" strokeWidth="4.5"/>
        <path d="M -4 -180 Q -24 -210 -42 -214" strokeWidth="4"/>
        <path d="M -4 -180 Q 22 -210 38 -214" strokeWidth="4"/>
      </g>
    </svg>
  </BgWrapper>
);

// ── Rice paddy / sawah ───────────────────────────────────────────────────
const SawahBg = () => (
  <BgWrapper opacity={0.42}>
    <svg width="100%" height="100%" viewBox="0 0 1200 800" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="sk-s" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3A2A50"/><stop offset=".5" stopColor="#5A4060"/><stop offset="1" stopColor="#8C7060"/>
        </linearGradient>
        <linearGradient id="md-s" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#5C4838" stopOpacity=".8"/><stop offset="1" stopColor="#1A1208" stopOpacity="1"/>
        </linearGradient>
      </defs>
      <rect width="1200" height="800" fill="url(#sk-s)"/>
      {/* Far mountains */}
      <path d="M 0 380 L 80 310 L 180 350 L 280 270 L 380 320 L 480 250 L 580 300 L 680 220 L 800 280 L 920 240 L 1040 290 L 1200 270 L 1200 800 L 0 800 Z" fill="#2A1A35" opacity=".65"/>
      <path d="M 0 450 L 120 400 L 260 430 L 400 380 L 540 420 L 680 370 L 820 410 L 960 380 L 1100 420 L 1200 410 L 1200 800 L 0 800 Z" fill="#1A1020" opacity=".75"/>
      {/* Distant village dots */}
      {[[280,425],[300,440],[800,400],[820,415]].map(([x,y],k)=>
        <rect key={k} x={x} y={y} width="4" height="6" fill="#06030E"/>)}
      {/* Mist */}
      <ellipse cx="600" cy="450" rx="600" ry="20" fill="#FFE8A0" opacity=".08"/>
      <ellipse cx="600" cy="480" rx="800" ry="14" fill="#FFE8A0" opacity=".06"/>
      {/* Terraced rice fields - curved strips */}
      <g fill="#3A2A18" opacity=".7">
        <path d="M 0 500 Q 600 488 1200 500 L 1200 530 Q 600 518 0 530 Z"/>
        <path d="M 0 545 Q 600 533 1200 545 L 1200 580 Q 600 568 0 580 Z" opacity=".85"/>
      </g>
      <g fill="#1F1408" opacity=".85">
        <path d="M 0 600 Q 600 590 1200 600 L 1200 640 Q 600 628 0 640 Z"/>
        <path d="M 0 660 Q 600 648 1200 660 L 1200 710 Q 600 696 0 710 Z"/>
        <path d="M 0 730 Q 600 720 1200 730 L 1200 800 L 0 800 Z"/>
      </g>
      {/* Reflective water lines */}
      <g stroke="#FFE8A0" strokeWidth=".5" opacity=".15" fill="none">
        <path d="M 100 545 Q 200 540 300 545"/>
        <path d="M 700 558 Q 800 553 900 558"/>
        <path d="M 200 615 Q 400 608 600 615"/>
        <path d="M 700 670 Q 900 665 1100 670"/>
      </g>
      {/* Water buffalo silhouette - mid field */}
      <g transform="translate(440 690)" fill="#06030E">
        <ellipse cx="0" cy="0" rx="32" ry="12"/>
        <ellipse cx="-25" cy="-6" rx="14" ry="10"/>
        <path d="M -36 -10 Q -42 -16 -38 -8" stroke="#06030E" strokeWidth="1.5" fill="none"/>
        <path d="M -32 -12 Q -38 -18 -34 -10" stroke="#06030E" strokeWidth="1.5" fill="none"/>
        <line x1="-15" y1="10" x2="-15" y2="22" stroke="#06030E" strokeWidth="3"/>
        <line x1="-5" y1="10" x2="-5" y2="22" stroke="#06030E" strokeWidth="3"/>
        <line x1="12" y1="10" x2="12" y2="22" stroke="#06030E" strokeWidth="3"/>
        <line x1="22" y1="10" x2="22" y2="22" stroke="#06030E" strokeWidth="3"/>
        <line x1="32" y1="2" x2="42" y2="8" stroke="#06030E" strokeWidth="2"/>
      </g>
      {/* Rice plant tufts in foreground */}
      <g stroke="#06030E" strokeWidth=".6" opacity=".7">
        {[[100,750],[250,780],[420,760],[610,790],[780,755],[920,785],[1080,775]].map(([x,y],k)=>(
          <g key={k} transform={`translate(${x} ${y})`}>
            <line x1="0" y1="0" x2="-3" y2="-10"/><line x1="0" y1="0" x2="3" y2="-10"/><line x1="0" y1="0" x2="0" y2="-12"/>
          </g>
        ))}
      </g>
    </svg>
  </BgWrapper>
);

// ── Jungle rainforest ────────────────────────────────────────────────────
const JungleBg = () => (
  <BgWrapper opacity={0.5}>
    <svg width="100%" height="100%" viewBox="0 0 1200 800" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="sk-j" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1E4A3A"/><stop offset=".45" stopColor="#143228"/><stop offset="1" stopColor="#07140E"/>
        </linearGradient>
        <linearGradient id="ray-j" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#BFF0A8" stopOpacity=".22"/><stop offset="1" stopColor="#BFF0A8" stopOpacity="0"/>
        </linearGradient>
        <linearGradient id="trunk-j" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#081710"/><stop offset=".5" stopColor="#14281C"/><stop offset="1" stopColor="#050F0A"/>
        </linearGradient>
      </defs>
      <rect width="1200" height="800" fill="url(#sk-j)"/>
      {/* God rays through canopy */}
      <g>
        <polygon points="320,-20 380,-20 250,820 90,820" fill="url(#ray-j)"/>
        <polygon points="640,-20 690,-20 770,820 590,820" fill="url(#ray-j)"/>
        <polygon points="930,-20 990,-20 1110,820 880,820" fill="url(#ray-j)"/>
      </g>
      {/* Mist bands */}
      <ellipse cx="600" cy="420" rx="720" ry="44" fill="#BFEFD0" opacity=".05"/>
      <ellipse cx="480" cy="520" rx="640" ry="34" fill="#BFEFD0" opacity=".045"/>
      <ellipse cx="760" cy="610" rx="560" ry="30" fill="#BFEFD0" opacity=".04"/>
      {/* Canopy foliage clusters (top) */}
      <g fill="#0C1E14" opacity=".9">
        <ellipse cx="80" cy="40" rx="160" ry="90"/>
        <ellipse cx="300" cy="20" rx="180" ry="80"/>
        <ellipse cx="540" cy="36" rx="170" ry="86"/>
        <ellipse cx="780" cy="18" rx="190" ry="82"/>
        <ellipse cx="1020" cy="40" rx="180" ry="90"/>
        <ellipse cx="1180" cy="30" rx="150" ry="80"/>
      </g>
      <g fill="#10271A" opacity=".7">
        <ellipse cx="180" cy="90" rx="120" ry="60"/>
        <ellipse cx="430" cy="100" rx="130" ry="56"/>
        <ellipse cx="660" cy="96" rx="120" ry="60"/>
        <ellipse cx="900" cy="104" rx="140" ry="58"/>
      </g>
      {/* Tree trunks with buttress roots */}
      <g>
        <path d="M 160 800 L 150 180 Q 158 165 175 165 Q 192 165 185 180 L 200 800 Q 205 770 220 800 L 215 800 Q 188 740 180 800 Q 172 740 145 800 Z" fill="url(#trunk-j)"/>
        <path d="M 1010 800 L 1002 220 Q 1010 206 1026 206 Q 1042 206 1035 220 L 1048 800 Q 1052 772 1066 800 Q 1040 745 1030 800 Q 1020 748 996 800 Z" fill="url(#trunk-j)"/>
      </g>
      {/* Hanging vines / lianas */}
      <g stroke="#0E2418" strokeWidth="2.5" fill="none" opacity=".85">
        <path d="M 400 0 Q 412 90 402 180 Q 392 260 408 340"/>
        <path d="M 720 0 Q 710 80 722 170 Q 732 250 720 330"/>
        <path d="M 560 0 Q 568 70 558 150"/>
      </g>
      <g fill="#0E2418" opacity=".8">
        {[[402,180],[408,340],[722,170],[720,330],[558,150]].map(([x,y],k)=>(
          <path key={k} d={`M ${x} ${y} q -10 -6 -4 -16 q 8 6 4 16 q 10 -6 4 -16 q -8 6 -4 16`}/>
        ))}
      </g>
      {/* Fireflies / light motes */}
      <g fill="#D8FFA0">
        {[[260,360],[480,300],[640,420],[840,340],[360,480],[760,520],[560,560],[920,460]].map(([x,y],k)=>(
          <circle key={k} cx={x} cy={y} r={2} style={{animation:`twinkle ${2.5+k*0.4}s ease-in-out infinite`, filter:"drop-shadow(0 0 3px #D8FFA0)"}}/>
        ))}
      </g>
      {/* Foreground big leaves (monstera) */}
      <g fill="#0A1A10" opacity=".95">
        <g transform="translate(60 760) rotate(-20)">
          <path d="M 0 0 C -50 -10 -90 -55 -80 -120 C -55 -95 -30 -110 0 -135 C 30 -110 55 -95 80 -120 C 90 -55 50 -10 0 0 Z"/>
        </g>
        <g transform="translate(1150 770) rotate(20) scale(-1,1)">
          <path d="M 0 0 C -50 -10 -90 -55 -80 -120 C -55 -95 -30 -110 0 -135 C 30 -110 55 -95 80 -120 C 90 -55 50 -10 0 0 Z"/>
        </g>
      </g>
      <g stroke="#1A3424" strokeWidth="2" opacity=".55">
        <line x1="40" y1="730" x2="55" y2="650"/>
        <line x1="1140" y1="740" x2="1125" y2="660"/>
      </g>
    </svg>
  </BgWrapper>
);

// ── Batik motif (kawung + parang) ────────────────────────────────────────
const BatikBg = () => (
  <BgWrapper opacity={0.5}>
    <svg width="100%" height="100%" viewBox="0 0 1200 800" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="sk-b" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1A0E2A"/><stop offset=".5" stopColor="#2A1245"/><stop offset="1" stopColor="#1A0824"/>
        </linearGradient>
        <pattern id="kawung" x="0" y="0" width="100" height="100" patternUnits="userSpaceOnUse">
          <g fill="none" stroke="#DAA520" strokeWidth=".7" opacity=".42">
            <circle cx="25" cy="25" r="18"/>
            <circle cx="75" cy="25" r="18"/>
            <circle cx="25" cy="75" r="18"/>
            <circle cx="75" cy="75" r="18"/>
            <circle cx="50" cy="50" r="18"/>
            <circle cx="0" cy="50" r="18"/>
            <circle cx="100" cy="50" r="18"/>
            <circle cx="50" cy="0" r="18"/>
            <circle cx="50" cy="100" r="18"/>
          </g>
          <g fill="#DAA520" opacity=".4">
            <circle cx="25" cy="25" r="1.5"/>
            <circle cx="75" cy="25" r="1.5"/>
            <circle cx="25" cy="75" r="1.5"/>
            <circle cx="75" cy="75" r="1.5"/>
            <circle cx="50" cy="50" r="1.5"/>
          </g>
          {/* Floral accents */}
          <g fill="#DAA520" opacity=".25">
            <path d="M 50 25 Q 55 20 50 15 Q 45 20 50 25"/>
            <path d="M 50 75 Q 55 70 50 65 Q 45 70 50 75"/>
            <path d="M 0 25 Q 5 20 0 15"/>
            <path d="M 100 25 Q 95 20 100 15"/>
          </g>
        </pattern>
      </defs>
      <rect width="1200" height="800" fill="url(#sk-b)"/>
      <rect width="1200" height="800" fill="url(#kawung)"/>
      {/* Border decorations */}
      <g stroke="#DAA520" fill="none" strokeWidth="1" opacity=".5">
        <line x1="0" y1="40" x2="1200" y2="40"/>
        <line x1="0" y1="760" x2="1200" y2="760"/>
        {/* Top border medallion sequence */}
        {[100,300,500,700,900,1100].map((x,k)=>(
          <g key={k} transform={`translate(${x} 40)`}>
            <circle r="5"/><circle r="2" fill="#DAA520"/>
            <path d="M -14 0 L -8 -3 L -8 3 Z" fill="#DAA520"/>
            <path d="M 14 0 L 8 -3 L 8 3 Z" fill="#DAA520"/>
          </g>
        ))}
        {[100,300,500,700,900,1100].map((x,k)=>(
          <g key={k} transform={`translate(${x} 760)`}>
            <circle r="5"/><circle r="2" fill="#DAA520"/>
            <path d="M -14 0 L -8 -3 L -8 3 Z" fill="#DAA520"/>
            <path d="M 14 0 L 8 -3 L 8 3 Z" fill="#DAA520"/>
          </g>
        ))}
      </g>
    </svg>
  </BgWrapper>
);

// ── Plain ────────────────────────────────────────────────────────────────
const PlainBg = () => (
  <BgWrapper opacity={1}>
    <div style={{
      position:"absolute", inset:0,
      background: "radial-gradient(ellipse at 50% 30%, #1E1230 0%, transparent 50%), radial-gradient(ellipse at 50% 70%, #0E0820 0%, transparent 50%), linear-gradient(180deg, #0A0815 0%, #060410 100%)",
    }}/>
  </BgWrapper>
);

const BACKGROUNDS = {
  kampung: { Comp: KampungBg, key: "bg_kampung" },
  pantai:  { Comp: PantaiBg,  key: "bg_pantai" },
  sawah:   { Comp: SawahBg,   key: "bg_sawah" },
  jungle:  { Comp: JungleBg,  key: "bg_jungle" },
  batik:   { Comp: BatikBg,   key: "bg_batik" },
  plain:   { Comp: PlainBg,   key: "bg_plain" },
};

/* ════════════════════════════════════════════════════════════════════════
   MARBLE RENDERERS — each marble style is a render function
════════════════════════════════════════════════════════════════════════ */

const renderGlass = (palette, sz) => {
  const [hi, mid, dk] = palette;
  return (
    <div style={{
      width: sz, height: sz, borderRadius: "50%", flexShrink: 0, position: "relative",
      background: `radial-gradient(circle at 30% 25%, ${hi} 0%, ${mid} 45%, ${dk} 100%)`,
      boxShadow: `inset -1px -1px 1.5px ${dk}, 0 1px 2px rgba(0,0,0,.6)`,
    }}>
      <div style={{
        position: "absolute", top: "12%", left: "18%", width: "38%", height: "32%",
        borderRadius: "50%", background: `linear-gradient(135deg, ${hi}cc, transparent)`,
        pointerEvents: "none",
      }}/>
    </div>
  );
};

const renderSaga = (palette, sz) => (
  <div style={{
    width: sz, height: sz * 0.85, borderRadius: "50%", flexShrink: 0, position: "relative",
    background: `radial-gradient(circle at 40% 30%, #FF3530 0%, #C71010 50%, #6B0000 85%)`,
    boxShadow: `inset -1px -1px 1.5px #4A0000, 0 1px 2px rgba(0,0,0,.7)`,
  }}>
    {/* black eye spot (characteristic of saga seeds) */}
    <div style={{
      position: "absolute", bottom: "12%", left: "40%", width: "26%", height: "26%",
      borderRadius: "50%", background: "#0A0000",
      boxShadow: "inset -0.5px -0.5px 1px #2A0000",
    }}/>
    {/* highlight */}
    <div style={{
      position: "absolute", top: "10%", left: "18%", width: "32%", height: "26%",
      borderRadius: "50%", background: "linear-gradient(135deg, #FFB0B0cc, transparent)",
      pointerEvents: "none",
    }}/>
  </div>
);

const renderCowrie = (palette, sz, idx) => {
  // Slight blue tint for P2 holes
  const tint = idx >= 8 && idx <= 14 ? "#E0E8F0" : "#F5E6D3";
  const dk = idx >= 8 && idx <= 14 ? "#8090A8" : "#8B7355";
  return (
    <div style={{
      width: sz * 1.15, height: sz * 0.85, flexShrink: 0, position: "relative",
      borderRadius: "50% / 60% 60% 40% 40%",
      background: `radial-gradient(ellipse at 50% 30%, ${tint} 0%, ${tint} 40%, ${dk}88 100%)`,
      boxShadow: `inset 0 -1px 2px ${dk}, 0 1px 2px rgba(0,0,0,.5)`,
    }}>
      {/* characteristic slit on top */}
      <div style={{
        position: "absolute", top: "30%", left: "47%", width: "8%", height: "45%",
        background: `linear-gradient(90deg, transparent, ${dk}cc 50%, transparent)`,
        borderRadius: "50%",
      }}/>
      {/* highlight */}
      <div style={{
        position: "absolute", top: "12%", left: "20%", width: "30%", height: "28%",
        borderRadius: "50%", background: `linear-gradient(135deg, #FFFFFFcc, transparent)`,
        pointerEvents: "none",
      }}/>
    </div>
  );
};

const renderPearl = (palette, sz, idx) => {
  const isP1 = idx < 7;
  const tint = isP1 ? ["#FFF8F2", "#F0E6E0", "#C8B8B0"] : ["#F2F8FF", "#E0E8F0", "#B0B8C8"];
  const irid = isP1 ? "#FFE0E8" : "#E0E8FF";
  return (
    <div style={{
      width: sz, height: sz, borderRadius: "50%", flexShrink: 0, position: "relative",
      background: `radial-gradient(circle at 30% 25%, ${tint[0]} 0%, ${tint[1]} 50%, ${tint[2]} 100%)`,
      boxShadow: `inset -1px -1px 2px ${tint[2]}, 0 1px 2px rgba(0,0,0,.5), 0 0 6px ${irid}66`,
    }}>
      {/* iridescent highlight */}
      <div style={{
        position: "absolute", top: "8%", left: "12%", width: "44%", height: "34%",
        borderRadius: "50%",
        background: `linear-gradient(135deg, ${irid}cc, ${tint[0]}80 50%, transparent)`,
        pointerEvents: "none",
      }}/>
    </div>
  );
};

const renderGem = (palette, sz) => {
  const [hi, mid, dk] = palette;
  return (
    <div style={{
      width: sz * 1.05, height: sz * 1.05, flexShrink: 0, position: "relative",
      clipPath: "polygon(50% 0%, 100% 25%, 100% 75%, 50% 100%, 0% 75%, 0% 25%)",
      background: `linear-gradient(135deg, ${hi} 0%, ${mid} 50%, ${dk} 100%)`,
      filter: `drop-shadow(0 1px 2px rgba(0,0,0,.6))`,
    }}>
      {/* upper facet */}
      <div style={{
        position: "absolute", inset: 0,
        clipPath: "polygon(50% 0%, 100% 25%, 50% 50%, 0% 25%)",
        background: `linear-gradient(180deg, ${hi}, ${mid}80)`,
        pointerEvents: "none",
      }}/>
      {/* center sparkle */}
      <div style={{
        position: "absolute", top: "35%", left: "40%", width: "20%", height: "20%",
        borderRadius: "50%", background: `radial-gradient(circle, #FFFFFFee, transparent)`,
        pointerEvents: "none",
      }}/>
    </div>
  );
};

const renderMetal = (palette, sz, idx) => {
  const isP1 = idx < 7;
  const [hi, mid, dk] = isP1
    ? ["#FFF1B8", "#E8B84B", "#7A5410"]   // gold
    : ["#F2F6FA", "#BBC4CE", "#5E666E"];  // silver
  return (
    <div style={{
      width: sz, height: sz, borderRadius: "50%", flexShrink: 0, position: "relative",
      background: `radial-gradient(circle at 32% 26%, ${hi} 0%, ${mid} 50%, ${dk} 100%)`,
      boxShadow: `inset -1.5px -1.5px 2px ${dk}, inset 1px 1px 1px ${hi}, 0 1px 2px rgba(0,0,0,.6)`,
    }}>
      {/* sharp metallic glint */}
      <div style={{
        position: "absolute", top: "14%", left: "22%", width: "30%", height: "22%",
        borderRadius: "50%", background: hi, opacity: 0.95, pointerEvents: "none",
      }}/>
      {/* reflected lower sheen */}
      <div style={{
        position: "absolute", bottom: "16%", right: "20%", width: "26%", height: "16%",
        borderRadius: "50%", background: `${hi}88`, pointerEvents: "none",
      }}/>
    </div>
  );
};

const MARBLE_RENDERERS = {
  glass:  { render: renderGlass,  name: "mb_glass" },
  saga:   { render: renderSaga,   name: "mb_saga" },
  cowrie: { render: renderCowrie, name: "mb_cowrie" },
  pearl:  { render: renderPearl,  name: "mb_pearl" },
  gem:    { render: renderGem,    name: "mb_gem" },
  metal:  { render: renderMetal,  name: "mb_metal" },
};

/* ════════════════════════════════════════════════════════════════════════
   SVG DECORATIONS
════════════════════════════════════════════════════════════════════════ */

const CornerOrnament = ({ rot = 0, color = "#DAA520", size = 32, opacity = 0.55 }) => (
  <svg width={size} height={size} viewBox="0 0 40 40" fill="none"
       style={{ transform: `rotate(${rot}deg)`, position: "absolute", opacity, pointerEvents: "none" }}>
    <path d="M 0 20 Q 0 0 20 0" stroke={color} strokeWidth="1.2"/>
    <path d="M 5 20 Q 5 5 20 5" stroke={color} strokeWidth="0.7" opacity="0.7"/>
    <circle cx="0" cy="20" r="1.5" fill={color}/>
    <circle cx="20" cy="0" r="1.5" fill={color}/>
    <circle cx="10" cy="10" r="1.2" fill={color} opacity="0.8"/>
    <path d="M 14 4 Q 18 0 22 4 Q 18 8 14 4 Z" fill={color} opacity="0.65"/>
    <path d="M 4 14 Q 0 18 4 22 Q 8 18 4 14 Z" fill={color} opacity="0.65"/>
    <circle cx="18" cy="18" r="2" stroke={color} strokeWidth="0.6" fill="none" opacity="0.7"/>
    <circle cx="18" cy="18" r="0.8" fill={color} opacity="0.7"/>
  </svg>
);

const Divider = ({ color = "#DAA520", opacity = 0.45 }) => (
  <svg width="100%" height="14" viewBox="0 0 400 14" preserveAspectRatio="none" style={{ opacity }}>
    <line x1="0" y1="7" x2="170" y2="7" stroke={color} strokeWidth="0.6"/>
    <line x1="230" y1="7" x2="400" y2="7" stroke={color} strokeWidth="0.6"/>
    <g transform="translate(200 7)">
      <circle r="5.5" stroke={color} strokeWidth="0.9" fill="none"/>
      <circle r="2" fill={color}/>
      <path d="M -16 0 L -10 -3 L -10 3 Z" fill={color} opacity="0.8"/>
      <path d="M 16 0 L 10 -3 L 10 3 Z" fill={color} opacity="0.8"/>
    </g>
  </svg>
);

const TitleFlourish = ({ color = "#DAA520" }) => (
  <svg width="180" height="18" viewBox="0 0 180 18" fill="none" style={{ opacity: 0.6 }}>
    <line x1="10" y1="9" x2="70" y2="9" stroke={color} strokeWidth="0.6"/>
    <line x1="110" y1="9" x2="170" y2="9" stroke={color} strokeWidth="0.6"/>
    <g transform="translate(90 9)">
      <path d="M -16 0 Q -8 -8 0 0 Q 8 -8 16 0 Q 8 8 0 0 Q -8 8 -16 0" stroke={color} strokeWidth="0.7" fill="none"/>
      <circle r="1.8" fill={color}/>
      <circle cx="-16" cy="0" r="1.2" fill={color}/>
      <circle cx="16" cy="0" r="1.2" fill={color}/>
    </g>
  </svg>
);

/* ════════════════════════════════════════════════════════════════════════
   SEED DISPLAY (uses marble renderer)
════════════════════════════════════════════════════════════════════════ */

function SeedDots({ count, idx, active, marbleStyle, sizes }) {
  if (!count) return null;
  const max = Math.min(count, 14);
  const palette = SC_DEFAULT[idx] || ["#F5E6D3", "#DAA520", "#7B5000"];
  const sz = count > 12 ? sizes.tiny : count > 8 ? sizes.small : count > 5 ? sizes.med : sizes.large;
  const renderer = MARBLE_RENDERERS[marbleStyle]?.render || renderGlass;

  return (
    <div style={{
      display: "flex", flexWrap: "wrap", justifyContent: "center", alignItems: "center",
      gap: 2, padding: 3, width: "100%", height: "100%",
    }}>
      {Array.from({ length: max }).map((_, k) => (
        <div key={k} style={{
          animation: active ? `pop .32s ease ${k * .025}s both` : "none",
          filter: active ? `drop-shadow(0 0 3px ${palette[1]})` : "none",
        }}>
          {renderer(palette, sz, idx)}
        </div>
      ))}
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════════════
   HOLE & STORE COMPONENTS
════════════════════════════════════════════════════════════════════════ */

function Hole({ idx, count, activeHi, activeType, canClick, isPreviewDest, isLastMove, isWildcard, onClick, onHover, onLeave, theme, marbleStyle, scale = 1 }) {
  const isAct = activeHi === idx;
  const glowAnim =
    isAct && activeType === "cap" ? "capFx" :
    isAct && activeType === "relay" ? "relayFx" :
    isAct ? "glowB" : "none";
  const borderC =
    isAct ? theme.accent2 :
    isWildcard ? "#FFFFFFcc" :
    isPreviewDest ? `${theme.accent}99` :
    (canClick && count) ? theme.holeBorder : theme.holeBorderDim;

  const baseSize = 56 * scale;
  return (
    <button
      disabled={!canClick || !count}
      onClick={() => canClick && count && onClick(idx)}
      onMouseEnter={() => onHover?.(idx)}
      onMouseLeave={() => onLeave?.()}
      style={{
        width: baseSize, height: baseSize, borderRadius: "50%", flexShrink: 0, padding: 0,
        background: isAct ? theme.holeBgAct : theme.holeBg,
        border: `2px solid ${borderC}`,
        cursor: canClick && count ? "pointer" : "default",
        position: "relative", display: "flex", alignItems: "center", justifyContent: "center",
        animation: isAct ? `${glowAnim} .85s ease-in-out infinite` :
                   isWildcard ? "wcGlow 2.4s linear infinite" :
                   isPreviewDest ? "previewPulse 1.4s ease-in-out infinite" : "none",
        boxShadow: "inset 0 2px 7px rgba(0,0,0,.8)",
        transition: "border-color .2s, background .25s",
      }}
    >
      <SeedDots
        count={count} idx={idx} active={isAct} marbleStyle={marbleStyle}
        sizes={{ tiny: 6 * scale, small: 7 * scale, med: 8 * scale, large: 9 * scale }}
      />
      {count > 0 && (
        <span style={{
          position: "absolute", bottom: 1, left: "50%", transform: "translateX(-50%)",
          fontSize: Math.max(7, 8 * scale), fontFamily: "'Cinzel', serif", fontWeight: 700, lineHeight: 1,
          color: isAct ? theme.accent2 : "#604020",
          textShadow: "0 1px 2px rgba(0,0,0,.95)", pointerEvents: "none",
        }}>{count}</span>
      )}
      {isLastMove && !isAct && !isWildcard && (
        <div style={{
          position: "absolute", top: -4, left: "50%", transform: "translateX(-50%)",
          width: 4, height: 4, borderRadius: "50%", background: theme.accent,
          animation: "lastMovePulse 1.5s ease-in-out infinite", pointerEvents: "none",
        }}/>
      )}
      {isWildcard && (
        <>
          {/* spinning rainbow orb (the magic marble) */}
          <div style={{
            position: "absolute", top: "50%", left: "50%",
            width: 15 * scale, height: 15 * scale, borderRadius: "50%", zIndex: 3,
            background: "conic-gradient(from 0deg,#ff5e62,#ffd452,#5effa3,#5ed0ff,#d05eff,#ff5e62)",
            boxShadow: "0 0 8px 2px rgba(255,255,255,.65)",
            border: "1px solid rgba(255,255,255,.8)",
            animation: "wcSpin 2.5s linear infinite", pointerEvents: "none",
          }}/>
          {/* sparkle badge */}
          <div style={{
            position: "absolute", top: -8, left: "50%", zIndex: 4,
            fontSize: Math.max(9, 11 * scale), animation: "wcBadge 1.4s ease-in-out infinite",
            pointerEvents: "none", filter: "drop-shadow(0 0 3px #fff)",
          }}>✨</div>
        </>
      )}
    </button>
  );
}

function Store({ count, player, active, theme, marbleStyle, burst, scale = 1 }) {
  const isP1 = player === 1;
  const accent = isP1 ? theme.p1 : theme.p2;
  const palette = SC_DEFAULT[isP1 ? 3 : 8];

  const w = 72 * scale, h = 148 * scale;

  return (
    <div style={{ position: "relative" }}>
      <div style={{
        width: w, height: h, borderRadius: w / 2,
        background: active ? theme.storeBgAct : theme.storeBg,
        border: `3px solid ${active ? theme.accent2 : accent}`,
        display: "flex", flexDirection: "column",
        alignItems: "center", justifyContent: "center", gap: 6,
        boxShadow: active
          ? `0 0 32px 12px ${accent}aa, inset 0 2px 14px rgba(0,0,0,.8)`
          : `inset 0 2px 14px rgba(0,0,0,.8), 0 0 10px ${accent}33`,
        animation: active ? "storeGlow 1s ease-in-out infinite" : "none",
        transition: "all .3s", position: "relative", overflow: "hidden",
      }}>
        <div style={{
          position: "absolute", inset: 5, borderRadius: w / 2 - 5, pointerEvents: "none",
          border: `1px solid ${accent}40`,
        }}/>
        <div style={{
          fontSize: 22 * scale, fontWeight: 700, fontFamily: "'Cinzel', serif",
          color: active ? theme.accent2 : accent,
          textShadow: `0 0 10px ${accent}80, 0 2px 3px rgba(0,0,0,.7)`,
          zIndex: 1,
        }}>{count}</div>
        <div style={{
          display: "flex", flexWrap: "wrap", justifyContent: "center",
          gap: 2, padding: "0 8px", maxWidth: 60 * scale, zIndex: 1,
        }}>
          {Array.from({ length: Math.min(count, 14) }).map((_, k) => {
            const renderer = MARBLE_RENDERERS[marbleStyle]?.render || renderGlass;
            return <div key={k}>{renderer(palette, 6.5 * scale, isP1 ? 3 : 8)}</div>;
          })}
        </div>
      </div>
      {/* capture burst */}
      {burst && (
        <div style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
          {Array.from({ length: 8 }).map((_, k) => {
            const angle = (k / 8) * Math.PI * 2;
            return (
              <div key={`${burst}-${k}`} style={{
                position: "absolute", left: "50%", top: "50%",
                width: 6, height: 6, borderRadius: "50%",
                background: `radial-gradient(circle, ${theme.accent2}, ${accent})`,
                boxShadow: `0 0 8px ${accent}`,
                animation: `burstUp .7s ease-out forwards`,
                ["--dx"]: `${Math.cos(angle) * 50}px`,
                ["--dy"]: `${Math.sin(angle) * 50}px`,
                marginLeft: -3, marginTop: -3,
              }}/>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════════════
   PANELS
════════════════════════════════════════════════════════════════════════ */

function ScorePanel({ label, score, active, accent, align }) {
  return (
    <div style={{
      flex: 1, padding: "9px 12px", borderRadius: 12, transition: "all .3s",
      background: active ? `linear-gradient(135deg, ${accent}22, ${accent}08)` : "linear-gradient(135deg, #060404, #030202)",
      border: `1.5px solid ${active ? accent : accent + "22"}`,
      textAlign: align || "left",
    }}>
      <div style={{ fontSize: 9, color: accent, fontFamily: "'Cinzel', serif", letterSpacing: 2 }}>{label}</div>
      <div style={{
        fontSize: 26, fontWeight: 700, color: accent,
        fontFamily: "'Cinzel', serif", lineHeight: 1.1,
        textShadow: active ? `0 0 16px ${accent}80` : "none",
      }}>{score}</div>
      {active && (
        <div style={{
          width: 5, height: 5, borderRadius: "50%", background: accent,
          marginTop: 2, marginLeft: align === "right" ? "auto" : 0,
          animation: "bob 1.5s ease-in-out infinite",
          boxShadow: `0 0 8px ${accent}`,
        }}/>
      )}
    </div>
  );
}

function StatsRow({ moves, p1Cap, p2Cap, longestRelay, wc, wcCap, t, theme }) {
  const Item = ({ label, value, color }) => (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", flex: 1, minWidth: 0 }}>
      <div style={{ fontSize: 8, color: "#7A5028", fontFamily: "'Cinzel', serif", letterSpacing: 1.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "100%" }}>{label}</div>
      <div style={{ fontSize: 13, fontWeight: 600, color, fontFamily: "'Cormorant Garamond', serif" }}>{value}</div>
    </div>
  );
  return (
    <div style={{
      display: "flex", width: "100%", maxWidth: 570, gap: 6,
      padding: "6px 12px", background: "rgba(0,0,0,.35)", borderRadius: 10,
      border: "1px solid rgba(218,165,32,.12)",
    }}>
      <Item label={t("moves")} value={moves} color={theme.accent}/>
      <Item label={`P1 ${t("caps")}`} value={p1Cap} color={theme.p1}/>
      <Item label={`P2 ${t("caps")}`} value={p2Cap} color={theme.p2}/>
      <Item label={t("chain")} value={longestRelay} color={theme.accent2}/>
      <Item label={`✨ ${t("wc_label")}`} value={`${wc}/${wcCap}`} color="#9ED8C0"/>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════════════
   GAME SCREEN
════════════════════════════════════════════════════════════════════════ */

function GameScreen({ settings, updateSettings, onMenu, onGameOver, t, scale }) {
  const { boardStyle, marbleStyle, difficulty, sound, music } = settings;
  const theme = BOARD_STYLES[boardStyle];
  const mode = settings._mode;
  const wcCap = WC_CAP[difficulty];

  const bRef = useRef(mkBoard());
  const phRef = useRef("playing");
  const timerRef = useRef(null);
  const wcRef = useRef(new Set());       // hole indices currently holding a wildcard
  const wcSpawnedRef = useRef(0);        // total wildcards spawned this game

  const fresh = () => ({
    board: mkBoard(), player: 1, phase: "playing",
    hi: -1, hType: "", msg: t("p_choose", 1),
    moves: 0, p1Cap: 0, p2Cap: 0, longestRelay: 0, lastMove: -1, burst: 0,
    wildcards: [], wcSpawned: 0,
  });

  const [st, setSt] = useState(fresh);
  const [preview, setPreview] = useState(-1);
  const up = (patch) => setSt(s => ({ ...s, ...patch }));

  // Rotating proverb
  const [proverbIdx, setProverbIdx] = useState(() => Math.floor(Math.random() * PROVERBS.length));
  useEffect(() => {
    const id = setInterval(() => setProverbIdx(i => (i + 1) % PROVERBS.length), 8000);
    return () => clearInterval(id);
  }, []);
  const proverb = PROVERBS[proverbIdx % PROVERBS.length][settings.lang] || PROVERBS[0].en;

  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current); }, []);
  useEffect(() => { audioEnabled = sound; }, [sound]);

  // Re-translate active message when language changes
  useEffect(() => {
    if (st.phase !== "playing") return;
    if (st.msg.includes("Pemain") || st.msg.includes("Player") || st.msg.includes("Komputer") || st.msg.includes("Computer")) {
      const np = st.player;
      const newMsg = np === 1 ? t("p_choose", 1) : (mode === "ai" ? t("thinking") : t("p_choose", 2));
      up({ msg: newMsg });
    }
  }, [settings.lang]); // eslint-disable-line

  const onHover = idx => {
    if (st.phase !== "playing") { setPreview(-1); return; }
    if (wcRef.current.has(idx)) { setPreview(-1); return; } // wildcard outcome is random
    const canP1 = st.player === 1 && P1H.includes(idx) && st.board[idx] > 0;
    const canP2 = st.player === 2 && mode === "human" && P2H.includes(idx) && st.board[idx] > 0;
    if (!canP1 && !canP2) { setPreview(-1); return; }
    const { steps } = computeMove(st.board, idx, st.player);
    setPreview(steps[steps.length - 1].hi);
  };
  const onLeave = () => setPreview(-1);

  // Resolve a move from `idx`, triggering any wildcard sitting in that hole first
  const playFrom = (board, idx, player) => {
    let wb = [...board];
    let wcStep = null;
    if (wcRef.current.has(idx)) {
      const eff = WC_EFFECTS[Math.floor(Math.random() * WC_EFFECTS.length)];
      wb[idx] = applyWC(eff, wb[idx]);
      wcRef.current.delete(idx);
      wcStep = { eff, snapshot: [...wb], idx };
    }
    const res = computeMove(wb, idx, player);
    let steps = res.steps;
    if (wcStep) steps = [{ board: wcStep.snapshot, hi: idx, type: "wildcard", eff: wcStep.eff }, ...res.steps];
    return { ...res, steps };
  };

  const endGame = board => {
    const fb = collectAll(board);
    bRef.current = fb; phRef.current = "over";
    const w = fb[P1S] > fb[P2S] ? 1 : fb[P2S] > fb[P1S] ? 2 : 0;
    up({ board: fb, phase: "over", hi: -1, hType: "" });
    if (w === 1) sfx.win();
    else if (w === 2 && mode === "ai") sfx.lose();
    else sfx.win();
    timerRef.current = setTimeout(() => onGameOver(w, fb[P1S], fb[P2S], st.moves, st.p1Cap, st.p2Cap), 1000);
  };

  const animate = (steps, onDone) => {
    phRef.current = "anim"; up({ phase: "anim" });
    let i = 0;
    const tick = () => {
      if (i >= steps.length) { onDone(); return; }
      const s = steps[i++];
      if (s.type === "wildcard") {
        sfx.wildcard();
        setSt(prev => ({
          ...prev, board: s.board, hi: s.hi, hType: "wildcard", burst: Date.now(),
          wildcards: prev.wildcards.filter(x => x !== s.hi), msg: t(WC_MSG_KEY[s.eff]),
        }));
        timerRef.current = setTimeout(tick, 780); // pause to read the effect
        return;
      }
      if (s.type === "sow") (s.hi === P1S || s.hi === P2S) ? sfx.store() : sfx.sow();
      else if (s.type === "cap") { sfx.capture(); setSt(prev => ({ ...prev, burst: Date.now() })); }
      else if (s.type === "relay") sfx.relay();
      else if (s.type === "pick") sfx.pick();
      up({ board: s.board, hi: s.hi, hType: s.type });
      timerRef.current = setTimeout(tick, 105);
    };
    timerRef.current = setTimeout(tick, 30);
  };

  const finish = (result, fb, player, mvData) => {
    phRef.current = "playing"; bRef.current = fb;

    // remove wildcards that now sit on empty holes (e.g. captured)
    for (const idx of [...wcRef.current]) if (!fb[idx]) wcRef.current.delete(idx);

    const newStats = {
      moves: st.moves + 1,
      p1Cap: st.p1Cap + (player === 1 ? mvData.captures : 0),
      p2Cap: st.p2Cap + (player === 2 ? mvData.captures : 0),
      longestRelay: Math.max(st.longestRelay, mvData.relays),
      lastMove: mvData.startIdx,
    };
    if (isGameOver(fb)) { up({ ...newStats, wildcards: [...wcRef.current] }); endGame(fb); return; }

    // base turn flow
    let np, baseMsg, extra = false;
    if (result === "extra") {
      extra = true; np = player;
      baseMsg = player === 1 ? t("extra_p", 1) : (mode === "ai" ? t("extra_c") : t("extra_p", 2));
      sfx.extra();
    } else {
      np = player === 1 ? 2 : 1;
      baseMsg = np === 1 ? t("p_choose", 1) : (mode === "ai" ? t("thinking") : t("p_choose", 2));
    }

    // maybe spawn a wildcard
    let spawnMsg = null;
    if (wcSpawnedRef.current < wcCap && Math.random() < WC_CHANCE[difficulty]) {
      const eligible = [...P1H, ...P2H].filter(i => fb[i] > 0 && !wcRef.current.has(i));
      if (eligible.length) {
        wcRef.current.add(eligible[Math.floor(Math.random() * eligible.length)]);
        wcSpawnedRef.current++;
        spawnMsg = t("wc_appear");
      }
    }

    up({
      ...newStats, player: np, phase: "playing", hi: -1, hType: "",
      msg: spawnMsg || baseMsg,
      wildcards: [...wcRef.current], wcSpawned: wcSpawnedRef.current,
    });

    if (mode === "ai" && np === 2)
      timerRef.current = setTimeout(() => { if (phRef.current === "playing") triggerAI(bRef.current); }, extra ? 850 : 1050);
  };

  const triggerAI = board => {
    const pick = AI[difficulty](board);
    if (pick < 0) { endGame(board); return; }
    const { steps, result, finalBoard, captures, relays } = playFrom(board, pick, 2);
    animate(steps, () => finish(result, finalBoard, 2, { startIdx: pick, captures, relays }));
  };

  const handleClick = idx => {
    if (phRef.current !== "playing") return;
    if (!bRef.current[idx]) return;
    setPreview(-1); sfx.click();
    const { steps, result, finalBoard, captures, relays } = playFrom(bRef.current, idx, st.player);
    animate(steps, () => finish(result, finalBoard, st.player, { startIdx: idx, captures, relays }));
  };

  const reset = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    bRef.current = mkBoard(); phRef.current = "playing";
    wcRef.current = new Set(); wcSpawnedRef.current = 0;
    setPreview(-1); setSt(fresh()); sfx.click();
  };

  const p1Can = st.phase === "playing" && st.player === 1;
  const p2Can = st.phase === "playing" && st.player === 2 && mode === "human";
  const msgC =
    st.hType === "cap" ? "#FF8C2A" :
    st.hType === "relay" ? "#FFE088" :
    st.player === 2 && mode === "ai" ? theme.p2 : theme.p1;

  const sx = scale;
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10, width: "100%" }}>

      {/* Score row */}
      <div style={{ display: "flex", width: "100%", maxWidth: 570, gap: 9, alignItems: "stretch" }}>
        <ScorePanel
          label={mode === "ai" ? t("computer") : `${t("player")} 2`}
          score={st.board[P2S]} active={st.player === 2} accent={theme.p2}
        />
        <div style={{
          flex: 2.4, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
          padding: "6px 12px", background: "rgba(0,0,0,.45)", borderRadius: 12,
          border: `1px solid ${theme.accent}33`, textAlign: "center", gap: 3, minHeight: 50,
        }}>
          <div style={{
            fontSize: 12, color: msgC, fontFamily: "'Cormorant Garamond', serif",
            fontStyle: "italic", fontWeight: 500, lineHeight: 1.4, transition: "color .3s",
          }}>{st.msg}</div>
          <div key={proverbIdx} style={{
            fontSize: 10, color: `${theme.accent}aa`, fontFamily: "'Cormorant Garamond', serif",
            fontStyle: "italic", lineHeight: 1.3, animation: "fadeIn .9s ease", maxWidth: "100%",
          }}>❝ {proverb} ❞</div>
        </div>
        <ScorePanel
          label={`${t("player")} 1`} score={st.board[P1S]} active={st.player === 1}
          accent={theme.p1} align="right"
        />
      </div>

      {/* Stats */}
      <StatsRow moves={st.moves} p1Cap={st.p1Cap} p2Cap={st.p2Cap} longestRelay={st.longestRelay}
        wc={st.wcSpawned} wcCap={wcCap} t={t} theme={theme}/>

      {/* Board */}
      <div style={{
        display: "grid", gridTemplateColumns: "auto 1fr auto", gridTemplateRows: "auto auto",
        gap: `${10 * sx}px ${10 * sx}px`,
        background: theme.bg, border: `3px solid ${theme.border}`,
        borderRadius: 32 * sx, padding: `${18 * sx}px ${14 * sx}px`,
        boxShadow: `0 10px 50px rgba(0,0,0,.95), inset 0 1px 12px ${theme.accent}1F, inset 0 -1px 8px rgba(0,0,0,.6), 0 0 0 1px ${theme.accent}30`,
        position: "relative",
      }}>
        <div style={{
          position: "absolute", inset: 0, borderRadius: 29 * sx, pointerEvents: "none",
          background: `repeating-linear-gradient(168deg, transparent 0, transparent 9px, ${theme.grain} 9px, ${theme.grain} 10px)`,
        }}/>
        <div style={{
          position: "absolute", inset: 5, borderRadius: 27 * sx, pointerEvents: "none",
          border: `1px solid ${theme.accent}28`,
        }}/>
        {/* Corner ornaments */}
        <div style={{ position: "absolute", top: 8, left: 8 }}><CornerOrnament rot={0} color={theme.accent}/></div>
        <div style={{ position: "absolute", top: 8, right: 8 }}><CornerOrnament rot={90} color={theme.accent}/></div>
        <div style={{ position: "absolute", bottom: 8, left: 8 }}><CornerOrnament rot={270} color={theme.accent}/></div>
        <div style={{ position: "absolute", bottom: 8, right: 8 }}><CornerOrnament rot={180} color={theme.accent}/></div>

        <div style={{ gridColumn: 1, gridRow: "1/3", display: "flex", alignItems: "center", paddingRight: 2, zIndex: 1 }}>
          <Store count={st.board[P2S]} player={2} active={st.hi === P2S}
            theme={theme} marbleStyle={marbleStyle} scale={sx}
            burst={st.hType === "cap" && st.player === 2 ? st.burst : 0}/>
        </div>

        <div style={{ gridColumn: 2, gridRow: 1, display: "flex", gap: 6 * sx, alignItems: "center", justifyContent: "center", paddingBottom: 6, zIndex: 1 }}>
          {[14, 13, 12, 11, 10, 9, 8].map(i => (
            <Hole key={i} idx={i} count={st.board[i]} activeHi={st.hi} activeType={st.hType}
              canClick={p2Can} isPreviewDest={preview === i && preview !== -1} isLastMove={st.lastMove === i}
              isWildcard={st.wildcards.includes(i)}
              onClick={handleClick} onHover={onHover} onLeave={onLeave}
              theme={theme} marbleStyle={marbleStyle} scale={sx}/>
          ))}
        </div>

        <div style={{ gridColumn: 2, gridRow: "1/3", alignSelf: "center", zIndex: 2, pointerEvents: "none", width: "100%" }}>
          <Divider color={theme.accent} opacity={0.42}/>
        </div>

        <div style={{ gridColumn: 2, gridRow: 2, display: "flex", gap: 6 * sx, alignItems: "center", justifyContent: "center", paddingTop: 6, zIndex: 1 }}>
          {[0, 1, 2, 3, 4, 5, 6].map(i => (
            <Hole key={i} idx={i} count={st.board[i]} activeHi={st.hi} activeType={st.hType}
              canClick={p1Can} isPreviewDest={preview === i && preview !== -1} isLastMove={st.lastMove === i}
              isWildcard={st.wildcards.includes(i)}
              onClick={handleClick} onHover={onHover} onLeave={onLeave}
              theme={theme} marbleStyle={marbleStyle} scale={sx}/>
          ))}
        </div>

        <div style={{ gridColumn: 3, gridRow: "1/3", display: "flex", alignItems: "center", paddingLeft: 2, zIndex: 1 }}>
          <Store count={st.board[P1S]} player={1} active={st.hi === P1S}
            theme={theme} marbleStyle={marbleStyle} scale={sx}
            burst={st.hType === "cap" && st.player === 1 ? st.burst : 0}/>
        </div>
      </div>

      {/* Direction labels */}
      <div style={{ display: "flex", width: "100%", maxWidth: 570, justifyContent: "space-between", paddingInline: 90, boxSizing: "border-box" }}>
        <span style={{ fontSize: 9, color: `${theme.p2}55`, fontFamily: "'Cinzel', serif", letterSpacing: 1 }}>
          ← {mode === "ai" ? t("computer") : "P2"}
        </span>
        <span style={{ fontSize: 9, color: `${theme.p1}55`, fontFamily: "'Cinzel', serif", letterSpacing: 1 }}>
          P1 →
        </span>
      </div>

      {/* Controls */}
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", justifyContent: "center" }}>
        <button onClick={() => { updateSettings({ sound: !sound }); sfx.click(); }}
          aria-label="Sound toggle"
          style={{
            width: 32, height: 32, borderRadius: 8, padding: 0,
            background: "transparent", border: `1px solid ${theme.border}88`,
            color: sound ? theme.accent : "#5A3018",
            cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center",
            fontSize: 14, transition: "all .2s",
          }}>
          {sound ? "🔊" : "🔇"}
        </button>
        <button onClick={() => { const nm = !music; updateSettings({ music: nm }); nm ? startMusic() : stopMusic(); sfx.click(); }}
          aria-label="Music toggle"
          style={{
            width: 32, height: 32, borderRadius: 8, padding: 0,
            background: "transparent", border: `1px solid ${theme.border}88`,
            color: music ? theme.accent : "#5A3018",
            cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center",
            fontSize: 14, transition: "all .2s", position: "relative",
          }}>
          🎵{!music && <span style={{ position: "absolute", fontSize: 20, color: "#A03020" }}>🚫</span>}
        </button>
        <button onClick={() => { sfx.click(); onMenu(); }} style={{
          padding: "7px 18px", borderRadius: 8, background: "transparent",
          border: `1px solid ${theme.border}88`, color: theme.accent + "cc",
          fontFamily: "'Cinzel', serif", fontSize: 11, cursor: "pointer",
          letterSpacing: 1.5, transition: "all .2s",
        }}>{t("menu")}</button>
        <button onClick={reset} style={{
          padding: "7px 22px", borderRadius: 8,
          background: `linear-gradient(135deg, ${theme.border}, ${theme.holeBorderDim})`,
          border: `1px solid ${theme.accent}`, color: theme.accent2,
          fontFamily: "'Cinzel', serif", fontSize: 11, cursor: "pointer",
          letterSpacing: 1.5, transition: "all .2s",
          boxShadow: `0 2px 8px ${theme.accent}33`,
        }}>{t("restart")}</button>
      </div>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════════════
   GAME OVER SCREEN
════════════════════════════════════════════════════════════════════════ */

function GameOver({ winner, p1, p2, moves, p1Cap, p2Cap, mode, theme, t, onRestart, onMenu }) {
  const draw = !winner, p1w = winner === 1;
  const title = draw ? t("draw") : p1w ? t("win")
    : mode === "ai" ? t("c_wins") : t("p2_wins");
  const sub = draw ? t("cong_draw") : p1w ? t("cong_p1")
    : mode === "ai" ? t("try_again") : t("cong_p2");
  const c = draw ? theme.accent : p1w ? theme.accent2 : mode === "ai" ? "#FF7050" : theme.p2;

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 22, animation: "fadeUp .6s ease" }}>
      <TitleFlourish color={c}/>
      <div style={{
        fontSize: 36, fontFamily: "'Cinzel Decorative', serif", fontWeight: 900,
        color: c, textShadow: `0 0 36px ${c}66, 0 2px 4px rgba(0,0,0,.8)`,
        textAlign: "center", lineHeight: 1.2, letterSpacing: 1,
      }}>{title}</div>
      <div style={{ fontSize: 13, color: "#9A7040", fontFamily: "'Cormorant Garamond', serif", fontStyle: "italic", fontWeight: 500 }}>{sub}</div>

      <div style={{
        display: "flex", gap: 24, alignItems: "center", padding: "20px 44px",
        background: "linear-gradient(135deg, #2A1408, #160803)", border: `2px solid ${theme.border}`,
        borderRadius: 22, boxShadow: `0 4px 26px rgba(0,0,0,.78), inset 0 1px 4px ${theme.accent}1A`,
        position: "relative",
      }}>
        <div style={{ position: "absolute", top: 6, left: 6 }}><CornerOrnament rot={0} size={20} opacity={0.4} color={theme.accent}/></div>
        <div style={{ position: "absolute", top: 6, right: 6 }}><CornerOrnament rot={90} size={20} opacity={0.4} color={theme.accent}/></div>
        <div style={{ position: "absolute", bottom: 6, left: 6 }}><CornerOrnament rot={270} size={20} opacity={0.4} color={theme.accent}/></div>
        <div style={{ position: "absolute", bottom: 6, right: 6 }}><CornerOrnament rot={180} size={20} opacity={0.4} color={theme.accent}/></div>

        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: 9, color: theme.p1, fontFamily: "'Cinzel', serif", letterSpacing: 2, marginBottom: 4 }}>{t("player")} 1</div>
          <div style={{
            fontSize: 58, fontWeight: 700, fontFamily: "'Cinzel', serif",
            color: p1w ? theme.accent2 : "#604020",
            textShadow: p1w ? `0 0 22px ${theme.accent2}88` : "none",
            animation: "countUp .8s ease",
          }}>{p1}</div>
          {p1Cap > 0 && <div style={{ fontSize: 10, color: "#7A5028", fontFamily: "'Cormorant Garamond', serif", fontStyle: "italic" }}>{t("captured", p1Cap)}</div>}
        </div>

        <div style={{ fontSize: 16, color: "#5A3018", fontFamily: "'Cinzel', serif", fontWeight: 700, marginBottom: 10 }}>VS</div>

        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: 9, color: theme.p2, fontFamily: "'Cinzel', serif", letterSpacing: 2, marginBottom: 4 }}>{mode === "ai" ? t("computer") : `${t("player")} 2`}</div>
          <div style={{
            fontSize: 58, fontWeight: 700, fontFamily: "'Cinzel', serif",
            color: winner === 2 ? theme.p2 : "#1A4045",
            textShadow: winner === 2 ? `0 0 22px ${theme.p2}88` : "none",
            animation: "countUp .8s ease .1s both",
          }}>{p2}</div>
          {p2Cap > 0 && <div style={{ fontSize: 10, color: "#3A6F66", fontFamily: "'Cormorant Garamond', serif", fontStyle: "italic" }}>{t("captured", p2Cap)}</div>}
        </div>
      </div>

      <div style={{ fontSize: 10, color: "#5A3818", fontFamily: "'Cinzel', serif", letterSpacing: 3 }}>
        {t("moves_played", moves)}
      </div>

      <div style={{ display: "flex", gap: 14 }}>
        <button onClick={() => { sfx.click(); onRestart(); }} style={{
          padding: "12px 30px", borderRadius: 12,
          background: `linear-gradient(135deg, ${theme.border}, ${theme.holeBorderDim})`,
          border: `2px solid ${theme.accent}`, color: theme.accent2,
          fontFamily: "'Cinzel', serif", fontSize: 12, fontWeight: 700,
          cursor: "pointer", letterSpacing: 2.5, transition: "all .2s",
          boxShadow: `0 4px 18px ${theme.accent}33`,
        }}>{t("play_again")}</button>
        <button onClick={() => { sfx.click(); onMenu(); }} style={{
          padding: "12px 30px", borderRadius: 12, background: "transparent",
          border: "2px solid #4A2808", color: "#7A5028",
          fontFamily: "'Cinzel', serif", fontSize: 12, fontWeight: 700,
          cursor: "pointer", letterSpacing: 2.5, transition: "all .2s",
        }}>{t("main_menu")}</button>
      </div>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════════════
   MENU
════════════════════════════════════════════════════════════════════════ */

function Menu({ onStart, onSettings, settings, updateSettings, t, theme }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 18, animation: "fadeUp .7s ease" }}>

      {/* Lang + Settings cog top-right */}
      <div style={{ position: "absolute", top: 16, right: 18, display: "flex", gap: 8, zIndex: 10 }}>
        <button onClick={() => { sfx.click(); updateSettings({ lang: settings.lang === "ms" ? "en" : "ms" }); }} style={{
          padding: "5px 11px", borderRadius: 6, background: "rgba(20,8,2,.6)",
          border: `1px solid ${theme.accent}55`, color: theme.accent,
          fontFamily: "'Cinzel', serif", fontSize: 10, cursor: "pointer",
          letterSpacing: 1.5, fontWeight: 600,
        }}>{settings.lang === "ms" ? "BM / EN" : "EN / BM"}</button>
        <button onClick={() => { sfx.click(); onSettings(); }} style={{
          padding: "5px 11px", borderRadius: 6, background: "rgba(20,8,2,.6)",
          border: `1px solid ${theme.accent}55`, color: theme.accent,
          fontFamily: "'Cinzel', serif", fontSize: 10, cursor: "pointer",
          letterSpacing: 1.5, fontWeight: 600,
        }}>⚙ {t("settings")}</button>
      </div>

      {/* Title */}
      <div style={{ textAlign: "center" }}>
        <div style={{ fontSize: 9, color: "#7A5028", fontFamily: "'Cinzel', serif", letterSpacing: 6, opacity: 0.85, marginBottom: 6 }}>
          ✦ {t("title_sub")} ✦
        </div>
        <div style={{
          fontSize: 58, fontFamily: "'Cinzel Decorative', serif", fontWeight: 900, lineHeight: 1.05,
          background: `linear-gradient(135deg, ${theme.accent} 0%, ${theme.accent2} 35%, #FFB347 60%, ${theme.accent} 100%)`,
          backgroundSize: "200% auto",
          WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent",
          animation: "shimmer 4.5s linear infinite",
          letterSpacing: 4,
        }}>CONGKAK</div>
        <TitleFlourish color={theme.accent}/>
        <div style={{ fontSize: 10, color: "#7A5028", fontFamily: "'Cinzel', serif", letterSpacing: 4, opacity: 0.75, marginTop: 4 }}>
          {t("subtitle")}
        </div>
      </div>

      {/* Difficulty */}
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, width: "100%", maxWidth: 320 }}>
        <div style={{ fontSize: 9, color: "#7A5028", fontFamily: "'Cinzel', serif", letterSpacing: 3 }}>
          {t("difficulty")}
        </div>
        <div style={{ display: "flex", gap: 6, width: "100%" }}>
          {[["easy", t("easy")], ["medium", t("medium")], ["hard", t("hard")]].map(([key, label]) => (
            <button key={key} onClick={() => { sfx.click(); updateSettings({ difficulty: key }); }} style={{
              flex: 1, padding: "8px 6px", borderRadius: 8,
              background: settings.difficulty === key
                ? `linear-gradient(135deg, ${theme.border}, ${theme.holeBorderDim})`
                : "linear-gradient(135deg, #2A1408, #160803)",
              border: `1.5px solid ${settings.difficulty === key ? theme.accent : "#4A2808"}`,
              color: settings.difficulty === key ? theme.accent2 : "#7A5028",
              fontFamily: "'Cinzel', serif", fontSize: 10, fontWeight: 600,
              cursor: "pointer", letterSpacing: 1.5, transition: "all .2s",
            }}>{label}</button>
          ))}
        </div>
      </div>

      {/* Mode buttons */}
      <div style={{ display: "flex", flexDirection: "column", gap: 11, width: "100%", maxWidth: 280 }}>
        {[
          [t("vs_computer"), "ai", theme.accent, `linear-gradient(135deg, ${theme.border}, ${theme.holeBorderDim})`],
          [t("two_player"), "human", theme.p2, "linear-gradient(135deg, #0E2A2A, #04141A)"],
        ].map(([label, m, c, bg]) => (
          <button key={m} onClick={() => { sfx.click(); onStart(m); }} style={{
            padding: "14px 28px", borderRadius: 14, background: bg,
            border: `2px solid ${c}`, color: c,
            fontFamily: "'Cinzel', serif", fontSize: 14, fontWeight: 700,
            cursor: "pointer", letterSpacing: 3,
            boxShadow: `0 4px 22px ${c}33`, transition: "all .2s",
          }}
          onMouseEnter={e => { e.currentTarget.style.transform = "translateY(-2px)"; e.currentTarget.style.boxShadow = `0 8px 28px ${c}66`; }}
          onMouseLeave={e => { e.currentTarget.style.transform = "none"; e.currentTarget.style.boxShadow = `0 4px 22px ${c}33`; }}>
            {label}
          </button>
        ))}
      </div>

      {/* Rules */}
      <div style={{
        maxWidth: 380, padding: "14px 20px",
        background: "rgba(20,8,2,.6)", borderRadius: 14,
        border: `1px solid ${theme.accent}22`, position: "relative",
      }}>
        <div style={{ position: "absolute", top: -1, left: -1 }}><CornerOrnament rot={0} size={14} opacity={0.55} color={theme.accent}/></div>
        <div style={{ position: "absolute", top: -1, right: -1 }}><CornerOrnament rot={90} size={14} opacity={0.55} color={theme.accent}/></div>
        <div style={{ position: "absolute", bottom: -1, left: -1 }}><CornerOrnament rot={270} size={14} opacity={0.55} color={theme.accent}/></div>
        <div style={{ position: "absolute", bottom: -1, right: -1 }}><CornerOrnament rot={180} size={14} opacity={0.55} color={theme.accent}/></div>
        <div style={{ fontSize: 9, color: theme.accent, fontFamily: "'Cinzel', serif", letterSpacing: 3, marginBottom: 8, textAlign: "center" }}>
          ✦ {t("how_to_play")} ✦
        </div>
        <div style={{ fontSize: 12, color: "#8A6038", fontFamily: "'Cormorant Garamond', serif", lineHeight: 1.7 }}>
          {t("rules")}
        </div>
      </div>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════════════
   SETTINGS SCREEN — customize background / board / marble
════════════════════════════════════════════════════════════════════════ */

function ThumbBoard({ boardKey, theme }) {
  const s = BOARD_STYLES[boardKey];
  return (
    <div style={{
      width: "100%", height: 60, borderRadius: 12,
      background: s.bg, border: `2px solid ${s.border}`,
      boxShadow: "inset 0 2px 6px rgba(0,0,0,.6)",
      display: "flex", alignItems: "center", justifyContent: "center", gap: 4, padding: "0 6px",
      position: "relative", overflow: "hidden",
    }}>
      <div style={{
        width: 14, height: 28, borderRadius: 7, background: s.storeBg,
        border: `1.5px solid ${s.p2}`,
      }}/>
      {[0, 1, 2].map(k => (
        <div key={k} style={{
          width: 12, height: 12, borderRadius: "50%",
          background: s.holeBg, border: `1px solid ${s.holeBorder}88`,
        }}/>
      ))}
      <div style={{
        width: 14, height: 28, borderRadius: 7, background: s.storeBg,
        border: `1.5px solid ${s.p1}`,
      }}/>
    </div>
  );
}

function ThumbMarble({ marbleKey }) {
  const renderer = MARBLE_RENDERERS[marbleKey].render;
  const palettes = [SC_DEFAULT[2], SC_DEFAULT[3], SC_DEFAULT[8], SC_DEFAULT[11]];
  const idxs = [2, 3, 8, 11];
  return (
    <div style={{
      width: "100%", height: 60, borderRadius: 12,
      background: "linear-gradient(135deg, #2A1408, #160803)",
      border: "2px solid #4A2808",
      display: "flex", alignItems: "center", justifyContent: "center", gap: 6,
    }}>
      {palettes.map((pal, k) => (
        <div key={k}>{renderer(pal, 14, idxs[k])}</div>
      ))}
    </div>
  );
}

function ThumbBg({ bgKey }) {
  const Comp = BACKGROUNDS[bgKey].Comp;
  return (
    <div style={{
      width: "100%", height: 60, borderRadius: 12,
      border: "2px solid #4A2808", position: "relative", overflow: "hidden",
      background: "#0A0815",
    }}>
      <div style={{ position: "absolute", inset: 0, transform: "scale(0.2)", transformOrigin: "top left", width: "500%", height: "500%" }}>
        <Comp/>
      </div>
    </div>
  );
}

function SettingsScreen({ settings, updateSettings, onBack, t, theme }) {
  const Section = ({ title, children }) => (
    <div style={{ width: "100%", maxWidth: 540 }}>
      <div style={{
        fontSize: 10, color: theme.accent, fontFamily: "'Cinzel', serif",
        letterSpacing: 3, marginBottom: 8, textAlign: "center",
      }}>✦ {title} ✦</div>
      {children}
    </div>
  );

  const OptionGrid = ({ items, current, onPick, getThumb, getLabel }) => (
    <div style={{
      display: "grid", gap: 8,
      gridTemplateColumns: "repeat(auto-fit, minmax(96px, 1fr))",
    }}>
      {items.map(key => {
        const selected = current === key;
        return (
          <button key={key} onClick={() => { sfx.click(); onPick(key); }} style={{
            padding: 6, borderRadius: 10, cursor: "pointer",
            background: selected
              ? `linear-gradient(135deg, ${theme.border}, ${theme.holeBorderDim})`
              : "linear-gradient(135deg, #160803, #0A0401)",
            border: `2px solid ${selected ? theme.accent : "#3A1A06"}`,
            transition: "all .2s",
            boxShadow: selected ? `0 0 14px ${theme.accent}44` : "none",
          }}>
            {getThumb(key)}
            <div style={{
              marginTop: 6, fontSize: 10, color: selected ? theme.accent2 : "#7A5028",
              fontFamily: "'Cinzel', serif", letterSpacing: 1,
            }}>{getLabel(key)}</div>
          </button>
        );
      })}
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 18, animation: "fadeUp .5s ease", paddingBottom: 30 }}>
      <div style={{ textAlign: "center" }}>
        <div style={{ fontSize: 9, color: theme.accent, fontFamily: "'Cinzel', serif", letterSpacing: 6, opacity: 0.85, marginBottom: 4 }}>
          ⚙ ✦ ⚙
        </div>
        <div style={{
          fontSize: 32, fontFamily: "'Cinzel Decorative', serif", fontWeight: 900,
          background: `linear-gradient(135deg, ${theme.accent}, ${theme.accent2})`,
          WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent",
          letterSpacing: 3, lineHeight: 1,
        }}>{t("customize")}</div>
        <TitleFlourish color={theme.accent}/>
      </div>

      {/* Language */}
      <Section title={t("language")}>
        <div style={{ display: "flex", gap: 8 }}>
          {[["ms", "BAHASA MELAYU"], ["en", "ENGLISH"]].map(([key, label]) => (
            <button key={key} onClick={() => { sfx.click(); updateSettings({ lang: key }); }} style={{
              flex: 1, padding: "10px", borderRadius: 8,
              background: settings.lang === key
                ? `linear-gradient(135deg, ${theme.border}, ${theme.holeBorderDim})`
                : "transparent",
              border: `1.5px solid ${settings.lang === key ? theme.accent : "#4A2808"}`,
              color: settings.lang === key ? theme.accent2 : "#7A5028",
              fontFamily: "'Cinzel', serif", fontSize: 11, fontWeight: 600,
              cursor: "pointer", letterSpacing: 2, transition: "all .2s",
            }}>{label}</button>
          ))}
        </div>
      </Section>

      {/* Sound */}
      <Section title={t("sound")}>
        <div style={{ display: "flex", gap: 8 }}>
          {[[true, t("on")], [false, t("off")]].map(([val, label]) => (
            <button key={String(val)} onClick={() => { sfx.click(); updateSettings({ sound: val }); }} style={{
              flex: 1, padding: "10px", borderRadius: 8,
              background: settings.sound === val
                ? `linear-gradient(135deg, ${theme.border}, ${theme.holeBorderDim})`
                : "transparent",
              border: `1.5px solid ${settings.sound === val ? theme.accent : "#4A2808"}`,
              color: settings.sound === val ? theme.accent2 : "#7A5028",
              fontFamily: "'Cinzel', serif", fontSize: 11, fontWeight: 600,
              cursor: "pointer", letterSpacing: 2, transition: "all .2s",
            }}>{val ? "🔊 " + label : "🔇 " + label}</button>
          ))}
        </div>
      </Section>

      {/* Music */}
      <Section title={t("music")}>
        <div style={{ display: "flex", gap: 8 }}>
          {[[true, t("on")], [false, t("off")]].map(([val, label]) => (
            <button key={String(val)} onClick={() => { sfx.click(); updateSettings({ music: val }); val ? startMusic() : stopMusic(); }} style={{
              flex: 1, padding: "10px", borderRadius: 8,
              background: settings.music === val
                ? `linear-gradient(135deg, ${theme.border}, ${theme.holeBorderDim})`
                : "transparent",
              border: `1.5px solid ${settings.music === val ? theme.accent : "#4A2808"}`,
              color: settings.music === val ? theme.accent2 : "#7A5028",
              fontFamily: "'Cinzel', serif", fontSize: 11, fontWeight: 600,
              cursor: "pointer", letterSpacing: 2, transition: "all .2s",
            }}>{val ? "🎵 " + label : "🔇 " + label}</button>
          ))}
        </div>
      </Section>

      {/* Background */}
      <Section title={t("background")}>
        <OptionGrid
          items={Object.keys(BACKGROUNDS)}
          current={settings.background}
          onPick={k => updateSettings({ background: k })}
          getThumb={k => <ThumbBg bgKey={k}/>}
          getLabel={k => t(BACKGROUNDS[k].key)}
        />
      </Section>

      {/* Board */}
      <Section title={t("board_design")}>
        <OptionGrid
          items={Object.keys(BOARD_STYLES)}
          current={settings.boardStyle}
          onPick={k => updateSettings({ boardStyle: k })}
          getThumb={k => <ThumbBoard boardKey={k} theme={theme}/>}
          getLabel={k => t(BOARD_STYLES[k].name)}
        />
      </Section>

      {/* Marbles */}
      <Section title={t("marbles_design")}>
        <OptionGrid
          items={Object.keys(MARBLE_RENDERERS)}
          current={settings.marbleStyle}
          onPick={k => updateSettings({ marbleStyle: k })}
          getThumb={k => <ThumbMarble marbleKey={k}/>}
          getLabel={k => t(MARBLE_RENDERERS[k].name)}
        />
      </Section>

      <button onClick={() => { sfx.click(); onBack(); }} style={{
        marginTop: 8,
        padding: "11px 36px", borderRadius: 12,
        background: `linear-gradient(135deg, ${theme.border}, ${theme.holeBorderDim})`,
        border: `2px solid ${theme.accent}`, color: theme.accent2,
        fontFamily: "'Cinzel', serif", fontSize: 12, fontWeight: 700,
        cursor: "pointer", letterSpacing: 2.5, transition: "all .2s",
        boxShadow: `0 4px 18px ${theme.accent}33`,
      }}>{t("back")}</button>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════════════
   ROOT APP
════════════════════════════════════════════════════════════════════════ */

export default function App() {
  const [settings, updateSettings, loaded] = useSettings();
  const [page, setPage] = useState("menu");
  const [mode, setMode] = useState("ai");
  const [gameKey, setGameKey] = useState(0);
  const [res, setRes] = useState({ winner: 0, p1: 0, p2: 0, moves: 0, p1Cap: 0, p2Cap: 0 });

  const vp = useViewport();
  const isLandscape = vp.w >= vp.h;
  const showRotateHint = vp.w < 480 && !isLandscape;

  const scale = useMemo(() => {
    const target = 620;
    return vp.w < target ? Math.max(0.55, vp.w / target) : 1;
  }, [vp.w]);

  const t = useMemo(() => (key, ...args) => {
    const v = T[settings.lang]?.[key];
    if (typeof v === "function") return v(...args);
    return v ?? key;
  }, [settings.lang]);

  const theme = BOARD_STYLES[settings.boardStyle] || BOARD_STYLES.teak;
  const Bg = (BACKGROUNDS[settings.background] || BACKGROUNDS.kampung).Comp;

  // Sanitize any stale background value once settings load
  useEffect(() => {
    if (loaded && !BACKGROUNDS[settings.background]) updateSettings({ background: "jungle" });
  }, [loaded]); // eslint-disable-line

  // Gamelan music: follow the music setting; (re)start on first user gesture (autoplay policy)
  useEffect(() => {
    if (!loaded) return;
    if (settings.music) {
      startMusic();
      const kick = () => startMusic();
      window.addEventListener("pointerdown", kick);
      return () => window.removeEventListener("pointerdown", kick);
    }
    stopMusic();
  }, [settings.music, loaded]);

  // Android hardware back button → navigate within the app instead of closing it
  useEffect(() => {
    let remove;
    (async () => {
      try {
        const { App: CapApp } = await import("@capacitor/app");
        const sub = await CapApp.addListener("backButton", () => {
          setPage(p => {
            if (p === "menu") { CapApp.exitApp(); return p; }
            return "menu";
          });
        });
        remove = () => sub.remove();
      } catch (e) {}
    })();
    return () => { if (remove) remove(); };
  }, []);

  if (!loaded) {
    return (
      <div style={{
        minHeight: "100vh", background: "#0A0815",
        display: "flex", alignItems: "center", justifyContent: "center",
        color: "#DAA520", fontFamily: "serif", fontSize: 14,
      }}>✦</div>
    );
  }

  return (
    <>
      <style>{FONTS + KF}</style>
      <div style={{
        minHeight: "100vh", padding: `${isLandscape ? 16 : 22}px 12px`,
        fontFamily: "'Cormorant Garamond', serif",
        position: "relative", overflow: "hidden",
        background: "#050308",
      }}>
        <Bg/>

        {/* Gold trim */}
        <div style={{
          position: "fixed", top: 0, left: 0, right: 0, height: 2,
          background: `linear-gradient(90deg, transparent, ${theme.accent}, ${theme.accent2}, ${theme.accent}, transparent)`,
          opacity: 0.5, pointerEvents: "none", zIndex: 5,
        }}/>
        <div style={{
          position: "fixed", bottom: 0, left: 0, right: 0, height: 2,
          background: `linear-gradient(90deg, transparent, ${theme.accent}, ${theme.accent2}, ${theme.accent}, transparent)`,
          opacity: 0.5, pointerEvents: "none", zIndex: 5,
        }}/>

        {/* Rotate device hint */}
        {showRotateHint && page === "game" && (
          <div style={{
            position: "fixed", top: 10, left: "50%", transform: "translateX(-50%)",
            padding: "5px 12px", borderRadius: 16,
            background: "rgba(20,8,2,.85)", border: `1px solid ${theme.accent}55`,
            fontSize: 9, color: theme.accent, fontFamily: "'Cinzel', serif",
            letterSpacing: 1, zIndex: 6, whiteSpace: "nowrap",
          }}>📱↻ {t("rotate_hint")}</div>
        )}

        <div style={{
          width: "100%", maxWidth: 640,
          margin: "0 auto",
          display: "flex", flexDirection: "column",
          alignItems: "center", gap: 16,
          position: "relative", zIndex: 1,
          minHeight: "calc(100vh - 60px)",
          justifyContent: page === "settings" ? "flex-start" : "center",
        }}>
          {page === "menu" && (
            <Menu
              onStart={m => { setMode(m); setGameKey(k => k + 1); setPage("game"); }}
              onSettings={() => setPage("settings")}
              settings={settings} updateSettings={updateSettings}
              t={t} theme={theme}
            />
          )}
          {page === "settings" && (
            <SettingsScreen
              settings={settings} updateSettings={updateSettings}
              onBack={() => setPage("menu")}
              t={t} theme={theme}
            />
          )}
          {page === "game" && (
            <GameScreen
              key={gameKey}
              settings={{ ...settings, _mode: mode }}
              updateSettings={updateSettings}
              onMenu={() => setPage("menu")}
              onGameOver={(w, p1, p2, moves, p1Cap, p2Cap) => {
                setRes({ winner: w, p1, p2, moves, p1Cap, p2Cap });
                setPage("over");
              }}
              t={t} scale={scale}
            />
          )}
          {page === "over" && (
            <GameOver
              winner={res.winner} p1={res.p1} p2={res.p2}
              moves={res.moves} p1Cap={res.p1Cap} p2Cap={res.p2Cap}
              mode={mode} theme={theme} t={t}
              onRestart={() => { setGameKey(k => k + 1); setPage("game"); }}
              onMenu={() => setPage("menu")}
            />
          )}
        </div>

        <div style={{
          position: "fixed", bottom: 8, left: "50%", transform: "translateX(-50%)",
          fontSize: 9, color: "#3A1A06", fontFamily: "'Cinzel', serif",
          letterSpacing: 3, zIndex: 5, pointerEvents: "none",
        }}>✦ CONGKAK WARISAN ✦</div>
      </div>
    </>
  );
}
