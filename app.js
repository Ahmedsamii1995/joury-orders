/* Joury Flower — دفتر الطلبات
   Static app + Google Sheet (through the Apps Script web app). */

var BUILD = 'الإصدار 14 — 01/01 22:05';
var API = 'https://script.google.com/macros/s/AKfycbwVMT7c5MjCx4yXh6b367JdLnsO3SiXEi6d4K8pNMQXLzMRoeCHZKIz4BV9wkWDFut4/exec';
var SHEET_URL = 'https://docs.google.com/spreadsheets/d/1Ig8_Mqr3rw928QnhyWdmKgktYIBoot9M03KijmO5iKA/edit';

var K = { code:'jf_code', orders:'jf_orders', queue:'jf_queue', synced:'jf_synced', dev:'jf_dev' };
function deviceId(){
  var d = localStorage.getItem(K.dev);
  if(!d){
    d = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2,10);
    try { localStorage.setItem(K.dev, d); } catch(e) {}
  }
  return d;
}

var STATUS = {
  new:{ t:'جديد', c:'pill-new' },
  out:{ t:'خرج للتوصيل', c:'pill-out' },
  delivered:{ t:'اتسلّم', c:'pill-delivered' },
  cancelled:{ t:'ملغي', c:'pill-cancelled' }
};
var PAY = { cash:'كاش عند التسليم', instapay:'إنستاباي' };

var AREAS = ['مدينة نصر','المعادي','التجمع الخامس','مصر الجديدة','وسط البلد','الزمالك','المهندسين',
             'الشيخ زايد','٦ أكتوبر','الرحاب','مدينة الشروق','حلوان','شبرا','العبور','المقطم',
             'شبرا الخيمة','حدائق الأهرام','فيصل','الدقي','العجوزة'];
var AREA_RENAMES = { 'التجمع': 'التجمع الخامس' };
var NONE_AREA = 'غير محدد';

function customAreas(){ return readJSON('jf_areas', []); }
function rememberArea(a){
  a = String(a || '').trim();
  if(!a) return;
  var c = customAreas();
  var k = areaKey(a);
  var known = AREAS.concat(c).some(function(x){ return areaKey(x) === k; });
  if(!known){ c.push(a); saveJSON('jf_areas', c); }
}
function allAreas(){
  var out = [], seen = {};
  function add(a){
    a = String(a || '').trim();
    if(!a) return;
    var k = areaKey(a);
    if(!k || seen[k]) return;
    seen[k] = 1;
    out.push(a);
  }
  AREAS.forEach(add);
  customAreas().forEach(add);
  S.orders.forEach(function(o){ add(areaOf(o)); });
  return out;
}
function areaOf(o){
  var a = String(o.area || '').trim();
  return AREA_RENAMES[a] || a;
}
function areaKey(a){
  return String(a || '')
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[\u0623\u0625\u0622\u0627]/g, '\u0627')
    .replace(/[\u0629\u0647]/g, '\u0647')
    .replace(/[\u0649\u064A]/g, '\u064A')
    .replace(/\s+/g, '')
    .trim();
}
function canonArea(a){
  var k = areaKey(a);
  if(!k) return '';
  var list = AREAS.concat(customAreas());
  for(var i=0;i<list.length;i++){ if(areaKey(list[i]) === k) return list[i]; }
  for(var j=0;j<S.orders.length;j++){
    var x = areaOf(S.orders[j]);
    if(x && areaKey(x) === k) return x;
  }
  return String(a).trim();
}

var S = {
  code: localStorage.getItem(K.code) || '',
  orders: readJSON(K.orders, []),
  queue: readJSON(K.queue, []),
  syncedAt: Number(localStorage.getItem(K.synced) || 0),
  online: navigator.onLine !== false,
  period: 'day',
  period2: 'day',
  repMode: 'month',
  repKey: '',
  repFrom: '',
  repTo: '',
  area: '',
  status: '',
  search: '',
  editing: null,
  shareType: 'pct',
  pay: '',
  formStatus: 'new',
  waOrder: null,
  installEvt: null,
  busy: false,
  flushing: false
};

/* ---------- tiny helpers ---------- */
function $(id){ return document.getElementById(id); }
function readJSON(k, d){ try{ var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; }catch(e){ return d; } }
function saveJSON(k, v){ try{ localStorage.setItem(k, JSON.stringify(v)); }catch(e){} }
function pad(n){ return String(n).padStart(2,'0'); }
function isoDate(d){ return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate()); }
function todayISO(){ return isoDate(new Date()); }
function parseDay(s){
  if(!s) return null;
  s = String(s);
  var m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if(m) return new Date(+m[1], +m[2]-1, +m[3]);
  var d = new Date(s);
  return isNaN(d) ? null : new Date(d.getFullYear(), d.getMonth(), d.getDate());
}
function num(v){ var n = Number(v); return isNaN(n) ? 0 : n; }
function money(n){
  var v = Math.round(num(n));
  return v.toLocaleString('en-US');
}
function esc(s){
  return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){
    return ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' })[c];
  });
}
function uid(){ return 'o' + Date.now().toString(36) + Math.random().toString(36).slice(2,5); }
function nowLocal(){
  var d = new Date();
  return d.getFullYear() + '-' + pad(d.getMonth()+1) + '-' + pad(d.getDate()) + 'T'
       + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
}
function stamp(o){
  var t = Date.parse(String(o.createdAt || '').replace(' ', 'T'));
  return isNaN(t) ? 0 : t;
}

function grossOf(o){ return num(o.amount) - num(o.cost); }
function expOf(o){ return num(o.deliveryCost) + num(o.packagingCost); }
function profitOf(o){ return grossOf(o) - expOf(o); }
function shareOf(o){
  var p = profitOf(o);
  if(o.shareType === 'all') return p;
  if(o.shareValue === '' || o.shareValue == null) return p;
  if((o.shareType || 'pct') === 'pct') return p * num(o.shareValue) / 100;
  return num(o.shareValue);
}
function isCancelled(o){ return o.status === 'cancelled'; }
function shareSet(o){
  if(!o) return false;
  if(o.shareType === 'all') return true;
  var v = o.shareValue;
  if(v === '' || v === null || v === undefined) return false;
  return !isNaN(Number(v));
}

/* ---------- whatsapp ---------- */
var WA_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 2a8 8 0 0 1 0 16 8 8 0 0 1-4.1-1.1l-.4-.2-2.7.7.7-2.6-.2-.4A8 8 0 0 1 12 4zm-3 4c-.3 0-.6.1-.8.4-.3.3-.7.8-.7 1.5 0 .8.5 1.6 1.4 2.6 1 1.1 2.2 1.8 3.4 2.1.9.3 1.4.2 1.8 0 .5-.2.8-.6.9-1 .1-.3.1-.6 0-.7l-.2-.2-1.3-.6c-.2-.1-.4-.1-.5.1l-.4.5c-.1.1-.3.2-.5.1-.5-.2-1.1-.6-1.6-1.2-.4-.5-.6-.8-.7-1 0-.2 0-.3.1-.4l.4-.4c.1-.2.2-.3.1-.5l-.5-1.2c-.1-.2-.2-.2-.3-.2h-.5z" fill="currentColor"/></svg>';

function waNumber(phone){
  var d = String(phone || '').replace(/\D/g, '');
  if(!d) return '';
  if(d.indexOf('00') === 0) d = d.slice(2);
  if(d.charAt(0) === '0') d = '20' + d.slice(1);
  else if(d.indexOf('20') === 0) d = d;
  else if(d.length === 10 && d.charAt(0) === '1') d = '20' + d;
  return d.length >= 8 ? d : '';
}

function waName(o){
  var n = String(o.customer || '').trim();
  return n ? 'يا ' + n : 'أهلاً';
}

function waBody(o){
  var prod = String(o.product || '').trim();
  var area = areaOf(o);
  var when = o.deliveryDate ? fmtDay(o.deliveryDate) : '';
  return { name: waName(o), prod: prod, area: area, when: when };
}

var WA_TEMPLATES = [
  { key:'confirm', label:'تأكيد الطلب', build:function(o){
      var b = waBody(o);
      return b.name + ' 🌸\nاستلمنا طلبك من جوري فلاور'
        + (b.prod ? ': ' + b.prod : '')
        + ' بمبلغ ' + money(o.amount) + ' ج.م'
        + (b.when ? '، والتسليم ' + b.when : '')
        + (b.area ? ' في ' + b.area : '') + '.\nلو محتاج أي تعديل كلمني هنا. — جوري فلاور';
  }},
  { key:'out', label:'خرج للتوصيل', build:function(o){
      var b = waBody(o);
      return b.name + ' 🌸\nطلبك من جوري فلاور'
        + (b.prod ? ' (' + b.prod + ')' : '')
        + ' خرج للتوصيل النهاردة'
        + (b.area ? ' وواصل ' + b.area : '') + ' إن شاء الله.\nخليك مستعد للتليفون. — جوري فلاور';
  }},
  { key:'done', label:'شكر بعد التسليم', build:function(o){
      var b = waBody(o);
      return b.name + '، شكراً إنك اخترت جوري فلاور 🌸\nنورتنا'
        + (b.prod ? ' بال' + b.prod : '') + '.\nلو حبيت ورد تاني في أي وقت أنا موجود. — جوري فلاور';
  }}
];

function openWa(id){
  var o = S.orders.find(function(x){ return x.id === id; });
  if(!o) return;
  if(!waNumber(o.phone)){ toast('مفيش رقم موبايل صح في الطلب ده'); return; }
  S.waOrder = o;
  $('waTitle').textContent = 'رسالة لـ ' + (o.customer || 'العميل');
  $('waMsgs').innerHTML = WA_TEMPLATES.map(function(t, i){
    return '<button type="button" class="wa-msg" data-wa-i="' + i + '">'
      + '<b>' + esc(t.label) + '</b>'
      + '<span>' + esc(t.build(o)) + '</span>'
    + '</button>';
  }).join('');
  $('waSheet').hidden = false;
}

function closeWa(){ $('waSheet').hidden = true; S.waOrder = null; }

function sendWa(i){
  var o = S.waOrder;
  var t = WA_TEMPLATES[i];
  if(!o || !t) return;
  var url = 'https://wa.me/' + waNumber(o.phone) + '?text=' + encodeURIComponent(t.build(o));
  closeWa();
  window.open(url, '_blank');
}

function toast(msg, ms){
  var t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(function(){ t.hidden = true; }, ms || 2400);
}


/* ---------- in-app confirm / text sheet ---------- */
var sheetResolve = null;
function sheetOpen(opts){
  return new Promise(function(resolve){
    sheetResolve = resolve;
    var el = $('sheet');
    $('sheetText').textContent = opts.text || '';
    var inp = $('sheetInput');
    inp.hidden = !opts.input;
    inp.value = '';
    inp.type = opts.password ? 'password' : 'text';
    inp.placeholder = opts.placeholder || '';
    inp.setAttribute('inputmode', opts.password ? 'numeric' : 'text');
    $('sheetOk').textContent = opts.ok || 'تمام';
    $('sheetCancel').textContent = opts.cancel || 'إلغاء';
    el.hidden = false;
    if(opts.input) setTimeout(function(){ inp.focus(); }, 120);
  });
}
function inp_val(){ return $('sheetInput').hidden ? false : null; }
function sheetClose(val){
  $('sheet').hidden = true;
  var r = sheetResolve;
  sheetResolve = null;
  if(r) r(val);
}
function askConfirm(text, okLabel){
  return sheetOpen({ text: text, ok: okLabel || 'تمام', cancel: 'إلغاء' });
}
function askText(text, placeholder){
  return sheetOpen({ text: text, ok: 'حفظ', cancel: 'إلغاء', input: true, password: true, placeholder: placeholder || '' })
    .then(function(v){ return v; });
}
function askTextPlain(text, placeholder){
  return sheetOpen({ text: text, ok: 'حفظ', cancel: 'إلغاء', input: true, password: false, placeholder: placeholder || '' })
    .then(function(v){ return v; });
}

/* add an area without opening an order */
function addAreaFlow(){
  askTextPlain('اسم المنطقة الجديدة', 'مثال: المنصورة').then(function(name){
    name = String(name || '').trim();
    if(!name) return;
    rememberArea(name);
    S.area = name;
    render();
    toast('المنطقة اتضافت ✓');
  });
}

/* ---------- api ---------- */
function api(payload, timeoutMs){
  var ctrl = new AbortController();
  var timer = setTimeout(function(){ ctrl.abort(); }, timeoutMs || 20000);
  return fetch(API, {
    method:'POST',
    headers:{ 'Content-Type':'text/plain;charset=utf-8' },
    body: JSON.stringify(Object.assign({ device: deviceId() }, payload)),
    signal: ctrl.signal,
    cache:'no-store'
  }).then(function(res){
    if(!res.ok) throw new Error('http ' + res.status);
    return res.json();
  }).finally(function(){ clearTimeout(timer); });
}

function setOnline(ok){
  S.online = !!ok;
  var dot = $('syncDot');
  dot.className = 'dot ' + (ok ? 'ok' : 'off');
  var bar = $('offlineBar');
  if(ok){
    bar.hidden = true;
  }else{
    var n = S.queue.length;
    bar.textContent = n
      ? 'مفيش نت — ' + n + ' تغيير مستني المزامنة، ومحفوظ على الموبايل.'
      : 'مفيش نت — الشغل محفوظ على الموبايل وهيتزامن لوحده لما النت يرجع.';
    bar.hidden = false;
  }
}

/* ---------- gate ---------- */
function showGate(mode, err){
  $('app').hidden = true;
  $('gate').hidden = false;
  $('gateSetup').hidden = mode !== 'setup';
  $('gateEnter').hidden = mode !== 'enter';
  $('gateErr').textContent = err || '';
  setTimeout(function(){
    var el = mode === 'setup' ? $('gateNew') : $('gateCode');
    if(el) el.focus();
  }, 120);
}

function hideGate(){
  $('gate').hidden = true;
  $('app').hidden = false;
}

function startWithCode(code){
  S.code = code;
  localStorage.setItem(K.code, code);
  hideGate();
  render();
  refresh();
  flushQueue();
}

function gateSetup(){
  var a = ($('gateNew').value || '').trim();
  var b = ($('gateNew2').value || '').trim();
  if(a.length < 8) return ($('gateErr').textContent = 'الكود لازم ٨ أرقام على الأقل، عشان محدش يقدر يخمّنه');
  if(a !== b) return ($('gateErr').textContent = 'الكودين مش زي بعض');
  $('gateErr').textContent = '...';
  api({ action:'setcode', code:a }).then(function(r){
    if(r.ok){ toast('الكود اتسجل'); startWithCode(a); }
    else if(r.error === 'already_set'){ $('gateErr').textContent = 'في كود متسجل قبل كده — اكتبه في خانة الدخول'; showGate('enter'); }
    else if(r.error === 'short'){ $('gateErr').textContent = 'الكود لازم ٨ أرقام على الأقل'; }
    else if(r.error === 'locked'){ $('gateErr').textContent = 'محاولات غلط كتير — جرّب تاني بعد ' + (r.minutes || 60) + ' دقيقة'; }
    else { $('gateErr').textContent = 'مش عارف أحفظ الكود دلوقتي، جرب تاني'; }
  }).catch(function(){
    $('gateErr').textContent = 'مفيش اتصال — جرب تاني والنت شغال';
  });
}

function gateEnter(){
  var v = ($('gateCode').value || '').trim();
  if(!v) return;
  $('gateErr').textContent = '...';
  api({ action:'list', code:v }).then(function(r){
    if(r.ok){ $('gateCode').value = ''; startWithCode(v); }
    else if(r.error === 'bad_code'){ $('gateErr').textContent = 'الكود غلط'; }
    else if(r.error === 'setup'){ showGate('setup'); }
    else { $('gateErr').textContent = 'مش عارف أدخل دلوقتي'; }
  }).catch(function(){
    $('gateErr').textContent = 'مفيش اتصال — جرب تاني والنت شغال';
  });
}

function logout(){
  localStorage.removeItem(K.code);
  S.code = '';
  showGate('enter');
}

/* ---------- data ---------- */
function refresh(){
  if(!S.code) return;
  if(S.busy) return;
  S.busy = true;
  api({ action:'list', code:S.code }).then(function(r){
    S.busy = false;
    if(r.ok){
      S.orders = (r.orders || []).map(normalise);
      saveJSON(K.orders, S.orders);
      S.syncedAt = Date.now();
      localStorage.setItem(K.synced, String(S.syncedAt));
      setOnline(true);
      render();
      flushQueue();
    }else if(r.error === 'bad_code' || r.error === 'setup'){
      showGate(r.error === 'setup' ? 'setup' : 'enter', r.error === 'setup' ? '' : 'الكود اتغير — اكتب الكود الجديد');
    }else{
      setOnline(false);
    }
  }).catch(function(){
    S.busy = false;
    setOnline(false);
  });
}

function normalise(o){
  return {
    id: String(o.id || uid()),
    date: String(o.date || todayISO()).slice(0,10),
    customer: o.customer || '',
    phone: o.phone || '',
    product: o.product || '',
    amount: num(o.amount),
    cost: num(o.cost),
    deliveryCost: num(o.deliveryCost),
    packagingCost: num(o.packagingCost),
    shareType: (o.shareType === 'fixed' || o.shareType === 'all') ? o.shareType : 'pct',
    shareValue: (o.shareValue === '' || o.shareValue == null) ? '' : num(o.shareValue),
    deliveryDate: (o.deliveryDate || '').slice(0,10),
    area: o.area || '',
    payment: o.payment || '',
    status: STATUS[o.status] ? o.status : 'new',
    notes: o.notes || '',
    createdAt: o.createdAt || '',
    updatedAt: o.updatedAt || ''
  };
}

function cacheAll(){
  saveJSON(K.orders, S.orders);
  saveJSON(K.queue, S.queue);
  localStorage.setItem(K.synced, String(S.syncedAt || 0));
}

/* ---------- queue / sync ---------- */
function enqueue(item){
  S.queue.push(item);
  cacheAll();
  setOnline(navigator.onLine !== false);
  flushQueue();
}

function flushQueue(){
  if(!S.code || !S.queue.length) return;
  // one write in flight at a time: opening the app, coming back online and a
  // background sync can all land here at once, and sending the same queued
  // order twice is what used to save it twice.
  if(S.flushing) return;
  if(navigator.onLine === false) { setOnline(false); return; }
  var item = S.queue[0];
  var payload;
  if(item.type === 'add') payload = { action:'add', code:S.code, order:item.order };
  else if(item.type === 'update') payload = { action:'update', code:S.code, order:item.order };
  else payload = { action:'delete', code:S.code, id:item.id };

  S.flushing = true;
  api(payload, 25000).then(function(r){
    S.flushing = false;
    if(r.ok){
      if(item.type === 'add' && r.order && r.order.id && r.order.id !== item.order.id){
        var o = S.orders.find(function(x){ return x.id === item.order.id; });
        if(o) o.id = r.order.id;
        if(item.order) item.order.id = r.order.id;
      }
      S.queue.shift();
      S.syncedAt = Date.now();
      cacheAll();
      setOnline(true);
      render();
      if(S.queue.length) setTimeout(flushQueue, 60);
      else toast('اتزامن ✓');
    }else if(r.error === 'bad_code' || r.error === 'setup'){
      showGate(r.error === 'setup' ? 'setup' : 'enter', 'الكود اتغير — اكتب الكود الجديد');
    }else{
      setOnline(false);
    }
  }).catch(function(){
    S.flushing = false;
    setOnline(false);
  });
}

/* ---------- stats ---------- */
function inPeriod(o, period){
  var d = parseDay(o.date);
  if(!d) return false;
  var now = new Date();
  var t0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if(period === 'day') return d.getTime() === t0.getTime();
  if(period === 'week'){
    var from = new Date(t0.getTime() - 6 * 86400000);
    return d >= from && d <= t0;
  }
  return d.getFullYear() === t0.getFullYear() && d.getMonth() === t0.getMonth();
}

function passFilters(o){
  if(S.search && S.search.trim()){
    var q = S.search.trim().toLowerCase();
    var hay = ((o.customer||'') + ' ' + (o.phone||'') + ' ' + (o.product||'')).toLowerCase();
    if(hay.indexOf(q) < 0) return false;
  }
  if(S.status && o.status !== S.status) return false;
  if(S.area){
    var a = areaOf(o);
    if(S.area === '__none'){ if(a) return false; }
    else if(areaKey(a) !== areaKey(S.area)) return false;
  }
  return true;
}

function totals(period){
  var t = { sales:0, cost:0, deliv:0, pack:0, gross:0, profit:0, share:0, count:0, unset:0 };
  S.orders.forEach(function(o){
    if(isCancelled(o)) return;
    if(!inPeriod(o, period)) return;
    if(!passFilters(o)) return;
    t.sales += num(o.amount);
    t.cost += num(o.cost);
    t.deliv += num(o.deliveryCost);
    t.pack += num(o.packagingCost);
    t.gross += grossOf(o);
    t.profit += profitOf(o);
    t.share += shareOf(o);
    if(!shareSet(o)) t.unset++;
    t.count++;
  });
  return t;
}

function openCount(){
  return S.orders.filter(function(o){ return o.status === 'new' || o.status === 'out'; }).length;
}

/* ---------- render ---------- */
function injectSplitUI(){
  var more = document.getElementById('view-more');
  var table = document.getElementById('sumTable');
  if(more && table && !document.getElementById('splitCard')){
    var sec = document.createElement('section');
    sec.className = 'split-card';
    sec.id = 'splitCard';
    sec.innerHTML = '<div class="split-col split-mine"><span>اللي معايا</span><b id="splitMine">0</b></div>'
                  + '<div class="split-col split-shop"><span>اللي للمشتل</span><b id="splitShop">0</b></div>';
    more.insertBefore(sec, table);
    var note = document.createElement('p');
    note.className = 'split-note';
    note.id = 'splitNote';
    note.hidden = true;
    more.insertBefore(note, table);
  }
  var cb = document.getElementById('calcBox');
  if(cb && !document.getElementById('calcRest')){
    cb.classList.add('calc-3');
    var d = document.createElement('div');
    d.innerHTML = '<span>اللي فضل للمشتل</span><b id="calcRest">0</b>';
    cb.appendChild(d);
  }
  if(more && !document.getElementById('buildStamp')){
    var bs = document.createElement('p');
    bs.className = 'build-stamp';
    bs.id = 'buildStamp';
    bs.textContent = BUILD;
    more.appendChild(bs);
  }
  if(!document.getElementById('splitStyle')){
    var st = document.createElement('style');
    st.id = 'splitStyle';
    st.textContent = '.split-card{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px;background:var(--white);border:1px solid var(--line);border-radius:var(--r);padding:14px 10px;box-shadow:var(--shadow)}'
      + '.split-col{display:flex;flex-direction:column;align-items:center;gap:4px;text-align:center}'
      + '.split-col span{font-size:12px;font-weight:700;color:var(--muted)}'
      + '.split-col b{font-size:22px;font-weight:800;font-variant-numeric:tabular-nums;line-height:1.2}'
      + '.split-mine b{color:var(--wine)}.split-shop b{color:var(--muted)}'
      + '.split-mine{border-inline-end:1px solid var(--line)}'
      + '.pill-shop{background:var(--cream-2);color:var(--muted);border-color:var(--sand);font-variant-numeric:tabular-nums}'+ '.pill-warn{background:#FFF4E0;color:var(--amber);border-color:#F6E0BC;font-weight:800}'+ '.split-note{margin:-4px 2px 10px;font-size:11.5px;font-weight:700;color:var(--amber);text-align:center;line-height:1.5}'+ '.split-note.is-link{color:var(--wine);text-decoration:underline;cursor:pointer}'+ '.build-stamp{margin:14px 0 4px;font-size:11px;color:var(--muted);text-align:center;font-weight:600}'
      + '.calc-3{grid-template-columns:1fr 1fr 1fr;gap:6px}'
      + '.calc-3 span{font-size:10.5px;line-height:1.35}.calc-3 b{font-size:15.5px}.calc-3 .calc-hi b{font-size:17px}';
    document.head.appendChild(st);
  }
}

function render(){
  injectSplitUI();
  if($('buildStamp')) $('buildStamp').textContent = BUILD;
  var t = totals(S.period);
  $('statSales').innerHTML = money(t.sales) + '<small>ج.م</small>';
  $('statCost').innerHTML = money(t.cost) + '<small>ج.م</small>';
  $('statShare').innerHTML = money(t.share) + '<small>ج.م</small>';
  $('openCount').textContent = 'طلبات مفتوحة: ' + openCount();
  $('ordersCount').textContent = t.count + ' طلب في الفترة';

  document.querySelectorAll('#periodSeg .seg-btn').forEach(function(b){
    b.classList.toggle('is-on', b.dataset.period === S.period);
  });
  document.querySelectorAll('#periodSeg2 .seg-btn').forEach(function(b){
    b.classList.toggle('is-on', b.dataset.period === S.period2);
  });

  fillAreaFilter();
  renderList();
  renderSummary();
  renderReports();
  setOnline(S.online && navigator.onLine !== false);
}

function fillAreaFilter(){
  var sel = $('areaFilter');
  if(!sel) return;
  var areas = allAreas();
  var opts = ['<option value="">كل المناطق</option>'];
  areas.forEach(function(a){ opts.push('<option value="' + esc(a) + '">' + esc(a) + '</option>'); });
  var hasNone = S.orders.some(function(o){ return !areaOf(o); });
  if(hasNone) opts.push('<option value="__none">' + NONE_AREA + '</option>');
  sel.innerHTML = opts.join('');
  sel.value = S.area;
  if(sel.value !== S.area && S.area !== '__none'){
    var want = areaKey(S.area), fixed = '';
    for(var i=0;i<sel.options.length;i++){
      if(areaKey(sel.options[i].value) === want){ fixed = sel.options[i].value; break; }
    }
    if(fixed){ S.area = fixed; sel.value = fixed; }
    else { S.area = ''; sel.value = ''; }
  }
  if(S.area === '__none') sel.value = '__none';
  var st = $('statusFilter');
  if(st) st.value = S.status;
}

function renderList(){
  var q = S.search.trim().toLowerCase();
  var rows = S.orders.slice().filter(passFilters).sort(function(a,b){
    var da = parseDay(a.date), db = parseDay(b.date);
    var ta = da ? da.getTime() : 0, tb = db ? db.getTime() : 0;
    if(ta !== tb) return tb - ta;
    return stamp(b) - stamp(a);
  });
  if(q){
    rows = rows.filter(function(o){
      return (o.customer || '').toLowerCase().indexOf(q) > -1
          || String(o.phone || '').indexOf(q) > -1
          || (o.product || '').toLowerCase().indexOf(q) > -1;
    });
  }

  if(!rows.length){
    var filtered = !!(q || S.area || S.status);
    $('list').innerHTML = '<div class="empty">' + (filtered
      ? 'مفيش طلبات بالفلتر ده.'
      : 'لسه مفيش طلبات مسجلة.<br>اضغط «طلب جديد» تحت وابدأ سجّل أول طلب.') + '</div>';
    return;
  }

  $('list').innerHTML = rows.map(function(o){
    var st = STATUS[o.status] || STATUS.new;
    var bits = [];
    if(o.product) bits.push('<span>' + esc(o.product) + '</span>');
    bits.push('<span>' + esc(areaOf(o) || NONE_AREA) + '</span>');
    if(o.deliveryDate) bits.push('<span>تسليم ' + esc(fmtDay(o.deliveryDate)) + '</span>');
    bits.push('<span class="sep">·</span><span>' + esc(fmtDay(o.date)) + '</span>');

    return '<article class="order' + (o.status === 'cancelled' ? ' cancelled' : '') + '" data-id="' + esc(o.id) + '">'
      + '<div class="order-top">'
        + '<span class="o-name">' + esc(o.customer || 'بدون اسم') + '</span>'
        + '<span class="o-amount">' + money(o.amount) + ' ج</span>'
      + '</div>'
      + '<div class="o-sub">' + bits.join(' ') + '</div>'
      + '<div class="o-chips">'
        + '<span class="pill ' + st.c + '">' + st.t + '</span>'
        + (o.payment ? '<span class="pill pill-pay">' + esc(PAY[o.payment] || o.payment) + '</span>' : '')
        + (expOf(o) ? '<span class="pill pill-exp">مصاريف ' + money(expOf(o)) + ' ج</span>' : '')
        + (shareSet(o)
            ? (o.shareType === 'all'
                ? '<span class="pill pill-share">معايا ' + money(shareOf(o)) + ' ج · الربح كله</span>'
                  + '<span class="pill pill-shop">للمشتل 0 ج</span>'
                : '<span class="pill pill-share">معايا ' + money(shareOf(o)) + ' ج</span>'
                  + '<span class="pill pill-shop">للمشتل ' + money(profitOf(o) - shareOf(o)) + ' ج</span>')
            : '<span class="pill pill-share">معايا ' + money(profitOf(o)) + ' ج</span>'
              + '<span class="pill pill-warn">الشير مش محدد</span>')
        + (waNumber(o.phone) ? '<button type="button" class="wa-btn" data-wa="' + esc(o.id) + '" aria-label="واتساب">' + WA_ICON + '<span>واتساب</span></button>' : '')
      + '</div>'
    + '</article>';
  }).join('');
}

function renderSummary(){
  var t = totals(S.period2);
  $('sumTable').innerHTML = ''
    + row('المبيعات', money(t.sales) + ' ج.م', '')
    + row('التكلفة', money(t.cost) + ' ج.م', '')
    + row('مصاريف توصيل', money(t.deliv) + ' ج.م', '')
    + row('مصاريف تغليف', money(t.pack) + ' ج.م', '')
    + row('الربح قبل المصاريف', money(t.gross) + ' ج.م', '')
    + row('الربح الصافي', money(t.profit) + ' ج.م', 'hi')
    + row('اللي كسبته انت', money(t.share) + ' ج.م', 'hi')
    + row('اللي فضل للمشتل', money(t.profit - t.share) + ' ج.م', '')
    + row('عدد الطلبات', String(t.count), '');
  var emptyPeriod = (t.count === 0);
  var weekHas = (S.period2 === 'day') && totals('week').count > 0;
  if($('splitMine')) $('splitMine').textContent = emptyPeriod ? '—' : money(t.share) + ' ج.م';
  if($('splitShop')) $('splitShop').textContent = emptyPeriod ? '—' : money(t.profit - t.share) + ' ج.م';
  var noteEl = $('splitNote');
  if(noteEl){
    if(emptyPeriod){
      noteEl.hidden = false;
      noteEl.textContent = weekHas ? 'مفيش طلبات النهاردة — دوس هنا تشوف الأسبوع' : 'مفيش طلبات في الفترة دي.';
      noteEl.classList.toggle('is-link', weekHas);
      noteEl.onclick = weekHas ? function(){ S.period2 = 'week'; render(); } : null;
    }else if(t.unset){
      noteEl.hidden = false;
      noteEl.textContent = t.unset + ' طلبات محتاجة شير — من غير ما تحدد الشير، الربح كله بيتحسبلك';
      noteEl.classList.remove('is-link');
      noteEl.onclick = null;
    }else{
      noteEl.hidden = true;
      noteEl.classList.remove('is-link');
      noteEl.onclick = null;
    }
  }

  var hintEl = $('sumHint');
  if(hintEl){
    hintEl.textContent = emptyPeriod ? 'مفيش طلبات في الفترة دي.'
      : (t.deliv + t.pack) > 0
      ? 'الربح الصافي = المبيعات ناقص التكلفة والتوصيل والتغليف. اللي كسبته انت + اللي فضل للمشتل = الربح الصافي.'
      : 'مفيش مصاريف متسجلة في الفترة دي، فالربح الصافي = الربح قبل المصاريف.';
  }

  var byArea = {};
  S.orders.forEach(function(o){
    if(isCancelled(o)) return;
    if(!inPeriod(o, S.period2)) return;
    var raw = areaOf(o);
    var k = raw ? areaKey(raw) : NONE_AREA;
    if(!byArea[k]) byArea[k] = { area: raw ? canonArea(raw) : NONE_AREA, n:0, sales:0, cost:0, exp:0, profit:0 };
    byArea[k].n++;
    byArea[k].sales += num(o.amount);
    byArea[k].cost += num(o.cost);
    byArea[k].exp += expOf(o);
    byArea[k].profit += profitOf(o);
  });
  var areaRows = Object.keys(byArea).map(function(k){ return byArea[k]; })
    .sort(function(a,b){ return b.profit - a.profit; });
  $('areaBreakdown').innerHTML = areaRows.length ? areaRows.map(function(r){
    return '<div class="area-row">'
      + '<div class="area-name">' + esc(r.area) + '<small>' + r.n + ' طلب</small></div>'
      + '<div class="area-nums"><b>' + money(r.profit) + ' ج</b><small>مبيعات ' + money(r.sales) + ' · تكلفة ' + money(r.cost) + (r.exp ? ' · مصاريف ' + money(r.exp) : '') + '</small></div>'
    + '</div>';
  }).join('') : '<p class="muted">مفيش طلبات في الفترة دي.</p>';

  var counts = { new:0, out:0, delivered:0, cancelled:0 };
  S.orders.forEach(function(o){ counts[o.status] = (counts[o.status] || 0) + 1; });
  $('statusBreakdown').innerHTML = ['new','out','delivered','cancelled'].map(function(k){
    return '<div class="status-row"><span class="pill ' + STATUS[k].c + '">' + STATUS[k].t + '</span><b>' + counts[k] + '</b></div>';
  }).join('');

  var when = S.syncedAt ? new Date(S.syncedAt) : null;
  var stamp = when ? (pad(when.getDate()) + '/' + pad(when.getMonth()+1) + ' ' + pad(when.getHours()) + ':' + pad(when.getMinutes())) : 'لسه';
  $('syncInfo').textContent = 'آخر مزامنة: ' + stamp
    + (S.queue.length ? ' · ' + S.queue.length + ' تغيير مستني' : ' · كله متزامن');
  $('sheetLink').href = SHEET_URL;
}

function row(label, value, cls){
  return '<div class="tr"><span class="th">' + label + '</span><span class="tv ' + cls + '">' + value + '</span></div>';
}

function fmtDay(s){
  var d = parseDay(s);
  if(!d) return s || '';
  return pad(d.getDate()) + '/' + pad(d.getMonth()+1);
}

/* ---------- reports: sales by month, by year and by range ---------- */
var MONTHS = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
var MONTHS_SHORT = ['ينا','فبر','مار','أبر','ماي','يون','يول','أغس','سبت','أكت','نوف','ديس'];

function curKey(mode){
  var n = new Date();
  return mode === 'year' ? String(n.getFullYear()) : (n.getFullYear() + '-' + pad(n.getMonth() + 1));
}
function orderKey(o, mode){
  var d = parseDay(o.date);
  if(!d) return '';
  return mode === 'year' ? String(d.getFullYear()) : (d.getFullYear() + '-' + pad(d.getMonth() + 1));
}
function keyLabel(key, mode){
  if(!key) return '—';
  if(mode === 'year') return 'سنة ' + key;
  var p = String(key).split('-');
  var m = Number(p[1]);
  return (MONTHS[m - 1] || '') + ' ' + p[0];
}
function keyShift(key, mode, delta){
  if(mode === 'year') return String(Number(key) + delta);
  var p = String(key).split('-');
  var y = Number(p[0]);
  var m = Number(p[1]) - 1 + delta;
  y += Math.floor(m / 12);
  m = ((m % 12) + 12) % 12;
  return y + '-' + pad(m + 1);
}
function keyYear(key, mode){ return mode === 'year' ? String(key) : String(key).split('-')[0]; }

/* months are counted as y*12 + (m-1) so a range is just two numbers */
function monthIndex(key){
  var p = String(key).split('-');
  return Number(p[0]) * 12 + (Number(p[1]) - 1);
}
function keyFromIndex(i){
  var y = Math.floor(i / 12);
  var m = ((i % 12) + 12) % 12;
  return y + '-' + pad(m + 1);
}
function rangeLength(from, to){ return monthIndex(to) - monthIndex(from) + 1; }
function monthsWord(n){
  if(n === 1) return 'شهر';
  if(n === 2) return 'شهرين';
  return n + ' شهور';
}

function blankTotals(){
  return { sales:0, cost:0, deliv:0, pack:0, exp:0, gross:0, profit:0, share:0, rest:0, count:0, unset:0, cancelled:0 };
}
function addOrder(t, o){
  if(isCancelled(o)){ t.cancelled++; return; }
  t.sales += num(o.amount);
  t.cost += num(o.cost);
  t.deliv += num(o.deliveryCost);
  t.pack += num(o.packagingCost);
  t.exp += expOf(o);
  t.gross += grossOf(o);
  t.profit += profitOf(o);
  t.share += shareOf(o);
  if(!shareSet(o)) t.unset++;
  t.count++;
}
function periodReport(key, mode){
  var t = blankTotals();
  S.orders.forEach(function(o){
    if(orderKey(o, mode) !== key) return;
    addOrder(t, o);
  });
  t.rest = t.profit - t.share;
  return t;
}
function rangeReport(from, to){
  var t = blankTotals();
  var a = monthIndex(from), b = monthIndex(to);
  S.orders.forEach(function(o){
    var k = orderKey(o, 'month');
    if(!k) return;
    var i = monthIndex(k);
    if(i < a || i > b) return;
    addOrder(t, o);
  });
  t.rest = t.profit - t.share;
  return t;
}

function dataRange(mode){
  var min = '', max = '';
  S.orders.forEach(function(o){
    var k = orderKey(o, mode);
    if(!k) return;
    if(!min || k < min) min = k;
    if(!max || k > max) max = k;
  });
  return { min:min, max:max };
}

function defaultReportKey(mode){
  var r = dataRange(mode), c = curKey(mode);
  if(!r.max) return c;
  return (r.max > c) ? c : r.max;
}

/* the newest month with orders, never past this month: the anchor for quick spans */
function rangeAnchor(){
  var r = dataRange('month'), c = curKey('month');
  return (r.max && r.max < c) ? r.max : c;
}

/* a sensible default span: the three months up to the anchor */
function defaultRange(){
  var r = dataRange('month');
  var to = rangeAnchor();
  var from = keyFromIndex(monthIndex(to) - 2);
  if(r.min && from < r.min) from = r.min;
  return { from: from, to: to };
}

function switchReportMode(mode){
  if(mode === S.repMode) return;
  var fromMode = S.repMode || 'month';
  if(mode === 'range'){
    var d;
    if(fromMode === 'year'){
      var y = S.repKey || curKey('year');
      d = { from: y + '-01', to: y + '-12' };
      var cm = curKey('month');
      if(d.to > cm) d.to = cm;
      if(d.from > d.to) d.from = d.to;
    }else{
      var k = S.repKey || defaultReportKey('month');
      d = { from: keyFromIndex(monthIndex(k) - 2), to: k };
      var r = dataRange('month');
      if(r.min && d.from < r.min) d.from = r.min;
    }
    S.repMode = 'range';
    S.repFrom = d.from;
    S.repTo = d.to;
    return;
  }
  var y2 = keyYear(S.repKey || defaultReportKey(fromMode), fromMode);
  if(fromMode === 'range'){
    y2 = String(S.repTo || '').split('-')[0] || y2;
  }
  S.repMode = mode;
  if(mode === 'year'){ S.repKey = y2; return; }
  var best = '', c = curKey('month');
  S.orders.forEach(function(o){
    var k = orderKey(o, 'month');
    if(!k || k.split('-')[0] !== y2) return;
    if(k > best) best = k;
  });
  if(!best) best = y2 + '-01';
  if(best > c) best = c;
  S.repKey = best;
}

function fmtFull(iso){
  var d = parseDay(iso);
  if(!d) return iso || '';
  return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear();
}

function cmpRow(label, curV, prevV, prevCount){
  var chip;
  if(!prevCount){
    chip = '<span class="cmp-delta flat">مفيش بيانات</span>';
  }else{
    var d = curV - prevV;
    var pct = prevV ? Math.round(Math.abs(d) / Math.abs(prevV) * 100) : 0;
    if(Math.abs(d) < 1) chip = '<span class="cmp-delta flat">بدون تغيير</span>';
    else chip = '<span class="cmp-delta ' + (d > 0 ? 'up' : 'down') + '">'
      + '<i class="cmp-arrow">' + (d > 0 ? '▲' : '▼') + '</i>'
      + '<span dir="ltr">' + (d > 0 ? '+' : '−') + money(Math.abs(d)) + '</span> ج'
      + (prevV ? ' <span dir="ltr">(' + pct + '%)</span>' : '') + '</span>';
  }
  return '<div class="cmp-row">'
    + '<span class="cmp-lbl">' + esc(label) + '</span>'
    + '<span class="cmp-prev">' + (prevCount ? money(prevV) + ' ج' : '—') + '</span>'
    + chip + '</div>';
}

/* the parts every mode shares: the two headline numbers, the comparison, the table */
function paintTotals(t, p, labelText, subText, cmpHead){
  $('repLabel').textContent = labelText;
  $('repSub').textContent = subText;
  $('repSales').innerHTML = money(t.sales) + '<small>ج.م</small>';
  $('repShare').innerHTML = money(t.share) + '<small>ج.م</small>';
  $('repCmp').innerHTML = '<div class="cmp-head">' + cmpHead + '</div>'
    + cmpRow('المبيعات', t.sales, p.sales, p.count)
    + cmpRow('اللي كسبته انت', t.share, p.share, p.count);
  var shareShown = Math.round(t.share);
  var restShown = Math.round(t.profit) - shareShown;
  $('repTable').innerHTML = t.count ? ''
    + row('المبيعات', money(t.sales) + ' ج.م', '')
    + row('التكلفة', money(t.cost) + ' ج.م', '')
    + row('توصيل', money(t.deliv) + ' ج.م', '')
    + row('تغليف', money(t.pack) + ' ج.م', '')
    + row('الربح الصافي', money(t.profit) + ' ج.م', 'hi')
    + row('اللي كسبته انت', money(shareShown) + ' ج.م', 'hi')
    + row('اللي فضل للمشتل', money(restShown) + ' ج.م', '')
    + row('عدد الطلبات', String(t.count), '')
    : '';
  $('repTable').hidden = !t.count;
}

function setReportNote(text){
  $('repNote').textContent = text || '';
  $('repNote').hidden = !text;
}

function renderAllTimeLine(){
  var all = { sales:0, share:0, count:0, first:'', last:'' };
  S.orders.forEach(function(o){
    if(isCancelled(o)) return;
    var d = parseDay(o.date);
    if(!d) return;
    var k = isoDate(d);
    all.sales += num(o.amount);
    all.share += shareOf(o);
    all.count++;
    if(!all.first || k < all.first) all.first = k;
    if(!all.last || k > all.last) all.last = k;
  });
  $('repAll').textContent = all.count
    ? 'من أول طلب (' + fmtFull(all.first) + ') لآخر طلب (' + fmtFull(all.last) + '): '
      + all.count + ' طلب · مبيعات ' + money(all.sales) + ' ج · اللي كسبته ' + money(all.share) + ' ج'
    : 'لسه مفيش طلبات مسجلة.';
}

function renderReports(){
  if(!$('view-reports')) return;
  var mode = S.repMode || 'month';
  document.querySelectorAll('#repSeg .seg-btn').forEach(function(b){
    b.classList.toggle('is-on', b.dataset.rmode === mode);
  });
  if($('repPrev')) $('repPrev').hidden = (mode === 'range');
  if($('repNext')) $('repNext').hidden = (mode === 'range');
  if($('repNav')) $('repNav').classList.toggle('is-range', mode === 'range');
  if($('repRange')) $('repRange').hidden = (mode !== 'range');
  if(mode === 'range') renderRangeView();
  else renderPeriodView(mode);
  renderAllTimeLine();
}

function renderPeriodView(mode){
  if(!S.repKey) S.repKey = defaultReportKey(mode);
  var key = S.repKey;
  var t = periodReport(key, mode);
  var prevKey = keyShift(key, mode, -1);
  var p = periodReport(prevKey, mode);
  var rng = dataRange(mode);
  var nowKey = curKey(mode);

  $('repPrev').disabled = !rng.min || key <= rng.min;
  $('repNext').disabled = key >= nowKey;

  var prevWord = (mode === 'year') ? 'السنة اللي فاتت' : 'الشهر اللي فاته';
  var subText = t.count
    ? (t.count + ' طلب' + (t.cancelled ? ' · ' + t.cancelled + ' ملغي' : ''))
    : 'مفيش طلبات';
  paintTotals(t, p, keyLabel(key, mode), subText,
    'مقارنة بـ ' + esc(keyLabel(prevKey, mode)) + ' — ' + prevWord);

  var note = '';
  if(!t.count){
    note = 'مفيش طلبات مسجلة في ' + keyLabel(key, mode) + '.';
    if(t.cancelled) note += ' فيه ' + t.cancelled + ' طلب ملغي مش داخل في الحساب.';
  }else if(t.unset){
    note = t.unset + ' طلب في الفترة دي من غير شير — الربح كله بيتحسبلك.';
  }
  setReportNote(note);

  if(mode === 'month'){
    $('repBars').hidden = false;
    $('repMonths').hidden = true;
    var y = keyYear(key, 'month');
    var vals = [], maxV = 0, sumV = 0;
    for(var m = 1; m <= 12; m++){
      var v = periodReport(y + '-' + pad(m), 'month').sales;
      vals.push(v);
      if(v > maxV) maxV = v;
      sumV += v;
    }
    var bars = '';
    for(var i = 0; i < 12; i++){
      var h = maxV ? Math.max(3, Math.round(vals[i] / maxV * 100)) : 3;
      var k2 = y + '-' + pad(i + 1);
      bars += '<button type="button" class="bar' + (k2 === key ? ' is-on' : '') + '" data-bar="' + k2 + '" aria-label="' + esc(MONTHS[i]) + ' ' + y + '">'
        + '<i style="height:' + h + '%"></i><span>' + MONTHS_SHORT[i] + '</span></button>';
    }
    $('repBars').innerHTML = '<div class="rep-bars-head"><span>مبيعات سنة ' + y + '</span>'
      + '<span class="rep-bars-sum">' + money(sumV) + ' ج.م</span></div>'
      + '<div class="rep-bars-in">' + bars + '</div>';
  }else{
    $('repBars').hidden = true;
    $('repMonths').hidden = false;
    var rowsHtml = '', curM = curKey('month');
    for(var m2 = 1; m2 <= 12; m2++){
      var k3 = key + '-' + pad(m2);
      var mt = periodReport(k3, 'month');
      var future = k3 > curM;
      rowsHtml += '<button type="button" class="area-row rep-mrow' + (mt.count ? '' : ' is-empty') + '" data-m="' + k3 + '"' + (future ? ' disabled' : '') + '>'
        + '<span class="area-name">' + MONTHS[m2 - 1] + '<small>' + (mt.count ? mt.count + ' طلب' : 'مفيش طلبات') + '</small></span>'
        + '<span class="area-nums"><b>' + money(mt.sales) + ' ج</b><small>معايا ' + money(mt.share) + ' ج</small></span>'
      + '</button>';
    }
    $('repMonths').innerHTML = '<h3>شهور سنة ' + key + '</h3><div class="area-list">' + rowsHtml + '</div>';
  }
}

function fillRangeSelects(){
  var r = dataRange('month');
  var nowY = new Date().getFullYear();
  var minY = r.min ? Number(String(r.min).split('-')[0]) : nowY;
  var maxY = nowY;
  var fy = Number(String(S.repFrom).split('-')[0]), ty = Number(String(S.repTo).split('-')[0]);
  if(fy < minY) minY = fy;
  if(ty > maxY) maxY = ty;
  var yOpts = '';
  for(var y = maxY; y >= minY; y--) yOpts += '<option value="' + y + '">' + y + '</option>';
  var mOpts = '';
  for(var m = 0; m < 12; m++) mOpts += '<option value="' + pad(m + 1) + '">' + MONTHS[m] + '</option>';
  [['rrFromM', mOpts, String(S.repFrom).split('-')[1]],
   ['rrFromY', yOpts, String(S.repFrom).split('-')[0]],
   ['rrToM', mOpts, String(S.repTo).split('-')[1]],
   ['rrToY', yOpts, String(S.repTo).split('-')[0]]].forEach(function(cfg){
    var el = $(cfg[0]);
    if(!el) return;
    if(el.getAttribute('data-sig') !== cfg[1]){
      el.innerHTML = cfg[1];
      el.setAttribute('data-sig', cfg[1]);
    }
    el.value = cfg[2];
  });
}

function renderRangeView(){
  if(!S.repFrom || !S.repTo){
    var d0 = defaultRange();
    S.repFrom = d0.from;
    S.repTo = d0.to;
  }
  if(monthIndex(S.repFrom) > monthIndex(S.repTo)){
    var sw = S.repFrom; S.repFrom = S.repTo; S.repTo = sw;
  }
  fillRangeSelects();

  var len = rangeLength(S.repFrom, S.repTo);
  var t = rangeReport(S.repFrom, S.repTo);
  var prevFrom = keyFromIndex(monthIndex(S.repFrom) - len);
  var prevTo = keyFromIndex(monthIndex(S.repFrom) - 1);
  var p = rangeReport(prevFrom, prevTo);

  var labelText = (len === 1)
    ? keyLabel(S.repFrom, 'month')
    : ('من ' + keyLabel(S.repFrom, 'month') + ' لـ ' + keyLabel(S.repTo, 'month'));
  var subText = monthsWord(len) + ' · ' + (t.count ? t.count + ' طلب' : 'مفيش طلبات');
  var prevText = (len === 1)
    ? keyLabel(prevFrom, 'month')
    : (keyLabel(prevFrom, 'month') + ' – ' + keyLabel(prevTo, 'month'));
  paintTotals(t, p, labelText, subText,
    'مقارنة بـ ' + monthsWord(len) + ' قبل كده (' + esc(prevText) + ')');

  var note = '';
  if(!t.count){
    note = 'مفيش طلبات مسجلة في الفترة دي.';
    if(t.cancelled) note += ' فيه ' + t.cancelled + ' طلب ملغي مش داخل في الحساب.';
  }else if(t.unset){
    note = t.unset + ' طلب في الفترة دي من غير شير — الربح كله بيتحسبلك.';
  }
  setReportNote(note);

  $('repBars').hidden = true;
  $('repMonths').hidden = false;
  var rowsHtml = '', empty = 0;
  for(var i = monthIndex(S.repFrom); i <= monthIndex(S.repTo); i++){
    var k = keyFromIndex(i);
    var mt = periodReport(k, 'month');
    if(!mt.count){ empty++; continue; }
    rowsHtml += '<button type="button" class="area-row rep-mrow" data-m="' + k + '">'
      + '<span class="area-name">' + MONTHS[Number(k.split('-')[1]) - 1] + ' ' + k.split('-')[0]
        + '<small>' + mt.count + ' طلب</small></span>'
      + '<span class="area-nums"><b>' + money(mt.sales) + ' ج</b><small>معايا ' + money(mt.share) + ' ج</small></span>'
    + '</button>';
  }
  $('repMonths').innerHTML = '<h3>شهور الفترة</h3><div class="area-list">'
    + (rowsHtml || '<p class="muted">مفيش شهور فيها طلبات في الفترة دي.</p>')
    + '</div>'
    + (empty ? '<p class="hint rep-empty-note">وفيه ' + monthsWord(empty) + ' في الفترة من غير طلبات.</p>' : '');
}

/* ---------- views ---------- */
function showView(name){
  ['list','form','more','reports'].forEach(function(v){
    $('view-' + v).hidden = (v !== name);
  });
  document.querySelectorAll('.tab').forEach(function(b){
    b.classList.toggle('is-on', b.dataset.tab === name);
  });
  if(name === 'reports') renderReports();
  window.scrollTo(0,0);
}

/* ---------- form ---------- */
function blankOrder(){
  return normalise({ id:uid(), date:todayISO(), status:'new', shareType:'pct', shareValue:'' });
}

function openForm(order){
  S.editing = order || null;
  var o = order || blankOrder();
  $('formTitle').textContent = order ? 'تعديل طلب' : 'طلب جديد';
  $('f_date').value = o.date || todayISO();
  $('f_customer').value = o.customer || '';
  $('f_phone').value = o.phone || '';
  $('f_product').value = o.product || '';
  $('f_amount').value = o.amount ? o.amount : '';
  $('f_cost').value = o.cost ? o.cost : '';
  $('f_delivery').value = o.deliveryCost ? o.deliveryCost : '';
  $('f_pack').value = o.packagingCost ? o.packagingCost : '';
  $('f_share').value = (o.shareValue === '' || o.shareValue == null) ? '' : o.shareValue;
  $('f_deliveryDate').value = o.deliveryDate || '';
  var areas = allAreas();
  var curArea = String(o.area || '').trim();
  if(curArea && areas.indexOf(curArea) < 0) areas.push(curArea);
  var aopts = ['<option value="">' + NONE_AREA + '</option>'];
  areas.forEach(function(a){ aopts.push('<option value="' + esc(a) + '">' + esc(a) + '</option>'); });
  aopts.push('<option value="__other">منطقة تانية…</option>');
  $('f_area').innerHTML = aopts.join('');
  $('f_area').value = curArea;
  $('f_areaOther').value = '';
  $('f_areaOther').hidden = true;
  $('f_notes').value = o.notes || '';
  S.shareType = o.shareType || 'pct';
  S.pay = o.payment || '';
  S.formStatus = o.status || 'new';
  syncChips();
  calcPreview();
  $('deleteBtn').hidden = !order;
  showView('form');
  setTimeout(function(){ if(!order) $('f_customer').focus(); }, 150);
}

function syncChips(){
  document.querySelectorAll('#shareSeg .seg-btn').forEach(function(b){
    b.classList.toggle('is-on', b.dataset.share === S.shareType);
  });
  document.querySelectorAll('#payChips .chip').forEach(function(b){
    b.classList.toggle('is-on', b.dataset.pay === S.pay);
  });
  document.querySelectorAll('#statusChips .chip').forEach(function(b){
    b.classList.toggle('is-on', b.dataset.status === S.formStatus);
  });
  var isAll = S.shareType === 'all';
  $('f_share').hidden = isAll;
  $('f_share').placeholder = S.shareType === 'pct' ? 'مثال: 50' : 'مثال: 200';
  if(isAll) $('f_share').value = '';
  $('shareHint').textContent = isAll
    ? 'الربح كله ليك — اللي كسبته انت = المبلغ ناقص التكلفة والمصاريف.'
    : 'سيب التكلفة والمصاريف فاضية = صفر، وسيب الشير فاضي = الربح كله ليك.';
}

function calcPreview(){
  var amount = num($('f_amount').value);
  var cost = num($('f_cost').value);
  var deliv = num($('f_delivery').value);
  var pack = num($('f_pack').value);
  var sv = $('f_share').value;
  var gross = amount - cost;
  var exp = deliv + pack;
  var profit = gross - exp;
  var share = (S.shareType === 'all' || sv === '' || sv == null) ? profit
            : (S.shareType === 'pct' ? profit * num(sv) / 100 : num(sv));
  $('calcProfit').textContent = money(profit) + ' ج';
  $('calcShare').textContent = money(share) + ' ج';
  if($('calcRest')){
    var set = (S.shareType === 'all') || (String(sv).trim() !== '' && !isNaN(Number(sv)));
    $('calcRest').textContent = set ? (money(profit - share) + ' ج') : 'مش محدد';
  }
  var note = $('calcNote');
  if(note){
    if(exp > 0){
      note.hidden = false;
      note.textContent = 'قبل المصاريف: ' + money(gross) + ' ج — المصاريف ' + money(exp) + ' ج.';
    }else{
      note.hidden = true;
      note.textContent = '';
    }
  }
}

function formOrder(){
  var id = S.editing ? S.editing.id : uid();
  return normalise({
    id: id,
    date: $('f_date').value || todayISO(),
    customer: $('f_customer').value.trim(),
    phone: $('f_phone').value.trim(),
    product: $('f_product').value.trim(),
    amount: num($('f_amount').value),
    cost: num($('f_cost').value),
    deliveryCost: num($('f_delivery').value),
    packagingCost: num($('f_pack').value),
    shareType: S.shareType,
    shareValue: (S.shareType === 'all' || $('f_share').value === '') ? '' : num($('f_share').value),
    deliveryDate: $('f_deliveryDate').value || '',
    area: ($('f_area').value === '__other' ? ($('f_areaOther').value || '').trim() : ($('f_area').value || '').trim()),
    payment: S.pay,
    status: S.formStatus,
    notes: $('f_notes').value.trim(),
    createdAt: S.editing ? S.editing.createdAt : nowLocal()
  });
}

function saveOrder(ev){
  if(ev) ev.preventDefault();
  var amount = num($('f_amount').value);
  if(!amount){ toast('اكتب المبلغ الأول'); $('f_amount').focus(); return; }
  var o = formOrder();
  o.area = canonArea(o.area);
  rememberArea(o.area);
  var wasEdit = !!S.editing;

  if(wasEdit){
    var i = S.orders.findIndex(function(x){ return x.id === o.id; });
    if(i > -1) S.orders[i] = o;
    enqueue({ type:'update', order:o });
  }else{
    S.orders.unshift(o);
    enqueue({ type:'add', order:o });
  }
  cacheAll();
  render();
  showView('list');
  toast(wasEdit ? 'اتعدل ✓' : 'اتسجل ✓');
}

function deleteOrder(){
  if(!S.editing) return;
  var o = S.editing;
  askConfirm('تمسح طلب ' + (o.customer || 'بدون اسم') + ' بمبلغ ' + money(o.amount) + ' ج؟', 'امسح').then(function(yes){
  if(!yes) return;
  S.orders = S.orders.filter(function(x){ return x.id !== o.id; });
  enqueue({ type:'delete', id:o.id });
  cacheAll();
  render();
  showView('list');
  toast('اتمسح');
  });
}

/* ---------- export ---------- */
function csvText(){
  var head = ['التاريخ','العميل','الموبايل','المنتج','المبلغ','التكلفة','توصيل','تغليف','الربح الصافي','الربح قبل المصاريف','نوع الشير','قيمة الشير','اللي كسبته انت','اللي فضل للمشتل','تاريخ التسليم','المنطقة','طريقة الدفع','الحالة','ملاحظات'];
  var rows = S.orders.slice().sort(function(a,b){ return String(b.date).localeCompare(String(a.date)); }).map(function(o){
    return [
      o.date, o.customer, o.phone, o.product, o.amount, o.cost,
      num(o.deliveryCost), num(o.packagingCost), profitOf(o), grossOf(o),
      o.shareType === 'all' ? 'الربح كله' : (o.shareType === 'fixed' ? 'مبلغ' : 'نسبة'),
      (o.shareValue === '' ? '' : o.shareValue),
      shareOf(o), profitOf(o) - shareOf(o), o.deliveryDate, o.area,
      PAY[o.payment] || o.payment || '',
      (STATUS[o.status] || STATUS.new).t,
      o.notes
    ];
  });
  return [head].concat(rows).map(function(r){
    return r.map(function(c){
      var s = String(c == null ? '' : c);
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g,'""') + '"' : s;
    }).join(',');
  }).join('\r\n');
}

function exportCSV(){
  var csv = csvText();
  var blob = new Blob(['\ufeff' + csv], { type:'text/csv;charset=utf-8' });
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.download = 'joury-orders-' + todayISO() + '.csv';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(function(){ URL.revokeObjectURL(url); }, 3000);
  toast('الملف اتنزل ✓');
}

/* ---------- install ---------- */
function setupInstall(){
  window.addEventListener('beforeinstallprompt', function(e){
    e.preventDefault();
    S.installEvt = e;
    $('installBtnTop').hidden = false;
  });
  window.addEventListener('appinstalled', function(){
    S.installEvt = null;
    $('installBtnTop').hidden = true;
    toast('التطبيق اتثبت ✓');
  });
}

function doInstall(){
  if(S.installEvt){
    S.installEvt.prompt();
    S.installEvt.userChoice.then(function(){ S.installEvt = null; $('installBtnTop').hidden = true; });
    return;
  }
  var isStandalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if(isStandalone){ toast('التطبيق متثبت خلاص ✓'); return; }
  toast('من قائمة كروم (⋮) اختار «إضافة إلى الشاشة الرئيسية»', 5000);
}

/* ---------- wiring ---------- */
function wire(){
  function tap(id, fn){ var e = $(id); if(e) e.onclick = fn; }
  function on(id, ev, fn){ var e = $(id); if(e) e.addEventListener(ev, fn); }

  tap('sheetOk', function(){
    var inp = $('sheetInput');
    if(!inp.hidden){ sheetClose((inp.value || '').trim() || null); }
    else sheetClose(true);
  });
  tap('sheetCancel', function(){ sheetClose(inp_val()); });
  var sheetInput = $('sheetInput');
  if(sheetInput) sheetInput.addEventListener('keydown', function(e){ if(e.key === 'Enter') $('sheetOk').click(); });
  var sheetBack = document.querySelector('[data-sheet="cancel"]');
  if(sheetBack) sheetBack.onclick = function(){ sheetClose(inp_val()); };

  tap('gateSetupBtn', gateSetup);
  tap('gateEnterBtn', gateEnter);
  on('gateCode', 'keydown', function(e){ if(e.key === 'Enter') gateEnter(); });
  on('gateNew2', 'keydown', function(e){ if(e.key === 'Enter') gateSetup(); });

  tap('syncBtn', function(){ refresh(); toast('بيحدّث…', 1200); });
  tap('installBtnTop', doInstall);
  tap('installBtn', doInstall);

  document.querySelectorAll('.tab').forEach(function(b){
    b.onclick = function(){
      if(b.dataset.tab === 'form') openForm(null);
      else showView(b.dataset.tab);
    };
  });

  function segHandler(id, key){
    var el = $(id);
    if(!el) return;
    el.onclick = function(e){
      var b = e.target.closest('[data-period]');
      if(!b) return;
      S[key] = b.dataset.period;
      render();
    };
  }
  segHandler('periodSeg', 'period');
  segHandler('periodSeg2', 'period2');

  var repSeg = $('repSeg');
  if(repSeg) repSeg.onclick = function(e){
    var b = e.target.closest('[data-rmode]');
    if(!b) return;
    switchReportMode(b.dataset.rmode);
    renderReports();
  };
  var repRange = $('repRange');
  if(repRange) repRange.onchange = function(e){
    if(!e.target || !e.target.id) return;
    var fm = $('rrFromM').value, fy = $('rrFromY').value;
    var tm = $('rrToM').value, ty = $('rrToY').value;
    if(!fm || !fy || !tm || !ty) return;
    S.repFrom = fy + '-' + fm;
    S.repTo = ty + '-' + tm;
    if(monthIndex(S.repFrom) > monthIndex(S.repTo)){
      var sw = S.repFrom; S.repFrom = S.repTo; S.repTo = sw;
    }
    renderReports();
  };
  if(repRange) repRange.onclick = function(e){
    var b = e.target.closest('[data-rr]');
    if(!b) return;
    var v = b.dataset.rr;
    var anchor = rangeAnchor();
    if(v === 'year'){
      S.repFrom = new Date().getFullYear() + '-01';
      S.repTo = anchor;
      if(monthIndex(S.repFrom) > monthIndex(S.repTo)) S.repFrom = S.repTo;
    }else{
      var n = Number(v) || 3;
      S.repTo = anchor;
      S.repFrom = keyFromIndex(monthIndex(anchor) - (n - 1));
    }
    renderReports();
  };
  tap('repPrev', function(){ S.repKey = keyShift(S.repKey, S.repMode, -1); renderReports(); });
  tap('repNext', function(){ S.repKey = keyShift(S.repKey, S.repMode, 1); renderReports(); });
  var repBars = $('repBars');
  if(repBars) repBars.onclick = function(e){
    var b = e.target.closest('[data-bar]');
    if(!b) return;
    S.repKey = b.dataset.bar;
    renderReports();
  };
  var repMonths = $('repMonths');
  if(repMonths) repMonths.onclick = function(e){
    var b = e.target.closest('[data-m]');
    if(!b || b.disabled) return;
    S.repMode = 'month';
    S.repKey = b.dataset.m;
    renderReports();
  };
  tap('reportsBtn', function(){ showView('reports'); });

  tap('addAreaBtn', addAreaFlow);
  var af = $('areaFilter');
  if(af) af.onchange = function(e){ S.area = e.target.value || ''; render(); };
  var sf = $('statusFilter');
  if(sf) sf.onchange = function(e){ S.status = e.target.value || ''; render(); };
  var fa = $('f_area');
  if(fa) fa.onchange = function(){
    var other = $('f_areaOther');
    if(!other) return;
    if(fa.value === '__other'){ other.hidden = false; other.focus(); }
    else { other.hidden = true; other.value = ''; }
  };

  on('search', 'input', function(e){ S.search = e.target.value || ''; renderList(); });

  var list = $('list');
  if(list) list.onclick = function(e){
    var wa = e.target.closest('[data-wa]');
    if(wa){ e.preventDefault(); openWa(wa.dataset.wa); return; }
    var card = e.target.closest('.order');
    if(!card) return;
    var o = S.orders.find(function(x){ return x.id === card.dataset.id; });
    if(o) openForm(o);
  };

  var shareSeg = $('shareSeg');
  if(shareSeg) shareSeg.onclick = function(e){
    var b = e.target.closest('[data-share]');
    if(!b) return;
    S.shareType = b.dataset.share;
    syncChips();
    calcPreview();
  };
  var payChips = $('payChips');
  if(payChips) payChips.onclick = function(e){
    var b = e.target.closest('[data-pay]');
    if(!b) return;
    S.pay = (S.pay === b.dataset.pay) ? '' : b.dataset.pay;
    syncChips();
  };
  var statusChips = $('statusChips');
  if(statusChips) statusChips.onclick = function(e){
    var b = e.target.closest('[data-status]');
    if(!b) return;
    S.formStatus = b.dataset.status;
    syncChips();
  };

  var waMsgs = $('waMsgs');
  if(waMsgs) waMsgs.onclick = function(e){
    var b = e.target.closest('[data-wa-i]');
    if(!b) return;
    sendWa(Number(b.dataset.waI));
  };
  tap('waCancel', closeWa);
  tap('waBack', closeWa);

  ['f_amount','f_cost','f_delivery','f_pack','f_share'].forEach(function(id){
    on(id, 'input', calcPreview);
  });

  on('orderForm', 'submit', saveOrder);
  tap('cancelBtn', function(){ showView('list'); });
  tap('deleteBtn', deleteOrder);
  tap('exportBtn', exportCSV);

  tap('changeCodeBtn', function(){
    askText('اكتب الكود الحالي', 'الكود الحالي').then(function(cur){
      if(!cur) return;
      askText('الكود الجديد (٨ أرقام على الأقل)', 'الكود الجديد').then(function(next){
        if(!next) return;
        if(String(next).length < 8){ toast('الكود الجديد لازم ٨ أرقام على الأقل، عشان محدش يقدر يخمّنه', 5000); return; }
        api({ action:'changecode', code:cur, newCode:next }).then(function(r){
          if(r.ok){ localStorage.setItem(K.code, next); S.code = next; toast('الكود اتغير ✓'); }
          else if(r.error === 'bad_code') toast('الكود الحالي غلط');
          else if(r.error === 'short') toast('الكود الجديد لازم ٨ أرقام على الأقل', 5000);
          else if(r.error === 'locked') toast('محاولات غلط كتير — جرّب تاني بعد ' + (r.minutes || 60) + ' دقيقة', 6000);
          else toast('مش عارف أغيّر الكود دلوقتي');
        }).catch(function(){ toast('مفيش نت — جرب لما النت يرجع'); });
      });
    });
  });

  tap('logoutBtn', function(){
    askConfirm('تخرج من التطبيق؟ الكود هيتشال من الموبايل ده بس، والبيانات على الشيت.', 'خروج').then(function(yes){
      if(yes) logout();
    });
  });

  window.addEventListener('online', function(){ setOnline(true); refresh(); flushQueue(); });
  window.addEventListener('offline', function(){ setOnline(false); });
  document.addEventListener('visibilitychange', function(){
    if(document.visibilityState === 'visible'){ flushQueue(); refresh(); }
  });
}

/* ---------- boot ---------- */
function boot(){
  wire();
  setupInstall();
  setOnline(navigator.onLine !== false);

  if('serviceWorker' in navigator){
    navigator.serviceWorker.register('./sw.js?v=16').catch(function(){});
    var reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', function(){
      if(reloaded) return;
      reloaded = true;
      location.reload();
    });
  }

  if(S.code){
    hideGate();
    render();
    refresh();
    flushQueue();
  }else{
    api({ action:'ping' }, 12000).then(function(r){
      showGate(r.setup ? 'setup' : 'enter');
    }).catch(function(){
      showGate('enter', 'مفيش اتصال — ادخل الكود اللي اخترته قبل كده');
    });
  }
}

document.addEventListener('DOMContentLoaded', boot);
