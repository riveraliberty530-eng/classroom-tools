/* ClassKit core: storage, i18n, theme, top bar, fullscreen, wake lock, sounds, confetti.
   Plain script (no modules) so pages work when opened straight from disk (file://). */
(function () {
  'use strict';

  var CK = (window.CK = {});

  // Usage-statistics hooks; analytics.js replaces these. No-ops if it isn't loaded.
  CK.track = CK.trackOnce = function () {};

  /* ---------- Storage (always wrapped: private mode / blocked storage must not break pages) ---------- */
  CK.store = {
    get: function (key, fallback) {
      try {
        var v = localStorage.getItem('ck.' + key);
        return v == null ? fallback : JSON.parse(v);
      } catch (e) {
        return fallback;
      }
    },
    set: function (key, value) {
      try {
        localStorage.setItem('ck.' + key, JSON.stringify(value));
      } catch (e) {}
    }
  };

  /* ---------- Tool registry (drives the home grid and the tools menu) ---------- */
  CK.TOOLS = [
    // group = category: it picks the colour (CSS classes .c-noise / .c-time / .c-people / .c-fun / .c-create in main.css).
    // icon = id in CK.ICONS. color = the light-theme category colour (kept for old code; CSS uses the --cat-* tokens).
    { id: 'noise-balls', icon: 't-balls', color: '#ff7a5c', group: 'noise' },
    { id: 'quiet-challenge', icon: 't-rocket', color: '#ff7a5c', group: 'noise' },
    { id: 'quiet-garden', icon: 't-tulip', color: '#ff7a5c', group: 'noise' },
    { id: 'voice-levels', icon: 't-levels', color: '#ff7a5c', group: 'noise' },
    { id: 'timer', icon: 't-timer', color: '#ffbe2e', group: 'time' },
    { id: 'schedule', icon: 't-cal', color: '#ffbe2e', group: 'time', isNew: true },
    { id: 'class-board', icon: 't-board', color: '#ffbe2e', group: 'time', isNew: true },
    { id: 'semester-garden', icon: 't-tree', color: '#ffbe2e', group: 'time', pro: true },
    { id: 'name-picker', icon: 't-wheel', color: '#44a8f5', group: 'people' },
    { id: 'group-maker', icon: 't-group', color: '#44a8f5', group: 'people' },
    { id: 'class-points', icon: 't-star', color: '#44a8f5', group: 'people', isNew: true },
    { id: 'dice', icon: 't-dice', color: '#f468ae', group: 'fun' },
    // Served by the Node server at /assistant and /workbench (not files in tools/). Both need a login.
    { id: 'assistant', icon: 't-chat', color: '#9b7df8', group: 'create', path: '/assistant', login: true },
    { id: 'workbench', icon: 't-image', color: '#9b7df8', group: 'create', path: '/workbench', login: true }
  ];

  /* ---------- Icons (inline SVG, drawn for direction D; the pages must also work from file:// so nothing is fetched) ----------
     id: [viewBox, inner markup]. t-* = tool icons (duotone, sit on a coloured category tile), g-* = category glyphs,
     i-* = interface glyphs, a-* = assistant glyphs. Interface glyphs are stroked with currentColor. */
  CK.ICONS = {
    'i-grid': ["0 0 24 24", "<rect x='3.5' y='3.5' width='7' height='7' rx='2'/><rect x='13.5' y='3.5' width='7' height='7' rx='2'/><rect x='3.5' y='13.5' width='7' height='7' rx='2'/><rect x='13.5' y='13.5' width='7' height='7' rx='2'/>"],
    'i-chev': ["0 0 24 24", "<path d='M6 9l6 6 6-6'/>"],
    'i-search': ["0 0 24 24", "<circle cx='11' cy='11' r='7'/><path d='M20 20l-3.6-3.6'/>"],
    'i-sun': ["0 0 24 24", "<circle cx='12' cy='12' r='4'/><path d='M12 2.5v2M12 19.5v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2.5 12h2M19.5 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4'/>"],
    'i-moon': ["0 0 24 24", "<path d='M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z'/>"],
    'i-full': ["0 0 24 24", "<path d='M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'/>"],
    'i-exitfull': ["0 0 24 24", "<path d='M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5'/>"],
    'i-play': ["0 0 24 24", "<path d='M8 5.5v13l11-6.5z'/>"],
    'i-pause': ["0 0 24 24", "<rect x='6' y='5' width='4.2' height='14' rx='1.3'/><rect x='13.8' y='5' width='4.2' height='14' rx='1.3'/>"],
    'i-reset': ["0 0 24 24", "<path d='M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.5'/><path d='M3.5 3.5v5h5'/>"],
    'i-plus': ["0 0 24 24", "<path d='M12 5v14M5 12h14'/>"],
    'i-minus': ["0 0 24 24", "<path d='M5 12h14'/>"],
    'i-star': ["0 0 24 24", "<path d='M12 3.5l2.6 5.3 5.9.9-4.25 4.1 1 5.8L12 16.9l-5.25 2.7 1-5.8L3.5 9.7l5.9-.9z'/>"],
    'i-check': ["0 0 24 24", "<path d='M5 12.5l4.5 4.5L19 7.5'/>"],
    'i-x': ["0 0 24 24", "<path d='M6 6l12 12M18 6L6 18'/>"],
    'i-spark': ["0 0 24 24", "<path d='M11 3l1.9 5.1L18 10l-5.1 1.9L11 17l-1.9-5.1L4 10l5.1-1.9z'/><path d='M18.5 15l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z'/>"],
    'i-send': ["0 0 24 24", "<path d='M12 19V5M6 11l6-6 6 6'/>"],
    'i-clip': ["0 0 24 24", "<path d='M20.5 11.5l-8.3 8.3a5 5 0 0 1-7.1-7.1l8.3-8.3a3.4 3.4 0 0 1 4.9 4.9l-8.3 8.3a1.8 1.8 0 0 1-2.6-2.6l7.6-7.6'/>"],
    'i-print': ["0 0 24 24", "<path d='M7 9V3.5h10V9'/><rect x='3' y='9' width='18' height='8' rx='2'/><path d='M7 14h10v6.5H7z'/>"],
    'i-download': ["0 0 24 24", "<path d='M12 4v11M7 10l5 5 5-5M5 20h14'/>"],
    'i-word': ["0 0 24 24", "<path d='M6.5 3.5h8l4 4v12a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1z'/><path d='M14.5 3.5v4h4'/><path d='M8.3 11.5l1.3 5.5 1.9-4.2 1.9 4.2 1.3-5.5'/>"],
    'i-cast': ["0 0 24 24", "<rect x='3' y='4' width='18' height='13' rx='2'/><path d='M8 21h8M12 17v4'/>"],
    'i-panel': ["0 0 24 24", "<rect x='3' y='4' width='18' height='16' rx='2.5'/><path d='M15 4v16'/>"],
    'i-bell': ["0 0 24 24", "<path d='M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15z'/><path d='M10 20.5a2 2 0 0 0 4 0'/>"],
    'i-image': ["0 0 24 24", "<rect x='3' y='4' width='18' height='16' rx='2.5'/><circle cx='9' cy='10' r='2'/><path d='M21 16l-5-5-9 9'/>"],
    'i-chat': ["0 0 24 24", "<path d='M4 5.5h16v11H9.5L4 20.5z'/>"],
    'i-edit': ["0 0 24 24", "<path d='M4 20h4L19 9l-4-4L4 16z'/>"],
    'i-copy': ["0 0 24 24", "<rect x='8' y='8' width='12' height='12' rx='2'/><path d='M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3'/>"],
    'i-more': ["0 0 24 24", "<circle cx='6' cy='12' r='1.6' fill='currentColor' stroke='none'/><circle cx='12' cy='12' r='1.6' fill='currentColor' stroke='none'/><circle cx='18' cy='12' r='1.6' fill='currentColor' stroke='none'/>"],
    'i-arrow': ["0 0 24 24", "<path d='M5 12h14M13 6l6 6-6 6'/>"],
    'i-back': ["0 0 24 24", "<path d='M19 12H5M11 6l-6 6 6 6'/>"],
    'i-lock': ["0 0 24 24", "<rect x='5' y='11' width='14' height='10' rx='2.5'/><path d='M8 11V8a4 4 0 0 1 8 0v3'/>"],
    'i-mic': ["0 0 24 24", "<rect x='9' y='3' width='6' height='11' rx='3'/><path d='M5 11a7 7 0 0 0 14 0M12 18v3'/>"],
    'i-palette': ["0 0 24 24", "<path d='M12 3a9 9 0 1 0 0 18c1.1 0 1.6-.8 1.6-1.6 0-1.2-1-1.6-1-2.6 0-.9.7-1.6 1.6-1.6H17a4 4 0 0 0 4-4C21 6.6 17 3 12 3z'/><circle cx='7.5' cy='11.5' r='1' fill='currentColor'/><circle cx='9.5' cy='7.5' r='1' fill='currentColor'/><circle cx='14.5' cy='7.5' r='1' fill='currentColor'/>"],
    'i-msg': ["0 0 24 24", "<path d='M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 3.5V17h0A2.5 2.5 0 0 1 4 14.5z'/>"],
    'i-history': ["0 0 24 24", "<path d='M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.5'/><path d='M3.5 3.5v5h5M12 7.5V12l3 2'/>"],
    'i-timer': ["0 0 24 24", "<circle cx='12' cy='13.5' r='7.5'/><path d='M12 13.5V10M9.5 2.5h5M18.5 7l1.3-1.3'/>"],
    'g-noise': ["0 0 24 24", "<path d='M4 9.5h3.5L12 5.5v13l-4.5-4H4z'/><path d='M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11'/>"],
    'g-time': ["0 0 24 24", "<circle cx='12' cy='12' r='8.5'/><path d='M12 7.5V12l3 2'/>"],
    'g-people': ["0 0 24 24", "<circle cx='9' cy='8' r='3.5'/><path d='M2.5 20a6.5 6.5 0 0 1 13 0'/><path d='M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.2a6 6 0 0 1 3.5 5.8'/>"],
    'g-fun': ["0 0 24 24", "<rect x='2.5' y='7' width='19' height='11' rx='5.5'/><path d='M7.5 10.5v4M5.5 12.5h4'/><circle cx='15.5' cy='11.2' r='.9' fill='currentColor'/><circle cx='17.8' cy='13.8' r='.9' fill='currentColor'/>"],
    'g-create': ["0 0 24 24", "<path d='M11 3l1.9 5.1L18 10l-5.1 1.9L11 17l-1.9-5.1L4 10l5.1-1.9z'/><path d='M18.5 15l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z'/>"],
    'a-book': ["0 0 24 24", "<path d='M12 6.5C10 4.8 7 4.4 3.5 5v13.5c3.5-.5 6.5-.1 8.5 1.5 2-1.6 5-2 8.5-1.5V5C17 4.4 14 4.8 12 6.5zM12 6.5V20'/>"],
    'a-sheet': ["0 0 24 24", "<path d='M6.5 3.5h8l4 4v12a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1z'/><path d='M14.5 3.5v4h4M8.5 12h7M8.5 15.5h5'/>"],
    'a-grade': ["0 0 24 24", "<path d='M6.5 3.5h11a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1z'/><path d='M8.5 12.5l2.3 2.3 4.7-5'/>"],
    'a-mail': ["0 0 24 24", "<rect x='3' y='5' width='18' height='14' rx='2.5'/><path d='M3.8 6.8l8.2 6.2 8.2-6.2'/>"],
    'a-clipboard': ["0 0 24 24", "<rect x='5' y='4.5' width='14' height='16.5' rx='2'/><path d='M9 4.5V3.5h6v1M8.5 10h7M8.5 13.5h7M8.5 17h4'/>"],
    'a-hand': ["0 0 24 24", "<path d='M8 13V5.5a1.5 1.5 0 0 1 3 0V11M11 10V4a1.5 1.5 0 0 1 3 0v6M14 10V5.5a1.5 1.5 0 0 1 3 0V13c0 4.4-2.6 7.5-6 7.5-2.5 0-4-1.3-5.4-3.5L3.8 14a1.6 1.6 0 0 1 2.6-1.8L8 14'/>"],
    'a-layers': ["0 0 24 24", "<path d='M12 3.5l8.5 4.5-8.5 4.5L3.5 8z'/><path d='M3.5 12.2l8.5 4.5 8.5-4.5M3.5 16.4l8.5 4.5 8.5-4.5'/>"],
    'a-coffee': ["0 0 24 24", "<path d='M4 9h13v4.5a5.5 5.5 0 0 1-5.5 5.5h-2A5.5 5.5 0 0 1 4 13.5z'/><path d='M17 10.5h1.3a2.6 2.6 0 0 1 0 5.2H17M8 2.8v3M12 2.8v3'/>"],
    'a-quiz': ["0 0 24 24", "<path d='M4.5 18h15v1.5a1.5 1.5 0 0 1-1.5 1.5H6a1.5 1.5 0 0 1-1.5-1.5z'/><path d='M6.5 18a5.5 5.5 0 0 1 11 0'/><path d='M12 3v3M5.2 6l2 2.2M18.8 6l-2 2.2'/>"],
    'a-pen': ["0 0 24 24", "<path d='M4 20l1-4.5L16 4.5a2.1 2.1 0 0 1 3 3L8 18.5z'/><path d='M14 6.5l3 3M13 20h7'/>"],
    'a-comments': ["0 0 24 24", "<path d='M3.5 5.5h11v8h-6l-3.5 3v-3H3.5z'/><path d='M17.5 9h3v8h-1.5v2.5L16 17h-5'/>"],
    'a-cards': ["0 0 24 24", "<rect x='3' y='7' width='13' height='13' rx='2'/><path d='M8 4h11a2 2 0 0 1 2 2v11'/><path d='M6.5 16.5l3-7 3 7M7.6 14h3.8'/>"],
    'a-ticket': ["0 0 24 24", "<path d='M3.5 7.5h17v3a2 2 0 0 0 0 3v3h-17v-3a2 2 0 0 0 0-3z'/><path d='M14.5 7.5v9' stroke-dasharray='1.5 2'/>"],
    'a-open': ["0 0 24 24", "<path d='M3 5.5c3.2-.6 6.2 0 9 2 2.8-2 5.8-2.6 9-2V18c-3.2-.6-6.2 0-9 2-2.8-2-5.8-2.6-9-2z'/><path d='M12 7.5V20'/>"],
    'a-puzzle': ["0 0 24 24", "<path d='M5 8h3.2a2.3 2.3 0 1 1 4.6 0H16v3.2a2.3 2.3 0 1 1 0 4.6V19H5z'/>"],
    'a-list': ["0 0 24 24", "<path d='M9 6.5h11M9 12h11M9 17.5h11'/><circle cx='4.8' cy='6.5' r='1.2' fill='currentColor'/><circle cx='4.8' cy='12' r='1.2' fill='currentColor'/><circle cx='4.8' cy='17.5' r='1.2' fill='currentColor'/>"],
    'a-test': ["0 0 24 24", "<rect x='4.5' y='3.5' width='15' height='17' rx='2'/><path d='M8 8h1.5M8 12h1.5M8 16h1.5M12 8h4M12 12h4M12 16h2.5'/>"],
    't-balls': ["0 0 32 32", "<path d='M4.5 27.5h23' fill='none' stroke='#1A1D24' stroke-width='2.2' stroke-linecap='round'/><circle cx='10' cy='21.3' r='4.7' fill='#fff' stroke='#1A1D24' stroke-width='2.2'/><circle cx='20.6' cy='9.4' r='5.2' fill='#fff' stroke='#1A1D24' stroke-width='2.2'/><circle cx='25.6' cy='24.4' r='2.6' fill='#1A1D24'/><path d='M18.4 17.6v2.8M20.6 17v4.4M22.8 17.6v2.8' fill='none' stroke='#1A1D24' stroke-width='1.9' stroke-linecap='round'/>"],
    't-rocket': ["0 0 32 32", "<path d='M10.9 18.6l-4.2 4.3v4l5.3-3.3zM21.1 18.6l4.2 4.3v4l-5.3-3.3z' fill='#1A1D24'/><path d='M16 3.2c5.4 3.6 7 10.4 5.4 18.3H10.6C9 13.6 10.6 6.8 16 3.2z' fill='#fff' stroke='#1A1D24' stroke-width='2.2' stroke-linejoin='round'/><circle cx='16' cy='12.2' r='2.7' fill='#1A1D24'/><path d='M13.4 23.6q2.6 6.4 5.2 0z' fill='#1A1D24'/>"],
    't-tulip': ["0 0 32 32", "<path d='M16 27.5V16' stroke='#1A1D24' stroke-width='2.2' stroke-linecap='round'/><path d='M16 25c-.9-4.4-3.9-6.6-8-6.6.6 4.4 3.6 6.6 8 6.6z' fill='#1A1D24'/><path d='M9.5 5.8l3.3 3.7L16 4.8l3.2 4.7 3.3-3.7v7c0 4-2.8 6.5-6.5 6.5s-6.5-2.5-6.5-6.5z' fill='#fff' stroke='#1A1D24' stroke-width='2.2' stroke-linejoin='round'/><path d='M8 27.5h16' stroke='#1A1D24' stroke-width='2.2' stroke-linecap='round'/>"],
    't-levels': ["0 0 32 32", "<rect x='4' y='20' width='4.6' height='7.5' rx='1.6' fill='#1A1D24'/><rect x='10.6' y='15' width='4.6' height='12.5' rx='1.6' fill='#1A1D24'/><rect x='17.2' y='10' width='4.6' height='17.5' rx='1.6' fill='#fff' stroke='#1A1D24' stroke-width='2'/><rect x='23.8' y='5' width='4.6' height='22.5' rx='1.6' fill='#fff' stroke='#1A1D24' stroke-width='2'/>"],
    't-timer': ["0 0 32 32", "<rect x='13' y='2.4' width='6' height='3.6' rx='1.4' fill='#1A1D24'/><path d='M24.4 8.4l1.9-1.9' stroke='#1A1D24' stroke-width='2.2' stroke-linecap='round'/><circle cx='16' cy='17.6' r='10.4' fill='#fff' stroke='#1A1D24' stroke-width='2.2'/><path d='M16 17.6V10.9A6.7 6.7 0 0 1 22.4 15.5Z' fill='#1A1D24'/><circle cx='16' cy='17.6' r='1.8' fill='#1A1D24'/>"],
    't-cal': ["0 0 32 32", "<rect x='4.5' y='6.5' width='23' height='21' rx='4' fill='#fff' stroke='#1A1D24' stroke-width='2.2'/><path d='M4.5 10.5a4 4 0 0 1 4-4h15a4 4 0 0 1 4 4v2.6h-23z' fill='#1A1D24'/><path d='M11 3.8v4.6M21 3.8v4.6' stroke='#1A1D24' stroke-width='2.2' stroke-linecap='round'/><rect x='9' y='16.6' width='4' height='3.4' rx='1' fill='#1A1D24'/><rect x='14.5' y='16.6' width='4' height='3.4' rx='1' fill='#1A1D24' opacity='.3'/><rect x='20' y='16.6' width='4' height='3.4' rx='1' fill='#1A1D24' opacity='.3'/><rect x='9' y='21.6' width='4' height='3.4' rx='1' fill='#1A1D24' opacity='.3'/><rect x='14.5' y='21.6' width='4' height='3.4' rx='1' fill='#1A1D24' opacity='.3'/>"],
    't-board': ["0 0 32 32", "<rect x='3.5' y='5' width='25' height='17.5' rx='3.2' fill='#fff' stroke='#1A1D24' stroke-width='2.2'/><path d='M11.5 27.5h9M16 22.5v5' stroke='#1A1D24' stroke-width='2.2' stroke-linecap='round'/><rect x='7.2' y='8.6' width='8' height='6.4' rx='1.6' fill='#1A1D24'/><rect x='17.4' y='8.6' width='7.4' height='2.6' rx='1.3' fill='#1A1D24' opacity='.35'/><rect x='17.4' y='12.4' width='5' height='2.6' rx='1.3' fill='#1A1D24' opacity='.35'/><rect x='7.2' y='17' width='17.6' height='2.4' rx='1.2' fill='#1A1D24' opacity='.35'/>"],
    't-tree': ["0 0 32 32", "<path d='M16 28v-8.5' stroke='#1A1D24' stroke-width='2.6' stroke-linecap='round'/><path d='M16 3.5c4 0 6.8 3 6.8 6.4 2.4.8 3.7 2.9 3.7 5.1 0 3.3-2.7 5.5-6 5.5h-9c-3.3 0-6-2.2-6-5.5 0-2.2 1.3-4.3 3.7-5.1C9.2 6.5 12 3.5 16 3.5z' fill='#fff' stroke='#1A1D24' stroke-width='2.2' stroke-linejoin='round'/><circle cx='12.4' cy='12.6' r='1.6' fill='#1A1D24'/><circle cx='19.4' cy='9.8' r='1.6' fill='#1A1D24'/><circle cx='20' cy='16' r='1.6' fill='#1A1D24'/><path d='M9 28h14' stroke='#1A1D24' stroke-width='2.2' stroke-linecap='round'/>"],
    't-wheel': ["0 0 32 32", "<circle cx='16' cy='17.5' r='11' fill='#fff' stroke='#1A1D24' stroke-width='2.2'/><path d='M16 17.5V6.5A11 11 0 0 1 25.53 12zM16 17.5L25.53 23A11 11 0 0 1 16 28.5zM16 17.5L6.47 23A11 11 0 0 1 6.47 12z' fill='#1A1D24'/><circle cx='16' cy='17.5' r='2.7' fill='#fff' stroke='#1A1D24' stroke-width='2'/><path d='M12.6 2.3h6.8L16 7.2z' fill='#fff' stroke='#1A1D24' stroke-width='2' stroke-linejoin='round'/>"],
    't-group': ["0 0 32 32", "<circle cx='7.8' cy='11' r='3.4' fill='#1A1D24'/><path d='M2.4 23.5c0-4 2.4-6.6 5.4-6.6s5.4 2.6 5.4 6.6z' fill='#1A1D24'/><circle cx='24.2' cy='11' r='3.4' fill='#1A1D24'/><path d='M18.8 23.5c0-4 2.4-6.6 5.4-6.6s5.4 2.6 5.4 6.6z' fill='#1A1D24'/><circle cx='16' cy='13.4' r='4.2' fill='#fff' stroke='#1A1D24' stroke-width='2.2'/><path d='M8.8 28c0-4.8 3.2-8 7.2-8s7.2 3.2 7.2 8z' fill='#fff' stroke='#1A1D24' stroke-width='2.2' stroke-linejoin='round'/>"],
    't-star': ["0 0 32 32", "<path d='M16 3.5l3.7 7.6 8.3 1.2-6 5.9 1.4 8.3L16 22.6l-7.4 3.9 1.4-8.3-6-5.9 8.3-1.2z' fill='#fff' stroke='#1A1D24' stroke-width='2.2' stroke-linejoin='round'/><circle cx='13.3' cy='15' r='1.4' fill='#1A1D24'/><circle cx='18.7' cy='15' r='1.4' fill='#1A1D24'/><path d='M13.6 18.3q2.4 2 4.8 0' fill='none' stroke='#1A1D24' stroke-width='1.8' stroke-linecap='round'/>"],
    't-dice': ["0 0 32 32", "<rect x='5' y='5' width='22' height='22' rx='6' fill='#fff' stroke='#1A1D24' stroke-width='2.2'/><circle cx='11' cy='11' r='2.1' fill='#1A1D24'/><circle cx='21' cy='11' r='2.1' fill='#1A1D24'/><circle cx='16' cy='16' r='2.1' fill='#1A1D24'/><circle cx='11' cy='21' r='2.1' fill='#1A1D24'/><circle cx='21' cy='21' r='2.1' fill='#1A1D24'/>"],
    't-chat': ["0 0 32 32", "<path d='M5 9a4.5 4.5 0 0 1 4.5-4.5h13A4.5 4.5 0 0 1 27 9v9a4.5 4.5 0 0 1-4.5 4.5H14l-5.5 5v-5A4.5 4.5 0 0 1 5 18z' fill='#fff' stroke='#1A1D24' stroke-width='2.2' stroke-linejoin='round'/><path d='M16 8l1.5 3.7 3.7 1.5-3.7 1.5L16 18.4l-1.5-3.7-3.7-1.5 3.7-1.5z' fill='#1A1D24'/>"],
    't-image': ["0 0 32 32", "<rect x='4' y='6' width='24' height='20' rx='4' fill='#fff' stroke='#1A1D24' stroke-width='2.2'/><circle cx='11' cy='12.5' r='2.4' fill='#1A1D24'/><path d='M5.2 23.4l7-6.8 4.6 4 3.8-3.2 6.2 5.6v.4a3 3 0 0 1-3 2.5H8a3 3 0 0 1-2.8-2.5z' fill='#1A1D24'/><path d='M25.4 1.6l1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1z' fill='#1A1D24'/>"],
    'j-star': ["0 0 24 24", "<path d='M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z' stroke='#1A1D24' stroke-width='1.6' stroke-linejoin='round'/>"],
    'i-speaker': ["0 0 24 24", "<path d='M4 9.5h3.5L12 5.5v13l-4.5-4H4z'/><path d='M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11'/>"],
    'i-speaker-off': ["0 0 24 24", "<path d='M4 9.5h3.5L12 5.5v13l-4.5-4H4z'/><path d='M16 9.5a4 4 0 0 1 .7 5'/><path d='M3.5 3.5l17 17'/>"],
    'i-user': ["0 0 24 24", "<circle cx='12' cy='8' r='4'/><path d='M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7'/>"],
    'i-keyboard': ["0 0 24 24", "<rect x='2.5' y='6' width='19' height='12' rx='2.5'/><path d='M6.5 10h.01M10 10h.01M14 10h.01M17.5 10h.01M7 14h10'/>"],
    'i-gift': ["0 0 24 24", "<rect x='3.5' y='8.5' width='17' height='4' rx='1.5'/><path d='M5 12.5V20h14v-7.5M12 8.5V20M12 8.5C10 8.5 7.5 8 7.5 6a2 2 0 0 1 4-.3L12 8.5zM12 8.5c2 0 4.5-.5 4.5-2.5a2 2 0 0 0-4-.3'/>"],
    'i-eye': ["0 0 24 24", "<path d='M1.5 12s3.8-7 10.5-7 10.5 7 10.5 7-3.8 7-10.5 7S1.5 12 1.5 12z'/><circle cx='12' cy='12' r='3'/>"],
    'i-eye-off': ["0 0 24 24", "<path d='M1.5 12s3.8-7 10.5-7 10.5 7 10.5 7-3.8 7-10.5 7S1.5 12 1.5 12z'/><circle cx='12' cy='12' r='3'/><path d='M3 3l18 18'/>"]
  };
  /** Build an <svg> element for an icon id. cls adds classes (use 'ic' for the stroked interface style). */
  CK.icon = function (id, cls) {
    var d = CK.ICONS[id];
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', d ? d[0] : '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    if (cls) svg.setAttribute('class', cls);
    if (d) svg.innerHTML = d[1];
    return svg;
  };
  /** Same, as an HTML string (for innerHTML templates). */
  CK.iconHTML = function (id, cls) {
    var d = CK.ICONS[id];
    if (!d) return '';
    return '<svg viewBox="' + d[0] + '" aria-hidden="true" focusable="false"' + (cls ? ' class="' + cls + '"' : '') + '>' + d[1] + '</svg>';
  };

  /* ---------- i18n ---------- */
  function detectLang() {
    var q = null;
    try {
      q = new URLSearchParams(location.search).get('lang');
    } catch (e) {}
    if (q === 'en' || q === 'zh') {
      CK.store.set('lang', q);
      return q;
    }
    var saved = CK.store.get('lang', null);
    if (saved === 'en' || saved === 'zh') return saved;
    return (navigator.language || 'en').toLowerCase().indexOf('zh') === 0 ? 'zh' : 'en';
  }
  CK.lang = detectLang();

  CK.t = function (key, vars) {
    var dict = (window.I18N && window.I18N[CK.lang]) || {};
    var en = (window.I18N && window.I18N.en) || {};
    var s = dict[key] != null ? dict[key] : en[key] != null ? en[key] : key;
    if (vars) {
      s = s.replace(/\{(\w+)\}/g, function (m, k) {
        return vars[k] != null ? vars[k] : m;
      });
    }
    return s;
  };

  CK.applyI18n = function (root) {
    root = root || document;
    root.querySelectorAll('[data-i18n]').forEach(function (el) {
      el.textContent = CK.t(el.getAttribute('data-i18n'));
    });
    // Only our own dictionary is ever passed to innerHTML.
    root.querySelectorAll('[data-i18n-html]').forEach(function (el) {
      el.innerHTML = CK.t(el.getAttribute('data-i18n-html'));
    });
    root.querySelectorAll('[data-i18n-attr]').forEach(function (el) {
      el.getAttribute('data-i18n-attr').split(';').forEach(function (pair) {
        var p = pair.split(':');
        if (p.length === 2) el.setAttribute(p[0].trim(), CK.t(p[1].trim()));
      });
    });
    if (root === document) {
      document.documentElement.lang = CK.lang === 'zh' ? 'zh-CN' : 'en';
      var titleKey = document.body.getAttribute('data-title');
      if (titleKey) document.title = CK.t(titleKey) + ' · ' + CK.t('site.name');
    }
  };

  CK.setLang = function (lang) {
    CK.lang = lang;
    CK.store.set('lang', lang);
    CK.applyI18n();
    document.dispatchEvent(new CustomEvent('ck:lang'));
  };

  /* ---------- Theme ---------- */
  function applyTheme(theme) {
    if (theme === 'light' || theme === 'dark') document.documentElement.setAttribute('data-theme', theme);
    else document.documentElement.removeAttribute('data-theme');
  }
  // The assistant used to keep its own theme under ck.assistant.theme; adopt it once so a teacher's choice carries over.
  (function migrateTheme() {
    if (CK.store.get('theme', null) != null) return;
    try {
      var old = JSON.parse(localStorage.getItem('ck.assistant.theme') || 'null');
      if (old === 'light' || old === 'dark') CK.store.set('theme', old);
    } catch (e) {}
  })();
  applyTheme(CK.store.get('theme', null));

  CK.isDark = function () {
    var forced = document.documentElement.getAttribute('data-theme');
    if (forced) return forced === 'dark';
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  };

  CK.setTheme = function (theme) {
    CK.store.set('theme', theme);
    applyTheme(theme);
    document.dispatchEvent(new CustomEvent('ck:theme'));
  };
  CK.toggleTheme = function () {
    CK.setTheme(CK.isDark() ? 'light' : 'dark');
  };

  CK.cssVar = function (name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  };

  /* ---------- Helpers ---------- */
  CK.el = function (tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k.indexOf('on') === 0) node.addEventListener(k.slice(2), attrs[k]);
        else node.setAttribute(k, attrs[k]);
      });
    }
    (children || []).forEach(function (c) {
      node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return node;
  };

  CK.shuffle = function (arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = a[i];
      a[i] = a[j];
      a[j] = tmp;
    }
    return a;
  };

  CK.clamp = function (v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  };

  CK.isTyping = function (e) {
    var t = e.target;
    return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
  };

  /** Register a single-key shortcut that is ignored while typing in a field. */
  CK.onKey = function (key, fn) {
    document.addEventListener('keydown', function (e) {
      if (CK.isTyping(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('.fb-overlay, dialog[open], .topbar details[open]')) return; // a dialog or menu is open
      if (e.key.toLowerCase() === key.toLowerCase() || (key === 'Space' && e.code === 'Space')) {
        e.preventDefault();
        fn(e);
      }
    });
  };

  /** Short message at the bottom. opts.kind = 'error' makes it red, announced as an alert and shown longer. */
  CK.toast = function (msg, opts) {
    opts = opts || {};
    var isErr = opts.kind === 'error';
    var t = document.querySelector('.toast');
    if (!t) t = CK.el('div', { class: 'toast' });
    // A modal <dialog> sits in the browser's top layer, so a toast in <body> would be hidden behind it.
    var host = document.querySelector('dialog[open]') || document.body;
    if (t.parentNode !== host) host.appendChild(t);
    t.className = 'toast' + (isErr ? ' is-error' : '');
    t.setAttribute('role', isErr ? 'alert' : 'status');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t._h);
    t._h = setTimeout(function () {
      t.classList.remove('show');
    }, opts.duration || (isErr ? 5000 : 2600));
  };

  /* ---------- Fullscreen + wake lock ---------- */
  // Real fullscreen when the browser allows it; otherwise "presentation mode" (the same layout without the browser API),
  // which classroom kiosks and some embedded browsers need.
  var pseudoToastShown = false;
  var fsTimer = null;
  function fsActivity() {
    var b = document.body;
    clearTimeout(fsTimer);
    if (!b.classList.contains('is-fs')) {
      b.classList.remove('fs-idle');
      return;
    }
    b.classList.remove('fs-idle');
    fsTimer = setTimeout(function () {
      b.classList.add('fs-idle');
    }, 3000);
  }
  ['pointermove', 'pointerdown', 'keydown'].forEach(function (ev) {
    document.addEventListener(ev, fsActivity, true);
  });
  function setPseudoFs(on) {
    var b = document.body;
    b.classList.toggle('is-pseudo-fs', on);
    b.classList.toggle('is-fs', on || !!document.fullscreenElement);
    if (on && !pseudoToastShown) {
      pseudoToastShown = true;
      CK.toast(CK.t('common.pseudoFs'));
    }
    fsActivity();
    window.dispatchEvent(new Event('resize'));
  }
  CK.toggleFullscreen = function () {
    if (document.fullscreenElement) {
      document.exitFullscreen();
    } else if (document.body.classList.contains('is-pseudo-fs')) {
      setPseudoFs(false);
    } else if (document.documentElement.requestFullscreen) {
      var p = null;
      try {
        p = document.documentElement.requestFullscreen();
      } catch (e) {}
      if (p && p.catch) p.catch(function () { setPseudoFs(true); });
      else if (!p) setPseudoFs(true);
    } else {
      setPseudoFs(true);
    }
  };
  document.addEventListener('fullscreenchange', function () {
    var b = document.body;
    b.classList.toggle('is-fs', !!document.fullscreenElement || b.classList.contains('is-pseudo-fs'));
    fsActivity();
    window.dispatchEvent(new Event('resize'));
  });

  var wakeLock = null;
  CK.keepAwake = function (on) {
    if (!('wakeLock' in navigator)) return;
    if (on && !wakeLock) {
      navigator.wakeLock
        .request('screen')
        .then(function (l) {
          wakeLock = l;
          l.addEventListener('release', function () {
            wakeLock = null;
          });
        })
        .catch(function () {});
    } else if (!on && wakeLock) {
      wakeLock.release();
      wakeLock = null;
    }
  };

  /* ---------- Sounds (synthesised, no audio files needed) ---------- */
  var actx = null;
  function ctx() {
    if (!actx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      actx = new AC();
    }
    if (actx.state === 'suspended') actx.resume();
    return actx;
  }
  // Everything goes through one master gain, so muting also silences a sound that is already playing.
  var master = null;
  function out(c) {
    if (!master) {
      master = c.createGain();
      master.connect(c.destination);
    }
    master.gain.value = CK.sound && CK.sound.muted ? 0 : 1;
    return master;
  }
  function tone(freq, start, dur, type, vol) {
    if (CK.sound && CK.sound.muted) return; // global mute
    var c = ctx();
    if (!c) return;
    var o = c.createOscillator();
    var g = c.createGain();
    o.type = type || 'sine';
    o.frequency.value = freq;
    var t0 = c.currentTime + start;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol || 0.3, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(out(c));
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  }
  CK.sound = {
    /** Global mute (persisted as ck.muted). Overrides every tool's own sound setting. */
    muted: CK.store.get('muted', false) === true,
    setMuted: function (on, quiet) {
      on = !!on;
      CK.sound.muted = on;
      CK.store.set('muted', on);
      if (master) master.gain.value = on ? 0 : 1;
      document.dispatchEvent(new CustomEvent('ck:muted'));
      if (!quiet) CK.toast(CK.t(on ? 'sound.toast.muted' : 'sound.toast.unmuted'));
    },
    toggleMute: function () {
      CK.sound.setMuted(!CK.sound.muted);
    },
    unlock: function () {
      ctx();
    },
    chime: function () {
      [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) {
        tone(f, i * 0.14, 0.9, 'sine', 0.25);
      });
    },
    alarm: function () {
      for (var i = 0; i < 3; i++) {
        tone(880, i * 0.32, 0.22, 'square', 0.12);
        tone(1320, i * 0.32 + 0.11, 0.18, 'square', 0.08);
      }
    },
    beep: function () {
      tone(660, 0, 0.25, 'triangle', 0.25);
    },
    tick: function () {
      tone(1800, 0, 0.03, 'square', 0.05);
    },
    pop: function () {
      tone(420, 0, 0.12, 'sine', 0.3);
      tone(840, 0.05, 0.12, 'sine', 0.2);
    },
    /** A soft "shhh": band-passed white noise with a swell. */
    shh: function () {
      if (CK.sound.muted) return; // global mute
      var c = ctx();
      if (!c) return;
      var len = c.sampleRate * 1.2;
      var buf = c.createBuffer(1, len, c.sampleRate);
      var data = buf.getChannelData(0);
      for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      var src = c.createBufferSource();
      src.buffer = buf;
      var bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 4200;
      bp.Q.value = 0.9;
      var g = c.createGain();
      var t0 = c.currentTime;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.5, t0 + 0.25);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.15);
      src.connect(bp).connect(g).connect(out(c));
      src.start(t0);
    }
  };

  /* ---------- Confetti ---------- */
  CK.confetti = function (ms) {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    ms = ms || 3500;
    var cv = CK.el('canvas', { class: 'confetti' });
    document.body.appendChild(cv);
    var g = cv.getContext('2d');
    var dpr = window.devicePixelRatio || 1;
    var W = (cv.width = innerWidth * dpr);
    var H = (cv.height = innerHeight * dpr);
    var colors = ['#ff7a5c', '#ffbe2e', '#34c38f', '#44a8f5', '#9b7df8', '#f468ae', '#ffd23f'];
    var parts = [];
    for (var i = 0; i < 180; i++) {
      parts.push({
        x: Math.random() * W,
        y: -Math.random() * H * 0.5,
        vx: (Math.random() - 0.5) * 4 * dpr,
        vy: (2 + Math.random() * 4) * dpr,
        s: (6 + Math.random() * 8) * dpr,
        r: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 0.3,
        c: colors[i % colors.length]
      });
    }
    var start = performance.now();
    (function frame(now) {
      var el = now - start;
      g.clearRect(0, 0, W, H);
      g.globalAlpha = el > ms - 600 ? Math.max(0, (ms - el) / 600) : 1;
      parts.forEach(function (p) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.05 * dpr;
        p.r += p.vr;
        g.save();
        g.translate(p.x, p.y);
        g.rotate(p.r);
        g.fillStyle = p.c;
        g.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
        g.restore();
      });
      if (el < ms) requestAnimationFrame(frame);
      else cv.remove();
    })(start);
  };


  /* ---------- Account state (one check per page: GET /api/account/me) ---------- */
  CK.account = (function () {
    var acct = { state: 'unknown', user: null, ready: null };

    function emit() {
      document.dispatchEvent(new CustomEvent('ck:account'));
    }
    function set(state, user) {
      acct.state = state;
      acct.user = user || null;
      emit();
    }
    function check() {
      if (location.protocol === 'file:' || !window.fetch || !window.Promise) {
        set('none');
        return window.Promise ? Promise.resolve() : null;
      }
      return fetch('/api/account/me', { cache: 'no-store', credentials: 'same-origin' })
        .then(function (r) {
          if (r.status === 200) {
            return r.json().then(
              function (u) { set('member', u); },
              function () { set('none'); }
            );
          }
          set(r.status === 401 ? 'guest' : 'none');
        })
        .catch(function () { set('none'); });
    }
    acct.ready = check();
    acct.refresh = function () {
      acct.ready = check();
      return acct.ready;
    };
    acct.update = function (patch) {
      if (acct.state !== 'member' || !acct.user || !patch) return;
      Object.keys(patch).forEach(function (k) { acct.user[k] = patch[k]; });
      emit();
    };
    acct.logout = function () {
      var fail = function () { CK.toast(CK.t('nav.logoutFailed'), { kind: 'error' }); };
      if (!window.fetch) return fail();
      fetch('/api/account/logout', { method: 'POST', cache: 'no-store', credentials: 'same-origin' }).then(function (r) {
        if (r.ok || r.status === 204) location.reload();
        else fail();
      }, fail);
    };
    return acct;
  })();

  /** Pages a login may send the teacher back to (never anything else). Returns the path or null. */
  CK.safeNext = function (value) {
    if (typeof value !== 'string') return null;
    if (value === '/' || value === '/index.html' || value === '/assistant' || value === '/workbench') return value;
    var m = /^\/tools\/([a-z-]+)\.html$/.exec(value);
    if (!m) return null;
    var t = CK.TOOLS.filter(function (x) { return x.id === m[1]; })[0];
    return t && !t.path ? value : null;
  };
  /** i18n key holding the display name of a page returned by CK.safeNext. */
  CK.nextNameKey = function (path) {
    if (path === '/' || path === '/index.html') return 'nav.home';
    var m = /^\/tools\/([a-z-]+)\.html$/.exec(path);
    if (m) return 'tool.' + m[1] + '.name';
    return 'tool.' + path.slice(1) + '.name';
  };

  /** Mask an email for the top bar menu: ri***@gmail.com (a projector may be showing the screen). */
  function maskEmail(email) {
    email = String(email || '');
    var at = email.lastIndexOf('@');
    if (at < 1) return email;
    var local = email.slice(0, at);
    return local.slice(0, local.length > 3 ? 2 : 1) + '***' + email.slice(at);
  }

  /* ---------- Small info dialog (offline notice, shortcuts list) ---------- */
  function infoDialog(id, titleKey, fillBody) {
    if (!document.createElement('dialog').showModal) {
      window.alert(CK.t(titleKey));
      return;
    }
    var d = document.getElementById(id);
    if (!d) {
      d = CK.el('dialog', { class: 'dialog', id: id, 'aria-labelledby': id + 'Title' });
      d.appendChild(CK.el('div', { class: 'dialog-head' }, [
        CK.el('h2', { class: 'dialog-title', id: id + 'Title', 'data-i18n': titleKey }),
        CK.el('button', { type: 'button', class: 'icon-btn', 'data-close': '1', 'data-i18n-attr': 'aria-label:common.close;title:common.close' }, [CK.icon('i-x', 'ic')])
      ]));
      d.appendChild(CK.el('div', { class: 'dialog-body' }));
      d.appendChild(CK.el('div', { class: 'dialog-foot' }, [
        CK.el('button', { type: 'button', class: 'btn btn-primary', 'data-close': '1', 'data-i18n': 'common.ok' })
      ]));
      d.addEventListener('click', function (e) {
        if (e.target === d || (e.target.closest && e.target.closest('[data-close]'))) d.close();
      });
      d.addEventListener('close', function () {
        if (d._focus && d._focus.focus) d._focus.focus();
      });
      document.body.appendChild(d);
    }
    var body = d.querySelector('.dialog-body');
    body.textContent = '';
    fillBody(body);
    CK.applyI18n(d);
    d._focus = document.activeElement;
    if (!d.open) d.showModal();
    var ok = d.querySelector('.dialog-foot .btn');
    if (ok) ok.focus();
  }
  CK.offlineNotice = function () {
    infoDialog('ckOffline', 'nav.offline.title', function (body) {
      body.appendChild(CK.el('p', { 'data-i18n': 'nav.offline.text' }));
    });
  };

  /* ---------- Top bar ---------- */
  function root() {
    return document.body.getAttribute('data-root') || '.';
  }
  CK.toolHref = function (id) {
    var t = CK.TOOLS.filter(function (x) { return x.id === id; })[0];
    if (t && t.path) return root() + t.path;
    return root() + '/tools/' + id + '.html';
  };

  function toolById(id) {
    return CK.TOOLS.filter(function (x) { return x.id === id; })[0];
  }

  function brandMark() {
    var span = CK.el('span', { class: 'brand-mark', 'aria-hidden': 'true' });
    span.innerHTML = '<svg viewBox="0 0 32 32" focusable="false"><rect class="logo-bg" width="32" height="32" rx="9"/><g fill="none" stroke-width="3.6" transform="rotate(8 16 16)">' +
      '<circle cx="16" cy="16" r="8" stroke="#ff7a5c" stroke-dasharray="6.1 44.17"/>' +
      '<circle cx="16" cy="16" r="8" stroke="#ffbe2e" stroke-dasharray="6.1 44.17" stroke-dashoffset="-6.6"/>' +
      '<circle cx="16" cy="16" r="8" stroke="#2ec495" stroke-dasharray="6.1 44.17" stroke-dashoffset="-13.2"/>' +
      '<circle cx="16" cy="16" r="8" stroke="#44a8f5" stroke-dasharray="6.1 44.17" stroke-dashoffset="-19.8"/>' +
      '<circle cx="16" cy="16" r="8" stroke="#9b7df8" stroke-dasharray="6.4 43.87" stroke-dashoffset="-26.4"/></g>' +
      '<circle cx="21.7" cy="10.3" r="2.6" fill="#fff"/></svg>';
    return span;
  }
  /** A tool's coloured tile: category fill + its drawn icon. */
  function toolTile(t, cls) {
    var tile = CK.el('span', { class: (cls || 'tile-sm') + ' c-' + t.group, 'aria-hidden': 'true' });
    tile.appendChild(CK.icon(t.icon));
    return tile;
  }

  function svgEye(off) {
    var ns = 'http://www.w3.org/2000/svg';
    var s = document.createElementNS(ns, 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('width', '18');
    s.setAttribute('height', '18');
    s.setAttribute('fill', 'none');
    s.setAttribute('stroke', 'currentColor');
    s.setAttribute('stroke-width', '2');
    s.setAttribute('stroke-linecap', 'round');
    s.setAttribute('stroke-linejoin', 'round');
    s.setAttribute('aria-hidden', 'true');
    var p = document.createElementNS(ns, 'path');
    p.setAttribute('d', 'M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z');
    var c = document.createElementNS(ns, 'circle');
    c.setAttribute('cx', '12');
    c.setAttribute('cy', '12');
    c.setAttribute('r', '3');
    s.appendChild(p);
    s.appendChild(c);
    if (off) {
      var l = document.createElementNS(ns, 'path');
      l.setAttribute('d', 'M3 3l18 18');
      s.appendChild(l);
    }
    return s;
  }

  function menuItem(tag, attrs, icon, textKey) {
    attrs = attrs || {};
    attrs['class'] = 'menu-item';
    var kids = [];
    if (icon) kids.push(CK.ICONS[icon] ? CK.icon(icon, 'ic') : CK.el('span', { 'aria-hidden': 'true', text: icon }));
    kids.push(CK.el('span', { 'data-i18n': textKey }));
    return CK.el(tag, attrs, kids);
  }

  function buildTopbar() {
    var bar = document.getElementById('topbar');
    if (!bar) return;
    var page = document.body.getAttribute('data-page');
    var stage = !!document.querySelector('.tool');
    var home = page === 'home';
    var here = toolById(page);

    bar.appendChild(
      CK.el('a', { class: 'brand', href: root() + '/index.html' }, [
        brandMark(),
        CK.el('span', { class: 'brand-name', 'data-i18n': 'site.name' })
      ])
    );

    /* ----- tools menu (not on the home page, which is the full list) ----- */
    var toolList = null;
    if (!home) {
      var menu = CK.el('details', { class: 'tool-menu' });
      var sumIcon = here ? toolTile(here) : CK.el('span', { class: 'tile-sm tile-home', 'aria-hidden': 'true' }, [CK.icon('i-grid')]);
      var chev = CK.icon('i-chev', 'ic chev');
      menu.appendChild(
        CK.el('summary', { 'data-i18n-attr': 'aria-label:nav.toolsMenu' }, [
          sumIcon,
          CK.el('span', { class: 'tool-menu-name', 'data-i18n': here ? 'tool.' + page + '.name' : 'nav.allTools' }),
          chev
        ])
      );
      toolList = CK.el('div', { class: 'menu menu-left tool-menu-list' });
      menu.appendChild(toolList);
      bar.appendChild(menu);
    }
    function fillToolMenu() {
      if (!toolList) return;
      toolList.textContent = '';
      var offline = CK.account.state === 'none';
      toolList.appendChild(
        CK.el('a', { class: 'menu-item', href: root() + '/index.html' }, [
          CK.el('span', { class: 'tile-sm tile-home', 'aria-hidden': 'true' }, [CK.icon('i-grid')]),
          CK.el('span', { 'data-i18n': 'nav.homeAll' })
        ])
      );
      var recent = CK.store.get('recent', []);
      recent = (Array.isArray(recent) ? recent : []).filter(function (id) { return id !== page && toolById(id); }).slice(0, 4);
      if (recent.length) {
        toolList.appendChild(CK.el('div', { class: 'menu-group-title', 'data-i18n': 'nav.recent' }));
        toolList.appendChild(
          CK.el('div', { class: 'menu-recent' }, recent.map(function (id) {
            var t = toolById(id);
            var a = CK.el('a', { class: 'recent-link', href: CK.toolHref(id) }, [
              toolTile(t),
              CK.el('span', { 'data-i18n': 'tool.' + id + '.name' })
            ]);
            if (t.path) a.setAttribute('data-online', '1');
            return a;
          }))
        );
      }
      function column(groups) {
        var col = CK.el('div', { class: 'menu-col' });
        groups.forEach(function (g) {
          col.appendChild(CK.el('div', { class: 'menu-group-title c-' + g }, [CK.el('i', { class: 'dot', 'aria-hidden': 'true' }), CK.el('span', { 'data-i18n': 'group.' + g })]));
          CK.TOOLS.filter(function (t) { return t.group === g; }).forEach(function (t) {
            var a = CK.el('a', { class: 'menu-item', href: CK.toolHref(t.id) }, [
              toolTile(t),
              CK.el('span', { 'data-i18n': 'tool.' + t.id + '.name' })
            ]);
            if (t.path) a.setAttribute('data-online', '1');
            if (t.id === page) {
              a.setAttribute('aria-current', 'page');
              a.appendChild(CK.el('span', { class: 'menu-check', 'data-i18n-attr': 'title:nav.current' }, [CK.icon('i-check', 'ic')]));
            } else if (t.pro) a.appendChild(CK.el('span', { class: 'badge-pro', text: 'PRO' }));
            else if (t.path && offline) a.appendChild(CK.el('span', { class: 'tag tag-online', 'data-i18n': 'nav.tag.online' }));
            else if (t.login) a.appendChild(CK.el('span', { class: 'tag tag-login', 'data-i18n': 'nav.tag.login' }));
            col.appendChild(a);
          });
        });
        return col;
      }
      toolList.appendChild(CK.el('div', { class: 'menu-cols' }, [column(['noise', 'time']), column(['people', 'fun', 'create'])]));
      CK.applyI18n(toolList);
    }
    fillToolMenu();

    bar.appendChild(CK.el('div', { class: 'spacer' }));

    /* ----- language + theme (desktop) ----- */
    var langBtn = CK.el('div', { class: 'seg lang-seg', role: 'group', 'aria-label': 'Language' });
    [['en', 'EN'], ['zh', '中文']].forEach(function (l) {
      langBtn.appendChild(CK.el('button', { type: 'button', 'data-lang': l[0], text: l[1] }));
    });
    bar.appendChild(langBtn);
    var themeBtn = CK.el('button', {
      type: 'button',
      class: 'icon-btn theme-btn',
      'data-i18n-attr': 'title:common.theme;aria-label:common.theme',
      onclick: CK.toggleTheme
    });
    bar.appendChild(themeBtn);
    function syncThemeIcon() {
      themeBtn.textContent = '';
      themeBtn.appendChild(CK.icon(CK.isDark() ? 'i-sun' : 'i-moon', 'ic'));
    }
    document.addEventListener('ck:theme', syncThemeIcon);
    syncThemeIcon();

    /* ----- "more" menu (narrow screens) ----- */
    var more = CK.el('details', { class: 'topbar-more' });
    more.appendChild(CK.el('summary', { class: 'icon-btn', 'data-i18n-attr': 'aria-label:nav.more;title:nav.more' }, [CK.icon('i-more', 'ic')]));
    var mp = CK.el('div', { class: 'menu menu-right' });
    var langMenu = CK.el('div', { class: 'seg lang-seg-menu', role: 'group', 'data-i18n-attr': 'aria-label:nav.language' });
    [['en', 'EN'], ['zh', '中文']].forEach(function (l) {
      langMenu.appendChild(CK.el('button', { type: 'button', 'data-lang': l[0], text: l[1] }));
    });
    var themeMenu = CK.el('div', { class: 'seg theme-seg-menu', role: 'group', 'data-i18n-attr': 'aria-label:nav.theme' }, [
      CK.el('button', { type: 'button', 'data-theme-set': 'light', 'data-i18n': 'nav.themeLight' }),
      CK.el('button', { type: 'button', 'data-theme-set': 'dark', 'data-i18n': 'nav.themeDark' })
    ]);
    mp.appendChild(CK.el('div', { class: 'menu-group-title', 'data-i18n': 'nav.language' }));
    mp.appendChild(CK.el('div', { class: 'menu-pad' }, [langMenu]));
    mp.appendChild(CK.el('div', { class: 'menu-group-title', 'data-i18n': 'nav.theme' }));
    mp.appendChild(CK.el('div', { class: 'menu-pad' }, [themeMenu]));
    var muteItem = null;
    if (stage) {
      muteItem = menuItem('button', { type: 'button' }, 'i-speaker', 'sound.mute');
      muteItem.classList.add('mute-item');
      muteItem.addEventListener('click', function () { CK.sound.toggleMute(); });
      mp.appendChild(muteItem);
    }
    mp.appendChild(CK.el('div', { class: 'menu-sep' }));
    var fbItem = menuItem('button', { type: 'button' }, 'i-msg', 'fb.button');
    fbItem.addEventListener('click', function () {
      if (CK.feedback && CK.feedback.open) CK.feedback.open();
    });
    mp.appendChild(fbItem);
    if (stage && document.querySelector('.panel .keys')) {
      var kItem = menuItem('button', { type: 'button' }, 'i-keyboard', 'nav.shortcuts');
      kItem.addEventListener('click', function () {
        infoDialog('ckKeys', 'nav.shortcuts', function (body) {
          var keys = document.querySelector('.panel .keys');
          if (keys) body.appendChild(keys.cloneNode(true));
        });
      });
      mp.appendChild(kItem);
    }
    mp.appendChild(CK.el('div', { class: 'menu-sep' }));
    mp.appendChild(menuItem('a', { href: root() + '/privacy.html' }, 'i-lock', 'nav.privacy'));
    mp.appendChild(menuItem('a', { href: root() + '/terms.html' }, 'a-sheet', 'nav.terms'));
    more.appendChild(mp);
    bar.appendChild(more);

    function syncSegs() {
      bar.querySelectorAll('[data-lang]').forEach(function (b) {
        var on = b.getAttribute('data-lang') === CK.lang;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', String(on));
      });
      var dark = CK.isDark();
      bar.querySelectorAll('[data-theme-set]').forEach(function (b) {
        var on = (b.getAttribute('data-theme-set') === 'dark') === dark;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', String(on));
      });
    }
    bar.addEventListener('click', function (e) {
      var lb = e.target.closest && e.target.closest('[data-lang]');
      if (lb) {
        CK.setLang(lb.getAttribute('data-lang'));
        return;
      }
      var tb = e.target.closest && e.target.closest('[data-theme-set]');
      if (tb) CK.setTheme(tb.getAttribute('data-theme-set'));
    });
    document.addEventListener('ck:lang', syncSegs);
    document.addEventListener('ck:theme', syncSegs);
    syncSegs();

    /* ----- account area ----- */
    var acctBox = CK.el('div', { class: 'acct', 'data-state': 'unknown' });
    bar.appendChild(acctBox);
    function loginHref(hash) {
      var n = CK.safeNext(location.pathname);
      return '/account' + (n ? '?next=' + encodeURIComponent(n) : '') + (hash || '');
    }
    function showEmailPref() {
      return CK.store.get('showEmail', false) === true;
    }
    function renderAccount() {
      var st = CK.account.state;
      var u = CK.account.user;
      acctBox.setAttribute('data-state', st);
      acctBox.textContent = '';
      if (st === 'guest') {
        if (stage) {
          var d = CK.el('details', {});
          // Outline person icon on a neutral circle: clearly "not signed in", unlike the brand-colored member avatar.
          var guestIcon = CK.el('span', { class: 'avatar is-guest', 'aria-hidden': 'true' });
          guestIcon.appendChild(CK.icon('i-user', 'ic'));
          d.appendChild(CK.el('summary', { class: 'acct-btn is-compact', 'data-i18n-attr': 'aria-label:nav.accountMenu;title:nav.accountMenu' }, [guestIcon]));
          d.appendChild(CK.el('div', { class: 'menu menu-right acct-pop' }, [
            CK.el('h4', { 'data-i18n': 'nav.optional.title' }),
            CK.el('p', { 'data-i18n': 'nav.optional.text' }),
            CK.el('div', { class: 'row-btns' }, [
              CK.el('a', { class: 'btn btn-sm btn-primary', href: loginHref(''), 'data-i18n': 'nav.login' }),
              CK.el('a', { class: 'btn btn-sm', href: loginHref('#register'), 'data-i18n': 'nav.register' })
            ])
          ]));
          acctBox.appendChild(d);
        } else if (page !== 'account') {
          acctBox.appendChild(CK.el('a', { class: 'btn btn-sm', href: loginHref(''), 'data-i18n': 'nav.login' }));
        }
      } else if (st === 'member' && u) {
        var pro = u.plan === 'pro';
        var first = String(u.email || '').charAt(0).toUpperCase();
        var letter = /[A-Z0-9]/.test(first) ? first : 'U';
        var avatar = function () {
          var a = CK.el('span', { class: 'avatar', 'aria-hidden': 'true', text: letter });
          if (pro) a.appendChild(CK.el('span', { class: 'pro-dot' }));
          return a;
        };
        var credits = CK.t('nav.creditsShort', { n: u.credits != null ? u.credits : '0' });
        var det = CK.el('details', {});
        var sum = CK.el('summary', { class: 'acct-btn' + (stage ? ' is-compact' : ''), 'data-i18n-attr': 'aria-label:nav.accountMenu' }, [avatar()]);
        if (!stage) {
          sum.appendChild(CK.el('span', { class: 'acct-credits', text: credits }));
          sum.appendChild(CK.icon('i-chev', 'ic chev'));
        }
        det.appendChild(sum);
        var pop = CK.el('div', { class: 'menu menu-right' });
        var emailText = CK.el('span', { class: 'email-text' });
        var eye = CK.el('button', { type: 'button', class: 'icon-btn email-toggle' });
        var syncEmail = function () {
          var shown = showEmailPref();
          emailText.textContent = shown ? u.email : maskEmail(u.email);
          eye.textContent = '';
          eye.appendChild(svgEye(shown));
          eye.setAttribute('aria-pressed', String(shown));
          var label = CK.t(shown ? 'nav.email.hide' : 'nav.email.show');
          eye.setAttribute('aria-label', label);
          eye.setAttribute('title', label);
        };
        eye.addEventListener('click', function () {
          CK.store.set('showEmail', !showEmailPref());
          syncEmail();
        });
        syncEmail();
        var planText = pro
          ? CK.t('nav.planPro', { date: u.proUntil ? new Date(u.proUntil).toLocaleDateString(CK.lang === 'zh' ? 'zh-CN' : 'en-US') : '' })
          : CK.t('nav.planFree');
        pop.appendChild(
          CK.el('div', { class: 'menu-head' }, [
            avatar(),
            CK.el('div', {}, [
              CK.el('div', { class: 'email-row' }, [emailText, eye]),
              CK.el('small', { text: planText + ' · ' + credits })
            ])
          ])
        );
        pop.appendChild(CK.el('div', { class: 'menu-sep' }));
        pop.appendChild(menuItem('a', { href: '/account' }, 'i-user', 'nav.account'));
        pop.appendChild(menuItem('a', { href: '/account#credits' }, 'i-spark', 'nav.credits'));
        pop.appendChild(menuItem('a', { href: '/account#invite' }, 'i-gift', 'nav.invite'));
        pop.appendChild(CK.el('div', { class: 'menu-sep' }));
        pop.appendChild(menuItem('a', { href: '/assistant' }, 'i-chat', 'tool.assistant.name'));
        pop.appendChild(menuItem('a', { href: '/workbench' }, 'i-image', 'tool.workbench.name'));
        pop.appendChild(CK.el('div', { class: 'menu-sep' }));
        if (!pro) pop.appendChild(menuItem('a', { href: '/account#plan' }, 'i-star', 'nav.learnPro'));
        var out = menuItem('button', { type: 'button' }, 'i-back', 'nav.logout');
        out.addEventListener('click', function () { CK.account.logout(); });
        pop.appendChild(out);
        det.appendChild(pop);
        acctBox.appendChild(det);
      }
      CK.applyI18n(acctBox);
    }
    document.addEventListener('ck:account', function () {
      renderAccount();
      fillToolMenu();
    });
    document.addEventListener('ck:lang', renderAccount);
    renderAccount();

    /* ----- tool pages: settings panel + fullscreen ----- */
    if (stage) {
      bar.appendChild(CK.el('span', { class: 'topbar-sep' }));
      var muteBtn = CK.el('button', {
        type: 'button',
        class: 'icon-btn mute-btn',
        'data-i18n-attr': 'aria-label:sound.mute',
        onclick: CK.sound.toggleMute
      });
      var syncMute = function () {
        var m = CK.sound.muted;
        muteBtn.textContent = '';
        muteBtn.appendChild(CK.icon(m ? 'i-speaker-off' : 'i-speaker', 'ic'));
        muteBtn.setAttribute('aria-pressed', String(m));
        muteBtn.setAttribute('title', CK.t(m ? 'sound.unmute' : 'sound.mute') + ' (M)');
        if (muteItem) {
          muteItem.querySelector('svg').replaceWith(CK.icon(m ? 'i-speaker-off' : 'i-speaker', 'ic'));
          muteItem.querySelector('[data-i18n]').textContent = CK.t(m ? 'sound.unmute' : 'sound.mute');
          muteItem.querySelector('[data-i18n]').setAttribute('data-i18n', m ? 'sound.unmute' : 'sound.mute');
        }
      };
      document.addEventListener('ck:muted', syncMute);
      document.addEventListener('ck:lang', syncMute);
      var fsBtn = CK.el('button', { type: 'button', class: 'btn btn-primary fs-btn', onclick: CK.toggleFullscreen }, [
        CK.icon('i-full', 'ic'),
        CK.el('span', { class: 'fs-label', 'data-i18n': 'common.fullscreen' })
      ]);
      bar.appendChild(
        CK.el('div', { class: 'topbar-actions' }, [
          muteBtn,
          CK.el('button', {
            type: 'button',
            class: 'icon-btn',
            'data-i18n-attr': 'title:common.togglePanel;aria-label:common.togglePanel',
            onclick: CK.togglePanel
          }, [CK.icon('i-panel', 'ic')]),
          fsBtn
        ])
      );
      syncMute();
    }

    /* ----- menu behaviour (shared by every <details> in the bar) ----- */
    function closeMenus(except) {
      bar.querySelectorAll('details[open]').forEach(function (d) {
        if (d !== except) d.removeAttribute('open');
      });
    }
    bar.addEventListener('toggle', function (e) {
      if (e.target.open) closeMenus(e.target);
    }, true);
    document.addEventListener('click', function (e) {
      bar.querySelectorAll('details[open]').forEach(function (d) {
        if (!d.contains(e.target)) d.removeAttribute('open');
      });
    });
    bar.addEventListener('click', function (e) {
      // Online-only entries do nothing useful in the offline copy: explain instead of navigating.
      var link = e.target.closest && e.target.closest('a[data-online]');
      if (link && CK.account.state === 'none') {
        e.preventDefault();
        closeMenus();
        CK.offlineNotice();
        return;
      }
      var item = e.target.closest && e.target.closest('.menu-item, .recent-link, .acct-pop .btn');
      if (item) closeMenus();
    });
    function items(d) {
      return [].slice.call(d.querySelectorAll('.menu .menu-item, .menu .recent-link')).filter(function (x) { return x.offsetParent !== null; });
    }
    bar.addEventListener('keydown', function (e) {
      var k = e.key;
      if (k !== 'ArrowDown' && k !== 'ArrowUp' && k !== 'Home' && k !== 'End') return;
      var d = e.target.closest && e.target.closest('details');
      if (!d) return;
      if (e.target.tagName === 'SUMMARY') {
        if (k !== 'ArrowDown') return;
        d.setAttribute('open', '');
        var f = items(d)[0];
        if (f) {
          e.preventDefault();
          f.focus();
        }
        return;
      }
      if (!e.target.classList.contains('menu-item') && !e.target.classList.contains('recent-link')) return;
      var list = items(d);
      var i = list.indexOf(e.target);
      if (i < 0) return;
      e.preventDefault();
      if (k === 'ArrowDown') i = (i + 1) % list.length;
      else if (k === 'ArrowUp') i = (i - 1 + list.length) % list.length;
      else if (k === 'Home') i = 0;
      else i = list.length - 1;
      list[i].focus();
    });
  }

  /** Remember the last tools opened in this browser (shown on the home page). */
  function rememberTool(id) {
    var list = CK.store.get('recent', []);
    if (!Array.isArray(list)) list = [];
    list = [id].concat(list.filter(function (x) { return x !== id; })).slice(0, 6);
    CK.store.set('recent', list);
  }

  CK.togglePanel = function () {
    var hidden = document.body.classList.toggle('panel-hidden');
    CK.store.set('panelHidden', hidden);
    window.dispatchEvent(new Event('resize'));
  };

  function addFsExit() {
    if (!document.querySelector('.tool')) return;
    var b = CK.el('button', { type: 'button', class: 'fs-exit', onclick: CK.toggleFullscreen }, [
      CK.icon('i-exitfull', 'ic'),
      CK.el('span', { 'data-i18n': 'common.exitFullscreen' })
    ]);
    document.body.appendChild(b);
  }

  // Esc: close an open menu first, then leave presentation mode. Dialogs close themselves.
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (document.querySelector('.fb-overlay, dialog[open]')) return;
    var open = document.querySelector('.topbar details[open]');
    if (open) {
      open.removeAttribute('open');
      var s = open.querySelector('summary');
      if (s) s.focus();
      e.preventDefault();
      return;
    }
    if (document.body.classList.contains('is-pseudo-fs')) setPseudoFs(false);
  });

  document.addEventListener('DOMContentLoaded', function () {
    // the stage takes its tool's category colour (soft glow along the top edge, see .stage in main.css)
    var cur = toolById(document.body.getAttribute('data-page'));
    var stageEl = document.querySelector('.tool .stage');
    if (cur && stageEl) stageEl.classList.add('c-' + cur.group);
    buildTopbar();
    addFsExit();
    if (CK.store.get('panelHidden', false) && document.querySelector('.tool')) document.body.classList.add('panel-hidden');
    // <span data-icon="i-chat"> placeholders (used by the server pages) become inline SVG
    document.querySelectorAll('[data-icon]').forEach(function (n) {
      n.appendChild(CK.icon(n.getAttribute('data-icon'), n.classList.contains('ti') || n.classList.contains('empty-state-icon') ? '' : 'ic'));
    });
    var yr = document.getElementById('year');
    if (yr) yr.textContent = new Date().getFullYear();
    CK.applyI18n();
    var page = document.body.getAttribute('data-page');
    if (CK.TOOLS.some(function (t) { return t.id === page; })) rememberTool(page);
    if (document.querySelector('.tool')) {
      CK.onKey('f', CK.toggleFullscreen);
      CK.onKey('h', CK.togglePanel);
      CK.onKey('m', CK.sound.toggleMute); // global mute (ignored while typing / in menus and dialogs, like the other shortcuts)
    }
  });
})();
