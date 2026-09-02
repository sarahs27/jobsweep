/**
 * girls.js — the JobSweep crew.
 *
 * Hand-authored SVG, no image files, no dependencies: everything is drawn from
 * paths so the characters stay crisp at 46px in a toast and at 160px on the
 * desktop, and so their outfits can be recoloured from the theme palette.
 *
 * One shared head (long black wavy hair, glasses, hoops, big eyes) plus a
 * per-character body, so they read as the same girl in different outfits.
 *
 *   girl("sweep")   velour tracksuit, arms crossed        — desktop mascot
 *   girl("search")  cargo pants + magnifier               — empty states
 *   girl("work")    wired headphones + laptop             — loading states
 *   girl("win")     mini over leggings, peace sign        — success
 *
 * Sizes: girl(name, "sm" | "md" | "lg").
 */

const SKIN = "#eec39c";
const SKIN_SH = "#d8a87d";
const HAIR = "#150d1a";
const HAIR_HI = "#3d2050";      // chunky highlights, purple instead of caramel —
const HAIR_HI2 = "#7c3fa8";     // that's the emo-grunge half of the brief
const LIP = "#c2496f";
const BROW = "#241019";
const GOLD = "#f5c542";
const FRAME = "#2b1533";

/** Outfit palettes. Purple / blue / pink, per her favourites. */
const FITS = {
  sweep:  { main: "#8b3fd6", dark: "#6822ad", trim: "#ff5fa2", alt: "#e0c3fc" },
  search: { main: "#2f6fed", dark: "#1f52bd", trim: "#5bc8ff", alt: "#ffd6ea" },
  work:   { main: "#4c1d95", dark: "#37136f", trim: "#b26bff", alt: "#5bc8ff" },
  win:    { main: "#ff2d95", dark: "#d40f72", trim: "#b26bff", alt: "#ffd6ea" },
};

/* ------------------------------------------------------------------ head */

/**
 * The hair curtain, drawn behind everything: long, past the shoulders, with a
 * wavy hem rather than a blunt cut — she asked for wavy-curly, and a flat
 * bottom edge reads as a helmet at small sizes.
 */
const backHair = `
<path d="M100 8
         C66 8 48 32 48 66
         C48 84 36 98 44 116
         C52 136 32 150 42 170
         C52 192 34 202 40 220
         q8 9 15 0 q8 9 15 0 q8 9 15 0 q7 9 15 0
         q8 9 15 0 q8 9 15 0 q8 9 15 0 q7 9 15 0
         C160 202 166 192 158 170
         C168 150 148 136 156 116
         C164 98 152 84 152 66
         C152 32 134 8 100 8 z" fill="${HAIR}"/>

<!-- Chunky highlights, ribboned along the wave rather than drawn as straight
     stripes — a vertical stripe on a wavy shape reads as a mistake. -->
<path d="M56 76C56 92 51 102 54 120C57 138 47 148 50 168C52 186 47 194 48 214
         q6 7 11 0 C58 196 62 188 60 168C57 148 67 138 64 120C61 102 66 92 66 76z"
      fill="${HAIR_HI}" opacity=".8"/>
<path d="M144 76C144 92 149 102 146 120C143 138 153 148 150 168
         C148 186 153 194 152 214 q-6 7-11 0 C142 196 138 188 140 168
         C143 148 133 138 136 120C139 102 134 92 134 76z"
      fill="${HAIR_HI2}" opacity=".55"/>

<!-- A couple of wave lines sell "wavy, not pin-straight" at small sizes. More
     than this and it stops reading as waves and starts reading as locs. -->
<g fill="none" stroke="${HAIR_HI2}" stroke-width="2.4" stroke-linecap="round" opacity=".4">
  <path d="M78 116C82 134 72 146 76 164C80 182 72 192 74 210"/>
  <path d="M122 116C118 134 128 146 124 164C120 182 128 192 126 210"/>
</g>`;

/** Face, glasses, hoops, fringe. */
const face = `
<path d="M92 96h16v20q-8 8-16 0z" fill="${SKIN_SH}"/>
<path d="M69 56c0-24 13-38 31-38s31 14 31 38c0 27-15 48-31 48S69 83 69 56z" fill="${SKIN}"/>

<circle cx="67" cy="70" r="8" fill="none" stroke="${GOLD}" stroke-width="3"/>
<circle cx="133" cy="70" r="8" fill="none" stroke="${GOLD}" stroke-width="3"/>

<path d="M77 45q9-6 18-1" stroke="${BROW}" stroke-width="3" fill="none" stroke-linecap="round"/>
<path d="M105 44q9-5 18 1" stroke="${BROW}" stroke-width="3" fill="none" stroke-linecap="round"/>

<path d="M77 58q11-11 22 0-11 9-22 0z" fill="#fff"/>
<path d="M101 58q11-11 22 0-11 9-22 0z" fill="#fff"/>
<circle cx="88" cy="58" r="5" fill="#3b2314"/><circle cx="88" cy="58" r="2.2" fill="#0d0708"/>
<circle cx="112" cy="58" r="5" fill="#3b2314"/><circle cx="112" cy="58" r="2.2" fill="#0d0708"/>
<circle cx="90" cy="56" r="1.5" fill="#fff"/><circle cx="114" cy="56" r="1.5" fill="#fff"/>
<path d="M77 58q11-11 22 0" stroke="${BROW}" stroke-width="3" fill="none" stroke-linecap="round"/>
<path d="M101 58q11-11 22 0" stroke="${BROW}" stroke-width="3" fill="none" stroke-linecap="round"/>
<path d="M76 55l-5-4M78 51l-3-5M123 55l5-4M121 51l3-5"
      stroke="${BROW}" stroke-width="2.4" stroke-linecap="round"/>

<path d="M97 74q3 4 6 0" stroke="${SKIN_SH}" stroke-width="2.4" fill="none" stroke-linecap="round"/>
<path d="M91 85q4-5 9-1 5-4 9 1-4 9-9 9t-9-9z" fill="${LIP}"/>
<path d="M93 86q7 3 14 0-3 5-7 5t-7-5z" fill="#e0748f" opacity=".7"/>

<rect x="72" y="45" width="28" height="26" rx="11" fill="#b26bff" fill-opacity=".14"
      stroke="${FRAME}" stroke-width="2.4"/>
<rect x="100" y="45" width="28" height="26" rx="11" fill="#b26bff" fill-opacity=".14"
      stroke="${FRAME}" stroke-width="2.4"/>
<path d="M70 52h-5M130 52h5" stroke="${FRAME}" stroke-width="2.4" stroke-linecap="round"/>

<!-- side-parted curtain fringe: a swoop, not a straight blunt bang -->
<path d="M100 12c-19 0-31 14-32 34 4-13 12-23 24-26 14 10 30 14 40 10
         1 6 1 11 0 17 6-19 3-35-32-35z" fill="${HAIR}"/>
<path d="M76 32q9-11 22-14-11 7-16 18z" fill="${HAIR_HI2}" opacity=".9"/>
<g transform="translate(127 28) rotate(18)">
  <path d="M0 0c-7-8-14-6-13 1s9 7 13 3zM0 0c7-8 14-6 13 1s-9 7-13 3z" fill="#ff5fa2"/>
  <circle cx="0" cy="1" r="2" fill="#ffd6ea"/>
</g>`;

/* ------------------------------------------------------------------ bodies */

/**
 * Limbs are stroked with round caps: reads as a tapered arm at any size.
 *
 * The pale underlay is doing real work — an arm falls across the hair, and a
 * dark sleeve on near-black hair is invisible. The rim separates it from both
 * the hair behind and the torso beside it.
 */
const limb = (d, color, w = 14) => `
  <path d="${d}" stroke="#c9a6ff" stroke-width="${w + 4}" stroke-linecap="round" fill="none" opacity=".55"/>
  <path d="${d}" stroke="${color}" stroke-width="${w}" stroke-linecap="round" fill="none"/>`;
const hand = (x, y) => `
  <circle cx="${x}" cy="${y}" r="8.4" fill="#c9a6ff" opacity=".55"/>
  <circle cx="${x}" cy="${y}" r="7" fill="${SKIN}"/>`;

/**
 * Hourglass: shoulders 60 wide, waist 36, hips 68. The old version was a
 * trapezoid that went 64 wide at the shoulder to 68 at the hem — no waist
 * anywhere in it, which is why she read as a barrel. The waist has to actually
 * come *in* or the silhouette is a potato at every size.
 */
const torso = (fill, hem = 176) => `
  <path d="M70 124
           C78 117 122 117 130 124
           C129 136 119 141 118 150
           C118 161 131 ${hem - 11} 134 ${hem}
           C118 ${hem + 7} 82 ${hem + 7} 66 ${hem}
           C69 ${hem - 11} 82 161 82 150
           C81 141 71 136 70 124 z" fill="${fill}"/>`;

function bodySweep(c) {
  // Velour tracksuit — tight zip-up on top, loose flared pants below.
  return `
  <path d="M66 176C69 200 62 226 53 250h31C89 226 96 208 100 198
           C104 208 111 226 116 250h31C138 226 131 200 134 176z" fill="${c.dark}"/>
  ${torso(c.main)}
  ${limb("M74 130C60 144 55 162 55 184", c.dark)}${hand(54, 190)}
  ${limb("M126 130C140 144 145 162 145 184", c.dark)}${hand(146, 190)}
  <path d="M74 118q26 14 52 0l-4-8q-22 10-44 0z" fill="${c.alt}"/>
  <rect x="66" y="172" width="68" height="9" rx="4" fill="${c.trim}"/>
  <path d="M100 116v58" stroke="${c.trim}" stroke-width="2.5" opacity=".65"/>
  <text x="100" y="140" font-size="10" text-anchor="middle" fill="${c.alt}"
        font-family="Trebuchet MS, sans-serif" font-weight="bold" letter-spacing="1">JUICY</text>
  <path d="M53 248h31v7H51zM116 248h31v7h-33z" fill="#2b1533"/>`;
}

function bodySearch(c) {
  // Long-sleeve baby tee + cargo pants, magnifier held up.
  return `
  <path d="M66 174h68l8 76h-30l-4-54h-16l-4 54H58z" fill="${c.main}"/>
  <rect x="70" y="196" width="16" height="19" rx="3" fill="${c.dark}"/>
  <rect x="114" y="196" width="16" height="19" rx="3" fill="${c.dark}"/>
  ${torso(c.trim, 174)}
  ${limb("M74 130C60 144 55 162 56 182", c.main)}${hand(55, 188)}
  ${limb("M126 130C142 124 152 108 154 92", c.main)}
  <rect x="62" y="170" width="76" height="8" rx="4" fill="${c.alt}"/>
  <g transform="translate(160 80) rotate(22)">
    <circle cx="0" cy="0" r="18" fill="#5bc8ff" fill-opacity=".35" stroke="#eef1ff" stroke-width="5"/>
    <path d="M13 13l13 13" stroke="#eef1ff" stroke-width="7" stroke-linecap="round"/>
    <path d="M-9-6a11 11 0 017-7" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round"/>
  </g>
  <path d="M56 244h26v8H54zM118 244h26v8h-28z" fill="#2b1533"/>`;
}

function bodyWork(c) {
  // Hunched over a laptop with the wired headphones on.
  return `
  <path d="M66 176h68l6 74H60z" fill="${c.dark}"/>
  ${torso(c.main)}
  ${limb("M74 132C60 146 56 162 58 182", c.dark)}
  ${limb("M126 132C140 146 144 162 142 182", c.dark)}
  <rect x="62" y="172" width="76" height="8" rx="4" fill="${c.alt}"/>
  <path d="M56 196h88l12 36H44z" fill="#c9d4f5"/>
  <path d="M62 200h76l9 28H53z" fill="#1d0f28"/>
  <path d="M68 207h32M68 214h48M68 221h24" stroke="${c.trim}" stroke-width="3" stroke-linecap="round"/>
  <rect x="40" y="232" width="120" height="8" rx="4" fill="#9fb0d8"/>`;
}

function bodyWin(c) {
  // Halter top + mini over black leggings, peace sign up.
  return `
  <path d="M74 176q10 8 26 8t26-8l10 34q-36 12-72 0z" fill="${c.trim}"/>
  <path d="M84 210l-4 40h16l2-40zM116 210l4 40h-16l-2-40z" fill="#1d0f28"/>
  ${torso(c.main, 178)}
  ${limb("M74 130C60 144 55 162 56 182", c.dark)}${hand(55, 188)}
  ${limb("M126 130C142 122 150 106 150 92", c.dark)}
  <path d="M76 120q24 14 48 0" stroke="${c.alt}" stroke-width="3" fill="none"/>
  <path d="M64 176q36 12 72 0" stroke="${c.alt}" stroke-width="4" fill="none"/>
  <g transform="translate(148 86)">
    <circle cx="0" cy="4" r="9" fill="${SKIN}"/>
    <rect x="-7" y="-14" width="6" height="18" rx="3" fill="${SKIN}" transform="rotate(-10)"/>
    <rect x="2" y="-16" width="6" height="20" rx="3" fill="${SKIN}" transform="rotate(10)"/>
  </g>
  <path d="M76 246h22v8H74zM102 246h22v8h-24z" fill="#2b1533"/>`;
}

const BODIES = { sweep: bodySweep, search: bodySearch, work: bodyWork, win: bodyWin };

/** Wired headphones sit over the hair, so they're drawn last. */
const headphones = `
<path d="M64 62a36 36 0 0172 0" stroke="#2b1533" stroke-width="6" fill="none"/>
<rect x="54" y="56" width="16" height="26" rx="7" fill="#2b1533"/>
<rect x="130" y="56" width="16" height="26" rx="7" fill="#2b1533"/>
<rect x="57" y="60" width="10" height="18" rx="5" fill="#b26bff"/>
<rect x="133" y="60" width="10" height="18" rx="5" fill="#b26bff"/>
<path d="M62 82q-10 40 4 70" stroke="#2b1533" stroke-width="3" fill="none"/>`;

/** Sunglasses pushed up into the hair. */
const shades = `
<path d="M72 22h56" stroke="#2b1533" stroke-width="3"/>
<rect x="70" y="18" width="26" height="13" rx="6" fill="#ff5fa2" fill-opacity=".65" stroke="#2b1533" stroke-width="2.4"/>
<rect x="104" y="18" width="26" height="13" rx="6" fill="#ff5fa2" fill-opacity=".65" stroke="#2b1533" stroke-width="2.4"/>`;

const EXTRAS = { sweep: shades, work: headphones, search: "", win: "" };

/**
 * Returns an <svg> string. `name` is one of sweep | search | work | win.
 * Unknown names fall back to the mascot rather than rendering nothing.
 */
export function girl(name = "sweep", size = "md") {
  const key = BODIES[name] ? name : "sweep";
  const c = FITS[key];
  return `<svg class="girl ${size}" viewBox="0 0 200 260" xmlns="http://www.w3.org/2000/svg"
      role="img" aria-label="JobSweep mascot">
    ${backHair}
    ${BODIES[key](c)}
    ${face}
    ${EXTRAS[key]}
  </svg>`;
}

/** A butterfly, for the drifting desktop decoration. */
export function butterfly(a = "#ff5fa2", b = "#b26bff") {
  return `<svg class="flutter" viewBox="0 0 60 50" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M29 25C20 6 4 4 4 17c0 12 13 17 25 8z" fill="${a}"/>
    <path d="M31 25C40 6 56 4 56 17c0 12-13 17-25 8z" fill="${b}"/>
    <path d="M29 25C21 40 8 44 8 34c0-8 11-13 21-9z" fill="${b}" opacity=".85"/>
    <path d="M31 25c8 15 21 19 21 9 0-8-11-13-21-9z" fill="${a}" opacity=".85"/>
    <ellipse cx="30" cy="26" rx="2.4" ry="10" fill="#2b1533"/>
    <path d="M29 17l-5-8M31 17l5-8" stroke="#2b1533" stroke-width="1.8" stroke-linecap="round"/>
  </svg>`;
}

/** Mount the fixed desktop decoration. Idempotent — safe to call twice. */
export function mountDecor() {
  if (document.getElementById("decor")) return;
  const d = document.createElement("div");
  d.id = "decor";
  d.innerHTML =
    `<div class="mascot">${girl("sweep", "lg")}</div>` +
    ["a", "b", "c"].map((cls, i) => butterfly(
      ["#ff5fa2", "#5bc8ff", "#b26bff"][i],
      ["#b26bff", "#a5b4fc", "#ff2d95"][i],
    ).replace('class="flutter"', `class="flutter ${cls}"`)).join("");
  document.body.appendChild(d);
}
