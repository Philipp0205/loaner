// Eurobox drawings (short-side front) and inserts, as inline SVG. Mockup only.
(function () {
  let uid = 0;
  const L = { hi: "#d3d6d9", top: "#c3c6c9", mid: "#adafb2", low: "#9b9ea1", edge: "#6f7276", rib: "#8b8e92", ribHi: "#c9cccf" };
  const D = { hi: "#8e9297", top: "#7f8388", mid: "#6c7075", low: "#5b5f64", edge: "#3b3e42", rib: "#52565b", ribHi: "#8a8e93" };

  // Crate front, 300 x 210 (short side 400 x 280 mm).
  function crate(o = {}) {
    const id = "c" + (++uid);
    const P = o.dark ? D : L;
    const label = o.label ?? "";
    const lsize = o.lsize ?? (label.length > 11 ? 17 : 20);
    const lanchor = o.lalign === "left" ? `x="96" text-anchor="start"` : `x="150" text-anchor="middle"`;
    const sub = o.sub ?? "";
    const qr = o.qr ? `
      <g transform="translate(219 104)"><rect x="-3" y="-3" width="34" height="34" rx="3" fill="#fff" stroke="#7c7f83" stroke-width="1"/>${qrGlyph(28)}</g>` : "";
    const stamp = o.stamp ? `
      <g transform="translate(206 30) rotate(8)">
        <rect x="0" y="0" width="70" height="22" rx="3" fill="none" stroke="#c2413a" stroke-width="2" opacity=".85"/>
        <text x="35" y="15.5" text-anchor="middle" font-size="11" font-weight="800" letter-spacing="1.2" fill="#c2413a" opacity=".9">${o.stamp}</text>
      </g>` : "";
    return `
<svg class="crate-svg" viewBox="0 0 300 210" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${label} Eurobox">
  <defs>
    <linearGradient id="body${id}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${P.top}"/><stop offset=".55" stop-color="${P.mid}"/><stop offset="1" stop-color="${P.low}"/>
    </linearGradient>
    <linearGradient id="rim${id}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${P.hi}"/><stop offset="1" stop-color="${P.top}"/>
    </linearGradient>
    <linearGradient id="col${id}" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="${P.low}"/><stop offset=".35" stop-color="${P.hi}"/><stop offset="1" stop-color="${P.low}"/>
    </linearGradient>
    <linearGradient id="hole${id}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#2b2d30"/><stop offset="1" stop-color="#4a4d51"/>
    </linearGradient>
  </defs>
  <ellipse cx="150" cy="203" rx="138" ry="5" fill="rgba(0,0,0,${o.dark ? ".45" : ".16"})"/>
  <!-- stacking rim -->
  <path d="M6 8 h288 a6 6 0 0 1 6 6 v14 a6 6 0 0 1 -6 6 h-288 a6 6 0 0 1 -6 -6 v-14 a6 6 0 0 1 6 -6z" fill="url(#rim${id})" stroke="${P.edge}" stroke-width="1.5"/>
  <path d="M8 12 h284" stroke="#ffffff" stroke-opacity="${o.dark ? ".18" : ".55"}" stroke-width="2" stroke-linecap="round"/>
  <!-- body -->
  <path d="M12 34 h276 v150 a10 10 0 0 1 -10 10 h-256 a10 10 0 0 1 -10 -10z" fill="url(#body${id})" stroke="${P.edge}" stroke-width="1.5"/>
  <!-- corner columns -->
  <rect x="14" y="36" width="22" height="150" rx="3" fill="url(#col${id})" opacity=".9"/>
  <rect x="264" y="36" width="22" height="150" rx="3" fill="url(#col${id})" opacity=".9"/>
  ${ribs(40, 40, 26, 140, P)}
  ${ribs(234, 40, 26, 140, P)}
  <!-- recessed centre panel -->
  <rect x="70" y="40" width="160" height="146" rx="6" fill="#000" opacity="${o.dark ? ".10" : ".05"}"/>
  <rect x="71" y="41" width="158" height="144" rx="6" fill="none" stroke="#fff" stroke-opacity=".18"/>
  <!-- handle cutout -->
  <rect x="104" y="52" width="92" height="28" rx="14" fill="url(#hole${id})"/>
  <rect x="104" y="52" width="92" height="28" rx="14" fill="none" stroke="#1d1f21" stroke-opacity=".55" stroke-width="1.5"/>
  <path d="M118 78 h64" stroke="#fff" stroke-opacity=".35" stroke-width="2" stroke-linecap="round"/>
  ${o.heart ? `<path transform="translate(150 66) scale(.62) translate(-12 -11)" d="M12 21 C 4 15, 0 10, 0 6 C 0 2.5, 2.6 0, 6 0 C 8.4 0, 10.6 1.3, 12 3.4 C 13.4 1.3, 15.6 0, 18 0 C 21.4 0, 24 2.5, 24 6 C 24 10, 20 15, 12 21 Z" fill="#e5484d"/>` : ""}
  <!-- label slot -->
  <rect x="86" y="98" width="128" height="74" rx="4" fill="${o.dark ? "#b9b5a8" : "#fbfaf5"}" stroke="#7c7f83" stroke-width="1.5"/>
  <path d="M86 102 h128" stroke="#000" stroke-opacity=".12" stroke-width="3"/>
  <path d="M90 98 v-4 h120 v4" fill="none" stroke="${P.edge}" stroke-width="1.5"/>
  <text ${lanchor} y="${o.ly ?? (sub ? 130 : 141)}" font-family="Inter, sans-serif" font-size="${lsize}" font-weight="750" fill="#1d1f21" letter-spacing="-.3">${label}</text>
  ${sub ? `<text ${lanchor} y="${(o.ly ?? 130) + 22}" font-family="Inter, sans-serif" font-size="12.5" font-weight="550" fill="#4b4e52">${sub}</text>` : ""}
  ${qr}
  <!-- foot -->
  <path d="M22 194 h256 v4 a6 6 0 0 1 -6 6 h-244 a6 6 0 0 1 -6 -6z" fill="${P.low}" stroke="${P.edge}" stroke-width="1.5"/>
  ${stamp}
</svg>`;
  }

  function ribs(x, y, w, h, P) {
    let s = "";
    const n = 4;
    for (let i = 0; i < n; i++) {
      const rx = x + 2 + i * (w / n);
      s += `<rect x="${rx}" y="${y}" width="3" height="${h}" rx="1.5" fill="${P.rib}"/>`;
      s += `<rect x="${rx + 3}" y="${y}" width="1.2" height="${h}" fill="${P.ribHi}" opacity=".8"/>`;
    }
    return s;
  }

  // Decorative QR-looking glyph (not a real code).
  function qrGlyph(size) {
    const n = 9, c = size / n;
    const pat = [
      "111111101", "100010001", "101110111", "100010101", "111111101",
      "001001000", "110111011", "010001001", "111010111"];
    let s = `<rect width="${size}" height="${size}" fill="#fff"/>`;
    for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (pat[r][k] === "1") s += `<rect x="${k * c}" y="${r * c}" width="${c}" height="${c}" fill="#15171a"/>`;
    return s;
  }

  // Insert (small bin) seen from the front, 120 x 96.
  function insert(o = {}) {
    const id = "i" + (++uid);
    const P = o.dark ? D : L;
    const tint = o.tint || null;
    return `
<svg class="insert-svg" viewBox="0 0 120 96" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${o.label ?? ""} insert">
  <defs>
    <linearGradient id="ib${id}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${tint ? tint.top : P.top}"/><stop offset="1" stop-color="${tint ? tint.low : P.low}"/>
    </linearGradient>
  </defs>
  <ellipse cx="60" cy="92" rx="52" ry="3" fill="rgba(0,0,0,${o.dark ? ".4" : ".14"})"/>
  <path d="M4 6 h112 a4 4 0 0 1 4 4 v6 a4 4 0 0 1 -4 4 h-112 a4 4 0 0 1 -4 -4 v-6 a4 4 0 0 1 4 -4z" fill="${tint ? tint.top : P.hi}" stroke="${P.edge}" stroke-width="1.3"/>
  <path d="M8 20 h104 v60 a6 6 0 0 1 -6 6 h-92 a6 6 0 0 1 -6 -6z" fill="url(#ib${id})" stroke="${P.edge}" stroke-width="1.3"/>
  ${iribs(12, 24, P)}${iribs(96, 24, P)}
  <rect x="30" y="25" width="60" height="11" rx="5.5" fill="#2f3236"/>
  <path d="M36 35 h48" stroke="#fff" stroke-opacity=".3" stroke-width="1.4" stroke-linecap="round"/>
  <rect x="28" y="44" width="64" height="32" rx="3" fill="${o.dark ? "#c2beb1" : "#fbfaf5"}" stroke="#7c7f83" stroke-width="1.2"/>
  <text x="60" y="${o.sub ? 58 : 64}" text-anchor="middle" font-family="Inter, sans-serif" font-size="${(o.label || "").length > 9 ? 10 : 12}" font-weight="750" fill="#1d1f21">${o.label ?? ""}</text>
  ${o.sub ? `<text x="60" y="70" text-anchor="middle" font-family="Inter, sans-serif" font-size="8.5" font-weight="550" fill="#55585c">${o.sub}</text>` : ""}
</svg>`;
  }
  function iribs(x, y, P) {
    let s = "";
    for (let i = 0; i < 3; i++) s += `<rect x="${x + i * 4.5}" y="${y}" width="2" height="56" rx="1" fill="${P.rib}"/>`;
    return s;
  }

  // Top-down crate with inserts inside. 358 x 236.
  function topdown(items, o = {}) {
    const P = o.dark ? D : L;
    const W = 358, H = 236;
    const ix0 = 26, iy0 = 22, gap = 8;
    const cw = (W - ix0 * 2 - gap * 2) / 3, ch = (H - iy0 * 2 - gap) / 2;
    let cells = "";
    items.forEach((it, k) => {
      const c = k % 3, r = Math.floor(k / 3);
      const x = ix0 + c * (cw + gap), y = iy0 + r * (ch + gap);
      cells += insertTop(x, y, cw, ch, it, P, o.dark);
    });
    return `
<svg class="top-svg" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Top view of the box with inserts">
  <rect x="3" y="3" width="${W - 6}" height="${H - 6}" rx="12" fill="${P.mid}" stroke="${P.edge}" stroke-width="2"/>
  <rect x="14" y="14" width="${W - 28}" height="${H - 28}" rx="6" fill="${o.dark ? "#43474b" : "#8d9094"}"/>
  ${[[3,3],[W-25,3],[3,H-25],[W-25,H-25]].map(([x,y]) => `<rect x="${x}" y="${y}" width="22" height="22" rx="5" fill="${P.hi}" stroke="${P.edge}" stroke-width="1.5"/>`).join("")}
  <rect x="6" y="${H / 2 - 24}" width="9" height="48" rx="4.5" fill="#2b2d30"/>
  <rect x="${W - 15}" y="${H / 2 - 24}" width="9" height="48" rx="4.5" fill="#2b2d30"/>
  ${cells}
</svg>`;
  }
  function pill(cx, y, text, kind) {
    const w = text.length * 6.1 + 16;
    const fill = kind === "primary" ? "#000" : "#fff";
    const ink = kind === "primary" ? "#fff" : "#1d1f21";
    const stroke = kind === "ghost" ? "#1d1f21" : "none";
    return `<rect x="${cx - w / 2}" y="${y}" width="${w}" height="20" rx="10" fill="${fill}" stroke="${stroke}" stroke-width="1.3"/>
      <text x="${cx}" y="${y + 14}" text-anchor="middle" font-family="Inter" font-size="11" font-weight="700" fill="${ink}">${text}</text>`;
  }
  function insertTop(x, y, w, h, it, P, dark) {
    const gone = it.state === "out";
    const cx = x + w / 2;
    let s = `<g>`;
    if (gone) {
      s += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="${dark ? "#34373b" : "#74777b"}" stroke="${dark ? "#9a9ea3" : "#eceef0"}" stroke-width="2" stroke-dasharray="6 5"/>`;
      s += `<text x="${cx}" y="${y + 30}" text-anchor="middle" font-family="Inter" font-size="13" font-weight="750" fill="#ffffff">${it.name}</text>`;
      s += `<text x="${cx}" y="${y + 46}" text-anchor="middle" font-family="Inter" font-size="10.5" font-weight="600" fill="#f3e3c2">out · ${it.who}</text>`;
      s += pill(cx, y + h - 28, "Ask", "ghost").replace('fill="#fff"', 'fill="none"').replace('stroke="#1d1f21"', 'stroke="#ffffff"').replace('fill="#1d1f21"', 'fill="#ffffff"');
      s += `</g>`;
      return s;
    }
    s += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="${dark ? "#a3a7ab" : "#c9cccf"}" stroke="${P.edge}" stroke-width="1.6"/>`;
    s += `<rect x="${x + 6}" y="${y + 6}" width="${w - 12}" height="${h - 12}" rx="3" fill="${dark ? "#8b8f94" : "#dcdee0"}"/>`;
    s += `<rect x="${cx - 14}" y="${y + 1.5}" width="28" height="4" rx="2" fill="#2f3236" opacity=".8"/>`;
    s += `<text x="${cx}" y="${y + 32}" text-anchor="middle" font-family="Inter" font-size="13" font-weight="750" fill="#1d1f21">${it.name}</text>`;
    s += `<text x="${cx}" y="${y + 47}" text-anchor="middle" font-family="Inter" font-size="10.5" font-weight="550" fill="#4b4e52">${it.sub ?? "in the box"}</text>`;
    s += pill(cx, y + h - 28, "Borrow", "primary");
    s += `</g>`;
    return s;
  }

  window.Box = { crate, insert, topdown, qrGlyph };
})();
