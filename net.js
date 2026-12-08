/* =========================================================
   net.js — غرف لعب أونلاين لكل ألعاب أركيد
   بدون حساب وبدون سيرفر: PeerJS بسيرفر عام مجاني
   الاستخدام:
     <script src="https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js"></script>
     <script src="net.js"></script>
   المضيف: Rooms.create({ name, maxPlayers, onStatus, onError, onPlayers, onMessage, onStart, onClosed })
   الضيف:  Rooms.join({ code, name, onStatus, onError, onMessage, onStart, onClosed })
   بعد كده: Rooms.start(data) من المضيف، Rooms.send(data) من أي حد، Rooms.leave() في الآخر
   ========================================================= */
(function (global) {
  var PREFIX = 'arkeed-room-';
  var T = {
    creating: 'بجهّز الغرفة...',
    joining: 'بدخل الغرفة...',
    lobby: 'في انتظار اللاعبين',
    playing: 'اللعبة شغالة',
    full: 'الغرفة مليانة',
    noRoom: 'مفيش غرفة بالكود ده',
    codeTaken: 'الكود مستعمل، بجرّب كود تاني',
    noNet: 'مفيش نت أو السيرفر مش متاح',
    hostLeft: 'المضيف قفل الغرفة',
    connLost: 'الاتصال اتقطع',
    noRelay: 'الخدمة مش محمّلة — اتأكد من النت',
    generic: 'حصلت مشكلة في الاتصال'
  };

  function now() { return Date.now(); }

  var Rooms = {
    TEXTS: T,
    peer: null,
    hostConn: null,
    guests: [],
    isHost: false,
    code: null,
    myId: null,
    myName: '',
    status: 'idle',          // idle | creating | joining | lobby | playing | failed | closed
    players: [],
    maxPlayers: 4,
    onStatus: null, onError: null, onPlayers: null,
    onMessage: null, onStart: null, onClosed: null,
    _lastRx: 0, _hb: null, _watch: null, _joinTimer: null, _tries: 0, _closedByMe: false,

    /* ---------- أدوات ---------- */
    makeCode: function () {
      var c = '';
      for (var i = 0; i < 5; i++) c += String(Math.floor(Math.random() * 10));
      return c;
    },
    roomId: function (code) { return PREFIX + code; },
    isOpen: function () { return this.status === 'lobby' || this.status === 'playing'; },
    playerCount: function () { return this.isHost ? this.players.length : this.players.length; },

    _set: function (st, note) {
      this.status = st;
      if (this.onStatus) this.onStatus(st, note || '');
    },
    _fail: function (msg) {
      this._clearTimers();
      this._set('failed', msg);
      if (this.onError) this.onError(msg);
    },
    _clearTimers: function () {
      if (this._hb) { clearInterval(this._hb); this._hb = null; }
      if (this._watch) { clearInterval(this._watch); this._watch = null; }
      if (this._joinTimer) { clearTimeout(this._joinTimer); this._joinTimer = null; }
    },

    /* ---------- المضيف ---------- */
    create: function (o) {
      o = o || {};
      this.leave(true);
      var self = this;
      this.isHost = true;
      this.myName = o.name || 'المضيف';
      this.maxPlayers = o.maxPlayers || 4;
      this.onStatus = o.onStatus || null;
      this.onError = o.onError || null;
      this.onPlayers = o.onPlayers || null;
      this.onMessage = o.onMessage || null;
      this.onStart = o.onStart || null;
      this.onClosed = o.onClosed || null;
      if (!global.Peer) { this._fail(T.noRelay); return false; }

      this.code = o.code || this.makeCode();
      this._set('creating', T.creating);
      this._openHost(o.code || null);
      return true;
    },

    _openHost: function (fixedCode) {
      var self = this;
      if (fixedCode) this.code = fixedCode;
      var peer;
      try { peer = new global.Peer(this.roomId(this.code), { debug: 0 }); }
      catch (e) { this._fail(T.generic); return; }
      this.peer = peer;
      var settled = false;
      var timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        self._fail(T.noNet);
      }, 12000);

      peer.on('open', function (id) {
        if (settled) return;
        settled = true; clearTimeout(timer);
        self.myId = id;
        self.players = [{ id: 'host', name: self.myName, host: true }];
        self._set('lobby', T.lobby);
        if (self.onPlayers) self.onPlayers(self.players);
        self._startHeartbeat();
      });

      peer.on('error', function (e) {
        if (e && e.type === 'unavailable-id' && !fixedCode && self._tries < 3) {
          self._tries++;
          try { peer.destroy(); } catch (x) {}
          self.code = self.makeCode();
          self._openHost(null);
          return;
        }
        if (settled) { if (self.status !== 'closed') self._fail(T.connLost); return; }
        settled = true; clearTimeout(timer);
        self._fail(e && e.type === 'unavailable-id' ? T.codeTaken
          : (e && (e.type === 'network' || e.type === 'server-error')) ? T.noNet : T.generic);
      });

      peer.on('connection', function (c) {
        if (self.players.length >= self.maxPlayers) {
          try { c.on('open', function () { c.send({ t: 'x', m: T.full }); c.close(); }); } catch (x) {}
          return;
        }
        self.guests.push(c);
        c.on('open', function () {});
        c.on('data', function (d) { self._hostGot(d, c); });
        c.on('close', function () {
          self.guests = self.guests.filter(function (x) { return x !== c; });
          var gone = self.players.filter(function (p) { return p.id === c.peer; })[0];
          self.players = self.players.filter(function (p) { return p.id !== c.peer; });
          if (gone && self.onPlayers) self.onPlayers(self.players);
          if (self.onMessage) self.onMessage({ t: 'left', id: c.peer, name: gone ? gone.name : '' }, 'host');
        });
        c.on('error', function () {});
      });
    },

    _hostGot: function (d, c) {
      if (!d || !d.t) return;
      this._lastRx = now();
      if (d.t === 'h') {                       // انضمام لاعب
        if (!this.players.some(function (p) { return p.id === c.peer; })) {
          this.players.push({ id: c.peer, name: (d.name || 'لاعب').slice(0, 14), ch: d.ch });
        }
        this._sendLobby();
        if (this.onPlayers) this.onPlayers(this.players);
        if (this.onMessage) this.onMessage({ t: 'join', id: c.peer, name: d.name, ch: d.ch }, 'host');
        return;
      }
      if (d.t === 'p') return;                 // نبضة
      if (d.t === 'b') { this._guestLeft(c); return; }
      if (this.onMessage) this.onMessage(d, 'host', c.peer);
    },

    _guestLeft: function (c) {
      var self = this;
      this.guests = this.guests.filter(function (x) { return x !== c; });
      this.players = this.players.filter(function (p) { return p.id !== c.peer; });
      if (this.onPlayers) this.onPlayers(this.players);
      this._sendLobby();
    },

    _sendLobby: function () {
      this._broadcast({ t: 'l', players: this.players, max: this.maxPlayers });
      if (this.onPlayers) this.onPlayers(this.players);
    },

    /* ---------- الضيف ---------- */
    join: function (o) {
      o = o || {};
      this.leave(true);
      var self = this;
      this.isHost = false;
      this.myName = o.name || 'لاعب';
      this.code = String(o.code || '').replace(/\D/g, '').slice(0, 5);
      this.onStatus = o.onStatus || null;
      this.onError = o.onError || null;
      this.onPlayers = o.onPlayers || null;
      this.onMessage = o.onMessage || null;
      this.onStart = o.onStart || null;
      this.onClosed = o.onClosed || null;
      if (!global.Peer) { this._fail(T.noRelay); return false; }
      if (this.code.length < 4) { this._fail(T.noRoom); return false; }

      this._set('joining', T.joining);
      var peer;
      try { peer = new global.Peer(null, { debug: 0 }); }
      catch (e) { this._fail(T.generic); return false; }
      this.peer = peer;
      var settled = false;
      this._joinTimer = setTimeout(function () {
        if (settled) return;
        settled = true;
        self._fail(T.noRoom);
      }, 14000);

      peer.on('open', function (id) {
        self.myId = id;
        var c = peer.connect(self.roomId(self.code), { reliable: true });
        self.hostConn = c;
        c.on('open', function () {
          if (settled) return;
          settled = true; clearTimeout(self._joinTimer);
          c.send({ t: 'h', name: self.myName });
          self._set('lobby', T.lobby);
          self._startHeartbeat();
        });
        c.on('data', function (d) { self._guestGot(d); });
        c.on('close', function () {
          if (self.status === 'closed') return;
          self._set('closed', T.hostLeft);
          if (self.onClosed) self.onClosed(T.hostLeft);
        });
        c.on('error', function () {
          if (!settled) { settled = true; clearTimeout(self._joinTimer); self._fail(T.generic); }
        });
      });

      peer.on('error', function (e) {
        var m = e && e.type === 'peer-unavailable' ? T.noRoom
          : (e && (e.type === 'network' || e.type === 'server-error')) ? T.noNet : T.generic;
        if (!settled) { settled = true; clearTimeout(self._joinTimer); }
        if (self.status !== 'closed') self._fail(m);
      });
      return true;
    },

    _guestGot: function (d) {
      if (!d || !d.t) return;
      this._lastRx = now();
      if (d.t === 'p') return;
      if (d.t === 'x') { this._fail(d.m || T.full); return; }
      if (d.t === 'l') {
        this.players = d.players || [];
        if (this.onPlayers) this.onPlayers(this.players);
        return;
      }
      if (d.t === 's') {
        this._set('playing', T.playing);
        if (this.onStart) this.onStart(d.d || {});
        return;
      }
      if (d.t === 'b') {
        this._set('closed', d.m || T.hostLeft);
        if (this.onClosed) this.onClosed(d.m || T.hostLeft);
        return;
      }
      if (this.onMessage) this.onMessage(d, 'guest');
    },

    /* ---------- إرسال ---------- */
    _broadcast: function (msg) {
      if (!this.isHost) return;
      for (var i = 0; i < this.guests.length; i++) {
        var c = this.guests[i];
        try { if (c.open) c.send(msg); } catch (e) {}
      }
    },
    send: function (data) {
      var msg = { t: 'g', d: data };
      if (this.isHost) this._broadcast(msg);
      else { try { if (this.hostConn && this.hostConn.open) this.hostConn.send(msg); } catch (e) {} }
    },
    sendTo: function (peerId, data) {
      if (!this.isHost) return this.send(data);
      for (var i = 0; i < this.guests.length; i++) {
        if (this.guests[i].peer === peerId) { try { this.guests[i].send({ t: 'g', d: data }); } catch (e) {} }
      }
    },
    start: function (data) {
      if (!this.isHost) return;
      this._broadcast({ t: 's', d: data || {} });
      this._set('playing', T.playing);
      if (this.onStart) this.onStart(data || {});
    },

    /* ---------- نبضة ---------- */
    _startHeartbeat: function () {
      var self = this;
      this._clearTimers();
      this._lastRx = now();
      this._hb = setInterval(function () {
        try {
          if (self.isHost) self._broadcast({ t: 'p' });
          else if (self.hostConn && self.hostConn.open) self.hostConn.send({ t: 'p' });
        } catch (e) {}
      }, 1500);
      this._watch = setInterval(function () {
        if (self.status === 'closed' || self.status === 'failed') return;
        if (self.isHost) {
          if (self.guests.length && now() - self._lastRx > 6000) self._lastRx = now(); // الضيف ساكت مش مشكلة
          return;
        }
        if (now() - self._lastRx > 6000) {
          self._set('closed', T.connLost);
          if (self.onClosed) self.onClosed(T.connLost);
        }
      }, 2000);
    },

    /* ---------- قفل ---------- */
    leave: function (silent) {
      var self = this;
      this._clearTimers();
      if (!silent) {
        try {
          if (this.isHost) this._broadcast({ t: 'b', m: T.hostLeft });
          else if (this.hostConn && this.hostConn.open) this.hostConn.send({ t: 'b' });
        } catch (e) {}
      }
      try { if (this.peer) this.peer.destroy(); } catch (e) {}
      this.peer = null; this.hostConn = null; this.guests = [];
      this.isHost = false; this.code = null; this.players = [];
      this._tries = 0;
      if (this.status !== 'failed') this._set('idle', '');
    }
  };

  global.Rooms = Rooms;
})(window);
