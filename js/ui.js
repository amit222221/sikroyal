/* SIK ROYAL — menus, progression screens and the game flow (menu → match → result → menu). */
(function (root) {
  'use strict';
  const SR = root.SR;
  const { CARDS, RARITY, ORDER, MAX_LEVEL } = SR.Data;
  const Save = SR.Save, Art = SR.Art, Au = SR.Audio;
  const $ = id => document.getElementById(id);
  const fmt = n => Math.round(n).toLocaleString('en-US');
  const html = (strings, ...vals) => strings.reduce((a, s, i) => a + s + (i < vals.length ? vals[i] : ''), '');
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const UI = { tab: 'home', swapIn: null, screen: 'splash', pendingVaultAnim: null };

  // ======================= boot =======================
  UI.boot = function () {
    Save.load();
    Au.musicOn = Save.p.settings.music; Au.sfxOn = Save.p.settings.sfx;
    const info = SR.Native.info();
    $('splash-ver').textContent = (/^\d/.test(info.versionName) ? 'v' : '') + info.versionName;
    Art.loadSprites().then(() => UI.bootArt());
    wire();
    setInterval(UI.everySecond, 1000);
  };
  UI.bootArt = function () {
    drawSplashArt();
    // warm up the art caches while the bar fills
    let i = 0;
    const jobs = ORDER.map(id => () => { Art.cardPortrait(id, 140, 168); Art.cardPortrait(id, 70, 84); Art.cardPortrait(id, 200, 240); });
    jobs.push(() => Art.ARENAS.forEach((A, k) => (UI['arenaPrev' + k] = Art.arenaPreview(A, 300, 420))));
    const tick = () => {
      if (i < jobs.length) { jobs[i++](); $('splash-fill').style.width = (i / jobs.length * 100) + '%'; setTimeout(tick, 60); }
      else { $('splash-go').classList.remove('hidden'); document.querySelector('.splash-bar').classList.add('hidden'); }
    };
    tick();
    $('splash-go').onclick = () => { Au.init(); Au.play('click'); UI.enterMenu(); SR.Native.checkUpdate(false); UI.maybeSuggestInstall(); };
  };
  function drawSplashArt() {
    const c = $('splash-art'), ctx = c.getContext('2d');
    ctx.clearRect(0, 0, c.width, c.height);
    Art.drawTower(ctx, 'king', 180, 300, 62, { team: 0, t: 0.6, active: true });
    Art.drawUnit(ctx, 'stonehorn', 92, 338, 70, { team: 0, t: 0.2, faceX: 1 });
    Art.drawUnit(ctx, 'gearwing', 280, 250, 62, { team: 0, t: 0.4, faceX: -1 });
    Art.drawUnit(ctx, 'mudlings', 250, 350, 52, { team: 0, t: 0.9, faceX: -1 });
  }

  UI.show = function (id) {
    for (const s of ['splash', 'menu', 'mm', 'battle', 'result']) $(s).classList.toggle('hidden', s !== id);
    UI.screen = id;
  };
  UI.enterMenu = function () {
    UI.show('menu');
    UI.refresh();
    Au.playTheme('menu');
    if (UI.pendingVaultAnim != null) { const slot = UI.pendingVaultAnim; UI.pendingVaultAnim = null; setTimeout(() => { const el = document.querySelector(`.vslot[data-i="${slot}"]`); if (el) { el.animate([{ transform: 'scale(0.3)' }, { transform: 'scale(1.2)' }, { transform: 'scale(1)' }], { duration: 500 }); Au.play('coin'); } }, 200); }
  };

  // ======================= wiring =======================
  function wire() {
    document.querySelectorAll('#nav button').forEach(b => b.onclick = () => { Au.play('tab'); UI.setTab(b.dataset.tab); });
    $('play-btn').onclick = () => { Au.play('click'); UI.startPractice(); };
    $('online-btn').onclick = () => { Au.play('click'); UI.startOnline(); };
    $('tb-settings').onclick = () => { Au.play('click'); UI.settings(); };
    $('tb-profile').onclick = () => { Au.play('tab'); UI.setTab('profile'); };
    $('gift-btn').onclick = () => { const loot = Save.claimGift(); if (loot) { Au.play('open'); UI.showLoot(loot, 'Free Supply Drop'); } };
    $('swap-cancel').onclick = () => { UI.swapIn = null; UI.renderCards(); };
    $('pf-rename').onclick = () => UI.rename();
    $('mm-cancel').onclick = () => UI.cancelMatchmaking();
    $('b-menu').onclick = () => UI.confirmForfeit();
    $('res-ok').onclick = () => { Au.play('click'); UI.afterResult(); };
    $('modal').addEventListener('pointerdown', e => { if (e.target.id === 'modal' && !UI.modalLocked) UI.closeModal(); });
    SR.Battle.init();
    SR.Native.on('update', UI.onUpdateEvent);
    document.addEventListener('visibilitychange', () => { if (document.hidden) Au.suspend(); else Au.resume(); });
    document.addEventListener('contextmenu', e => e.preventDefault());
  }

  UI.setTab = function (t) {
    UI.tab = t;
    document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('active', b.dataset.tab === t));
    document.querySelectorAll('.tab').forEach(el => el.classList.toggle('active', el.id === 'tab-' + t));
    UI.refresh();
  };
  UI.refresh = function () {
    Save.refreshDaily();
    renderTop();
    if (UI.tab === 'home') UI.renderHome();
    if (UI.tab === 'cards') UI.renderCards();
    if (UI.tab === 'shop') UI.renderShop();
    if (UI.tab === 'quests') UI.renderQuests();
    if (UI.tab === 'profile') UI.renderProfile();
    $('dot-cards').classList.toggle('hidden', !ORDER.some(id => Save.canUpgrade(id)));
    $('dot-quests').classList.toggle('hidden', !(Save.p.quests.list.some(q => !q.claimed && q.progress >= Save.questDef(q.id).goal) || Save.achievementList().some(a => a.done && !a.claimed)));
  };
  function renderTop() {
    const p = Save.p;
    $('tb-level').textContent = p.level; $('tb-name').textContent = p.name;
    $('tb-xp').style.width = (p.level >= 13 ? 100 : p.xp / Save.xpNeeded() * 100) + '%';
    $('tb-gold').textContent = fmt(p.gold); $('tb-gems').textContent = fmt(p.gems);
  }

  UI.everySecond = function () {
    if (UI.screen !== 'menu') return;
    if (UI.tab === 'home') renderVaults();
    if (UI.tab === 'shop') renderGift();
    if (UI.vaultModalSlot != null) UI.vaultModal(UI.vaultModalSlot, true);
  };

  // ======================= HOME =======================
  UI.renderHome = function () {
    const p = Save.p, ai = Save.arenaIndex(), A = Art.ARENAS[ai], next = Art.ARENAS[ai + 1];
    const c = $('arena-preview'), ctx = c.getContext('2d');
    ctx.drawImage(UI['arenaPrev' + ai] || Art.arenaPreview(A, 300, 420), 0, 0);
    $('arena-num').textContent = 'Arena ' + (ai + 1);
    $('arena-name').textContent = A.name;
    $('home-trophies').textContent = fmt(p.trophies);
    if (next) {
      const k = (p.trophies - A.trophies) / (next.trophies - A.trophies);
      $('arena-prog').style.width = Math.max(0, Math.min(1, k)) * 100 + '%';
      $('arena-prog-txt').textContent = `${p.trophies} / ${next.trophies} → ${next.name}`;
    } else { $('arena-prog').style.width = '100%'; $('arena-prog-txt').textContent = 'Top arena reached!'; }
    renderVaults();
  };
  function vaultIcon(type, size) {
    const c = document.createElement('canvas'); c.width = size; c.height = size;
    const ctx = c.getContext('2d'), V = SR.Econ.VAULTS[type], s = size;
    const base = { wood: ['#c48a52', '#7a4a22'], silver: ['#e6eef7', '#8a9bb0'], gold: ['#ffe37a', '#d08a12'] }[type];
    ctx.save(); ctx.translate(s / 2, s * 0.58);
    Art.ell(ctx, 0, s * 0.3, s * 0.38, s * 0.08); ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fill();
    // body
    Art.rrect(ctx, -s * 0.36, -s * 0.12, s * 0.72, s * 0.42, s * 0.06);
    const g = ctx.createLinearGradient(0, -s * 0.12, 0, s * 0.3); g.addColorStop(0, base[0]); g.addColorStop(1, base[1]); ctx.fillStyle = g; ctx.fill(); Art.ink(ctx, s * 0.035);
    // lid
    ctx.beginPath(); ctx.moveTo(-s * 0.38, -s * 0.1); ctx.quadraticCurveTo(-s * 0.38, -s * 0.42, 0, -s * 0.42); ctx.quadraticCurveTo(s * 0.38, -s * 0.42, s * 0.38, -s * 0.1); ctx.closePath();
    const g2 = ctx.createLinearGradient(0, -s * 0.42, 0, -s * 0.1); g2.addColorStop(0, Art.shade(base[0], 0.3)); g2.addColorStop(1, base[0]); ctx.fillStyle = g2; ctx.fill(); Art.ink(ctx, s * 0.035);
    // bands + lock
    ctx.fillStyle = type === 'gold' ? '#8a3ad0' : '#4a3a8a';
    ctx.fillRect(-s * 0.25, -s * 0.38, s * 0.07, s * 0.68); ctx.fillRect(s * 0.18, -s * 0.38, s * 0.07, s * 0.68);
    Art.rrect(ctx, -s * 0.08, -s * 0.16, s * 0.16, s * 0.18, s * 0.03); ctx.fillStyle = '#ffd23f'; ctx.fill(); Art.ink(ctx, s * 0.025);
    ctx.restore();
    return c;
  }
  UI.vaultIcon = vaultIcon;
  function renderVaults() {
    const wrap = $('vault-slots'); if (!wrap) return;
    const p = Save.p; wrap.innerHTML = '';
    p.vaults.forEach((v, i) => {
      const el = document.createElement('button'); el.className = 'vslot'; el.dataset.i = i;
      if (!v) { el.classList.add('empty-note'); el.textContent = 'Win a battle to earn a vault'; wrap.appendChild(el); return; }
      el.classList.add('full');
      el.appendChild(vaultIcon(v.type, 96));
      const lbl = document.createElement('div'); lbl.className = 'vlabel';
      if (Save.vaultReady(i)) { el.classList.add('ready'); lbl.innerHTML = '<b>OPEN!</b>'; }
      else if (v.state === 'unlocking') lbl.innerHTML = timeLeft(v.readyAt - Date.now()) + '<br><small>unlocking</small>';
      else lbl.innerHTML = fmtDur(SR.Econ.VAULTS[v.type].time) + '<br><small>' + (Save.vaultUnlocking() ? 'locked' : 'tap to unlock') + '</small>';
      el.appendChild(lbl);
      el.onclick = () => { Au.play('click'); UI.vaultModal(i); };
      wrap.appendChild(el);
    });
  }
  function timeLeft(ms) { return fmtDur(Math.max(0, Math.ceil(ms / 1000))); }
  function fmtDur(sec) { const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60; return h ? `${h}h ${m}m` : m ? `${m}m ${String(s).padStart(2, '0')}s` : `${s}s`; }

  UI.vaultModal = function (i, refresh) {
    const v = Save.p.vaults[i];
    if (!v) { UI.vaultModalSlot = null; if (refresh) UI.closeModal(); return; }
    const V = SR.Econ.VAULTS[v.type], ready = Save.vaultReady(i);
    if (ready && !refresh) { const loot = Save.openVault(i); UI.vaultModalSlot = null; Au.play('open'); UI.showLoot(loot, V.name); UI.refresh(); return; }
    UI.vaultModalSlot = i;
    const gems = Save.gemsToOpen(i);
    const unlocking = v.state === 'unlocking';
    const body = html`<h3>${V.name}</h3><button class="close">✕</button>
      <div style="display:flex;justify-content:center" id="vm-icon"></div>
      <p class="ci-desc" style="text-align:center">Contains about <b>${Math.round(V.cards * (1 + v.arena * 0.3))}</b> cards and <b>${Math.round(V.gold[0] * (1 + v.arena * 0.5))}–${Math.round(V.gold[1] * (1 + v.arena * 0.5))}</b> gold${V.gems ? ` · ${V.gems} gems` : ''}${V.guaranteeRare ? ' · at least one Rare or better' : ''}.</p>
      <p style="text-align:center;font-weight:800">${ready ? 'Ready to open!' : unlocking ? 'Unlocks in ' + timeLeft(v.readyAt - Date.now()) : 'Unlock time: ' + fmtDur(V.time)}</p>
      <div class="modal-actions">
        ${!unlocking && !ready ? `<button class="btn btn-gold" id="vm-start" ${Save.vaultUnlocking() ? 'disabled' : ''}>START UNLOCK</button>` : ''}
        ${!ready ? `<button class="btn btn-green" id="vm-gems" style="flex-direction:row;gap:6px">OPEN NOW <i class="ico gem"></i>${gems}</button>` : `<button class="btn btn-gold" id="vm-open">OPEN</button>`}
      </div>
      ${Save.vaultUnlocking() && !unlocking ? '<p class="muted" style="text-align:center;font-size:12px">Another vault is already unlocking.</p>' : ''}`;
    if (refresh && $('modal').classList.contains('hidden')) { UI.vaultModalSlot = null; return; }
    UI.openModal(body, () => { UI.vaultModalSlot = null; });
    $('vm-icon').appendChild(vaultIcon(v.type, 140));
    if ($('vm-start')) $('vm-start').onclick = () => { if (Save.startUnlock(i)) { Au.play('click'); UI.closeModal(); UI.refresh(); } };
    if ($('vm-gems')) $('vm-gems').onclick = () => {
      if (Save.p.gems < gems) { Au.play('error'); UI.toast('Not enough gems'); return; }
      const loot = Save.openVault(i, true); UI.vaultModalSlot = null; UI.closeModal(); Au.play('open'); UI.showLoot(loot, V.name); UI.refresh();
    };
    if ($('vm-open')) $('vm-open').onclick = () => { const loot = Save.openVault(i); UI.vaultModalSlot = null; UI.closeModal(); Au.play('open'); UI.showLoot(loot, V.name); UI.refresh(); };
  };

  /** Animated reward reveal: gold, then each card, then a summary. */
  UI.showLoot = function (loot, title) {
    if (!loot) return;
    const steps = [];
    steps.push(() => html`<div class="loot-item"><div class="big-gold"><i class="ico coin"></i>+${fmt(loot.gold)}</div>${loot.gems ? `<div class="big-gold" style="font-size:24px"><i class="ico gem"></i>+${loot.gems}</div>` : ''}</div>`);
    loot.items.forEach(it => steps.push(() => html`<div class="loot-item">${cardHTML(it.id, { noLevel: true, big: true })}<div class="cnt">×${it.n}</div>${it.isNew ? '<div class="new">NEW CARD!</div>' : ''}<div class="muted">${CARDS[it.id].name}</div></div>`));
    steps.push(() => html`<div class="loot-sum">${loot.items.map(it => `<div class="mini"><canvas data-portrait="${it.id}" width="70" height="84"></canvas><span>×${it.n}</span></div>`).join('')}</div><p style="text-align:center;font-weight:800;margin-top:12px">+${fmt(loot.gold)} gold${loot.gems ? ` · +${loot.gems} gems` : ''}</p>`);
    let k = 0;
    const show = () => {
      UI.openModal(`<h3>${esc(title)}</h3><div class="loot-stage" id="loot-stage">${steps[k]()}</div><p class="muted" style="text-align:center;font-size:12px">${k < steps.length - 1 ? 'Tap to continue' : ''}</p>${k === steps.length - 1 ? '<div class="modal-actions"><button class="btn btn-gold" id="loot-ok">COLLECT</button></div>' : ''}`, null, true);
      paintPortraits($('modal-box'));
      if (k > 0 && k < steps.length - 1) Au.play('coin');
      if (k === steps.length - 1) $('loot-ok').onclick = () => { Au.play('click'); UI.modalLocked = false; UI.closeModal(); UI.refresh(); };
      else $('modal-box').onclick = () => { $('modal-box').onclick = null; k++; show(); };
    };
    show();
  };

  // ======================= CARDS =======================
  function cardHTML(id, o) {
    o = o || {};
    const c = CARDS[id], pc = Save.p.cards[id], need = Save.need(id);
    const lvl = o.noLevel ? '' : `<span class="lvl">${pc.unlocked ? 'Level ' + pc.level : 'Locked'}</span>`;
    let prog = '';
    if (o.progress && pc.unlocked) {
      if (!need) prog = `<div class="prog full"><i style="width:100%"></i><span>MAX</span></div>`;
      else prog = `<div class="prog ${pc.count >= need.cards ? 'full' : ''}"><i style="width:${Math.min(100, pc.count / need.cards * 100)}%"></i><span>${pc.count}/${need.cards}</span></div>`;
    }
    const up = o.progress && Save.canUpgrade(id) ? '<span class="up-arrow">▲</span>' : '';
    return `<div class="ccard ${pc.unlocked || o.noLevel ? '' : 'locked'}" data-rarity="${c.rarity}" data-id="${id}" ${o.slot != null ? `data-slot="${o.slot}"` : ''}>
      <canvas data-portrait="${id}" width="${o.big ? 200 : 140}" height="${o.big ? 240 : 168}"></canvas><span class="cost">${c.cost}</span>${up}${lvl}${prog}</div>`;
  }
  function paintPortraits(rootEl) {
    rootEl.querySelectorAll('canvas[data-portrait]').forEach(cv => cv.getContext('2d').drawImage(Art.cardPortrait(cv.dataset.portrait, cv.width, cv.height), 0, 0));
  }
  UI.renderCards = function () {
    const p = Save.p;
    $('deck-row').innerHTML = p.deck.map((id, i) => cardHTML(id, { slot: i, progress: true })).join('');
    $('deck-row').classList.toggle('swapping', !!UI.swapIn);
    $('deck-avg').textContent = (p.deck.reduce((a, id) => a + CARDS[id].cost, 0) / p.deck.length).toFixed(1);
    const rest = ORDER.filter(id => !p.deck.includes(id));
    $('coll-grid').innerHTML = rest.map(id => cardHTML(id, { progress: true })).join('') || '<p class="muted">Every card you own is in your deck.</p>';
    $('coll-count').textContent = `(${ORDER.filter(id => p.cards[id].unlocked).length}/${ORDER.length} found)`;
    $('swap-hint').classList.toggle('hidden', !UI.swapIn);
    if (UI.swapIn) $('swap-name').textContent = CARDS[UI.swapIn].name;
    paintPortraits($('tab-cards'));
    document.querySelectorAll('#tab-cards .ccard').forEach(el => el.onclick = () => {
      Au.play('click');
      const id = el.dataset.id;
      if (UI.swapIn && el.dataset.slot != null) {
        const deck = Save.p.deck.slice(); deck[+el.dataset.slot] = UI.swapIn;
        if (Save.setDeck(deck)) { UI.toast(CARDS[UI.swapIn].name + ' added to your deck'); }
        UI.swapIn = null; UI.renderCards(); return;
      }
      UI.cardInfo(id);
    });
  };
  UI.cardInfo = function (id) {
    const c = CARDS[id], pc = Save.p.cards[id], need = Save.need(id), lvl = pc.level, inDeck = Save.p.deck.includes(id);
    const st = (label, base, unit, plain) => {
      if (base == null) return '';
      const now = plain ? base : SR.Data.statAt(base, lvl), nxt = plain ? null : SR.Data.statAt(base, lvl + 1);
      return `<div><span>${label}</span><b>${now}${unit || ''}${need && nxt !== now && nxt != null ? ` <span class="up">+${nxt - now}</span>` : ''}</b></div>`;
    };
    const rows = c.type === 'spell'
      ? st('Damage', c.dmg) + st('Tower damage', Math.round(c.dmg * c.towerPct)) + st('Radius', c.splash, ' tiles', true) + st('Knock-back', 'Yes', '', true)
      : st('Hitpoints', c.hp) + st('Damage', c.dmg) + st('Hit speed', c.hitSpeed, 's', true) + st('Range', c.range < 1 ? 'Melee' : c.range, c.range < 1 ? '' : ' tiles', true)
        + st('Targets', c.targets === 'both' ? 'Air & Ground' : c.targets === 'buildings' ? 'Buildings' : 'Ground', '', true)
        + (c.type === 'building' ? st('Lifetime', c.lifetime, 's', true) : st('Speed', c.speedLabel, '', true))
        + (c.count > 1 ? st('Count', '×' + c.count, '', true) : '') + st('DPS', Math.round(c.dmg / c.hitSpeed), '', true);
    const rar = RARITY[c.rarity];
    const body = html`<button class="close">✕</button>
      <div class="ci-head">${cardHTML(id, {})}<div><h3 style="text-align:left;margin:0">${c.name}</h3>
        <div style="color:${rar.color};font-weight:900">${rar.label}</div><span class="ci-role">${c.role}</span> <span class="ci-role">Cost ${c.cost}</span></div></div>
      <p class="ci-desc">${c.desc}</p>
      <div class="ci-stats">${rows}</div>
      <div class="modal-actions">
        ${pc.unlocked && !inDeck ? '<button class="btn btn-blue" id="ci-use">USE</button>' : ''}
        ${pc.unlocked && need ? `<button class="btn ${Save.canUpgrade(id) ? 'btn-green' : 'btn-grey'}" id="ci-up" style="flex-direction:row;gap:6px">UPGRADE <i class="ico coin"></i>${fmt(need.gold)}</button>` : ''}
      </div>
      ${pc.unlocked && need ? `<p class="muted" style="text-align:center;font-size:12px">Cards ${pc.count}/${need.cards} for level ${lvl + 1}</p>` : pc.unlocked ? '<p style="text-align:center;font-weight:800">Max level!</p>' : `<p style="text-align:center;font-weight:800">Unlocks in ${Art.ARENAS[c.arena].name} (${Art.ARENAS[c.arena].trophies} trophies)</p>`}`;
    UI.openModal(body);
    paintPortraits($('modal-box'));
    if ($('ci-use')) $('ci-use').onclick = () => { UI.swapIn = id; UI.closeModal(); UI.setTab('cards'); };
    if ($('ci-up')) $('ci-up').onclick = () => {
      if (!Save.canUpgrade(id)) { Au.play('error'); UI.toast(pc.count < need.cards ? 'Not enough cards' : 'Not enough gold'); return; }
      const r = Save.upgrade(id); Au.play('upgrade'); SR.Native.vibrate(30);
      UI.toast(`${c.name} upgraded to level ${r.level}! +${r.xp} XP`);
      if (r.ups.length) setTimeout(() => UI.levelUp(r.ups[r.ups.length - 1]), 600);
      UI.cardInfo(id); UI.refresh();
      const box = $('modal-box'); box.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.06)' }, { transform: 'scale(1)' }], { duration: 350 });
    };
  };
  UI.levelUp = function (lvl) {
    UI.openModal(html`<h3>LEVEL UP!</h3><div style="display:flex;justify-content:center"><div class="lvl-badge big"><b>${lvl}</b></div></div>
      <p class="ci-desc" style="text-align:center">Your towers are now level ${Math.min(MAX_LEVEL, lvl)}.<br>Reward: <b>+10 gems</b> and <b>+${100 * lvl} gold</b></p>
      <div class="modal-actions"><button class="btn btn-gold" id="lu-ok">GREAT!</button></div>`);
    Au.play('upgrade');
    $('lu-ok').onclick = () => UI.closeModal();
  };

  // ======================= SHOP =======================
  UI.renderShop = function () {
    renderGift();
    const p = Save.p;
    $('shop-offers').innerHTML = p.shop.offers.map((o, i) => html`<div class="offer ${o.bought ? 'sold' : ''}">
      <canvas data-portrait="${o.id}" width="140" height="168"></canvas><div>${CARDS[o.id].name} ×${o.n}</div>
      <button class="btn btn-green" data-buy="${i}" ${o.bought ? 'disabled' : ''}>${o.bought ? 'SOLD' : `<i class="ico coin"></i>${fmt(o.price)}`}</button></div>`).join('');
    $('shop-vaults').innerHTML = ['silver', 'gold'].map(t => html`<div class="offer"><div data-vault="${t}"></div><div>${SR.Econ.VAULTS[t].name}</div>
      <button class="btn btn-purple" data-vbuy="${t}"><i class="ico gem"></i>${t === 'silver' ? 30 : 90}</button></div>`).join('');
    $('shop-gold').innerHTML = [[10, 120], [50, 700], [200, 3200]].map(([g, gold]) => html`<div class="offer"><div class="big-gold" style="font-size:20px"><i class="ico coin"></i>${fmt(gold)}</div>
      <button class="btn btn-purple" data-ex="${g}"><i class="ico gem"></i>${g}</button></div>`).join('');
    paintPortraits($('tab-shop'));
    document.querySelectorAll('[data-vault]').forEach(el => el.appendChild(vaultIcon(el.dataset.vault, 90)));
    document.querySelectorAll('[data-buy]').forEach(b => b.onclick = () => {
      const o = Save.p.shop.offers[+b.dataset.buy];
      if (Save.buyOffer(+b.dataset.buy)) { Au.play('coin'); UI.toast(`Bought ${o.n}× ${CARDS[o.id].name}`); UI.refresh(); } else { Au.play('error'); UI.toast('Not enough gold'); }
    });
    document.querySelectorAll('[data-vbuy]').forEach(b => b.onclick = () => {
      const t = b.dataset.vbuy;
      UI.confirm(`Buy a ${SR.Econ.VAULTS[t].name} for ${t === 'silver' ? 30 : 90} gems?`, () => {
        const loot = Save.buyVaultWithGems(t);
        if (loot) { Au.play('open'); UI.showLoot(loot, SR.Econ.VAULTS[t].name); UI.refresh(); } else { Au.play('error'); UI.toast('Not enough gems'); }
      });
    });
    document.querySelectorAll('[data-ex]').forEach(b => b.onclick = () => {
      const g = +b.dataset.ex;
      UI.confirm(`Exchange ${g} gems for gold?`, () => { const r = Save.exchangeGems(g); if (r) { Au.play('coin'); UI.toast(`+${fmt(r)} gold`); UI.refresh(); } else { Au.play('error'); UI.toast('Not enough gems'); } });
    });
  };
  function renderGift() {
    const ms = Save.giftReadyIn();
    $('gift-status').textContent = ms > 0 ? 'Next drop in ' + timeLeft(ms) : 'Ready! Gold and cards inside.';
    $('gift-btn').disabled = ms > 0;
  }

  // ======================= QUESTS =======================
  UI.renderQuests = function () {
    const p = Save.p;
    const mid = new Date(); mid.setHours(24, 0, 0, 0);
    $('quest-reset').textContent = '· new in ' + timeLeft(mid - Date.now());
    $('quest-list').innerHTML = p.quests.list.map((q, i) => {
      const d = Save.questDef(q.id), done = q.progress >= d.goal;
      return html`<div class="row ${q.claimed ? 'done' : ''}"><div class="grow"><div class="t">${d.text}</div>
        <div class="pbar"><i style="width:${q.progress / d.goal * 100}%"></i><span>${fmt(q.progress)} / ${fmt(d.goal)}</span></div>
        <div class="rw"><span><i class="ico coin"></i> ${d.gold}</span><span><i class="ico gem"></i> ${d.gems}</span><span>+${d.xp} XP</span></div></div>
        <button class="btn btn-small ${done && !q.claimed ? 'btn-green' : 'btn-grey'}" data-q="${i}" ${done && !q.claimed ? '' : 'disabled'}>${q.claimed ? 'DONE' : 'CLAIM'}</button></div>`;
    }).join('');
    $('ach-list').innerHTML = Save.achievementList().map(a => html`<div class="row ${a.claimed ? 'done' : ''}"><div class="grow"><div class="t">${a.text}</div><div class="d">${a.desc}</div>
        <div class="rw"><span><i class="ico gem"></i> ${a.gems}</span></div></div>
        <button class="btn btn-small ${a.done && !a.claimed ? 'btn-green' : 'btn-grey'}" data-a="${a.id}" ${a.done && !a.claimed ? '' : 'disabled'}>${a.claimed ? 'DONE' : 'CLAIM'}</button></div>`).join('');
    document.querySelectorAll('[data-q]').forEach(b => b.onclick = () => { const r = Save.claimQuest(+b.dataset.q); if (r) { Au.play('coin'); UI.toast(`+${r.gold} gold · +${r.gems} gems · +${r.xp} XP`); if (r.ups.length) UI.levelUp(r.ups[r.ups.length - 1]); UI.refresh(); } });
    document.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { const a = Save.claimAchievement(b.dataset.a); if (a) { Au.play('coin'); UI.toast(`${a.text}: +${a.gems} gems`); UI.refresh(); } });
  };

  // ======================= PROFILE =======================
  UI.renderProfile = function () {
    const p = Save.p, st = p.stats;
    $('pf-level').textContent = p.level; $('pf-name').textContent = p.name;
    const fav = Object.entries(st.cardUse).sort((a, b) => b[1] - a[1])[0];
    const stats = [['Trophies', fmt(p.trophies)], ['Best', fmt(p.maxTrophies)], ['Battles', st.battles], ['Wins', st.wins], ['Losses', st.losses], ['Win rate', st.battles ? Math.round(st.wins / st.battles * 100) + '%' : '–'],
      ['3-crown wins', st.threeCrowns], ['Towers', st.towers], ['Cards played', fmt(st.played)], ['Damage', fmt(st.dmg)], ['Favourite', fav ? CARDS[fav[0]].name : '–'], ['King level', p.level]];
    $('pf-stats').innerHTML = stats.map(([k, v]) => `<div class="stat"><b>${v}</b><span>${k}</span></div>`).join('');
    const cur = Save.arenaIndex();
    $('road').innerHTML = Art.ARENAS.map((A, i) => {
      const unlocks = ORDER.filter(id => CARDS[id].arena === i).map(id => CARDS[id].name);
      return html`<div class="row ${i === cur ? 'cur' : ''}" ${p.maxTrophies < A.trophies ? 'style="opacity:.6"' : ''}><canvas data-arena="${i}" width="56" height="76"></canvas><div class="grow">
        <div class="t">Arena ${i + 1}: ${A.name}</div><div class="d"><i class="ico trophy sm"></i> ${A.trophies}+ ${p.maxTrophies >= A.trophies ? '· unlocked' : '· locked'}</div>
        ${unlocks.length ? `<div class="d">Unlocks: ${unlocks.join(', ')}</div>` : ''}</div></div>`;
    }).join('');
    document.querySelectorAll('[data-arena]').forEach(cv => cv.getContext('2d').drawImage(UI['arenaPrev' + cv.dataset.arena] || Art.arenaPreview(Art.ARENAS[+cv.dataset.arena], 300, 420), 0, 0, 56, 76));
    $('history').innerHTML = p.history.length ? p.history.map(h => html`<div class="row hist"><div class="res ${h.result}">${h.result.toUpperCase()}</div><div class="grow"><div class="t">vs ${esc(h.opp)}</div>
      <div class="d">${h.mode === 'online' ? 'Online' : 'Practice'} · ${h.crowns[h.me]}–${h.crowns[1 - h.me]} crowns · ${new Date(h.at).toLocaleDateString()}</div></div>
      <b style="color:${h.trophies >= 0 ? '#ffd76a' : '#ff8a8a'}">${h.trophies > 0 ? '+' : ''}${h.trophies}</b></div>`).join('') : '<p class="muted">No battles yet. Go win one!</p>';
  };
  UI.rename = function () {
    UI.openModal(html`<h3>Your name</h3><button class="close">✕</button><input class="field" id="rn-in" maxlength="16" value="${esc(Save.p.name)}">
      <div class="modal-actions"><button class="btn btn-gold" id="rn-ok">SAVE</button></div>`);
    $('rn-ok').onclick = () => { const v = $('rn-in').value.trim().replace(/[<>]/g, ''); if (v.length >= 3) { Save.p.name = v; Save.save(); UI.closeModal(); UI.refresh(); } else UI.toast('At least 3 characters'); };
  };

  // ======================= SETTINGS =======================
  UI.settings = function () {
    const s = Save.p.settings, info = SR.Native.info();
    const tg = (id, on, label) => `<div class="setting"><span>${label}</span><button class="toggle ${on ? 'on' : ''}" id="${id}"></button></div>`;
    UI.openModal(html`<h3>Settings</h3><button class="close">✕</button>
      ${tg('st-music', s.music, 'Music')}${tg('st-sfx', s.sfx, 'Sound effects')}${tg('st-vib', s.vibrate, 'Vibration')}
      <div class="setting" style="flex-direction:column;align-items:stretch;gap:6px"><span>Online server address</span><input class="field" id="st-server" placeholder="wss://your-server.example" value="${esc(s.server || '')}"></div>
      <div class="setting"><span>Version</span><span class="muted">${esc(info.versionName)}</span></div>
      <div class="modal-actions">
        <button class="btn btn-blue btn-small" id="st-update">CHECK FOR UPDATES</button>
        <button class="btn btn-grey btn-small" id="st-help">HOW TO PLAY</button>
        ${UI.isWebInstallable ? '<button class="btn btn-green btn-small" id="st-install">ADD TO HOME SCREEN</button>' : ''}
        <button class="btn btn-red btn-small" id="st-reset">RESET PROGRESS</button>
      </div>
      <p class="muted" style="text-align:center;font-size:11px;margin-top:12px">SIK ROYAL · original game · all art and audio generated in-game</p>`, () => { s.server = ($('st-server') || {}).value ? $('st-server').value.trim() : s.server; Save.save(); });
    const bind = (id, key, fn) => $(id).onclick = () => { s[key] = !s[key]; $(id).classList.toggle('on', s[key]); Au.play('tab'); if (fn) fn(s[key]); Save.save(); };
    bind('st-music', 'music', on => Au.setMusic(on)); bind('st-sfx', 'sfx', on => Au.setSfx(on)); bind('st-vib', 'vibrate', on => on && SR.Native.vibrate(40));
    $('st-server').onchange = () => { s.server = $('st-server').value.trim(); Save.save(); };
    $('st-update').onclick = () => { Au.play('click'); UI.toast('Checking for updates…'); SR.Native.checkUpdate(true); };
    $('st-help').onclick = () => UI.howToPlay();
    if ($('st-install')) $('st-install').onclick = () => UI.installHelp(false);
    $('st-reset').onclick = () => UI.confirm('Erase ALL progress (cards, trophies, gold)? This cannot be undone.', () => { Save.reset(); UI.toast('Progress reset'); UI.setTab('home'); }, 'ERASE');
  };
  UI.howToPlay = function (then) {
    UI.openModal(html`<h3>How to play</h3><button class="close">✕</button>
      <div class="list" style="font-size:14px">
        <div class="row"><div class="grow"><div class="t">1 · Drag a card onto your side</div><div class="d">Or tap a card, then tap the battlefield. Each card costs energy (pink). Energy refills by itself.</div></div></div>
        <div class="row"><div class="grow"><div class="t">2 · Troops fight on their own</div><div class="d">They walk down a lane, cross a bridge and attack what's in reach. Stonehorn only hits buildings.</div></div></div>
        <div class="row"><div class="grow"><div class="t">3 · Destroy towers to earn crowns</div><div class="d">Most crowns after 3 minutes wins. Destroy the central Beacon tower for an instant 3-crown victory.</div></div></div>
        <div class="row"><div class="grow"><div class="t">4 · Defend, then counter-attack</div><div class="d">Troops that survive a defence make a great push. In the last minute energy flows twice as fast.</div></div></div>
      </div><div class="modal-actions"><button class="btn btn-gold" id="htp-ok">GOT IT</button></div>`, then);
    $('htp-ok').onclick = () => UI.closeModal();
  };

  // ======================= MODAL / TOAST =======================
  UI.openModal = function (inner, onClose, locked) {
    const m = $('modal'), box = $('modal-box');
    if (UI._onClose && UI._onClose !== onClose) { const f = UI._onClose; UI._onClose = null; f(); }
    box.onclick = null; box.innerHTML = inner; m.classList.remove('hidden');
    UI._onClose = onClose || null; UI.modalLocked = !!locked;
    const c = box.querySelector('.close'); if (c) c.onclick = () => { Au.play('tab'); UI.closeModal(); };
  };
  UI.closeModal = function () {
    $('modal').classList.add('hidden'); $('modal-box').onclick = null; UI.modalLocked = false;
    const f = UI._onClose; UI._onClose = null; if (f) f();
  };
  UI.confirm = function (text, yes, yesLabel) {
    UI.openModal(html`<h3>Are you sure?</h3><p class="ci-desc" style="text-align:center">${text}</p>
      <div class="modal-actions"><button class="btn btn-grey" id="cf-no">CANCEL</button><button class="btn ${yesLabel ? 'btn-red' : 'btn-green'}" id="cf-yes">${yesLabel || 'YES'}</button></div>`);
    $('cf-no').onclick = () => UI.closeModal();
    $('cf-yes').onclick = () => { UI.closeModal(); yes(); };
  };
  UI.toast = function (msg) { const t = $('toast'); t.textContent = msg; t.classList.remove('show'); void t.offsetWidth; t.classList.add('show'); };

  // ======================= MATCH FLOW =======================
  const TIPS = ['Stonehorn ignores troops. Swarm it with Mudlings!', 'Place Thorn Spire in the middle to pull attackers away from your towers.', 'Gearwing flies: Mudlings and Stonehorn can\'t hit it.', 'Comet Strike knocks small troops back. Great against Mudlings.', 'Spark Bolt lands instantly: perfect against Mudlings and Glimmerbats.', 'Ironguard is a cheap wall: put it in front of your Flare Twins.', 'In the last minute you get 2× energy. Save up for a big push!', 'Destroying the Beacon (king) tower wins instantly with 3 crowns.', 'Hitting the Beacon early wakes it up. Careful with spells!'];
  UI.startPractice = function () {
    if (!Save.p.tutorialDone) { Save.p.tutorialDone = true; Save.save(); UI.howToPlay(() => UI.startPractice()); return; }
    const p = Save.p, ai = Save.arenaIndex();
    const pool = ORDER.filter(id => CARDS[id].arena <= ai);
    const oppDeck = pool.slice().sort(() => Math.random() - 0.5).slice(0, SR.Data.DECK_SIZE);
    const avg = Math.round(Save.avgDeckLevel());
    const oppLevels = { cards: Object.fromEntries(ORDER.map(id => [id, Math.max(1, Math.min(MAX_LEVEL, avg + (Math.random() < 0.3 ? 1 : 0) - (Math.random() < 0.3 ? 1 : 0)))])), tower: Save.towerLevel() };
    const opp = { name: Save.botName(), trophies: Math.max(0, p.trophies + Math.round((Math.random() - 0.5) * 60)) };
    UI.matchmaking(opp, () => SR.Battle.start({
      mode: 'practice', me: 0, deck: p.deck.slice(), levels: Save.levelsForMatch(), oppDeck, oppLevels, oppName: opp.name, oppTrophies: opp.trophies,
      arena: ai, difficulty: Math.min(0.95, 0.35 + p.trophies / 1200), onEnd: UI.showResult,
    }));
  };
  UI.matchmaking = function (opp, go) {
    UI.show('mm'); Au.stopTheme();
    $('mm-title').textContent = 'Searching for an opponent…';
    $('mm-vs').classList.add('hidden'); $('mm-cancel').classList.remove('hidden');
    document.querySelector('.mm-spinner').classList.remove('hidden');
    $('mm-tip').textContent = 'Tip: ' + TIPS[Math.floor(Math.random() * TIPS.length)];
    clearTimeout(UI._mmT);
    const reveal = () => {
      $('mm-title').textContent = 'Opponent found!';
      document.querySelector('.mm-spinner').classList.add('hidden'); $('mm-cancel').classList.add('hidden');
      $('vs-me').textContent = Save.p.name; $('vs-me-t').textContent = '🏆 ' + Save.p.trophies;
      $('vs-opp').textContent = opp.name; $('vs-opp-t').textContent = '🏆 ' + opp.trophies;
      $('mm-vs').classList.remove('hidden'); Au.play('alert');
      UI._mmT = setTimeout(() => { UI.show('battle'); go(); }, 1800);
    };
    if (opp) UI._mmT = setTimeout(reveal, 1200 + Math.random() * 1200);
    UI._mmReveal = reveal;
  };
  UI.cancelMatchmaking = function () {
    clearTimeout(UI._mmT); Au.play('click');
    if (SR.Net.status !== 'idle') SR.Net.cancel();
    UI.enterMenu();
  };
  UI.confirmForfeit = function () {
    UI.confirm('Leave the battle? It will count as a loss.', () => SR.Battle.forfeit(), 'LEAVE');
  };

  UI.startOnline = function () {
    UI.openModal(html`<h3>Online 1v1</h3><button class="close">✕</button>
      <p class="ci-desc">Play a friend on any phone (iPhone or Android), or a random opponent.</p>
      <div style="display:flex;flex-direction:column;gap:10px;margin-top:6px">
        <button class="btn btn-gold" id="on-host">PLAY A FRIEND: GET A CODE</button>
        <div style="display:flex;gap:8px"><input class="field" id="on-code" inputmode="numeric" maxlength="5" placeholder="Friend's code" style="flex:1;text-align:center;font-size:20px;letter-spacing:4px">
          <button class="btn btn-blue" id="on-join">JOIN</button></div>
        <button class="btn btn-grey" id="on-random">RANDOM OPPONENT</button>
      </div>`);
    $('on-host').onclick = () => { UI.closeModal(); UI.goOnline('host'); };
    $('on-join').onclick = () => { const v = $('on-code').value.replace(/\D/g, ''); if (v.length < 4) { UI.toast('Enter the 4-digit code'); return; } UI.closeModal(); UI.goOnline('join', v); };
    $('on-random').onclick = () => { UI.closeModal(); UI.goOnline('random'); };
  };

  UI.goOnline = async function (kind, code) {
    const url = ((Save.p.settings.server || '').trim()) || SR.SERVER_URL;
    UI.matchmaking(null, null);
    $('mm-title').textContent = 'Connecting… (first connection can take up to a minute)';
    const Net = SR.Net;
    Net.on('queued', () => ($('mm-title').textContent = 'Searching for an opponent…'));
    Net.on('room', m => { $('mm-title').innerHTML = 'Your code: <b style="font-size:1.6em;letter-spacing:6px">' + m.code + '</b><br>Tell your friend to tap ONLINE 1v1 → JOIN'; });
    Net.on('match', m => {
      const opp = { name: m.names[1 - m.you], trophies: m.trophies[1 - m.you] };
      UI._mmReveal && (UI._mmReveal = null);
      $('mm-title').textContent = 'Opponent found!';
      document.querySelector('.mm-spinner').classList.add('hidden'); $('mm-cancel').classList.add('hidden');
      $('vs-me').textContent = Save.p.name; $('vs-me-t').textContent = '🏆 ' + Save.p.trophies;
      $('vs-opp').textContent = opp.name; $('vs-opp-t').textContent = '🏆 ' + opp.trophies;
      $('mm-vs').classList.remove('hidden'); Au.play('alert');
      setTimeout(() => {
        UI.show('battle');
        const state = SR.Sim.createMatch({ seed: m.seed, decks: m.decks, levels: m.levels });
        SR.Battle.start({ mode: 'online', me: m.you, state, oppName: opp.name, oppTrophies: opp.trophies, arena: m.arena || 0, net: Net, onEnd: res => { Net.close(); UI.showResult(res); } });
      }, 1500);
    });
    Net.on('end', m => { const B = SR.Battle; if (B.active && !B.ended) { B.s.phase = 'ended'; B.s.winner = m.winner; B.onEnd({ winner: m.winner, reason: m.reason }); } });
    Net.on('lost', () => { if (SR.Battle.active && !SR.Battle.ended) { UI.toast('Connection lost'); SR.Battle.s.phase = 'ended'; SR.Battle.onEnd({ winner: 1 - SR.Battle.me, reason: 'disconnect' }); } });
    Net.on('error', m => { UI.toast(m.message || 'Server error'); if (!SR.Battle.active) { Net.close(); UI.enterMenu(); } });
    try { await Net.connect(url); if (kind === 'random') Net.queue(); else Net.room(kind === 'join' ? code : ''); }
    catch (e) { UI.enterMenu(); UI.toast(e.message + ' (' + url + ')'); }
  };

  // ======================= RESULT =======================
  UI.showResult = function (res) {
    SR.Battle.stop();
    const r = Save.applyResult(res);
    UI.lastResult = r;
    UI.show('result');
    const t = $('res-title');
    t.textContent = r.draw ? 'DRAW' : r.win ? 'VICTORY' : 'DEFEAT';
    t.className = 'res-title ' + (r.win ? 'win' : r.draw ? '' : 'loss');
    $('res-crowns').innerHTML = [0, 1, 2].map(i => `<i class="ico crown ${i < res.crowns[res.me] ? '' : 'off'}" style="animation-delay:${0.2 + i * 0.2}s"></i>`).join('');
    $('res-me').textContent = Save.p.name; $('res-opp').textContent = res.oppName + ` (${res.crowns[1 - res.me]}★)`;
    const rows = [];
    rows.push(`<div class="reward"><i class="ico trophy"></i>Trophies<b style="color:${r.trophies >= 0 ? '#ffd76a' : '#ff8a8a'}">${r.trophies > 0 ? '+' : ''}${r.trophies}</b></div>`);
    rows.push(`<div class="reward"><i class="ico coin"></i>Gold<b>+${r.gold}</b></div>`);
    rows.push(`<div class="reward"><span class="lvl-badge"><b>${Save.p.level}</b></span>Experience<b>+${r.xp} XP</b></div>`);
    if (r.vault) rows.push(`<div class="reward"><span data-vicon="${r.vault.type}"></span>${SR.Econ.VAULTS[r.vault.type].name}<b>NEW!</b></div>`);
    else if (r.win) rows.push(`<div class="reward" style="opacity:.7">Vault slots are full: open a vault to earn more</div>`);
    if (r.newArena != null) rows.push(`<div class="reward" style="border-color:#ffd76a"><i class="ico trophy"></i>New arena: ${Art.ARENAS[r.newArena].name}!<b>★</b></div>`);
    r.newCards.forEach(id => rows.push(`<div class="reward" style="border-color:#3fe0c5">New card unlocked: ${CARDS[id].name}!<b>★</b></div>`));
    $('res-rewards').innerHTML = rows.join('');
    [...$('res-rewards').children].forEach((el, i) => (el.style.animationDelay = (0.4 + i * 0.15) + 's'));
    document.querySelectorAll('[data-vicon]').forEach(el => { const c = vaultIcon(el.dataset.vicon, 40); c.style.width = '28px'; el.appendChild(c); });
    if (r.vault) UI.pendingVaultAnim = r.vault.slot;
  };
  UI.afterResult = function () {
    const r = UI.lastResult; UI.lastResult = null;
    UI.setTab('home'); UI.enterMenu();
    if (!r) return;
    if (r.ups.length) UI.levelUp(r.ups[r.ups.length - 1]);
    else if (r.newArena != null) {
      const A = Art.ARENAS[r.newArena];
      UI.openModal(html`<h3>New Arena!</h3><div style="display:flex;justify-content:center"><canvas id="na-cv" width="180" height="252" style="border-radius:12px;border:3px solid #1b0f2e"></canvas></div>
        <p class="ci-desc" style="text-align:center">Welcome to <b>${A.name}</b>!${r.newCards.length ? ' You unlocked <b>' + r.newCards.map(id => CARDS[id].name).join(', ') + '</b>.' : ''}</p>
        <div class="modal-actions"><button class="btn btn-gold" id="na-ok">LET'S GO</button></div>`);
      $('na-cv').getContext('2d').drawImage(UI['arenaPrev' + r.newArena], 0, 0, 180, 252);
      Au.play('upgrade'); $('na-ok').onclick = () => UI.closeModal();
    }
  };

  // ======================= UPDATES (from the Android shell) =======================
  UI.onUpdateEvent = function (d) {
    if (!d) return;
    if (d.status === 'available') {
      const m = d.manifest;
      UI.openModal(html`<div class="update-box"><h3>Update available!</h3>
        <p style="text-align:center;font-weight:800">SIK ROYAL ${esc(m.version)}</p>
        <ul class="chlog">${(m.changelog || []).map(c => `<li>${esc(c)}</li>`).join('')}</ul>
        <div class="upbar hidden" id="up-bar"><i id="up-fill"></i></div><p class="muted" id="up-msg" style="text-align:center;font-size:12px"></p>
        <div class="modal-actions" id="up-actions">${d.mandatory ? '' : '<button class="btn btn-grey" id="up-later">LATER</button>'}<button class="btn btn-green" id="up-go">UPDATE</button></div></div>`, null, true);
      if ($('up-later')) $('up-later').onclick = () => { UI.modalLocked = false; UI.closeModal(); };
      $('up-go').onclick = () => { $('up-actions').classList.add('hidden'); $('up-bar').classList.remove('hidden'); $('up-msg').textContent = 'Downloading…'; SR.Native.downloadUpdate(); };
    } else if (d.status === 'progress') {
      if ($('up-fill')) { $('up-fill').style.width = Math.round(d.p * 100) + '%'; $('up-msg').textContent = 'Downloading… ' + Math.round(d.p * 100) + '%'; }
    } else if (d.status === 'ready') {
      if ($('up-msg')) { $('up-msg').textContent = 'Verified. Installing…'; }
      SR.Native.installUpdate();
    } else if (d.status === 'needPermission') {
      if ($('up-msg')) $('up-msg').textContent = 'Allow SIK ROYAL to install updates, then press UPDATE again.';
      if ($('up-actions')) { $('up-actions').classList.remove('hidden'); $('up-go').textContent = 'UPDATE'; }
      SR.Native.openUnknownSources();
    } else if (d.status === 'error') {
      if ($('up-msg') && !$('modal').classList.contains('hidden')) { $('up-msg').textContent = d.message; $('up-actions') && $('up-actions').classList.remove('hidden'); }
      else if (d.manual) UI.toast('Update check failed: ' + d.message);
    } else if (d.status === 'uptodate') { if (d.manual) UI.toast('You have the latest version (' + d.version + ')'); }
    else if (d.status === 'unavailable') { if (d.message) UI.toast(d.message); }
    else if (d.status === 'installFailed') { if ($('up-msg')) { $('up-msg').textContent = d.message; $('up-actions') && $('up-actions').classList.remove('hidden'); } UI.modalLocked = false; }
  };

  // ======================= Android hooks =======================
  SR.onBack = function () {
    if (!$('modal').classList.contains('hidden')) { if (!UI.modalLocked) UI.closeModal(); return true; }
    if (UI.screen === 'battle') { UI.confirmForfeit(); return true; }
    if (UI.screen === 'mm') { UI.cancelMatchmaking(); return true; }
    if (UI.screen === 'result') { UI.afterResult(); return true; }
    if (UI.screen === 'menu' && UI.tab !== 'home') { UI.setTab('home'); return true; }
    return false;
  };
  SR.onPause = function () { Au.suspend(); Save.save(); };
  SR.onResume = function () { Au.resume(); if (UI.screen === 'menu') { UI.refresh(); SR.Native.checkUpdate(false); } };

  // ======================= WEB APP (iPhone / browser) =======================
  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = navigator.standalone === true || (root.matchMedia && root.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches);
  UI.isWebInstallable = !SR.Native.available && !standalone;
  if (!SR.Native.available && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === '127.0.0.1' || location.hostname === 'localhost')) {
    root.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => { }));
  }
  root.addEventListener('beforeinstallprompt', e => { e.preventDefault(); UI._installEvt = e; });
  // iOS: stop pinch-zoom and double-tap zoom inside the game.
  document.addEventListener('gesturestart', e => e.preventDefault());
  let lastTouch = 0;
  document.addEventListener('touchend', e => { const n = Date.now(); if (n - lastTouch < 300 && e.target.closest && !e.target.closest('input')) e.preventDefault(); lastTouch = n; }, { passive: false });

  UI.installHelp = function (auto) {
    if (UI._installEvt) { const ev = UI._installEvt; UI._installEvt = null; ev.prompt(); return; }
    const share = '<svg width="22" height="22" viewBox="0 0 24 24" style="vertical-align:-5px"><path d="M12 3v12M7 8l5-5 5 5" stroke="#7fb6ff" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M6 11H5v10h14V11h-1" stroke="#7fb6ff" stroke-width="2.2" fill="none" stroke-linejoin="round"/></svg>';
    const steps = isIOS
      ? `<div class="row"><div class="grow"><div class="t">1 · Open this page in Safari</div><div class="d">The install option is in Safari's Share menu.</div></div></div>
         <div class="row"><div class="grow"><div class="t">2 · Tap Share ${share}</div><div class="d">At the bottom of the screen (on iPad: top right).</div></div></div>
         <div class="row"><div class="grow"><div class="t">3 · Tap "Add to Home Screen"</div><div class="d">Scroll down in the menu if you don't see it, then tap Add.</div></div></div>
         <div class="row"><div class="grow"><div class="t">4 · Open SIK ROYAL from the home screen</div><div class="d">Full screen, works offline, and updates itself.</div></div></div>`
      : `<div class="row"><div class="grow"><div class="t">Open the browser menu ⋮</div><div class="d">Choose "Install app" or "Add to Home screen".</div></div></div>`;
    UI.openModal(`<h3>Install SIK ROYAL</h3><button class="close">✕</button><div class="list" style="font-size:14px">${steps}</div>
      <div class="modal-actions"><button class="btn btn-gold" id="ins-ok">${auto ? 'LATER' : 'OK'}</button></div>`);
    $('ins-ok').onclick = () => UI.closeModal();
  };
  UI.maybeSuggestInstall = function () {
    if (!UI.isWebInstallable || !isIOS || UI._suggested) return;
    UI._suggested = true;
    try { if (sessionStorage.getItem('sr-ins')) return; sessionStorage.setItem('sr-ins', '1'); } catch (e) { }
    setTimeout(() => UI.installHelp(true), 600);
  };

  SR.UI = UI;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', UI.boot); else UI.boot();
})(typeof self !== 'undefined' ? self : this);
