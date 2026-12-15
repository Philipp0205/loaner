import { escapeXml, insertCount, labelSize, labelText, palette } from "./pure.js";
import { DEFAULT_SIZE, crateLayout, mapPoint, nameChars, textSize } from "./sizes.js";

let uid = 0;

/** The vertical ribs on one corner column of the crate front. */
function ribs(x, y, w, h, p) {
  let out = "";
  const n = 4;
  for (let i = 0; i < n; i += 1) {
    const rx = x + 2 + i * (w / n);
    out += `<rect x="${rx}" y="${y}" width="3" height="${h}" rx="1.5" fill="${p.rib}"/>`;
    out += `<rect x="${rx + 3}" y="${y}" width="1.2" height="${h}" fill="${p.ribHi}" opacity=".8"/>`;
  }
  return out;
}

/** The gradients one crate uses, keyed by a unique id so several crates on a page do not clash. */
function defs(id, p) {
  return `<defs>
    <linearGradient id="body${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${p.top}"/><stop offset=".55" stop-color="${p.mid}"/><stop offset="1" stop-color="${p.low}"/></linearGradient>
    <linearGradient id="rim${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${p.hi}"/><stop offset="1" stop-color="${p.top}"/></linearGradient>
    <linearGradient id="col${id}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${p.low}"/><stop offset=".35" stop-color="${p.hi}"/><stop offset="1" stop-color="${p.low}"/></linearGradient>
    <linearGradient id="hole${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b2d30"/><stop offset="1" stop-color="#4a4d51"/></linearGradient>
  </defs>`;
}

/** The plastic parts: stacking rim, body, corner columns with ribs, recessed panel and the handle cutout. `alpha` is the group opacity. */
function shell(id, p, dark, alpha = p.alpha) {
  return `<g opacity="${alpha}">
    <path d="M6 8 h288 a6 6 0 0 1 6 6 v14 a6 6 0 0 1 -6 6 h-288 a6 6 0 0 1 -6 -6 v-14 a6 6 0 0 1 6 -6z" fill="url(#rim${id})" stroke="${p.edge}" stroke-width="1.5"/>
    <path d="M8 12 h284" stroke="#ffffff" stroke-opacity="${dark ? ".18" : ".55"}" stroke-width="2" stroke-linecap="round"/>
    <path d="M12 34 h276 v150 a10 10 0 0 1 -10 10 h-256 a10 10 0 0 1 -10 -10z" fill="url(#body${id})" stroke="${p.edge}" stroke-width="1.5"/>
    <rect x="14" y="36" width="22" height="150" rx="3" fill="url(#col${id})" opacity=".9"/>
    <rect x="264" y="36" width="22" height="150" rx="3" fill="url(#col${id})" opacity=".9"/>
    ${ribs(40, 40, 26, 140, p)}${ribs(234, 40, 26, 140, p)}
    <rect x="70" y="40" width="160" height="146" rx="6" fill="#000" opacity="${dark ? ".10" : ".05"}"/>
    <rect x="71" y="41" width="158" height="144" rx="6" fill="none" stroke="#fff" stroke-opacity=".18"/>
    <rect x="104" y="52" width="92" height="28" rx="14" fill="url(#hole${id})"/>
    <rect x="104" y="52" width="92" height="28" rx="14" fill="none" stroke="#1d1f21" stroke-opacity=".55" stroke-width="1.5"/>
    <path d="M118 78 h64" stroke="#fff" stroke-opacity=".35" stroke-width="2" stroke-linecap="round"/>
  </g>`;
}

/** The cream label slot art, drawn with the crate so it scales with it. Cream in every color so the name reads. */
function labelArt(p, dark) {
  return `<rect x="86" y="98" width="128" height="74" rx="4" fill="${dark ? "#b9b5a8" : "#fbfaf5"}" stroke="#7c7f83" stroke-width="1.5"/>
    <path d="M86 102 h128" stroke="#000" stroke-opacity=".12" stroke-width="3"/>
    <path d="M90 98 v-4 h120 v4" fill="none" stroke="${p.edge}" stroke-width="1.5"/>`;
}

/** The box name and the small count line. Text is never stretched: it is placed by the layout and sized from the width factor. */
function labelLines(name, count, layout) {
  const { sx } = layout;
  const nameY = mapPoint(layout, 150, 130).y;
  const subY = mapPoint(layout, 150, 152).y;
  const size = textSize(labelSize(name), sx, 11);
  return `<text class="crate-name" x="150" y="${nameY}" text-anchor="middle" font-family="Inter, sans-serif" font-size="${size}" font-weight="750" fill="#1d1f21" letter-spacing="-.3">${escapeXml(labelText(name, nameChars(sx)))}</text>
    <text x="150" y="${subY}" text-anchor="middle" font-family="Inter, sans-serif" font-size="${textSize(12.5, sx, 10)}" font-weight="550" fill="#4b4e52">${escapeXml(insertCount(count))}</text>`;
}

/** The faint bin shapes seen through a clear box: up to four rounded blocks standing in the body, one per insert. */
export function clearBins(count, p, dark) {
  const n = Math.min(Math.max(count, 0), 4);
  if (!n) return "";
  const gap = 8;
  const w = (252 - gap * (n - 1)) / n;
  let out = "";
  for (let i = 0; i < n; i += 1) {
    const x = 24 + i * (w + gap);
    out += `<rect class="clear-bin" x="${x}" y="${96 - (i % 2) * 6}" width="${w}" height="${88 + (i % 2) * 6}" rx="6" fill="${p.mid}" fill-opacity="${dark ? ".55" : ".5"}" stroke="${p.edge}" stroke-opacity=".5" stroke-width="1.5"/>`;
  }
  return `<g class="clear-bins">${out}</g>`;
}

/** The see-through look: contents behind a thin shell. Only used when the box is transparent. */
function clearArt(id, p, dark, count) {
  return `${clearBins(count, p, dark)}\n  ${shell(id, p, dark, dark ? 0.4 : 0.34)}`;
}

/**
 * A Eurobox front as an SVG string (viewBox 300 wide, 210 tall; taller only for 32 cm heights; handle cutout,
 * ribs, cream label slot). `color` is one of the seven color names, `dark` picks the dark palette, `name` is user
 * text and is escaped, `count` is the insert count. `size` is a box size id: the default 60x40x22 is the original
 * drawing, other sizes scale it (see sizes.js). `anchor` is "top" (box page) or "bottom" (racks). `transparent`
 * draws a clear plastic box: a thin shell with the contents showing through. Opaque output is unchanged.
 */
export function crateSvg({ color = "gray", dark = false, name = "", count = 0, size = DEFAULT_SIZE, anchor = "top", transparent = false } = {}) {
  uid += 1;
  const id = `c${uid}`;
  const p = palette(color, dark);
  const layout = crateLayout(size, anchor);
  const aria = escapeXml(`${name} Eurobox, ${insertCount(count)}`);
  const shadow = `<ellipse cx="150" cy="203" rx="138" ry="5" fill="rgba(0,0,0,${dark ? ".45" : ".16"})"/>`;
  const base = `<path d="M22 194 h256 v4 a6 6 0 0 1 -6 6 h-244 a6 6 0 0 1 -6 -6z" fill="${p.low}" stroke="${p.edge}" stroke-width="1.5"${transparent ? ' opacity=".5"' : ""}/>`;
  const art = `${shadow}\n  ${transparent ? clearArt(id, p, dark, count) : shell(id, p, dark)}\n  ${labelArt(p, dark)}`;
  const picture = layout.isDefault
    ? `${art}\n    ${labelLines(name, count, layout)}\n  ${base}`
    : `<g transform="${layout.transform}">\n  ${art}\n  ${base}\n  </g>\n  ${labelLines(name, count, layout)}`;
  return `<svg class="crate-svg" data-color="${escapeXml(color)}" viewBox="0 0 ${layout.frameWidth} ${layout.frameHeight}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${aria}">
  ${defs(id, p)}
  ${picture}
</svg>`;
}
