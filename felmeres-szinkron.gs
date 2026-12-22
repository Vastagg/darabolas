// Fém tervező – felmérések szinkronja (Google Apps Script)
// A felméréseket és a fényképeket a saját Google Drive-odon, egy külön mappában tárolja.
//
// 1) Írj az API_KEY helyére egy saját, hosszabb titkos szöveget (betűk, számok).
// 2) Mentsd, majd: Üzembe helyezés > Új üzembe helyezés > típus: Webalkalmazás.
//    Futtatás: "Én" (a saját fiókom), Hozzáférés: "Bárki". Engedélyezd a Drive hozzáférést.
// 3) A kapott /exec végű webcímet és az API kulcsot írd be a Fém tervező Felmérés fülén.

var API_KEY = 'IDE_IRJ_EGY_TITKOS_KULCSOT';
var FOLDER_NAME = 'Fém tervező felmérések';

function folder_() {
  var it = DriveApp.getFoldersByName(FOLDER_NAME);
  return it.hasNext() ? it.next() : DriveApp.createFolder(FOLDER_NAME);
}

function file_(name) {
  var it = folder_().getFilesByName(name);
  return it.hasNext() ? it.next() : null;
}

function readText_(name) {
  var f = file_(name);
  return f ? f.getBlob().getDataAsString() : null;
}

function writeText_(name, text) {
  var f = file_(name);
  if (f) f.setContent(text);
  else folder_().createFile(name, text, MimeType.PLAIN_TEXT);
}

function trash_(name) {
  var f = file_(name);
  if (f) f.setTrashed(true);
}

function readIndex_() {
  var t = readText_('index.json');
  var idx = null;
  try { idx = t ? JSON.parse(t) : null; } catch (e) { idx = null; }
  if (!idx || typeof idx !== 'object') idx = {};
  if (!idx.items) idx.items = {};
  if (!idx.tomb) idx.tomb = {};
  return idx;
}

function safeId_(id) {
  return String(id || '').replace(/[^A-Za-z0-9_-]/g, '');
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  var p = (e && e.parameter) || {};
  if (p.apiKey !== API_KEY) return out_({ ok: false, error: 'Hibás API kulcs.' });
  var action = p.action || 'list';
  if (action === 'list') {
    var idx = readIndex_();
    return out_({ ok: true, items: idx.items, tomb: idx.tomb });
  }
  var id = safeId_(p.id);
  if (!id) return out_({ ok: false, error: 'Hiányzó azonosító.' });
  if (action === 'get') {
    var t = readText_('s_' + id + '.json');
    if (!t) return out_({ ok: false, error: 'Nincs ilyen felmérés.' });
    return out_({ ok: true, item: JSON.parse(t) });
  }
  if (action === 'photo') {
    var d = readText_('p_' + id + '.txt');
    if (!d) return out_({ ok: false, error: 'Nincs ilyen fénykép.' });
    return out_({ ok: true, data: d });
  }
  return out_({ ok: false, error: 'Ismeretlen művelet.' });
}

function doPost(e) {
  var body;
  try { body = JSON.parse(e.postData.contents); } catch (err) { return out_({ ok: false, error: 'Érvénytelen kérés.' }); }
  if (!body || body.apiKey !== API_KEY) return out_({ ok: false, error: 'Hibás API kulcs.' });
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var action = body.action;
    if (action === 'photo') {
      var pid = safeId_(body.id);
      if (!pid || typeof body.data !== 'string') return out_({ ok: false, error: 'Hibás fénykép.' });
      writeText_('p_' + pid + '.txt', body.data);
      return out_({ ok: true });
    }
    var idx = readIndex_();
    if (action === 'put') {
      var item = body.item || {};
      var id = safeId_(item.id);
      var upd = Number(item.upd) || 0;
      if (!id) return out_({ ok: false, error: 'Hiányzó azonosító.' });
      var cur = idx.items[id];
      if (cur && Number(cur.upd) > upd) return out_({ ok: true, skipped: true });
      if (idx.tomb[id] && Number(idx.tomb[id]) >= upd) return out_({ ok: true, skipped: true });
      writeText_('s_' + id + '.json', JSON.stringify(item));
      var ph = [];
      var arr = item.photos || [];
      for (var i = 0; i < arr.length; i++) ph.push(arr[i].id);
      idx.items[id] = { upd: upd, name: String(item.name || ''), photos: ph };
      delete idx.tomb[id];
      writeText_('index.json', JSON.stringify(idx));
      return out_({ ok: true });
    }
    if (action === 'del') {
      var did = safeId_(body.id);
      var dupd = Number(body.upd) || 0;
      if (!did) return out_({ ok: false, error: 'Hiányzó azonosító.' });
      var c = idx.items[did];
      if (c && Number(c.upd) > dupd) return out_({ ok: true, skipped: true });
      if (c) {
        var ps = c.photos || [];
        for (var j = 0; j < ps.length; j++) trash_('p_' + safeId_(ps[j]) + '.txt');
        trash_('s_' + did + '.json');
      }
      delete idx.items[did];
      idx.tomb[did] = dupd;
      writeText_('index.json', JSON.stringify(idx));
      return out_({ ok: true });
    }
    return out_({ ok: false, error: 'Ismeretlen művelet.' });
  } finally {
    lock.releaseLock();
  }
}
