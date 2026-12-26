// Built-in animated backgrounds, drawn from code. They have no length limit and loop naturally.

const rnd = n => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };
const sky = (g, W, H, ...stops) => {
  const f = g.createLinearGradient(0, 0, 0, H);
  stops.forEach((c, i) => f.addColorStop(i / (stops.length - 1), c));
  g.fillStyle = f;
  g.fillRect(0, 0, W, H);
};
const ridge = (g, W, H, base, amp, seed, shift, color) => {
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(0, H);
  for (let i = 0; i <= 48; i++) {
    const x = i / 48, u = x * 3 + shift + seed;
    g.lineTo(x * W, H * (base - amp * (0.5 + 0.3 * Math.sin(u * 2.1) + 0.15 * Math.sin(u * 5.3 + seed) + 0.06 * Math.sin(u * 13.7))));
  }
  g.lineTo(W, H);
  g.fill();
};

function harbor(g, W, H, t) {
  sky(g, W, H, '#123a5c', '#f28a5b', '#ffd08a');
  const r = Math.min(W, H) * 0.13, y = H * 0.56;
  g.fillStyle = '#fff1c9';
  g.beginPath(); g.arc(W * 0.62, y - r * 0.4, r, 0, 7); g.fill();
  ridge(g, W, H, 0.6, 0.12, 2, 0, '#7a4a5e');
  g.fillStyle = '#17405e';
  g.fillRect(0, H * 0.6, W, H * 0.4);
  for (let i = 0; i < 46; i++) {
    const d = (i + 0.5) / 46, yy = H * (0.605 + 0.4 * d * d), near = Math.abs(rnd(i) - 0.5);
    const x = W * (0.62 + (rnd(i) - 0.5) * (0.25 + d * 1.3) + Math.sin(t * 0.8 + i) * 0.012);
    g.globalAlpha = 0.75 - near;
    g.fillStyle = '#ffcf94';
    g.fillRect(x - W * 0.02 * (1 + d * 2), yy, W * 0.04 * (1 + d * 2), H * 0.003 * (1 + d * 2));
  }
  g.globalAlpha = 1;
  const bx = W * (0.2 + 0.03 * t % 1.1), by = H * 0.7 + Math.sin(t * 1.4) * H * 0.004, s = Math.min(W, H) * 0.0016;
  g.save(); g.translate(bx, by); g.rotate(Math.sin(t * 1.1) * 0.03); g.scale(s, s);
  g.fillStyle = '#0c2233'; g.beginPath(); g.moveTo(-60, 0); g.quadraticCurveTo(0, 34, 66, -4); g.lineTo(50, 24); g.lineTo(-44, 24); g.fill();
  g.fillStyle = '#fff4e2'; g.beginPath(); g.moveTo(2, -112); g.quadraticCurveTo(44, -50, 48, -10); g.lineTo(2, -8); g.fill();
  g.fillStyle = '#f0633c'; g.beginPath(); g.moveTo(-6, -96); g.lineTo(-44, -10); g.lineTo(-6, -8); g.fill();
  g.restore();
}

function ridges(g, W, H, t) {
  sky(g, W, H, '#9fd4e8', '#e9f3ea');
  ['#8fb9c4', '#5f94a3', '#3c6f80', '#214d5e', '#102d3b'].forEach((c, i) => ridge(g, W, H, 0.52 + i * 0.12, 0.3 - i * 0.03, i * 4.7, t * 0.02 * (i + 1), c));
}

function city(g, W, H, t) {
  sky(g, W, H, '#101a3a', '#3b3170', '#e0607a');
  for (let i = 0; i < 60; i++) { g.globalAlpha = 0.3 + 0.7 * rnd(i + 5) * (0.6 + 0.4 * Math.sin(t * 2 + i)); g.fillStyle = '#fff'; g.fillRect(rnd(i) * W, rnd(i + 90) * H * 0.45, W * 0.0018, W * 0.0018); }
  g.globalAlpha = 1;
  [['#2b2759', 0.5, 14, 0.4], ['#17173a', 0.36, 10, 1]].forEach(([color, high, n, speed], layer) => {
    const bw = W / n, off = (t * W * 0.012 * speed) % (bw * 40);
    for (let i = Math.floor(off / bw); i * bw - off < W; i++) {
      const k = (i % 40) + layer * 50, h = H * (high * (0.45 + 0.75 * rnd(k))), x = i * bw - off;
      g.fillStyle = color;
      g.fillRect(x, H - h, bw * 0.94, h);
      const cols = 4, rh = bw * 0.22;
      for (let r = 1; r * rh < h - rh; r++) for (let c = 0; c < cols; c++) {
        const lit = rnd(k * 31 + r * 7 + c * 3 + Math.floor(t * 0.4 + rnd(r * c + k) * 9) * 0.01);
        if (lit > 0.62) { g.fillStyle = lit > 0.85 ? '#ffd98a' : '#c98a7c'; g.globalAlpha = layer ? 0.95 : 0.5; g.fillRect(x + bw * (0.1 + c * 0.2), H - h + r * rh, bw * 0.11, rh * 0.5); }
      }
      g.globalAlpha = 1;
    }
  });
}

function ribbons(g, W, H, t) {
  g.fillStyle = '#f04a2a';
  g.fillRect(0, 0, W, H);
  ['#ff7d47', '#ffb35c', '#ffe3a3', '#1d6f7a', '#123f4c'].forEach((c, i) => {
    g.fillStyle = c;
    g.beginPath(); g.moveTo(0, H);
    for (let k = 0; k <= 40; k++) { const x = k / 40; g.lineTo(x * W, H * (0.28 + i * 0.15 + 0.09 * Math.sin(x * 5 + t * (0.5 + i * 0.12) + i * 1.3) + 0.04 * Math.sin(x * 11 - t * 0.6 + i))); }
    g.lineTo(W, H); g.fill();
  });
}

function confetti(g, W, H, t) {
  g.fillStyle = '#17363f';
  g.fillRect(0, 0, W, H);
  const colors = ['#ffd23e', '#ff5a36', '#7df0c0', '#ffffff', '#f49ac1'], s = Math.min(W, H) * 0.024;
  for (let i = 0; i < 130; i++) {
    const v = 0.06 + rnd(i + 3) * 0.1, y = ((rnd(i) + t * v) % 1.1 - 0.05) * H;
    g.save();
    g.translate((rnd(i + 40) + Math.sin(t * 0.9 + i) * 0.02) * W, y);
    g.rotate(t * (rnd(i + 7) - 0.5) * 4 + i);
    g.scale(1, Math.cos(t * 3 + i));
    g.fillStyle = colors[i % 5];
    if (i % 3) g.fillRect(-s / 2, -s / 4, s, s / 2); else { g.beginPath(); g.arc(0, 0, s * 0.35, 0, 7); g.fill(); }
    g.restore();
  }
}

function countdown(g, W, H, t) {
  const n = 3 - Math.floor(t) % 3, k = t % 1, r = Math.min(W, H) * 0.32;
  g.fillStyle = '#ddd6c6'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#c3bba8'; g.beginPath(); g.moveTo(W / 2, H / 2); g.arc(W / 2, H / 2, Math.hypot(W, H), -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2); g.fill();
  g.strokeStyle = '#26241f'; g.lineWidth = r * 0.02;
  g.beginPath(); g.moveTo(0, H / 2); g.lineTo(W, H / 2); g.moveTo(W / 2, 0); g.lineTo(W / 2, H); g.stroke();
  for (const q of [1, 1.15]) { g.beginPath(); g.arc(W / 2, H / 2, r * q, 0, 7); g.stroke(); }
  g.fillStyle = '#26241f'; g.font = `600 ${r * 1.4}px Oswald, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(n, W / 2, H / 2 + r * 0.08);
}

const solid = color => (g, W, H) => { g.fillStyle = color; g.fillRect(0, 0, W, H); };

export const SCENES = [
  { id: 'scene:harbor', name: 'Harbor', draw: harbor }, { id: 'scene:ridges', name: 'Ridges', draw: ridges },
  { id: 'scene:city', name: 'Night city', draw: city }, { id: 'scene:ribbons', name: 'Ribbons', draw: ribbons },
  { id: 'scene:confetti', name: 'Confetti', draw: confetti }, { id: 'scene:countdown', name: 'Countdown', draw: countdown },
  { id: 'scene:black', name: 'Black', draw: solid('#000') }, { id: 'scene:white', name: 'White', draw: solid('#fff') }
];
