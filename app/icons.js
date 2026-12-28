const symbols = {
  search: '<circle cx="10.5" cy="10.5" r="7.3"/><path d="m16 16 5 5"/>',
  close: '<path d="M6 6l12 12M6 18 18 6"/>',
  arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  back: '<path d="M20 12H4m6-6-6 6 6 6"/>',
  right: '<path d="m9 5 7 7-7 7"/>',
  down: '<path d="m5 9 7 7 7-7"/>',
  left: '<path d="m15 5-7 7 7 7"/>',
  out: '<path d="M6 18 18 6M7 6h11v11"/>',
  bookmark: '<path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4.7L5 21V4a1 1 0 0 1 1-1Z"/>',
  copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 5V4a1 1 0 0 0-1-1H5a2 2 0 0 0-2 2v10a1 1 0 0 0 1 1h1"/>',
  menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  filter: '<path d="M3 7h4m4 0h10M3 17h10m4 0h4"/><circle cx="9" cy="7" r="2"/><circle cx="15" cy="17" r="2"/>',
  book: '<path d="M12 6c-3-2-6-2.5-10-1v14c4-1.5 7-1 10 1 3-2 6-2.5 10-1V5c-4-1.5-7-1-10 1Zm0 0v14"/>',
  file: '<path d="M14 2H6a1 1 0 0 0-1 1v18a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V7Zm0 0v6h5M9 12h6m-6 4h4"/>',
  stack: '<path d="m12 3 10 5-10 5L2 8Zm-10 9 10 5 10-5M2 16l10 5 10-5"/>',
  graph: '<circle cx="6" cy="7" r="3"/><circle cx="18" cy="5" r="2"/><circle cx="17" cy="17" r="4"/><circle cx="5" cy="19" r="2"/><path d="m8.2 9 5.6 5M9 6l7-1m1 2v6M5 10v7m2 1 6-1"/>',
  route: '<path d="M6 5h11a3.5 3.5 0 0 1 0 7H7a3.5 3.5 0 0 0 0 7h11"/><circle cx="4" cy="5" r="2"/><circle cx="20" cy="19" r="2"/>',
  refresh: '<path d="M3 11a9 9 0 0 1 15-5l3 3m0-6v6h-6m6 4a9 9 0 0 1-15 5l-3-3m0 6v-6h6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  link: '<path d="m9 15 6-6M8 11l-2 2a4.25 4.25 0 0 0 6 6l2-2m2-4 2-2a4.25 4.25 0 0 0-6-6l-2 2"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-13 5h2m4 0h2"/>',
  orbit: '<ellipse cx="12" cy="12" rx="10" ry="4.5" transform="rotate(-32 12 12)"/><ellipse cx="12" cy="12" rx="10" ry="4.5" transform="rotate(65 12 12)"/>',
  bracket: '<path d="M8 4H4v16h4m8-16h4v16h-4m-2-12-4 8"/>',
  plus: '<path d="M12 5v14M5 12h14"/>'
}

export function icon(name, size = 18, filled = false) {
  return '<svg aria-hidden="true" class="icon" width="' + size + '" height="' + size
    + '" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"'
    + ' stroke-linejoin="round" fill="' + (filled ? 'currentColor' : 'none') + '">' + symbols[name] + '</svg>'
}
