/* SIK ROYAL — all artwork is drawn in code (no image files), so every character, tower,
 * card portrait and arena shares one cel-shaded style: soft gradients, a warm dark outline,
 * a rim highlight and a contact shadow. Units are drawn at their ground point (x, y). */
(function (root) {
  'use strict';
  const SR = root.SR = root.SR || {};
  const TAU = Math.PI * 2;
  const INK = 'rgba(38,24,18,0.92)';

  const TEAM = [
    { main: '#3d8bff', dark: '#1c4fb5', light: '#9cc8ff', trim: '#ffd54a', name: 'ally' },
    { main: '#ff4d5a', dark: '#b01f33', light: '#ffb0b6', trim: '#ffd54a', name: 'enemy' },
  ];

  // ---------- color + shape helpers ----------
  function hexToRgb(h) { h = h.replace('#', ''); if (h.length === 3) h = h.split('').map(c => c + c).join(''); const n = parseInt(h, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function shade(hex, amt) { // amt -1..1
    const [r, g, b] = hexToRgb(hex);
    const f = v => Math.max(0, Math.min(255, Math.round(amt < 0 ? v * (1 + amt) : v + (255 - v) * amt)));
    return `rgb(${f(r)},${f(g)},${f(b)})`;
  }
  function ell(ctx, x, y, rx, ry, rot) { ctx.beginPath(); ctx.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot || 0, 0, TAU); }
  function rrect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h); }
  function ink(ctx, w) { ctx.lineWidth = w; ctx.strokeStyle = INK; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke(); }
  function radial(ctx, x, y, r, c1, c2, ox, oy) {
    const g = ctx.createRadialGradient(x + (ox || -0.35) * r, y + (oy || -0.45) * r, r * 0.05, x, y, r * 1.1);
    g.addColorStop(0, c1); g.addColorStop(1, c2); return g;
  }
  function shadow(ctx, x, y, rx, ry, a) { ctx.save(); ctx.fillStyle = `rgba(20,30,10,${a == null ? 0.28 : a})`; ell(ctx, x, y, rx, ry); ctx.fill(); ctx.restore(); }
  function eye(ctx, x, y, r, lookX, lookY, iris) {
    ell(ctx, x, y, r, r * 1.1); ctx.fillStyle = '#fff'; ctx.fill(); ink(ctx, r * 0.28);
    ell(ctx, x + lookX * r * 0.35, y + lookY * r * 0.3, r * 0.55, r * 0.62); ctx.fillStyle = iris || '#1b1410'; ctx.fill();
    ell(ctx, x + lookX * r * 0.35 - r * 0.2, y - r * 0.3, r * 0.18, r * 0.18); ctx.fillStyle = '#fff'; ctx.fill();
  }

  // ---------- IMAGE SPRITES (generated art) ----------
  // img/<id>.png = blue (ally) version, img/<id>_red.png = enemy version. A card without
  // images falls back to its code-drawn DRAW.<id>. h = drawn height in tiles at unit scale 1.
  const SPRITE_DEFS = {
    ironguard: { h: 1.8, flying: false },
  };
  const SPRITES = {};
  function loadSprites() {
    const jobs = [];
    for (const id in SPRITE_DEFS) for (const team of [0, 1]) {
      jobs.push(new Promise(res => {
        const im = new Image();
        im.onload = () => { (SPRITES[id] = SPRITES[id] || [])[team] = im; res(); };
        im.onerror = () => res();
        im.src = 'img/' + id + (team ? '_red' : '') + '.png';
      }));
    }
    return Promise.all(jobs);
  }
  function drawSprite(ctx, card, s, o, drop, squash) {
    const def = SPRITE_DEFS[card], im = SPRITES[card][o.team || 0] || SPRITES[card][0];
    const t = o.t || 0, fx = o.faceX || 1;
    const h = s * def.h, w = h * im.width / im.height;
    const hover = def.flying ? s * 1.1 + Math.sin(t * 4) * s * 0.08 : 0;
    // walk: hop + sway; idle: breathing; attack: wind-up then lunge
    const step = o.moving ? Math.sin(o.walk * 6.5) : 0;
    const hop = o.moving ? Math.abs(step) * s * 0.09 : 0;
    const breathe = o.moving ? 1 : 1 + Math.sin(t * 2.4) * 0.018;
    const p = atkPhase(o, 0.42);
    let lean = step * 0.07, lunge = 0, sx = 1, sy = breathe;
    if (p >= 0) {
      if (p < 0.35) { lean = -0.12 * (p / 0.35); sy *= 1 - 0.05 * (p / 0.35); }
      else { const k = Math.sin(Math.min(1, (p - 0.35) / 0.4) * Math.PI); lean = 0.22 * k; lunge = k * s * 0.22; sx *= 1 + 0.06 * k; }
    }
    shadow(ctx, 0, 0, w * 0.36, w * 0.13, def.flying ? 0.16 : 0.3);
    ctx.translate(lunge * fx, -hop - drop - hover);
    ctx.scale(fx * sx, squash * sy);
    ctx.rotate(lean);
    ctx.drawImage(im, -w / 2, -h * 0.96, w, h);
  }

  // ---------- UNITS ----------
  // o: { team, t, walk, moving, atk (seconds since attack, or 9), hit (seconds since hit), faceX, face, deploy(0..1 remaining), aim }
  function drawUnit(ctx, card, x, y, s, o) {
    o = o || {};
    const col = TEAM[o.team || 0];
    ctx.save();
    let appear = 1;
    if (o.deploy > 0) appear = 1 - o.deploy; // 0 → 1 while landing
    const drop = o.deploy > 0 ? Math.pow(o.deploy, 2) * s * 3 : 0;
    const squash = o.deploy > 0 ? 1 : landSquash(o.sinceLand || 9);
    ctx.globalAlpha = (o.alpha == null ? 1 : o.alpha) * Math.min(1, 0.35 + appear);
    ctx.translate(x, y);
    const flash = o.hit != null && o.hit < 0.09;
    if (SPRITES[card] && SPRITES[card][0]) drawSprite(ctx, card, s, o, drop, squash);
    else (DRAW[card] || DRAW.mudlings)(ctx, s, col, o, drop, squash);
    if (flash) { // white hit flash drawn as an additive overlay
      ctx.globalCompositeOperation = 'source-atop';
    }
    ctx.restore();
    if (flash) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.35;
      ctx.fillStyle = '#fff'; ell(ctx, x, y - s * 0.5 - drop, s * 0.55, s * 0.55); ctx.fill(); ctx.restore();
    }
  }
  function landSquash(t) { return t < 0.25 ? 1 - Math.sin(t / 0.25 * Math.PI) * 0.18 : 1; }
  function atkPhase(o, dur) { const a = o.atk == null ? 9 : o.atk; return a < dur ? a / dur : -1; }

  const DRAW = {};

  DRAW.mudlings = function (ctx, s, col, o, drop, squash) {
    const r = s * 0.34, t = o.t || 0;
    const hop = o.moving ? Math.abs(Math.sin(o.walk * 6.5)) * r * 0.45 : Math.abs(Math.sin(t * 2.4)) * r * 0.05;
    const sq = (o.moving ? 1 + Math.cos(o.walk * 13) * 0.07 : 1) * squash;
    const fx = o.faceX || 1;
    shadow(ctx, 0, 0, r * 0.95 * (1 - hop / (r * 2)), r * 0.38);
    ctx.translate(0, -hop - drop);
    ctx.scale(fx * (2 - sq), sq);
    // club (behind when idle)
    const p = atkPhase(o, 0.45);
    let ang = -0.7 + Math.sin(t * 2) * 0.05;
    if (p >= 0) ang = p < 0.4 ? -0.7 - p / 0.4 * 0.9 : -1.6 + Math.min(1, (p - 0.4) / 0.2) * 2.6 - Math.max(0, p - 0.6) * 1.5;
    ctx.save(); ctx.translate(r * 0.75, -r * 0.75); ctx.rotate(ang);
    rrect(ctx, -r * 0.1, -r * 1.25, r * 0.22, r * 1.25, r * 0.1); ctx.fillStyle = '#8b5a2b'; ctx.fill(); ink(ctx, s * 0.035);
    ell(ctx, 0, -r * 1.25, r * 0.3, r * 0.34); ctx.fillStyle = radial(ctx, 0, -r * 1.25, r * 0.3, '#b98048', '#6e4220'); ctx.fill(); ink(ctx, s * 0.035);
    ctx.restore();
    // body
    ctx.beginPath();
    ctx.moveTo(-r, -r * 0.35);
    ctx.bezierCurveTo(-r * 1.05, -r * 1.55, r * 1.05, -r * 1.55, r, -r * 0.35);
    ctx.bezierCurveTo(r * 0.95, r * 0.05, r * 0.55, r * 0.05, r * 0.4, -r * 0.05);
    ctx.bezierCurveTo(r * 0.2, r * 0.18, -r * 0.2, r * 0.18, -r * 0.4, -r * 0.05);
    ctx.bezierCurveTo(-r * 0.6, r * 0.1, -r * 0.95, r * 0.05, -r, -r * 0.35);
    ctx.fillStyle = radial(ctx, 0, -r * 0.7, r * 1.1, '#a7895a', '#5a3f22'); ctx.fill(); ink(ctx, s * 0.045);
    // mossy top
    ell(ctx, -r * 0.2, -r * 1.12, r * 0.42, r * 0.16, -0.2); ctx.fillStyle = '#6f9a3b'; ctx.fill();
    ell(ctx, r * 0.18, -r * 1.16, r * 0.12, r * 0.12); ctx.fillStyle = '#e95d7a'; ctx.fill();
    // team bandana
    ctx.beginPath(); ctx.moveTo(-r * 0.93, -r * 0.82); ctx.quadraticCurveTo(0, -r * 1.02, r * 0.93, -r * 0.82);
    ctx.lineTo(r * 0.9, -r * 0.62); ctx.quadraticCurveTo(0, -r * 0.82, -r * 0.9, -r * 0.62); ctx.closePath();
    ctx.fillStyle = col.main; ctx.fill(); ink(ctx, s * 0.03);
    ctx.beginPath(); ctx.moveTo(-r * 0.9, -r * 0.72); ctx.lineTo(-r * 1.25, -r * 0.55 + Math.sin(t * 9) * r * 0.08); ctx.lineTo(-r * 1.15, -r * 0.82); ctx.closePath(); ctx.fillStyle = col.dark; ctx.fill();
    eye(ctx, -r * 0.3, -r * 0.42, r * 0.24, 0.6, 0.2);
    eye(ctx, r * 0.32, -r * 0.44, r * 0.27, 0.6, 0.2);
    ctx.beginPath(); ctx.arc(r * 0.05, -r * 0.12, r * 0.2, 0.15, Math.PI - 0.15); ctx.fillStyle = '#3a2112'; ctx.fill();
    ctx.fillStyle = '#fff'; ctx.fillRect(r * 0.08, -r * 0.12, r * 0.09, r * 0.09);
  };

  DRAW.flaretwins = function (ctx, s, col, o, drop, squash) {
    const r = s * 0.38, t = o.t || 0, fx = o.faceX || 1;
    const bob = o.moving ? Math.abs(Math.sin(o.walk * 5)) * r * 0.18 : Math.sin(t * 2.2) * r * 0.04;
    const sway = o.moving ? Math.sin(o.walk * 5) * 0.08 : 0;
    shadow(ctx, 0, 0, r * 0.85, r * 0.32);
    ctx.translate(0, -bob - drop); ctx.scale(fx, squash); ctx.rotate(sway);
    const p = atkPhase(o, 0.35);
    // staff
    const tilt = p >= 0 ? -0.2 + Math.sin(p * Math.PI) * 0.75 : -0.15;
    ctx.save(); ctx.translate(r * 0.62, -r * 0.55); ctx.rotate(tilt);
    ctx.beginPath(); ctx.moveTo(0, r * 0.55); ctx.lineTo(0, -r * 1.45); ctx.lineWidth = s * 0.075; ctx.strokeStyle = INK; ctx.stroke();
    ctx.lineWidth = s * 0.045; ctx.strokeStyle = '#a0662f'; ctx.stroke();
    const fl = 1 + Math.sin(t * 22) * 0.1 + (p >= 0 ? Math.sin(p * Math.PI) * 0.7 : 0);
    ctx.globalCompositeOperation = 'lighter';
    ell(ctx, 0, -r * 1.6, r * 0.32 * fl, r * 0.42 * fl); ctx.fillStyle = radial(ctx, 0, -r * 1.6, r * 0.42 * fl, 'rgba(255,245,170,1)', 'rgba(255,90,20,0.0)', 0, 0.2); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    ell(ctx, 0, -r * 1.5, r * 0.13 * fl, r * 0.2 * fl); ctx.fillStyle = '#fff6c8'; ctx.fill();
    ctx.restore();
    // robe (bell)
    ctx.beginPath();
    ctx.moveTo(-r * 0.25, -r * 1.25);
    ctx.quadraticCurveTo(-r * 0.75, -r * 0.4, -r * 0.82, 0);
    ctx.quadraticCurveTo(0, r * 0.18, r * 0.82, 0);
    ctx.quadraticCurveTo(r * 0.75, -r * 0.4, r * 0.25, -r * 1.25);
    ctx.closePath();
    const g = ctx.createLinearGradient(-r, 0, r, 0); g.addColorStop(0, shade(col.main, 0.25)); g.addColorStop(1, col.dark);
    ctx.fillStyle = g; ctx.fill(); ink(ctx, s * 0.045);
    // belt + flame emblem
    ctx.beginPath(); ctx.moveTo(-r * 0.55, -r * 0.55); ctx.quadraticCurveTo(0, -r * 0.42, r * 0.55, -r * 0.55); ctx.lineWidth = s * 0.06; ctx.strokeStyle = col.trim; ctx.stroke();
    ell(ctx, 0, -r * 0.5, r * 0.1, r * 0.12); ctx.fillStyle = '#ff8a2a'; ctx.fill();
    // hood + face
    ell(ctx, 0, -r * 1.35, r * 0.55, r * 0.55); ctx.fillStyle = radial(ctx, 0, -r * 1.35, r * 0.55, shade(col.main, 0.15), col.dark); ctx.fill(); ink(ctx, s * 0.045);
    ctx.beginPath(); ctx.moveTo(-r * 0.2, -r * 1.85); ctx.quadraticCurveTo(-r * 0.45, -r * 2.25, -r * 0.65, -r * 2.05); ctx.quadraticCurveTo(-r * 0.35, -r * 1.95, -r * 0.4, -r * 1.72); ctx.fillStyle = col.dark; ctx.fill();
    ell(ctx, r * 0.08, -r * 1.27, r * 0.36, r * 0.32); ctx.fillStyle = '#2b1a2a'; ctx.fill();
    ell(ctx, r * 0.08, -r * 1.22, r * 0.3, r * 0.24); ctx.fillStyle = '#f4c49a'; ctx.fill();
    const glow = 0.6 + Math.sin(t * 6) * 0.2;
    ctx.fillStyle = `rgba(255,140,40,${glow})`;
    ell(ctx, -r * 0.03, -r * 1.25, r * 0.07, r * 0.09); ctx.fill(); ell(ctx, r * 0.2, -r * 1.25, r * 0.07, r * 0.09); ctx.fill();
    ctx.fillStyle = '#2b1a12'; ell(ctx, -r * 0.03, -r * 1.25, r * 0.035, r * 0.05); ctx.fill(); ell(ctx, r * 0.2, -r * 1.25, r * 0.035, r * 0.05); ctx.fill();
    ell(ctx, -r * 0.12, -r * 1.12, r * 0.06, r * 0.035); ctx.fillStyle = 'rgba(255,120,120,0.5)'; ctx.fill();
  };

  DRAW.stonehorn = function (ctx, s, col, o, drop, squash) {
    const r = s * 0.78, t = o.t || 0, fx = o.faceX || 1;
    const stomp = o.moving ? Math.abs(Math.sin(o.walk * 3.2)) * r * 0.06 : Math.sin(t * 1.6) * r * 0.015;
    shadow(ctx, 0, 0, r * 1.25, r * 0.45, 0.32);
    ctx.translate(0, -drop); ctx.scale(fx, squash);
    const p = atkPhase(o, 0.6);
    const lunge = p >= 0 ? (p < 0.35 ? -p / 0.35 * 0.15 : Math.sin((p - 0.35) / 0.65 * Math.PI) * 0.35) : 0;
    // legs
    const legs = [[-0.65, 0], [0.55, 0], [-0.35, 0.08], [0.85, 0.08]];
    legs.forEach(([lx, ly], i) => {
      const ph = o.moving ? Math.sin(o.walk * 3.2 + (i % 2) * Math.PI) * r * 0.14 : 0;
      rrect(ctx, lx * r - r * 0.17, -r * 0.55 + ly * r - Math.max(0, ph), r * 0.34, r * 0.6, r * 0.12);
      ctx.fillStyle = i < 2 ? '#6b7078' : '#5a5f67'; ctx.fill(); ink(ctx, s * 0.04);
    });
    ctx.translate(0, -stomp);
    // body
    ell(ctx, 0, -r * 0.85, r * 1.15, r * 0.72);
    ctx.fillStyle = radial(ctx, 0, -r * 0.85, r * 1.15, '#b9bfc7', '#545a63'); ctx.fill(); ink(ctx, s * 0.05);
    // plates + moss
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    [[-0.55, -1.2, 0.3], [-0.05, -1.32, 0.28], [0.42, -1.18, 0.24]].forEach(([px, py, pr]) => { ell(ctx, px * r, py * r, pr * r, pr * r * 0.55, -0.2); ctx.fill(); });
    ctx.fillStyle = '#6aa043'; ell(ctx, -0.75 * r, -1.1 * r, r * 0.2, r * 0.1, 0.4); ctx.fill();
    // saddle cloth
    ctx.beginPath(); ctx.moveTo(-r * 0.45, -r * 1.48); ctx.quadraticCurveTo(-r * 0.05, -r * 1.6, r * 0.35, -r * 1.48);
    ctx.lineTo(r * 0.42, -r * 0.62); ctx.lineTo(r * 0.1, -r * 0.78); ctx.lineTo(-r * 0.2, -r * 0.62); ctx.lineTo(-r * 0.52, -r * 0.78); ctx.closePath();
    ctx.fillStyle = col.main; ctx.fill(); ink(ctx, s * 0.035);
    ctx.beginPath(); ctx.moveTo(-r * 0.5, -r * 0.84); ctx.lineTo(-r * 0.2, -r * 0.68); ctx.lineTo(r * 0.1, -r * 0.84); ctx.lineTo(r * 0.4, -r * 0.68); ctx.lineWidth = s * 0.05; ctx.strokeStyle = col.trim; ctx.stroke();
    // head
    ctx.save(); ctx.translate(r * (0.95 + lunge), -r * 0.95); ctx.rotate(p >= 0 && p > 0.35 ? -Math.sin((p - 0.35) / 0.65 * Math.PI) * 0.35 : 0);
    ell(ctx, 0, 0, r * 0.52, r * 0.42); ctx.fillStyle = radial(ctx, 0, 0, r * 0.52, '#c3c8cf', '#5c626a'); ctx.fill(); ink(ctx, s * 0.045);
    // horn
    ctx.beginPath(); ctx.moveTo(r * 0.22, -r * 0.18); ctx.quadraticCurveTo(r * 0.75, -r * 0.25, r * 0.78, -r * 0.85); ctx.quadraticCurveTo(r * 0.55, -r * 0.4, r * 0.4, -r * 0.05); ctx.closePath();
    ctx.fillStyle = radial(ctx, r * 0.55, -r * 0.45, r * 0.4, '#fff8e6', '#c9b48a'); ctx.fill(); ink(ctx, s * 0.035);
    ctx.beginPath(); ctx.moveTo(-r * 0.05, -r * 0.3); ctx.lineTo(r * 0.12, -r * 0.62); ctx.lineTo(r * 0.2, -r * 0.28); ctx.fillStyle = '#e8dcc0'; ctx.fill(); ink(ctx, s * 0.025);
    const glow = 0.7 + Math.sin(t * 4) * 0.3;
    ell(ctx, r * 0.12, -r * 0.05, r * 0.1, r * 0.08); ctx.fillStyle = `rgba(255,${150 + glow * 60},40,1)`; ctx.fill();
    ell(ctx, r * 0.42, r * 0.15, r * 0.06, r * 0.05); ctx.fillStyle = '#2a2320'; ctx.fill();
    ctx.restore();
    // tail
    ctx.beginPath(); ctx.moveTo(-r * 1.1, -r * 0.95); ctx.quadraticCurveTo(-r * 1.45, -r * (1.1 + Math.sin(t * 3) * 0.1), -r * 1.4, -r * 0.7); ctx.lineWidth = s * 0.07; ctx.strokeStyle = '#4c5158'; ctx.stroke();
  };

  DRAW.gearwing = function (ctx, s, col, o, drop, squash) {
    const r = s * 0.5, t = o.t || 0, fx = o.faceX || 1;
    const hover = s * 1.15 + Math.sin(t * 3.5) * s * 0.08;
    shadow(ctx, 0, 0, r * 0.75, r * 0.28, 0.18);
    ctx.translate(0, -hover - drop); ctx.scale(fx, squash);
    const p = atkPhase(o, 0.3);
    if (p >= 0) ctx.translate(-Math.sin(p * Math.PI) * r * 0.15, 0);
    const flap = Math.sin(t * 15);
    for (const side of [-1, 1]) { // wings
      ctx.save(); ctx.translate(side * r * 0.55, -r * 0.2); ctx.scale(side, 1); ctx.rotate(-0.4 + flap * 0.45);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(r * 0.9, -r * 0.65, r * 1.25, -r * 0.1); ctx.quadraticCurveTo(r * 0.85, r * 0.05, r * 1.0, r * 0.3); ctx.quadraticCurveTo(r * 0.5, r * 0.25, 0, r * 0.35); ctx.closePath();
      ctx.fillStyle = radial(ctx, r * 0.6, 0, r * 0.8, '#f2c46d', '#9a5e24'); ctx.fill(); ink(ctx, s * 0.035);
      ctx.beginPath(); ctx.moveTo(r * 0.3, r * 0.05); ctx.lineTo(r * 0.95, -r * 0.12); ctx.moveTo(r * 0.3, r * 0.18); ctx.lineTo(r * 0.85, r * 0.15); ctx.lineWidth = s * 0.02; ctx.strokeStyle = 'rgba(80,40,10,0.6)'; ctx.stroke();
      ctx.restore();
    }
    // body egg
    ell(ctx, 0, 0, r * 0.68, r * 0.8); ctx.fillStyle = radial(ctx, 0, 0, r * 0.8, '#f6c978', '#8d531e'); ctx.fill(); ink(ctx, s * 0.045);
    ell(ctx, 0, r * 0.22, r * 0.4, r * 0.45); ctx.fillStyle = '#f7e3b4'; ctx.fill();
    // chest gear
    ctx.save(); ctx.translate(0, r * 0.25); ctx.rotate(t * 2);
    ctx.beginPath(); for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; ctx.lineTo(Math.cos(a) * r * 0.22, Math.sin(a) * r * 0.22); ctx.lineTo(Math.cos(a + 0.2) * r * 0.16, Math.sin(a + 0.2) * r * 0.16); }
    ctx.closePath(); ctx.fillStyle = '#b07a2c'; ctx.fill(); ell(ctx, 0, 0, r * 0.07, r * 0.07); ctx.fillStyle = '#5b3412'; ctx.fill(); ctx.restore();
    // ear tufts
    for (const side of [-1, 1]) { ctx.beginPath(); ctx.moveTo(side * r * 0.28, -r * 0.65); ctx.lineTo(side * r * 0.55, -r * 1.05); ctx.lineTo(side * r * 0.55, -r * 0.55); ctx.fillStyle = '#9a5e24'; ctx.fill(); ink(ctx, s * 0.03); }
    // eyes: team-colored lens rings
    const blink = Math.sin(t * 0.9) > 0.985 ? 0.15 : 1;
    for (const side of [-1, 1]) {
      ell(ctx, side * r * 0.27, -r * 0.32, r * 0.25, r * 0.25); ctx.fillStyle = col.main; ctx.fill(); ink(ctx, s * 0.035);
      ell(ctx, side * r * 0.27, -r * 0.32, r * 0.17, r * 0.17 * blink); ctx.fillStyle = p >= 0 ? '#fffbe0' : '#e9fbff'; ctx.fill();
      ell(ctx, side * r * 0.27 + r * 0.05, -r * 0.32, r * 0.08, r * 0.08 * blink); ctx.fillStyle = '#122'; ctx.fill();
    }
    ctx.beginPath(); ctx.moveTo(-r * 0.08, -r * 0.18); ctx.lineTo(r * 0.08, -r * 0.18); ctx.lineTo(0, r * 0.0); ctx.closePath(); ctx.fillStyle = '#e8a23a'; ctx.fill(); ink(ctx, s * 0.025);
  };

  DRAW.ironguard = function (ctx, s, col, o, drop, squash) {
    const r = s * 0.46, t = o.t || 0, fx = o.faceX || 1;
    const step = o.moving ? Math.sin(o.walk * 6) : 0;
    const bob = o.moving ? Math.abs(step) * r * 0.12 : Math.sin(t * 2) * r * 0.03;
    shadow(ctx, 0, 0, r * 0.95, r * 0.36);
    ctx.translate(0, -bob - drop); ctx.scale(fx, squash);
    const p = atkPhase(o, 0.4);
    // legs
    for (const side of [-1, 1]) {
      const k = side * step * r * 0.18;
      rrect(ctx, side * r * 0.32 - r * 0.15 + k, -r * 0.5, r * 0.3, r * 0.5, r * 0.08); ctx.fillStyle = '#5d6170'; ctx.fill(); ink(ctx, s * 0.035);
      ell(ctx, side * r * 0.32 + k, -r * 0.02, r * 0.22, r * 0.12); ctx.fillStyle = '#3a3340'; ctx.fill(); ink(ctx, s * 0.03);
    }
    // sword arm (behind body when winding up)
    let ang = 0.5 + Math.sin(t * 2) * 0.04;
    if (p >= 0) ang = p < 0.35 ? 0.5 - p / 0.35 * 2.3 : -1.8 + Math.min(1, (p - 0.35) / 0.18) * 3.4;
    ctx.save(); ctx.translate(r * 0.62, -r * 1.05); ctx.rotate(ang);
    ctx.beginPath(); ctx.moveTo(-r * 0.09, -r * 0.2); ctx.lineTo(-r * 0.09, -r * 1.35); ctx.lineTo(0, -r * 1.55); ctx.lineTo(r * 0.09, -r * 1.35); ctx.lineTo(r * 0.09, -r * 0.2); ctx.closePath();
    ctx.fillStyle = (() => { const g = ctx.createLinearGradient(-r * 0.1, 0, r * 0.1, 0); g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#9aa7b8'); return g; })(); ctx.fill(); ink(ctx, s * 0.03);
    rrect(ctx, -r * 0.28, -r * 0.24, r * 0.56, r * 0.12, r * 0.05); ctx.fillStyle = col.trim; ctx.fill(); ink(ctx, s * 0.025);
    rrect(ctx, -r * 0.07, -r * 0.14, r * 0.14, r * 0.3, r * 0.04); ctx.fillStyle = '#6b3f1f'; ctx.fill();
    if (p >= 0.35 && p < 0.6) { ctx.globalCompositeOperation = 'lighter'; ctx.beginPath(); ctx.arc(0, 0, r * 1.45, -2.2, -0.9); ctx.lineWidth = r * 0.2; ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.stroke(); ctx.globalCompositeOperation = 'source-over'; }
    ctx.restore();
    // body: armour + team tabard
    ctx.beginPath(); ctx.moveTo(-r * 0.62, -r * 0.45); ctx.quadraticCurveTo(-r * 0.78, -r * 1.3, -r * 0.45, -r * 1.55); ctx.lineTo(r * 0.45, -r * 1.55); ctx.quadraticCurveTo(r * 0.78, -r * 1.3, r * 0.62, -r * 0.45); ctx.closePath();
    ctx.fillStyle = radial(ctx, 0, -r * 1.1, r * 0.9, '#e3e8ef', '#6d7686'); ctx.fill(); ink(ctx, s * 0.045);
    ctx.beginPath(); ctx.moveTo(-r * 0.38, -r * 1.42); ctx.lineTo(r * 0.38, -r * 1.42); ctx.lineTo(r * 0.42, -r * 0.42); ctx.lineTo(0, -r * 0.28); ctx.lineTo(-r * 0.42, -r * 0.42); ctx.closePath();
    ctx.fillStyle = radial(ctx, 0, -r, r * 0.8, shade(col.main, 0.2), col.dark); ctx.fill(); ink(ctx, s * 0.035);
    ctx.beginPath(); ctx.moveTo(0, -r * 1.2); ctx.lineTo(r * 0.14, -r * 0.92); ctx.lineTo(0, -r * 0.66); ctx.lineTo(-r * 0.14, -r * 0.92); ctx.closePath(); ctx.fillStyle = col.trim; ctx.fill();
    rrect(ctx, -r * 0.62, -r * 0.62, r * 1.24, r * 0.14, r * 0.05); ctx.fillStyle = '#5a3a20'; ctx.fill(); ink(ctx, s * 0.025);
    // head: round helmet with visor + plume
    const hy = -r * 1.95;
    ctx.beginPath(); ctx.moveTo(-r * 0.05, hy - r * 0.48); ctx.quadraticCurveTo(-r * 0.75 + Math.sin(t * 5) * r * 0.05, hy - r * 0.95, -r * 0.85, hy - r * 0.2); ctx.quadraticCurveTo(-r * 0.45, hy - r * 0.55, -r * 0.05, hy - r * 0.3); ctx.closePath();
    ctx.fillStyle = col.main; ctx.fill(); ink(ctx, s * 0.03);
    ell(ctx, 0, hy, r * 0.55, r * 0.55); ctx.fillStyle = radial(ctx, 0, hy, r * 0.6, '#f4f7fb', '#7b8596'); ctx.fill(); ink(ctx, s * 0.045);
    rrect(ctx, -r * 0.08, hy - r * 0.05, r * 0.56, r * 0.26, r * 0.1); ctx.fillStyle = '#20232c'; ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.85)'; ell(ctx, r * 0.13, hy + r * 0.08, r * 0.06, r * 0.05); ctx.fill(); ell(ctx, r * 0.33, hy + r * 0.08, r * 0.06, r * 0.05); ctx.fill();
    ell(ctx, -r * 0.2, hy - r * 0.25, r * 0.16, r * 0.1, -0.5); ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.fill();
    // shield (front)
    ctx.save(); ctx.translate(-r * 0.55, -r * 0.95 + (p >= 0 ? Math.sin(p * Math.PI) * r * 0.08 : 0));
    ell(ctx, 0, 0, r * 0.46, r * 0.52); ctx.fillStyle = radial(ctx, 0, 0, r * 0.52, '#c58a4a', '#6a3f1c'); ctx.fill(); ink(ctx, s * 0.045);
    ell(ctx, 0, 0, r * 0.36, r * 0.42); ctx.lineWidth = r * 0.08; ctx.strokeStyle = '#b8c0cc'; ctx.stroke();
    ell(ctx, 0, 0, r * 0.14, r * 0.16); ctx.fillStyle = col.main; ctx.fill(); ink(ctx, s * 0.025);
    ctx.restore();
  };

  DRAW.glimmerbats = function (ctx, s, col, o, drop, squash) {
    const r = s * 0.34, t = o.t || 0, fx = o.faceX || 1;
    const hover = s * 1.25 + Math.sin(t * 6) * s * 0.12;
    shadow(ctx, 0, 0, r * 0.6, r * 0.22, 0.16);
    ctx.translate(0, -hover - drop); ctx.scale(fx, squash);
    const p = atkPhase(o, 0.3);
    if (p >= 0) ctx.translate(Math.sin(p * Math.PI) * r * 0.5, Math.sin(p * Math.PI) * r * 0.5);
    const flap = Math.sin(t * 22);
    ctx.globalCompositeOperation = 'lighter';
    ell(ctx, 0, 0, r * 1.5, r * 1.3); ctx.fillStyle = radial(ctx, 0, 0, r * 1.5, hexA(col.light, 0.35), hexA(col.main, 0), 0, 0); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    for (const side of [-1, 1]) {
      ctx.save(); ctx.translate(side * r * 0.35, -r * 0.1); ctx.scale(side, 1); ctx.rotate(-0.25 + flap * 0.6);
      ctx.beginPath(); ctx.moveTo(0, -r * 0.15); ctx.quadraticCurveTo(r * 0.8, -r * 0.9, r * 1.35, -r * 0.35);
      ctx.quadraticCurveTo(r * 1.1, -r * 0.05, r * 1.15, r * 0.2); ctx.quadraticCurveTo(r * 0.85, 0, r * 0.75, r * 0.3); ctx.quadraticCurveTo(r * 0.45, r * 0.05, 0, r * 0.25); ctx.closePath();
      ctx.fillStyle = radial(ctx, r * 0.5, -r * 0.2, r * 1.1, '#7d5bc4', '#2c1c55'); ctx.fill(); ink(ctx, s * 0.03);
      ctx.restore();
    }
    ell(ctx, 0, 0, r * 0.5, r * 0.55); ctx.fillStyle = radial(ctx, 0, 0, r * 0.55, '#9a7ad8', '#3a2670'); ctx.fill(); ink(ctx, s * 0.035);
    for (const side of [-1, 1]) { ctx.beginPath(); ctx.moveTo(side * r * 0.15, -r * 0.42); ctx.lineTo(side * r * 0.38, -r * 0.85); ctx.lineTo(side * r * 0.42, -r * 0.35); ctx.fillStyle = '#4a3388'; ctx.fill(); ink(ctx, s * 0.025); }
    for (const side of [-1, 1]) { ell(ctx, side * r * 0.2, -r * 0.1, r * 0.15, r * 0.17); ctx.fillStyle = col.light; ctx.fill(); ell(ctx, side * r * 0.2 + r * 0.04, -r * 0.08, r * 0.07, r * 0.09); ctx.fillStyle = '#140c22'; ctx.fill(); }
    ctx.beginPath(); ctx.moveTo(-r * 0.12, r * 0.18); ctx.lineTo(-r * 0.07, r * 0.32); ctx.lineTo(-r * 0.02, r * 0.18); ctx.moveTo(r * 0.02, r * 0.18); ctx.lineTo(r * 0.07, r * 0.32); ctx.lineTo(r * 0.12, r * 0.18); ctx.fillStyle = '#fff'; ctx.fill();
    ell(ctx, 0, r * 0.42, r * 0.12, r * 0.08); ctx.fillStyle = col.main; ctx.fill();
  };

  DRAW.thornspire = function (ctx, s, col, o, drop, squash) {
    const r = s * 0.95, t = o.t || 0;
    shadow(ctx, 0, 0, r * 1.0, r * 0.42, 0.3);
    ctx.translate(0, -drop); ctx.scale(1, squash);
    // stone base
    ell(ctx, 0, -r * 0.05, r * 0.85, r * 0.38); ctx.fillStyle = '#6d6a66'; ctx.fill(); ink(ctx, s * 0.04);
    ell(ctx, 0, -r * 0.15, r * 0.78, r * 0.32); ctx.fillStyle = radial(ctx, 0, -r * 0.15, r * 0.8, '#b8b2a8', '#7c766d'); ctx.fill();
    // trunk
    ctx.beginPath(); ctx.moveTo(-r * 0.4, -r * 0.15); ctx.quadraticCurveTo(-r * 0.2, -r * 0.9, -r * 0.22, -r * 1.5); ctx.lineTo(r * 0.22, -r * 1.5); ctx.quadraticCurveTo(r * 0.2, -r * 0.9, r * 0.4, -r * 0.15); ctx.closePath();
    const g = ctx.createLinearGradient(-r * 0.4, 0, r * 0.4, 0); g.addColorStop(0, '#a36c3c'); g.addColorStop(1, '#5a3618');
    ctx.fillStyle = g; ctx.fill(); ink(ctx, s * 0.04);
    // vines spiralling
    ctx.beginPath(); for (let i = 0; i <= 20; i++) { const k = i / 20; ctx.lineTo(Math.sin(k * 9 + 0.5) * r * (0.38 - k * 0.15), -r * 0.15 - k * r * 1.35); }
    ctx.lineWidth = s * 0.06; ctx.strokeStyle = '#3f8a35'; ctx.stroke();
    for (let i = 0; i < 4; i++) { const k = 0.2 + i * 0.2; ell(ctx, Math.sin(k * 9 + 0.5) * r * 0.36, -r * 0.15 - k * r * 1.35, r * 0.1, r * 0.06, 0.6); ctx.fillStyle = '#6cc04a'; ctx.fill(); }
    // team flag
    ctx.beginPath(); ctx.moveTo(-r * 0.5, -r * 0.3); ctx.lineTo(-r * 0.5, -r * 1.15); ctx.lineWidth = s * 0.04; ctx.strokeStyle = '#4b2e14'; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-r * 0.5, -r * 1.15); ctx.quadraticCurveTo(-r * 0.75, -r * (1.05 + Math.sin(t * 5) * 0.05), -r * 0.95, -r * 1.0); ctx.lineTo(-r * 0.5, -r * 0.85); ctx.closePath(); ctx.fillStyle = col.main; ctx.fill(); ink(ctx, s * 0.025);
    // pod head (aims at the target)
    const aim = o.aim != null ? o.aim : -Math.PI / 2;
    const p = atkPhase(o, 0.3);
    const pulse = p >= 0 ? 1 + Math.sin(p * Math.PI) * 0.15 : 1;
    ctx.save(); ctx.translate(0, -r * 1.7);
    for (let i = 0; i < 9; i++) { // thorns
      const a = i / 9 * TAU + t * 0.4;
      ctx.beginPath(); ctx.moveTo(Math.cos(a) * r * 0.4, Math.sin(a) * r * 0.36); ctx.lineTo(Math.cos(a) * r * 0.66 * pulse, Math.sin(a) * r * 0.6 * pulse); ctx.lineTo(Math.cos(a + 0.25) * r * 0.4, Math.sin(a + 0.25) * r * 0.36);
      ctx.fillStyle = '#e8e0c0'; ctx.fill(); ink(ctx, s * 0.02);
    }
    ell(ctx, 0, 0, r * 0.45 * pulse, r * 0.42 * pulse); ctx.fillStyle = radial(ctx, 0, 0, r * 0.45, '#9be070', '#2f6b2a'); ctx.fill(); ink(ctx, s * 0.045);
    const mx = Math.cos(aim) * r * 0.22, my = Math.sin(aim) * r * 0.2;
    ell(ctx, mx, my, r * 0.17, r * 0.15); ctx.fillStyle = '#2a1410'; ctx.fill();
    ell(ctx, mx, my, r * 0.09, r * 0.08); ctx.fillStyle = col.main; ctx.fill();
    ctx.restore();
  };

  // ---------- TOWERS ----------
  function drawTower(ctx, sub, x, y, s, o) {
    const col = TEAM[o.team || 0], t = o.t || 0, king = sub === 'king';
    const w = s * (king ? 3.7 : 2.7), h = s * (king ? 2.3 : 2.0), top = s * (king ? 1.25 : 1.0);
    ctx.save(); ctx.translate(x, y);
    const shake = o.hit != null && o.hit < 0.12 ? (Math.random() - 0.5) * s * 0.06 : 0;
    ctx.translate(shake, 0);
    shadow(ctx, s * 0.25, s * 0.1, w * 0.62, s * 0.75, 0.3);
    // body: front face
    const bx = -w / 2, by = -h + s * 0.2;
    rrect(ctx, bx, by, w, h, s * 0.18);
    const g = ctx.createLinearGradient(bx, 0, bx + w, 0); g.addColorStop(0, '#c9c3b6'); g.addColorStop(0.6, '#a49d90'); g.addColorStop(1, '#7c7569');
    ctx.fillStyle = g; ctx.fill(); ink(ctx, s * 0.06);
    // bricks
    ctx.save(); rrect(ctx, bx, by, w, h, s * 0.18); ctx.clip();
    ctx.strokeStyle = 'rgba(60,45,35,0.28)'; ctx.lineWidth = s * 0.03;
    for (let row = 0; row < 5; row++) {
      const yy = by + top * 0.6 + row * s * 0.38; ctx.beginPath(); ctx.moveTo(bx, yy); ctx.lineTo(bx + w, yy); ctx.stroke();
      for (let c = 0; c < 6; c++) { const xx = bx + (c + (row % 2) * 0.5) * w / 5; ctx.beginPath(); ctx.moveTo(xx, yy); ctx.lineTo(xx, yy + s * 0.38); ctx.stroke(); }
    }
    ctx.restore();
    // team band + banner
    rrect(ctx, bx - s * 0.05, by + h * 0.55, w + s * 0.1, s * 0.28, s * 0.08); ctx.fillStyle = col.dark; ctx.fill(); ink(ctx, s * 0.035);
    ctx.beginPath(); const bw = s * (king ? 0.9 : 0.7);
    ctx.moveTo(-bw / 2, by + s * 0.35); ctx.lineTo(bw / 2, by + s * 0.35); ctx.lineTo(bw / 2, by + h * 0.88); ctx.lineTo(0, by + h * 0.75); ctx.lineTo(-bw / 2, by + h * 0.88); ctx.closePath();
    ctx.fillStyle = radial(ctx, 0, by + h * 0.5, bw, col.light, col.main); ctx.fill(); ink(ctx, s * 0.035);
    drawEmblem(ctx, 0, by + h * 0.47, s * (king ? 0.3 : 0.24), col, king);
    // top platform
    ell(ctx, 0, by, w * 0.56, top * 0.55); ctx.fillStyle = '#ddd7ca'; ctx.fill(); ink(ctx, s * 0.05);
    ell(ctx, 0, by + top * 0.05, w * 0.44, top * 0.38); ctx.fillStyle = '#b5ad9e'; ctx.fill();
    // crenellations
    const n = king ? 9 : 7;
    for (let i = 0; i < n; i++) {
      const a = Math.PI + (i / (n - 1)) * Math.PI;
      const cx = Math.cos(a) * w * 0.5, cy = by + Math.sin(a) * top * 0.48;
      if (Math.sin(a) > -0.2 && i !== 0 && i !== n - 1) continue;
      rrect(ctx, cx - s * 0.17, cy - s * 0.3, s * 0.34, s * 0.36, s * 0.06); ctx.fillStyle = '#d6cfc1'; ctx.fill(); ink(ctx, s * 0.035);
    }
    if (king) drawBeacon(ctx, 0, by - s * 0.25, s, col, t, o);
    else drawWarden(ctx, 0, by - s * 0.05, s, col, t, o);
    for (let i = 0; i < n; i++) {
      const a = (i / (n - 1)) * Math.PI;
      const cx = Math.cos(a) * w * 0.5, cy = by + Math.sin(a) * top * 0.48;
      rrect(ctx, cx - s * 0.18, cy - s * 0.32, s * 0.36, s * 0.4, s * 0.06); ctx.fillStyle = '#e4ddd0'; ctx.fill(); ink(ctx, s * 0.035);
    }
    ctx.restore();
  }
  function drawEmblem(ctx, x, y, r, col, king) {
    ctx.save(); ctx.translate(x, y);
    ctx.beginPath(); ctx.moveTo(0, -r); ctx.lineTo(r * 0.85, -r * 0.5); ctx.lineTo(r * 0.7, r * 0.5); ctx.lineTo(0, r * 1.05); ctx.lineTo(-r * 0.7, r * 0.5); ctx.lineTo(-r * 0.85, -r * 0.5); ctx.closePath();
    ctx.fillStyle = col.trim; ctx.fill(); ink(ctx, r * 0.18);
    ctx.fillStyle = col.dark;
    if (king) { // star
      ctx.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.22 : r * 0.55; ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr + r * 0.05); } ctx.fill();
    } else { ctx.beginPath(); ctx.moveTo(0, -r * 0.5); ctx.lineTo(r * 0.35, r * 0.1); ctx.lineTo(0, r * 0.6); ctx.lineTo(-r * 0.35, r * 0.1); ctx.closePath(); ctx.fill(); }
    ctx.restore();
  }
  function drawWarden(ctx, x, y, s, col, t, o) {
    const r = s * 0.34;
    ctx.save(); ctx.translate(x, y);
    const p = o.atk != null && o.atk < 0.3 ? o.atk / 0.3 : -1;
    const fx = o.faceX || 1;
    ctx.scale(fx, 1);
    // body
    ell(ctx, 0, -r * 0.55, r * 0.62, r * 0.7); ctx.fillStyle = radial(ctx, 0, -r * 0.55, r * 0.7, col.light, col.dark); ctx.fill(); ink(ctx, s * 0.035);
    // crossbow
    ctx.save(); ctx.translate(r * 0.45, -r * 0.6); ctx.rotate(p >= 0 ? -0.3 + p * 0.3 : -0.2);
    ctx.fillStyle = '#7b4a22'; rrect(ctx, -r * 0.1, -r * 0.08, r * 0.9, r * 0.16, r * 0.05); ctx.fill(); ink(ctx, s * 0.025);
    ctx.beginPath(); ctx.moveTo(r * 0.65, -r * 0.5); ctx.quadraticCurveTo(r * 0.85, 0, r * 0.65, r * 0.5); ctx.lineWidth = s * 0.04; ctx.strokeStyle = '#4a2c12'; ctx.stroke();
    ctx.restore();
    // head + helmet
    ell(ctx, 0, -r * 1.35, r * 0.42, r * 0.4); ctx.fillStyle = '#f2c59c'; ctx.fill(); ink(ctx, s * 0.035);
    ctx.beginPath(); ctx.arc(0, -r * 1.42, r * 0.47, Math.PI * 1.02, Math.PI * 1.98); ctx.closePath(); ctx.fillStyle = '#c9ced6'; ctx.fill(); ink(ctx, s * 0.035);
    ctx.beginPath(); ctx.moveTo(-r * 0.05, -r * 1.85); ctx.quadraticCurveTo(-r * 0.6, -r * (2.2 + Math.sin(t * 4) * 0.05), -r * 0.75, -r * 1.75); ctx.quadraticCurveTo(-r * 0.4, -r * 1.78, -r * 0.05, -r * 1.7); ctx.fillStyle = col.main; ctx.fill(); ink(ctx, s * 0.025);
    ell(ctx, r * 0.15, -r * 1.3, r * 0.06, r * 0.08); ctx.fillStyle = '#2a1a10'; ctx.fill();
    ctx.restore();
  }
  function drawBeacon(ctx, x, y, s, col, t, o) {
    ctx.save(); ctx.translate(x, y);
    const active = o.active;
    // pedestal
    ell(ctx, 0, 0, s * 0.55, s * 0.22); ctx.fillStyle = '#8f877a'; ctx.fill(); ink(ctx, s * 0.035);
    rrect(ctx, -s * 0.3, -s * 0.4, s * 0.6, s * 0.4, s * 0.08); ctx.fillStyle = '#a79f91'; ctx.fill(); ink(ctx, s * 0.035);
    // floating crystal
    const fl = Math.sin(t * 2) * s * 0.08 + (active ? 0 : s * 0.05);
    const pulse = o.atk != null && o.atk < 0.3 ? 1 + Math.sin(o.atk / 0.3 * Math.PI) * 0.2 : 1;
    ctx.translate(0, -s * 1.05 - fl);
    if (active) {
      ctx.globalCompositeOperation = 'lighter';
      ell(ctx, 0, 0, s * 0.9 * pulse, s * 0.9 * pulse); ctx.fillStyle = radial(ctx, 0, 0, s * 0.9, hexA(col.light, 0.55), hexA(col.main, 0), 0, 0); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.rotate(Math.sin(t * 0.8) * 0.12);
    const cw = s * 0.42 * pulse, ch = s * 0.72 * pulse;
    ctx.beginPath(); ctx.moveTo(0, -ch); ctx.lineTo(cw, -ch * 0.15); ctx.lineTo(cw * 0.5, ch * 0.7); ctx.lineTo(-cw * 0.5, ch * 0.7); ctx.lineTo(-cw, -ch * 0.15); ctx.closePath();
    ctx.fillStyle = radial(ctx, 0, 0, ch, active ? '#ffffff' : col.light, active ? col.main : shade(col.dark, -0.3)); ctx.fill(); ink(ctx, s * 0.045);
    ctx.beginPath(); ctx.moveTo(0, -ch); ctx.lineTo(cw * 0.15, ch * 0.7); ctx.moveTo(-cw, -ch * 0.15); ctx.lineTo(cw, -ch * 0.15); ctx.lineWidth = s * 0.025; ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.stroke();
    // crown ring
    ctx.rotate(-Math.sin(t * 0.8) * 0.12);
    ell(ctx, 0, ch * 0.15, s * 0.62, s * 0.16); ctx.lineWidth = s * 0.07; ctx.strokeStyle = col.trim; ctx.stroke();
    for (let i = 0; i < 5; i++) { const a = t * 1.2 + i / 5 * TAU; if (Math.sin(a) < 0) continue; ell(ctx, Math.cos(a) * s * 0.62, ch * 0.15 + Math.sin(a) * s * 0.16, s * 0.07, s * 0.07); ctx.fillStyle = '#fff3a8'; ctx.fill(); }
    ctx.restore();
  }
  function hexA(hex, a) { const [r, g, b] = hexToRgb(hex); return `rgba(${r},${g},${b},${a})`; }

  function drawRubble(ctx, x, y, s, big) {
    ctx.save(); ctx.translate(x, y);
    const k = big ? 1.3 : 1;
    shadow(ctx, 0, 0, s * 1.3 * k, s * 0.55 * k, 0.25);
    const rocks = [[-0.7, -0.1, 0.45], [0.5, -0.2, 0.5], [0, -0.45, 0.55], [-0.25, 0.15, 0.35], [0.85, 0.15, 0.3], [-0.95, 0.25, 0.28]];
    for (const [rx, ry, rr] of rocks) {
      ctx.beginPath(); const R = rr * s * k;
      for (let i = 0; i < 6; i++) { const a = i / 6 * TAU + rx; ctx.lineTo(rx * s * k + Math.cos(a) * R, ry * s * k + Math.sin(a) * R * 0.7); }
      ctx.closePath(); ctx.fillStyle = radial(ctx, rx * s * k, ry * s * k, R, '#d8d0c2', '#857d70'); ctx.fill(); ink(ctx, s * 0.04);
    }
    ctx.beginPath(); ctx.moveTo(-s * 0.5 * k, -s * 0.2); ctx.lineTo(s * 0.45 * k, -s * 0.55); ctx.lineWidth = s * 0.12; ctx.strokeStyle = '#7a4c25'; ctx.stroke();
    ctx.restore();
  }

  // ---------- PROJECTILES ----------
  function drawProjectile(ctx, kind, x, y, s, ang, team, t) {
    const col = TEAM[team || 0];
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
    if (kind === 'ember') {
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 5; i++) { ell(ctx, -i * s * 0.14, 0, s * (0.22 - i * 0.035), s * (0.16 - i * 0.025)); ctx.fillStyle = `rgba(255,${140 - i * 20},30,${0.7 - i * 0.12})`; ctx.fill(); }
      ell(ctx, 0, 0, s * 0.1, s * 0.09); ctx.fillStyle = '#fff6c0'; ctx.fill();
    } else if (kind === 'bolt') {
      ctx.globalCompositeOperation = 'lighter';
      ctx.beginPath(); ctx.moveTo(-s * 0.6, 0); for (let i = 1; i <= 5; i++) ctx.lineTo(-s * 0.6 + i * s * 0.14, (i % 2 ? 1 : -1) * s * 0.07 * Math.sin(t * 50 + i));
      ctx.lineWidth = s * 0.12; ctx.strokeStyle = hexA(col.light, 0.5); ctx.stroke(); ctx.lineWidth = s * 0.05; ctx.strokeStyle = '#fffbe0'; ctx.stroke();
    } else if (kind === 'thorn') {
      ctx.beginPath(); ctx.moveTo(s * 0.3, 0); ctx.lineTo(-s * 0.25, -s * 0.07); ctx.lineTo(-s * 0.25, s * 0.07); ctx.closePath(); ctx.fillStyle = '#efe6c4'; ctx.fill(); ink(ctx, s * 0.025);
      ctx.fillStyle = '#4c9a3a'; ctx.fillRect(-s * 0.3, -s * 0.05, s * 0.12, s * 0.1);
    } else if (kind === 'arrow') {
      ctx.beginPath(); ctx.moveTo(-s * 0.4, 0); ctx.lineTo(s * 0.3, 0); ctx.lineWidth = s * 0.05; ctx.strokeStyle = '#6b4220'; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(s * 0.4, 0); ctx.lineTo(s * 0.25, -s * 0.07); ctx.lineTo(s * 0.25, s * 0.07); ctx.closePath(); ctx.fillStyle = '#ccd'; ctx.fill();
      ctx.fillStyle = col.main; ctx.fillRect(-s * 0.42, -s * 0.06, s * 0.12, s * 0.12);
    } else if (kind === 'orb') {
      ctx.globalCompositeOperation = 'lighter';
      ell(ctx, 0, 0, s * 0.35, s * 0.35); ctx.fillStyle = radial(ctx, 0, 0, s * 0.35, hexA(col.light, 0.9), hexA(col.main, 0), 0, 0); ctx.fill();
      ell(ctx, 0, 0, s * 0.12, s * 0.12); ctx.fillStyle = '#fff'; ctx.fill();
    }
    ctx.restore();
  }

  function drawComet(ctx, x, y, s, k, t) { // k: 0 (far, high) → 1 (impact)
    const height = (1 - k) * s * 9, side = (1 - k) * s * 4;
    shadow(ctx, x, y, s * (0.4 + k * 1.4), s * (0.18 + k * 0.6), 0.15 + k * 0.3);
    ctx.save(); ctx.translate(x - side, y - height);
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 9; i++) {
      const tr = i * s * 0.35;
      ell(ctx, -tr * 0.42, -tr * 0.9, s * (0.75 - i * 0.07), s * (0.75 - i * 0.07));
      ctx.fillStyle = `rgba(255,${170 - i * 14},${60 - i * 6},${0.55 - i * 0.055})`; ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.rotate(t * 4);
    ctx.beginPath(); for (let i = 0; i < 7; i++) { const a = i / 7 * TAU, rr = s * (0.5 + (i % 2) * 0.12); ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
    ctx.closePath(); ctx.fillStyle = radial(ctx, 0, 0, s * 0.6, '#fff1b0', '#c2401a'); ctx.fill(); ink(ctx, s * 0.05);
    ctx.restore();
  }

  function drawSpark(ctx, x, y, s, k, t, radius) { // k: 0 → 1 (impact)
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const a = 0.25 + k * 0.6;
    ell(ctx, x, y, radius * s * (0.4 + k * 0.6), radius * s * (0.3 + k * 0.42)); ctx.fillStyle = radial(ctx, x, y, radius * s, `rgba(170,230,255,${a})`, 'rgba(80,140,255,0)', 0, 0); ctx.fill();
    const top = y - s * 14;
    for (let b = 0; b < 2; b++) {
      ctx.beginPath(); ctx.moveTo(x + Math.sin(t * 40 + b) * s, top);
      const n = 9; for (let i = 1; i <= n; i++) { const yy = top + (y - top) * i / n * Math.min(1, k * 1.4); ctx.lineTo(x + (i === n ? 0 : Math.sin(t * 60 + i * 2.3 + b * 7) * s * 0.55), yy); }
      ctx.lineWidth = s * (b ? 0.12 : 0.4); ctx.strokeStyle = b ? '#ffffff' : 'rgba(140,210,255,0.55)'; ctx.lineJoin = 'miter'; ctx.stroke();
    }
    ctx.restore();
  }

  // ---------- CARD PORTRAITS ----------
  const portraitCache = {};
  function cardPortrait(cardId, w, h) {
    const key = cardId + ':' + w + 'x' + h;
    if (portraitCache[key]) return portraitCache[key];
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    const card = SR.Data.CARDS[cardId], rar = SR.Data.RARITY[card.rarity];
    // background scene
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    const scenes = {
      mudlings: ['#9ed36a', '#3f7a33'], flaretwins: ['#ffb36b', '#8a2f2a'], stonehorn: ['#b6c4d4', '#4b5566'],
      gearwing: ['#8fd8ff', '#2b5a8a'], thornspire: ['#c9ef8c', '#2f6a35'], comet: ['#4a2a6a', '#120c2a'],
      ironguard: ['#ffd98a', '#8a5a2a'], glimmerbats: ['#7b6bd6', '#1c1240'], sparkbolt: ['#2a4a8a', '#0b1430'],
    };
    const sc = scenes[cardId] || ['#9bd', '#357'];
    bg.addColorStop(0, sc[0]); bg.addColorStop(1, sc[1]); ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    // light rays
    ctx.save(); ctx.globalAlpha = 0.18; ctx.translate(w * 0.5, h * 0.25);
    for (let i = 0; i < 10; i++) { ctx.rotate(TAU / 10); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(w, -w * 0.18); ctx.lineTo(w, w * 0.18); ctx.closePath(); ctx.fillStyle = '#fff'; ctx.fill(); }
    ctx.restore();
    // ground
    ell(ctx, w * 0.5, h * 0.92, w * 0.7, h * 0.18); ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fill();
    const s = w * (cardId === 'stonehorn' ? 0.36 : cardId === 'thornspire' ? 0.34 : cardId === 'gearwing' ? 0.6 : cardId === 'ironguard' ? 0.62 : cardId === 'glimmerbats' ? 0.62 : 0.85);
    if (cardId === 'comet') {
      // starfield + comet
      for (let i = 0; i < 26; i++) { ctx.fillStyle = `rgba(255,255,255,${0.3 + (i * 37 % 10) / 15})`; ctx.fillRect((i * 53) % w, (i * 97) % (h * 0.7), 1.5, 1.5); }
      ctx.save(); ctx.translate(w * 0.05, h * 0.02);
      drawComet(ctx, w * 0.62, h * 0.9, w * 0.17, 0.62, 0.4); ctx.restore();
      ctx.globalCompositeOperation = 'lighter';
      ell(ctx, w * 0.55, h * 0.9, w * 0.45, h * 0.1); ctx.fillStyle = radial(ctx, w * 0.55, h * 0.9, w * 0.45, 'rgba(255,190,80,0.8)', 'rgba(255,80,20,0)', 0, 0); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    } else if (SPRITES[cardId] && SPRITES[cardId][0]) {
      const im = SPRITES[cardId][0], ph = h * 0.92, pw = ph * im.width / im.height;
      ctx.drawImage(im, (w - pw) / 2, h - ph * 0.97, pw, ph);
    } else if (cardId === 'sparkbolt') {
      for (let i = 0; i < 20; i++) { ctx.fillStyle = `rgba(200,230,255,${0.2 + (i * 37 % 10) / 20})`; ctx.fillRect((i * 53) % w, (i * 97) % (h * 0.6), 1.5, 1.5); }
      drawSpark(ctx, w * 0.5, h * 0.88, w * 0.11, 1, 0.37, 3.2);
    } else if (cardId === 'glimmerbats') {
      drawUnit(ctx, 'glimmerbats', w * 0.28, h * 0.62, s * 0.8, { team: 0, t: 0.1, faceX: 1 });
      drawUnit(ctx, 'glimmerbats', w * 0.74, h * 0.66, s * 0.8, { team: 0, t: 0.9, faceX: -1 });
      drawUnit(ctx, 'glimmerbats', w * 0.5, h * 1.0, s, { team: 0, t: 0.5, faceX: 1 });
    } else if (cardId === 'mudlings') {
      drawUnit(ctx, 'mudlings', w * 0.3, h * 0.66, s * 0.85, { team: 0, t: 0.3, faceX: 1 });
      drawUnit(ctx, 'mudlings', w * 0.72, h * 0.7, s * 0.85, { team: 0, t: 1.2, faceX: -1 });
      drawUnit(ctx, 'mudlings', w * 0.5, h * 0.92, s * 1.05, { team: 0, t: 0.8, faceX: 1, atk: 0.3 });
    } else if (cardId === 'flaretwins') {
      drawUnit(ctx, 'flaretwins', w * 0.32, h * 0.9, s * 0.95, { team: 0, t: 0.2, faceX: 1 });
      drawUnit(ctx, 'flaretwins', w * 0.7, h * 0.92, s * 0.95, { team: 0, t: 0.9, faceX: -1, atk: 0.17 });
    } else if (cardId === 'gearwing') {
      drawUnit(ctx, 'gearwing', w * 0.5, h * 1.2, s, { team: 0, t: 0.5, faceX: 1 });
    } else if (cardId === 'stonehorn') {
      drawUnit(ctx, 'stonehorn', w * 0.45, h * 0.92, s, { team: 0, t: 0.5, faceX: 1 });
    } else {
      drawUnit(ctx, cardId, w * 0.5, h * 0.95, s, { team: 0, t: 0.5, faceX: 1 });
    }
    // vignette
    const v = ctx.createRadialGradient(w / 2, h / 2, w * 0.3, w / 2, h / 2, w * 0.85);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.35)'); ctx.fillStyle = v; ctx.fillRect(0, 0, w, h);
    portraitCache[key] = c;
    return c;
  }

  // ---------- ARENAS ----------
  const ARENAS = [
    {
      id: 'meadow', name: 'Meadow Keep', trophies: 0, sky: ['#7ed4ff', '#c9f0ff'],
      ground: ['#86c95b', '#7dbf53'], path: '#dcc58f', pathEdge: '#bfa56f', river: ['#46b4ea', '#2b8cc9'], riverHi: 'rgba(255,255,255,0.45)',
      bridge: 'wood', border: '#4f8f3a', borderDark: '#2f6324', deco: 'meadow', music: 0,
    },
    {
      id: 'ember', name: 'Ember Canyon', trophies: 300, sky: ['#ff9d5c', '#ffd6a0'],
      ground: ['#c98653', '#c07d4b'], path: '#e8b77d', pathEdge: '#b9834f', river: ['#ff7a1a', '#c9300f'], riverHi: 'rgba(255,240,150,0.6)',
      bridge: 'stone', border: '#7a3e25', borderDark: '#4c2216', deco: 'ember', music: 1,
    },
    {
      id: 'frost', name: 'Frostpeak Citadel', trophies: 700, sky: ['#a9d8ff', '#eef8ff'],
      ground: ['#e9f4fb', '#dfeef8'], path: '#bcd6ea', pathEdge: '#9fbfd8', river: ['#8ad6f7', '#4aa3d9'], riverHi: 'rgba(255,255,255,0.8)',
      bridge: 'stone', border: '#5d86a6', borderDark: '#355a78', deco: 'frost', music: 2,
    },
  ];

  /** Static battlefield (ground, lanes, river bed, bridges, scenery) — drawn once per size. */
  function drawArena(ctx, A, ox, oy, s, W, H, cw, ch) {
    // surroundings
    ctx.fillStyle = A.borderDark; ctx.fillRect(0, 0, cw, ch);
    const rnd = mulberry(7 + A.id.length);
    // stands / scenery strips
    ctx.fillStyle = A.border; ctx.fillRect(ox - s * 0.8, oy - s * 0.8, W * s + s * 1.6, H * s + s * 1.6);
    // field checker
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      ctx.fillStyle = (x + y) % 2 ? A.ground[0] : A.ground[1];
      ctx.fillRect(ox + x * s, oy + y * s, s + 0.5, s + 0.5);
    }
    // subtle noise blades / snow sparkle / cracks
    for (let i = 0; i < W * H * 1.2; i++) {
      const x = ox + rnd() * W * s, y = oy + rnd() * H * s;
      ctx.fillStyle = A.deco === 'frost' ? 'rgba(160,200,230,0.35)' : A.deco === 'ember' ? 'rgba(90,40,20,0.18)' : 'rgba(40,110,30,0.22)';
      ctx.fillRect(x, y, s * 0.06, s * 0.16);
    }
    // lanes
    ctx.fillStyle = A.path;
    const lane = (x0, y0, x1, y1, w) => { ctx.save(); ctx.lineCap = 'round'; ctx.strokeStyle = A.pathEdge; ctx.lineWidth = (w + 0.25) * s; ctx.beginPath(); ctx.moveTo(ox + x0 * s, oy + y0 * s); ctx.lineTo(ox + x1 * s, oy + y1 * s); ctx.stroke(); ctx.strokeStyle = A.path; ctx.lineWidth = w * s; ctx.stroke(); ctx.restore(); };
    for (const bx of [3.5, 14.5]) { lane(bx, 4.5, bx, 27.5, 1.25); }
    lane(3.5, 29, 14.5, 29, 1.1); lane(3.5, 3, 14.5, 3, 1.1);
    // tower pads
    for (const [x, y, r] of [[3.5, 25.5, 1.9], [14.5, 25.5, 1.9], [9, 29, 2.5], [3.5, 6.5, 1.9], [14.5, 6.5, 1.9], [9, 3, 2.5]]) {
      ctx.fillStyle = A.pathEdge; rrect(ctx, ox + (x - r) * s, oy + (y - r) * s, r * 2 * s, r * 2 * s, s * 0.4); ctx.fill();
      ctx.fillStyle = A.path; rrect(ctx, ox + (x - r + 0.15) * s, oy + (y - r + 0.15) * s, (r * 2 - 0.3) * s, (r * 2 - 0.3) * s, s * 0.35); ctx.fill();
    }
    // river bed (animated water is drawn every frame on top)
    const ry = oy + (16 - 1) * s;
    ctx.fillStyle = shade(A.river[1], -0.35); ctx.fillRect(ox - s * 0.8, ry - s * 0.12, W * s + s * 1.6, 2 * s + s * 0.24);
    // scenery around the field
    for (let i = 0; i < 60; i++) {
      const side = i % 4;
      let x, y;
      if (side === 0) { x = ox - s * (0.3 + rnd() * 0.5); y = oy + rnd() * H * s; }
      else if (side === 1) { x = ox + W * s + s * (0.3 + rnd() * 0.5); y = oy + rnd() * H * s; }
      else if (side === 2) { x = ox + rnd() * W * s; y = oy - s * (0.2 + rnd() * 0.5); }
      else { x = ox + rnd() * W * s; y = oy + H * s + s * (0.2 + rnd() * 0.5); }
      if (Math.abs(y - (oy + 16 * s)) < s * 1.3) continue;
      decoration(ctx, A.deco, x, y, s * (0.5 + rnd() * 0.45), rnd);
    }
  }
  function decoration(ctx, kind, x, y, s, rnd) {
    const v = rnd();
    if (kind === 'meadow') {
      if (v < 0.55) { // bush
        ell(ctx, x, y, s * 0.6, s * 0.45); ctx.fillStyle = radial(ctx, x, y, s * 0.6, '#7fd05a', '#2f7a2a'); ctx.fill(); ink(ctx, s * 0.06);
        ell(ctx, x - s * 0.15, y - s * 0.12, s * 0.08, s * 0.08); ctx.fillStyle = v < 0.25 ? '#ff7aa2' : '#fff27a'; ctx.fill();
      } else { // rock
        ell(ctx, x, y, s * 0.45, s * 0.32); ctx.fillStyle = radial(ctx, x, y, s * 0.45, '#d9d6cc', '#8a867c'); ctx.fill(); ink(ctx, s * 0.06);
      }
    } else if (kind === 'ember') {
      if (v < 0.5) { // crystal shard
        ctx.beginPath(); ctx.moveTo(x, y - s * 0.7); ctx.lineTo(x + s * 0.25, y); ctx.lineTo(x - s * 0.25, y); ctx.closePath();
        ctx.fillStyle = radial(ctx, x, y - s * 0.3, s * 0.5, '#ffd08a', '#c2451a'); ctx.fill(); ink(ctx, s * 0.05);
      } else { ell(ctx, x, y, s * 0.5, s * 0.34); ctx.fillStyle = radial(ctx, x, y, s * 0.5, '#9a5a3a', '#4a2416'); ctx.fill(); ink(ctx, s * 0.06); }
    } else {
      if (v < 0.6) { // snowy pine
        for (let i = 0; i < 3; i++) {
          ctx.beginPath(); ctx.moveTo(x, y - s * (0.95 - i * 0.25)); ctx.lineTo(x + s * (0.3 + i * 0.12), y - s * (0.35 - i * 0.22)); ctx.lineTo(x - s * (0.3 + i * 0.12), y - s * (0.35 - i * 0.22)); ctx.closePath();
          ctx.fillStyle = i === 0 ? '#f6fbff' : '#2f6b5a'; ctx.fill(); ink(ctx, s * 0.05);
        }
      } else { ell(ctx, x, y, s * 0.5, s * 0.3); ctx.fillStyle = radial(ctx, x, y, s * 0.5, '#ffffff', '#b9d4e8'); ctx.fill(); ink(ctx, s * 0.05); }
    }
  }
  function drawRiverAndBridges(ctx, A, ox, oy, s, W, t) {
    const y0 = oy + 15 * s, h = 2 * s;
    const g = ctx.createLinearGradient(0, y0, 0, y0 + h); g.addColorStop(0, A.river[0]); g.addColorStop(1, A.river[1]);
    ctx.fillStyle = g; ctx.fillRect(ox - s * 0.8, y0, W * s + s * 1.6, h);
    ctx.save(); ctx.beginPath(); ctx.rect(ox - s * 0.8, y0, W * s + s * 1.6, h); ctx.clip();
    ctx.strokeStyle = A.riverHi; ctx.lineWidth = s * 0.06; ctx.lineCap = 'round';
    for (let i = 0; i < 18; i++) {
      const yy = y0 + ((i * 0.37) % 1) * h * 0.8 + h * 0.1;
      const xx = ox + ((i * 3.7 + t * (A.deco === 'ember' ? 0.3 : 0.8)) % (W + 2)) * s - s;
      ctx.beginPath(); ctx.moveTo(xx, yy); ctx.quadraticCurveTo(xx + s * 0.4, yy - s * 0.08, xx + s * 0.8, yy); ctx.stroke();
    }
    if (A.deco === 'ember') { // lava bubbles
      for (let i = 0; i < 8; i++) { const k = (t * 0.6 + i * 0.13) % 1; ell(ctx, ox + ((i * 5.3) % W) * s, y0 + h * (0.3 + (i % 3) * 0.2), s * 0.12 * Math.sin(k * Math.PI), s * 0.09 * Math.sin(k * Math.PI)); ctx.fillStyle = 'rgba(255,230,120,0.8)'; ctx.fill(); }
    }
    ctx.restore();
    // banks
    ctx.fillStyle = 'rgba(0,0,0,0.15)'; ctx.fillRect(ox - s * 0.8, y0, W * s + s * 1.6, s * 0.12);
    for (const bx of [3.5, 14.5]) {
      const x0 = ox + (bx - 1.1) * s, w = 2.2 * s, top = y0 - s * 0.35, bh = h + s * 0.7;
      ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(x0 + s * 0.15, top + s * 0.15, w, bh);
      if (A.bridge === 'wood') {
        for (let i = 0; i < 7; i++) { rrect(ctx, x0, top + i * bh / 7, w, bh / 7 - s * 0.04, s * 0.06); ctx.fillStyle = i % 2 ? '#b07a45' : '#c38a52'; ctx.fill(); ink(ctx, s * 0.035); }
        ctx.fillStyle = '#7a4c25'; ctx.fillRect(x0 - s * 0.1, top, s * 0.16, bh); ctx.fillRect(x0 + w - s * 0.06, top, s * 0.16, bh);
      } else {
        rrect(ctx, x0, top, w, bh, s * 0.15); ctx.fillStyle = A.deco === 'frost' ? '#c5d6e4' : '#a8877a'; ctx.fill(); ink(ctx, s * 0.045);
        ctx.strokeStyle = 'rgba(0,0,0,0.18)'; ctx.lineWidth = s * 0.03;
        for (let i = 1; i < 6; i++) { ctx.beginPath(); ctx.moveTo(x0, top + i * bh / 6); ctx.lineTo(x0 + w, top + i * bh / 6); ctx.stroke(); }
        ctx.fillStyle = A.deco === 'frost' ? '#e9f3fb' : '#c9a796'; ctx.fillRect(x0 - s * 0.12, top, s * 0.2, bh); ctx.fillRect(x0 + w - s * 0.08, top, s * 0.2, bh);
      }
    }
  }
  function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  /** Small arena preview for menus. */
  function arenaPreview(A, w, h) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    const s = Math.min(w / 20, h / 34) * 1.0;
    const ox = (w - 18 * s) / 2, oy = (h - 32 * s) / 2;
    drawArena(ctx, A, ox, oy, s, 18, 32, w, h);
    drawRiverAndBridges(ctx, A, ox, oy, s, 18, 0);
    for (const [x, y, sub, team] of [[3.5, 6.5, 'princess', 1], [14.5, 6.5, 'princess', 1], [9, 3, 'king', 1], [3.5, 25.5, 'princess', 0], [14.5, 25.5, 'princess', 0], [9, 29, 'king', 0]])
      drawTower(ctx, sub, ox + x * s, oy + y * s + s * 0.9, s, { team, t: 0, active: true });
    return c;
  }

  SR.Art = { TEAM, ARENAS, loadSprites, SPRITES, drawUnit, drawTower, drawRubble, drawProjectile, drawComet, drawSpark, cardPortrait, drawArena, drawRiverAndBridges, arenaPreview, shade, hexA, ell, rrect, ink, radial };
})(typeof self !== 'undefined' ? self : this);
