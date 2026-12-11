/**
 * The Eurobox mascot art: a small stackable crate in Eurobox gray with a lighter rim, ribbed corner columns and a
 * handle cutout on top, a face on the light panel, little arms and one Eurobox blue clip. Fixed colours, so it reads
 * in light and dark mode. The face layers carry the classes the kit mascot shows and hides by mood.
 */
export const MASCOT_ART = `<svg viewBox="0 0 120 120" aria-hidden="true" focusable="false">
  <g class="arm"><rect x="4" y="58" width="16" height="12" rx="6" fill="#8f969b" stroke="#5f6368" stroke-width="2"/></g>
  <g class="arm"><rect x="100" y="58" width="16" height="12" rx="6" fill="#8f969b" stroke="#5f6368" stroke-width="2"/></g>
  <rect x="16" y="26" width="88" height="80" rx="9" fill="#8f969b" stroke="#5f6368" stroke-width="2.5"/>
  <rect x="12" y="12" width="96" height="18" rx="7" fill="#b4babe" stroke="#5f6368" stroke-width="2.5"/>
  <rect x="42" y="17" width="36" height="8" rx="4" fill="#3b3f43"/>
  <path d="M17 31 h86" stroke="#fff" stroke-opacity=".45" stroke-width="2" stroke-linecap="round"/>
  <g fill="#000" fill-opacity=".2"><rect x="20" y="36" width="3" height="62" rx="1.5"/><rect x="26" y="36" width="3" height="62" rx="1.5"/><rect x="91" y="36" width="3" height="62" rx="1.5"/><rect x="97" y="36" width="3" height="62" rx="1.5"/></g>
  <rect x="31" y="36" width="58" height="52" rx="8" fill="#d3d7da" stroke="#5f6368" stroke-width="1.5"/>
  <circle cx="40" cy="68" r="5" fill="#f08a8a" fill-opacity=".55"/><circle cx="80" cy="68" r="5" fill="#f08a8a" fill-opacity=".55"/>
  <g class="ak-m ak-m-eyes-open"><g class="ak-m-pupils"><circle cx="48" cy="58" r="5.5" fill="#1d1f21"/><circle cx="72" cy="58" r="5.5" fill="#1d1f21"/><circle cx="50" cy="56" r="1.9" fill="#fff"/><circle cx="74" cy="56" r="1.9" fill="#fff"/></g></g>
  <g class="ak-m ak-m-eyes-big"><g class="ak-m-pupils"><circle cx="48" cy="58" r="8" fill="#1d1f21"/><circle cx="72" cy="58" r="8" fill="#1d1f21"/><circle cx="51" cy="55" r="2.8" fill="#fff"/><circle cx="75" cy="55" r="2.8" fill="#fff"/><circle cx="45" cy="61" r="1.4" fill="#fff"/><circle cx="69" cy="61" r="1.4" fill="#fff"/></g></g>
  <g class="ak-m ak-m-eyes-closed" fill="none" stroke="#1d1f21" stroke-width="2.8" stroke-linecap="round"><path d="M42 59 q6 5 12 0"/><path d="M66 59 q6 5 12 0"/></g>
  <g class="ak-m ak-m-brows-sad" stroke="#1d1f21" stroke-width="2.6" stroke-linecap="round"><path d="M42 48 l11 -4"/><path d="M78 48 l-11 -4"/></g>
  <path class="ak-m ak-m-tear" d="M44 66 q-3 5 0 7 q3 -2 0 -7z" fill="#1f5e9e"/>
  <path class="ak-m ak-m-mouth-smile" d="M52 72 q8 8 16 0" fill="none" stroke="#1d1f21" stroke-width="2.8" stroke-linecap="round"/>
  <g class="ak-m ak-m-mouth-wide"><path d="M50 70 q10 16 20 0z" fill="#1d1f21"/><path d="M55 76 q5 4 10 0 q-5 -3 -10 0z" fill="#e5707a"/></g>
  <path class="ak-m ak-m-mouth-sad" d="M52 78 q8 -7 16 0" fill="none" stroke="#1d1f21" stroke-width="2.8" stroke-linecap="round"/>
  <rect x="44" y="92" width="32" height="10" rx="4" fill="#1f5e9e" stroke="#164a7e" stroke-width="1.5"/>
  <path d="M48 95 h24" stroke="#fff" stroke-opacity=".5" stroke-width="1.5" stroke-linecap="round"/>
</svg>`;
