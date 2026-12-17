/* SIK ROYAL — online client (deterministic lockstep, server-authoritative).
 * The server (server/index.js) runs the very same sim.js. Clients only send *requests*
 * ("play card X at x,y"); the server validates them against its own state, stamps them with
 * the tick they take effect on, and broadcasts them. Clients may only simulate up to the tick
 * the server has confirmed, compare state hashes, and pull a full snapshot if they ever drift. */
(function (root) {
  'use strict';
  const SR = root.SR = root.SR || {};

  // Public match server built into the game (Settings can still override it).
  SR.SERVER_URL = 'wss://sikroyal-server.onrender.com';

  const Net = {
    ws: null, status: 'idle', handlers: {}, match: null, url: '', retry: 0,

    on(t, fn) { this.handlers[t] = fn; },
    emit(t, d) { if (this.handlers[t]) this.handlers[t](d); },

    connect(url) {
      return new Promise((resolve, reject) => {
        let ws;
        try { ws = new WebSocket(url); } catch (e) { reject(new Error('Invalid server address')); return; }
        this.url = url; this.ws = ws; this.status = 'connecting';
        const to = setTimeout(() => { try { ws.close(); } catch (e) { } reject(new Error('Server did not answer')); }, this.match ? 6000 : 75000);
        ws.onopen = () => {
          clearTimeout(to); this.status = 'online';
          const p = SR.Save.p;
          this.send({ t: 'hello', v: 1, deviceId: Net.deviceId(), name: p.name, trophies: p.trophies, deck: p.deck });
          resolve();
        };
        ws.onerror = () => { clearTimeout(to); if (this.status === 'connecting') reject(new Error('Could not connect')); };
        ws.onclose = () => { this.status = 'idle'; this.emit('closed'); if (this.match && !this.match.over) this.tryResume(); };
        ws.onmessage = ev => { let m; try { m = JSON.parse(ev.data); } catch (e) { return; } this.onMessage(m); };
      });
    },
    send(m) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); },
    deviceId() { const p = SR.Save.p; if (!p.deviceId) { p.deviceId = 'd' + Math.random().toString(36).slice(2) + Date.now().toString(36); SR.Save.save(); } return p.deviceId; },

    queue() { this.send({ t: 'queue', deck: SR.Save.p.deck }); },
    room(code) { this.send({ t: 'room', code: code || '', deck: SR.Save.p.deck }); },
    cancel() { this.send({ t: 'cancel' }); this.close(); },
    close() { this.match = null; if (this.ws) { try { this.ws.close(); } catch (e) { } } this.ws = null; },
    sendPlay(card, x, y) { this.send({ t: 'play', card, x, y }); },
    requestSnapshot() { if (!this._snapPending) { this._snapPending = true; this.send({ t: 'snapshot' }); setTimeout(() => (this._snapPending = false), 1500); } },
    forfeit() { this.send({ t: 'forfeit' }); },

    async tryResume() {
      const m = this.match; if (!m) return;
      this.emit('reconnecting');
      for (let i = 0; i < 8 && this.match; i++) {
        await new Promise(r => setTimeout(r, 1000 + i * 500));
        try { await this.connect(this.url); this.send({ t: 'resume', matchId: m.id, token: m.token }); return; } catch (e) { /* keep trying */ }
      }
      this.emit('lost');
    },

    onMessage(m) {
      const B = SR.Battle;
      switch (m.t) {
        case 'queued': this.emit('queued', m); break;
        case 'room': this.emit('room', m); break;
        case 'match':
          this.match = { id: m.matchId, token: m.token, you: m.you, over: false };
          this.emit('match', m);
          break;
        case 'tick': if (B.active) B.setAllowedTick(m.tick); break;
        case 'cmd': if (B.active) B.pushCommand(m); break;
        case 'hash': if (B.active) B.pushHash(m.tick, m.hash); break;
        case 'snap': if (B.active) { B.loadSnapshot(m.state); B.setAllowedTick(m.tick); } this._snapPending = false; break;
        case 'reject': if (B.active) { SR.Audio.play('error'); B.toast(m.reason || 'Not allowed'); } break;
        case 'oppDisconnected': if (B.active) B.toast('Opponent disconnected… waiting ' + m.grace + 's'); break;
        case 'oppReconnected': if (B.active) B.toast('Opponent reconnected'); break;
        case 'resumed': this.emit('resumed', m); break;
        case 'end': if (this.match) this.match.over = true; this.emit('end', m); break;
        case 'error': this.emit('error', m); break;
      }
    },
  };
  SR.Net = Net;
})(typeof self !== 'undefined' ? self : this);
