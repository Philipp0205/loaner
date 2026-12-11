// Builds the six demo photos of the example Camping box: SVG scenes rasterized to 480x480 JPEG.
// Run once with `node scripts/example-photos/build.mjs`; the JPEGs are committed.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../src/example/photos");
const SIZE = 480;
// The app's own thumbnail encoder (jpeg-js, quality 72, no chroma subsampling) is less compact than Chrome's.
// 95 keeps each photo at least as big as its thumbnail, so ?thumb=1 never grows the download.
const QUALITY = 95;

/** A 120x120 scene: soft vertical gradient, a ground shadow ellipse, then flat shapes. */
const scene = (bg1, bg2, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 120 120"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${bg1}"/><stop offset="1" stop-color="${bg2}"/></linearGradient></defs><rect width="120" height="120" fill="url(#g)"/>${body}</svg>`;

const shadow = (cx, cy, rx) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="4" fill="#000" opacity=".18"/>`;

const SCENES = {
  "tent.jpg": scene("#9fd0ee", "#5d8a4f", `<rect y="84" width="120" height="36" fill="#4e7a3f"/>${shadow(60, 92, 46)}<path d="M18 90 L60 32 L102 90Z" fill="#e8892f"/><path d="M60 32 L78 90 H42Z" fill="#c76a17"/><path d="M52 90 L60 62 L68 90Z" fill="#3a2a1c"/>`),
  "sleeping-bag.jpg": scene("#e9d8b4", "#c7a874", `${shadow(60, 86, 40)}<rect x="22" y="38" width="76" height="44" rx="22" fill="#2f6f9f"/><rect x="26" y="42" width="30" height="36" rx="16" fill="#3f86bb"/><path d="M60 40 v40" stroke="#1d4a6c" stroke-width="3"/><circle cx="88" cy="60" r="4" fill="#e8892f"/>`),
  "sleeping-mats.jpg": scene("#f1e1bd", "#d4b57e", `${shadow(60, 90, 40)}<rect x="24" y="30" width="72" height="26" rx="13" fill="#3f9a8a"/><rect x="28" y="34" width="28" height="18" rx="9" fill="#58b3a2"/><rect x="24" y="58" width="72" height="26" rx="13" fill="#e8892f"/><rect x="28" y="62" width="28" height="18" rx="9" fill="#f2a33a"/><path d="M70 30 v26 M70 58 v26" stroke="#2a2d30" stroke-width="3"/><path d="M82 30 v26 M82 58 v26" stroke="#2a2d30" stroke-width="3"/>`),
  "camping-stove.jpg": scene("#cfd6d9", "#8d979c", `${shadow(60, 90, 32)}<rect x="30" y="70" width="60" height="14" rx="4" fill="#3b3f43"/><rect x="44" y="52" width="32" height="20" rx="3" fill="#6d7378"/><path d="M60 40 q-8 -8 0 -16 q8 8 0 16z" fill="#f2a33a"/><rect x="38" y="84" width="44" height="4" fill="#2a2d30"/>`),
  "lamp.jpg": scene("#26334a", "#101826", `<circle cx="60" cy="63" r="30" fill="#f6dc7c" opacity=".25"/>${shadow(60, 93, 24)}<rect x="46" y="40" width="28" height="46" rx="10" fill="#e9e7df"/><rect x="42" y="34" width="36" height="10" rx="4" fill="#3b3f43"/><rect x="42" y="82" width="36" height="8" rx="4" fill="#3b3f43"/>`),
  "dishes.jpg": scene("#ecd3a6", "#c79a62", `<path d="M0 100 H120 M0 110 H120" stroke="#b58650" stroke-width="1" opacity=".6"/>${shadow(52, 92, 40)}<ellipse cx="46" cy="84" rx="26" ry="6" fill="#dfe6ea"/><ellipse cx="46" cy="76" rx="26" ry="6" fill="#f4f7f8"/><ellipse cx="46" cy="68" rx="26" ry="6" fill="#dfe6ea"/><ellipse cx="46" cy="60" rx="26" ry="6" fill="#f4f7f8"/><rect x="74" y="62" width="30" height="24" rx="4" fill="#6d7378"/><rect x="70" y="60" width="38" height="4" rx="2" fill="#3b3f43"/><rect x="84" y="80" width="16" height="18" rx="3" fill="#3f86bb"/><path d="M100 84 q8 0 0 10" fill="none" stroke="#3f86bb" stroke-width="3"/>`),
};

/** Headless Chrome: the installed channel, else the system binary. */
async function launchChrome() {
  try {
    return await chromium.launch({ channel: "chrome", headless: true });
  } catch {
    return await chromium.launch({ executablePath: "/usr/bin/google-chrome", headless: true });
  }
}

fs.mkdirSync(OUT, { recursive: true });
const browser = await launchChrome();
try {
  const page = await browser.newPage({ viewport: { width: SIZE, height: SIZE } });
  for (const [file, svg] of Object.entries(SCENES)) {
    await page.setContent(`<body style="margin:0">${svg}</body>`);
    const bytes = await page.screenshot({ type: "jpeg", quality: QUALITY, clip: { x: 0, y: 0, width: SIZE, height: SIZE } });
    fs.writeFileSync(path.join(OUT, file), bytes);
    console.log(file, bytes.length);
  }
} finally {
  await browser.close();
}
