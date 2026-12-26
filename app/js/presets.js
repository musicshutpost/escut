// Everything the library panels offer. Looks and effects are parameters for the shader in fx.js.

export const FORMATS = [
  { id: '16:9', w: 1920, h: 1080, name: 'Widescreen' }, { id: '9:16', w: 1080, h: 1920, name: 'Vertical' },
  { id: '1:1', w: 1080, h: 1080, name: 'Square' }, { id: '4:5', w: 1080, h: 1350, name: 'Portrait' },
  { id: '4:3', w: 1440, h: 1080, name: 'Classic' }, { id: '21:9', w: 2520, h: 1080, name: 'Cinema' }
];

export const FONTS = [
  ['Golos Text', 800], ['Unbounded', 800], ['Oswald', 600], ['Rubik', 700], ['Russo One', 400],
  ['Playfair Display', 800], ['Caveat', 700], ['Pacifico', 400], ['Press Start 2P', 400]
];

/** Adjustment sliders: [key, label, min, max]. Zero is always "unchanged". */
export const ADJUST = [
  ['exposure', 'Exposure', -1, 1], ['contrast', 'Contrast', -1, 1], ['saturation', 'Saturation', -1, 1],
  ['warmth', 'Warmth', -1, 1], ['tint', 'Tint', -1, 1], ['fade', 'Fade', 0, 1],
  ['sharpen', 'Sharpen', 0, 1], ['blur', 'Blur', 0, 1], ['vignette', 'Vignette', 0, 1], ['grain', 'Grain', 0, 1]
];

export const LOOKS = [
  { id: 'none', name: 'None', fx: {} },
  { id: 'daylight', name: 'Daylight', fx: { exposure: 0.18, contrast: 0.08, saturation: 0.18, warmth: 0.1 } },
  { id: 'harbor', name: 'Harbor', fx: { contrast: 0.2, saturation: -0.15, warmth: -0.35, tint: -0.08 } },
  { id: 'apricot', name: 'Apricot', fx: { exposure: 0.08, warmth: 0.45, saturation: 0.1, fade: 0.15 } },
  { id: 'matinee', name: 'Matinee', fx: { contrast: -0.12, fade: 0.45, saturation: -0.2, warmth: 0.15, grain: 0.35 } },
  { id: 'ink', name: 'Ink', fx: { saturation: -1, contrast: 0.45, vignette: 0.3 } },
  { id: 'silver', name: 'Silver', fx: { saturation: -1, exposure: 0.1, fade: 0.2 } },
  { id: 'orchard', name: 'Orchard', fx: { saturation: 0.4, tint: -0.25, contrast: 0.12 } },
  { id: 'dusk', name: 'Dusk', fx: { exposure: -0.15, warmth: -0.2, tint: 0.3, contrast: 0.2, vignette: 0.35 } },
  { id: 'signal', name: 'Signal', fx: { saturation: 0.65, contrast: 0.35 } },
  { id: 'letter', name: 'Old letter', fx: { saturation: -0.6, warmth: 0.6, fade: 0.3, vignette: 0.4 } },
  { id: 'frost', name: 'Frost', fx: { exposure: 0.2, saturation: -0.35, warmth: -0.5, fade: 0.15 } }
];

/** Effects sit on their own track and change everything beneath them. */
export const EFFECTS = [
  { id: 'glitch', name: 'Glitch', fx: { glitch: 1 } },
  { id: 'tape', name: 'Worn tape', fx: { scan: 0.8, split: 0.4, grain: 0.7, saturation: -0.2 } },
  { id: 'split', name: 'Color split', fx: { split: 1 } },
  { id: 'shake', name: 'Shake', fx: { shake: 1 } },
  { id: 'pulse', name: 'Pulse', fx: { pulse: 1 } },
  { id: 'soft', name: 'Defocus', fx: { blur: 0.8 } },
  { id: 'mosaic', name: 'Mosaic', fx: { mosaic: 1 } },
  { id: 'mirror', name: 'Mirror', fx: { mirror: 1 } },
  { id: 'film', name: 'Film grain', fx: { grain: 1, vignette: 0.5, fade: 0.15 } },
  { id: 'spot', name: 'Spotlight', fx: { vignette: 1 } },
  { id: 'mono', name: 'Black and white', fx: { saturation: -1, contrast: 0.2 } },
  { id: 'ripple', name: 'Ripple', fx: { ripple: 1 } }
];

export const TRANSITIONS = [
  ['dissolve', 'Dissolve'], ['black', 'Through black'], ['white', 'Through white'], ['slideLeft', 'Slide left'],
  ['slideUp', 'Slide up'], ['push', 'Push'], ['wipe', 'Wipe'], ['diagonal', 'Diagonal'],
  ['iris', 'Iris'], ['zoom', 'Zoom through'], ['blinds', 'Blinds'], ['spin', 'Spin']
].map(([id, name]) => ({ id, name }));

export const ANIMATIONS = [
  ['fade', 'Fade'], ['left', 'From left'], ['right', 'From right'], ['up', 'From below'], ['down', 'From above'],
  ['grow', 'Grow'], ['shrink', 'Shrink'], ['pop', 'Pop'], ['spin', 'Spin']
].map(([id, name]) => ({ id, name }));
export const TEXT_ANIMATIONS = [...ANIMATIONS, { id: 'type', name: 'Typewriter' }, { id: 'words', name: 'Word by word' }];

const base = {
  value: 'Your text', font: 'Golos Text', weight: 800, size: 96, color: '#ffffff', stroke: '#000000', strokeWidth: 0,
  box: null, shadow: 0, align: 'center', upper: false, spacing: 0, line: 1.15,
  // `highlight` colors words as they are spoken, in the way `spoken` says; `grow` enlarges the current one. `keyColor` is for key words.
  highlight: null, spoken: 'fill', grow: 0, keyColor: null
};
export const TEXT_STYLES = [
  { id: 'plain', name: 'Title', text: { ...base, value: 'Title' } },
  { id: 'headline', name: 'Headline', text: { ...base, value: 'HEADLINE', font: 'Oswald', weight: 600, size: 170, spacing: 2 } },
  { id: 'caption', name: 'Caption', text: { ...base, value: 'Caption', size: 62, weight: 700, strokeWidth: 10 } },
  { id: 'label', name: 'Label', text: { ...base, value: 'Label', size: 64, weight: 700, color: '#16171a', box: '#ffd23e' } },
  { id: 'poster', name: 'Poster', text: { ...base, value: 'Poster', font: 'Unbounded', size: 120, color: '#ff5a36' } },
  { id: 'note', name: 'Handwritten', text: { ...base, value: 'Handwritten', font: 'Caveat', weight: 700, size: 140 } },
  { id: 'story', name: 'Story', text: { ...base, value: 'Story', font: 'Playfair Display', size: 130, shadow: 0.6 } },
  { id: 'arcade', name: 'Arcade', text: { ...base, value: 'Arcade', font: 'Press Start 2P', weight: 400, size: 84, color: '#7df0c0', strokeWidth: 14, stroke: '#10233a' } },
  { id: 'outline', name: 'Heavy outline', text: { ...base, value: 'Outline', font: 'Russo One', weight: 400, size: 130, strokeWidth: 22, stroke: '#1f3fd0' } },
  { id: 'karaoke', name: 'Sing-along', text: { ...base, value: 'Words light up in turn', size: 80, strokeWidth: 12, highlight: '#ffd23e' } },
  { id: 'wordpop', name: 'Word pop', text: { ...base, value: 'Every word pops', font: 'Rubik', weight: 700, size: 92, upper: true, strokeWidth: 20, shadow: 0.5, highlight: '#ffe03a', spoken: 'word', grow: 0.12 } },
  { id: 'wordbox', name: 'Word box', text: { ...base, value: 'A box follows the voice', size: 84, shadow: 0.6, highlight: '#ff5a36', spoken: 'box' } },
  { id: 'reveal', name: 'As you speak', text: { ...base, value: 'Words come one by one', font: 'Unbounded', size: 72, strokeWidth: 12, highlight: '#7df0c0', spoken: 'show', grow: 0.07 } },
  { id: 'keywords', name: 'Key words', text: { ...base, value: 'Only what is important', font: 'Rubik', weight: 700, size: 88, strokeWidth: 16, keyColor: '#5dff8f' } },
  { id: 'fullmix', name: 'Loud', text: { ...base, value: 'Say it really loud', font: 'Russo One', weight: 400, size: 100, upper: true, strokeWidth: 22, highlight: '#ffffff', spoken: 'word', grow: 0.12, keyColor: '#ff4d6d' } }
];

export const SPOKEN = [['fill', 'Stay lit'], ['word', 'Color the word'], ['box', 'Box behind the word'], ['show', 'Appear one by one']];

/** Shapes are drawn in a 200 x 200 box around the origin. */
export const SHAPES = [
  { id: 'arrow', name: 'Arrow', color: '#ff5a36', d: 'M-90 -20H20V-65L92 0L20 65V20H-90Z' },
  { id: 'swoop', name: 'Curved arrow', color: '#ffffff', stroke: 14, d: 'M-85 60C-60 -50 20 -75 72 -20M78 -72L75 -16L20 -22' },
  { id: 'ring', name: 'Circled', color: '#ff5a36', stroke: 10, d: 'M20 -72C-60 -88 -98 -40 -92 8C-84 66 40 86 82 34C112 -14 50 -76 -30 -66' },
  { id: 'underline', name: 'Underline', color: '#ffd23e', stroke: 14, d: 'M-92 -6C-40 -18 40 -20 92 -12M-70 20C-20 8 30 8 66 14' },
  { id: 'star', name: 'Star', color: '#ffd23e', d: 'M0 -90L24 -32L88 -28L39 12L55 75L0 40L-55 75L-39 12L-88 -28L-24 -32Z' },
  { id: 'heart', name: 'Heart', color: '#f0386b', d: 'M0 78C-130 -8 -76 -92 -26 -74C-10 -68 -2 -56 0 -46C2 -56 10 -68 26 -74C76 -92 130 -8 0 78Z' },
  { id: 'burst', name: 'Burst', color: '#ff5a36', d: Array.from({ length: 28 }, (_, i) => { const a = i * Math.PI / 14, r = i % 2 ? 66 : 94; return `${i ? 'L' : 'M'}${(Math.sin(a) * r).toFixed(1)} ${(-Math.cos(a) * r).toFixed(1)}`; }).join('') + 'Z' },
  { id: 'bubble', name: 'Speech bubble', color: '#ffffff', d: 'M-60 -70H60Q90 -70 90 -40V10Q90 40 60 40H-10L-46 82L-42 40H-60Q-90 40 -90 10V-40Q-90 -70 -60 -70Z' },
  { id: 'check', name: 'Check mark', color: '#35c481', stroke: 26, d: 'M-72 6L-22 56L74 -54' },
  { id: 'cross', name: 'Cross', color: '#f03a3a', stroke: 26, d: 'M-58 -58L58 58M58 -58L-58 58' },
  { id: 'bolt', name: 'Bolt', color: '#ffd23e', d: 'M18 -92L-56 12H-8L-20 92L58 -20H8Z' },
  { id: 'frame', name: 'Frame', color: '#ffffff', stroke: 8, d: 'M-92 -60H92V60H-92Z' },
  { id: 'disc', name: 'Circle', color: '#4a8cff', d: 'M-88 0A88 88 0 1 1 88 0A88 88 0 1 1 -88 0Z' },
  { id: 'bar', name: 'Bar', color: '#16171a', d: 'M-96 -22H96V22H-96Z' }
];

export const byId = (list, id) => list.find(x => x.id === id);
