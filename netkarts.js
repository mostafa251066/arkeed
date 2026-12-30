/* =========================================================
   netkarts.js — سباق أونلاين ٢–٤ لاعبين فوق net.js
   الهوست هو اللي بيحسب السباق، والضيوف بيبعتوا إدخال بس.
   ========================================================= */
(function(){
  var NET = {on:false, host:false, seat:0, players:[], order:null, lastSend:0, lastIn:0,
             snap:null, snapAt:0, myChar:0, inAt:[0,0,0,0]};
  window.NET = NET;

  function g(){ return window.__g; }
  function karts(){ try { return g().karts; } catch(e){ return []; } }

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
  #nkToasts{position:fixed;top:14px;right:14px;z-index:70;display:flex;flex-direction:column;gap:6px}
  #nkToasts div{background:rgba(10,20,30,.92);border:1px solid #37627f;color:#dff;border-radius:10px;
    padding:8px 12px;font:700 14px "Baloo Bhaijaan 2",system-ui}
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

  var toastBox = document.createElement('div'); toastBox.id = 'nkToasts';
  document.body.appendChild(toastBox);
  function toast(t){
    var d = document.createElement('div'); d.textContent = t; toastBox.appendChild(d);
    setTimeout(function(){ d.remove(); }, 4000);
  }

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
  function myCharIndex(){
    try {
      var p = g().player;
      if(p && p.ch && typeof p.ch.i === 'number') return p.ch.i;
    } catch(e){}
    return 0;
  }

  function beginHost(){
    var gk = g();
    NET.myChar = myCharIndex();
    // ترتيب الشبكة: المقعد ٠ هو الهوست، وبعده الضيوف، وبعدهم بقية الشخصيات
    var order = [NET.myChar];
    var all = (gk.chars||[]).map(function(c){ return c.i; });
    var pool = all.filter(function(i){ return i !== NET.myChar; });
    var n = Math.min(4, Math.max(2, NET.players.length));
    for(var i=1;i<n;i++) order.push(pool.splice(0,1)[0]);
    while(order.length < 8) order.push(pool.splice(0,1)[0]);
    NET.order = order;
    NET.seat = 0;
    NET.on = true; NET.host = true;

    gk.startNet(NET.myChar, order);     // نفس الشبكة بالظبط عند الطرفين
    gk.skipCount && gk.skipCount();
    var ks = karts();
    for(var j=1;j<n;j++){
      if(!ks[j]) continue;
      ks[j].netCtrl = {steer:0, throttle:1, brake:0, nitro:false};
      ks[j].aiThrowT = 999;
      NET.inAt[j] = performance.now();     // نبدأ العد من دلوقتي عشان الانقطاع يبان
    }
    return {order: order, n: n};
  }

  function beginGuest(payload){
    var gk = g();
    var list = (window.Rooms && Rooms.players) || [];
    var myId = window.Rooms && window.Rooms.myId;
    var seat = 1;
    for(var i=0;i<list.length;i++){ if(list[i].id === myId){ seat = i; break; } }
    NET.seat = Math.max(0, Math.min(7, seat));
    NET.order = payload && payload.order || null;
    var myChar = NET.order ? NET.order[NET.seat] : myCharIndex();
    NET.myChar = myChar;
    NET.on = true; NET.host = false;
    if(NET.order) gk.startNet(myChar, NET.order);
    gk.skipCount && gk.skipCount();
    var ks = karts();
    for(var j=0;j<ks.length;j++) ks[j].aiThrowT = 999;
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
      onPlayers: function(list){ showList(list); },
      onMessage: function(m, role, pid){
        if(!m || !m.d) return;
        if(m.d.k === 'in'){
          var seat = seatOf(pid);
          if(seat < 1) return;
          var k = karts()[seat];
          if(!k) return;
          if(!k.netCtrl) k.netCtrl = {steer:0, throttle:1, brake:0, nitro:false};
          NET.inAt[seat] = performance.now();
          k.netCtrl.steer = Math.max(-1, Math.min(1, +m.d.s || 0));
          k.netCtrl.throttle = Math.max(0, Math.min(1, m.d.th == null ? 1 : +m.d.th));
          k.netCtrl.brake = Math.max(0, Math.min(1, +m.d.b || 0));
          k.netCtrl.nitro = !!m.d.n;
        }
      }
    });
    // لما حد يمشي: عربيته ترجع كمبيوتر والسباق يكمل
    var origOnPlayers = Rooms.onPlayers;
    Rooms.onPlayers = function(list){
      if(origOnPlayers) origOnPlayers(list);
      if(!NET.on || !NET.host) return;
      var ks = karts();
      for(var i=1;i<4;i++){
        if(!ks[i]) continue;
        var alive = (list||[]).length > i;
        if(!alive && ks[i].netCtrl){ ks[i].netCtrl = null; ks[i].aiThrowT = 0.8; toast('لاعب خرج — عربيته بقت كمبيوتر'); }
      }
    };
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
      onStart: function(d){
        beginGuest(d || {});
        status('بدأنا');
        toast('السباق بدأ');
      },
      onMessage: function(m){
        if(!m || !m.d) return;
        if(m.d.k === 'snap'){ NET.snap = m.d.k2; NET.snapAt = performance.now();
          if(m.d.st && window.__g && window.__g.state !== m.d.st && m.d.st !== 'select'){
            try { window.__g.state = m.d.st; } catch(e){}
          }
        }
      },
      onClosed: function(m){
        NET.on = false; NET.snap = null;
        status(m || 'الاتصال اتقطع');
        toast('المضيف خرج — السباق وقف');
      }
    });
  };

  document.getElementById('nkStart').onclick = function(){
    if(!window.Rooms) return;
    var info = beginHost();
    try { Rooms.start({order: info.order, seat: 0}); } catch(e){}
    status('السباق بدأ — ' + info.n + ' لاعبين');
  };

  document.getElementById('nkLeave').onclick = function(){
    if(window.Rooms) try { Rooms.leave(); } catch(e){}
    NET.on = false; NET.host = false; NET.snap = null;
    panel.classList.remove('on');
    btn.textContent = '🌐 أونلاين';
    status('');
  };

  /* ---------------- كل فريم ---------------- */
  var SNAP_MS = 55, IN_MS = 50;
  NET.tick = function(dt){
    if(!NET.on) return;
    var now = performance.now();
    var ks = karts(); if(!ks.length) return;

    if(NET.host){
      if(now - NET.lastSend < SNAP_MS) return;
      NET.lastSend = now;
      for(var sIdx=1;sIdx<4;sIdx++){
        var kk2 = ks[sIdx];
        if(!kk2 || !kk2.netCtrl) continue;
        if(NET.inAt[sIdx] && now - NET.inAt[sIdx] > 1500){
          kk2.netCtrl = null; kk2.aiThrowT = 0.8; NET.inAt[sIdx] = 0;
          toast('لاعب ' + (sIdx+1) + ' اتقطع — عربيته بقت كمبيوتر');
        }
      }
      // الترتيب بيتحسب عند الهوست ويتقرا زي ما هو عند الضيوف
      var orderIdx = ks.map(function(k,i){ return i; })
        .sort(function(a,b){ return (ks[b].prog||0) - (ks[a].prog||0); });
      var ranks = new Array(ks.length);
      for(var q=0;q<orderIdx.length;q++) ranks[orderIdx[q]] = q+1;
      var arr = [];
      for(var i=0;i<ks.length;i++){
        var k = ks[i];
        arr.push([Math.round(k.x*100)/100, Math.round(k.y*100)/100, Math.round(k.z*100)/100,
                  Math.round(k.head*1000)/1000, k.idx|0, k.lap|0, Math.round((k.prog||0)*10)/10, ranks[i]]);
      }
      try { Rooms.send({k:'snap', k2:arr, st:(window.__g?window.__g.state:'')}); } catch(e){}
      return;
    }

    if(now - NET.lastIn >= IN_MS && window.playerCtrl){
      NET.lastIn = now;
      try { Rooms.send({k:'in', s:playerCtrl.steer, th:playerCtrl.throttle, b:playerCtrl.brake, n:!!playerCtrl.nitro}); } catch(e){}
    }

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
      if(s.length > 6) kk.prog = s[6];
      if(s.length > 7 && j === NET.seat) NET.myRank = s[7];      // الترتيب يتحسب بنفس أرقام الهوست
      kk.mesh.position.set(kk.x, kk.y, kk.z);
      kk.mesh.rotation.y = kk.head;
    }
  };
})();
