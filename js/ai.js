/* SIK ROYAL — practice opponent. It reads the battlefield the way a player does (threats per
 * lane, counters in hand, energy, tower health), defends first, counter-pushes with what
 * survives, builds a tank push when it can afford it, and never plays a card "just because".
 * The AI only ever acts through Sim.play, exactly like a human, so it cannot cheat. */
(function (root) {
  'use strict';
  const SR = root.SR = root.SR || {};
  const { CARDS } = SR.Data;
  const Sim = SR.Sim;

  function AI(team, deck, difficulty) {
    this.team = team;
    this.diff = Math.max(0, Math.min(1, difficulty));
    this.style = deck.includes('stonehorn') ? 'beatdown' : 'control';
    this.timer = 2 + Math.random();
    this.lastPlay = -9;
    this.lastLane = Math.random() < 0.5 ? 'left' : 'right';
    this.pushLane = null;
  }

  // The AI thinks as if it were the bottom player; v() converts real <-> own view.
  AI.prototype.v = function (y) { return this.team === 0 ? y : Sim.H - y; };

  AI.prototype.update = function (s, dt) {
    if (s.phase !== 'battle' && s.phase !== 'overtime') return;
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = 0.25 + (1 - this.diff) * 0.55 + Math.random() * 0.25;
    const act = this.decide(s);
    if (act) {
      const r = Sim.play(s, this.team, act.card, act.x, this.v(act.y));
      if (r.ok) {
        this.lastPlay = s.time;
        // A human needs a moment between cards; so does the AI.
        this.timer = 0.6 + (1 - this.diff) * 0.9 + Math.random() * 0.4;
      }
    }
  };

  AI.prototype.decide = function (s) {
    const me = this.team, foe = 1 - me;
    const el = s.elixir[me], hand = s.players[me].hand;
    const view = e => ({ e, x: e.x, y: this.v(e.y) });
    const enemies = s.entities.filter(e => e.team === foe && e.hp > 0 && e.kind === 'troop').map(view);
    const mine = s.entities.filter(e => e.team === me && e.hp > 0 && e.kind !== 'tower').map(view);
    const foeTowers = s.entities.filter(e => e.team === foe && e.kind === 'tower' && e.hp > 0).map(view);
    const myTowers = s.entities.filter(e => e.team === me && e.kind === 'tower' && e.hp > 0).map(view);
    const laneOf = x => (x < Sim.W / 2 ? 'left' : 'right');
    const laneX = l => (l === 'left' ? 3.5 : 14.5);

    // ---- 1. Threat assessment (enemy troops near or on our side) ----
    const lanes = { left: { value: 0, units: [], front: 0 }, right: { value: 0, units: [], front: 0 } };
    for (const u of enemies) {
      if (u.y < 9) continue; // still far away on their side
      const L = lanes[laneOf(u.x)], c = CARDS[u.e.card];
      L.value += (c.cost / (c.count || 1)) * (u.e.hp / u.e.maxHp);
      L.units.push(u); L.front = Math.max(L.front, u.y);
    }
    const lane = lanes.left.value >= lanes.right.value ? 'left' : 'right';
    const T = lanes[lane];
    const defendersThere = mine.filter(m => laneOf(m.x) === lane && m.y > 14).reduce((a, m) => a + CARDS[m.e.card].cost * (m.e.hp / m.e.maxHp) / (CARDS[m.e.card].count || 1), 0);
    const urgent = T.units.length && T.front > 13.5 && T.value > defendersThere * 0.8;

    // ---- 2. Spell for value (or to finish a tower) ----
    if (hand.includes('comet') && el >= CARDS.comet.cost) {
      const spot = this.bestSplash(s, enemies, foeTowers, 'comet');
      if (spot && spot.value >= 4.5) return { card: 'comet', x: spot.x, y: spot.y };
    }
    if (hand.includes('sparkbolt') && el >= CARDS.sparkbolt.cost) {
      const spot = this.bestSplash(s, enemies, foeTowers, 'sparkbolt');
      if (spot && spot.value >= 2.6) return { card: 'sparkbolt', x: spot.x, y: spot.y };
    }

    if (urgent) {
      const pick = this.pickDefender(hand, el, T.units);
      if (pick) return this.placeDefense(s, pick, T, lane, laneX(lane));
      return null; // save up for a proper answer
    }

    // ---- 3. Offence ----
    const weakLane = this.weakerLane(foeTowers);
    const myPush = mine.filter(m => m.e.kind === 'troop' && m.y < 18);
    if (myPush.length) {
      // Support a push that is already moving (counter-push).
      const pl = laneOf(myPush[0].x);
      const val = myPush.reduce((a, m) => a + CARDS[m.e.card].cost / (CARDS[m.e.card].count || 1), 0);
      if (val >= 3 && el >= 6) {
        const tank = myPush.find(m => m.e.card === 'stonehorn');
        const sup = ['flaretwins', 'gearwing', 'ironguard', 'glimmerbats', 'mudlings'].find(c => hand.includes(c) && CARDS[c].cost <= el - 1);
        if (sup) {
          const lead = tank || myPush.reduce((a, b) => (a.y < b.y ? a : b));
          const y = Math.max(17.5, Math.min(30, lead.y + (sup === 'mudlings' ? 1 : 2.5)));
          return { card: sup, x: Math.max(1, Math.min(17, lead.x)), y };
        }
      }
    }
    const threshold = this.style === 'beatdown' ? 8.6 : 7.2;
    const leaking = el >= 9.7;
    if (el >= threshold || leaking) {
      const L = weakLane || this.lastLane;
      this.lastLane = L;
      if (hand.includes('stonehorn') && el >= 5) {
        // Start the tank at the back so support can be added as it walks.
        return { card: 'stonehorn', x: L === 'left' ? 5.5 : 12.5, y: 30.5 };
      }
      if (hand.includes('gearwing') && el >= 4) return { card: 'gearwing', x: laneX(L), y: 18 };
      if (hand.includes('ironguard') && el >= 3 && hand.includes('flaretwins') && el >= 6) return { card: 'ironguard', x: laneX(L), y: 18 };
      if (hand.includes('glimmerbats') && el >= 2 && leaking) return { card: 'glimmerbats', x: laneX(L), y: 18 };
      if (hand.includes('ironguard') && el >= 3 && leaking) return { card: 'ironguard', x: laneX(L), y: 19 };
      if (hand.includes('flaretwins') && el >= 3 && leaking) return { card: 'flaretwins', x: laneX(L) + (L === 'left' ? 1 : -1), y: 27.5 };
      if (hand.includes('mudlings') && el >= 2 && leaking) return { card: 'mudlings', x: laneX(L), y: 17.6 };
      if (leaking && hand.includes('thornspire')) return { card: 'thornspire', x: 9, y: 22 };
    }
    return null;
  };

  AI.prototype.weakerLane = function (foeTowers) {
    const l = foeTowers.find(t => t.e.lane === 'left'), r = foeTowers.find(t => t.e.lane === 'right');
    if (!l && r) return 'left';
    if (!r && l) return 'right';
    if (!l && !r) return null;
    const dl = l.e.hp / l.e.maxHp, dr = r.e.hp / r.e.maxHp;
    if (Math.abs(dl - dr) < 0.08) return null;
    return dl < dr ? 'left' : 'right';
  };

  AI.prototype.pickDefender = function (hand, el, units) {
    const air = units.some(u => u.e.flying);
    const allAir = units.every(u => u.e.flying);
    const tank = units.some(u => u.e.card === 'stonehorn');
    const swarm = units.filter(u => u.e.card === 'mudlings' || u.e.card === 'glimmerbats').length >= 2;
    const ranged = units.some(u => u.e.card === 'flaretwins');
    let best = null, bs = -1e9;
    for (const id of hand) {
      const c = CARDS[id];
      if (c.type === 'spell' || id === 'stonehorn') continue;
      if (c.cost > el) continue;
      let sc = 1 - c.cost * 0.25;
      const hitsAir = c.targets === 'both';
      if (allAir && !hitsAir) continue;
      if (air && hitsAir) sc += 2.5;
      if (id === 'mudlings') { if (tank) sc += 3.5; if (ranged) sc += 1.5; if (swarm) sc += 0.5; }
      if (id === 'flaretwins') { if (swarm) sc += 2.5; if (tank) sc += 1; sc += 1; }
      if (id === 'thornspire') { if (tank) sc += 3.5; if (swarm) sc += 1.5; sc += 1; }
      if (id === 'ironguard') { if (swarm) sc -= 0.5; if (ranged) sc += 2; if (tank) sc += 1.5; sc += 1.2; }
      if (id === 'glimmerbats') { if (tank) sc += 3; if (ranged && !swarm) sc += 1.5; if (swarm) sc -= 1; }
      if (id === 'gearwing') { if (!air && units.every(u => CARDS[u.e.card].targets !== 'both')) sc += 3; if (swarm) sc += 1.5; }
      if (sc > bs) { bs = sc; best = id; }
    }
    return best;
  };

  AI.prototype.placeDefense = function (s, card, T, lane, lx) {
    const lead = T.units.reduce((a, b) => (a.y > b.y ? a : b));
    let x, y;
    if (card === 'thornspire') { x = 9 + (lane === 'left' ? -1.2 : 1.2); y = 21.5; }
    else if (card === 'mudlings') {
      // Surround the attacker if it is already on our side, otherwise meet it at the tower.
      x = Math.max(1, Math.min(17, lead.x)); y = Math.max(17.6, Math.min(29, lead.y + 1.2));
    } else if (card === 'flaretwins') { x = lx + (lane === 'left' ? 2.2 : -2.2); y = 27.2; }
    else if (card === 'gearwing') { x = lx; y = 22.5; }
    else if (card === 'ironguard' || card === 'glimmerbats') { x = Math.max(1, Math.min(17, lead.x)); y = Math.max(17.6, Math.min(29, lead.y + 1.5)); }
    else { x = lx; y = 22; }
    const ok = this.fix(s, card, x, y);
    return ok ? { card, x: ok[0], y: ok[1] } : null;
  };

  AI.prototype.fix = function (s, card, x, y) {
    for (let i = 0; i < 8; i++) {
      const yy = y + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.75;
      if (!Sim.placementError(s, this.team, card, x, this.v(yy))) return [x, yy];
    }
    return null;
  };

  AI.prototype.bestSplash = function (s, enemies, foeTowers, id) {
    const c = CARDS[id], lvl = (s.players[this.team].levels.cards || {})[id] || 1;
    const dmg = SR.Data.statAt(c.dmg, lvl);
    let best = null;
    const lead = c.delay; // aim where troops will be when the spell lands
    const pts = enemies.map(u => ({ x: u.x, y: u.y + (u.e.moving ? (u.e.speed || 1) * lead * 0.8 : 0), u }));
    for (const p of pts) {
      let value = 0, kills = 0;
      for (const q of pts) {
        if (Math.hypot(q.x - p.x, q.y - p.y) > c.splash) continue;
        const cc = CARDS[q.u.e.card];
        value += (cc.cost / (cc.count || 1)) * Math.min(1, dmg / q.u.e.hp);
        if (q.u.e.hp <= dmg) kills++;
      }
      for (const t of foeTowers) if (Math.hypot(t.x - p.x, t.y - p.y) < c.splash) value += 1.2;
      if (!best || value > best.value) best = { x: p.x, y: p.y, value };
    }
    for (const t of foeTowers) { // finish a tower
      if (t.e.hp <= dmg * c.towerPct) return { x: t.x, y: t.y, value: 99 };
    }
    return best;
  };

  SR.AI = AI;
})(typeof self !== 'undefined' ? self : this);
