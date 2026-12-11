#!/usr/bin/env node
// يبني index.html من data.json. عدّل data.json بس، وبعدين: node build.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const dataPath = join(here, 'data.json');
const outPath = join(here, 'index.html');

const data = JSON.parse(readFileSync(dataPath, 'utf8'));

// --- تحقق بسيط: لو الملف ناقص حاجة، البناء يقف ويقول إيه الناقص
const problems = [];
if (!data.owner || !data.owner.name) problems.push('owner.name');
if (!data.chairman || !Array.isArray(data.chairman.summary)) problems.push('chairman.summary');
if (!Array.isArray(data.departments) || data.departments.length !== 7) problems.push('departments (لازم ٧)');
(data.departments || []).forEach((d, i) => {
  ['id', 'name', 'state', 'updated'].forEach(k => { if (!d[k]) problems.push('departments[' + i + '].' + k); });
  ['missing', 'wants', 'working'].forEach(k => { if (!Array.isArray(d[k])) problems.push('departments[' + i + '].' + k + ' (لازم قايمة)'); });
});
if (problems.length) {
  console.error('data.json فيه مشاكل:\n- ' + problems.join('\n- '));
  process.exit(1);
}


const TEMPLATE = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#0a0b0d">
<title>مجلس الإدارة — الشغل بتاعنا</title>
<style>
:root{
  --bg:#0a0b0d; --panel:#12161a; --panel2:#171d23; --line:#242c34;
  --txt:#e9edf1; --muted:#93a0ac; --mint:#6ee7b7; --amber:#f5c451; --blue:#8fb8ff;
}
*{box-sizing:border-box}
html,body{margin:0;padding:0}
body{
  background:var(--bg); color:var(--txt);
  font:16px/1.8 system-ui,-apple-system,"Segoe UI",Tahoma,"Noto Naskh Arabic",Arial,sans-serif;
  -webkit-text-size-adjust:100%;
  overflow-wrap:anywhere; word-break:normal;
}
body.locked{overflow:hidden}
.wrap{max-width:580px;margin:0 auto;padding:16px 14px calc(36px + env(safe-area-inset-bottom))}
a{color:var(--blue);text-decoration:none}

/* الهيدر */
.kicker{font-size:12px;letter-spacing:.5px;color:var(--muted);margin-bottom:10px}
.owner{display:flex;align-items:center;gap:12px;background:linear-gradient(180deg,#151b21,#10151a);
  border:1px solid var(--line);border-radius:18px;padding:14px}
.avatar{width:44px;height:44px;border-radius:14px;background:#1d2630;color:var(--txt);
  display:flex;align-items:center;justify-content:center;font-weight:700;font-size:18px;flex:0 0 auto}
.owner-name{font-size:19px;font-weight:700;line-height:1.4}
.owner-role{font-size:12.5px;color:var(--muted);line-height:1.6}
.chair{margin-top:10px;background:var(--panel);border:1px solid var(--line);border-inline-start:3px solid var(--mint);
  border-radius:18px;padding:14px}
.chair-head{display:flex;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap}
.chair-head strong{font-size:17px}
.tag{font-size:11.5px;color:#0a0b0d;background:var(--mint);border-radius:999px;padding:2px 9px;font-weight:700}
.chair p{margin:0 0 8px;font-size:14.5px;color:#cfd8e0;line-height:1.85}
.chair p:last-child{margin-bottom:0}

/* مستني منك */
.waiting{margin-top:14px;background:#15120a;border:1px solid #3a2f14;border-radius:18px;padding:0 14px}
.waiting>summary{display:flex;align-items:center;gap:8px;font-weight:700;font-size:15px;padding:13px 0;
  cursor:pointer;list-style:none}
.waiting>summary::-webkit-details-marker{display:none}
.waiting>summary .hint{margin-inline-start:auto;font-size:11.5px;color:#8d7a52;font-weight:400}
.waiting[open]>summary{border-bottom:1px solid #2b2413;margin-bottom:2px}
.waiting .count{background:var(--amber);color:#1a1405;border-radius:999px;padding:0 8px;font-size:12.5px;line-height:20px}
.wlist{padding-bottom:10px}
.witem{display:block;width:100%;text-align:right;font:inherit;color:inherit;background:transparent;border:0;
  border-top:1px solid #2b2413;padding:10px 0;cursor:pointer}
.witem:first-of-type{border-top:0;padding-top:2px}
.witem:active{opacity:.7}
.wdept{display:block;font-size:11.5px;color:var(--amber);margin-bottom:2px}
.wtext{display:block;font-size:14px;color:#e4e9ee;line-height:1.75}
.witem .go{font-size:11.5px;color:var(--muted);margin-inline-start:4px}

/* روابط سريعة */
.quick{display:flex;gap:8px;overflow-x:auto;padding:14px 0 4px;-webkit-overflow-scrolling:touch}
.quick a{flex:0 0 auto;font-size:13px;color:#cfd8e0;background:var(--panel2);border:1px solid var(--line);
  border-radius:999px;padding:7px 14px;white-space:nowrap}

/* الخريطة: مربع فوق، وخطوط مرسومة، وسبعة مربعات تحت */
.chart{margin-top:14px}
.node-owner{display:flex;align-items:center;gap:12px;background:linear-gradient(180deg,#151b21,#10151a);
  border:1px solid #33404c;border-radius:18px;padding:12px 14px}
.stem{width:2px;height:20px;background:#2b343d;margin:0 auto}
.node-chair{background:var(--panel);border:1px solid var(--line);border-inline-start:3px solid var(--mint);
  border-radius:18px;padding:12px 14px}
.node-chair .chair-head{margin-bottom:0}
.node-chair p{margin:7px 0 0;font-size:13px;color:#cfd8e0;line-height:1.75}
.branch{position:relative;display:grid;grid-template-columns:1fr 1fr;gap:10px 20px}
.branch:before{content:"";position:absolute;top:0;bottom:0;left:50%;width:2px;margin-left:-1px;background:#2b343d}
.node{position:relative;display:flex;flex-direction:column;gap:6px;text-align:right;font:inherit;color:inherit;
  cursor:pointer;background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:11px;
  transition:transform .12s ease, border-color .12s ease}
.node:active{transform:scale(.995);border-color:#3a4a58}
.node:nth-child(odd):before{content:"";position:absolute;top:50%;left:-10px;width:10px;height:2px;margin-top:-1px;background:#2b343d}
.node:nth-child(even):before{content:"";position:absolute;top:50%;right:-10px;width:10px;height:2px;margin-top:-1px;background:#2b343d}
.node.wide{grid-column:1 / -1;justify-self:center;width:66%}
.node.wide:before{content:none}
.node-top{display:flex;align-items:center;gap:7px}
.icon{width:24px;height:24px;border-radius:8px;background:#1d2630;display:flex;align-items:center;
  justify-content:center;font-size:12px;color:var(--mint);flex:0 0 auto}
.nname{font-size:13.5px;font-weight:700;line-height:1.45;flex:1 1 auto}
.nbadge{font-size:10.5px;font-weight:700;color:#1a1405;background:var(--amber);border-radius:999px;
  padding:0 6px;line-height:16px;flex:0 0 auto}
.nstate{font-size:11.5px;color:#a9b6c1;line-height:1.65;display:-webkit-box;-webkit-line-clamp:2;
  -webkit-box-orient:vertical;overflow:hidden}

/* الشريط الجانبي + الفوتر */
.side{margin-top:4px;background:var(--panel);border:1px dashed #2f3a44;border-radius:16px;padding:12px 14px}
.side b{font-size:14px}
.side span{display:block;font-size:12.5px;color:var(--muted);line-height:1.75;margin-top:3px}
footer{margin-top:18px;font-size:11.5px;color:#6f7b87;line-height:1.8;text-align:center}

/* الشيت */
.sheet{position:fixed;inset:0;z-index:50;display:none}
.sheet.open{display:block}
.sheet-bg{position:absolute;inset:0;background:rgba(0,0,0,.6)}
.panel{position:absolute;inset-inline:0;bottom:0;max-height:92vh;display:flex;flex-direction:column;
  background:#0d1115;border-top:1px solid #2b343d;border-radius:22px 22px 0 0;
  animation:up .22s ease-out}
@keyframes up{from{transform:translateY(24px);opacity:.6}to{transform:translateY(0);opacity:1}}
.panel-head{display:flex;align-items:center;gap:10px;padding:12px 14px;border-bottom:1px solid #1d242b;
  position:sticky;top:0;background:#0d1115;border-radius:22px 22px 0 0;z-index:2}
.back{font:inherit;font-size:14px;color:var(--mint);background:#16201b;border:1px solid #264437;
  border-radius:12px;padding:6px 14px;cursor:pointer}
.panel-title{flex:1 1 auto;min-width:0}
.panel-title b{display:block;font-size:16px;line-height:1.5}
.panel-title span{display:block;font-size:11.5px;color:var(--muted)}
.panel-body{overflow-y:auto;-webkit-overflow-scrolling:touch;padding:12px 14px calc(26px + env(safe-area-inset-bottom))}
.block{background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:12px 14px;margin-bottom:10px}
.block h3{margin:0 0 8px;font-size:13px;color:var(--muted);font-weight:700;letter-spacing:.2px}
.block ul{margin:0;padding:0;list-style:none}
.block li{position:relative;padding-inline-start:16px;font-size:14px;line-height:1.85;margin-bottom:8px;color:#dfe6ec}
.block li:last-child{margin-bottom:0}
.block li:before{content:"•";position:absolute;inset-inline-start:0;color:#5b6875}
.block.missing{border-inline-start:3px solid #7d6a3a}
.block.wants{border-inline-start:3px solid var(--amber);background:#15120a}
.block.wants li:before{color:var(--amber)}
.block.working{border-inline-start:3px solid var(--mint)}
.block.working li:before{color:var(--mint)}
.none{font-size:14px;color:#7f8b96;margin:0}
.pipe li{display:flex;flex-direction:column;gap:2px;padding-inline-start:0;margin-bottom:10px}
.pipe li:before{content:none}
.pipe .pn{font-size:14px;color:#dfe6ec}
.pipe .ps{font-size:12.5px;color:var(--muted);line-height:1.7}
.pipe .ps.unknown{color:#8a7a5e}
.links{display:flex;flex-wrap:wrap;gap:8px}
.links a{font-size:13px;background:#16202a;border:1px solid #26333f;border-radius:999px;padding:6px 13px}
.upd{font-size:11.5px;color:#6f7b87;text-align:center;margin-top:2px}
@media (prefers-reduced-motion:reduce){.panel{animation:none}.node{transition:none}}
</style>
</head>
<body>
<div id="app"></div>
<div class="sheet" id="sheet" aria-hidden="true">
  <div class="sheet-bg" data-close="1"></div>
  <div class="panel" role="dialog" aria-modal="true" aria-labelledby="sheetName">
    <div class="panel-head">
      <button class="back" data-close="1" type="button">رجوع</button>
      <div class="panel-title"><b id="sheetName"></b><span id="sheetMgr"></span></div>
    </div>
    <div class="panel-body" id="sheetBody"></div>
  </div>
</div>
<script>
var DATA = null;

function esc(s){
  return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){
    return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];
  });
}
function list(items, emptyText){
  if(!items || !items.length){ return '<p class="none">' + esc(emptyText) + '</p>'; }
  return '<ul>' + items.map(function(t){ return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>';
}
function briefOf(d){
  var s = String(d.brief || d.state || '');
  var m = /^[^.!؟]{8,60}/.exec(s);
  if(m){ s = m[0]; }
  if(s.length > 46){
    var cut = s.slice(0, 46);
    var sp = cut.lastIndexOf(' ');
    if(sp > 24){ cut = cut.slice(0, sp); }
    s = cut.replace(/[،,؛;: ]+$/, '') + '…';
  }
  return s;
}
function deptById(data, id){
  for(var i=0;i<data.departments.length;i++){ if(data.departments[i].id === id) return data.departments[i]; }
  return null;
}

function renderHome(data){
  var waitTotal = 0;
  data.departments.forEach(function(d){ waitTotal += (d.wants || []).length; });

  var h = '<div class="wrap">';
  h += '<div class="kicker">لوحة مجلس الإدارة</div>';

  if(waitTotal){
    h += '<details class="waiting"><summary>مستني منك<span class="count">' + waitTotal + '</span><span class="hint">اضغط تشوفها</span></summary><div class="wlist">';
    data.departments.forEach(function(d){
      (d.wants || []).forEach(function(w){
        h += '<button class="witem" type="button" data-open="' + esc(d.id) + '">';
        h += '<span class="wdept">' + esc(d.name) + '</span>';
        h += '<span class="wtext">' + esc(w) + '</span></button>';
      });
    });
    h += '</div></details>';
  }

  // الخريطة: انت فوق، تحتك رئيس المجلس، ومنه طالع سبعة مديرين
  h += '<div class="chart">';
  h += '<div class="node-owner"><div class="avatar">' + esc((data.owner.name || 'م').slice(0,1)) + '</div><div>';
  h += '<div class="owner-name">' + esc(data.owner.name) + '</div>';
  h += '<div class="owner-role">' + esc(data.owner.role) + '</div></div></div>';
  h += '<div class="stem"></div>';
  h += '<div class="node-chair"><div class="chair-head"><span class="tag">' + esc(data.chairman.role) + '</span>';
  h += '<strong>' + esc(data.chairman.name) + '</strong></div>';
  (data.chairman.summary || []).forEach(function(p){ h += '<p>' + esc(p) + '</p>'; });
  h += '</div>';
  h += '<div class="stem"></div>';
  h += '<div class="branch">';
  data.departments.forEach(function(d, i){
    var n = (d.wants || []).length;
    var wide = (i === data.departments.length - 1 && data.departments.length % 2 === 1);
    h += '<button class="node' + (wide ? ' wide' : '') + '" type="button" data-open="' + esc(d.id) + '" aria-label="' + esc(d.name) + (n ? ' — ' + n + ' مستني منك' : '') + '">';
    h += '<span class="node-top"><span class="icon">' + esc(d.icon || '•') + '</span>';
    h += '<span class="nname">' + esc(d.name) + '</span>';
    if(n){ h += '<span class="nbadge">' + n + '</span>'; }
    h += '</span>';
    h += '<span class="nstate">' + esc(briefOf(d)) + '</span>';
    h += '</button>';
  });
  h += '</div></div>';

  if(data.quick && data.quick.length){
    h += '<div class="quick">';
    data.quick.forEach(function(q){
      h += '<a href="' + esc(q.url) + '" target="_blank" rel="noopener">' + esc(q.label) + '</a>';
    });
    h += '</div>';
  }

  if(data.side && data.side.name){
    h += '<div class="side"><b>' + esc(data.side.name) + '</b><span>' + esc(data.side.note) + '</span></div>';
  }

  h += '<footer>' + esc(data.footer) + '<br>آخر تحديث للوحة: ' + esc(data.updated_label) + '</footer>';
  h += '</div>';

  document.getElementById('app').innerHTML = h;
}

function renderSheet(data, id){
  var d = deptById(data, id);
  if(!d) return;
  document.getElementById('sheetName').textContent = d.name;
  document.getElementById('sheetMgr').textContent = d.manager || '';

  var b = '';
  b += '<div class="block missing"><h3>ايه الناقص عندي</h3>' + list(d.missing, 'مفيش حاجة ناقصة.') + '</div>';
  b += '<div class="block wants"><h3>عايز منك</h3>' + list(d.wants, 'لا شيء مطلوب منك.') + '</div>';
  b += '<div class="block working"><h3>بيعمل ايه دلوقتي</h3>' + list(d.working, 'مفيش شغل جاري دلوقتي.') + '</div>';

  if(d.pipeline && d.pipeline.length){
    b += '<div class="block"><h3>شغل مفتوح</h3><ul class="pipe">';
    d.pipeline.forEach(function(p){
      var unk = /^غير معروف/.test(p.status || '');
      b += '<li><span class="pn">' + esc(p.name) + '</span><span class="ps' + (unk ? ' unknown' : '') + '">' + esc(p.status) + '</span></li>';
    });
    b += '</ul></div>';
  }

  if(d.links && d.links.length){
    b += '<div class="block"><h3>روابط</h3><div class="links">';
    d.links.forEach(function(l){ b += '<a href="' + esc(l.url) + '" target="_blank" rel="noopener">' + esc(l.label) + '</a>'; });
    b += '</div></div>';
  }

  b += '<div class="upd">آخر تحديث: ' + esc(d.updated) + '</div>';
  document.getElementById('sheetBody').innerHTML = b;
  document.getElementById('sheetBody').scrollTop = 0;
}

var sheet = document.getElementById('sheet');
var openId = null;

function openSheet(id, push){
  if(!DATA || !deptById(DATA, id)) return;
  openId = id;
  renderSheet(DATA, id);
  sheet.classList.add('open');
  sheet.setAttribute('aria-hidden','false');
  document.body.classList.add('locked');
  if(push !== false){
    try{ history.pushState({sheet:id}, '', '#d=' + id); }catch(e){}
  }
}
function closeSheet(){
  if(!openId) return;
  openId = null;
  sheet.classList.remove('open');
  sheet.setAttribute('aria-hidden','true');
  document.body.classList.remove('locked');
}

document.addEventListener('click', function(e){
  var t = e.target.closest('[data-open]');
  if(t){ e.preventDefault(); openSheet(t.getAttribute('data-open'), true); return; }
  var c = e.target.closest('[data-close]');
  if(c){
    e.preventDefault();
    if(history.state && history.state.sheet){ history.back(); }
    else { closeSheet(); try{ history.replaceState(null,'',location.pathname + location.search); }catch(err){} }
  }
});

window.addEventListener('popstate', function(){ closeSheet(); });
window.addEventListener('keydown', function(e){ if(e.key === 'Escape'){ closeSheet(); } });

// الصفحة بتقرا data.json عند الفتح، فملف البيانات هو المصدر الوحيد
document.getElementById('app').innerHTML = '<div class="wrap"><p class="none">بيتحمّل…</p></div>';
fetch('data.json', {cache:'no-store'}).then(function(r){
  if(!r.ok) throw new Error('http ' + r.status);
  return r.json();
}).then(function(d){
  if(!d || !d.departments || !d.departments.length) throw new Error('bad data');
  DATA = d;
  renderHome(DATA);
  var m = /(?:^|[#&])d=([a-z0-9_-]+)/i.exec(location.hash || '');
  if(m){ openSheet(m[1], false); }
}).catch(function(){
  document.getElementById('app').innerHTML = '<div class="wrap"><p class="none">مش قادر أقرا بيانات اللوحة (data.json). جرّب تحديث الصفحة.</p></div>';
});
</script>
</body>
</html>
`;

const html = TEMPLATE;
writeFileSync(outPath, html, 'utf8');
console.log('تم بناء index.html — ' + data.departments.length + ' مديرين، ' +
  data.departments.reduce((a, d) => a + (d.wants || []).length, 0) + ' حاجة مستنية منك، ' +
  (html.length / 1024).toFixed(1) + ' كيلوبايت');
