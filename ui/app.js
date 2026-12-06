'use strict';
/* وتر — مشغّل الصوت والفيديو.
   واجهة واحدة لكل المنصات: أندرويد (WebView + محرّك صوت أصلي)، ويندوز (Electron)، آيفون (WKWebView). */

const AR_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
const el = (s, r) => (r || document).querySelector(s);
const els = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = (n, cls) => '<svg class="i ' + (cls || '') + '"><use href="#i-' + n + '"/></svg>';

const S = {
  tab: 'home',
  screen: 'home',
  media: 'audio',
  folder: null,
  query: '',
  sort: 'name',
  view: 'rows',
  items: [],
  byId: new Map(),
  playlists: [],
  prefs: {},
  sel: new Set(),
  selecting: false,
  playing: null,
  queue: [],
  qi: -1,
  isPlaying: false,
  pos: 0,
  dur: 0,
  speed: 1,
  sleepAt: 0,
  sleepDur: 0,
  repeat: 0,
  shuffle: false,
  digits: 'ar',
  theme: 'auto',
  recent: [],
  resume: {},
  favs: [],
  dirs: [],
  crumbs: [],
  ready: false,
  bootError: ''
};

/* ---------------- تنسيق ---------------- */
function num(n) {
  const s = String(n);
  return S.digits === 'ar' ? s.replace(/[0-9]/g, d => AR_DIGITS[+d]) : s;
}
function pad2(n) { return String(n).padStart(2, '0'); }
function fmtDur(ms) {
  if (ms == null || isNaN(ms) || ms <= 0) return '—';
  const t = Math.round(ms / 1000), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  return h ? num(h) + ':' + num(pad2(m)) + ':' + num(pad2(s)) : num(m) + ':' + num(pad2(s));
}
function fmtSize(b) {
  if (!b) return '—';
  const mb = b / 1048576;
  return mb >= 1024 ? num((mb / 1024).toFixed(1)) + ' جيجا' : mb >= 1 ? num(mb.toFixed(1)) + ' ميجا' : num(Math.max(1, Math.round(b / 1024))) + ' كيلو';
}
function fmtDate(ts) {
  if (!ts) return '—';
  const d = new Date(ts < 1e12 ? ts * 1000 : ts);
  const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  if (days <= 0) return 'اليوم';
  if (days === 1) return 'أمس';
  if (days < 7) return 'قبل ' + num(days) + ' أيام';
  return num(d.getDate()) + '/' + num(d.getMonth() + 1) + '/' + num(d.getFullYear());
}
function toast(msg) {
  const t = el('#toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('on'), 2200);
}
function haptic() {
  try { if (window.WatrNative && WatrNative.haptic) WatrNative.haptic(); } catch (e) { }
}

/* ---------------- المنصة ---------------- */
const IS_NATIVE = typeof window.WatrNative !== 'undefined';
const IS_DESK = typeof window.watrDesktop !== 'undefined';
const P = { kind: IS_NATIVE ? 'android' : IS_DESK ? 'windows' : 'web' };

/* ---- تخزين الإعدادات ---- */
P.prefsAll = function () {
  try {
    if (IS_NATIVE) return JSON.parse(WatrNative.prefsGet() || '{}');
    if (IS_DESK) return JSON.parse(localStorage.getItem('watr.prefs') || '{}');
  } catch (e) { }
  try { return JSON.parse(localStorage.getItem('watr.prefs') || '{}'); } catch (e) { return {}; }
};
P.prefsSet = function (patch) {
  S.prefs = Object.assign(S.prefs || {}, patch);
  try {
    if (IS_NATIVE) WatrNative.prefsSet(JSON.stringify(S.prefs));
    else localStorage.setItem('watr.prefs', JSON.stringify(S.prefs));
    if (IS_DESK && window.watrDesktop.setPrefs) window.watrDesktop.setPrefs(JSON.stringify(S.prefs));
  } catch (e) { }
};

/* ---- مكتبة الوسائط ---- */
P.scan = function () {
  try {
    if (IS_NATIVE) return JSON.parse(WatrNative.scan() || '[]');
    if (IS_DESK) return window.watrDesktop.scan().then(r => JSON.parse(r));
  } catch (e) { S.bootError = String(e && e.message || e); }
  return demoScan();
};
P.browse = function (path) {
  try {
    if (IS_NATIVE) return JSON.parse(WatrNative.browse(path || '') || '{}');
    if (IS_DESK) return window.watrDesktop.browse(path || '').then(r => JSON.parse(r));
  } catch (e) { toast('تعذّر فتح المجلد'); }
  return demoBrowse(path);
};
P.roots = function () {
  try {
    if (IS_NATIVE) return JSON.parse(WatrNative.roots() || '[]');
    if (IS_DESK) return window.watrDesktop.roots().then(r => JSON.parse(r));
  } catch (e) { }
  return [];
};
P.pickFolder = function () {
  try {
    if (IS_NATIVE) { WatrNative.pickFolder(); return; }
    if (IS_DESK) { window.watrDesktop.pickFolder(); return; }
  } catch (e) { }
  toast('اختيار المجلدات متاح على أندرويد وويندوز');
};
P.openSystemSettings = function (what) {
  try {
    if (IS_NATIVE) WatrNative.openSettings(what || 'app');
    else if (IS_DESK) toast('الإذونات تُدار من إعدادات ويندوز');
    else toast('ده عرض في المتصفح — الصلاحيات على التطبيق نفسه');
  } catch (e) { }
};
P.info = function () {
  try {
    if (IS_NATIVE) return JSON.parse(WatrNative.info() || '{}');
    if (IS_DESK) return JSON.parse(window.watrDesktop.info ? window.watrDesktop.info() : '{}');
  } catch (e) { }
  return { version: '1.0', pkg: 'com.elgonady.watr', platform: P.kind };
};
P.permState = function () {
  try { if (IS_NATIVE) return JSON.parse(WatrNative.permState() || '{}'); } catch (e) { }
  return { media: true, notif: true, allFiles: true };
};

/* ---- محرّك الصوت: أصلي على أندرويد، وسوم وسائط على ويندوز والويب ---- */
const Engine = (function () {
  let audio = null, srcIdx = -1;
  function make() {
    if (!audio) {
      audio = new Audio();
      audio.preload = 'auto';
      audio.addEventListener('timeupdate', () => {
        if (S.video) return;
        S.pos = audio.currentTime * 1000;
        S.dur = (audio.duration || 0) * 1000 || S.dur;
        paintProgress();
      });
      audio.addEventListener('ended', () => onEnded());
      audio.addEventListener('play', () => { S.isPlaying = true; paintPlayState(); });
      audio.addEventListener('pause', () => { S.isPlaying = false; paintPlayState(); });
      audio.addEventListener('error', () => { S.isPlaying = false; paintPlayState(); });
    }
    return audio;
  }
  function onEnded() {
    if (S.repeat === 1) { audio.currentTime = 0; audio.play(); return; }
    if (S.qi < S.queue.length - 1) next();
    else { S.isPlaying = false; paintPlayState(); }
  }
  return {
    load(list, index) {
      if (IS_NATIVE) { WatrNative.loadQueue(JSON.stringify(list), index); srcIdx = index; return; }
      const a = make();
      const it = list[index];
      if (!it) return;
      a.src = it.url;
      a.playbackRate = S.speed;
      srcIdx = index;
      a.play().catch(() => { S.isPlaying = false; paintPlayState(); });
    },
    play() { if (IS_NATIVE) { WatrNative.play(); } else if (audio) audio.play().catch(() => { }); },
    pause() { if (IS_NATIVE) WatrNative.pause(); else if (audio) audio.pause(); },
    seek(ms) {
      if (IS_NATIVE) { WatrNative.seek(Math.round(ms)); S.pos = ms; paintProgress(); return; }
      if (audio) { audio.currentTime = ms / 1000; S.pos = ms; paintProgress(); }
    },
    speed(x) {
      S.speed = x;
      if (IS_NATIVE) WatrNative.setSpeed(x);
      else if (audio) audio.playbackRate = x;
    },
    stop() {
      if (IS_NATIVE) WatrNative.stop();
      else if (audio) { audio.pause(); audio.removeAttribute('src'); }
      S.isPlaying = false;
    },
    state() {
      if (IS_NATIVE) {
        try {
          const s = JSON.parse(WatrNative.state() || '{}');
          if (s) { S.pos = s.pos || 0; S.dur = s.dur || 0; S.isPlaying = !!s.playing; }
        } catch (e) { }
        return;
      }
      if (audio) { S.pos = audio.currentTime * 1000; S.dur = (audio.duration || 0) * 1000; S.isPlaying = !audio.paused; }
    },
    sleep(minutes) {
      S.sleepDur = minutes;
      S.sleepAt = minutes > 0 ? Date.now() + minutes * 60000 : 0;
      if (IS_NATIVE) WatrNative.setSleepTimer(minutes);
      paintSleep();
    }
  };
})();

function next() {
  if (!S.queue.length) return;
  let i = S.qi + 1;
  if (S.shuffle) i = Math.floor(Math.random() * S.queue.length);
  if (i >= S.queue.length) { if (S.repeat === 2) i = 0; else { S.isPlaying = false; paintPlayState(); return; } }
  playAt(i);
}
function prev() {
  if (!S.queue.length) return;
  if (S.pos > 4000) { Engine.seek(0); return; }
  const i = Math.max(0, S.qi - 1);
  playAt(i);
}
function playAt(i) {
  const it = S.queue[i];
  if (!it) return;
  S.qi = i;
  S.playing = it;
  S.pos = 0;
  S.dur = it.dur || 0;
  Engine.load(S.queue, i);
  S.isPlaying = true;
  addRecent(it.id);
  saveResume(it.id, 0);
  renderMini();
  paintPlayState();
  paintProgress();
  if (S.video) openVideo(it);
}
function playList(list, startIndex) {
  if (!list || !list.length) { toast('مفيش حاجة تتشغّل'); return; }
  S.queue = list.slice();
  S.shuffle = false;
  const i = startIndex || 0;
  if (list[i] && list[i].kind === 'video') { S.playing = list[i]; S.qi = i; openVideo(list[i]); return; }
  playAt(i);
}

/* ---------------- بيانات محلية: السجل، الاستئناف، المفضلة، القوائم ---------------- */
function loadLocal() {
  S.recent = S.prefs.recent || [];
  S.resume = S.prefs.resume || {};
  S.favs = S.prefs.favs || [];
  S.playlists = S.prefs.playlists || [];
  S.sort = S.prefs.sort || 'name';
  S.view = S.prefs.view || 'rows';
  S.digits = S.prefs.digits || 'ar';
  S.theme = S.prefs.theme || 'auto';
  S.media = S.prefs.mediaTab || 'audio';
  S.speed = S.prefs.speed || 1;
}
function addRecent(id) {
  S.recent = [id].concat(S.recent.filter(x => x !== id)).slice(0, 30);
  P.prefsSet({ recent: S.recent });
}
function saveResume(id, pos) {
  if (pos == null) return;
  S.resume[id] = Math.round(pos);
  if (S.resume[id] < 3000) delete S.resume[id];
  P.prefsSet({ resume: S.resume });
}
function resumeOf(id) { return S.resume[id] || 0; }
function isFav(id) { return S.favs.indexOf(id) >= 0; }
function toggleFav(id) {
  if (isFav(id)) { S.favs = S.favs.filter(x => x !== id); toast('اتشال من المفضلة'); }
  else { S.favs = [id].concat(S.favs); toast('اتضاف للمفضلة'); }
  P.prefsSet({ favs: S.favs });
}
function savePlaylists() { P.prefsSet({ playlists: S.playlists }); }
function playlistById(id) { return S.playlists.filter(p => p.id === id)[0]; }

/* ---------------- بيانات العرض في المتصفح (بدون جهاز) ---------------- */
let demoURLs = {};
function demoTone(freq, secs) {
  const sr = 8000, n = sr * secs, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const ws = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  ws(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); ws(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  ws(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const env = Math.min(1, t * 3) * Math.min(1, (secs - t) * 3);
    const s = (Math.sin(2 * Math.PI * freq * t) * 0.25 + Math.sin(2 * Math.PI * freq * 2 * t) * 0.1) * env;
    v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32767, true);
  }
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}
function demoScan() {
  if (demoURLs.ready) return S.items;
  demoURLs.ready = 1;
  const D = [
    ['الوتر الأول', 'عبدالله الجنيدي', 'وتر', 'Music/وتر', 'audio', 214000, 'mp3', 4120000],
    ['سكون الليل', 'مجموعة هادئة', 'سكون', 'Music/هادئ', 'audio', 187000, 'm4a', 3100000],
    ['نفحة فجر', 'أناشيد', 'فجر', 'Music/أناشيد', 'audio', 246000, 'flac', 21500000],
    ['طريق المدينة', 'عبدالله الجنيدي', 'وتر', 'Music/وتر', 'audio', 198000, 'ogg', 4200000],
    ['مقام الحجاز', 'تسجيلات قديمة', 'مقامات', 'Download', 'audio', 322000, 'wav', 28000000],
    ['دندنة هادئة', 'واتساب', 'صوتيات', 'WhatsApp Audio', 'audio', 42000, 'aac', 680000],
    ['مقدمة الأسبوع', 'عبدالله الجنيدي', 'وتر', 'Music/وتر', 'audio', 168000, 'mp3', 3300000],
    ['نافذة على النيل', 'وثائقي', 'قاهرة', 'Movies', 'video', 1580000, 'mp4', 210000000],
    ['حكاية شارع', 'وثائقي', 'قاهرة', 'Movies', 'video', 2640000, 'mkv', 480000000],
    ['غروب على البحر', 'تصوير شخصي', 'لقطات', 'DCIM/Video', 'video', 96000, 'webm', 42000000]
  ];
  S.items = D.map((d, i) => ({
    id: 'demo' + i, title: d[0], artist: d[1], album: d[2], folder: d[3], kind: d[4],
    dur: d[5], ext: d[6], size: d[7], date: Date.now() - (i + 1) * 86400000 * 3,
    url: d[4] === 'audio' ? demoTone(196 + i * 24, 3) : ''
  }));
  S.items.forEach(it => S.byId.set(it.id, it));
  return S.items;
}
function demoBrowse(path) {
  const base = path || 'المكتبة';
  return {
    path: base,
    dirs: [
      { name: 'Music', path: base + '/Music' },
      { name: 'Download', path: base + '/Download' },
      { name: 'Movies', path: base + '/Movies' }
    ],
    files: S.items.slice(0, 6)
  };
}

/* ---------------- اشتقاقات المكتبة ---------------- */
function allItems() { return S.items; }
function kindItems(kind) { return S.items.filter(i => !kind || i.kind === kind); }
function folderOf(it) { return it.folder || 'بدون مجلد'; }
function folders(kind) {
  const m = new Map();
  kindItems(kind).forEach(i => {
    const f = folderOf(i);
    const cur = m.get(f) || { name: f, path: f, count: 0, dur: 0, last: 0 };
    cur.count++; cur.dur += i.dur || 0; cur.last = Math.max(cur.last, i.date || 0);
    m.set(f, cur);
  });
  return Array.from(m.values()).sort((a, b) => a.name.localeCompare(b.name, 'ar'));
}
function sortItems(list, mode) {
  const c = list.slice();
  const cmp = {
    name: (a, b) => (a.title || '').localeCompare(b.title || '', 'ar'),
    date: (a, b) => (b.date || 0) - (a.date || 0),
    dur: (a, b) => (b.dur || 0) - (a.dur || 0),
    size: (a, b) => (b.size || 0) - (a.size || 0),
    artist: (a, b) => (a.artist || '').localeCompare(b.artist || '', 'ar')
  }[mode] || null;
  return cmp ? c.sort(cmp) : c;
}
function currentList() {
  let list = S.folder ? S.items.filter(i => folderOf(i) === S.folder) : kindItems(S.media);
  return sortItems(list, S.sort);
}
function searchAll(q) {
  const t = q.trim().toLowerCase();
  if (!t) return [];
  return S.items.filter(i =>
    (i.title || '').toLowerCase().indexOf(t) >= 0 ||
    (i.artist || '').toLowerCase().indexOf(t) >= 0 ||
    (i.album || '').toLowerCase().indexOf(t) >= 0 ||
    (i.folder || '').toLowerCase().indexOf(t) >= 0);
}

/* ---------------- عناصر واجهة ---------------- */
function artHTML(it, cls) {
  const cls2 = (cls || '') + (it.kind === 'video' ? ' v' : '');
  const letter = (it.title || 'و').trim().charAt(0);
  return '<div class="art ' + cls2 + '"><span class="mono">' + esc(letter) + '</span></div>';
}
function rowHTML(it) {
  const sel = S.sel.has(it.id);
  const res = resumeOf(it.id);
  const sub = (it.artist ? it.artist : '') + (it.album ? ' • ' + it.album : '') + (res ? ' • كمّل من ' + fmtDur(res) : '');
  return '<div class="item' + (sel ? ' sel' : '') + '" data-act="row" data-id="' + esc(it.id) + '">' +
    (S.selecting ? '<div class="chk">' + (sel ? icon('check') : '') + '</div>' : '') +
    artHTML(it) +
    '<div class="grow"><div class="tt ell">' + esc(it.title) + '</div><div class="st ell">' + esc(sub || it.folder || '') + '</div></div>' +
    '<div class="dur">' + (it.kind === 'video' ? icon('video', 'sm') : fmtDur(it.dur)) + '</div>' +
    (S.selecting ? '' : '<button class="dots" data-act="rowmenu" data-id="' + esc(it.id) + '">' + icon('more') + '</button>') +
    '</div>';
}
function tileHTML(it) {
  return '<div class="tile" data-act="row" data-id="' + esc(it.id) + '">' + artHTML(it) +
    '<div class="tt ell">' + esc(it.title) + '</div><div class="st ell">' + esc(it.artist || folderOf(it)) + '</div></div>';
}
function emptyHTML(title, text, acts) {
  return '<div class="empty"><div class="big">' + icon('music', 'lg') + '</div><b>' + esc(title) + '</b><p>' + esc(text) + '</p>' +
    '<div class="acts">' + acts + '</div></div>';
}

/* ---------------- الرسم ---------------- */
const TITLES = {
  home: ['وتر', 'مشغّل الصوت والفيديو'],
  library: ['المكتبة', 'كل اللي على جهازك'],
  playlists: ['قوائم التشغيل', 'رتّب اللي بتحبه'],
  settings: ['الإعدادات', 'ظبّط وتر على مزاجك'],
  search: ['بحث', 'دوّر في مكتبتك'],
  queue: ['قائمة الانتظار', 'اللي جاي بعد كده'],
  folder: ['المجلدات', 'اتنقّل في ملفاتك']
};
function render() {
  const t = TITLES[S.screen] || TITLES.home;
  el('#hdTitle').textContent = t[0];
  el('#hdSub').textContent = S.screen === 'library' && S.folder ? S.folder : t[1];
  const box = el('#screens');
  let html = '';
  if (S.screen === 'home') html = homeHTML();
  else if (S.screen === 'library') html = libraryHTML();
  else if (S.screen === 'folder') html = folderHTML();
  else if (S.screen === 'playlists') html = playlistsHTML();
  else if (S.screen === 'playlist') html = playlistHTML();
  else if (S.screen === 'search') html = searchHTML();
  else if (S.screen === 'settings') html = settingsHTML();
  else if (S.screen === 'queue') html = queueHTML();
  box.innerHTML = html;
  els('.nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === (S.screen === 'library' ? 'library' : S.tab)));
  renderMini();
  paintProgress();
}

function homeHTML() {
  const items = S.items;
  if (!items.length) {
    return '<div class="view">' + emptyHTML('مكتبتك فاضية',
      'لسه مفيش مقاطع صوت أو فيديو. اضغط تحديث المكتبة، أو اختار مجلد من جهازك ووتر هيلاقي الملفات لوحده.',
      '<button class="btn primary" data-act="rescan">' + icon('refresh', 'sm') + ' حدّث المكتبة</button>' +
      '<button class="btn ghost" data-act="pickfolder">' + icon('folder', 'sm') + ' اختار مجلد</button>') + '</div>';
  }
  const lastId = S.recent[0];
  const last = lastId ? S.byId.get(lastId) : null;
  const res = last ? resumeOf(last.id) : 0;
  let html = '<div class="view">';
  if (last) {
    const pct = res && last.dur ? Math.min(100, Math.round(res / last.dur * 100)) : 0;
    html += '<div class="card resume" data-act="resume">' +
      '<div class="row">' + artHTML(last, '') +
      '<div class="grow"><div class="meta">كمّل من حيث وقفت</div><div class="ttl ell">' + esc(last.title) + '</div>' +
      '<div class="meta ell">' + esc(last.artist || folderOf(last)) + ' • ' + (res ? fmtDur(res) + ' من ' + fmtDur(last.dur) : 'من الأول') + '</div></div>' +
      '<button class="go">' + icon('play', 'sm') + '</button></div>' +
      '<div class="bar"><i style="width:' + (pct || 4) + '%"></i></div></div>';
  }
  const recents = S.recent.map(id => S.byId.get(id)).filter(Boolean).slice(0, 8);
  if (recents.length) {
    html += '<h2>آخر ما شغّلت</h2><div class="hscroll">' + recents.map(tileHTML).join('') + '</div>';
  }
  const fs = folders().slice(0, 6);
  if (fs.length) {
    html += '<h2>المجلدات <button class="more" data-act="gotolib">كل المكتبة</button></h2><div class="hscroll">' +
      fs.map(f => '<button class="chipbtn" data-act="openfolder" data-folder="' + esc(f.name) + '">' +
        icon('folder', 'sm') + ' ' + esc(f.name) + ' <span class="meta">' + num(f.count) + '</span></button>').join('') + '</div>';
  }
  const fresh = sortItems(items, 'date').slice(0, 6);
  html += '<h2>أُضيف حديثاً <button class="more" data-act="gotolib">الكل</button></h2><div class="list">' +
    fresh.map(rowHTML).join('') + '</div>';
  html += '</div>';
  return html;
}

function libraryHTML() {
  const list = currentList();
  let html = '<div class="view">';
  html += '<div class="seg">' +
    '<button class="' + (S.media === 'audio' ? 'on' : '') + '" data-act="mediatab" data-v="audio">صوت</button>' +
    '<button class="' + (S.media === 'video' ? 'on' : '') + '" data-act="mediatab" data-v="video">فيديو</button></div>';
  html += '<div class="toolbar"><div class="ttl ell">' +
    (S.folder ? esc(S.folder) : 'كل الملفات (' + num(kindItems(S.media).length) + ')') + '</div>' +
    '<button data-act="sortmenu">' + icon('sort', 'sm') + ' ترتيب</button>' +
    '<button data-act="viewtoggle">' + icon(S.view === 'rows' ? 'grid' : 'rows', 'sm') + '</button>' +
    '<button data-act="screenmenu">' + icon('more', 'sm') + '</button></div>';
  if (S.folder) {
    html += '<div class="crumbs"><button data-act="folderup">' + icon('back', 'sm') + ' رجوع</button> <span>/</span> <span>' + esc(S.folder) + '</span></div>';
  }
  if (!list.length) {
    html += emptyHTML('مفيش مقاطع هنا',
      S.media === 'video' ? 'مفيش فيديو في المكتبة لحد الآن.' : 'مفيش صوت في المكتبة لحد الآن.',
      '<button class="btn primary" data-act="rescan">' + icon('refresh', 'sm') + ' حدّث المكتبة</button>' +
      '<button class="btn ghost" data-act="browse">' + icon('folder-open', 'sm') + ' تنقّل في الملفات</button>');
  } else if (S.view === 'grid') {
    html += '<div class="hscroll" style="flex-wrap:wrap;margin:0;padding:0;gap:12px">' + list.map(tileHTML).join('') + '</div>';
  } else {
    if (!S.folder) {
      const fs = folders(S.media);
      if (fs.length) {
        html += '<h2>المجلدات</h2><div class="list">' + fs.map(f =>
          '<div class="folder" data-act="openfolder" data-folder="' + esc(f.name) + '">' +
          '<div class="fic">' + icon('folder') + '</div>' +
          '<div class="grow"><div class="tt ell">' + esc(f.name) + '</div><div class="st">' + num(f.count) + ' ملف • ' + fmtDur(f.dur) + '</div></div>' +
          icon('back', 'sm') + '</div>').join('') + '</div>';
      }
      html += '<h2>كل المقاطع</h2>';
    }
    html += '<div class="list">' + list.map(rowHTML).join('') + '</div>';
  }
  html += '</div>';
  return html;
}

function folderHTML() {
  const path = S.crumbs.length ? S.crumbs[S.crumbs.length - 1] : '';
  let html = '<div class="view">';
  html += '<div class="crumbs">' + S.crumbs.map((c, i) =>
    '<button data-act="crumb" data-i="' + i + '">' + esc(c.name || c) + '</button>' + (i < S.crumbs.length - 1 ? '<span>/</span>' : '')).join('') + '</div>';
  const d = P.browse(path);
  const dirs = (d && d.dirs) || [], files = (d && d.files) || [];
  if (!dirs.length && !files.length) {
    html += emptyHTML('المجلد فاضي', 'مفيش ملفات صوت أو فيديو هنا.', '<button class="btn ghost" data-act="folderup">' + icon('back', 'sm') + ' رجوع</button>');
  } else {
    if (dirs.length) html += '<h2>مجلدات</h2><div class="list">' + dirs.map(x =>
      '<div class="folder" data-act="dir" data-path="' + esc(x.path) + '" data-name="' + esc(x.name) + '">' +
      '<div class="fic">' + icon('folder') + '</div><div class="grow"><div class="tt ell">' + esc(x.name) + '</div></div>' + icon('back', 'sm') + '</div>').join('') + '</div>';
    if (files.length) html += '<h2>ملفات</h2><div class="list">' + files.map(rowHTML).join('') + '</div>';
  }
  html += '</div>';
  return html;
}

function playlistsHTML() {
  let html = '<div class="view">';
  if (!S.playlists.length) {
    html += emptyHTML('مفيش قوائم تشغيل', 'اعمل قائمة وسمّيها زي ما تحب، وضيف فيها أي مقطع من المكتبة.', '<button class="btn primary" data-act="newplaylist">' + icon('plus', 'sm') + ' قائمة جديدة</button>');
  } else {
    html += '<div class="list">' + S.playlists.map(p => {
      const n = (p.ids || []).length;
      return '<div class="folder" data-act="openplaylist" data-id="' + esc(p.id) + '">' +
        '<div class="fic">' + icon('playlist') + '</div>' +
        '<div class="grow"><div class="tt ell">' + esc(p.name) + '</div><div class="st">' + num(n) + ' مقطع</div></div>' +
        '<button class="dots" data-act="playlistmenu" data-id="' + esc(p.id) + '">' + icon('more') + '</button></div>';
    }).join('') + '</div>';
    html += '<button class="btn primary block" data-act="newplaylist" style="margin-top:14px">' + icon('plus', 'sm') + ' قائمة جديدة</button>';
  }
  html += '</div>';
  return html;
}

function playlistHTML() {
  const p = playlistById(S.curPlaylist);
  if (!p) return playlistsHTML();
  const items = (p.ids || []).map(id => S.byId.get(id)).filter(Boolean);
  let html = '<div class="view">';
  html += '<div class="card flat"><div class="row"><div class="grow"><b style="font-size:17px">' + esc(p.name) + '</b>' +
    '<div class="meta">' + num(items.length) + ' مقطع • ' + fmtDur(items.reduce((a, i) => a + (i.dur || 0), 0)) + '</div></div>' +
    '<button class="btn primary small" data-act="playlistplay">' + icon('play', 'sm') + ' تشغيل</button></div></div>';
  if (!items.length) html += emptyHTML('القائمة فاضية', 'ضيف مقاطع من المكتبة: اضغط مطوّل على أي مقطع واختار «ضيف لقائمة».', '');
  else html += '<div class="list">' + items.map((it, i) =>
    '<div class="item" data-act="row" data-id="' + esc(it.id) + '">' + artHTML(it) +
    '<div class="grow"><div class="tt ell">' + esc(it.title) + '</div><div class="st ell">' + esc(it.artist || folderOf(it)) + '</div></div>' +
    '<div class="dur">' + fmtDur(it.dur) + '</div>' +
    '<button class="dots" data-act="plitemmenu" data-id="' + esc(it.id) + '" data-i="' + i + '">' + icon('more') + '</button></div>').join('') + '</div>';
  html += '</div>';
  return html;
}

function searchHTML() {
  let html = '<div class="view">';
  html += '<div class="searchbar">' + icon('search', 'sm') +
    '<input id="q" type="search" placeholder="اسم مقطع، فنان، مجلد…" value="' + esc(S.query) + '" autocomplete="off">' +
    (S.query ? '<button class="icobtn" style="color:var(--sub)" data-act="clearq">' + icon('close', 'sm') + '</button>' : '') + '</div>';
  if (!S.query.trim()) {
    html += '<p class="sub" style="margin-top:16px">اكتب حاجة وابحث في كل مكتبتك — صوت وفيديو مع بعض.</p>';
  } else {
    const r = searchAll(S.query);
    html += '<h2>' + num(r.length) + ' نتيجة</h2>';
    if (!r.length) html += emptyHTML('مفيش نتائج', 'جرّب كلمة تانية أو دوّر باسم المجلد.', '');
    else html += '<div class="list">' + r.map(rowHTML).join('') + '</div>';
  }
  html += '</div>';
  return html;
}

function queueHTML() {
  let html = '<div class="view">';
  if (!S.queue.length) {
    html += emptyHTML('الطابور فاضي', 'شغّل أي مقطع، وبعدها هتلاقي اللي بعده هنا.', '');
  } else {
    html += '<div class="card flat row"><div class="grow"><b>' + num(S.queue.length) + ' مقطع</b><div class="meta">' +
      esc(S.queue[0] ? S.queue[0].title : '') + (S.queue.length > 1 ? ' …' : '') + '</div></div>' +
      '<button class="btn small ghost" data-act="queueclear">' + icon('trash', 'sm') + ' فضّي</button></div>';
    html += '<div class="list">' + S.queue.map((it, i) =>
      '<div class="item' + (i === S.qi ? ' sel' : '') + '" data-act="queueplay" data-i="' + i + '">' + artHTML(it) +
      '<div class="grow"><div class="tt ell">' + esc(it.title) + '</div><div class="st ell">' + esc(it.artist || folderOf(it)) + '</div></div>' +
      '<div class="dur">' + fmtDur(it.dur) + '</div>' +
      '<button class="dots" data-act="queuemenu" data-i="' + i + '">' + icon('more') + '</button></div>').join('') + '</div>';
  }
  html += '</div>';
  return html;
}

function settingsHTML() {
  const info = P.info();
  const perm = P.permState();
  const row = (ic, k, sub, right, act, data) =>
    '<button class="set" ' + (act ? 'data-act="' + act + '" ' : '') + (data || '') + '>' +
    '<div class="ic">' + icon(ic, 'sm') + '</div><div class="k">' + esc(k) + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</div>' +
    '<div class="v">' + right + '</div></button>';
  const sw = on => '<div class="sw ' + (on ? 'on' : '') + '"><i></i></div>';
  let html = '<div class="view">';
  html += '<div class="gh setgroup">عام</div><div class="setgroup">';
  html += row('palette', 'المظهر', 'فاتح، داكن، أو زي النظام', S.theme === 'dark' ? 'داكن' : S.theme === 'light' ? 'فاتح' : 'النظام', 'thememenu');
  html += row('list', 'الأرقام', 'أرقام عربية أو هندية', S.digits === 'ar' ? 'عربية ٠١٢' : 'هندية 012', 'digitsmenu');
  html += '</div>';
  html += '<div class="gh setgroup">التشغيل</div><div class="setgroup">';
  html += row('speed', 'السرعة الافتراضية', 'بتتطبق على كل مقطع جديد', num(S.speed) + '×', 'speedmenu');
  html += row('timer', 'مؤقت النوم', S.sleepAt ? 'فاضل ' + num(Math.max(1, Math.round((S.sleepAt - Date.now()) / 60000))) + ' دقيقة' : 'قافل', S.sleepAt ? 'شغّال' : 'قافل', 'sleepmenu');
  html += row('fwd', 'تشغيل المقطع اللي بعده', 'لما يخلص المقطع يكمّل لوحده', sw(S.prefs.autonext !== false), 'toggle', 'data-k="autonext"');
  html += row('repeat', 'تذكّر مكان التوقف', 'يرجعك لنفس اللحظة بعدين', sw(S.prefs.autoresume !== false), 'toggle', 'data-k="autoresume"');
  html += '</div>';
  html += '<div class="gh setgroup">المكتبة</div><div class="setgroup">';
  html += row('refresh', 'تحديث المكتبة', 'يدوّر على الملفات الجديدة', '', 'rescan');
  html += row('folder-open', 'تنقّل في ملفات الجهاز', 'اختار مجلدات بنفسك', '', 'browse');
  html += row('folder', 'اختار مجلد للمكتبة', 'ضيف مجلد من التخزين', '', 'pickfolder');
  html += row('filter', 'إخفاء المقاطع القصيرة', 'أقل من ١٥ ثانية', sw(S.prefs.hideshort === true), 'toggle', 'data-k="hideshort"');
  html += row('sort', 'الترتيب الافتراضي', '', { name: 'الاسم', date: 'التاريخ', dur: 'المدة', size: 'الحجم', artist: 'الفنان' }[S.sort] || 'الاسم', 'sortmenu');
  html += '</div>';
  html += '<div class="gh setgroup">الأذونات</div><div class="setgroup">';
  html += row('shield', 'قراءة الصوت والفيديو', perm.media ? 'مسموح' : 'مرفوض — اضغط للسماح', perm.media ? '✓' : '!', 'perm', 'data-what="media"');
  html += row('info', 'الإشعارات', perm.notif ? 'مسموح' : 'مرفوض', perm.notif ? '✓' : '!', 'perm', 'data-what="notif"');
  html += row('folder', 'الوصول لكل الملفات', perm.allFiles ? 'مسموح' : 'مقفول — يفتح إعدادات النظام', perm.allFiles ? '✓' : '!', 'perm', 'data-what="all"');
  html += '</div>';
  html += '<div class="gh setgroup">حول</div><div class="setgroup">';
  html += row('info', 'الإصدار', info.pkg || 'com.elgonady.watr', num(info.version || '1.0'), 'about');
  html += row('heart', 'من غير حساب، من غير إعلانات', 'كل حاجة مفتوحة', '', 'about');
  html += '</div>';
  html += '<p class="sub" style="text-align:center;margin-top:18px">وتر — من عيلة نور الجنيدي. صُنع بعناية لعبدالله الجنيدي.</p>';
  html += '</div>';
  return html;
}

/* ---------------- المشغل المصغّر ---------------- */
function renderMini() {
  const m = el('#mini');
  if (!S.playing) { m.classList.add('hidden'); m.innerHTML = ''; return; }
  const it = S.playing;
  m.classList.remove('hidden');
  m.innerHTML = '<div class="art ' + (it.kind === 'video' ? 'v' : '') + '"><span class="mono">' + esc((it.title || 'و').charAt(0)) + '</span></div>' +
    '<div class="grow" data-act="openplayer"><div class="tt ell">' + esc(it.title) + '</div><div class="st ell">' + esc(it.artist || folderOf(it)) + '</div></div>' +
    '<button data-act="toggle">' + (S.isPlaying ? icon('pause') : icon('play')) + '</button>' +
    '<button data-act="next">' + icon('next') + '</button>' +
    '<div class="prog"><i id="miniprog" style="width:0%"></i></div>';
  m.dataset.id = it.id;
}
function paintPlayState() {
  const b = el('#mini button[data-act=toggle]');
  if (b) b.innerHTML = S.isPlaying ? icon('pause') : icon('play');
  const pb = el('#p-toggle');
  if (pb) pb.innerHTML = S.isPlaying ? icon('pause') : icon('play');
  const vb = el('#v-toggle');
  if (vb) vb.innerHTML = S.isPlaying ? icon('pause') : icon('play');
  if (S.isPlaying) startViz(); else stopViz();
}
function paintProgress() {
  const mp = el('#miniprog');
  if (mp && S.dur) mp.style.width = Math.min(100, S.pos / S.dur * 100) + '%';
  const sk = el('#p-seek');
  if (sk && document.activeElement !== sk) sk.value = String(Math.min(1000, S.dur ? Math.round(S.pos / S.dur * 1000) : 0));
  const cur = el('#p-cur');
  if (cur) cur.textContent = fmtDur(S.pos);
  const rem = el('#p-rem');
  if (rem) rem.textContent = S.dur ? '-' + fmtDur(Math.max(0, S.dur - S.pos)) : '—';
  const vs = el('#v-seek');
  if (vs && document.activeElement !== vs) vs.value = String(Math.min(1000, S.dur ? Math.round(S.pos / S.dur * 1000) : 0));
  const vc = el('#v-cur'), vr = el('#v-rem');
  if (vc) vc.textContent = fmtDur(S.pos);
  if (vr) vr.textContent = fmtDur(S.dur);
}
function paintSleep() {
  const b = el('#p-sleep');
  if (b) {
    b.classList.toggle('on', !!S.sleepAt);
    b.innerHTML = icon('timer', 'sm') + ' ' + (S.sleepAt ? num(Math.max(1, Math.round((S.sleepAt - Date.now()) / 60000))) + ' د' : 'مؤقت');
  }
  if (S.sleepAt && Date.now() > S.sleepAt) {
    S.sleepAt = 0;
    Engine.pause();
    toast('مؤقت النوم: وقفنا التشغيل');
  }
}
setInterval(() => {
  if (!S.playing) return;
  Engine.state();
  paintProgress();
  if (S.sleepAt) paintSleep();
}, 500);
setInterval(() => { if (S.sleepAt) paintSleep(); }, 15000);

/* ---------------- مؤثر الحركة (فجوة بسيطة) ---------------- */
const Viz = (function () {
  let raf = 0, cv = null, ctx = null, t0 = 0;
  function draw() {
    if (!cv || !ctx) return;
    const w = cv.width, h = cv.height, n = 42, bw = w / n;
    ctx.clearRect(0, 0, w, h);
    const dark = document.body.classList.contains('dark');
    for (let i = 0; i < n; i++) {
      const p = i / n;
      const ph = t0 / 260 + i * 0.7;
      let v = (Math.sin(ph) * 0.5 + 0.5) * (Math.sin(ph * 0.37 + i) * 0.35 + 0.65);
      v = Math.pow(v, 1.4) * 0.92 + 0.06;
      const bh = Math.max(3, v * h);
      ctx.fillStyle = dark ? 'rgba(232,217,168,.85)' : 'rgba(79,111,58,.85)';
      const x = i * bw + bw * 0.22, bwid = bw * 0.56;
      const y = h - bh;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x, y, bwid, bh, bwid / 2); else ctx.rect(x, y, bwid, bh);
      ctx.fill();
    }
    t0 += 16;
    raf = requestAnimationFrame(draw);
  }
  return {
    start(canvas) {
      cv = canvas; if (!cv) return;
      cv.width = cv.clientWidth * 2; cv.height = cv.clientHeight * 2;
      ctx = cv.getContext('2d');
      if (!raf) draw();
    },
    stop() { if (raf) cancelAnimationFrame(raf); raf = 0; if (ctx && cv) ctx.clearRect(0, 0, cv.width, cv.height); }
  };
})();
function startViz() { if (el('#viz')) Viz.start(el('#viz')); }
function stopViz() { Viz.stop(); }

/* ---------------- شاشة التشغيل ---------------- */
function openPlayer() {
  if (!S.playing) { toast('شغّل مقطع الأول'); return; }
  const it = S.playing;
  const layer = el('#layers');
  layer.innerHTML = '<div class="player" id="player">' +
    '<div class="top">' +
    '<button class="icobtn" style="color:var(--txt)" data-act="closplayer">' + icon('down') + '</button>' +
    '<div class="tt">قيد التشغيل</div>' +
    '<button class="icobtn" style="color:var(--txt)" data-act="playermenu">' + icon('more') + '</button></div>' +
    '<div class="artwrap"><div class="coverbox">' + artHTML(it, 'cover') + '<canvas id="viz"></canvas></div></div>' +
    '<div class="info"><div class="ttl ell">' + esc(it.title) + '</div><div class="ar ell">' +
    esc((it.artist || '') + (it.album ? ' — ' + it.album : '')) + '</div></div>' +
    '<div class="seekrow"><span id="p-cur">' + fmtDur(S.pos) + '</span>' +
    '<input id="p-seek" type="range" min="0" max="1000" value="0">' +
    '<span id="p-rem">' + (S.dur ? '-' + fmtDur(S.dur - S.pos) : '—') + '</span></div>' +
    '<div class="ctrl">' +
    '<button data-act="shuffle" class="' + (S.shuffle ? 'on' : '') + '">' + icon('shuffle', 'sm') + '</button>' +
    '<button data-act="prev">' + icon('prev') + '</button>' +
    '<button data-act="back10">' + icon('back10') + '</button>' +
    '<button class="play" id="p-toggle" data-act="toggle">' + (S.isPlaying ? icon('pause') : icon('play')) + '</button>' +
    '<button data-act="fwd10">' + icon('fwd') + '</button>' +
    '<button data-act="next">' + icon('next') + '</button>' +
    '<button data-act="repeat" class="' + (S.repeat ? 'on' : '') + '">' + icon('repeat', 'sm') + '</button>' +
    '</div>' +
    '<div class="chips">' +
    '<button data-act="speedmenu">' + icon('speed', 'sm') + ' ' + num(S.speed) + '×</button>' +
    '<button id="p-sleep" data-act="sleepmenu" class="' + (S.sleepAt ? 'on' : '') + '">' + icon('timer', 'sm') + ' ' + (S.sleepAt ? num(Math.max(1, Math.round((S.sleepAt - Date.now()) / 60000))) + ' د' : 'مؤقت') + '</button>' +
    '<button data-act="fav" class="' + (isFav(it.id) ? 'on' : '') + '">' + icon('heart', 'sm') + ' مفضلة</button>' +
    '<button data-act="queuesheet">' + icon('queue', 'sm') + ' الطابور</button>' +
    '</div></div>';
  paintPlayState();
  if (S.isPlaying) startViz();
}
function closePlayer() { el('#layers').innerHTML = ''; stopViz(); }

/* ---------------- مشغل الفيديو ---------------- */
function openVideo(it) {
  S.video = it;
  S.playing = it;
  S.pos = resumeOf(it.id);
  const layer = el('#layers');
  layer.innerHTML = '<div class="vplayer" id="vplayer">' +
    '<div class="stage" id="stage">' +
    '<video id="vid" playsinline webkit-playsinline preload="metadata" src="' + esc(it.url || '') + '"></video>' +
    '<div class="vtop"><button class="icobtn w" data-act="closevideo">' + icon('back') + '</button>' +
    '<div class="tt ell">' + esc(it.title) + '</div>' +
    '<button class="icobtn w" data-act="vrotate">' + icon('rotate') + '</button></div>' +
    '<div class="hint" id="vhint"></div><div class="gauge" id="vgauge"><i></i></div>' +
    '<div class="vbottom"><div class="vrow">' +
    '<button id="v-toggle" data-act="vtoggle">' + icon('play') + '</button>' +
    '<span id="v-cur">0:00</span>' +
    '<input id="v-seek" type="range" min="0" max="1000" value="0" style="flex:1">' +
    '<span id="v-rem">0:00</span>' +
    '<button data-act="vfull">' + icon('full', 'sm') + '</button>' +
    '<button data-act="vspeed">' + num(S.speed) + '×</button>' +
    '</div></div></div></div>';
  const v = el('#vid');
  if (v) {
    v.playbackRate = S.speed;
    v.addEventListener('loadedmetadata', () => {
      S.dur = (v.duration || 0) * 1000;
      if (S.pos > 3000) v.currentTime = S.pos / 1000;
      paintProgress();
    });
    v.addEventListener('timeupdate', () => { S.pos = v.currentTime * 1000; paintProgress(); saveResume(it.id, S.pos); });
    v.addEventListener('play', () => { S.isPlaying = true; paintPlayState(); });
    v.addEventListener('pause', () => { S.isPlaying = false; paintPlayState(); });
    v.addEventListener('ended', () => { S.isPlaying = false; paintPlayState(); });
    v.play().catch(() => { });
  }
  bindVideoGestures();
  addRecent(it.id);
}
function closeVideo() {
  const v = el('#vid');
  if (v) { saveResume(S.video.id, v.currentTime * 1000); v.pause(); }
  S.video = null;
  el('#layers').innerHTML = '';
  if (document.fullscreenElement) document.exitFullscreen().catch(() => { });
  try { if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); } catch (e) { }
}
function bindVideoGestures() {
  const stage = el('#stage'), v = el('#vid'), hint = el('#vhint'), gauge = el('#vgauge');
  if (!stage || !v) return;
  let sx = 0, sy = 0, startPos = 0, mode = '', startVol = 1, startBright = 1, moved = false, lastTap = 0;
  stage.addEventListener('pointerdown', e => {
    sx = e.clientX; sy = e.clientY; moved = false; mode = '';
    startPos = v.currentTime; startVol = v.volume; startBright = Number(v.dataset.bright || 1);
    stage.setPointerCapture(e.pointerId);
  });
  stage.addEventListener('pointermove', e => {
    if (!stage.hasPointerCapture || !stage.hasPointerCapture(e.pointerId)) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (!mode) {
      if (Math.abs(dx) > 12 || Math.abs(dy) > 12) {
        moved = true;
        if (Math.abs(dx) > Math.abs(dy)) mode = 'seek';
        else mode = (e.clientX < window.innerWidth / 2) ? 'bright' : 'vol';
        if (mode !== 'seek') { gauge.style.height = '110px'; gauge.style.opacity = 1; }
      }
    }
    if (mode === 'seek') {
      const delta = dx / window.innerWidth * Math.min(120000, (v.duration || 600) * 1000);
      const np = Math.max(0, Math.min((v.duration || 0), (startPos * 1000 + delta) / 1000));
      hint.textContent = fmtDur(np * 1000) + ' / ' + fmtDur((v.duration || 0) * 1000);
      hint.classList.add('on');
      v.currentTime = np;
    } else if (mode === 'vol') {
      const nv = Math.max(0, Math.min(1, startVol - dy / 300));
      v.volume = nv;
      hint.textContent = 'الصوت ' + num(Math.round(nv * 100)) + '%';
      hint.classList.add('on');
    } else if (mode === 'bright') {
      const nb = Math.max(0.15, Math.min(1, startBright - dy / 300));
      v.dataset.bright = nb;
      v.style.filter = 'brightness(' + nb + ')';
      hint.textContent = 'السطوع ' + num(Math.round(nb * 100)) + '%';
      hint.classList.add('on');
    }
  });
  stage.addEventListener('pointerup', e => {
    if (mode) { hint.classList.remove('on'); gauge.style.opacity = 0; }
    if (!moved) {
      const now = Date.now();
      if (now - lastTap < 300) {
        const r = stage.getBoundingClientRect();
        const right = (e.clientX - r.left) > r.width / 2;
        v.currentTime = Math.max(0, Math.min(v.duration || 0, v.currentTime + (right ? 10 : -10)));
        hint.textContent = right ? '+١٠ ثواني' : '−١٠ ثواني';
        hint.classList.add('on');
        setTimeout(() => hint.classList.remove('on'), 700);
        lastTap = 0;
      } else {
        lastTap = now;
        setTimeout(() => {
          if (lastTap === now) {
            const p = el('#vplayer');
            if (p) p.classList.toggle('clean');
            lastTap = 0;
          }
        }, 300);
      }
    }
    mode = '';
  });
  el('#v-seek').addEventListener('input', ev => {
    const p = Number(ev.target.value) / 1000;
    v.currentTime = p * (v.duration || 0);
  });
}

/* ---------------- الشيتات والقوائم ---------------- */
function sheet(title, rowsHTML) {
  const l = el('#layers');
  const cur = l.querySelector('.sheet');
  if (cur) cur.remove();
  l.insertAdjacentHTML('beforeend',
    '<div class="sheet" data-act="closesheet"><div class="veil"></div><div class="body" data-stop="1">' +
    '<div class="grab"></div>' + (title ? '<h3>' + esc(title) + '</h3>' : '') + rowsHTML + '</div></div>');
}
function closeSheet() { const s = el('.sheet'); if (s) s.remove(); }
function opt(k, act, data, right, cls) {
  return '<button class="opt ' + (cls || '') + '" data-act="' + act + '" ' + (data || '') + '>' +
    '<span class="k">' + esc(k) + '</span>' + (right ? '<span class="v">' + right + '</span>' : '') + '</button>';
}
function dialog(title, text, input, okLabel, onOk) {
  const l = el('#layers');
  l.insertAdjacentHTML('beforeend', '<div class="dlg" id="dlg"><div class="veil" data-act="closedlg"></div><div class="box">' +
    '<h3>' + esc(title) + '</h3><p>' + esc(text) + '</p>' +
    (input ? '<input type="text" id="dlgInput" value="' + esc(input.value || '') + '" placeholder="' + esc(input.ph || '') + '">' : '') +
    '<div class="acts"><button class="btn ghost" data-act="closedlg">إلغاء</button>' +
    '<button class="btn primary" id="dlgOk">' + esc(okLabel || 'موافق') + '</button></div></div></div>');
  const ok = el('#dlgOk');
  if (ok) ok.onclick = () => {
    const v = input ? (el('#dlgInput') ? el('#dlgInput').value.trim() : '') : '';
    const d = el('#dlg'); if (d) d.remove();
    onOk(v);
  };
  if (input && el('#dlgInput')) { el('#dlgInput').focus(); el('#dlgInput').select(); }
}
function closeDlg() { const d = el('#dlg'); if (d) d.remove(); }

const SORTS = [['name', 'الاسم'], ['date', 'التاريخ'], ['dur', 'المدة'], ['size', 'الحجم'], ['artist', 'الفنان']];
function sortMenu() {
  sheet('ترتيب المكتبة', SORTS.map(s => opt(s[1], 'setsort', 'data-v="' + s[0] + '"', S.sort === s[0] ? icon('check', 'sm') : '')).join(''));
}
function speedMenu() {
  sheet('سرعة التشغيل', [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map(v =>
    opt(num(v) + '×', 'setspeed', 'data-v="' + v + '"', S.speed === v ? icon('check', 'sm') : '')).join(''));
}
function sleepMenu() {
  const opts = [[5, '٥ دقايق'], [10, '١٠ دقايق'], [15, '١٥ دقيقة'], [30, '٣٠ دقيقة'], [45, '٤٥ دقيقة'], [60, 'ساعة'], [0, 'قافل']];
  sheet('مؤقت النوم', opts.map(o => opt(o[1], 'setsleep', 'data-v="' + o[0] + '"', (o[0] === 0 && !S.sleepAt) ? icon('check', 'sm') : '')).join('') +
    '<div class="sep"></div>' + opt('نهاية المقطع الحالي', 'setsleep', 'data-v="-1"', ''));
}
function themeMenu() {
  sheet('المظهر', [['auto', 'زي النظام'], ['light', 'فاتح'], ['dark', 'داكن']].map(o =>
    opt(o[1], 'settheme', 'data-v="' + o[0] + '"', S.theme === o[0] ? icon('check', 'sm') : '')).join(''));
}
function digitsMenu() {
  sheet('الأرقام', [['ar', 'عربية ٠١٢٣'], ['en', 'هندية 0123']].map(o =>
    opt(o[1], 'setdigits', 'data-v="' + o[0] + '"', S.digits === o[0] ? icon('check', 'sm') : '')).join(''));
}
function rowMenu(id) {
  const it = S.byId.get(id);
  if (!it) return;
  const res = resumeOf(id);
  sheet(it.title,
    opt('شغّل الآن', 'rowplay', 'data-id="' + esc(id) + '"', icon('play', 'sm')) +
    (res ? opt('ابدأ من الأول', 'rowrestart', 'data-id="' + esc(id) + '"', fmtDur(res)) : '') +
    opt(isFav(id) ? 'شيل من المفضلة' : 'ضيف للمفضلة', 'rowfav', 'data-id="' + esc(id) + '"', icon('heart', 'sm')) +
    opt('ضيف لقائمة تشغيل', 'rowadd', 'data-id="' + esc(id) + '"', icon('playlist', 'sm')) +
    opt('ضيف للطابور', 'rowqueue', 'data-id="' + esc(id) + '"', icon('queue', 'sm')) +
    opt('حدّد مقاطع تانية', 'rowselect', 'data-id="' + esc(id) + '"', icon('check', 'sm')) +
    '<div class="sep"></div>' +
    opt('معلومات الملف', 'rowinfo', 'data-id="' + esc(id) + '"', icon('info', 'sm')));
}
function screenMenu() {
  if (S.screen === 'library' || S.screen === 'folder') {
    sheet('المكتبة',
      opt('تحديث المكتبة', 'rescan', '', icon('refresh', 'sm')) +
      opt('ترتيب', 'sortmenu', '', icon('sort', 'sm')) +
      opt(S.view === 'rows' ? 'عرض كشبكة' : 'عرض كقائمة', 'viewtoggle', '', icon('grid', 'sm')) +
      opt('تنقّل في ملفات الجهاز', 'browse', '', icon('folder-open', 'sm')) +
      opt('حدّد الكل', 'selectall', '', icon('check', 'sm')));
  } else if (S.screen === 'playlists') {
    sheet('قوائم التشغيل', opt('قائمة جديدة', 'newplaylist', '', icon('plus', 'sm')));
  } else if (S.screen === 'queue') {
    sheet('الطابور', opt('فضّي الطابور', 'queueclear', '', icon('trash', 'sm'), 'danger'));
  } else {
    sheet('وتر',
      opt('تحديث المكتبة', 'rescan', '', icon('refresh', 'sm')) +
      opt('بحث', 'search', '', icon('search', 'sm')) +
      opt('الطابور', 'queue', '', icon('queue', 'sm')) +
      opt('مؤقت النوم', 'sleepmenu', '', icon('timer', 'sm')) +
      opt('الإعدادات', 'gotosettings', '', icon('set', 'sm')));
  }
}
function playerMenu() {
  const it = S.playing;
  if (!it) return;
  sheet(it.title,
    opt('ضيف لقائمة تشغيل', 'rowadd', 'data-id="' + esc(it.id) + '"', icon('playlist', 'sm')) +
    opt('الطابور', 'queuesheet', '', icon('queue', 'sm')) +
    opt('سرعة التشغيل', 'speedmenu', '', num(S.speed) + '×') +
    opt('مؤقت النوم', 'sleepmenu', '', icon('timer', 'sm')) +
    opt('معلومات الملف', 'rowinfo', 'data-id="' + esc(it.id) + '"', icon('info', 'sm')) +
    '<div class="sep"></div>' + opt('اقفل المشغل', 'closplayer', '', icon('down', 'sm')));
}
function addToPlaylistMenu(id) {
  let rows = S.playlists.map(p => opt(p.name, 'addto', 'data-p="' + esc(p.id) + '" data-id="' + esc(id) + '"', num((p.ids || []).length) + ' مقطع')).join('');
  rows += '<div class="sep"></div>' + opt('قائمة جديدة…', 'newplaylistfor', 'data-id="' + esc(id) + '"', icon('plus', 'sm'));
  sheet('ضيف لقائمة تشغيل', rows || opt('قائمة جديدة…', 'newplaylistfor', 'data-id="' + esc(id) + '"'));
}
function infoSheet(id) {
  const it = S.byId.get(id);
  if (!it) return;
  const rows = [
    ['الاسم', it.title], ['الفنان', it.artist || '—'], ['الألبوم', it.album || '—'],
    ['المجلد', folderOf(it)], ['المسار', it.path || it.folder || '—'],
    ['النوع', (it.ext || '').toUpperCase() || it.kind], ['المدة', fmtDur(it.dur)],
    ['الحجم', fmtSize(it.size)], ['أُضيف', fmtDate(it.date)]
  ].map(r => '<div class="row between" style="padding:9px 4px;border-bottom:1px solid var(--stroke)">' +
    '<span class="meta">' + esc(r[0]) + '</span><span class="ell" style="max-width:62%;text-align:end">' + esc(r[1]) + '</span></div>').join('');
  sheet('معلومات الملف', rows + '<div class="sep"></div>' +
    opt('شغّل الآن', 'rowplay', 'data-id="' + esc(id) + '"', icon('play', 'sm')));
}
function queueSheet() {
  sheet('الطابور (' + num(S.queue.length) + ')',
    S.queue.slice(0, 40).map((it, i) => opt(it.title, 'queueplay', 'data-i="' + i + '"', i === S.qi ? '▶' : fmtDur(it.dur))).join('') +
    '<div class="sep"></div>' + opt('افتح شاشة الطابور', 'queue', '', icon('queue', 'sm')));
}

/* ---------------- تحديد متعدد ---------------- */
function renderSelBar() {
  const old = el('#selbar');
  if (old) old.remove();
  if (!S.selecting) return;
  document.body.insertAdjacentHTML('beforeend', '<div class="selbar" id="selbar">' +
    '<div class="n">' + num(S.sel.size) + ' محدد</div>' +
    '<button data-act="selplay">' + icon('play', 'sm') + 'تشغيل</button>' +
    '<button data-act="seladd">' + icon('playlist', 'sm') + 'قائمة</button>' +
    '<button data-act="selqueue">' + icon('queue', 'sm') + 'طابور</button>' +
    '<button data-act="selclear">' + icon('close', 'sm') + 'إلغاء</button></div>');
}

/* ---------------- معالجة الأوامر ---------------- */
function go(tab) {
  S.tab = tab;
  S.screen = tab === 'library' ? 'library' : tab;
  if (tab !== 'library') S.folder = null;
  if (tab === 'search') S.screen = 'search';
  render();
  el('#screens').scrollTop = 0;
}
function togglePlay() {
  if (!S.playing) { const l = kindItems('audio'); if (l.length) playList(l, 0); return; }
  if (S.isPlaying) { Engine.pause(); S.isPlaying = false; }
  else { Engine.play(); S.isPlaying = true; }
  paintPlayState();
}
function selectRow(id) {
  const it = S.byId.get(id);
  if (!it) return;
  if (S.selecting) {
    if (S.sel.has(id)) S.sel.delete(id); else S.sel.add(id);
    if (!S.sel.size) S.selecting = false;
    render(); renderSelBar();
    return;
  }
  if (it.kind === 'video') { playList([it], 0); return; }
  const list = currentList().filter(x => x.kind === 'audio');
  const i = list.findIndex(x => x.id === id);
  playList(list.length ? list : [it], Math.max(0, i));
  openPlayer();
}

document.addEventListener('click', ev => {
  const t = ev.target.closest('[data-act]');
  if (!t) return;
  if (t.dataset.stop) return;
  const a = t.dataset.act, d = t.dataset;
  if (t.classList.contains('sheet') && ev.target.closest('.body')) return;
  switch (a) {
    case 'drawer': openDrawer(); break;
    case 'closesheet': closeSheet(); break;
    case 'closedlg': closeDlg(); break;
    case 'search': go('search'); setTimeout(() => { const q = el('#q'); if (q) q.focus(); }, 60); break;
    case 'clearq': S.query = ''; render(); setTimeout(() => { const q = el('#q'); if (q) q.focus(); }, 30); break;
    case 'screenmenu': screenMenu(); break;
    case 'gotolib': go('library'); break;
    case 'gotosettings': go('settings'); break;
    case 'mediatab': S.media = d.v; S.folder = null; P.prefsSet({ mediaTab: d.v }); render(); break;
    case 'viewtoggle': S.view = S.view === 'rows' ? 'grid' : 'rows'; P.prefsSet({ view: S.view }); render(); break;
    case 'sortmenu': sortMenu(); break;
    case 'setsort': S.sort = d.v; P.prefsSet({ sort: d.v }); closeSheet(); render(); toast('الترتيب: ' + ({ name: 'الاسم', date: 'التاريخ', dur: 'المدة', size: 'الحجم', artist: 'الفنان' }[d.v])); break;
    case 'openfolder': S.folder = d.folder; S.screen = 'library'; render(); el('#screens').scrollTop = 0; break;
    case 'folderup': S.folder = null; render(); break;
    case 'row': selectRow(d.id); break;
    case 'rowmenu': ev.stopPropagation(); rowMenu(d.id); break;
    case 'resume': {
      const last = S.byId.get(S.recent[0]);
      if (!last) break;
      const list = kindItems(last.kind);
      const i = list.findIndex(x => x.id === last.id);
      playList(list, Math.max(0, i));
      if (last.kind === 'audio') openPlayer();
      break;
    }
    case 'toggle': togglePlay(); break;
    case 'next': next(); break;
    case 'prev': prev(); break;
    case 'back10': Engine.seek(Math.max(0, S.pos - 10000)); break;
    case 'fwd10': Engine.seek(Math.min(S.dur || S.pos + 10000, S.pos + 10000)); break;
    case 'shuffle': S.shuffle = !S.shuffle; openPlayer(); toast(S.shuffle ? 'عشوائي شغّال' : 'عشوائي مقفول'); break;
    case 'repeat': S.repeat = (S.repeat + 1) % 3; openPlayer(); toast(['تكرار مقفول', 'تكرار المقطع', 'تكرار الكل'][S.repeat]); break;
    case 'fav': if (S.playing) { toggleFav(S.playing.id); openPlayer(); } break;
    case 'closplayer': closePlayer(); break;
    case 'playermenu': playerMenu(); break;
    case 'speedmenu': speedMenu(); break;
    case 'setspeed': S.speed = Number(d.v); P.prefsSet({ speed: S.speed }); Engine.speed(S.speed); closeSheet(); if (el('#player')) openPlayer(); else render(); toast('السرعة ' + num(S.speed) + '×'); break;
    case 'sleepmenu': sleepMenu(); break;
    case 'setsleep': {
      const v = Number(d.v);
      if (v === -1) { Engine.sleep(Math.max(1, Math.round((S.dur - S.pos) / 60000))); toast('هنقفل بعد نهاية المقطع'); }
      else { Engine.sleep(v); toast(v ? 'هنقفل بعد ' + num(v) + ' دقيقة' : 'المؤقت اتقفل'); }
      closeSheet(); paintSleep(); break;
    }
    case 'queuesheet': queueSheet(); break;
    case 'queue': closeSheet(); closePlayer(); S.tab = 'home'; S.screen = 'queue'; render(); break;
    case 'queueclear': S.queue = S.playing ? [S.playing] : []; S.qi = S.playing ? 0 : -1; closeSheet(); render(); toast('الطابور اتفضّى'); break;
    case 'queueplay': playAt(Number(d.i)); closeSheet(); render(); break;
    case 'queuemenu': {
      const i = Number(d.i);
      sheet(S.queue[i] ? S.queue[i].title : '', opt('شغّل الآن', 'queueplay', 'data-i="' + i + '"') +
        opt('شيل من الطابور', 'queuedel', 'data-i="' + i + '"', '', 'danger') +
        opt('حرّك لأعلى', 'queuemv', 'data-i="' + i + '" data-d="-1"') +
        opt('حرّك لأسفل', 'queuemv', 'data-i="' + i + '" data-d="1"'));
      break;
    }
    case 'queuedel': {
      const i = Number(d.i); S.queue.splice(i, 1); if (S.qi >= i) S.qi = Math.max(0, S.qi - 1);
      closeSheet(); render(); break;
    }
    case 'queuemv': {
      const i = Number(d.i), j = i + Number(d.d);
      if (j >= 0 && j < S.queue.length) { const x = S.queue[i]; S.queue[i] = S.queue[j]; S.queue[j] = x; if (S.qi === i) S.qi = j; else if (S.qi === j) S.qi = i; }
      closeSheet(); render(); break;
    }
    case 'rowplay': { const it = S.byId.get(d.id); if (it) { closeSheet(); closePlayer(); const list = kindItems(it.kind); playList(list.length ? list : [it], Math.max(0, list.findIndex(x => x.id === it.id))); if (it.kind === 'audio') openPlayer(); } break; }
    case 'rowrestart': saveResume(d.id, 0); closeSheet(); toast('هنبدأ من الأول'); break;
    case 'rowfav': toggleFav(d.id); closeSheet(); if (el('#player')) openPlayer(); else render(); break;
    case 'rowadd': closeSheet(); addToPlaylistMenu(d.id); break;
    case 'rowqueue': { const it = S.byId.get(d.id); if (it) { S.queue.push(it); toast('اتضاف للطابور'); } closeSheet(); break; }
    case 'rowselect': S.selecting = true; S.sel = new Set([d.id]); closeSheet(); render(); renderSelBar(); break;
    case 'rowinfo': closeSheet(); infoSheet(d.id); break;
    case 'selectall': { const l = currentList(); S.selecting = true; S.sel = new Set(l.map(x => x.id)); closeSheet(); render(); renderSelBar(); break; }
    case 'selplay': { const l = currentList().filter(x => S.sel.has(x.id)); S.selecting = false; S.sel = new Set(); render(); renderSelBar(); if (l.length) { playList(l, 0); if (l[0].kind === 'audio') openPlayer(); } break; }
    case 'seladd': { const ids = Array.from(S.sel); S.selecting = false; render(); renderSelBar(); addToPlaylistMenu(ids[0]); break; }
    case 'selqueue': { const l = currentList().filter(x => S.sel.has(x.id)); l.forEach(x => S.queue.push(x)); S.selecting = false; S.sel = new Set(); render(); renderSelBar(); toast('اتضافوا للطابور: ' + num(l.length)); break; }
    case 'selclear': S.selecting = false; S.sel = new Set(); render(); renderSelBar(); break;
    case 'newplaylist': dialog('قائمة جديدة', 'سمّي القائمة زي ما تحب.', { ph: 'مثلاً: قرآن الفجر' }, 'أنشئ', v => {
      if (!v) { toast('اكتب اسم للقائمة'); return; }
      S.playlists.push({ id: 'pl' + Date.now(), name: v, ids: [] });
      savePlaylists(); render(); toast('اتعملت: ' + v);
    }); break;
    case 'newplaylistfor': {
      closeSheet();
      dialog('قائمة جديدة', 'هتتعمل وتتضاف لها المقطعة.', { ph: 'اسم القائمة' }, 'أنشئ', v => {
        if (!v) return;
        const p = { id: 'pl' + Date.now(), name: v, ids: [d.id] };
        S.playlists.push(p); savePlaylists(); render(); toast('اتضافت في: ' + v);
      });
      break;
    }
    case 'openplaylist': S.curPlaylist = d.id; S.screen = 'playlist'; render(); el('#screens').scrollTop = 0; break;
    case 'playlistplay': { const p = playlistById(S.curPlaylist); if (p) { const l = (p.ids || []).map(x => S.byId.get(x)).filter(Boolean); playList(l, 0); if (l[0] && l[0].kind === 'audio') openPlayer(); } break; }
    case 'playlistmenu': {
      const p = playlistById(d.id);
      sheet(p.name, opt('شغّل القائمة', 'plplay', 'data-p="' + esc(d.id) + '"', icon('play', 'sm')) +
        opt('غيّر الاسم', 'plrename', 'data-p="' + esc(d.id) + '"') +
        opt('امسح القائمة', 'pldelete', 'data-p="' + esc(d.id) + '"', '', 'danger'));
      break;
    }
    case 'plplay': { const p = playlistById(d.p); if (p) { const l = (p.ids || []).map(x => S.byId.get(x)).filter(Boolean); closeSheet(); playList(l, 0); if (l[0] && l[0].kind === 'audio') openPlayer(); } break; }
    case 'plrename': {
      const p = playlistById(d.p); closeSheet();
      dialog('تغيير الاسم', '', { value: p ? p.name : '', ph: 'اسم القائمة' }, 'احفظ', v => {
        if (!v || !p) return; p.name = v; savePlaylists(); render(); toast('الاسم اتغيّر');
      });
      break;
    }
    case 'pldelete': {
      const p = playlistById(d.p);
      dialog('مسح القائمة', 'هتتمسح «' + (p ? p.name : '') + '» نهائي. الملفات نفسها مش هتتمسح.', null, 'امسح', () => {
        S.playlists = S.playlists.filter(x => x.id !== d.p); savePlaylists();
        if (S.screen === 'playlist') S.screen = 'playlists';
        render(); toast('اتمسحت');
      });
      break;
    }
    case 'addto': {
      const p = playlistById(d.p);
      if (p) { if ((p.ids || []).indexOf(d.id) < 0) { p.ids = (p.ids || []).concat([d.id]); savePlaylists(); toast('اتضاف في: ' + p.name); } else toast('موجود في القائمة أصلاً'); }
      closeSheet(); if (el('#player')) openPlayer(); else render();
      break;
    }
    case 'plitemmenu': {
      const p = playlistById(S.curPlaylist), i = Number(d.i);
      sheet(S.byId.get(d.id) ? S.byId.get(d.id).title : '', opt('شغّل', 'plplayitem', 'data-i="' + i + '"') +
        opt('حرّك لأعلى', 'plmv', 'data-i="' + i + '" data-d="-1"') +
        opt('حرّك لأسفل', 'plmv', 'data-i="' + i + '" data-d="1"') +
        opt('شيل من القائمة', 'pldel', 'data-i="' + i + '"', '', 'danger'));
      break;
    }
    case 'plplayitem': { const p = playlistById(S.curPlaylist); if (p) { const l = (p.ids || []).map(x => S.byId.get(x)).filter(Boolean); closeSheet(); playList(l, Number(d.i)); if (l[0] && l[0].kind === 'audio') openPlayer(); } break; }
    case 'plmv': {
      const p = playlistById(S.curPlaylist), i = Number(d.i), j = i + Number(d.d);
      if (p && j >= 0 && j < p.ids.length) { const x = p.ids[i]; p.ids[i] = p.ids[j]; p.ids[j] = x; savePlaylists(); }
      closeSheet(); render(); break;
    }
    case 'pldel': { const p = playlistById(S.curPlaylist); if (p) { p.ids.splice(Number(d.i), 1); savePlaylists(); } closeSheet(); render(); break; }
    case 'thememenu': themeMenu(); break;
    case 'settheme': S.theme = d.v; P.prefsSet({ theme: d.v }); applyTheme(); closeSheet(); render(); break;
    case 'digitsmenu': digitsMenu(); break;
    case 'setdigits': S.digits = d.v; P.prefsSet({ digits: d.v }); closeSheet(); render(); break;
    case 'toggle': {
      const k = d.k;
      S.prefs[k] = !(S.prefs[k] !== false ? true : false);
      if (k === 'autonext' || k === 'autoresume') { /* قيم منطقية */ }
      P.prefsSet({ [k]: S.prefs[k] });
      render(); toast(S.prefs[k] ? 'شغّال' : 'قافل');
      break;
    }
    case 'perm': {
      if (d.what === 'media') P.openSystemSettings('media');
      else if (d.what === 'notif') P.openSystemSettings('notif');
      else P.openSystemSettings('all');
      break;
    }
    case 'rescan': rescan(); break;
    case 'pickfolder': P.pickFolder(); break;
    case 'browse': S.crumbs = [{ name: 'التخزين', path: '' }]; S.screen = 'folder'; render(); break;
    case 'dir': S.crumbs = S.crumbs.concat([{ name: d.name, path: d.path }]); render(); el('#screens').scrollTop = 0; break;
    case 'crumb': S.crumbs = S.crumbs.slice(0, Number(d.i) + 1); render(); break;
    case 'about': infoSheet(S.playing ? S.playing.id : (S.items[0] ? S.items[0].id : '')); break;
    case 'closevideo': closeVideo(); break;
    case 'vtoggle': { const v = el('#vid'); if (!v) break; if (v.paused) { v.play(); } else v.pause(); paintPlayState(); break; }
    case 'vfull': {
      const p = el('#vplayer');
      try {
        if (!document.fullscreenElement) { p.requestFullscreen && p.requestFullscreen(); if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => { }); }
        else { document.exitFullscreen(); if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); }
      } catch (e) { }
      break;
    }
    case 'vrotate': {
      try { if (screen.orientation && screen.orientation.lock) screen.orientation.lock(screen.orientation.type.indexOf('landscape') >= 0 ? 'portrait' : 'landscape').catch(() => { }); else if (IS_NATIVE) WatrNative.rotate(); } catch (e) { }
      break;
    }
    case 'vspeed': speedMenu(); break;
  }
});
document.addEventListener('pointerdown', ev => {
  const r = ev.target.closest('[data-act=row]');
  if (!r) return;
  r._lp = setTimeout(() => { haptic(); rowMenu(r.dataset.id); r._lpc = 1; }, 480);
}, true);
document.addEventListener('pointerup', ev => {
  const r = ev.target.closest('[data-act=row]');
  if (r && r._lp) { clearTimeout(r._lp); }
}, true);
document.addEventListener('pointermove', ev => {
  const r = ev.target.closest('[data-act=row]');
  if (r && r._lp) { clearTimeout(r._lp); r._lp = null; }
}, true);
document.addEventListener('input', ev => {
  if (ev.target.id === 'q') {
    S.query = ev.target.value;
    const box = el('#screens');
    const keep = ev.target.selectionStart;
    render();
    const q = el('#q'); if (q) { q.focus(); q.setSelectionRange(keep, keep); }
  }
  if (ev.target.id === 'p-seek' && S.dur) Engine.seek(Number(ev.target.value) / 1000 * S.dur);
});

function openDrawer() {
  const l = el('#layers');
  l.insertAdjacentHTML('beforeend', '<div class="drawer" id="drawer"><div class="veil" data-act="closedrawer"></div><div class="panel">' +
    '<div class="head"><div class="logo"><div class="mk">و</div><div><b>وتر</b><span>مشغّل الصوت والفيديو</span></div></div></div>' +
    '<div class="items">' +
    ['home:الرئيسية:i-home', 'library:المكتبة:i-lib', 'playlists:قوائم التشغيل:i-list', 'queue:الطابور:i-queue', 'settings:الإعدادات:i-set']
      .map(x => { const p = x.split(':'); return '<button data-act="nav" data-to="' + p[0] + '" class="' + (S.tab === p[0] ? 'on' : '') + '">' + icon(p[2]) + ' ' + p[1] + '</button>'; }).join('') +
    '<button data-act="search">' + icon('search') + ' بحث</button>' +
    '<button data-act="sleepmenu">' + icon('timer') + ' مؤقت النوم</button>' +
    '</div><div class="foot">الإصدار ' + num(P.info().version || '1.0') + ' • من غير حساب ولا إعلانات</div></div></div>');
}
document.addEventListener('click', ev => {
  const t = ev.target.closest('[data-act=nav]');
  if (t) { const to = t.dataset.to; const d = el('#drawer'); if (d) d.remove(); go(to); }
  if (ev.target.closest('[data-act=closedrawer]')) { const d = el('#drawer'); if (d) d.remove(); }
});

/* ---------------- التهيئة ---------------- */
function applyTheme() {
  const dark = S.theme === 'dark' || (S.theme === 'auto' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  document.body.classList.toggle('dark', !!dark);
  const m = el('meta[name=theme-color]');
  if (m) m.setAttribute('content', dark ? '#16251A' : '#2F4A24');
}
function rescan() {
  toast('بندوّر على الملفات…');
  setTimeout(() => {
    Promise.resolve(P.scan()).then(list => {
      const items = Array.isArray(list) ? list : [];
      S.items = items;
      S.byId = new Map();
      items.forEach(i => S.byId.set(i.id, i));
      if (!S.ready) { S.ready = true; }
      render();
      toast(items.length ? num(items.length) + ' ملف في المكتبة' : 'مفيش ملفات — اختار مجلد أو اسمح بالوصول للملفات');
    }).catch(() => { S.items = []; render(); toast('حصلت مشكلة في قراءة المكتبة'); });
  }, 120);
}

window.WatrUI = {
  onNative(evt) {
    try {
      const e = typeof evt === 'string' ? JSON.parse(evt) : evt;
      if (e.type === 'state') { S.pos = e.pos || 0; S.dur = e.dur || 0; S.isPlaying = !!e.playing; paintProgress(); paintPlayState(); }
      else if (e.type === 'track') { S.qi = e.index || 0; S.playing = S.queue[S.qi] || null; S.pos = 0; renderMini(); paintPlayState(); }
      else if (e.type === 'sleep') { Engine.pause(); toast('مؤقت النوم: وقفنا التشغيل'); }
      else if (e.type === 'perm') { render(); }
      else if (e.type === 'intent') { openIntent(e.uri, e.mime); }
      else if (e.type === 'back') { handleBack(); }
    } catch (err) { }
  }
};
function openIntent(uri, mime) {
  const it = { id: 'intent' + Date.now(), title: 'ملف مفتوح في وتر', kind: (mime || '').indexOf('video') === 0 ? 'video' : 'audio', folder: 'فتح من تطبيق تاني', url: uri, dur: 0 };
  S.byId.set(it.id, it); S.items.push(it);
  playList([it], 0);
}
function handleBack() {
  if (el('.sheet')) { closeSheet(); return true; }
  if (el('#dlg')) { closeDlg(); return true; }
  if (el('#drawer')) { el('#drawer').remove(); return true; }
  if (S.video) { closeVideo(); return true; }
  if (el('#player')) { closePlayer(); return true; }
  if (S.selecting) { S.selecting = false; S.sel = new Set(); render(); renderSelBar(); return true; }
  if (S.screen === 'folder' && S.crumbs.length > 1) { S.crumbs.pop(); render(); return true; }
  if (S.screen === 'playlist') { S.screen = 'playlists'; render(); return true; }
  if (S.screen === 'search' || S.screen === 'queue') { go('home'); return true; }
  if (S.screen === 'library' && S.folder) { S.folder = null; render(); return true; }
  return false;
}

function boot() {
  loadLocal();
  applyTheme();
  if (window.matchMedia) {
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (S.theme === 'auto') applyTheme(); });
  }
  els('.nav button').forEach(b => b.addEventListener('click', () => go(b.dataset.tab)));
  render();
  rescan();
  try { if (IS_NATIVE) { const p = WatrNative.pendingIntent(); if (p) { const o = JSON.parse(p); if (o.uri) openIntent(o.uri, o.mime); } } } catch (e) { }
}
document.addEventListener('DOMContentLoaded', boot);
