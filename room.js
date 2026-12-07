/* أركيد — طبقة الغرف والشات والصوت (نسخة واحدة لكل الألعاب الأونلاين)
   الاستخدام:
     Room.init({game:"dom", name:"مصطفى"})
     Room.host()            -> code
     Room.join(code)
     Room.send({k:"play",...})
     Room.on("state", fn)   // أي رسالة من لاعب تاني بتوصل هنا
     Room.setPlayers([ids]) // للصوت
     Room.mountChat({box,input,sendBtn,toggleBtn,voiceBtn,audioEl})
*/
window.Room = (function(){
  "use strict";
  var R = {
    game:"", name:"", myId:"", room:"", host:false,
    topic:"", es:null, seen:{}, online:false,
    handlers:{}, players:[], pc:null, local:null, voiceOn:false, chatOn:true, audioEl:null
  };

  function rid(n){ var s="",d="0123456789"; for(var i=0;i<n;i++) s+=d[Math.floor(Math.random()*10)]; return s; }
  function myId(){
    var k="arkeed_pid", v=sessionStorage.getItem(k);
    if(!v){ v=rid(10); sessionStorage.setItem(k,v); }
    return v;
  }
  function on(kind, fn){ (R.handlers[kind]=R.handlers[kind]||[]).push(fn); }
  function emit(kind, data){ (R.handlers[kind]||[]).forEach(function(f){ try{ f(data); }catch(e){} }); }

  function netStatus(t){ emit("net", t||""); }

  function send(obj){
    obj.from = R.myId;
    return fetch("https://ntfy.sh/"+R.topic, {method:"POST", body:JSON.stringify(obj)})
      .then(function(r){ if(!r.ok) throw new Error("send "+r.status); return true; })
      .catch(function(e){ netStatus("مشكلة في الاتصال: "+e.message); });
  }

  function connect(){
    if(R.es){ try{ R.es.close(); }catch(e){} }
    R.es = new EventSource("https://ntfy.sh/"+R.topic+"/sse");
    R.es.onopen = function(){ R.online=true; netStatus(""); };
    R.es.onerror = function(){ R.online=false; netStatus("الاتصال اتقطع، بنحاول نرجع…"); };
    R.es.onmessage = function(ev){
      var env; try{ env=JSON.parse(ev.data); }catch(e){ return; }
      if(env.event!=="message" || !env.message) return;
      if(env.id){ if(R.seen[env.id]) return; R.seen[env.id]=1; }
      var m; try{ m=JSON.parse(env.message); }catch(e){ return; }
      dispatch(m);
    };
  }

  function dispatch(m){
    if(!m || !m.k) return;
    if(m.from === R.myId) return;
    if(m.k === "chat"){ emit("chat", {name:m.name||"لاعب", text:m.text||""}); return; }
    if(m.k === "rtc"){ if(m.to === R.myId) onRtc(m); return; }
    emit(m.k, m);
  }

  /* ---------- voice (WebRTC, signalling over the same relay) ---------- */
  function voiceLabel(t){ emit("voicestatus", t); }
  function newPC(peer){
    var p = new RTCPeerConnection({iceServers:[
      {urls:"stun:stun.l.google.com:19302"},
      {urls:"stun:stun1.l.google.com:19302"}
    ]});
    p.onicecandidate = function(e){ if(e.candidate) send({k:"rtc", to:peer, kind:"ice", data:e.candidate}); };
    p.ontrack = function(e){
      if(R.audioEl){ R.audioEl.srcObject = e.streams[0]; R.audioEl.play().catch(function(){}); }
      emit("remotestream", e.streams[0]);
    };
    p.onconnectionstatechange = function(){
      if(p.connectionState==="connected") voiceLabel("شغال");
      else if(p.connectionState==="failed" || p.connectionState==="disconnected") voiceLabel("فشل الاتصال");
    };
    return p;
  }
  function getMic(){
    return navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true, noiseSuppression:true}});
  }
  function startVoice(){
    if(R.players.length > 2){ emit("voiceerror", "الصوت لاتنين بس"); return; }
    var peer = R.players.filter(function(id){ return id !== R.myId; })[0];
    if(!peer){ emit("voiceerror", "مفيش لاعب تاني في الغرفة"); return; }
    voiceLabel("بنجهّز…");
    getMic().then(function(st){
      R.local = st;
      R.pc = newPC(peer);
      st.getTracks().forEach(function(tr){ R.pc.addTrack(tr, st); });
      return R.pc.createOffer().then(function(o){ return R.pc.setLocalDescription(o); }).then(function(){
        send({k:"rtc", to:peer, kind:"offer", data:R.pc.localDescription});
      });
    }).catch(function(){
      voiceLabel("مقفول");
      emit("voiceerror", "المتصفح رفض إذن الميكروفون");
    });
    R.voiceOn = true;
  }
  function stopVoice(){
    R.voiceOn = false;
    if(R.pc){ try{ R.pc.close(); }catch(e){} R.pc = null; }
    if(R.local){ R.local.getTracks().forEach(function(t){ t.stop(); }); R.local = null; }
    voiceLabel("مقفول");
  }
  function onRtc(m){
    if(m.kind === "offer"){
      voiceLabel("بيرن…");
      getMic().then(function(st){
        R.local = st;
        R.pc = newPC(m.from);
        st.getTracks().forEach(function(tr){ R.pc.addTrack(tr, st); });
        return R.pc.setRemoteDescription(new RTCSessionDescription(m.data)).then(function(){
          return R.pc.createAnswer();
        }).then(function(a){ return R.pc.setLocalDescription(a); }).then(function(){
          send({k:"rtc", to:m.from, kind:"answer", data:R.pc.localDescription});
        });
      }).catch(function(){ voiceLabel("مقفول"); });
    } else if(m.kind === "answer"){
      if(R.pc) R.pc.setRemoteDescription(new RTCSessionDescription(m.data)).catch(function(){});
    } else if(m.kind === "ice"){
      if(R.pc) R.pc.addIceCandidate(new RTCIceCandidate(m.data)).catch(function(){});
    }
  }

  /* ---------- chat UI ---------- */
  function esc(s){ return String(s).replace(/[&<>"]/g, function(c){ return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]; }); }
  function addChat(box, name, text){
    var d = document.createElement("div");
    d.innerHTML = "<b style='color:#e8eefc'>"+esc(name)+"</b>: "+esc(text);
    box.appendChild(d); box.scrollTop = box.scrollHeight;
  }
  function mountChat(o){
    var box = o.box, input = o.input;
    if(o.audioEl) R.audioEl = o.audioEl;
    on("chat", function(m){ if(box) addChat(box, m.name, m.text); });
    function sendMsg(){
      var v = input.value.trim(); if(!v) return;
      input.value = "";
      if(box) addChat(box, R.name+" (انت)", v);
      send({k:"chat", name:R.name, text:v});
    }
    if(o.sendBtn) o.sendBtn.onclick = sendMsg;
    if(input) input.addEventListener("keydown", function(e){ if(e.key==="Enter") sendMsg(); });
    if(o.toggleBtn) o.toggleBtn.onclick = function(){
      R.chatOn = !R.chatOn;
      if(box) box.style.display = R.chatOn ? "block" : "none";
      if(input && input.parentNode) input.parentNode.style.display = R.chatOn ? "flex" : "none";
      o.toggleBtn.textContent = R.chatOn ? "اقفل الشات" : "افتح الشات";
    };
    on("voicestatus", function(t){ if(o.voiceBtn) o.voiceBtn.textContent = "صوت: "+(t||"مقفول"); });
    on("voiceerror", function(t){ emit("message", t); });
    if(o.voiceBtn) o.voiceBtn.onclick = function(){ if(R.voiceOn) stopVoice(); else startVoice(); };
    on("message", function(t){ if(o.msgEl) o.msgEl.textContent = t; });
  }

  /* ---------- rooms ---------- */
  function init(cfg){
    R.game = cfg.game || "x";
    R.name = (cfg.name || "لاعب").trim().slice(0,12);
    R.myId = myId();
    R.topic = "arkeed-"+R.game+"-";
    return R;
  }
  function host(){
    R.host = true;
    R.room = rid(5);
    R.topic = "arkeed-"+R.game+"-"+R.room;
    connect();
    return R.room;
  }
  function join(code){
    R.host = false;
    R.room = String(code||"").replace(/\D/g,"");
    R.topic = "arkeed-"+R.game+"-"+R.room;
    connect();
    setTimeout(function(){ send({k:"join", name:R.name}); }, 400);
    setTimeout(function(){ send({k:"sync"}); }, 1600);
    return R.room;
  }
  function setPlayers(ids){ R.players = ids || []; }

  return {
    init:init, host:host, join:join, send:send, on:on, emit:emit,
    mountChat:mountChat, setPlayers:setPlayers,
    startVoice:startVoice, stopVoice:stopVoice,
    get room(){ return R.room; }, get isHost(){ return R.host; }, get myId(){ return R.myId; },
    get name(){ return R.name; }, get online(){ return R.online; }
  };
})();
