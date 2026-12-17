/* SIK ROYAL — player profile, economy and progression (saved on the device).
 * All reward and cost tables live here so balancing is one file. */
(function (root) {
  'use strict';
  const SR = root.SR = root.SR || {};
  const { CARDS, RARITY, MAX_LEVEL, DECK_SIZE } = SR.Data;
  const KEY = 'sikroyal.save.v1';

  // Cards needed for the NEXT level (index = current level - 1), before the rarity multiplier.
  const CARDS_NEED = [2, 4, 10, 20, 50, 100, 200, 400, 800];
  const GOLD_NEED = [5, 20, 50, 150, 400, 1000, 2000, 4000, 8000];
  const XP_FOR_UPGRADE = [4, 5, 6, 10, 25, 50, 100, 200, 400];
  const KING_XP = [20, 50, 100, 200, 400, 800, 1600, 3000, 5000, 8000, 12000, 18000];
  const VAULTS = {
    wood: { name: 'Timber Vault', time: 3 * 60, gold: [20, 40], cards: 6, gems: 0, color: '#b07a45' },
    silver: { name: 'Silver Vault', time: 15 * 60, gold: [60, 110], cards: 14, gems: 2, color: '#b9c6d6' },
    gold: { name: 'Royal Vault', time: 60 * 60, gold: [180, 320], cards: 32, gems: 6, color: '#ffcf4a', guaranteeRare: true },
  };
  const VAULT_CYCLE = ['wood', 'wood', 'silver', 'wood', 'wood', 'silver', 'wood', 'gold', 'wood', 'silver', 'wood', 'silver'];
  const QUEST_POOL = [
    { id: 'win2', text: 'Win 2 battles', stat: 'wins', goal: 2, gold: 60, gems: 2, xp: 10 },
    { id: 'play25', text: 'Play 25 cards', stat: 'played', goal: 25, gold: 40, gems: 1, xp: 8 },
    { id: 'towers3', text: 'Destroy 3 towers', stat: 'towers', goal: 3, gold: 70, gems: 2, xp: 10 },
    { id: 'battles3', text: 'Fight 3 battles', stat: 'battles', goal: 3, gold: 40, gems: 1, xp: 8 },
    { id: 'dmg8k', text: 'Deal 8,000 damage', stat: 'dmg', goal: 8000, gold: 50, gems: 1, xp: 8 },
    { id: 'crowns6', text: 'Earn 6 crowns', stat: 'crowns', goal: 6, gold: 60, gems: 2, xp: 10 },
    { id: 'mud10', text: 'Deploy Mudlings 10 times', stat: 'card_mudlings', goal: 10, gold: 40, gems: 1, xp: 8 },
    { id: 'stone5', text: 'Deploy Stonehorn 5 times', stat: 'card_stonehorn', goal: 5, gold: 50, gems: 1, xp: 8 },
  ];
  const ACHIEVEMENTS = [
    { id: 'first', text: 'First Victory', desc: 'Win your first battle', test: p => p.stats.wins >= 1, gems: 10 },
    { id: 'ten', text: 'Seasoned Commander', desc: 'Win 10 battles', test: p => p.stats.wins >= 10, gems: 25 },
    { id: 'three', text: 'Flawless Siege', desc: 'Win with 3 crowns', test: p => p.stats.threeCrowns >= 1, gems: 15 },
    { id: 'ember', text: 'Into the Fire', desc: 'Reach Ember Canyon', test: p => p.maxTrophies >= 300, gems: 20 },
    { id: 'frost', text: 'Top of the World', desc: 'Reach Frostpeak Citadel', test: p => p.maxTrophies >= 700, gems: 40 },
    { id: 'lvl5', text: 'Master Smith', desc: 'Upgrade any card to level 5', test: p => Object.values(p.cards).some(c => c.level >= 5), gems: 20 },
    { id: 'all', text: 'Full Collection', desc: 'Unlock all 6 cards', test: p => Object.values(p.cards).every(c => c.unlocked), gems: 30 },
    { id: 'towers50', text: 'Demolisher', desc: 'Destroy 50 towers', test: p => p.stats.towers >= 50, gems: 30 },
  ];
  const BOT_NAMES = ['Brambleguard', 'KaelTheBold', 'Oona_Rex', 'MossyMarauder', 'Pyrrha77', 'Grimwick', 'SirTumbles', 'Vexa', 'IronJuno', 'Kestrel', 'Zephyrine', 'Bolt_Baron', 'Thistle', 'Nox', 'Marrow', 'CaptainCinder', 'Wren', 'Duskhollow', 'Lumen', 'Quill'];

  function today() { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
  function now() { return Date.now(); }
  function rint(a, b) { return a + Math.floor(Math.random() * (b - a + 1)); }

  function fresh() {
    const cards = {};
    for (const id of SR.Data.ORDER) cards[id] = { level: 1, count: 0, unlocked: CARDS[id].arena === 0 };
    return {
      v: 1, name: 'Commander' + rint(100, 999), created: now(), level: 1, xp: 0, gold: 150, gems: 40,
      trophies: 0, maxTrophies: 0, cards, deck: ['mudlings', 'flaretwins', 'stonehorn', 'gearwing', 'thornspire', 'ironguard', 'glimmerbats', 'sparkbolt'],
      vaults: [null, null, null, null], vaultCycle: 0,
      stats: { battles: 0, wins: 0, losses: 0, draws: 0, threeCrowns: 0, towers: 0, crowns: 0, played: 0, dmg: 0, cardUse: {} },
      quests: null, achievements: {}, history: [], freeGiftAt: 0, shop: null,
      settings: { music: true, sfx: true, vibrate: true, server: '' }, tutorialDone: false,
    };
  }

  const Save = {
    p: null,
    load() {
      try { const raw = root.localStorage.getItem(KEY); this.p = raw ? Object.assign(fresh(), JSON.parse(raw)) : fresh(); }
      catch (e) { this.p = fresh(); }
      for (const id of SR.Data.ORDER) if (!this.p.cards[id]) this.p.cards[id] = { level: 1, count: 0, unlocked: CARDS[id].arena === 0 };
      // Older saves had 5-card decks: top the deck up to DECK_SIZE with unlocked cards.
      this.p.deck = this.p.deck.filter(id => CARDS[id] && this.p.cards[id].unlocked);
      for (const id of SR.Data.ORDER) if (this.p.deck.length < DECK_SIZE && this.p.cards[id].unlocked && !this.p.deck.includes(id)) this.p.deck.push(id);
      this.refreshDaily();
      this.checkArenaUnlocks();
      return this.p;
    },
    save() { try { root.localStorage.setItem(KEY, JSON.stringify(this.p)); } catch (e) { } },
    reset() { this.p = fresh(); this.refreshDaily(); this.save(); },

    // ---------- arenas ----------
    arenaIndex(tr) { const A = SR.Art.ARENAS; let i = 0; for (let k = 0; k < A.length; k++) if ((tr == null ? this.p.trophies : tr) >= A[k].trophies) i = k; return i; },
    arenaFloor() { return SR.Art.ARENAS[this.arenaIndex()].trophies; },
    checkArenaUnlocks() {
      const unlocked = [];
      const ai = this.arenaIndex(this.p.maxTrophies);
      for (const id of SR.Data.ORDER) { const c = this.p.cards[id]; if (!c.unlocked && CARDS[id].arena <= ai) { c.unlocked = true; c.count = Math.max(c.count, 0); unlocked.push(id); } }
      return unlocked;
    },

    // ---------- levels ----------
    towerLevel() { return Math.min(MAX_LEVEL, this.p.level); },
    xpNeeded() { return KING_XP[Math.min(KING_XP.length - 1, this.p.level - 1)]; },
    addXp(n) {
      const p = this.p, ups = [];
      p.xp += n;
      while (p.level < 13 && p.xp >= this.xpNeeded()) { p.xp -= this.xpNeeded(); p.level++; ups.push(p.level); p.gems += 10; p.gold += 100 * p.level; }
      return ups;
    },
    levelsForMatch() { const cards = {}; for (const id of SR.Data.ORDER) cards[id] = this.p.cards[id].level; return { cards, tower: this.towerLevel() }; },
    avgDeckLevel() { return this.p.deck.reduce((a, id) => a + this.p.cards[id].level, 0) / this.p.deck.length; },

    // ---------- cards ----------
    need(id) { const c = this.p.cards[id]; if (c.level >= MAX_LEVEL) return null; const r = RARITY[CARDS[id].rarity]; return { cards: Math.max(1, Math.round(CARDS_NEED[c.level - 1] * r.cardsMul)), gold: Math.round(GOLD_NEED[c.level - 1] * r.goldMul) }; },
    canUpgrade(id) { const n = this.need(id), c = this.p.cards[id]; return !!n && c.unlocked && c.count >= n.cards && this.p.gold >= n.gold; },
    upgrade(id) {
      if (!this.canUpgrade(id)) return null;
      const n = this.need(id), c = this.p.cards[id];
      c.count -= n.cards; this.p.gold -= n.gold;
      const xp = XP_FOR_UPGRADE[c.level - 1]; c.level++;
      const ups = this.addXp(xp); this.save();
      return { level: c.level, xp, ups };
    },
    setDeck(deck) { if (deck.length !== DECK_SIZE || new Set(deck).size !== DECK_SIZE) return false; if (!deck.every(id => this.p.cards[id].unlocked)) return false; this.p.deck = deck.slice(); this.save(); return true; },

    // ---------- vaults ----------
    grantVault() {
      const i = this.p.vaults.indexOf(null);
      if (i < 0) return null;
      const type = VAULT_CYCLE[this.p.vaultCycle++ % VAULT_CYCLE.length];
      this.p.vaults[i] = { type, arena: this.arenaIndex(), state: 'locked', readyAt: 0 };
      return { slot: i, type };
    },
    vaultUnlocking() { return this.p.vaults.some(v => v && v.state === 'unlocking' && v.readyAt > now()); },
    startUnlock(i) { const v = this.p.vaults[i]; if (!v || v.state !== 'locked' || this.vaultUnlocking()) return false; v.state = 'unlocking'; v.readyAt = now() + VAULTS[v.type].time * 1000; this.save(); return true; },
    vaultReady(i) { const v = this.p.vaults[i]; return v && v.state === 'unlocking' && v.readyAt <= now(); },
    gemsToOpen(i) { const v = this.p.vaults[i]; if (!v) return 0; const secs = v.state === 'unlocking' ? Math.max(0, (v.readyAt - now()) / 1000) : VAULTS[v.type].time; return Math.max(1, Math.ceil(secs / 60 / 3)); },
    openVault(i, withGems) {
      const v = this.p.vaults[i]; if (!v) return null;
      if (!this.vaultReady(i)) { if (!withGems) return null; const g = this.gemsToOpen(i); if (this.p.gems < g) return null; this.p.gems -= g; }
      this.p.vaults[i] = null;
      const loot = this.rollLoot(v.type, v.arena);
      this.save();
      return loot;
    },
    rollLoot(type, arena) {
      const V = VAULTS[type];
      const gold = rint(V.gold[0], V.gold[1]) * (1 + arena * 0.5) | 0;
      const pool = SR.Data.ORDER.filter(id => CARDS[id].arena <= Math.max(arena, this.arenaIndex(this.p.maxTrophies)));
      const weight = { common: 10, rare: 4, epic: 1.2, legendary: 0.35 };
      const got = {};
      let left = Math.round(V.cards * (1 + arena * 0.3));
      const pick = (filter) => { const ids = pool.filter(filter); let tot = ids.reduce((a, id) => a + weight[CARDS[id].rarity], 0), r = Math.random() * tot; for (const id of ids) { r -= weight[CARDS[id].rarity]; if (r <= 0) return id; } return ids[0]; };
      if (V.guaranteeRare) { const id = pick(id => CARDS[id].rarity !== 'common'); const n = CARDS[id].rarity === 'rare' ? 4 : 1; got[id] = (got[id] || 0) + n; left -= n; }
      let guard = 0;
      while (left > 0 && guard++ < 50) {
        const id = pick(() => true), r = CARDS[id].rarity;
        const n = Math.max(1, Math.min(left, r === 'common' ? rint(2, 5) : r === 'rare' ? rint(1, 3) : 1));
        got[id] = (got[id] || 0) + n; left -= n;
      }
      const items = [];
      for (const id in got) {
        const c = this.p.cards[id], wasNew = !c.unlocked;
        c.unlocked = true; c.count += got[id];
        items.push({ id, n: got[id], isNew: wasNew });
      }
      this.p.gold += gold; this.p.gems += V.gems;
      return { type, gold, gems: V.gems, items };
    },

    // ---------- daily quests, gift and shop ----------
    refreshDaily() {
      const p = this.p, d = today();
      if (!p.quests || p.quests.date !== d) {
        const pool = QUEST_POOL.slice().sort(() => Math.random() - 0.5).slice(0, 3);
        p.quests = { date: d, list: pool.map(q => ({ id: q.id, progress: 0, claimed: false })) };
      }
      if (!p.shop || p.shop.date !== d) {
        const ids = SR.Data.ORDER.filter(id => p.cards[id].unlocked).sort(() => Math.random() - 0.5).slice(0, 3);
        p.shop = { date: d, offers: ids.map(id => { const r = CARDS[id].rarity; const n = r === 'common' ? 10 : r === 'rare' ? 4 : 1; return { id, n, price: Math.round(n * { common: 10, rare: 50, epic: 400, legendary: 1500 }[r] * 0.9), bought: false }; }) };
      }
    },
    questDef(id) { return QUEST_POOL.find(q => q.id === id); },
    trackQuests(delta) {
      for (const q of this.p.quests.list) { const d = this.questDef(q.id); if (delta[d.stat]) q.progress = Math.min(d.goal, q.progress + delta[d.stat]); }
    },
    claimQuest(i) {
      const q = this.p.quests.list[i], d = this.questDef(q.id);
      if (!q || q.claimed || q.progress < d.goal) return null;
      q.claimed = true; this.p.gold += d.gold; this.p.gems += d.gems; const ups = this.addXp(d.xp); this.save();
      return { gold: d.gold, gems: d.gems, xp: d.xp, ups };
    },
    achievementList() { return ACHIEVEMENTS.map(a => ({ ...a, done: a.test(this.p), claimed: !!this.p.achievements[a.id] })); },
    claimAchievement(id) { const a = ACHIEVEMENTS.find(x => x.id === id); if (!a || this.p.achievements[id] || !a.test(this.p)) return null; this.p.achievements[id] = true; this.p.gems += a.gems; this.save(); return a; },
    giftReadyIn() { return Math.max(0, this.p.freeGiftAt - now()); },
    claimGift() {
      if (this.giftReadyIn() > 0) return null;
      this.p.freeGiftAt = now() + 4 * 3600 * 1000;
      const loot = this.rollLoot('wood', this.arenaIndex()); this.save(); return loot;
    },
    buyOffer(i) {
      const o = this.p.shop.offers[i]; if (!o || o.bought || this.p.gold < o.price) return false;
      this.p.gold -= o.price; o.bought = true; const c = this.p.cards[o.id]; c.count += o.n; c.unlocked = true; this.save(); return true;
    },
    buyVaultWithGems(type) {
      const price = { silver: 30, gold: 90 }[type]; if (!price || this.p.gems < price) return null;
      this.p.gems -= price; const loot = this.rollLoot(type, this.arenaIndex()); this.save(); return loot;
    },
    exchangeGems(gems) { const rate = { 10: 120, 50: 700, 200: 3200 }[gems]; if (!rate || this.p.gems < gems) return false; this.p.gems -= gems; this.p.gold += rate; this.save(); return rate; },

    // ---------- match results ----------
    trophyDelta(win, draw, oppTrophies) {
      if (draw) return 0;
      const diff = (oppTrophies - this.p.trophies) / 40;
      return win ? Math.round(Math.max(22, Math.min(38, 30 + diff))) : -Math.round(Math.max(18, Math.min(34, 27 - diff)));
    },
    /** Applies a finished battle; returns everything the result screen shows. */
    applyResult(r) {
      const p = this.p, before = this.arenaIndex(p.maxTrophies);
      const win = r.winner === r.me, draw = r.winner === -1;
      let dt = r.ranked === false ? 0 : this.trophyDelta(win, draw, r.oppTrophies);
      if (dt < 0) dt = Math.max(dt, this.arenaFloor() - p.trophies);
      p.trophies = Math.max(0, p.trophies + dt);
      p.maxTrophies = Math.max(p.maxTrophies, p.trophies);
      const st = p.stats, my = r.stats;
      st.battles++; if (win) st.wins++; else if (draw) st.draws++; else st.losses++;
      if (win && r.crowns[r.me] === 3) st.threeCrowns++;
      st.towers += my.towers; st.crowns += r.crowns[r.me]; st.played += my.played; st.dmg += Math.round(my.dmg);
      for (const id in my.cards) st.cardUse[id] = (st.cardUse[id] || 0) + my.cards[id];
      const gold = win ? 25 + this.arenaIndex() * 10 : draw ? 10 : 5;
      p.gold += gold;
      const xpGain = win ? 12 : 4;
      const ups = this.addXp(xpGain);
      const vault = win ? this.grantVault() : null;
      const q = { wins: win ? 1 : 0, played: my.played, towers: my.towers, battles: 1, dmg: Math.round(my.dmg), crowns: r.crowns[r.me] };
      for (const id in my.cards) q['card_' + id] = my.cards[id];
      this.trackQuests(q);
      const newCards = this.checkArenaUnlocks();
      const after = this.arenaIndex(p.maxTrophies);
      p.history.unshift({ at: now(), opp: r.oppName, mode: r.mode, result: win ? 'win' : draw ? 'draw' : 'loss', crowns: r.crowns.slice(), me: r.me, trophies: dt });
      p.history = p.history.slice(0, 25);
      this.save();
      return { win, draw, trophies: dt, gold, xp: xpGain, ups, vault, newArena: after > before ? after : null, newCards };
    },
    botName() { return BOT_NAMES[Math.floor(Math.random() * BOT_NAMES.length)]; },
  };

  SR.Save = Save;
  SR.Econ = { VAULTS, QUEST_POOL, ACHIEVEMENTS, KING_XP };
})(typeof self !== 'undefined' ? self : this);
