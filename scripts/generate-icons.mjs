// Writes the app icons to public/icons. Run: npm run icons
// Rasterises icon.svg with Chromium (via playwright-core, already a devDependency)
// so the PNGs match the SVG exactly. No extra runtime or dev dependencies.
// Outputs: icon-192/512.png (rounded, transparent corners), icon-maskable-192/512.png
// (full-bleed Eurobox gray, artwork at 70 percent), apple-touch-icon.png (180, full bleed).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "public", "icons");
const BG = "#8F969B"; // Eurobox gray, about RAL 7001, the icon background
const CORNER = 0.22; // rounded-square radius for "any" icons, as a fraction of size
const MASKABLE_SCALE = 0.7; // artwork share of the maskable canvas, inside the 80 percent safe circle

const JOBS = [
  { name: "icon-192.png", size: 192, kind: "any" },
  { name: "icon-512.png", size: 512, kind: "any" },
  { name: "icon-maskable-192.png", size: 192, kind: "maskable" },
  { name: "icon-maskable-512.png", size: 512, kind: "maskable" },
  { name: "apple-touch-icon.png", size: 180, kind: "full" },
];

const iconData = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(fs.readFileSync(path.join(OUT, "icon.svg"), "utf8"))}`;

function pageHtml(size, kind) {
  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    html, body { margin: 0; padding: 0; background: transparent; overflow: hidden; }
    canvas { display: block; }
  </style>
</head>
<body>
  <canvas id="out" width="${size}" height="${size}"></canvas>
  <script>
    const done = (ok, err) => { window.__icon = ok ? "ok" : String(err || "fail"); };
    const img = new Image();
    img.onload = () => {
      try {
        const size = ${size};
        const ctx = document.getElementById("out").getContext("2d");
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        const kind = ${JSON.stringify(kind)};
        if (kind === "any") {
          ctx.beginPath();
          ctx.roundRect(0, 0, size, size, size * ${CORNER});
          ctx.clip();
        }
        if (kind === "maskable") {
          ctx.fillStyle = ${JSON.stringify(BG)};
          ctx.fillRect(0, 0, size, size);
          const inner = size * ${MASKABLE_SCALE};
          const offset = (size - inner) / 2;
          ctx.drawImage(img, offset, offset, inner, inner);
        } else {
          ctx.drawImage(img, 0, 0, size, size);
        }
        done(true);
      } catch (error) {
        done(false, error);
      }
    };
    img.onerror = () => done(false, "image error");
    img.src = ${JSON.stringify(iconData)};
  </script>
</body>
</html>`;
}

async function launchBrowser() {
  const args = ["--hide-scrollbars"];
  try {
    return await chromium.launch({ channel: "chrome", headless: true, args });
  } catch {
    return await chromium.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args });
  }
}

const browser = await launchBrowser();
try {
  fs.mkdirSync(OUT, { recursive: true });
  for (const { name, size, kind } of JOBS) {
    const page = await browser.newPage({ deviceScaleFactor: 1, viewport: { width: size, height: size } });
    await page.setContent(pageHtml(size, kind), { waitUntil: "load" });
    await page.waitForFunction(() => window.__icon !== undefined);
    const state = await page.evaluate(() => window.__icon);
    if (state !== "ok") throw new Error(`${name}: ${state}`);
    const buf = await page.locator("#out").screenshot({ type: "png", omitBackground: true });
    fs.writeFileSync(path.join(OUT, name), buf);
    await page.close();
  }
} finally {
  await browser.close();
}
console.log("wrote icons to", OUT);
