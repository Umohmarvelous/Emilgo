// The icon set: line icons drawn on a 24-unit grid, stroked in currentColor so
// they take the text colour (white or black) and animate with CSS (ui/styles.css:
// .ico-spin, .ico-pulse, .ico-bob, .ico-pop). No emoji, no phone icons.

const P: Record<string, string> = {
  // Navigation & chrome
  gear: `<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v2.6M12 18.6v2.6M21.2 12h-2.6M5.4 12H2.8M18.5 5.5l-1.8 1.8M7.3 16.7l-1.8 1.8M18.5 18.5l-1.8-1.8M7.3 7.3 5.5 5.5"/><circle cx="12" cy="12" r="6.6"/>`,
  close: `<path d="M6 6l12 12M18 6 6 18"/>`,
  back: `<path d="M15 5l-7 7 7 7"/>`,
  next: `<path d="M9 5l7 7-7 7"/>`,
  skip: `<path d="M5 6l7 6-7 6z"/><path d="M12 6l7 6-7 6z"/><path d="M20 5v14"/>`,
  check: `<path d="M5 12.5l4.5 4.5L19 7.5"/>`,
  lock: `<rect x="5.5" y="10.5" width="13" height="10" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>`,
  info: `<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>`,
  help: `<circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.2 1-1.2 1.9v.3M12 17v.4"/>`,
  home: `<path d="M3.5 11 12 4l8.5 7"/><path d="M6 9.5V20h12V9.5"/><path d="M10 20v-5h4v5"/>`,
  exit: `<path d="M14 4h5v16h-5"/><path d="M10 8l-4 4 4 4M6 12h10"/>`,
  copy: `<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V5.5a1 1 0 0 0-1-1h-9a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h3"/>`,
  share: `<circle cx="17.5" cy="5.5" r="2.5"/><circle cx="6.5" cy="12" r="2.5"/><circle cx="17.5" cy="18.5" r="2.5"/><path d="M8.7 10.8l6.6-4M8.7 13.2l6.6 4"/>`,
  swap: `<path d="M5 8h13l-3.5-3.5M19 16H6l3.5 3.5"/>`,
  rotate: `<rect x="7" y="3.5" width="10" height="17" rx="2"/><path d="M11 17.5h2"/><path d="M20.5 9.5a8.5 8.5 0 0 1-1.6 8.3M19 18l-.1-3.1-3 .6" />`,
  refresh: `<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v4h-4"/>`,
  pause: `<path d="M9 5.5v13M15 5.5v13"/>`,
  play: `<path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="none"/>`,
  // Lobby
  user: `<circle cx="12" cy="8" r="3.8"/><path d="M4.5 20.5c.8-4 3.8-6.2 7.5-6.2s6.7 2.2 7.5 6.2"/>`,
  friends: `<circle cx="9" cy="8.5" r="3.3"/><path d="M2.8 19.5c.6-3.4 3-5.3 6.2-5.3s5.6 1.9 6.2 5.3"/><circle cx="17" cy="7.5" r="2.6"/><path d="M16.2 12.8c2.7 0 4.6 1.5 5.1 4.4"/>`,
  invite: `<circle cx="10" cy="8" r="3.6"/><path d="M3 20c.7-3.7 3.5-5.8 7-5.8 1.6 0 3 .4 4.2 1.2"/><path d="M18.5 13v7M15 16.5h7"/>`,
  wallet: `<rect x="3.5" y="7" width="17" height="12.5" rx="2"/><path d="M6 7l9-3 1.5 3"/><circle cx="16.5" cy="13.2" r="1.2"/>`,
  store: `<path d="M5 8.5h14l-1 11.5H6z"/><path d="M8.8 8.5V7a3.2 3.2 0 0 1 6.4 0v1.5"/>`,
  loadout: `<path d="M5 6h14M5 12h14M5 18h14"/><circle cx="9" cy="6" r="1.8" fill="currentColor"/><circle cx="15" cy="12" r="1.8" fill="currentColor"/><circle cx="8" cy="18" r="1.8" fill="currentColor"/>`,
  customize: `<path d="M8.5 3.5 4 6l1.5 4.5 2-1V20.5h9V9.5l2 1L20 6l-4.5-2.5c-.5 1.5-1.9 2.5-3.5 2.5s-3-1-3.5-2.5z"/>`,
  emote: `<path d="M12 2.8l2.4 4.9 5.3.8-3.8 3.7.9 5.3L12 15l-4.8 2.5.9-5.3-3.8-3.7 5.3-.8z"/>`,
  clan: `<path d="M12 3l7.5 3v5.5c0 4.6-3.2 8.2-7.5 9.5-4.3-1.3-7.5-4.9-7.5-9.5V6z"/><path d="M8.8 12l2.2 2.2 4.2-4.4"/>`,
  trophy: `<path d="M7.5 4.5h9v4a4.5 4.5 0 0 1-9 0z"/><path d="M7.5 6H4.5c0 3 1.5 4.5 3.3 4.7M16.5 6h3c0 3-1.5 4.5-3.3 4.7"/><path d="M12 13v4M8.5 20.5h7M9.5 17h5v3.5h-5z"/>`,
  map: `<path d="M3.5 6.5 9 4.5l6 2 5.5-2v13l-5.5 2-6-2-5.5 2z"/><path d="M9 4.5v13M15 6.5v13"/>`,
  flag: `<path d="M5.5 21V4"/><path d="M5.5 4.5h12l-2.5 4 2.5 4h-12"/>`,
  timer: `<circle cx="12" cy="13" r="7.5"/><path d="M12 9v4l2.5 2M9.5 3h5"/>`,
  people: `<circle cx="8" cy="9" r="2.8"/><circle cx="16" cy="9" r="2.8"/><path d="M3 19c.5-3 2.5-4.6 5-4.6s4.5 1.6 5 4.6M11 19c.5-3 2.5-4.6 5-4.6s4.5 1.6 5 4.6"/>`,
  star: `<path d="M12 3.2l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.5l-5.2 2.8 1-5.8L3.5 9.4l5.9-.8z" fill="currentColor" stroke="none"/>`,
  // v7 (H8): Fool's Gold: a cut gem with a question mark in it.
  fool: `<path d="M7 4.5h10l3.5 4.5L12 20 3.5 9z"/><path d="M10 9.2a2 2 0 1 1 2.6 1.9c-.5.2-.6.6-.6 1.1v.6"/><path d="M12 15.4v.1"/>`,
  crown: `<path d="M4 18h16l1-10-5 4-4-6-4 6-5-4z"/><path d="M5 21h14"/>`,
  medal: `<circle cx="12" cy="15" r="5.5"/><path d="M8.5 10.5 6 3h4l2 4.5L14 3h4l-2.5 7.5"/>`,
  // Fighting and the ball (SPEC-V2 §2.4: icons only)
  fist: `<path d="M7 10.5V8.2a1.6 1.6 0 0 1 3.2 0V10M10.2 9.5V7.4a1.6 1.6 0 0 1 3.2 0v2.4M13.4 9.8V8a1.6 1.6 0 0 1 3.2 0v2.6"/><path d="M16.6 10.5a1.6 1.6 0 0 1 3.2 0v2.8c0 4-2.6 6.7-6.6 6.7h-1.6c-3 0-5.4-2.1-5.6-5.2L5.8 12c-.1-1.2.8-2 1.9-1.8l2.8.5"/><path d="M10.5 13.8c1.4-.6 2.6-.6 3.6.2"/>`,
  slap: `<path d="M8 20.5c-2-1.6-3.3-4-3.3-6.6V9.4a1.4 1.4 0 0 1 2.8 0v3.1"/><path d="M7.5 12.5V4.9a1.4 1.4 0 0 1 2.8 0v6.6M10.3 11.2V3.8a1.4 1.4 0 0 1 2.8 0v7.4M13.1 11.4V4.9a1.4 1.4 0 0 1 2.8 0v7.6"/><path d="M15.9 12.4V7.4a1.4 1.4 0 0 1 2.8 0v6.3c0 3.9-2.7 6.8-6.7 6.8"/><path d="M20 3.5l1.5-1.5M20.8 7h2M2.5 4l1.4 1.4"/>`,
  push: `<path d="M3.5 12h5M3.5 8.5h3M3.5 15.5h3"/><path d="M10 6.5h4.8a1.6 1.6 0 0 1 0 3.2H13M13 9.7h3.6a1.6 1.6 0 0 1 0 3.2H14M14 12.9h2.4a1.6 1.6 0 0 1 0 3.2H13.4M13.4 16.1h1.4a1.6 1.6 0 0 1 0 3.2H11c-1.9 0-3-1.1-3-3V9.3c0-1.6 1-2.8 2-2.8"/><path d="M17.8 6.5h2.6a1.6 1.6 0 0 1 1.6 1.6v8"/>`,
  grab: `<circle cx="12" cy="7.5" r="4"/><path d="M8.6 5.6c1.4 1 5.4 1 6.8 0M8.2 8.8c1.6.9 6 .9 7.6 0"/><path d="M5 15.5c1.5-.6 2.6-.1 3.5 1l1.6 2V13a1.3 1.3 0 0 1 2.6 0v3.4M12.7 15.6V14a1.3 1.3 0 0 1 2.6 0v2M15.3 15.8a1.3 1.3 0 0 1 2.6 0v1.4c0 2.4-1.7 4.3-4.4 4.3h-1.6c-1.6 0-2.8-.7-3.6-1.9"/>`,
  ping: `<path d="M4 5.5h16v10H11l-4.5 4v-4H4z"/><path d="M12 8v3.6M12 13.4v.2"/>`,
  ball: `<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17M3.5 12h17"/><path d="M6 6c2.6 2 2.6 10 0 12M18 6c-2.6 2-2.6 10 0 12"/>`,
  bolt: `<path d="M13.5 2.5 5 13.5h6.5L10.5 21.5 19 10.5h-6.5z"/>`,
  target: `<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1" fill="currentColor"/>`,
  chat: `<path d="M4.5 5.5h15v10h-8l-4.5 3.5v-3.5h-2.5z"/>`,
  send: `<path d="M4 12 20 4l-5 16-3.5-6.5z"/><path d="M11.5 13.5 20 4"/>`,
  // Customisation
  body: `<circle cx="12" cy="5" r="2.4"/><path d="M8 21l1.2-8L7 9.5h10L14.8 13 16 21M12 13v8"/>`,
  skin: `<path d="M12 3.5c3 4 5.5 7 5.5 10a5.5 5.5 0 0 1-11 0c0-3 2.5-6 5.5-10z"/>`,
  hair: `<path d="M6 13c0-5 2.6-8.5 6-8.5S18 8 18 13"/><path d="M6 13c-.6 3.5 0 6.5 1.5 7.5M18 13c.6 3.5 0 6.5-1.5 7.5"/><path d="M8.5 9.5c2 1.2 5 1.2 7 0"/>`,
  outfit: `<path d="M8.5 3.5 4 6l1.5 4.5 2-1V20.5h9V9.5l2 1L20 6l-4.5-2.5c-.5 1.5-1.9 2.5-3.5 2.5s-3-1-3.5-2.5z"/>`,
  cap: `<path d="M4.5 15.5c0-5 3.3-8.5 7.5-8.5s7.5 3.5 7.5 8.5z"/><path d="M4.5 15.5h15"/><path d="M12 7c1.5 1.5 3.5 2 5.5 2"/>`,
  shades: `<path d="M3 9.5h18"/><path d="M4 9.5c0 3.4 1.4 5 3.8 5s3.2-2 3.2-5M13 9.5c0 3 .9 5 3.2 5s3.8-1.6 3.8-5"/>`,
  pose: `<circle cx="12" cy="4.5" r="2.2"/><path d="M12 7v7l-3 7M12 14l3 7M12 9l-4.5-2M12 9l3 3 2.5-3.5"/>`,
  wheel: `<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.5"/><path d="M12 3.5v6M12 14.5v6M3.5 12h6M14.5 12h6"/>`,
  // Settings
  sound: `<path d="M4.5 9.5h3.5l5-4v13l-5-4H4.5z"/><path d="M16 9a4.2 4.2 0 0 1 0 6M18.5 6.5a7.8 7.8 0 0 1 0 11"/>`,
  mute: `<path d="M4.5 9.5h3.5l5-4v13l-5-4H4.5z"/><path d="M16.5 9.5l5 5M21.5 9.5l-5 5"/>`,
  music: `<path d="M9 18.5V5.5l10-2v13"/><circle cx="6.5" cy="18.5" r="2.5"/><circle cx="16.5" cy="16.5" r="2.5"/>`,
  vibrate: `<rect x="8" y="5" width="8" height="14" rx="2"/><path d="M4.5 8.5v7M19.5 8.5v7M2 10.5v3M22 10.5v3"/>`,
  graphics: `<rect x="3.5" y="4.5" width="17" height="11.5" rx="1.5"/><path d="M8.5 20h7M12 16v4"/><path d="M7 12.5l3-3 2.5 2.5 2-2 2.5 2.5"/>`,
  controls: `<path d="M7.5 8h9a4.5 4.5 0 0 1 4.3 5.8l-1.2 4a2.3 2.3 0 0 1-4 .8L14 16h-4l-1.6 2.6a2.3 2.3 0 0 1-4-.8l-1.2-4A4.5 4.5 0 0 1 7.5 8z"/><path d="M8 11v3M6.5 12.5h3"/><circle cx="16" cy="11.5" r=".9" fill="currentColor"/><circle cx="17.5" cy="13.5" r=".9" fill="currentColor"/>`,
  eye: `<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>`,
  account: `<rect x="3.5" y="5" width="17" height="14" rx="2"/><circle cx="9" cy="11" r="2.3"/><path d="M5.8 16.2c.6-1.6 1.8-2.4 3.2-2.4s2.6.8 3.2 2.4M14.5 10h3.5M14.5 13.5h3.5"/>`,
  game: `<path d="M12 3.5 20 8v8l-8 4.5L4 16V8z"/><path d="M12 12.5V20.5M12 12.5 20 8M12 12.5 4 8"/>`,
  sun: `<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/>`,
  moon: `<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/>`,
  rain: `<path d="M7 15.5a4.5 4.5 0 0 1 .4-9 5.5 5.5 0 0 1 10.3 1.6 3.8 3.8 0 0 1-.7 7.4z"/><path d="M8 18.5l-1 2.5M12 18.5l-1 2.5M16 18.5l-1 2.5"/>`,
  fog: `<path d="M3.5 9h17M5.5 13h13M3.5 17h17"/>`,
  // In play
  jump: `<path d="M12 20V6M6.5 11.5 12 6l5.5 5.5"/><path d="M5 3.5h14"/>`,
  crouch: `<circle cx="13" cy="5.5" r="2.3"/><path d="M13 8.5l-2.5 5.5 5 1.5 1 5M10.5 14l-4 6M11.5 10.5l4 2"/>`,
  prone: `<circle cx="19" cy="13.5" r="2"/><path d="M2.5 17.5h14.5M5 17.5l4-3h6"/>`,
  sprint: `<circle cx="15.5" cy="4.5" r="2.2"/><path d="M9.5 21l2.5-6.5 3 2.5V21M12 14.5l1.5-5.5-4 1-2.5 3M13.5 9l3 3.5 3-.5"/>`,
  fpv: `<path d="M3 8.5V5.5a1 1 0 0 1 1-1h3M17 4.5h3a1 1 0 0 1 1 1v3M21 15.5v3a1 1 0 0 1-1 1h-3M7 19.5H4a1 1 0 0 1-1-1v-3"/><circle cx="12" cy="12" r="3"/>`,
  tpv: `<circle cx="12" cy="8" r="3"/><path d="M6.5 20c.6-3.8 2.8-6 5.5-6s4.9 2.2 5.5 6"/><path d="M3 3.5h4M3 3.5v4"/>`,
  signal: `<path d="M5 19v-3M9.5 19v-6M14 19v-9M18.5 19V6"/>`,
  // Emotes
  wave: `<path d="M8 13V6.5a1.5 1.5 0 0 1 3 0V12M11 11V4.5a1.5 1.5 0 0 1 3 0V11M14 11V5.5a1.5 1.5 0 0 1 3 0V13c0 4.5-2.5 7.5-6.5 7.5-2.5 0-4-1.5-5.5-4l-2-3.5a1.4 1.4 0 0 1 2.4-1.4L8 13"/>`,
  dance: `<circle cx="13" cy="4" r="2"/><path d="M13 6.5 11 13l3 3-1 5M11 13l-3.5 2.5-2 4M12 8.5l4.5-2 2-3M12 8.5l-4-1-2.5 2"/>`,
  laugh: `<circle cx="12" cy="12" r="9"/><path d="M7.5 10l2-1.5M16.5 10l-2-1.5"/><path d="M7.5 13.5h9a4.5 4.5 0 0 1-9 0z"/>`,
  cry: `<circle cx="12" cy="12" r="9"/><path d="M8 9.5h2M14 9.5h2M9 16.5a4 4 0 0 1 6 0"/><path d="M8.5 12.5v3"/>`,
  taunt: `<circle cx="12" cy="12" r="9"/><path d="M8 9.5l2 1-2 1M16 9.5l-2 1 2 1M8.5 15h7"/><path d="M12 15v2.5a1.5 1.5 0 0 0 3 0V15"/>`,
  respect: `<circle cx="16" cy="5.5" r="2.2"/><path d="M15 8 9 11.5l-2.5 9M9 11.5l3.5 4.5-.5 5M15 8l1 5.5 3.5 1"/>`,
  handshake: `<path d="M2.5 11.5l4-4 4 1.5 3-2 3 1 5 4M2.5 11.5l3 3M21.5 12.5l-3 3"/><path d="M8.5 13.5l2.5 2.5M10.5 12l3 3M12.5 10.5l3 3"/>`,
  slay: `<circle cx="12" cy="4.5" r="2.2"/><path d="M12 7v7l-2.5 7M12 14l2.5 7M12 9l-3.5 2.5 1.5 2M12 9l3-3 1.5-3"/>`,
  flex: `<path d="M4 14c0-3 2-5 4.5-5 1-2.5 2.5-4.5 5-4.5 1.5 0 2.5 1 2.5 2.5s-1 2-2.5 2l-1.5 1c2.5-.5 6.5.5 6.5 5 0 3-2.5 5-6 5H8c-2.5 0-4-2-4-6z"/>`,
  fire: `<path d="M12 21.5c-3.8 0-6.5-2.6-6.5-6.3 0-4 3-6 4-9.7 2.3 1.6 3.7 3.6 3.7 6.2.8-.6 1.4-1.6 1.6-2.7 2 1.6 3.7 3.8 3.7 6.4 0 3.6-2.7 6.1-6.5 6.1z"/>`,
  shield: `<path d="M12 3l7 2.8v5.4c0 4.4-2.9 8.1-7 9.8-4.1-1.7-7-5.4-7-9.8V5.8z"/><path d="M9 12l2 2 4-4"/>`,
  // Open worlds: the backpack, picking up, the zone, the items (SPEC-V3 Phase 3)
  pack: `<path d="M7 8.5a5 5 0 0 1 10 0V20a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1z"/><path d="M9.5 5.2V4a2.5 2.5 0 0 1 5 0v1.2"/><path d="M9 13h6v4H9z"/>`,
  hand: `<path d="M8 12.5V6a1.5 1.5 0 0 1 3 0v5.5M11 11V4.5a1.5 1.5 0 0 1 3 0V11M14 11V5.5a1.5 1.5 0 0 1 3 0V14c0 4-2.6 7-6.5 7-2.4 0-3.9-1.3-5.2-3.5L4 14.2a1.4 1.4 0 0 1 2.4-1.4L8 15"/>`,
  zone: `<circle cx="12" cy="12" r="8.5" stroke-dasharray="3 2.4"/><circle cx="12" cy="12" r="3.5"/><path d="M12 2v3M12 19v3"/>`,
  kola: `<path d="M3.5 12h17a8.5 8.5 0 0 1-17 0z"/><circle cx="9" cy="9.5" r="2.3"/><circle cx="14.5" cy="9" r="2.6"/><path d="M14.5 6.4v1"/>`,
  zobo: `<path d="M10 3.5h4M10.5 3.5v3l-2 2.5v10.5a1 1 0 0 0 1 1h5a1 1 0 0 0 1-1V9l-2-2.5v-3"/><path d="M8.5 12.5h7"/>`,
  bigbag: `<rect x="3.5" y="8.5" width="17" height="11.5" rx="1.5"/><path d="M8.5 8.5V6a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v2.5M3.5 13h17M9 8.5V20M15 8.5V20"/>`,
  umbrella: `<path d="M3 12a9 9 0 0 1 18 0z"/><path d="M12 3v1M12 12v6.5a2 2 0 0 1-4 0"/>`,
  serum: `<path d="M9.5 3.5h5M10.5 3.5v4.2L6.4 15.4a3.4 3.4 0 0 0 3 5.1h5.2a3.4 3.4 0 0 0 3-5.1l-4.1-7.7V3.5"/><path d="M7.6 14h8.8"/><path d="M12 16.2v2.2M10.9 17.3h2.2"/>`,
  chest: `<path d="M3.5 10.5h17V19a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1z"/><path d="M3.5 10.5V9a5 4.5 0 0 1 5-4.5h7a5 4.5 0 0 1 5 4.5v1.5"/><rect x="10.3" y="9.3" width="3.4" height="4" rx=".8"/><path d="M8 4.8v5.7M16 4.8v5.7"/>`,
  upload: `<path d="M12 15.5V4.5M7.5 9 12 4.5 16.5 9"/><path d="M4.5 14.5v4a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-4"/>`,
  crate: `<path d="M3.5 8 12 4l8.5 4v8.5L12 20.5l-8.5-4z"/><path d="M3.5 8 12 12l8.5-4M12 12v8.5M7.8 6l8.5 4"/>`,
  // Vehicles (Phase 5): a car, its horn, its radio, a jerrycan.
  car: `<path d="M4 15.5V12l2-4.5h12l2 4.5v3.5z"/><path d="M4 12h16M7.5 7.5l-1 4.5M16.5 7.5l1 4.5"/><circle cx="7.5" cy="16.5" r="1.8"/><circle cx="16.5" cy="16.5" r="1.8"/>`,
  horn: `<path d="M4 10v4h3l7 4V6l-7 4z"/><path d="M17 9.5c1 .8 1 4.2 0 5M19.5 7.5c2 1.8 2 7.2 0 9"/>`,
  radio: `<rect x="3.5" y="8" width="17" height="11.5" rx="2"/><path d="M7 8 16.5 4"/><circle cx="15.5" cy="13.75" r="2.6"/><path d="M6.5 12h4M6.5 15.5h4"/>`,
  fuel: `<path d="M6 6.5h8.5l3 3V20H6z"/><path d="M8.5 6.5V4h4v2.5M17.5 9.5 20 7M9.5 12.5l5 5M14.5 12.5l-5 5"/>`,
  // Free For All (Phase 4): search a stash; brace; the clinch's finishers.
  search: `<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5.5 5.5"/>`,
  brace: `<path d="M12 3.5 19.5 6v5.5c0 4.4-3.1 7.7-7.5 9-4.4-1.3-7.5-4.6-7.5-9V6z"/><path d="M8.5 12h7"/>`,
  throw: `<circle cx="8" cy="5" r="2"/><path d="M8 7.5v6l-2.5 6M8 13.5l3 6M8 9.5l4-1.5"/><path d="M13 8.5c3-3 6.5-2.5 8-0.5M21 8l.2-3.2-3 .7"/>`,
  trip: `<circle cx="16" cy="5" r="2"/><path d="M16 7.5l-1.5 6-4.5 2M14.5 13.5l2.5 6"/><path d="M3 20.5h9l-3-3"/>`,
  drag: `<circle cx="17" cy="5" r="2"/><path d="M17 7.5V14l-2 6.5M17 14l2 6.5M17 9.5l-4 2"/><path d="M11 11.5H3.5M6.5 8.5l-3 3 3 3"/>`,
  heal: `<rect x="4.5" y="4.5" width="15" height="15" rx="3"/><path d="M12 8.5v7M8.5 12h7"/>`,
  // v10: the Glyph Shield: a ringed eight-point star (two squares), a hand-drawn glyph, ours.
  // v10: the Glyph Portal: an upright gateway ring round a swirl.
  portal: `<ellipse cx="12" cy="12" rx="6.5" ry="9"/><path d="M12 7.5a3.5 4.5 0 1 1-3 6.6"/><path d="M12 11a1.2 1.5 0 1 1-1 2"/>`,
  glyph: `<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.2"/><path d="M7 7h10v10H7z"/><path d="M12 4.9 19.1 12 12 19.1 4.9 12z"/>`,
  ammo: `<path d="M7 20V9.5a2 2 0 0 1 4 0V20M13 20V9.5a2 2 0 0 1 4 0V20M5.5 20h13M7 12h4M13 12h4"/>`,
  gun: `<path d="M3.5 9h15l1.5 2h-4v2.5h-3.5l-1 4.5H8l1-4.5H6.5L5.5 11H3.5z"/>`,
  // v4 guns: a reticle (fire), a sight (aim down sights), a magazine going in (reload).
  // v6 (the owner: "change all the control buttons, use cod-type icons"): the game screen's controls as bold, solid
  // tactical silhouettes (our own drawings). Filled shapes and thick strokes, readable at 20 px under a thumb.
  // v6: the lobby's Advertise button: a billboard on its post.
  billboard: `<rect x="3" y="4" width="18" height="10" rx="1"/><path d="M12 14v6.5M8.5 20.5h7M6.5 8h7M6.5 10.8h4.5"/>`,
  "c-fire": `<g fill="currentColor" stroke="none"><path d="M12 2.2c2.3 1.9 3.3 4.4 3.3 7.4v1.6H8.7V9.6c0-3 1-5.5 3.3-7.4z"/><rect x="8.7" y="12.2" width="6.6" height="7.4" rx=".6"/><rect x="8" y="20.3" width="8" height="1.8" rx=".5"/></g>`,
  "c-ads": `<circle cx="12" cy="12" r="7.2" stroke-width="2.4"/><path d="M12 1.8v5.2M12 17v5.2M1.8 12H7M17 12h5.2" stroke-width="2.4"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/>`,
  "c-jump": `<g fill="currentColor" stroke="none"><path d="M12 3.2 20 11l-2.5 2.4L12 8l-5.5 5.4L4 11z"/><path d="M12 10.6 20 18.4 17.5 20.8 12 15.4l-5.5 5.4L4 18.4z"/></g>`,
  // v7: the slide: leaning back, legs out front along the ground, a speed line behind.
  "c-slide": `<circle cx="16.8" cy="7.6" r="2.4" fill="currentColor" stroke="none"/><path d="M15.4 10.4 11.2 15.4 4.4 17.2M11.2 15.4l-1.2 3.2M14.8 11.4l3.8 2.2M2.6 20.6h18.8M17.6 4.2h4" stroke-width="3"/>`,
  "c-crouch": `<circle cx="14.6" cy="5.4" r="2.5" fill="currentColor" stroke="none"/><path d="M13.6 8.8 10 13.4l4.6 1.6-.6 5.6M10 13.4l-2.2 4.3 2.4 2.7M12.4 10.6l5.2 1.2" stroke-width="3.1"/>`,
  "c-sprint": `<circle cx="16.2" cy="4.2" r="2.4" fill="currentColor" stroke="none"/><path d="M15 7.6 11.6 13.6M11.6 13.6l4.4 2.4-.8 5.4M11.6 13.6 8 16.6 4.4 15.8M14.6 8.4l4.6 2.6M14 8.2l-4.2.4-2.4 3" stroke-width="3.1"/>`,
  "c-pack": `<g fill="currentColor" stroke="none"><path d="M9.2 5.2V4a2.8 2.8 0 0 1 5.6 0v1.2h-1.6V4a1.2 1.2 0 0 0-2.4 0v1.2z"/><path d="M6.4 9.6A4.4 4.4 0 0 1 10.8 5.2h2.4a4.4 4.4 0 0 1 4.4 4.4V20a1.6 1.6 0 0 1-1.6 1.6H8a1.6 1.6 0 0 1-1.6-1.6z"/></g><path d="M9.2 13.2h5.6v4.4H9.2z" stroke="#000" stroke-opacity=".45" stroke-width="1.6"/>`,
  "c-reload": `<path d="M19.4 12a7.4 7.4 0 1 1-2.2-5.3" stroke-width="2.6"/><path d="M20.2 3.6v4.8h-4.8z" fill="currentColor" stroke="none"/><path d="M10.4 9.2h3.2l.8 6.6h-4.8z" fill="currentColor" stroke="none"/>`,
  "c-emote": `<circle cx="12" cy="4.4" r="2.4" fill="currentColor" stroke="none"/><path d="M12 8v6.4M12 9.6 6.4 6M12 9.6l5.6-3.6M12 14.4l-4 6.4M12 14.4l3.6 2.8.4 3.6" stroke-width="3"/>`,
  "c-ping": `<path fill="currentColor" stroke="none" fill-rule="evenodd" d="M12 2.4a7 7 0 0 1 7 7c0 5-7 12.4-7 12.4S5 14.4 5 9.4a7 7 0 0 1 7-7zm0 4.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6z"/>`,
  "c-chat": `<path fill="currentColor" stroke="none" fill-rule="evenodd" d="M4 4.4h16a1.6 1.6 0 0 1 1.6 1.6v9.6a1.6 1.6 0 0 1-1.6 1.6h-8.4L6.4 21v-3.8H4a1.6 1.6 0 0 1-1.6-1.6V6A1.6 1.6 0 0 1 4 4.4zM7.6 9.4a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8zm4.4 0a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8zm4.4 0a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8z"/>`,
  shoot: `<circle cx="12" cy="12" r="6.5"/><path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4"/><circle cx="12" cy="12" r="1" fill="currentColor"/>`,
  sight: `<rect x="5" y="8" width="14" height="9" rx="2"/><circle cx="12" cy="12.5" r="2.2"/><path d="M8 8V6h8v2"/>`,
  reload: `<path d="M19 12a7 7 0 1 1-2.1-5"/><path d="M19.5 4.5v3.5H16"/><rect x="10" y="10" width="4" height="6" rx="1"/>`,
  cutlass: `<path d="M5 19l3-3M7 21l-4-4M8 16 19.5 4.5c.5 3-1 6.5-4.5 9.5L10.5 18"/>`,
  torch: `<path d="M9 3.5h6l-1 5h-4zM10 8.5h4v11.5h-4zM6.5 2l2 1.5M17.5 2l-2 1.5"/>`,
  bundle: `<path d="M6 11c0-2.5 2.7-4 6-4s6 1.5 6 4l1.5 7a2 2 0 0 1-2 2.5h-11a2 2 0 0 1-2-2.5z"/><path d="M10 7l-1.5-3h7L14 7"/>`,
};

export type IconName = keyof typeof P;

/** An inline SVG icon. `cls` adds animation classes (ico-spin, ico-pulse, ico-bob, ico-pop). */
export function icon(name: string, cls = "", size = 24): string {
  const body = P[name] ?? P.info;
  return `<svg class="ico ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
}

/** An icon as a DOM element. */
export function iconEl(name: string, cls = "", size = 24): SVGElement {
  const t = document.createElement("template");
  t.innerHTML = icon(name, cls, size);
  return t.content.firstElementChild as SVGElement;
}

// ── v10 (row 8): the HUD's filled icons (the owner's pick U2: the reference's style, drawn as our own; never Activision's
// art). White-to-grey filled silhouettes on a 48-unit grid (the Glyph Shield gold, the portal its own colours),
// from the picture book's mock.
const HUD: Record<string, string> = {
  // 1 Dec 2026: the mythic abilities (game/modules/abilities.ts): Ògún's Judgement (the spear and the bolt), Leopard
  // Step (a paw at speed), Drums of War (the talking drum sounding).
  spear: `<path d="M42 6c-4 2-9 7-12 12l3 3c5-3 10-8 12-12z" fill="url(#hi-g)"/><path d="M31 19 9 41" stroke="url(#hi-w)" stroke-width="3.4" stroke-linecap="round"/><circle cx="28" cy="22" r="2.6" fill="url(#hi-g)"/><path d="M15 5 8 17h6l-5 10 11-14h-6l5-8z" fill="url(#hi-g)"/>`,
  paw: `<ellipse cx="28" cy="31" rx="8" ry="7" fill="url(#hi-w)"/><ellipse cx="20" cy="20" rx="3.2" ry="4" fill="url(#hi-w)"/><ellipse cx="26" cy="15.5" rx="3.2" ry="4.2" fill="url(#hi-w)"/><ellipse cx="33" cy="16.5" rx="3.2" ry="4.2" fill="url(#hi-w)"/><ellipse cx="38" cy="23" rx="3" ry="3.8" fill="url(#hi-w)"/><path d="M3 27h9M5 33h8M3 39h10" stroke="url(#hi-g)" stroke-width="2.6" stroke-linecap="round"/>`,
  drum: `<path d="M12 8h20l-6 16 6 16H12l6-16z" fill="url(#hi-w)"/><path d="M12 8h20M12 40h20" stroke="url(#hi-g)" stroke-width="3"/><path d="M15 9l5 15-5 15M29 9l-5 15 5 15" stroke="#5a4a3a" stroke-width="1.2" fill="none"/><path d="M36 16c3 3 3 13 0 16M41 12c5 5 5 19 0 24" stroke="url(#hi-g)" stroke-width="2.4" fill="none" stroke-linecap="round"/>`,
  sprint: `<circle cx="31" cy="9" r="4.6" fill="url(#hi-w)"/><path d="M27 15l-7 3-5 7 3 2 4-5 4-1-4 10-9 8 3 3 10-8 3-5 5 6 1 10h4l-1-12-6-7 2-6 5 4 7 0v-4l-6 0-6-6z" fill="url(#hi-w)"/>`,
  crouch: `<circle cx="28" cy="10" r="4.6" fill="url(#hi-w)"/><path d="M24 16l-6 6 2 9-6 9 3 2 7-9 6 1 2 10h4l-1-12-6-3 2-5 6 3 6-2-1-3-5 1-6-5z" fill="url(#hi-w)"/>`,
  jump: `<circle cx="24" cy="8" r="4.6" fill="url(#hi-w)"/><path d="M21 14l-7 7 3 2 5-4 1 8-6 8 3 2 6-7 4 6 6-2-5-7-1-9 6 3 3-2-8-6z" fill="url(#hi-w)"/><path d="M10 44h28" stroke="url(#hi-w)" stroke-width="2.4" stroke-dasharray="3 4"/>`,
  pack: `<path d="M14 18a10 10 0 0 1 20 0v22a3 3 0 0 1-3 3H17a3 3 0 0 1-3-3z" fill="url(#hi-w)"/><path d="M19 12V9a5 5 0 0 1 10 0v3" fill="none" stroke="url(#hi-w)" stroke-width="2.6"/><rect x="18" y="26" width="12" height="9" rx="2" fill="#0b0d10" opacity=".5"/>`,
  shield: `<circle cx="24" cy="24" r="17" fill="none" stroke="url(#hi-g)" stroke-width="2.4"/><circle cx="24" cy="24" r="12.5" fill="none" stroke="url(#hi-g)" stroke-width="1.2"/><path d="M24 9.5l3 6h-6zM24 38.5l3-6h-6zM9.5 24l6-3v6zM38.5 24l-6-3v6z" fill="url(#hi-g)"/><rect x="17.5" y="17.5" width="13" height="13" fill="none" stroke="url(#hi-g)" stroke-width="1.6" transform="rotate(45 24 24)"/><rect x="17.5" y="17.5" width="13" height="13" fill="none" stroke="url(#hi-g)" stroke-width="1.6"/><circle cx="24" cy="24" r="2.6" fill="#fff6df"/>`,
  medkit: `<rect x="9" y="13" width="30" height="24" rx="4" fill="url(#hi-w)"/><path d="M18 13v-3a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v3" fill="none" stroke="url(#hi-w)" stroke-width="2.4"/><path d="M24 18v14M17 25h14" stroke="#c8261c" stroke-width="4.4" stroke-linecap="round"/>`,
  flask: `<path d="M19 6h10v4l-2 2v6l7 14a4 4 0 0 1-3.6 6H17.6a4 4 0 0 1-3.6-6l7-14v-6l-2-2z" fill="url(#hi-w)"/><path d="M16.5 30h15l2.6 5a2 2 0 0 1-1.8 3H15.7a2 2 0 0 1-1.8-3z" fill="#c8261c" opacity=".85"/>`,
  portal: `<ellipse cx="24" cy="24" rx="13" ry="18" fill="none" stroke="url(#hi-p)" stroke-width="3.2"/><ellipse cx="24" cy="24" rx="9" ry="13.5" fill="url(#hi-p)" opacity=".35"/><path d="M24 14a7 9.5 0 1 1-6.2 13.6" fill="none" stroke="#e9fbff" stroke-width="2.2" stroke-linecap="round"/><path d="M24 20.5a2.8 3.6 0 1 1-2.5 5" fill="none" stroke="#e9fbff" stroke-width="1.8" stroke-linecap="round"/><path d="M24 4l1.4 3h-2.8zM24 44l1.4-3h-2.8z" fill="url(#hi-g)"/>`,
  boost: `<path d="M30 8l10 10-4 4-2-2-14 14-6 1 1-6 14-14-2-2z" fill="url(#hi-w)"/><path d="M12 36l-4 4" stroke="url(#hi-w)" stroke-width="3" stroke-linecap="round"/><path d="M22 24l4 4" stroke="#2fbf6a" stroke-width="3"/>`,
};
const HUD_DEFS = `<defs><linearGradient id="hi-w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".55" stop-color="#dfe3e8"/><stop offset="1" stop-color="#9aa3ad"/></linearGradient><linearGradient id="hi-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3c9"/><stop offset=".5" stop-color="#ffc45a"/><stop offset="1" stop-color="#e2861c"/></linearGradient><linearGradient id="hi-p" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9ff3ff"/><stop offset=".5" stop-color="#5aa8ff"/><stop offset="1" stop-color="#9a5cff"/></linearGradient></defs>`;

/** v10 (row 8): a filled HUD icon (sprint, crouch, jump, pack, shield, medkit, flask, boost). */
let hudN = 0;
export function hudIcon(name: string, size = 30): string {
  // Each its own gradient ids: a gradient defined inside a hidden button isn't drawn anywhere (Chrome), so shared
  // ids would leave every icon after it blank.
  const k = `h${++hudN}`;
  const body = (HUD[name] ?? HUD.pack).replace(/#hi-(w|g|p)/g, `#hi-$1-${k}`);
  return `<svg class="ico hudi" width="${size}" height="${size}" viewBox="0 0 48 48" aria-hidden="true" focusable="false">${HUD_DEFS.replace(/id="hi-(w|g|p)"/g, `id="hi-$1-${k}"`)}${body}</svg>`;
}
