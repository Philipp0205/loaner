import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { api, withApp } from "./http.js";

const read = (file: string) => fs.readFileSync(new URL(`../public/${file}`, import.meta.url));

test("logo.svg and mark.svg are served as SVG", async () => {
  await withApp(async (app) => {
    for (const file of ["/logo.svg", "/icons/mark.svg"]) {
      const res = await api(app, "GET", file);
      assert.equal(res.status, 200, file);
      assert.match(res.type, /^image\/svg\+xml/, file);
      assert.match(res.bytes.toString("utf8"), /<svg[\s>]/, file);
    }
  });
});

test("the four app icons are PNGs at the sizes the manifest lists", () => {
  const manifest = JSON.parse(read("manifest.webmanifest").toString("utf8")) as { icons: { src: string; sizes: string }[] };
  for (const name of ["icon-192", "icon-512", "icon-maskable-192", "icon-maskable-512"]) {
    const bytes = read(`icons/${name}-v2.png`);
    assert.deepEqual([...bytes.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47], name);
    const size = Number(name.split("-").pop());
    assert.equal(bytes.readUInt32BE(16), size, `${name} width`);
    assert.equal(bytes.readUInt32BE(20), size, `${name} height`);
    const entry = manifest.icons.find((icon) => icon.src === `/icons/${name}-v2.png`);
    assert.equal(entry?.sizes, `${size}x${size}`, `${name} in manifest`);
  }
});

test("the manifest is installable, its icons are new -v2 PNGs, and pages link it with ?v=2", () => {
  type Icon = { src: string; sizes: string; type: string; purpose?: string };
  const m = JSON.parse(read("manifest.webmanifest").toString("utf8")) as Record<string, unknown> & { icons: Icon[] };
  assert.equal(m.name, "Boxophil");
  assert.equal(m.short_name, "Boxophil");
  assert.equal(m.display, "standalone");
  for (const key of ["background_color", "theme_color", "start_url", "id"]) {
    assert.ok(typeof m[key] === "string" && (m[key] as string).length > 0, key);
  }
  assert.ok(m.icons.some((i) => i.sizes === "512x512" && i.type === "image/png"), "a 512 PNG icon");
  assert.ok(m.icons.some((i) => i.purpose === "maskable"), "a maskable icon");
  for (const icon of m.icons) {
    assert.match(icon.src, /-v2\.png$/, icon.src);
    const bytes = read(icon.src.slice(1));
    assert.deepEqual([...bytes.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47], `${icon.src} is a PNG`);
    assert.equal(`${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`, icon.sizes, `${icon.src} size`);
  }
  for (const page of ["index.html", "landing.html"]) {
    assert.match(read(page).toString("utf8"), /<link rel="manifest" href="\/manifest\.webmanifest\?v=2">/, page);
  }
});

test("the wordmark heading keeps the name Boxophil and hides the image from screen readers", () => {
  const util = read("util.js").toString("utf8");
  assert.match(util, /"aria-label": "Boxophil"/);
  assert.match(util, /alt: ""/);
  for (const file of ["gate.js", "browse.js"]) assert.match(read(file).toString("utf8"), /wordmarkHeading\(\)/, file);
});
