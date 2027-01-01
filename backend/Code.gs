/**
 * Joury Flower — orders API (Apps Script web app)
 * Sheet: "Joury Flower — الطلبات" / tab "Orders"
 * All actions are POSTed as text/plain JSON to avoid CORS preflight.
 *
 * Columns (1-18):
 * id | date | customer | phone | product | amount | cost | shareType | shareValue |
 * deliveryDate | area | payment | status | notes | createdAt | updatedAt |
 * deliveryCost | packagingCost
 */

var SHEET_ID = '1Ig8_Mqr3rw928QnhyWdmKgktYIBoot9M03KijmO5iKA';
var SHEET_NAME = 'Orders';
var PROP = 'code_hash';
var TZ = 'Africa/Cairo';
var COLS = 18;
var GUARD = 'guard';
var MAX_FAIL_DEVICE = 5;      // wrong codes per device per hour
var MAX_FAIL_GLOBAL = 40;     // wrong codes overall per hour
var LOCK_MS = 60 * 60 * 1000; // one hour
var DEVICE_MAX_AGE = 2 * 60 * 60 * 1000;
var MIN_NEW_CODE = 8;

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function hash_(s) {
  var d = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'jf:' + s, Utilities.Charset.UTF_8);
  var h = '';
  for (var i = 0; i < d.length; i++) {
    var b = (d[i] & 0xFF).toString(16);
    if (b.length == 1) b = '0' + b;
    h += b;
  }
  return h;
}

function hasCode_() {
  return !!PropertiesService.getScriptProperties().getProperty(PROP);
}


function guardRead_(props) {
  var raw = props.getProperty(GUARD);
  if (!raw) return { devices: {}, global: { f: 0, t: 0 }, lockUntil: 0, good: {} };
  try {
    var g = JSON.parse(raw);
    g.devices = g.devices || {};
    g.global = g.global || { f: 0, t: 0 };
    g.good = g.good || {};
    g.lockUntil = g.lockUntil || 0;
    return g;
  } catch (err) {
    return { devices: {}, global: { f: 0, t: 0 }, lockUntil: 0, good: {} };
  }
}

function guardWrite_(props, g) {
  var now = Date.now();
  var keys = Object.keys(g.devices);
  if (keys.length > 100) {
    keys.sort(function (a, b) { return (g.devices[a].t || 0) - (g.devices[b].t || 0); });
    keys.slice(0, keys.length - 100).forEach(function (k) { delete g.devices[k]; });
  }
  Object.keys(g.devices).forEach(function (k) {
    if (now - (g.devices[k].t || 0) > DEVICE_MAX_AGE) delete g.devices[k];
  });
  Object.keys(g.good).forEach(function (k) {
    if (now - (g.good[k] || 0) > 7 * 24 * 60 * 60 * 1000) delete g.good[k];
  });
  try { props.setProperty(GUARD, JSON.stringify(g)); } catch (err) {}
}

function deviceOf_(body) {
  var d = str_(body.device);
  d = d.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
  return d || 'unknown';
}

function lockMinutes_(g) {
  return Math.max(1, Math.ceil((g.lockUntil - Date.now()) / 60000));
}

function guardCheck_(g, dev) {
  var now = Date.now();
  if (g.lockUntil && g.lockUntil > now) {
    return { locked: true, minutes: lockMinutes_(g), global: true };
  }
  var d = g.devices[dev];
  if (d && d.until && d.until > now) {
    return { locked: true, minutes: Math.max(1, Math.ceil((d.until - now) / 60000)), global: false };
  }
  return { locked: false };
}

function guardFail_(g, dev) {
  var now = Date.now();
  var d = g.devices[dev] || { f: 0, t: now, until: 0 };
  if (now - (d.t || 0) > LOCK_MS) { d.f = 0; d.t = now; }
  d.f = (d.f || 0) + 1;
  if (d.f >= MAX_FAIL_DEVICE) d.until = now + LOCK_MS;
  g.devices[dev] = d;

  if (now - (g.global.t || 0) > LOCK_MS) { g.global.f = 0; g.global.t = now; }
  g.global.f = (g.global.f || 0) + 1;
  if (g.global.f >= MAX_FAIL_GLOBAL) g.lockUntil = now + 10 * 60 * 1000;
  return g;
}

function guardOk_(g, dev) {
  var now = Date.now();
  g.changed = false;
  if (g.devices[dev]) { delete g.devices[dev]; g.changed = true; }
  if (!g.good[dev] || now - g.good[dev] > 60 * 60 * 1000) { g.good[dev] = now; g.changed = true; }
  return g;
}

function nowISO_() {
  return Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd'T'HH:mm:ss");
}

function todayISO_() {
  return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
}

function sheet_() {
  var ss = SpreadsheetApp.openById(SHEET_ID);
  var sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) sh = ss.insertSheet(SHEET_NAME);
  return sh;
}

function str_(v) {
  return v === null || v === undefined ? '' : String(v).trim();
}

function num_(v) {
  var n = Number(v);
  return isNaN(n) ? 0 : n;
}

function isDate_(v) {
  return Object.prototype.toString.call(v) === '[object Date]';
}

function fmtDay_(v) {
  if (isDate_(v)) return Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
  return str_(v);
}

function fmtStamp_(v) {
  if (isDate_(v)) return Utilities.formatDate(v, TZ, "yyyy-MM-dd'T'HH:mm:ss");
  return str_(v);
}

function orderFromRow_(r) {
  return {
    id: str_(r[0]),
    date: fmtDay_(r[1]),
    customer: str_(r[2]),
    phone: str_(r[3]),
    product: str_(r[4]),
    amount: num_(r[5]),
    cost: num_(r[6]),
    shareType: str_(r[7]) || 'pct',
    shareValue: r[8] === '' || r[8] === null || r[8] === undefined ? '' : num_(r[8]),
    deliveryDate: fmtDay_(r[9]),
    area: str_(r[10]),
    payment: str_(r[11]),
    status: str_(r[12]) || 'new',
    notes: str_(r[13]),
    createdAt: fmtStamp_(r[14]),
    updatedAt: fmtStamp_(r[15]),
    deliveryCost: num_(r[16]),
    packagingCost: num_(r[17])
  };
}

function readAll_(sh) {
  var values = sh.getDataRange().getValues();
  var rows = [];
  for (var i = 1; i < values.length; i++) {
    if (!str_(values[i][0])) continue;
    rows.push(orderFromRow_(values[i]));
  }
  return rows;
}

/**
 * Add an order, but never the same one twice.
 * The id is created by the app and stays with the order, so a queued order that
 * gets sent again (a retry after a lost response, a second device, an older
 * cached copy of the app) must land on the row it already has, not on a new one.
 */
function appendOrder_(sh, o) {
  var existing = findRow_(sh, str_(o.id));
  if (existing > 0) {
    var vals = sh.getRange(existing, 1, 1, COLS).getValues()[0];
    return { order: orderFromRow_(vals), duplicate: true };
  }
  o.createdAt = nowISO_();
  var row = sh.getLastRow() + 1;
  var rng = sh.getRange(row, 1, 1, COLS);
  rng.setNumberFormat('@');
  rng.setValues([rowOf_(o, o.createdAt)]);
  return { order: o, duplicate: false };
}

function rowOf_(o, createdAt) {
  return [
    str_(o.id),
    str_(o.date) || todayISO_(),
    str_(o.customer),
    str_(o.phone),
    str_(o.product),
    num_(o.amount),
    num_(o.cost),
    str_(o.shareType) || 'pct',
    o.shareValue === '' || o.shareValue === null || o.shareValue === undefined ? '' : num_(o.shareValue),
    str_(o.deliveryDate),
    str_(o.area),
    str_(o.payment),
    str_(o.status) || 'new',
    str_(o.notes),
    createdAt || nowISO_(),
    nowISO_(),
    num_(o.deliveryCost),
    num_(o.packagingCost)
  ];
}

function findRow_(sh, id) {
  var values = sh.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (str_(values[i][0]) === id) return i + 1;
  }
  return -1;
}

function doGet(e) {
  var p = (e && e.parameter) || {};
  var body = { action: p.action || 'ping', code: p.code || '' };
  if (p.payload) {
    try { body = JSON.parse(p.payload); } catch (err) {}
  }
  return handle_(body);
}

function doPost(e) {
  var body = {};
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    body = (e && e.parameter) || {};
  }
  return handle_(body);
}

function handle_(body) {
  var action = str_(body.action) || 'ping';
  var props = PropertiesService.getScriptProperties();

  if (action === 'ping') {
    return out_({ ok: true, setup: !hasCode_(), today: todayISO_() });
  }

  if (action === 'setcode') {
    if (hasCode_()) return out_({ ok: false, error: 'already_set' });
    var c = str_(body.code);
    if (c.length < MIN_NEW_CODE) return out_({ ok: false, error: 'short', min: MIN_NEW_CODE });
    props.setProperty(PROP, hash_(c));
    return out_({ ok: true });
  }

  var code = str_(body.code);
  if (!hasCode_()) return out_({ ok: false, error: 'setup' });

  var dev = deviceOf_(body);
  var guard = guardRead_(props);
  var gate = guardCheck_(guard, dev);
  if (gate.locked) {
    return out_({ ok: false, error: 'locked', minutes: gate.minutes, global: !!gate.global });
  }
  if (hash_(code) !== props.getProperty(PROP)) {
    guardWrite_(props, guardFail_(guard, dev));
    var again = guardCheck_(guard, dev);
    if (again.locked) {
      return out_({ ok: false, error: 'locked', minutes: again.minutes, global: !!again.global });
    }
    return out_({ ok: false, error: 'bad_code' });
  }
  var ok = guardOk_(guard, dev);
  if (ok.changed) guardWrite_(props, ok);

  var sh = sheet_();

  if (action === 'list') {
    return out_({ ok: true, orders: readAll_(sh), today: todayISO_() });
  }

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
  } catch (err) {
    return out_({ ok: false, error: 'busy' });
  }

  try {
    if (action === 'add') {
      var o = body.order || {};
      if (!str_(o.id)) {
        o.id = 'o' + Date.now().toString(36) + Math.floor(Math.random() * 1000).toString(36);
      }
      var added = appendOrder_(sh, o);
      return out_({ ok: true, order: added.order, duplicate: added.duplicate });
    }

    if (action === 'update') {
      var u = body.order || {};
      var r = findRow_(sh, str_(u.id));
      if (r < 0) return out_({ ok: false, error: 'not_found' });
      var rng2 = sh.getRange(r, 1, 1, COLS);
      var old = rng2.getValues()[0];
      rng2.setNumberFormat('@');
      rng2.setValues([rowOf_(u, fmtStamp_(old[14]))]);
      return out_({ ok: true, order: u });
    }

    if (action === 'delete') {
      var d = findRow_(sh, str_(body.id));
      if (d < 0) return out_({ ok: false, error: 'not_found' });
      sh.deleteRow(d);
      return out_({ ok: true });
    }

    if (action === 'changecode') {
      var nc = str_(body.newCode);
      if (nc.length < MIN_NEW_CODE) return out_({ ok: false, error: 'short', min: MIN_NEW_CODE });
      props.setProperty(PROP, hash_(nc));
      return out_({ ok: true });
    }
  } finally {
    try { lock.releaseLock(); } catch (err) {}
  }

  return out_({ ok: false, error: 'unknown_action' });
}
