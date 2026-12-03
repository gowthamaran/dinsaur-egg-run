/** Inline SVG icon set (24×24, currentColor) — no font or image downloads. */
const P: Record<string, string> = {
  jump: '<path d="M12 3l6 7h-4v5h-4v-5H6z"/><rect x="5" y="18" width="14" height="3" rx="1.5"/>',
  run: '<circle cx="14" cy="4" r="2.2"/><path d="M8 21l3-6 2.5 2V21h2v-5l-2.5-2.5 1-3.5 2 2.5H19v-2h-3l-2.5-3.2c-.4-.5-1-.8-1.6-.8-.3 0-.5 0-.8.1L6 8.5V13h2V9.8l2-.7-3 11.9z"/>',
  sneak: '<circle cx="15" cy="5" r="2.2"/><path d="M5 21l3.5-5 2.5 1.5L10 21h2l1.3-5-2.6-2 1.6-3.2 1.7 2.2H18v-2h-3l-2.2-2.8c-.5-.6-1.3-.9-2.1-.7L6 9.5V13h2v-2.2l1.6-.6L7.6 15 3 19.5z"/>',
  hand: '<path d="M7 11V5.5a1.5 1.5 0 013 0V10h.5V3.5a1.5 1.5 0 013 0V10h.5V4.5a1.5 1.5 0 013 0V11h.5V7.5a1.5 1.5 0 013 0V15c0 3.9-3.1 7-7 7h-1.3c-2 0-3.8-1-4.9-2.6L3.6 14a1.5 1.5 0 012.4-1.8L7 13.6z"/>',
  drop: '<path d="M12 21l-6-7h4V9h4v5h4z"/><ellipse cx="12" cy="5" rx="3" ry="3.6"/>',
  pause: '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>',
  help: '<path d="M12 2a10 10 0 100 20 10 10 0 000-20zm1 16h-2v-2h2zm2.1-7.7l-.9.9c-.7.8-1.2 1.4-1.2 2.8h-2v-.5c0-1.1.5-2.1 1.2-2.8l1.2-1.3c.4-.4.6-.9.6-1.4a2 2 0 00-4 0H8a4 4 0 018 0c0 .9-.4 1.7-.9 2.3z"/>',
  reset: '<path d="M12 5V1L7 6l5 5V7a5 5 0 11-5 5H5a7 7 0 107-7z"/>',
  coin: '<circle cx="12" cy="12" r="9.5" fill="#f2c230" stroke="#8a5a10" stroke-width="1.6"/><circle cx="12" cy="12" r="6" fill="none" stroke="#c88a10" stroke-width="1.4"/><path d="M11 8h2v8h-2z" fill="#8a5a10"/>',
  bag: '<path d="M7 7V6a5 5 0 0110 0v1h3l-1.2 14H5.2L4 7zm2 0h6V6a3 3 0 00-6 0z"/>',
  egg: '<path d="M12 2c-3.9 0-7 6.1-7 11a7 7 0 0014 0c0-4.9-3.1-11-7-11z"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  lock: '<path d="M7 10V7a5 5 0 0110 0v3h1a1 1 0 011 1v10a1 1 0 01-1 1H6a1 1 0 01-1-1V11a1 1 0 011-1zm2 0h6V7a3 3 0 00-6 0z"/>',
  heart: '<path d="M12 21l-1.4-1.3C5.4 15 2 12 2 8.3 2 5.3 4.4 3 7.4 3c1.7 0 3.4.8 4.6 2.1C13.2 3.8 14.9 3 16.6 3 19.6 3 22 5.3 22 8.3c0 3.7-3.4 6.7-8.6 11.4z"/>',
  stamina: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  sound: '<path d="M3 9v6h4l5 5V4L7 9zm13.5 3A4.5 4.5 0 0014 8v8a4.5 4.5 0 002.5-4zM14 3.2v2.1a7 7 0 010 13.4v2.1a9 9 0 000-17.6z"/>',
  mute: '<path d="M3 9v6h4l5 5V4L7 9zm18.6 6.2l-1.4 1.4L17 13.4l-3.2 3.2-1.4-1.4 3.2-3.2-3.2-3.2 1.4-1.4L17 10.6l3.2-3.2 1.4 1.4-3.2 3.2z"/>',
  home: '<path d="M12 3l9 8h-3v9h-5v-6h-2v6H6v-9H3z"/>',
  close: '<path d="M18.3 5.7L12 12l6.3 6.3-1.4 1.4L10.6 13.4 4.3 19.7l-1.4-1.4L9.2 12 2.9 5.7l1.4-1.4 6.3 6.3 6.3-6.3z"/>',
  arrow: '<path d="M12 2l8 18-8-4-8 4z"/>',
  dino: '<path d="M14 3h5a2 2 0 012 2v3h-3v2h-2v3l3 3v5h-2v-3l-2-2-2 2v3h-2v-4l-3-2-5 1 3-3 3-1V9a6 6 0 016-6zm2 2a1 1 0 100 2 1 1 0 000-2z"/>',
  star: '<path d="M12 2l3 6.6 7 .7-5.3 4.8 1.6 7L12 17.3 5.7 21l1.6-7L2 9.3l7-.7z"/>',
  treadmill: '<path d="M3 17h15l3-9h2v2h-.7L19.5 19H3zM5 20.5a1.5 1.5 0 103 0zm10 0a1.5 1.5 0 103 0z"/><circle cx="10" cy="5" r="2"/><path d="M8 8h4l1 5H9z"/>',
};

export function icon(name: keyof typeof P | string, cls = ''): string {
  return `<svg class="ico ${cls}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${P[name] ?? P.star}</svg>`;
}
