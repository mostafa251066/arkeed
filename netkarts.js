/* =========================================================
   netkarts.js — سباق أونلاين ٢–٤ لاعبين فوق net.js
   الهوست هو اللي بيحسب السباق، والضيوف بيبعتوا إدخال بس.
   ========================================================= */
(function(){
  var NET = {on:false, host:false, seat:0, players:[], lastSend:0, lastIn:0, snap:null, snapAt:0};
  window.NET = NET;

  function g(){ return window.__g; }
  function karts(){ try { return g().karts; } catch(e){ return []; } }
  function player(){ try { return g().player; } catch(e){ return null; } }

  /* ---------------- واجهة ---------------- */
  var css = document.createElement('style');
  css.textContent = `
  #nkBtn{position:fixed;left:10px;top:118px;z-index:60;background:rgba(20,26,38,.86);color:#dff;border:1px solid #2d4a63;
    border-radius:12px;padding:8px 12px;font:700 14px "Baloo Bhaijaan 2",system-ui;cursor:pointer}
  #nkPanel{position:fixed;inset:auto 0 0 0;z-index:61;display:none;background:rgba(10,14,22,.96);color:#e8f4ff;
    border-top:2px solid #2d4a63;padding:14px 14px 18px;font:500 14px "Baloo Bhaijaan 2",system-ui;direction:rtl}
  #nkPanel.on{display:block}
  #nkPanel input{background:#111a26;border:1px solid #2d4a63;color:#e8f4ff;border-radius:9px;padding:8px;width:100%;
    margin:4px 0 8px;font:600 15px "Baloo Bhaijaan 2",system-ui}
  #nkPanel button{background:#1b2c3d;color:#dff;border:1px solid #37627f;border-radius:10px;padding:9px 12px;
    font:700 14px "Baloo Bhaijaan 2",system-ui;margin:3px 4px 3px 0;cursor:pointer}
  #nkPanel button.primary{background:#1d6b7d;border-color:#3fa7bd}
  #nkPanel .row{display:flex;gap:8px}
  #nkPanel .row>*{flex:1}
  #nkStatus{opacity:.85;margin-top:6px;min-height:20px}
  #nkCode{font:800 26px "Baloo Bhaijaan 2",system-ui;letter-spacing:6px;color:#7fe3ff;text-align:center;margin:6px 0}
  #nkList{font-size:13px;opacity:.9;margin:4px 0}
  `;
  document.head.appendChild(css);

  var btn = document.createElement('button');
  btn.id = 'nkBtn'; btn.textContent = '🌐 أونلاين';
  document.body.appendChild(btn);

  var panel = document.createElement('div');
  panel.id = 'nkPanel';
  panel.innerHTML =
    '<div style="font-weight:800;margin-bottom:6px">سباق أونلاين</div>' +
    '<input id="nkName" placeholder="اسمك" value="">' +
    '<div class="row"><button id="nkCreate" class="primary">اعمل غرفة</button>' +
    '<button id="nkJoin">ادخل بكود</button></div>' +
    '<input id="nkCodeIn" placeholder="كود الغرفة (٥ أرقام)" inputmode="numeric">' +
    '<div id="nkCode"></div><div id="nkList"></div>' +
    '<div class="row"><button id="nkStart" class="primary" style="display:none">ابدأ السباق</button>' +
    '<button id="nkLeave">خروج</button></div>' +
    '<div id="nkStatus"></div>';
  document.body.appendChild(panel);

  function status(t){ var el = document.getElementById('nkStatus'); if(el) el.textContent = t || ''; }
  function showList(list){
    NET.players = list || [];
    var box = document.getElementById('nkList');
    if(box) box.innerHTML = (list||[]).map(function(p,i){
      return '<div>' + (i===0?'👑 ':'• ') + (p.name||('لاعب '+(i+1))) + '</div>';
    }).join('');
    var st = document.getElementById('nkStart');
    if(st) st.style.display = (NET.host && (list||[]).length >= 2) ? 'inline-block' : 'none';
  }
  btn.onclick = function(){ panel.classList.toggle('on'); };

  /* ---------------- بدء اللعب ---------------- */
  function startLocal(isHost){
    var gk = g();
    if(!gk) { status('اللعبة لسه بتحمّل'); return; }
    // لو إحنا على شاشة البداية، ابدأ السباق
    try { if(gk.state === 'select') gk.start(); } catch(e){}
    NET.on = true; NET.host = isHost;
    var ks = karts();
    if(isHost){
      NET.seat = 0;
      for(var i=1;i<ks.length && i<NET.players.length;i++){
        ks[i].netCtrl = {steer:0, throttle:1, brake:0, nitro:false};
        ks[i].aiThrowT = 999;
      }
    } else {
      NET.seat = Math.max(0, Math.min(ks.length-1, NET.seat));
      try { gk.player = ks[NET.seat]; } catch(e){}
      for(var j=0;j<ks.length;j++) ks[j].aiThrowT = 999;
    }
    panel.classList.remove('on');
    status('');
    btn.textContent = '🌐 ' + (isHost ? 'مضيف' : 'ضيف') + ' • ' + (window.Rooms && Rooms.code || '');
  }

  function seatOf(peerId){
    var list = (window.Rooms && Rooms.players) || [];
    for(var i=0;i<list.length;i++) if(list[i].id === peerId) return i;
    return -1;
  }

  /* ---------------- الأزرار ---------------- */
  document.getElementById('nkCreate').onclick = function(){
    if(!window.Rooms){ status('net.js مش محمّل'); return; }
    status('بجهّز الغرفة...');
    Rooms.create({
      name: (document.getElementById('nkName').value||'').trim() || 'المضيف',
      maxPlayers: 4,
      onStatus: function(st, txt){
        if(st === 'lobby'){
          status('الغرفة جاهزة — ابعت الكود');
          document.getElementById('nkCode').textContent = Rooms.code;
        } else if(txt) status(txt);
      },
      onError: function(m){ status(m || 'الغرفة مش راضية تفتح'); },
      onPlayers: function(list){
        showList(list);
        if(NET.on && NET.host){
          var ks = karts();
          for(var i=1;i<ks.length && i<(list||[]).length;i++){
            if(!ks[i].netCtrl) ks[i].netCtrl = {steer:0, throttle:1, brake:0, nitro:false};
            ks[i].aiThrowT = 999;
          }
        }
      },
      onMessage: function(m, role, pid){
        if(!m || !m.d) return;
        if(m.d.k === 'in'){
          var seat = seatOf(pid);
          if(seat < 1) return;
          var k = karts()[seat];
          if(!k) return;
          if(!k.netCtrl) k.netCtrl = {steer:0, throttle:1, brake:0, nitro:false};
          k.netCtrl.steer = Math.max(-1, Math.min(1, +m.d.s || 0));
          k.netCtrl.throttle = Math.max(0, Math.min(1, m.d.th == null ? 1 : +m.d.th));
          k.netCtrl.brake = Math.max(0, Math.min(1, +m.d.b || 0));
          k.netCtrl.nitro = !!m.d.n;
        }
      }
    });
  };

  document.getElementById('nkJoin').onclick = function(){
    if(!window.Rooms){ status('net.js مش محمّل'); return; }
    var code = (document.getElementById('nkCodeIn').value||'').replace(/\D/g,'');
    if(code.length < 4){ status('اكتب الكود الأول'); return; }
    status('بدخل الغرفة...');
    Rooms.join({
      code: code,
      name: (document.getElementById('nkName').value||'').trim() || 'لاعب',
      onStatus: function(st, txt){
        if(st === 'lobby') status('داخل الغرفة — مستنيين المضيف يبدأ');
        else if(txt) status(txt);
      },
      onError: function(m){ status(m || 'الكود مش مظبوط'); },
      onPlayers: function(list){ showList(list); },
      onStart: function(){
        var list = (window.Rooms && Rooms.players) || [];
        NET.seat = Math.max(0, seatOf(window.Rooms && Rooms.myId));
        if(NET.seat < 0) NET.seat = 1;
        startLocal(false);
        status('بدأنا');
      },
      onMessage: function(m){
        if(!m || !m.d) return;
        if(m.d.k === 'snap'){ NET.snap = m.d.k2; NET.snapAt = performance.now(); }
      },
      onClosed: function(m){ status(m || 'الاتصال اتقطع'); }
    });
  };

  document.getElementById('nkStart').onclick = function(){
    if(!window.Rooms) return;
    try { Rooms.start({}); } catch(e){}
    startLocal(true);
    status('السباق بدأ');
  };

  document.getElementById('nkLeave').onclick = function(){
    if(window.Rooms) try { Rooms.leave(); } catch(e){}
    NET.on = false; NET.host = false; NET.snap = null;
    panel.classList.remove('on');
    btn.textContent = '🌐 أونلاين';
    status('');
  };

  /* ---------------- كل فريم ---------------- */
  var SNAP_MS = 55;      // ~18/ث
  var IN_MS   = 50;      // ~20/ث
  NET.tick = function(dt){
    if(!NET.on) return;
    var now = performance.now();
    var ks = karts(); if(!ks.length) return;

    if(NET.host){
      if(now - NET.lastSend < SNAP_MS) return;
      NET.lastSend = now;
      var arr = [];
      for(var i=0;i<ks.length;i++){
        var k = ks[i];
        arr.push([Math.round(k.x*100)/100, Math.round(k.y*100)/100, Math.round(k.z*100)/100,
                  Math.round(k.head*1000)/1000, k.idx|0, k.lap|0]);
      }
      try { Rooms.send({k:'snap', k2:arr}); } catch(e){}
      return;
    }

    // ضيف: ابعت الإدخال
    if(now - NET.lastIn >= IN_MS && window.playerCtrl){
      NET.lastIn = now;
      try { Rooms.send({k:'in', s:playerCtrl.steer, th:playerCtrl.throttle, b:playerCtrl.brake, n:!!playerCtrl.nitro}); } catch(e){}
    }

    // ضيف: حرّك العربيات على آخر snapshot
    if(!NET.snap) return;
    var t = Math.min(1, dt*14);
    for(var j=0;j<ks.length && j<NET.snap.length;j++){
      var s = NET.snap[j], kk = ks[j];
      kk.x += (s[0]-kk.x)*t; kk.y += (s[1]-kk.y)*t; kk.z += (s[2]-kk.z)*t;
      var d = s[3]-kk.head;
      while(d >  Math.PI) d -= Math.PI*2;
      while(d < -Math.PI) d += Math.PI*2;
      kk.head += d*t;
      kk.idx = s[4]; kk.lap = s[5];
      kk.mesh.position.set(kk.x, kk.y, kk.z);
      kk.mesh.rotation.y = kk.head;
    }
  };
})();
