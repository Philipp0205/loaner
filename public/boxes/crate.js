import { escapeXml, insertCount, labelSize, labelText, palette } from "./pure.js";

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

/** The plastic parts: stacking rim, body, corner columns with ribs, recessed panel and the handle cutout. */
function shell(id, p, dark) {
  return `<g opacity="${p.alpha}">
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

/** The cream label slot with the box name and the small count line. Cream in every color so the name reads. */
function label(name, count, p, dark) {
  const sub = insertCount(count);
  return `<rect x="86" y="98" width="128" height="74" rx="4" fill="${dark ? "#b9b5a8" : "#fbfaf5"}" stroke="#7c7f83" stroke-width="1.5"/>
    <path d="M86 102 h128" stroke="#000" stroke-opacity=".12" stroke-width="3"/>
    <path d="M90 98 v-4 h120 v4" fill="none" stroke="${p.edge}" stroke-width="1.5"/>
    <text class="crate-name" x="150" y="130" text-anchor="middle" font-family="Inter, sans-serif" font-size="${labelSize(name)}" font-weight="750" fill="#1d1f21" letter-spacing="-.3">${escapeXml(labelText(name))}</text>
    <text x="150" y="152" text-anchor="middle" font-family="Inter, sans-serif" font-size="12.5" font-weight="550" fill="#4b4e52">${escapeXml(sub)}</text>`;
}

/**
 * A Eurobox front as an SVG string (300 x 210, handle cutout, ribs, cream label slot). `color` is one of the seven
 * color names, `dark` picks the dark palette, `name` is user text and is escaped, `count` is the insert count.
 */
export function crateSvg({ color = "gray", dark = false, name = "", count = 0 } = {}) {
  uid += 1;
  const id = `c${uid}`;
  const p = palette(color, dark);
  const aria = escapeXml(`${name} Eurobox, ${insertCount(count)}`);
  return `<svg class="crate-svg" data-color="${escapeXml(color)}" viewBox="0 0 300 210" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${aria}">
  ${defs(id, p)}
  <ellipse cx="150" cy="203" rx="138" ry="5" fill="rgba(0,0,0,${dark ? ".45" : ".16"})"/>
  ${shell(id, p, dark)}
  ${label(name, count, p, dark)}
  <path d="M22 194 h256 v4 a6 6 0 0 1 -6 6 h-244 a6 6 0 0 1 -6 -6z" fill="${p.low}" stroke="${p.edge}" stroke-width="1.5"/>
</svg>`;
}
