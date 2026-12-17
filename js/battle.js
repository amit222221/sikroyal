/* SIK ROYAL — the battle screen: runs the simulation, draws it, turns simulation events into
 * VFX / sound / screen feedback, and handles card drag-and-drop deployment. */
(function (root) {
  'use strict';
  const SR = root.SR = root.SR || {};
  const Sim = SR.Sim, Art = SR.Art, Au = SR.Audio;
  const { CARDS } = SR.Data;
  const $ = id => document.getElementById(id);

  const B = {
    s: null, active: false, me: 0, ai: null, opts: null, raf: 0, acc: 0, last: 0, rt: 0,
    parts: [], vis: new Map(), rubble: [], shake: 0, banners: [], drag: null, sel: null,
    allowedTick: Infinity, cmdQueue: [], hashes: [], ended: false, layout: null, arenaCache: null,
  };

  // ---------- lifecycle ----------
  B.start = function (opts) {
    B.opts = opts; B.me = opts.me || 0;
    B.s = opts.state || Sim.createMatch({
      seed: opts.seed || ((Math.random() * 2 ** 31) | 0), decks: opts.me === 1 ? [opts.oppDeck, opts.deck] : [opts.deck, opts.oppDeck],
      levels: opts.me === 1 ? [opts.oppLevels, opts.levels] : [opts.levels, opts.oppLevels],
    });
    B.arena = Art.ARENAS[opts.arena || 0];
    B.ai = opts.mode === 'practice' ? new SR.AI(1 - B.me, opts.oppDeck, opts.difficulty) : null;
    B.allowedTick = opts.mode === 'online' ? 0 : Infinity;
    B.cmdQueue = []; B.hashes = []; B.parts = []; B.vis.clear(); B.rubble = []; B.banners = []; B.drag = null; B.sel = null; B.ended = false; B.shake = 0;
    B.active = true; B.acc = 0; B.last = performance.now(); B.rt = 0; B.lastCount = 4;
    $('b-oppname').textContent = opts.oppName; $('b-opptroph').textContent = opts.oppTrophies;
    $('b-myname').textContent = SR.Save.p.name;
    $('battle').classList.remove('hidden');
    B.buildHand();
    if (B.use3d) SR.R3D.clear();
    B.resize();
    Au.playTheme('battle' + B.arena.music);
    cancelAnimationFrame(B.raf);
    B.raf = requestAnimationFrame(B.frame);
  };
  B.stop = function () {
    B.active = false; cancelAnimationFrame(B.raf);
    $('battle').classList.add('hidden');
    Au.stopTheme();
  };

  // Units are drawn larger than their collision size so they read well on a phone.
  const UNIT_SCALE = { thornspire: 1.25, stonehorn: 1.45, gearwing: 1.55 }, US = id => UNIT_SCALE[id] || 1.75;
  B.US = US;

  // ---------- layout ----------
  B.resize = function () {
    const cv = $('b-canvas'), dpr = Math.min(2, root.devicePixelRatio || 1);
    const W = root.innerWidth, H = root.innerHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    cv.style.width = W + 'px'; cv.style.height = H + 'px';
    const bg = $('b-bg'), c3 = $('b-3d');
    for (const c of [bg, c3]) { c.style.width = W + 'px'; c.style.height = H + 'px'; }
    bg.width = cv.width; bg.height = cv.height;
    // 3D battlefield (falls back to the 2D drawings if WebGL is unavailable)
    if (B.use3d == null && SR.R3D) B.use3d = SR.R3D.init(c3);
    const top = $('b-top').getBoundingClientRect().bottom, tray = $('b-tray').getBoundingClientRect().top;
    const availH = tray - top, availW = W;
    const s = Math.min(availW / 18.6, availH / 32.5) * dpr;
    const ox = (W * dpr - 18 * s) / 2, oy = top * dpr + (availH * dpr - 32 * s) / 2;
    B.layout = { dpr, s, ox, oy, cw: cv.width, ch: cv.height };
    // pre-render the static arena
    const c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height;
    Art.drawArena(c.getContext('2d'), B.arena, ox, oy, s, 18, 32, c.width, c.height);
    B.arenaCache = c;
    if (B.use3d) SR.R3D.resize(cv.width, cv.height, ox, oy, s, dpr);
  };
  // world (tiles) <-> screen (device px); the local player always sees their side at the bottom
  B.wx = x => B.layout.ox + (B.me === 1 ? 18 - x : x) * B.layout.s;
  B.wy = y => B.layout.oy + (B.me === 1 ? 32 - y : y) * B.layout.s;
  B.toWorld = (px, py) => {
    const L = B.layout; let x = (px * L.dpr - L.ox) / L.s, y = (py * L.dpr - L.oy) / L.s;
    if (B.me === 1) { x = 18 - x; y = 32 - y; }
    return [x, y];
  };

  // ---------- main loop ----------
  B.frame = function (now) {
    if (!B.active) return;
    B.raf = requestAnimationFrame(B.frame);
    let dt = (now - B.last) / 1000; B.last = now;
    if (dt > 0.25) dt = B.opts.mode === 'online' ? Math.min(dt, 2) : 0.05;
    B.rt += dt;
    const s = B.s;
    B.acc += dt;
    let steps = 0;
    const maxSteps = B.opts.mode === 'online' ? 120 : 6;
    while (B.acc >= Sim.DT && steps < maxSteps) {
      if (s.tick >= B.allowedTick) { B.acc = Math.min(B.acc, Sim.DT * 2); break; }
      if (B.opts.mode === 'online') B.applyOnline();
      if (B.ai) B.ai.update(s, Sim.DT);
      Sim.step(s);
      if (B.opts.mode === 'online') B.checkHash();
      B.acc -= Sim.DT; steps++;
    }
    if (steps >= maxSteps) B.acc = 0;
    B.handleEvents();
    B.updateParticles(dt);
    B.draw();
    B.updateHud();
  };

  // ---------- online lockstep ----------
  B.pushCommand = function (cmd) { B.cmdQueue.push(cmd); };
  B.setAllowedTick = function (t) { B.allowedTick = Math.max(B.allowedTick, t); };
  B.pushHash = function (tick, hash) { B.hashes.push({ tick, hash }); };
  B.applyOnline = function () {
    const s = B.s;
    for (let i = 0; i < B.cmdQueue.length; i++) {
      const c = B.cmdQueue[i];
      if (c.tick === s.tick) { Sim.play(s, c.p, c.card, c.x, c.y); B.cmdQueue.splice(i--, 1); }
      else if (c.tick < s.tick) B.cmdQueue.splice(i--, 1); // already contained in a snapshot
    }
  };
  B.checkHash = function () {
    const s = B.s;
    while (B.hashes.length && B.hashes[0].tick <= s.tick) {
      const h = B.hashes.shift();
      if (h.tick === s.tick && Sim.hash(s) !== h.hash && B.opts.net) B.opts.net.requestSnapshot();
    }
  };
  B.loadSnapshot = function (str) {
    const st = Sim.deserialize(str);
    B.s = st; B.vis.clear();
  };

  // ---------- events -> feedback ----------
  B.handleEvents = function () {
    const s = B.s, ev = s.events; s.events = [];
    for (const e of ev) {
      switch (e.type) {
        case 'start': B.banner('FIGHT!', '#ffe36b', 1.1); Au.play('beep', true); break;
        case 'deploy': Au.play('deploy'); break;
        case 'landed': {
          B.burst(e.x, e.y, 'dust', e.card === 'stonehorn' ? 16 : 8, e.card === 'stonehorn' ? 1.4 : 0.8);
          B.ring(e.x, e.y, e.card === 'stonehorn' ? 1.6 : 0.9, 'rgba(255,255,255,0.7)');
          Au.play('land', e.card === 'stonehorn' || e.card === 'thornspire');
          if (e.card === 'stonehorn') B.shake = Math.max(B.shake, 0.25);
          break;
        }
        case 'swing': Au.play('swing'); break;
        case 'shoot': Au.play('shoot', e.kind); break;
        case 'hit': {
          const col = e.kind === 'ember' ? '#ffb347' : e.kind === 'bolt' ? '#bff6ff' : e.kind === 'thorn' ? '#c9f59a' : e.kind === 'comet' ? '#ffcf6b' : '#fff3c4';
          B.burst(e.x, e.y, 'spark', e.tower ? 5 : 4, 0.7, col, e.flying ? 1.15 : (e.tower ? 1.4 : 0.5));
          Au.play('hit', e.kind);
          if (e.tower && e.amount > 150) B.shake = Math.max(B.shake, 0.08);
          if (e.id != null) { const v = B.visOf(e.id); v.hitAt = B.rt; }
          break;
        }
        case 'fizzle': B.burst(e.x, e.y, 'spark', 3, 0.4, '#ddd'); break;
        case 'death': {
          const big = e.card === 'stonehorn' || e.card === 'thornspire';
          B.burst(e.x, e.y, 'dust', big ? 18 : 7, big ? 1.5 : 0.7, null, e.flying ? 1.15 : 0);
          B.burst(e.x, e.y, 'spark', big ? 10 : 4, 0.9, Art.TEAM[B.side(e.team)].light, e.flying ? 1.15 : 0.4);
          B.wisp(e.x, e.y, B.side(e.team));
          if (e.card === 'gearwing') B.burst(e.x, e.y, 'gear', 6, 1.2, '#d79a45', 1.15);
          Au.play('death', big);
          break;
        }
        case 'towerDown': {
          B.burst(e.x, e.y, 'debris', 26, 2.4, '#bdb6a8', 1.5);
          B.burst(e.x, e.y, 'dust', 30, 2.6);
          B.ring(e.x, e.y, 3.5, 'rgba(255,240,200,0.9)');
          B.rubble.push({ x: e.x, y: e.y, big: e.sub === 'king' });
          B.shake = 0.6; Au.play('towerDown'); B.vibrate(80);
          break;
        }
        case 'crown': {
          const mine = B.side(e.team) === 0;
          B.banner(mine ? 'CROWN!' : 'Tower lost', mine ? '#ffd54a' : '#ff7a7a', 1.2);
          Au.play('crown');
          const el = $(mine ? 'b-crown-me' : 'b-crown-opp'); el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
          break;
        }
        case 'kingAwake': B.burst(e.x, e.y - 0.5, 'spark', 14, 1.5, Art.TEAM[B.side(e.team)].light, 2.5); break;
        case 'spellCast': if (e.card === 'comet') Au.play('cometFall'); else Au.play('shoot', 'bolt'); break;
        case 'spellImpact': {
          if (e.card === 'sparkbolt') {
            B.burst(e.x, e.y, 'spark', 26, e.radius, '#bfe8ff', 0.3);
            B.ring(e.x, e.y, e.radius, 'rgba(170,225,255,0.95)');
            B.shake = Math.max(B.shake, 0.18); Au.play('hit', 'bolt'); B.vibrate(25);
            break;
          }
          B.burst(e.x, e.y, 'fire', 34, e.radius, null, 0.2);
          B.burst(e.x, e.y, 'debris', 12, e.radius * 0.8, '#7a5a3a', 0.3);
          B.ring(e.x, e.y, e.radius, 'rgba(255,200,90,0.95)');
          B.scorch(e.x, e.y, e.radius);
          B.shake = Math.max(B.shake, 0.45); Au.play('cometImpact'); B.vibrate(50);
          break;
        }
        case 'double': B.banner('2× ENERGY', '#ff8af0', 1.6); Au.play('alert'); break;
        case 'overtime': B.banner('OVERTIME', '#ff9b3d', 1.8); Au.play('alert'); Au.playTheme('battle' + B.arena.music, true); break;
        case 'end': B.onEnd(e); break;
      }
    }
  };
  B.side = team => (team === B.me ? 0 : 1); // 0 = drawn as ally (blue)
  B.visOf = id => { let v = B.vis.get(id); if (!v) { v = { hitAt: -9, landAt: -9, aim: -Math.PI / 2 }; B.vis.set(id, v); } return v; };
  B.vibrate = ms => { if (SR.Save.p.settings.vibrate && SR.Native) SR.Native.vibrate(ms); };

  // ---------- particles ----------
  B.burst = function (x, y, kind, n, spread, color, z0) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = (0.4 + Math.random()) * spread;
      const p = { kind, x, y, z: (z0 || 0) + (kind === 'dust' ? 0.1 : 0.3), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.7, vz: 0, life: 0, max: 0.5, color, size: 0.18, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 10 };
      if (kind === 'dust') { p.vz = 0.4 + Math.random() * 0.6; p.max = 0.55 + Math.random() * 0.4; p.size = 0.25 + Math.random() * 0.3 * spread; p.vx *= 0.8; p.vy *= 0.8; }
      if (kind === 'spark') { p.vz = 2 + Math.random() * 3; p.max = 0.3 + Math.random() * 0.25; p.size = 0.07 + Math.random() * 0.06; p.vx *= 2.2; p.vy *= 2.2; }
      if (kind === 'debris' || kind === 'gear') { p.vz = 4 + Math.random() * 5; p.max = 0.9 + Math.random() * 0.5; p.size = 0.12 + Math.random() * 0.18; p.vx *= 1.6; p.vy *= 1.6; }
      if (kind === 'fire') { p.vz = 1 + Math.random() * 3; p.max = 0.5 + Math.random() * 0.5; p.size = 0.3 + Math.random() * 0.4; p.vx *= 1.8; p.vy *= 1.8; }
      B.parts.push(p);
    }
  };
  B.ring = function (x, y, r, color) { B.parts.push({ kind: 'ring', x, y, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 0.45, r, color }); };
  B.wisp = function (x, y, side) { B.parts.push({ kind: 'wisp', x, y, z: 0.6, vx: 0, vy: 0, vz: 1.4, life: 0, max: 0.9, color: Art.TEAM[side].light }); };
  B.scorch = function (x, y, r) { B.parts.push({ kind: 'scorch', x, y, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 5, r }); };
  B.updateParticles = function (dt) {
    for (const p of B.parts) {
      p.life += dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.kind === 'debris' || p.kind === 'gear' || p.kind === 'spark') { p.vz -= 18 * dt; if (p.z < 0) { p.z = 0; p.vz *= -0.35; p.vx *= 0.6; p.vy *= 0.6; } }
      if (p.kind === 'dust' || p.kind === 'fire') { p.vx *= 0.92; p.vy *= 0.92; p.vz *= 0.95; }
      p.rot += (p.vr || 0) * dt;
    }
    B.parts = B.parts.filter(p => p.life < p.max);
    B.shake = Math.max(0, B.shake - dt * 1.6);
    for (const b of B.banners) b.t += dt;
    B.banners = B.banners.filter(b => b.t < b.dur);
  };
  B.banner = function (text, color, dur) { B.banners.push({ text, color, dur, t: 0 }); };

  // ---------- drawing ----------
  B.draw = function () {
    const L = B.layout, cv = $('b-canvas'), ctx = cv.getContext('2d'), s = B.s, S = L.s, t = B.rt;
    const R3 = B.use3d ? SR.R3D : null;
    let shX = 0, shY = 0;
    if (B.shake > 0) { const k = B.shake * S * 0.35; shX = (Math.random() - 0.5) * k; shY = (Math.random() - 0.5) * k; }
    // ground layer (arena, river, scorch marks, rubble, deploy zone)
    const g = R3 ? $('b-bg').getContext('2d') : ctx;
    g.setTransform(1, 0, 0, 1, shX, shY);
    g.drawImage(B.arenaCache, 0, 0);
    Art.drawRiverAndBridges(g, B.arena, L.ox, L.oy, S, 18, t);
    for (const p of B.parts) if (p.kind === 'scorch') {
      const a = 0.35 * (1 - p.life / p.max);
      g.fillStyle = `rgba(40,20,10,${a})`; Art.ell(g, B.wx(p.x), B.wy(p.y), p.r * S * 0.8, p.r * S * 0.55); g.fill();
    }
    if (B.drag && B.drag.over) B.drawDeployZone(g);
    if (R3) {
      for (const r of B.rubble) Art.drawRubble(g, B.wx(r.x), B.wy(r.y) + S * 0.6, S, r.big);
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height); ctx.translate(shX, shY);
      B.render3d(R3, s, t, S, shX, shY);
    }

    // collect drawables sorted by screen y
    const items = [];
    for (const r of B.rubble) items.push({ y: B.wy(r.y), f: () => Art.drawRubble(ctx, B.wx(r.x), B.wy(r.y) + S * 0.6, S, r.big) });
    const byId = new Map(); for (const e of s.entities) byId.set(e.id, e);
    for (const e of s.entities) {
      const sx = B.wx(e.x), sy = B.wy(e.y), side = B.side(e.team), v = B.visOf(e.id);
      if (e.kind === 'tower') {
        const o = { team: side, t, active: e.active, atk: s.time - e.atkT, hit: B.rt - v.hitAt, faceX: 1 };
        const tg = e.target != null ? byId.get(e.target) : null; if (tg) o.faceX = B.wx(tg.x) >= sx ? 1 : -1;
        items.push({ y: sy + S * 0.9, f: () => Art.drawTower(ctx, e.sub, sx, sy + S * 0.9, S, o) });
        continue;
      }
      const o = { team: side, t: t + e.id * 0.37, walk: e.walk, moving: e.moving, atk: s.time - e.atkT, hit: B.rt - v.hitAt, faceX: (e.faceX || 1) * (B.me === 1 ? -1 : 1), deploy: e.deploy > 0 ? e.deploy / (CARDS[e.card].deployTime || 1) : 0, sinceLand: s.time - (e.spawnT + (CARDS[e.card].deployTime || 1)) };
      if (e.card === 'thornspire') {
        const tg = e.target != null ? byId.get(e.target) : null;
        if (tg) { const want = Math.atan2(B.wy(tg.y) - sy, B.wx(tg.x) - sx); v.aim += Math.atan2(Math.sin(want - v.aim), Math.cos(want - v.aim)) * 0.2; }
        o.aim = v.aim;
      }
      items.push({ y: sy + (e.flying ? S * 3 : 0), f: () => Art.drawUnit(ctx, e.card, sx, sy, S * US(e.card), o), bar: e });
    }
    items.sort((a, b) => a.y - b.y);
    if (!R3) for (const it of items) it.f();

    // projectiles
    for (const p of s.projectiles) {
      const sx = B.wx(p.x), sy = B.wy(p.y);
      const total = Math.hypot(p.tx - p.sx, p.ty - p.sy) || 1, done = Math.min(1, Math.hypot(p.x - p.sx, p.y - p.sy) / total);
      const arc = (p.kind === 'arrow' || p.kind === 'thorn' ? Math.sin(done * Math.PI) * total * 0.12 : 0) + p.h * (1 - done) + 0.5 * done;
      const ang = Math.atan2(B.wy(p.ty) - sy, B.wx(p.tx) - sx);
      Art.drawProjectile(ctx, p.kind, sx, sy - arc * S, S, ang, B.side(p.team), t);
    }
    // spells in flight
    for (const sp of s.spells) {
      const k = 1 - sp.t / sp.total;
      if (B.side(sp.team) === 1) { ctx.fillStyle = 'rgba(255,60,60,0.18)'; Art.ell(ctx, B.wx(sp.x), B.wy(sp.y), CARDS[sp.card].splash * S, CARDS[sp.card].splash * S * 0.7); ctx.fill(); }
      if (sp.card === 'sparkbolt') Art.drawSpark(ctx, B.wx(sp.x), B.wy(sp.y), S, k, t, CARDS[sp.card].splash);
      else Art.drawComet(ctx, B.wx(sp.x), B.wy(sp.y), S, k, t);
    }
    B.drawParticles(ctx, S);
    // health bars on top
    for (const it of items) if (it.bar) B.drawBar(ctx, it.bar, S);
    for (const e of s.entities) if (e.kind === 'tower') B.drawTowerBar(ctx, e, S);
    if (B.drag && B.drag.over && (!R3 || CARDS[B.drag.card].type === 'spell')) B.drawPreview(ctx, S);
    B.drawBanners(ctx, L);
  };

  B.render3d = function (R3, s, t, S, shX, shY) {
    const byId = new Map(); for (const e of s.entities) byId.set(e.id, e);
    const info = {
      side: team => B.side(team),
      byId: id => byId.get(id),
      anim: e => {
        const v = B.visOf(e.id);
        if (e.kind === 'tower') return { t, atk: s.time - e.atkT, hit: B.rt - v.hitAt, active: e.active, deploy: 0, sinceLand: 9 };
        const dt = CARDS[e.card].deployTime || 1;
        return { t: t + e.id * 0.37, walk: e.walk, moving: e.moving, atk: s.time - e.atkT, hit: B.rt - v.hitAt,
          deploy: e.deploy > 0 ? e.deploy / dt : 0, sinceLand: s.time - (e.spawnT + dt),
          lifeK: e.kind === 'building' ? Math.max(0, e.life / CARDS[e.card].lifetime) : null };
      },
      ghost: null,
    };
    const d = B.drag;
    if (d && d.over && CARDS[d.card].type !== 'spell') {
      const c = CARDS[d.card];
      info.ghost = { card: d.card, x: d.x, y: d.y, valid: d.valid, offs: [[0, 0]] };
    }
    // world shake: device px -> tiles
    R3.render(s, B.me, t, info, (shX || shY) ? [-shX / S, shY / S * 1.3] : null);
  };

  B.drawParticles = function (ctx, S) {
    for (const p of B.parts) {
      const k = p.life / p.max, sx = B.wx(p.x), sy = B.wy(p.y) - p.z * S;
      if (p.kind === 'dust') { ctx.fillStyle = `rgba(245,240,225,${0.55 * (1 - k)})`; Art.ell(ctx, sx, sy, p.size * S * (1 + k), p.size * S * (1 + k) * 0.8); ctx.fill(); }
      else if (p.kind === 'spark') { ctx.fillStyle = p.color || '#fff6c0'; ctx.globalAlpha = 1 - k; Art.ell(ctx, sx, sy, p.size * S, p.size * S); ctx.fill(); ctx.globalAlpha = 1; }
      else if (p.kind === 'debris' || p.kind === 'gear') { ctx.save(); ctx.translate(sx, sy); ctx.rotate(p.rot); ctx.globalAlpha = Math.min(1, (1 - k) * 2); ctx.fillStyle = p.color; ctx.fillRect(-p.size * S / 2, -p.size * S / 2, p.size * S, p.size * S * 0.7); ctx.strokeStyle = 'rgba(40,25,15,0.8)'; ctx.lineWidth = S * 0.02; ctx.strokeRect(-p.size * S / 2, -p.size * S / 2, p.size * S, p.size * S * 0.7); ctx.restore(); }
      else if (p.kind === 'fire') { ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = `rgba(255,${Math.round(200 - k * 150)},${Math.round(80 - k * 70)},${0.7 * (1 - k)})`; Art.ell(ctx, sx, sy, p.size * S * (1 - k * 0.5), p.size * S * (1 - k * 0.5)); ctx.fill(); ctx.globalCompositeOperation = 'source-over'; }
      else if (p.kind === 'ring') { ctx.strokeStyle = p.color; ctx.globalAlpha = 1 - k; ctx.lineWidth = S * 0.18 * (1 - k); Art.ell(ctx, sx, sy, p.r * S * (0.3 + k * 0.9), p.r * S * (0.3 + k * 0.9) * 0.7); ctx.stroke(); ctx.globalAlpha = 1; }
      else if (p.kind === 'wisp') { ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = Art.hexA(p.color, 0.6 * (1 - k)); Art.ell(ctx, sx + Math.sin(p.life * 12) * S * 0.1, sy, S * 0.2, S * 0.28); ctx.fill(); ctx.globalCompositeOperation = 'source-over'; }
    }
  };

  B.drawBar = function (ctx, e, S) {
    if (e.deploy > 0) return;
    const side = B.side(e.team), c = CARDS[e.card];
    const damaged = e.hp < e.maxHp - 0.5;
    if (!damaged && e.kind !== 'building') return;
    const sx = B.wx(e.x), h = { mudlings: 1.0, flaretwins: 1.35, stonehorn: 2.1, gearwing: 2.5, thornspire: 2.75, ironguard: 1.5, glimmerbats: 1.9 }[e.card] || 1.4;
    const top3 = B.use3d && SR.R3D.topOf(e.card);
    const sy = B.wy(e.y) - (top3 ? top3 + 0.35 : h * US(e.card)) * S;
    const w = S * Math.max(0.8, Math.min(1.6, c.radius * 2)), bh = S * 0.16;
    ctx.fillStyle = 'rgba(20,15,25,0.85)'; Art.rrect(ctx, sx - w / 2 - 2, sy - 2, w + 4, bh + 4, 4); ctx.fill();
    ctx.fillStyle = side === 0 ? '#5fb0ff' : '#ff5b6b'; Art.rrect(ctx, sx - w / 2, sy, Math.max(0, w * e.hp / e.maxHp), bh, 3); ctx.fill();
    if (e.kind === 'building') { ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(sx - w / 2, sy, w * Math.max(0, e.life / CARDS[e.card].lifetime), bh * 0.35); }
    // level pip
    ctx.fillStyle = side === 0 ? '#1c4fb5' : '#b01f33'; Art.rrect(ctx, sx - w / 2 - S * 0.36, sy - S * 0.08, S * 0.32, S * 0.32, 4); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = `800 ${Math.round(S * 0.24)}px Baloo, system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(e.level, sx - w / 2 - S * 0.2, sy + S * 0.08);
  };
  B.drawTowerBar = function (ctx, e, S) {
    const side = B.side(e.team), king = e.sub === 'king';
    const sx = B.wx(e.x), sy = B.wy(e.y) + (side === 0 ? S * 1.55 : -S * (king ? 3.3 : 2.75));
    const w = S * (king ? 2.6 : 2.1), bh = S * 0.3;
    ctx.fillStyle = 'rgba(20,15,25,0.85)'; Art.rrect(ctx, sx - w / 2 - 3, sy - 3, w + 6, bh + 6, 6); ctx.fill();
    const g = ctx.createLinearGradient(0, sy, 0, sy + bh);
    g.addColorStop(0, side === 0 ? '#8cc8ff' : '#ff9aa4'); g.addColorStop(1, side === 0 ? '#2f7de0' : '#d8283f');
    ctx.fillStyle = g; Art.rrect(ctx, sx - w / 2, sy, Math.max(0, w * e.hp / e.maxHp), bh, 5); ctx.fill();
    ctx.font = `800 ${Math.round(S * 0.3)}px Baloo, system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = S * 0.08; ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.strokeText(Math.ceil(e.hp), sx, sy + bh / 2 + 1);
    ctx.fillStyle = '#fff'; ctx.fillText(Math.ceil(e.hp), sx, sy + bh / 2 + 1);
    // level shield
    ctx.fillStyle = side === 0 ? '#1c4fb5' : '#b01f33'; Art.rrect(ctx, sx - w / 2 - S * 0.55, sy - S * 0.1, S * 0.48, S * 0.5, 6); ctx.fill();
    ctx.strokeStyle = '#ffd54a'; ctx.lineWidth = S * 0.04; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = `800 ${Math.round(S * 0.28)}px Baloo, system-ui`; ctx.fillText(e.level, sx - w / 2 - S * 0.31, sy + S * 0.15);
    if (king && !e.active) { ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.font = `800 ${Math.round(S * 0.35)}px Baloo, system-ui`; ctx.fillText('z z', sx + S * 0.9, B.wy(e.y) - S * 2.2 + Math.sin(B.rt * 2) * S * 0.1); }
  };

  B.drawDeployZone = function (ctx) {
    const L = B.layout, S = L.s, c = CARDS[B.drag.card];
    if (c.type === 'spell') return;
    // shade every tile the player may NOT deploy on
    // The forbidden area only changes when a tower falls, so it is computed once per drag.
    const d = B.drag;
    if (!d.zone) {
      d.zone = [];
      for (let ty = 0; ty < 32; ty++) for (let tx = 0; tx < 18; tx++)
        if (Sim.placementError(B.s, B.me, 'mudlings', tx + 0.5, ty + 0.5) === 'You can only deploy on your side') d.zone.push(tx, ty);
    }
    ctx.fillStyle = 'rgba(255,40,40,0.16)'; ctx.beginPath();
    for (let i = 0; i < d.zone.length; i += 2) ctx.rect(B.wx(d.zone[i] + (B.me === 1 ? 1 : 0)), B.wy(d.zone[i + 1] + (B.me === 1 ? 1 : 0)), S + 0.5, S + 0.5);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.setLineDash([S * 0.3, S * 0.2]); ctx.lineWidth = S * 0.06;
    const yLine = B.wy(B.me === 0 ? 17 : 15); ctx.beginPath(); ctx.moveTo(L.ox, yLine); ctx.lineTo(L.ox + 18 * S, yLine); ctx.stroke(); ctx.setLineDash([]);
  };
  B.drawPreview = function (ctx, S) {
    const d = B.drag, c = CARDS[d.card], sx = B.wx(d.x), sy = B.wy(d.y);
    const ok = d.valid;
    if (c.type === 'spell') {
      ctx.fillStyle = ok ? 'rgba(255,210,120,0.25)' : 'rgba(255,60,60,0.25)'; ctx.strokeStyle = ok ? 'rgba(255,240,200,0.95)' : 'rgba(255,90,90,0.9)'; ctx.lineWidth = S * 0.08;
      Art.ell(ctx, sx, sy, c.splash * S, c.splash * S); ctx.fill(); ctx.stroke();
      return;
    }
    if (c.type === 'building') { ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = S * 0.05; ctx.setLineDash([S * 0.2, S * 0.15]); Art.ell(ctx, sx, sy, c.range * S, c.range * S); ctx.stroke(); ctx.setLineDash([]); }
    ctx.fillStyle = ok ? 'rgba(255,255,255,0.28)' : 'rgba(255,60,60,0.3)'; Art.ell(ctx, sx, sy, S * Math.max(0.7, c.radius * 1.6), S * Math.max(0.5, c.radius * 1.1)); ctx.fill();
    const offs = c.count === 2 ? [[-0.55, 0], [0.55, 0]] : c.count === 3 ? [[0, -0.5], [-0.55, 0.4], [0.55, 0.4]] : c.count === 4 ? [[-0.5, -0.45], [0.5, -0.45], [-0.5, 0.45], [0.5, 0.45]] : [[0, 0]];
    for (const [ox, oy] of offs) Art.drawUnit(ctx, d.card, sx + ox * S, sy + oy * S, S * US(d.card), { team: 0, t: B.rt, alpha: ok ? 0.6 : 0.3, faceX: 1 });
  };
  B.drawBanners = function (ctx, L) {
    const s = B.s, cx = L.cw / 2, cy = L.oy + 16 * L.s;
    let text = null, color = '#fff', k = 0;
    if (s.phase === 'countdown') {
      const n = Math.ceil(s.countdown);
      if (n !== B.lastCount && n > 0) { B.lastCount = n; Au.play('beep'); }
      text = String(n); color = '#ffffff'; k = 1 - (s.countdown % 1);
    } else if (B.banners.length) { const b = B.banners[B.banners.length - 1]; text = b.text; color = b.color; k = b.t / b.dur; }
    if (!text) return;
    const pop = k < 0.15 ? 0.6 + k / 0.15 * 0.5 : k < 0.25 ? 1.1 - (k - 0.15) : 1;
    const alpha = k > 0.8 ? (1 - k) / 0.2 : 1;
    ctx.save(); ctx.translate(cx, cy); ctx.scale(pop, pop); ctx.globalAlpha = alpha;
    const fs = Math.round(L.s * (text.length <= 2 ? 3.2 : 1.6));
    ctx.font = `900 ${fs}px Baloo, system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = fs * 0.16; ctx.strokeStyle = 'rgba(30,15,40,0.9)'; ctx.lineJoin = 'round'; ctx.strokeText(text, 0, 0);
    const g = ctx.createLinearGradient(0, -fs / 2, 0, fs / 2); g.addColorStop(0, '#fff'); g.addColorStop(0.5, color); g.addColorStop(1, Art.shade(color.length === 7 ? color : '#ffffff', -0.3));
    ctx.fillStyle = g; ctx.fillText(text, 0, 0);
    ctx.restore();
  };

  // ---------- HUD ----------
  B.buildHand = function () {
    const hand = $('b-hand'); hand.innerHTML = '';
    for (let i = 0; i < 4; i++) {
      const el = document.createElement('div'); el.className = 'bcard'; el.dataset.slot = i;
      el.innerHTML = '<canvas width="140" height="168"></canvas><div class="bc-cost"></div><div class="bc-fill"></div>';
      hand.appendChild(el);
      el.addEventListener('pointerdown', B.onCardDown);
    }
    B.handIds = [null, null, null, null];
  };
  B.updateHud = function () {
    const s = B.s, me = B.me, pl = s.players[me];
    const cards = document.querySelectorAll('#b-hand .bcard');
    pl.hand.forEach((id, i) => {
      const el = cards[i];
      if (B.handIds[i] !== id) {
        B.handIds[i] = id;
        const cv = el.querySelector('canvas'), cx = cv.getContext('2d');
        cx.clearRect(0, 0, cv.width, cv.height); cx.drawImage(Art.cardPortrait(id, 140, 168), 0, 0);
        el.querySelector('.bc-cost').textContent = CARDS[id].cost;
        el.dataset.rarity = CARDS[id].rarity;
        el.classList.remove('dealt'); void el.offsetWidth; el.classList.add('dealt');
      }
      const c = CARDS[id], afford = s.elixir[me] >= c.cost;
      el.classList.toggle('poor', !afford);
      el.querySelector('.bc-fill').style.height = afford ? '0%' : (100 - s.elixir[me] / c.cost * 100) + '%';
      el.classList.toggle('sel', B.sel === i);
    });
    const nx = pl.queue[0];
    if (B.nextId !== nx) { B.nextId = nx; const cv = $('b-next-cv'), cx = cv.getContext('2d'); cx.clearRect(0, 0, cv.width, cv.height); cx.drawImage(Art.cardPortrait(nx, 70, 84), 0, 0); $('b-next-cost').textContent = CARDS[nx].cost; }
    const el = s.elixir[me];
    $('b-elixir-fill').style.width = (el / 10 * 100) + '%';
    $('b-elixir-num').textContent = Math.floor(el);
    $('b-elixir').classList.toggle('x2', s.elixirMul > 1);
    let secs, ot = s.phase === 'overtime';
    if (s.phase === 'countdown') secs = s.remaining; else secs = ot ? s.overtimeLeft : s.remaining;
    secs = Math.ceil(secs);
    $('b-timer-val').textContent = Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0');
    $('b-timer-lbl').textContent = ot ? 'Overtime' : 'Time left';
    $('b-timer').classList.toggle('ot', ot);
    $('b-timer').classList.toggle('low', !ot && s.phase === 'battle' && s.remaining <= 10);
    $('b-crown-me').textContent = s.crowns[me];
    $('b-crown-opp').textContent = s.crowns[1 - me];
  };

  // ---------- input ----------
  B.onCardDown = function (ev) {
    if (!B.active || B.ended) return;
    const slot = +ev.currentTarget.dataset.slot;
    const id = B.s.players[B.me].hand[slot];
    Au.init();
    B.sel = slot; Au.play('select');
    B.drag = { slot, card: id, over: false, x: 0, y: 0, valid: false, sx: ev.clientX, sy: ev.clientY, moved: false,
      trayTop: $('b-tray').getBoundingClientRect().top, touch: ev.pointerType === 'touch' };
    ev.currentTarget.releasePointerCapture && ev.currentTarget.releasePointerCapture(ev.pointerId);
    ev.preventDefault();
    const g = $('b-ghost'); g.querySelector('canvas').getContext('2d').drawImage(Art.cardPortrait(id, 140, 168), 0, 0);
    B.moveGhost(ev.clientX, ev.clientY);
  };
  B.pointerMove = function (ev) {
    const d = B.drag; if (!d) return;
    if (Math.hypot(ev.clientX - d.sx, ev.clientY - d.sy) > 8) d.moved = true;
    d.over = ev.clientY < d.trayTop - 4;
    if (d.over) B.updateDragPos(ev.clientX, ev.clientY - (d.touch ? 30 : 0));
    B.moveGhost(ev.clientX, ev.clientY);
  };
  B.updateDragPos = function (px, py) {
    const d = B.drag, c = CARDS[d.card];
    let [x, y] = B.toWorld(px, py);
    x = Math.max(0.5, Math.min(17.5, x)); y = Math.max(0.5, Math.min(31.5, y));
    if (c.type !== 'spell') {
      // Snap to the closest legal row instead of refusing outright (like dragging onto the river).
      if (Sim.placementError(B.s, B.me, d.card, x, y) === 'You can only deploy on your side') y = B.me === 0 ? Math.max(y, 17.25) : Math.min(y, 14.75);
      x = Math.round(x * 2) / 2; y = Math.round(y * 2) / 2;
    }
    d.x = x; d.y = y;
    d.valid = !Sim.placementError(B.s, B.me, d.card, x, y);
  };
  // The card follows the finger over the tray; over the arena it turns into the unit preview.
  B.moveGhost = function (x, y) {
    const d = B.drag, g = $('b-ghost');
    if (!d || !d.moved || d.over) { g.classList.remove('on'); return; }
    g.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -70%)`; g.classList.add('on');
  };
  B.pointerUp = function (ev) {
    const d = B.drag; if (!d) return;
    B.drag = null; $('b-ghost').classList.remove('on');
    if (!d.over) { if (d.moved) B.sel = null; return; } // tap on card keeps it selected for tap-to-place
    B.tryPlay(d.card, d.x, d.y, d.valid);
    B.sel = null;
  };
  B.fieldTap = function (ev) {
    if (B.drag || B.sel == null || B.ended) return;
    const id = B.s.players[B.me].hand[B.sel];
    B.drag = { slot: B.sel, card: id };
    B.updateDragPos(ev.clientX, ev.clientY);
    const d = B.drag; B.drag = null;
    B.tryPlay(id, d.x, d.y, d.valid);
    B.sel = null;
  };
  B.tryPlay = function (card, x, y, valid) {
    const s = B.s;
    if (!valid) { Au.play('error'); B.toast('Can\'t deploy there'); return; }
    if (s.elixir[B.me] < CARDS[card].cost) { Au.play('error'); B.toast('Not enough energy'); return; }
    if (B.opts.mode === 'online') { B.opts.net.sendPlay(card, x, y); return; }
    const r = Sim.play(s, B.me, card, x, y);
    if (!r.ok) { Au.play('error'); B.toast(r.reason); }
  };
  B.toast = function (msg) { const t = $('b-toast'); t.textContent = msg; t.classList.remove('show'); void t.offsetWidth; t.classList.add('show'); };

  B.onEnd = function (e) {
    if (B.ended) return;
    B.ended = true; B.sel = null; B.drag = null;
    const s = B.s, win = e.winner === B.me, draw = e.winner === -1;
    setTimeout(() => {
      Au.stopTheme();
      Au.play(win ? 'victory' : 'defeat');
      B.banner(draw ? 'DRAW' : win ? 'VICTORY!' : 'DEFEAT', draw ? '#ffffff' : win ? '#ffd54a' : '#ff6b6b', 2.6);
    }, 700);
    setTimeout(() => {
      const res = { winner: e.winner, me: B.me, crowns: s.crowns.slice(), stats: s.stats[B.me], oppName: B.opts.oppName, oppTrophies: B.opts.oppTrophies, mode: B.opts.mode, reason: e.reason, ranked: B.opts.ranked !== false };
      if (B.opts.onEnd) B.opts.onEnd(res);
    }, 3000);
  };
  B.forfeit = function () {
    if (!B.active || B.ended) return;
    if (B.opts.mode === 'online') { B.opts.net.forfeit(); return; }
    const s = B.s; s.phase = 'ended'; s.winner = 1 - B.me; s.endReason = 'forfeit';
    s.events.push({ type: 'end', winner: 1 - B.me, reason: 'forfeit' });
  };

  B.init = function () {
    root.addEventListener('pointermove', B.pointerMove, { passive: true });
    root.addEventListener('pointerup', B.pointerUp);
    root.addEventListener('pointercancel', () => { B.drag = null; $('b-ghost').classList.remove('on'); });
    $('b-canvas').addEventListener('pointerdown', B.fieldTap);
    root.addEventListener('resize', () => { if (B.active) B.resize(); });
  };

  SR.Battle = B;
})(typeof self !== 'undefined' ? self : this);
