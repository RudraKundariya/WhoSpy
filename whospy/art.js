// All artwork is drawn here as SVG
export const hat = (c = "#fff", w = 44) => `<svg class="hat" width="${w}" height="${w * .75}" viewBox="0 0 48 36" aria-hidden="true"><path d="M13 18 16 5q1-3 4-2l4 2 4-2q3-1 4 2l3 13z" fill="${c}"/><path d="M3 20q21-8 42 0-3 5-21 5T3 20z" fill="${c}"/><path d="M13 29h9l2 2 2-2h9q-1 6-5 6t-5-3h-2q-1 3-5 3t-5-6z" fill="${c}"/></svg>`;

const person = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})"><circle cx="0" cy="0" r="17"/><path d="M-32 75q0-52 32-52t32 52z"/></g>`;
export const spy = (mark = "") => `<svg class="art" viewBox="0 0 320 240" aria-hidden="true">
<path d="M130 0h60l90 240H40z" fill="#7c8cff" opacity=".18"/>
<g fill="#1b2168">${person(40, 130, 1)}${person(88, 105, 1.1)}${person(236, 108, 1.1)}${person(284, 132, 1)}</g>
<path d="M82 240q4-92 52-106l26 26 26-26q50 14 54 106z" fill="#0b0d2c" stroke="#ff2d46" stroke-width="3"/>
<circle cx="160" cy="105" r="36" fill="#0b0d2c"/>
<path d="M125 82l10-44q3-9 13-6l12 5 12-5q10-3 13 6l10 44z" fill="#8d0f2b" stroke="#ff2d46" stroke-width="3"/>
<path d="M96 88q64-26 128 0-10 15-64 15T96 88z" fill="#a8122f" stroke="#ff2d46" stroke-width="3"/>
<path d="M138 112h18v8q-9 7-18 0zm26 0h18v8q-9 7-18 0zM156 114h8" fill="#ff6b7d" stroke="#ff6b7d" stroke-width="2"/>
${mark ? `<text x="160" y="212" text-anchor="middle" font-size="60" font-weight="800" fill="#8fa2ff">${mark}</text>` : ""}
<g class="spark" stroke="#ff2d46" stroke-width="6" stroke-linecap="round"><path d="M82 44l16 14M70 70l20 5M232 58l16-14"/></g></svg>`;

export const hourglass = `<svg class="hourglass" viewBox="0 0 120 150" aria-hidden="true"><path d="M28 18h64q0 40-26 57 26 17 26 57H28q0-40 26-57-26-17-26-57z" fill="#2b337f" stroke="#aab4ff" stroke-width="4"/><path d="M40 42h40q-5 18-20 29-15-11-20-29zM36 130q3-24 24-32 21 8 24 32z" fill="#ffc93c"/><path d="M60 70v30" stroke="#ffc93c" stroke-width="3" stroke-dasharray="4 4"/><rect x="18" y="6" width="84" height="14" rx="7" fill="#8791f5"/><rect x="18" y="130" width="84" height="14" rx="7" fill="#8791f5"/></svg>`;

export const trophy = `<svg class="trophy" viewBox="0 0 120 120" aria-hidden="true"><path d="M34 16h52v26q0 27-26 30-26-3-26-30z" fill="#ffc93c"/><path d="M34 24H18q0 28 24 30M86 24h16q0 28-24 30" fill="none" stroke="#ffc93c" stroke-width="7"/><path d="M53 70h14v18H53z" fill="#e0a100"/><path d="M38 88h44v16H38z" fill="#ffc93c"/><path d="M60 26l5 11 12 1-9 8 3 12-11-6-11 6 3-12-9-8 12-1z" fill="#fff3c4"/></svg>`;

const back = ["#2f7bf6", "#8b8fa8", "#2f9e8f", "#7a4d86", "#b9772f", "#c23b5a", "#5b57d9", "#3f8f4e"];
const skin = ["#f1c7a3", "#d99f77", "#b97a56", "#e6b08a"];
const shirt = ["#12327a", "#2b2f45", "#14634f", "#a3264f", "#e8861a", "#7c1d1d", "#2d2a86", "#215c2c"];
// Same name always gives the same character
export function face(name, size = 56) {
  const n = [...String(name)].reduce((t, c) => (t * 31 + c.codePointAt(0)) >>> 0, 7);
  const i = n % back.length;
  const top = [
    '<path d="M19 27q0-16 13-16t13 16q-7-8-13-8t-13 8z" fill="#201a2b"/>',
    '<path d="M18 40q-4-30 14-30t14 30l-6-2V24q-10 0-16-5v19z" fill="#2a1c24"/>',
    `<path d="M20 22q1-13 12-13t12 13z" fill="${shirt[(i + 3) % 8]}"/><path d="M19 21h30v4H19z" fill="${shirt[(i + 3) % 8]}"/>`,
    '<path d="M19 26q-2-17 15-16 13 1 11 16-4-9-9-9-6 7-17 9z" fill="#4a2c1d"/>'
  ][(n >>> 3) % 4];
  const eyes = (n >>> 6) % 3 === 0
    ? '<path d="M22 28h9v4q-4 4-9 0zm11 0h9v4q-5 4-9 0zM31 29h2" fill="#15121f" stroke="#15121f"/>'
    : '<circle cx="27" cy="30" r="1.8" fill="#15121f"/><circle cx="37" cy="30" r="1.8" fill="#15121f"/>';
  return `<svg class="face" width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true"><clipPath id="c${n}"><circle cx="32" cy="32" r="32"/></clipPath><g clip-path="url(#c${n})"><rect width="64" height="64" fill="${back[i]}"/><path d="M10 64q2-20 22-20t22 20z" fill="${shirt[i]}"/><path d="M28 38h8v9h-8z" fill="${skin[(n >>> 9) % 4]}"/><ellipse cx="32" cy="29" rx="12" ry="14" fill="${skin[(n >>> 9) % 4]}"/>${top}${eyes}<path d="M27 36q5 4 10 0" fill="none" stroke="#7a3b2e" stroke-width="1.8" stroke-linecap="round"/></g></svg>`;
}
