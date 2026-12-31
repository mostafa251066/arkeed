/* =========================================================
   karts-online.js — سباق كارتس أونلاين ٢–٤ لاعبين
   فوق net.js (PeerJS): المضيف بيحسب السباق، والضيوف بيبعتوا إدخال
   وبيستقبلوا لقطات ٢٠ مرة في الثانية.
   ========================================================= */
(function () {
  'use strict';

  var NET = {
    on: false, host: false, seat: 0, order: null, chars: {},
    lastSend: 0, lastIn: 0, snap: null, snapAt: 0,
    inAt: [0, 0, 0, 0, 0, 0, 0, 0], myRank: 0, name: '',
    started: false, finSent: false, retry: 0, ready: false
  };
  window.NET = NET;

  function G() { try { return window.__g; } catch (e) { return null; } }
  function karts() { try { return G().karts || []; } catch (e) { return []; } }
  function trk() { try { return G().trk || 'giza'; } catch (e) { return 'giza'; } }
  function myChar() { try { var v = G().sel; return (typeof v === 'number') ? v : 0; } catch (e) { return 0; } }
  function qp(k) { try { return new URLSearchParams(location.search).get(k); } catch (e) { return null; } }

  /* =========================================================
     طبقة الغرف — MQTT على WebSocket (بروكر عام مجاني)
     نفس شكل واجهة net.js: create / join / send / sendTo / start / leave
     ========================================================= */
  var BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
  var ROOMS = (function () {
    var R = {
      status: 'idle', isHost: false, code: null, name: '', players: [], maxPlayers: 4,
      myId: 'p' + Math.random().toString(36).slice(2, 9)
    };
    var c = null, th = '', tg = '', hb = null, watch = null, broker = 0, cb = {}, seen = {}, lastHost = 0, connecting = false;

    function pub(obj, qos) {
      if (!c || !c.connected) return;
      var t = R.isHost ? tg : th;
      try { c.publish(t, JSON.stringify(obj), { qos: qos == null ? 1 : qos }); } catch (e) {}
    }
    function set(st, txt) { R.status = st; if (cb.onStatus) cb.onStatus(st, txt || ''); }
    function fail(m) { stopTimers(); set('failed', m); if (cb.onError) cb.onError(m); }
    function stopTimers() { if (hb) { clearInterval(hb); hb = null; } if (watch) { clearInterval(watch); watch = null; } }
    function makeCode() { var s = ''; for (var i = 0; i < 5; i++) s += String(Math.floor(Math.random() * 10)); return s; }

    function onMsg(topic, buf) {
      var m; try { m = JSON.parse(buf.toString()); } catch (e) { return; }
      if (!m || !m.t) return;
      if (m.to && m.to !== R.myId) return;
      if (m.from) seen[m.from] = Date.now();
      if (R.isHost) {
        if (m.t === 'h') {
          var have = null;
          for (var i = 0; i < R.players.length; i++) if (R.players[i].id === m.from) have = R.players[i];
          if (!have) {
            if (R.players.length >= R.maxPlayers) { try { c.publish(tg, JSON.stringify({ t: 'x', m: 'الغرفة مليانة', to: m.from, from: R.myId })); } catch (e) {} return; }
            R.players.push({ id: m.from, name: (m.name || 'لاعب').slice(0, 14) });
            lobby();
            if (cb.onMessage) cb.onMessage({ t: 'join', from: m.from }, 'host', m.from);
          } else if (m.name && have.name !== m.name) {
            have.name = m.name.slice(0, 14);
            lobby();
          }
        } else if (m.t === 'b') {
          R.players = R.players.filter(function (p) { return p.id !== m.from; });
          lobby();
        } else if (m.t === 'g') {
          if (cb.onMessage) cb.onMessage(m, 'host', m.from);
        }
      } else {
        lastHost = Date.now();
        if (m.t === 'l') { R.players = m.players || []; if (cb.onPlayers) cb.onPlayers(R.players); }
        else if (m.t === 's') { set('playing'); if (cb.onStart) cb.onStart(m.d || {}); }
        else if (m.t === 'b') { set('closed', m.m || 'المضيف خرج'); if (cb.onClosed) cb.onClosed(m.m || 'المضيف خرج'); }
        else if (m.t === 'x') { fail(m.m || 'الغرفة مليانة'); }
        else if (m.t === 'g') { if (cb.onMessage) cb.onMessage(m, 'guest'); }
      }
    }

    function lobby() {
      if (!R.isHost) return;
      try { c.publish(tg, JSON.stringify({ t: 'l', players: R.players, from: R.myId })); } catch (e) {}
      if (cb.onPlayers) cb.onPlayers(R.players);
    }

    var MQTT_SRC = ['https://cdn.jsdelivr.net/npm/mqtt@5.10.1/dist/mqtt.min.js',
      'https://unpkg.com/mqtt@5.10.1/dist/mqtt.min.js',
      'https://cdnjs.cloudflare.com/ajax/libs/mqtt/5.10.1/mqtt.min.js'];
    function ensureMqtt(cb) {
      if (window.mqtt) return cb(true);
      var i = 0;
      (function next() {
        if (i >= MQTT_SRC.length) return cb(false);
        var s = document.createElement('script');
        s.src = MQTT_SRC[i++];
        s.onload = function () { cb(!!window.mqtt); };
        s.onerror = function () { next(); };
        document.head.appendChild(s);
      })();
    }

    function connect(done) {
      if (window.mqtt) return _connect(done);
      ensureMqtt(function (ok) {
        if (!ok) { fail('مكتبة الاتصال مش محمّلة — اتأكد من النت وجدّد الصفحة'); return; }
        _connect(done);
      });
    }

    function _connect(done) {
      var url = BROKERS[broker % BROKERS.length];
      var settled = false, to = null;
      try {
        c = window.mqtt.connect(url, {
          clientId: 'arkeed' + Math.random().toString(36).slice(2, 11),
          clean: true, reconnectPeriod: 3000, connectTimeout: 12000, keepalive: 30
        });
      } catch (e) { fail('مش قادر أوصل للسيرفر'); return; }
      to = setTimeout(function () {
        if (settled) return;
        settled = true; broker++;
        try { c.end(true); } catch (e) {}
        if (broker < 4) connect(done); else fail('السيرفر مش متاح — جرّب تاني بعد شوية');
      }, 13000);
      c.on('connect', function () {
        if (settled) { return; }
        settled = true; clearTimeout(to);
        done();
      });
      c.on('error', function () {
        if (settled) return;
        settled = true; clearTimeout(to); broker++;
        try { c.end(true); } catch (e) {}
        if (broker < 4) connect(done); else fail('السيرفر مش متاح — جرّب تاني بعد شوية');
      });
      c.on('message', onMsg);
    }

    function startTimers() {
      stopTimers();
      hb = setInterval(function () {
        if (R.isHost) pub({ t: 'p', from: R.myId }, 0);
        else pub({ t: 'h', from: R.myId, name: R.name }, 0);
      }, 1500);
      watch = setInterval(function () {
        if (R.isHost) {
          var gone = false;
          R.players = R.players.filter(function (p) {
            if (p.id === 'host') return true;
            if (seen[p.id] && Date.now() - seen[p.id] > 25000) { gone = true; return false; }
            return true;
          });
          if (gone) lobby();
        } else if (lastHost && Date.now() - lastHost > 25000) {
          stopTimers();
          set('closed', 'المضيف خرج');
          if (cb.onClosed) cb.onClosed('المضيف خرج');
        }
      }, 2500);
    }

    R.create = function (o) {
      o = o || {};
      R.isHost = true; R.name = o.name || 'المضيف'; R.maxPlayers = o.maxPlayers || 4;
      cb = o; seen = {}; broker = 0;
      R.code = o.code || makeCode();
      th = 'arkeed/karts/' + R.code + '/h'; tg = 'arkeed/karts/' + R.code + '/g';
      set('creating', 'بجهّز الغرفة...');
      connect(function () {
        c.subscribe(th, { qos: 1 });
        R.players = [{ id: 'host', name: R.name, host: true }];
        set('lobby');
        if (cb.onPlayers) cb.onPlayers(R.players);
        startTimers();
      });
    };

    R.join = function (o) {
      o = o || {};
      R.isHost = false; R.name = o.name || 'لاعب';
      R.code = String(o.code || '').replace(/\D/g, '').slice(0, 5);
      cb = o; seen = {}; broker = 0;
      if (R.code.length < 4) { fail('الكود مش مظبوط'); return; }
      th = 'arkeed/karts/' + R.code + '/h'; tg = 'arkeed/karts/' + R.code + '/g';
      set('joining', 'بدخل الغرفة...');
      connect(function () {
        c.subscribe(tg, { qos: 1 });
        set('lobby');
        pub({ t: 'h', from: R.myId, name: R.name }, 1);
        startTimers();
      });
    };

    R.sendTo = function (pid, data) {
      if (R.isHost) { try { c.publish(tg, JSON.stringify({ t: 'g', d: data, to: pid, from: R.myId }), { qos: 1 }); } catch (e) {} }
      else R.send(data);
    };
    R.send = function (data) {
      var q = (data && data.k === 'snap') ? 0 : 1;
      pub({ t: 'g', d: data, from: R.myId }, q);
    };
    R.start = function (data) {
      if (!R.isHost) return;
      try { c.publish(tg, JSON.stringify({ t: 's', d: data || {}, from: R.myId }), { qos: 1 }); } catch (e) {}
      set('playing');
    };
    R.leave = function () {
      stopTimers();
      try { if (c && c.connected) { pub({ t: 'b', m: 'المضيف خرج', from: R.myId }, 1); } } catch (e) {}
      var cc = c;
      setTimeout(function () { try { if (cc) cc.end(true); } catch (e) {} }, 250);
      c = null; R.players = []; R.isHost = false; R.status = 'idle'; R.code = null;
    };
    R.isOpen = function () { return R.status === 'lobby' || R.status === 'playing'; };
    return R;
  })();

  function R() { return ROOMS; }

  function now() { return performance.now(); }

  /* ---------------- أسماء المضامير من الشاشة نفسها ---------------- */
  function trackList() {
    var out = [], row = document.getElementById('trkRow');
    if (row) {
      row.querySelectorAll('.tchip').forEach(function (b) {
        if (b.classList.contains('soon')) return;
        out.push([b.dataset.t, (b.textContent || '').replace(/·.*$/, '').trim()]);
      });
    }
    if (!out.length) out = [['giza', 'الجيزة'], ['alex', 'الإسكندرية'], ['cairo', 'القاهرة'], ['sharm', 'شرم الشيخ']];
    return out;
  }
  function trkName(t) {
    var l = trackList();
    for (var i = 0; i < l.length; i++) if (l[i][0] === t) return l[i][1];
    return t;
  }

  /* ---------------- واجهة ---------------- */
  var css = document.createElement('style');
  css.textContent = [
    '#koBtn{position:fixed;left:10px;top:96px;z-index:70;background:rgba(20,26,38,.9);color:#dff;',
    'border:1px solid #2d4a63;border-radius:14px;padding:9px 13px;font:800 14px "Baloo Bhaijaan 2",system-ui;',
    'cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.35)}',
    '#koBtn.live{background:#1d6b7d;border-color:#3fa7bd}',
    '#koPanel{position:fixed;inset:auto 0 0 0;z-index:80;display:none;background:rgba(10,14,22,.97);color:#e8f4ff;',
    'border-top:2px solid #2d4a63;padding:14px 14px 20px;font:600 14px "Baloo Bhaijaan 2",system-ui;direction:rtl;',
    'max-height:78vh;overflow-y:auto}',
    '#koPanel.on{display:block}',
    '#koPanel h3{font:800 17px "Baloo Bhaijaan 2",system-ui;margin:0 0 8px}',
    '#koPanel input{background:#111a26;border:1px solid #2d4a63;color:#e8f4ff;border-radius:10px;padding:9px;width:100%;',
    'margin:4px 0 9px;font:700 15px "Baloo Bhaijaan 2",system-ui}',
    '#koPanel button{background:#1b2c3d;color:#dff;border:1px solid #37627f;border-radius:11px;padding:10px 13px;',
    'font:800 14px "Baloo Bhaijaan 2",system-ui;margin:3px 4px 3px 0;cursor:pointer}',
    '#koPanel button.primary{background:#1d6b7d;border-color:#3fa7bd}',
    '#koPanel button.tk{background:#16202e}',
    '#koPanel button.tk.on{background:#2b6b3a;border-color:#4ec46a}',
    '#koPanel button:disabled{opacity:.45}',
    '#koPanel .row{display:flex;gap:8px}#koPanel .row>*{flex:1}',
    '#koCode{font:900 30px "Baloo Bhaijaan 2",system-ui;letter-spacing:8px;color:#7fe3ff;text-align:center;margin:8px 0}',
    '#koStatus{opacity:.9;margin-top:8px;min-height:20px;font-size:13px}',
    '#koList{font-size:14px;margin:6px 0}#koList .p{padding:3px 0}#koList em{opacity:.6;font-style:normal}',
    '#koToasts{position:fixed;top:14px;right:14px;z-index:90;display:flex;flex-direction:column;gap:6px}',
    '#koToasts div{background:rgba(10,20,30,.94);border:1px solid #37627f;color:#dff;border-radius:11px;',
    'padding:9px 13px;font:800 14px "Baloo Bhaijaan 2",system-ui}',
    '#koFin{position:fixed;inset:0;z-index:95;display:none;background:rgba(6,10,16,.92);color:#eaf6ff;',
    'font:700 16px "Baloo Bhaijaan 2",system-ui;direction:rtl;align-items:center;justify-content:center;padding:20px}',
    '#koFin.on{display:flex}',
    '#koFin .box{background:#101a26;border:2px solid #2d4a63;border-radius:18px;padding:20px;max-width:360px;width:100%;text-align:center}',
    '#koFin .pl{font:900 46px "Baloo Bhaijaan 2",system-ui;color:#7fe3ff;margin:6px 0}',
    '#koFin .lst{font-size:14px;text-align:right;margin:12px 0;opacity:.92}',
    '#koFin .lst div{padding:3px 0}'
  ].join('');
  document.head.appendChild(css);

  var btn = document.createElement('button');
  btn.id = 'koBtn'; btn.type = 'button'; btn.textContent = '🌐 أونلاين';
  document.body.appendChild(btn);

  var panel = document.createElement('div');
  panel.id = 'koPanel';
  panel.innerHTML =
    '<h3>سباق أونلاين — كل واحد على موبايله</h3>' +
    '<input id="koName" placeholder="اسمك" maxlength="14">' +
    '<div class="row"><button id="koCreate" class="primary" type="button">اعمل غرفة</button>' +
    '<button id="koJoinBtn" type="button">ادخل بكود</button></div>' +
    '<input id="koCodeIn" placeholder="كود الغرفة (٥ أرقام)" inputmode="numeric" maxlength="5">' +
    '<div id="koCode"></div>' +
    '<div id="koTrack"></div>' +
    '<div id="koList"></div>' +
    '<div class="row"><button id="koStart" class="primary" type="button" style="display:none">ابدأ السباق</button>' +
    '<button id="koLeave" type="button">خروج</button></div>' +
    '<div id="koStatus"></div>';
  document.body.appendChild(panel);

  var toasts = document.createElement('div');
  toasts.id = 'koToasts';
  document.body.appendChild(toasts);

  var fin = document.createElement('div');
  fin.id = 'koFin';
  fin.innerHTML = '<div class="box"><div style="font-size:15px;opacity:.85">خلص السباق</div>' +
    '<div class="pl" id="koFinPlace">—</div><div id="koFinTitle">—</div>' +
    '<div class="lst" id="koFinList"></div>' +
    '<button id="koFinOk" class="primary" type="button" style="margin-top:6px">تمام</button></div>';
  document.body.appendChild(fin);

  function $(id) { return document.getElementById(id); }
  function setStatus(t) { var e = $('koStatus'); if (e) e.textContent = t || ''; }
  function toast(t) {
    var d = document.createElement('div');
    d.textContent = t;
    toasts.appendChild(d);
    setTimeout(function () { d.remove(); }, 4200);
  }
  function arNum(n) {
    var A = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
    return String(n).split('').map(function (c) { return /\d/.test(c) ? A[+c] : c; }).join('');
  }
  function saveName(n) { try { localStorage.setItem('ark_name', n); } catch (e) {} }
  function storedName() { try { return localStorage.getItem('ark_name') || ''; } catch (e) { return ''; } }
  function nameVal() {
    var v = ($('koName') && $('koName').value || '').trim();
    return v || 'لاعب';
  }

  /* ---------------- قايمة اللاعبين والمضمار ---------------- */
  function renderPlayers() {
    var rooms = R();
    var list = (rooms && rooms.players) || [];
    var box = $('koList');
    if (box) {
      box.innerHTML = list.map(function (p, i) {
        var me = (rooms && (rooms.isHost ? i === 0 : p.id === rooms.myId));
        var nm = p.name || ('لاعب ' + (i + 1));
        return '<div class="p">' + (i === 0 ? '👑 ' : '• ') + nm + (me ? ' <em>(أنت)</em>' : '') + '</div>';
      }).join('');
    }
    var st = $('koStart');
    if (st) st.style.display = (NET.host && list.length >= 2) ? 'inline-block' : 'none';
  }

  function renderTrack() {
    var box = $('koTrack');
    if (!box) return;
    var cur = trk();
    var head = '<div style="margin:8px 0 4px">المضمار: <b>' + trkName(cur) + '</b></div>';
    if (!NET.host) { box.innerHTML = head; return; }
    var chips = trackList().map(function (t) {
      return '<button type="button" class="tk' + (t[0] === cur ? ' on' : '') + '" data-t="' + t[0] + '">' + t[1] + '</button>';
    }).join('');
    box.innerHTML = head + '<div id="koTrackRow">' + chips + '</div>' +
      '<div style="font-size:12px;opacity:.65;margin:2px 0 6px">لو غيّرت المضمار، الصفحة هتعيد التحميل والغرفة تفضل بنفس الكود</div>';
    box.querySelectorAll('button.tk').forEach(function (b) {
      b.addEventListener('click', function () {
        var t = b.dataset.t;
        if (t === trk()) return;
        if (!R() || !NET.host) return;
        NET.retry = 0;
        try { localStorage.setItem('ark_track', t); } catch (e) {}
        setStatus('بغيّر المضمار...');
        try { R().send({ k: 'trk', trk: t }); } catch (e) {}
        var code = R().code, nm = NET.name || storedName();
        setTimeout(function () {
          location.search = '?track=' + t + '&online=host&code=' + code + '&nm=' + encodeURIComponent(nm) + '&ch=' + myChar();
        }, 500);
      });
    });
  }

  /* ---------------- إنشاء غرفة (مضيف) ---------------- */
  function createRoom(fixedCode, nm) {
    var rooms = R();
    if (!rooms) { setStatus('سيرفر الغرف مش محمّل — اتأكد من النت وجدّد الصفحة'); return; }
    NET.name = nm; saveName(nm);
    NET.host = true;
    setStatus('بجهّز الغرفة...');
    rooms.create({
      name: nm, code: fixedCode || null, maxPlayers: 4,
      onStatus: function (st, txt) {
        if (st === 'lobby') {
          NET.ready = true;
          $('koCode').textContent = rooms.code || '';
          setStatus('الكود ده ابعته لأصحابك — يستنوا يبدأ السباق');
          btn.classList.add('live');
          renderPlayers(); renderTrack();
        } else if (txt) setStatus(txt);
      },
      onError: function (m) {
        if (fixedCode && NET.retry < 6) {
          NET.retry++;
          setStatus('بفتح الغرفة تاني بنفس الكود... (' + arNum(NET.retry) + ')');
          setTimeout(function () { createRoom(fixedCode, nm); }, 1600);
          return;
        }
        NET.ready = false;
        setStatus(m || 'الغرفة مش راضية تفتح — جرّب تاني');
      },
      onPlayers: function () { renderPlayers(); },
      onMessage: function (m, role, pid) {
        var d = m && m.d; if (!d) return;
        if (d.k === 'hi') {
          NET.chars[pid] = { ch: d.ch, trk: d.trk, name: d.name };
          if (d.trk && d.trk !== trk()) { try { rooms.sendTo(pid, { k: 'trk', trk: trk() }); } catch (e) {} }
          renderPlayers();
        } else if (d.k === 'in') {
          var seat = seatOf(pid);
          if (seat < 1) return;
          var k = karts()[seat]; if (!k) return;
          if (!k.netCtrl) k.netCtrl = { steer: 0, throttle: 1, brake: 0, nitro: false };
          NET.inAt[seat] = now();
          k.netCtrl.steer = Math.max(-1, Math.min(1, +d.s || 0));
          k.netCtrl.throttle = Math.max(0, Math.min(1, d.th == null ? 1 : +d.th));
          k.netCtrl.brake = Math.max(0, Math.min(1, +d.b || 0));
          k.netCtrl.nitro = !!d.n;
        } else if (d.k === 'th') {
          var s2 = seatOf(pid);
          if (s2 < 1) return;
          var k2 = karts()[s2];
          if (k2 && G() && G().throwKart) G().throwKart(s2, d.d === -1 ? -1 : 1);
        } else if (d.k === 'bye') {
          /* net.js بيشيله من players لوحده */
        }
      },
      onClosed: function () { guestGone(); }
    });
  }

  function seatOf(pid) {
    var list = (R() && R().players) || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === pid) return i;
    return -1;
  }

  /* ---------------- الانضمام (ضيف) ---------------- */
  function joinRoom(code, nm, tries) {
    var rooms = R();
    if (!rooms) { setStatus('سيرفر الغرف مش محمّل — اتأكد من النت وجدّد الصفحة'); return; }
    NET.name = nm; saveName(nm);
    NET.host = false;
    setStatus('بدخل الغرفة...');
    rooms.join({
      code: code, name: nm,
      onStatus: function (st, txt) {
        if (st === 'lobby') {
          NET.ready = true;
          btn.classList.add('live');
          $('koCode').textContent = code;
          setStatus('داخل الغرفة — مستنيين المضيف يبدأ');
          try { rooms.send({ k: 'hi', ch: myChar(), trk: trk(), name: nm }); } catch (e) {}
          renderPlayers(); renderTrack();
        } else if (txt) setStatus(txt);
      },
      onError: function (m) {
        NET.ready = false;
        if ((tries || 0) < 6) {
          setStatus('بجرّب أدخل تاني... (' + arNum((tries || 0) + 1) + ')');
          setTimeout(function () { joinRoom(code, nm, (tries || 0) + 1); }, 1600);
          return;
        }
        setStatus(m || 'مفيش غرفة بالكود ده');
      },
      onPlayers: function () { renderPlayers(); },
      onStart: function (d) { beginGuest(d || {}); },
      onMessage: function (m) {
        var d = m && m.d; if (!d) return;
        if (d.k === 'trk') {
          if (d.trk && d.trk !== trk()) {
            setStatus('المضيف غيّر المضمار — بعيد تحميل...');
            setTimeout(function () {
              location.search = '?track=' + d.trk + '&online=' + code + '&nm=' + encodeURIComponent(NET.name) + '&ch=' + myChar();
            }, 300);
          }
        } else if (d.k === 'snap') {
          NET.snap = d.k2; NET.snapAt = now();
        } else if (d.k === 'fin') {
          showFin(d);
        }
      },
      onClosed: function (m) {
        NET.on = false; NET.snap = null;
        btn.classList.remove('live');
        setStatus(m || 'الاتصال بالمضيف اتقطع');
        toast(m || 'المضيف خرج — السباق وقف');
      }
    });
  }

  function guestGone() {
    NET.on = false; NET.host = false; NET.snap = null;
    btn.classList.remove('live');
    setStatus('الغرفة اتقفلت');
  }

  /* ---------------- بدء السباق ---------------- */
  function buildOrder() {
    var me = myChar();
    var order = [me], used = {};
    used[me] = 1;
    var list = (R() && R().players) || [];
    for (var i = 1; i < list.length; i++) {
      var info = NET.chars[list[i].id] || {};
      var ch = (typeof info.ch === 'number') ? info.ch : -1;
      if (ch >= 0 && !used[ch]) { order.push(ch); used[ch] = 1; }
      else order.push(-1);
    }
    var pool = [];
    for (var c = 0; c < 10; c++) if (!used[c]) pool.push(c);
    for (var j = 0; j < order.length; j++) if (order[j] < 0) { order[j] = pool.shift(); used[order[j]] = 1; }
    while (order.length < 8 && pool.length) order.push(pool.shift());
    while (order.length < 8) order.push(0);
    return order;
  }

  function beginHost(order) {
    var g = G(); if (!g || !g.startNet) { setStatus('اللعبة لسه بتحمّل — جرّب تاني'); return; }
    NET.on = true; NET.host = true; NET.seat = 0; NET.order = order;
    NET.snap = null; NET.finSent = false; NET.started = true;
    for (var i = 0; i < 8; i++) NET.inAt[i] = 0;
    if (g.audioInit) g.audioInit();
    g.startNet(order[0], order);
    var n = Math.min(4, ((R() && R().players) || []).length);
    var ks = karts();
    for (var s = 1; s < n; s++) {
      if (!ks[s]) continue;
      ks[s].netCtrl = { steer: 0, throttle: 1, brake: 0, nitro: false };
      ks[s].aiThrowT = 999;
      NET.inAt[s] = now();
    }
    for (var a = n; a < ks.length; a++) ks[a].aiThrowT = 0;
    panel.classList.remove('on');
    toast('السباق بدأ — ' + arNum(n) + ' لاعبين');
    setStatus('السباق شغال');
  }

  function beginGuest(d) {
    var g = G(); if (!g || !g.startNet) return;
    var rooms = R();
    var seat = 1;
    var list = (rooms && rooms.players) || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === rooms.myId) { seat = i; break; }
    NET.seat = Math.max(0, Math.min(7, seat));
    NET.order = d.order || null;
    var ch = NET.order ? NET.order[NET.seat] : myChar();
    NET.on = true; NET.host = false; NET.snap = null; NET.started = true;
    if (g.audioInit) g.audioInit();
    g.startNet(ch, NET.order);
    var ks = karts();
    for (var j = 0; j < ks.length; j++) ks[j].aiThrowT = 999;
    panel.classList.remove('on');
    toast('السباق بدأ');
    setStatus('السباق شغال');
  }

  /* ---------------- شاشة النتيجة للضيف ---------------- */
  function showFin(d) {
    var place = 0, list = d.ranks || [];
    for (var i = 0; i < list.length; i++) if (list[i].seat === NET.seat) place = list[i].place;
    $('koFinPlace').textContent = place ? arNum(place) + '/' + arNum(list.length) : '—';
    $('koFinTitle').textContent = place === 1 ? 'كسبت السباق!' : place === 2 ? 'مركز تاني — قريب جدًا'
      : place === 3 ? 'مركز تالت — على المنصة' : place ? 'مركز ' + arNum(place) : 'خلص السباق';
    $('koFinList').innerHTML = list.map(function (o) {
      return '<div>' + arNum(o.place) + ' — ' + (o.name || '') + (o.seat === NET.seat ? ' (أنت)' : '') + '</div>';
    }).join('');
    fin.classList.add('on');
  }

  /* ---------------- الأزرار ---------------- */
  btn.addEventListener('click', function () { panel.classList.toggle('on'); renderTrack(); });
  $('koCreate').addEventListener('click', function () {
    NET.retry = 0;
    createRoom(null, nameVal());
  });
  $('koJoinBtn').addEventListener('click', function () {
    var c = ($('koCodeIn').value || '').replace(/\D/g, '');
    if (c.length < 4) { setStatus('اكتب الكود الأول (٥ أرقام)'); return; }
    joinRoom(c, nameVal(), 0);
  });
  $('koStart').addEventListener('click', function () {
    var rooms = R();
    if (!rooms || !NET.host) return;
    var list = rooms.players || [];
    if (list.length < 2) { setStatus('محتاج لاعب تاني على الأقل'); return; }
    var order = buildOrder();
    try { rooms.start({ order: order, trk: trk() }); } catch (e) {}
    beginHost(order);
  });
  $('koLeave').addEventListener('click', function () {
    var rooms = R();
    if (rooms) { try { rooms.leave(); } catch (e) {} }
    NET.on = false; NET.host = false; NET.snap = null; NET.started = false;
    btn.classList.remove('live');
    $('koCode').textContent = '';
    $('koList').innerHTML = '';
    setStatus('');
    panel.classList.remove('on');
    renderTrack();
  });
  $('koFinOk').addEventListener('click', function () { fin.classList.remove('on'); });

  /* سباق تاني: المضيف يعيد السباق لكل الناس */
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || t.id !== 'againBtn' || !NET.on) return;
    if (!NET.host) { toast('المضيف هو اللي يبدأ السباق تاني'); return; }
    e.stopImmediatePropagation();
    e.preventDefault();
    var order = buildOrder();
    try { R().start({ order: order, trk: trk() }); } catch (x) {}
    $('res').classList.remove('on');
    beginHost(order);
  }, true);

  /* ضيف: زراير الرمي بتتبعت للمضيف بدل ما تتنفذ محليًا */
  document.addEventListener('pointerdown', function (e) {
    if (!NET.on || NET.host) return;
    var t = e.target && e.target.closest ? e.target.closest('#tFwd,#tBack') : null;
    if (!t) return;
    e.preventDefault();
    e.stopPropagation();
    try { R().send({ k: 'th', d: t.id === 'tBack' ? -1 : 1 }); } catch (x) {}
  }, true);
  document.addEventListener('keydown', function (e) {
    if (!NET.on || NET.host) return;
    if (e.key === 'f' || e.key === 'F') { e.stopPropagation(); try { R().send({ k: 'th', d: 1 }); } catch (x) {} }
    if (e.key === 'b' || e.key === 'B') { e.stopPropagation(); try { R().send({ k: 'th', d: -1 }); } catch (x) {} }
    if (e.key === 'r' || e.key === 'R') { e.stopPropagation(); toast('المضيف هو اللي يبدأ السباق تاني'); }
  }, true);

  /* ---------------- التزامن ---------------- */
  var SNAP_MS = 50, IN_MS = 50;

  NET.tick = function (dt) {
    if (!NET.on) return;
    var t = now();
    var ks = karts();
    if (!ks.length) return;
    var rooms = R();

    if (NET.host) {
      /* لاعب اتقطع → عربيته ترجع كمبيوتر */
      var n = Math.min(4, (rooms && rooms.players ? rooms.players.length : 1));
      for (var s = 1; s < n; s++) {
        var kk = ks[s];
        if (!kk || !kk.netCtrl) continue;
        if (NET.inAt[s] && t - NET.inAt[s] > 2500) {
          kk.netCtrl = null; kk.aiThrowT = 0.8; NET.inAt[s] = 0;
          toast('لاعب ' + arNum(s + 1) + ' اتقطع — عربيته بقت كمبيوتر');
        }
      }
      /* أول واحد يخلص ٣ لفات يقفل السباق للكل */
      var g = G();
      if (g && g.state === 'race') {
        for (var q = 0; q < n; q++) {
          if (ks[q] && ks[q].lap >= 3) { try { g.finish(); } catch (e) {} break; }
        }
      }
      if (g && g.state === 'done' && !NET.finSent) {
        NET.finSent = true;
        var sorted = ks.map(function (k, i) { return { i: i, prog: k.prog || 0 }; })
          .sort(function (a, b) { return b.prog - a.prog; });
        var ranks = sorted.map(function (o, idx) {
          return { seat: o.i, place: idx + 1, name: nameOfSeat(o.i) };
        });
        try { rooms.send({ k: 'fin', ranks: ranks }); } catch (e) {}
      }
      if (t - NET.lastSend < SNAP_MS) return;
      NET.lastSend = t;
      var arr = [];
      for (var i = 0; i < ks.length; i++) {
        var k = ks[i];
        arr.push([Math.round(k.x * 100) / 100, Math.round(k.y * 100) / 100, Math.round(k.z * 100) / 100,
          Math.round(k.head * 1000) / 1000, k.idx | 0, k.lap | 0,
          Math.round((k.prog || 0) * 10) / 10, Math.round((k.vF || 0) * 10) / 10,
          k.item || '', Math.round(k.nitro || 0)]);
      }
      try { rooms.send({ k: 'snap', k2: arr }); } catch (e) {}
      return;
    }

    /* ضيف: ابعت الإدخال */
    var pc = G() && G().ctrl;
    if (t - NET.lastIn >= IN_MS && pc) {
      NET.lastIn = t;
      try {
        rooms.send({
          k: 'in', s: pc.steer, th: pc.throttle,
          b: pc.brake, n: !!pc.nitro
        });
      } catch (e) {}
    }

    /* ضيف: طبّق اللقطة */
    if (!NET.snap) return;
    var f = Math.min(1, dt * 14);
    for (var j = 0; j < ks.length && j < NET.snap.length; j++) {
      var sd = NET.snap[j], kk2 = ks[j];
      if (!sd) continue;
      kk2.x += (sd[0] - kk2.x) * f;
      kk2.y += (sd[1] - kk2.y) * f;
      kk2.z += (sd[2] - kk2.z) * f;
      var dh = sd[3] - kk2.head;
      while (dh > Math.PI) dh -= Math.PI * 2;
      while (dh < -Math.PI) dh += Math.PI * 2;
      kk2.head += dh * f;
      kk2.idx = sd[4]; kk2.lap = sd[5]; kk2.prog = sd[6]; kk2.vF = sd[7];
      if (j === NET.seat) { kk2.item = sd[8] || null; kk2.nitro = sd[9]; NET.myRank = 0; }
      kk2.mesh.position.set(kk2.x, kk2.y, kk2.z);
      kk2.mesh.rotation.y = kk2.head;
    }
  };

  function nameOfSeat(seat) {
    var list = (R() && R().players) || [];
    if (seat === 0) return (list[0] && list[0].name) || 'المضيف';
    if (list[seat]) return list[seat].name || ('لاعب ' + (seat + 1));
    return 'كمبيوتر';
  }

  /* ---------------- تشغيل تلقائي من الرابط ---------------- */
  function boot() {
    var nm0 = $('koName');
    if (nm0) nm0.value = storedName();
    renderTrack();
    var auto = qp('online');
    if (!auto) return;
    var nm = qp('nm') || storedName() || 'لاعب';
    var ch = parseInt(qp('ch'), 10);
    if (!isNaN(ch) && ch >= 0 && ch < 10) {
      var card = document.querySelector('#rail .card[data-i="' + ch + '"]');
      if (card) card.click();
    }
    panel.classList.add('on');
    if (auto === 'host') createRoom(qp('code') || null, nm);
    else joinRoom(auto.replace(/\D/g, ''), nm, 0);
  }
  if (document.readyState === 'complete' || document.readyState === 'interactive') setTimeout(boot, 60);
  else window.addEventListener('DOMContentLoaded', function () { setTimeout(boot, 60); });
})();
