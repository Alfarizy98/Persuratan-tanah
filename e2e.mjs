// Uji end-to-end aplikasi di Chrome sungguhan (tanpa dependensi npm).
// Jalankan: node e2e.mjs [folder-tangkapan-layar]
// Butuh Chrome/Edge terpasang. Atur CHROME_PATH bila lokasinya tidak standar.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const SHOT_DIR = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'surat-e2e-shots-'));
fs.mkdirSync(SHOT_DIR, { recursive: true });

// ---------- Server statis ----------
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json'
};
const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = path.join(ROOT, urlPath === '/' ? 'index.html' : urlPath);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/`;

// ---------- Chrome ----------
const CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
].filter(Boolean);
const CHROME = CANDIDATES.find((p) => fs.existsSync(p));
if (!CHROME) { console.error('Chrome/Edge tidak ditemukan. Atur CHROME_PATH.'); process.exit(2); }

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'surat-e2e-profile-'));
const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--hide-scrollbars', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'
], { stdio: ['ignore', 'ignore', 'pipe'] });

const wsUrl = await new Promise((resolve, reject) => {
  let buf = '';
  const t = setTimeout(() => reject(new Error('Chrome tidak merespons')), 20000);
  chrome.stderr.on('data', (d) => {
    buf += d;
    const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
    if (m) { clearTimeout(t); resolve(m[1]); }
  });
});

// ---------- CDP ----------
const ws = new WebSocket(wsUrl);
await new Promise((r) => ws.addEventListener('open', r));
let seq = 0;
const pending = new Map();
const listeners = [];
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
  } else if (msg.method) {
    listeners.forEach((fn) => fn(msg));
  }
});
const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
  const id = ++seq;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params, sessionId }));
});

const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
const cdp = (m, p) => send(m, p, sessionId);

const problems = [];   // error konsol, exception, request gagal
const dialogs = [];    // alert/confirm yang muncul
listeners.push((msg) => {
  if (msg.sessionId !== sessionId) return;
  if (msg.method === 'Page.javascriptDialogOpening') {
    dialogs.push(msg.params.message);
    cdp('Page.handleJavaScriptDialog', { accept: true });
  }
  if (msg.method === 'Runtime.exceptionThrown') {
    problems.push('Exception: ' + (msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text));
  }
  if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
    problems.push('console.error: ' + msg.params.args.map((a) => a.value ?? a.description).join(' '));
  }
  if (msg.method === 'Network.responseReceived' && msg.params.response.status >= 400) {
    problems.push(`HTTP ${msg.params.response.status}: ${msg.params.response.url}`);
  }
  if (msg.method === 'Network.loadingFailed' && !msg.params.canceled) {
    problems.push(`Gagal memuat: ${msg.params.errorText}`);
  }
});
await cdp('Page.enable');
await cdp('Runtime.enable');
await cdp('Network.enable');
// window.print diganti penghitung agar tidak membuka dialog cetak
await cdp('Page.addScriptToEvaluateOnNewDocument', {
  source: 'window.__printed = 0; window.print = () => { window.__printed++; };'
});

async function evaluate(expr) {
  const r = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error('Eval gagal: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text) + '\n  ' + expr);
  return r.result.value;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(expr, timeout = 5000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await evaluate(expr)) return true;
    await sleep(50);
  }
  throw new Error('Menunggu terlalu lama: ' + expr);
}
async function setViewport(width, height) {
  await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 640 });
  await sleep(250);
}
async function load(url = BASE) {
  const loaded = new Promise((r) => {
    const fn = (m) => { if (m.sessionId === sessionId && m.method === 'Page.loadEventFired') { listeners.splice(listeners.indexOf(fn), 1); r(); } };
    listeners.push(fn);
  });
  await cdp('Page.navigate', { url });
  await loaded;
  await sleep(150);
}
async function shot(name) {
  const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(SHOT_DIR, name + '.png'), Buffer.from(data, 'base64'));
}
async function pressCtrlB() {
  const base = { key: 'b', code: 'KeyB', windowsVirtualKeyCode: 66, modifiers: 2 };
  await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base });
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  await sleep(400);
}

// Pembantu di dalam halaman
const H = `
  window.$t = {
    vis: (sel) => { const el = document.querySelector(sel); return !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'; },
    click: (sel) => { const el = document.querySelector(sel); if (!el) throw new Error('Tidak ada elemen ' + sel); el.click(); },
    text: (sel) => (document.querySelector(sel)?.textContent || '').trim(),
    step: (n) => document.querySelector('[data-step="' + n + '"]').click(),
    fill: (p, v) => {
      const el = document.querySelector('[data-path="' + p + '"]');
      if (!el) throw new Error('Tidak ada field ' + p);
      el.value = v;
      el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    },
    noHScroll: () => document.documentElement.scrollWidth <= window.innerWidth + 1
  };
  true`;
const inject = () => evaluate(H);

// ---------- Kerangka uji ----------
const results = [];
async function test(name, fn) {
  const before = problems.length;
  try {
    await fn();
    if (problems.length > before) throw new Error(problems.slice(before).join(' | '));
    results.push({ name, ok: true });
    console.log('  ✔ ' + name);
  } catch (err) {
    results.push({ name, ok: false, err });
    console.log('  ✘ ' + name + '\n      ' + String(err.message).split('\n').join('\n      '));
    await shot('GAGAL-' + name.replace(/[^\w]+/g, '_').slice(0, 60)).catch(() => {});
  }
}
function expect(cond, msg) { if (!cond) throw new Error(msg); }
async function expectEq(expr, expected, msg) {
  const v = await evaluate(expr);
  if (v !== expected) throw new Error(`${msg || expr}: dapat ${JSON.stringify(v)}, harusnya ${JSON.stringify(expected)}`);
}

const pihak = (prefix, nama, nik) => `
  $t.fill('${prefix}.nama', '${nama}');
  $t.fill('${prefix}.tempat_lahir', 'Mamuju');
  $t.fill('${prefix}.tanggal_lahir', '23 Mei 1990');
  $t.fill('${prefix}.nik', '${nik}');
  $t.fill('${prefix}.agama', 'Kristen');
  $t.fill('${prefix}.pekerjaan', 'Petani');
  $t.fill('${prefix}.alamat', 'Dusun Sipudeceng, Desa Tobadak');`;

console.log(`\nE2E – Surat Tanah Desa Tobadak\nServer: ${BASE}\nChrome: ${CHROME}\nTangkapan layar: ${SHOT_DIR}\n`);

// =========================================================
await setViewport(1440, 950);
await load();
await inject();

console.log('[1] Akses & PIN');
await test('Modal PIN muncul saat aplikasi dibuka', async () => {
  expect(await evaluate(`$t.vis('#modal-pin')`), 'modal PIN tidak tampil');
});
await test('PIN salah ditolak dengan pesan', async () => {
  await evaluate(`document.getElementById('pin-input').value = '0000'; $t.click('#btn-unlock'); true`);
  await waitFor(`$t.vis('#pin-error')`);
  expect(await evaluate(`$t.vis('#modal-pin')`), 'modal tertutup padahal PIN salah');
});
await test('PIN bawaan 1234 membuka aplikasi', async () => {
  await evaluate(`document.getElementById('pin-input').value = '1234'; $t.click('#btn-unlock'); true`);
  await waitFor(`!$t.vis('#modal-pin')`);
});

console.log('[2] Dashboard');
await test('Semua aset termuat tanpa error (termasuk bg-desa.svg)', async () => {
  const ok = await evaluate(`fetch('bg-desa.svg').then(r => r.ok && r.headers.get('content-type').includes('svg'))`);
  expect(ok, 'bg-desa.svg tidak bisa dimuat');
  const bg = await evaluate(`getComputedStyle(document.querySelector('.hero')).backgroundImage`);
  expect(bg.includes('bg-desa.svg'), 'latar hero tidak memakai bg-desa.svg: ' + bg);
  const imgsOk = await evaluate(`[...document.images].every(i => i.complete && i.naturalWidth > 0)`);
  expect(imgsOk, 'ada gambar yang gagal dimuat');
});
await test('Hero, kartu statistik & draf terbaru tampil benar (arsip kosong)', async () => {
  await expectEq(`$t.text('#hero-title')`, 'Selamat datang di Desa Tobadak');
  await expectEq(`document.querySelectorAll('.hero button').length`, 0, 'hero tanpa tombol');
  await expectEq(`$t.text('#stat-drafts')`, '0');
  await expectEq(`$t.text('#stat-warn')`, '0');
  await expectEq(`$t.text('#stat-printed')`, '0');
  await expectEq(`$t.text('#stat-kades')`, 'KORNELIUS');
  expect((await evaluate(`$t.text('#dash-recent')`)).includes('Belum ada draf'), 'pesan draf kosong tidak muncul');
  await expectEq(`document.querySelectorAll('.doc-card').length`, 4, 'jumlah kartu surat');
  await expectEq(`document.querySelectorAll('.doc-card button[data-new]').length`, 3, 'kartu surat yang aktif');
  await expectEq(`document.getElementById('nav-home').classList.contains('active')`, true, 'menu Beranda aktif');
  await shot('01-dashboard-desktop');
});
await test('Surat Keterangan Garapan Sendiri tampil sebagai "Segera Hadir" & tidak bisa dibuka', async () => {
  const card = await evaluate(`$t.text('.doc-card-soon')`);
  expect(card.includes('Surat Keterangan Garapan Sendiri') && card.includes('Segera Hadir'), 'kartu garapan: ' + card);
  expect(card.includes('digarap dan dikelola sendiri'), 'keterangan garapan tidak ada');
  await expectEq(`document.querySelector('.doc-card-soon button').disabled`, true, 'tombol kartu nonaktif');
  await expectEq(`document.getElementById('nav-garapan').disabled`, true, 'menu sidebar nonaktif');
  await expectEq(`$t.text('#nav-garapan .soon-tag')`, 'Segera', 'label menu sidebar');
  await evaluate(`document.querySelector('.doc-card-soon button').click(); document.getElementById('nav-garapan').click(); true`);
  await expectEq(`$t.vis('#view-home') && !$t.vis('#view-editor')`, true, 'tetap di Beranda setelah diklik');
});

console.log('[3] Minimize sidebar (desktop) – tombol ☰ di bar atas');
await test('Bar atas berisi tombol ☰ dan judul halaman "Beranda"', async () => {
  await expectEq(`$t.vis('.app-topbar #btn-sidebar')`, true, 'tombol ☰ di bar atas');
  await expectEq(`document.querySelectorAll('#btn-sidebar span').length`, 3, 'tiga garis ☰');
  await expectEq(`$t.text('#page-title')`, 'Beranda', 'judul halaman');
  await expectEq(`document.getElementById('btn-sidebar').getAttribute('aria-label')`, 'Kecilkan menu', 'label tombol');
  await expectEq(`document.getElementById('btn-sidebar').getAttribute('aria-expanded')`, 'true', 'aria-expanded awal');
  const box = await evaluate(`(() => { const b = document.getElementById('btn-sidebar').getBoundingClientRect(); const t = document.getElementById('page-title').getBoundingClientRect(); return { bRight: b.right, tLeft: t.left, dy: Math.abs((b.top + b.height / 2) - (t.top + t.height / 2)) }; })()`);
  expect(box.bRight <= box.tLeft && box.dy < 3, 'judul harus sejajar di kanan tombol ☰: ' + JSON.stringify(box));
});
await test('Animasi: lebar sidebar & teks bertransisi halus (bukan loncat)', async () => {
  const dur = await evaluate(`getComputedStyle(document.getElementById('sidebar')).transitionDuration`);
  expect(dur.includes('0.3s'), 'durasi transisi sidebar: ' + dur);
  await evaluate(`$t.click('#btn-sidebar'); true`);
  await sleep(120);
  const mid = await evaluate(`document.getElementById('sidebar').getBoundingClientRect().width`);
  expect(mid > 80 && mid < 250, 'di tengah animasi lebar harus di antara 72–256, dapat ' + mid);
  const midOpacity = await evaluate(`Number(getComputedStyle(document.querySelector('#nav-archive span')).opacity)`);
  expect(midOpacity < 1, 'teks menu harus sedang memudar, opacity ' + midOpacity);
  const iconX = await evaluate(`Math.round(document.querySelector('#nav-home svg').getBoundingClientRect().left)`);
  await sleep(400);
  const iconXEnd = await evaluate(`Math.round(document.querySelector('#nav-home svg').getBoundingClientRect().left)`);
  expect(Math.abs(iconX - iconXEnd) <= 1, `ikon harus diam di tempat selama animasi (${iconX} → ${iconXEnd})`);
  const morph = await evaluate(`getComputedStyle(document.querySelector('#btn-sidebar span:nth-child(1)')).transform`);
  expect(morph !== 'none', 'garis ☰ harus berubah bentuk saat diperkecil');
  // kembali melebar, juga beranimasi
  await evaluate(`$t.click('#btn-sidebar'); true`);
  await sleep(120);
  const mid2 = await evaluate(`document.getElementById('sidebar').getBoundingClientRect().width`);
  expect(mid2 > 80 && mid2 < 250, 'saat melebar lebar harus bertransisi, dapat ' + mid2);
  await sleep(400);
  await expectEq(`Math.round(document.getElementById('sidebar').getBoundingClientRect().width)`, 256, 'lebar kembali penuh');
  await expectEq(`getComputedStyle(document.querySelector('#nav-archive span')).opacity`, '1', 'teks tampil lagi');
  await expectEq(`getComputedStyle(document.querySelector('#btn-sidebar span:nth-child(1)')).transform`, 'none', 'garis ☰ kembali normal');
});
await test('Tombol ☰ memperkecil sidebar jadi ikon saja', async () => {
  await expectEq(`Math.round(document.getElementById('sidebar').getBoundingClientRect().width)`, 256, 'lebar awal');
  await evaluate(`$t.click('#btn-sidebar'); true`);
  await sleep(400);
  await expectEq(`document.documentElement.classList.contains('sb-collapsed')`, true, 'class sb-collapsed');
  await expectEq(`Math.round(document.getElementById('sidebar').getBoundingClientRect().width)`, 72, 'lebar setelah diperkecil');
  await expectEq(`$t.vis('#nav-home span')`, false, 'label menu harus tersembunyi');
  await expectEq(`$t.vis('.side-brand .brand-title')`, false, 'nama aplikasi harus tersembunyi');
  await expectEq(`$t.vis('#nav-home svg')`, true, 'ikon menu tetap terlihat');
  await expectEq(`$t.vis('#archive-count')`, true, 'badge arsip tetap terlihat');
  await expectEq(`document.getElementById('nav-archive').title`, 'Arsip Sementara', 'tooltip menu');
  await expectEq(`document.getElementById('btn-sidebar').getAttribute('aria-expanded')`, 'false', 'aria-expanded');
  await expectEq(`document.getElementById('btn-sidebar').getAttribute('aria-label')`, 'Lebarkan menu', 'label tombol');
  await expectEq(`$t.vis('#toggle-theme svg')`, true, 'ikon tema tetap tampil');
  await expectEq(`document.getElementById('btn-lock').title`, 'Kunci Aplikasi', 'tooltip kunci');
  await expectEq(`$t.noHScroll()`, true, 'tidak ada scroll horizontal');
  await shot('02-sidebar-diperkecil');
});
await test('Menu tetap berfungsi saat sidebar diperkecil', async () => {
  await evaluate(`$t.click('.side-link[data-new="sporadik"]'); true`);
  await waitFor(`$t.vis('#view-editor')`);
  await expectEq(`document.querySelector('.side-link[data-new="sporadik"]').classList.contains('active')`, true, 'Sporadik aktif');
  await expectEq(`$t.text('#page-title')`, 'Buat Surat  ›  Sporadik', 'judul halaman editor');
  await shot('03-editor-sidebar-diperkecil');
  await evaluate(`$t.click('#nav-archive'); true`);
  await expectEq(`$t.text('#page-title')`, 'Arsip Sementara', 'judul halaman arsip');
  await expectEq(`document.getElementById('page-title').classList.contains('swap')`, true, 'judul beranimasi saat berganti');
  await evaluate(`$t.click('#nav-home'); true`);
  await waitFor(`$t.vis('#view-home')`);
  await expectEq(`$t.text('#page-title')`, 'Beranda', 'judul kembali Beranda');
});
await test('Status diperkecil tersimpan setelah halaman dimuat ulang (tanpa animasi saat muat)', async () => {
  await load();
  await inject();
  await expectEq(`Math.round(document.getElementById('sidebar').getBoundingClientRect().width)`, 72, 'langsung 72px tanpa animasi saat halaman dibuka');
  await expectEq(`document.documentElement.classList.contains('sb-collapsed')`, true, 'class setelah reload');
  await expectEq(`document.getElementById('btn-sidebar').getAttribute('aria-label')`, 'Lebarkan menu', 'label ☰ setelah reload');
  await expectEq(`Math.round(document.getElementById('sidebar').getBoundingClientRect().width)`, 72, 'lebar setelah reload');
  await expectEq(`document.getElementById('nav-home').title`, 'Beranda', 'tooltip setelah reload');
  await expectEq(`$t.vis('#modal-pin')`, false, 'sesi masih terbuka (tanpa PIN ulang)');
});
await test('Pintasan Ctrl+B melebarkan & memperkecil kembali', async () => {
  await pressCtrlB();
  await expectEq(`document.documentElement.classList.contains('sb-collapsed')`, false, 'setelah Ctrl+B pertama');
  await expectEq(`Math.round(document.getElementById('sidebar').getBoundingClientRect().width)`, 256, 'lebar kembali');
  await expectEq(`document.getElementById('nav-home').hasAttribute('title')`, false, 'tooltip dihapus saat lebar');
  await pressCtrlB();
  await expectEq(`document.documentElement.classList.contains('sb-collapsed')`, true, 'setelah Ctrl+B kedua');
  await pressCtrlB();
  await expectEq(`JSON.parse(localStorage.getItem('tobadak_surat_settings_v1')).sidebar_collapsed`, false, 'tersimpan di pengaturan');
});

console.log('[4] Buat Surat Ganti Rugi');
await test('Validasi NIK & terbilang harga tampil langsung di form', async () => {
  await evaluate(`$t.click('.side-link[data-new="ganti_rugi"]'); true`);
  await waitFor(`$t.vis('#view-editor')`);
  await expectEq(`$t.text('#editor-title')`, 'Surat Keterangan Ganti Rugi Tanah');
  await evaluate(`$t.fill('pihak1.nik', '123'); true`);
  expect((await evaluate(`document.querySelector('[data-path="pihak1.nik"]').closest('.field-group').textContent`)).includes('16 digit'), 'pesan NIK tidak muncul');
  await evaluate(`$t.step(1); $t.fill('objek.harga', '70000000'); true`);
  const hint = await evaluate(`document.querySelector('[data-path="objek.harga"]').closest('.field-group').textContent`);
  expect(hint.includes('Rp 70.000.000') && hint.includes('Tujuh Puluh Juta Rupiah'), 'terbilang salah: ' + hint);
});
await test('Cetak ditolak bila isian belum lengkap', async () => {
  await evaluate(`$t.click('#btn-print'); true`);
  await expectEq(`$t.vis('#form-errors')`, true, 'daftar error tampil');
  await expectEq(`window.__printed`, 0, 'print tidak boleh terpanggil');
});
await test('Isi lengkap → pratinjau benar → cetak berjalan', async () => {
  await evaluate(`$t.step(0); ${pihak('pihak1', 'budi santoso', '7606011234560001')} ${pihak('pihak2', 'siti aminah', '7606011234560002')} true`);
  await evaluate(`$t.step(1); $t.fill('objek.luas', '325'); $t.fill('objek.rt', '003'); $t.fill('objek.dusun', 'Sipudeceng'); $t.fill('objek.tahun', '2026'); true`);
  await evaluate(`$t.step(2); $t.fill('batas.utara', 'ARDIN'); $t.fill('batas.timur', 'Jalan'); $t.fill('batas.selatan', 'IRA'); $t.fill('batas.barat', 'NUR ARFA'); true`);
  await evaluate(`$t.step(3); $t.fill('saksi.0.nama', 'Muhammad Irwansyah'); $t.fill('saksi.1.nama', 'M. Takdir'); true`);
  await evaluate(`$t.step(4); $t.fill('penutup.tanggal', '15 Desember 2026'); true`);
  const prev = await evaluate(`$t.text('#live-preview')`);
  for (const s of ['BUDI SANTOSO', 'SITI AMINAH', '325 m²', 'Rp 70.000.000', 'Tujuh Puluh Juta Rupiah', 'ARDIN', '15 Desember 2026', 'KORNELIUS', 'MUHAMMAD IRWANSYAH']) {
    expect(prev.includes(s), `pratinjau tidak memuat "${s}"`);
  }
  await shot('04-editor-ganti-rugi');
  await evaluate(`$t.click('#btn-print'); true`);
  await expectEq(`$t.vis('#form-errors')`, false, 'error tidak boleh tampil');
  await expectEq(`window.__printed`, 1, 'window.print dipanggil');
  expect((await evaluate(`$t.text('#print-area')`)).includes('BUDI SANTOSO'), 'area cetak kosong');
});
await test('Tata letak cetak: hanya surat F4 yang tercetak', async () => {
  await cdp('Emulation.setEmulatedMedia', { media: 'print' });
  await expectEq(`getComputedStyle(document.querySelector('.app-shell')).display`, 'none', 'aplikasi disembunyikan saat cetak');
  await expectEq(`getComputedStyle(document.getElementById('print-area')).display`, 'block', 'area cetak tampil');
  const w = await evaluate(`document.querySelector('#print-area .sheet-page').getBoundingClientRect().width`);
  const h = await evaluate(`document.querySelector('#print-area .sheet-page').getBoundingClientRect().height`);
  expect(Math.abs(w - 816) < 2 && Math.abs(h - 1247) < 2, `ukuran kertas ${w}×${h}px, harusnya ±816×1247 (21,59×33 cm)`);
  await cdp('Emulation.setEmulatedMedia', { media: '' });
});

console.log('[5] Arsip Sementara');
await test('Simpan draf → muncul di arsip, sidebar & dashboard', async () => {
  dialogs.length = 0;
  await evaluate(`$t.click('#btn-save-draft'); true`);
  expect(dialogs.some((d) => d.includes('Arsip Sementara')), 'alert konfirmasi simpan tidak muncul');
  await expectEq(`$t.text('#archive-count')`, '1', 'badge arsip');
  await evaluate(`$t.click('#nav-home'); true`);
  await waitFor(`$t.vis('#view-home')`);
  await expectEq(`$t.text('#stat-drafts')`, '1', 'statistik draf');
  expect((await evaluate(`$t.text('#dash-recent')`)).includes('BUDI SANTOSO'), 'draf terbaru tidak tampil');
  await shot('05-dashboard-ada-draf');
});
await test('Buka draf dari panel "Draf Terbaru" di dashboard', async () => {
  await evaluate(`document.querySelector('#dash-recent [data-arch-open]').click(); true`);
  await waitFor(`$t.vis('#view-editor')`);
  await expectEq(`document.querySelector('[data-path="pihak1.nama"]').value`, 'budi santoso', 'data draf termuat');
});
await test('"Lihat semua" membuka arsip; duplikat & hapus berfungsi', async () => {
  await evaluate(`$t.click('#nav-home'); true`);
  await evaluate(`$t.click('[data-goto="archive"]'); true`);
  await waitFor(`$t.vis('#view-archive')`);
  await expectEq(`document.getElementById('nav-archive').classList.contains('active')`, true, 'menu arsip aktif');
  await evaluate(`document.querySelector('[data-arch-dup]').click(); true`);
  await expectEq(`document.querySelectorAll('.archive-item').length`, 2, 'setelah duplikat');
  await shot('06-arsip');
  dialogs.length = 0;
  await evaluate(`document.querySelectorAll('[data-arch-del]')[0].click(); true`);
  expect(dialogs.some((d) => d.includes('Hapus draf')), 'konfirmasi hapus tidak muncul');
  await expectEq(`document.querySelectorAll('.archive-item').length`, 1, 'setelah hapus');
  await expectEq(`$t.text('#archive-count')`, '1', 'badge arsip setelah hapus');
});
await test('Hapus draf terakhir tanpa membuat duplikat hilang (sisakan 1 draf asli)', async () => {
  const judul = await evaluate(`$t.text('.archive-item')`);
  expect(judul.includes('BUDI SANTOSO'), 'draf tersisa tidak benar: ' + judul);
});

console.log('[6] Sporadik & salin data');
await test('Salin dari Ganti Rugi ke Sporadik', async () => {
  await evaluate(`$t.click('.side-link[data-new="sporadik"]'); true`);
  await waitFor(`$t.vis('#btn-copy-sporadik')`);
  await evaluate(`$t.click('#btn-copy-sporadik'); true`);
  await waitFor(`$t.vis('#modal-copy-sporadik')`);
  await evaluate(`document.querySelector('[data-copy-sp-idx="0"]').click(); true`);
  await waitFor(`!$t.vis('#modal-copy-sporadik')`);
  await expectEq(`document.querySelector('[data-path="pihak1.nama"]').value`, 'siti aminah', 'Pihak II → yang menyatakan');
  await evaluate(`$t.step(1); true`);
  await expectEq(`document.querySelector('[data-path="perolehan.dari"]').value`, 'budi santoso', 'asal perolehan');
  await expectEq(`document.querySelector('[data-path="perolehan.cara"]').value`, 'Ganti Rugi', 'cara perolehan');
  await expectEq(`document.querySelector('[data-path="objek.luas"]').value`, '325', 'luas');
  expect((await evaluate(`$t.text('#live-preview')`)).includes('SPORADIK'), 'judul sporadik');
});
await test('Surat Hibah dapat dibuat & pratinjau sesuai', async () => {
  await evaluate(`$t.click('.side-link[data-new="hibah"]'); true`);
  await waitFor(`$t.text('#editor-title') === 'Surat Keterangan Hibah Tanah'`);
  await evaluate(`$t.click('#btn-copy-party'); true`);
  await waitFor(`$t.vis('#modal-copy')`);
  await evaluate(`document.querySelector('[data-copy-idx="0"][data-target="pihak1"]').click(); true`);
  expect((await evaluate(`$t.text('#live-preview')`)).includes('PEMBERI HIBAH'), 'label hibah');
  expect((await evaluate(`$t.text('#live-preview')`)).includes('BUDI SANTOSO'), 'salin pihak ke hibah');
});

console.log('[7] Pengaturan, tema & kunci');
await test('Ubah pengaturan desa & Kepala Desa langsung berlaku', async () => {
  await evaluate(`$t.click('#nav-settings'); true`);
  await waitFor(`$t.vis('#modal-settings')`);
  await evaluate(`document.getElementById('set-desa').value = 'Mekar Jaya'; document.getElementById('set-kades').value = 'ANDI'; document.getElementById('set-new-pin').value = '4321'; true`);
  await evaluate(`$t.click('#btn-save-settings'); true`);
  await waitFor(`!$t.vis('#modal-settings')`);
  expect((await evaluate(`$t.text('#live-preview')`)).includes('ANDI'), 'nama kades di pratinjau');
  expect((await evaluate(`$t.text('#brand-sub')`)).includes('Desa Mekar Jaya'), 'sub-judul sidebar');
  await evaluate(`$t.click('#nav-home'); true`);
  await expectEq(`$t.text('#hero-title')`, 'Selamat datang di Desa Mekar Jaya', 'judul hero');
  await expectEq(`$t.text('#stat-kades')`, 'ANDI', 'statistik kades');
});
await test('Kunci aplikasi; PIN lama ditolak, PIN baru diterima', async () => {
  await evaluate(`$t.click('#btn-lock'); true`);
  await waitFor(`$t.vis('#modal-pin')`);
  await evaluate(`document.getElementById('pin-input').value = '1234'; $t.click('#btn-unlock'); true`);
  await waitFor(`$t.vis('#pin-error')`);
  await evaluate(`document.getElementById('pin-input').value = '4321'; $t.click('#btn-unlock'); true`);
  await waitFor(`!$t.vis('#modal-pin')`);
});
await test('Mode gelap tersimpan & sidebar diperkecil tetap rapi', async () => {
  await evaluate(`$t.click('#toggle-theme'); true`);
  await expectEq(`document.documentElement.getAttribute('data-theme')`, 'dark');
  await evaluate(`$t.click('#btn-sidebar'); true`);
  await sleep(400);
  await load();
  await inject();
  await expectEq(`document.documentElement.getAttribute('data-theme')`, 'dark', 'tema setelah reload');
  await expectEq(`document.documentElement.classList.contains('sb-collapsed')`, true, 'sidebar setelah reload');
  await shot('07-gelap-diperkecil');
  await evaluate(`$t.click('#toggle-theme'); $t.click('#btn-sidebar'); true`);
});

console.log('[8] Responsif');
for (const [w, h] of [[1024, 768], [1280, 800], [1920, 1080]]) {
  await test(`Tanpa scroll horizontal di ${w}px (sidebar lebar & kecil, semua halaman)`, async () => {
    await setViewport(w, h);
    for (const collapsed of [false, true]) {
      await evaluate(`if (document.documentElement.classList.contains('sb-collapsed') !== ${collapsed}) $t.click('#btn-sidebar'); true`);
      await sleep(400);
      for (const nav of ['#nav-home', '#nav-archive', '.side-link[data-new="ganti_rugi"]']) {
        await evaluate(`$t.click('${nav}'); true`);
        await sleep(80);
        expect(await evaluate(`$t.noHScroll()`), `scroll horizontal di ${nav}, collapsed=${collapsed}`);
      }
    }
    await evaluate(`if (document.documentElement.classList.contains('sb-collapsed')) $t.click('#btn-sidebar'); true`);
  });
}
await test('Layar HP (390px): ☰ membuka laci dengan animasi geser & latar memudar', async () => {
  await setViewport(390, 844);
  await evaluate(`$t.click('#nav-home'); true`);
  await expectEq(`$t.vis('#btn-sidebar')`, true, 'tombol ☰ tampil');
  await expectEq(`document.getElementById('btn-sidebar').getAttribute('aria-label')`, 'Buka menu', 'label ☰ di HP');
  await waitFor(`document.getElementById('sidebar').getBoundingClientRect().right <= 0`, 2000);
  await expectEq(`$t.noHScroll()`, true, 'tanpa scroll horizontal (dashboard)');
  await shot('08-hp-dashboard');
  await evaluate(`$t.click('#btn-sidebar'); true`);
  await sleep(120);
  const midLeft = await evaluate(`document.getElementById('sidebar').getBoundingClientRect().left`);
  const midFade = await evaluate(`Number(getComputedStyle(document.getElementById('sidebar-backdrop')).opacity)`);
  expect(midLeft < 0 && midLeft > -256, 'laci harus sedang bergeser masuk, left=' + midLeft);
  expect(midFade > 0 && midFade < 1, 'latar harus sedang memudar, opacity=' + midFade);
  await sleep(400);
  await expectEq(`Math.round(document.getElementById('sidebar').getBoundingClientRect().left)`, 0, 'laci terbuka');
  await expectEq(`document.getElementById('btn-sidebar').getAttribute('aria-expanded')`, 'true', 'aria-expanded saat laci terbuka');
  await expectEq(`$t.vis('#nav-home span')`, true, 'label menu tampil di laci');
  await shot('09-hp-laci-terbuka');
  await evaluate(`$t.click('#sidebar-backdrop'); true`);
  await sleep(400);
  await expectEq(`document.getElementById('sidebar').classList.contains('open')`, false, 'laci tertutup via latar');
  await pressCtrlB();
  await expectEq(`document.getElementById('sidebar').classList.contains('open')`, true, 'Ctrl+B membuka laci di HP');
  await evaluate(`$t.click('#nav-archive'); true`);
  await sleep(400);
  await expectEq(`document.getElementById('sidebar').classList.contains('open')`, false, 'laci tertutup setelah pilih menu');
  await expectEq(`document.documentElement.classList.contains('sb-collapsed')`, false, 'status desktop tidak berubah');
  for (const nav of ['#nav-home', '#nav-archive', '.side-link[data-new="sporadik"]']) {
    await evaluate(`$t.click('${nav}'); true`);
    await sleep(80);
    expect(await evaluate(`$t.noHScroll()`), 'scroll horizontal di HP: ' + nav);
  }
});
await test('Sidebar diperkecil di desktop tidak memengaruhi tampilan HP', async () => {
  await setViewport(1440, 950);
  await evaluate(`if (!document.documentElement.classList.contains('sb-collapsed')) $t.click('#btn-sidebar'); true`);
  await setViewport(390, 844);
  await evaluate(`$t.click('#btn-sidebar'); true`);
  await sleep(400);
  await expectEq(`Math.round(document.getElementById('sidebar').getBoundingClientRect().width)`, 256, 'laci HP tetap lebar penuh');
  await expectEq(`$t.vis('#nav-home span')`, true, 'label menu tampil di HP');
  await evaluate(`$t.click('#sidebar-backdrop'); true`);
  await setViewport(1440, 950);
  await evaluate(`$t.click('#btn-sidebar'); true`);
});

console.log('[9] Offline (PWA)');
await test('Service worker aktif & aset (termasuk bg-desa.svg) tersimpan di cache', async () => {
  await evaluate(`navigator.serviceWorker.ready.then(() => true)`);
  await waitFor(`caches.keys().then(k => k.includes('tobadak-surat-v21'))`, 10000);
  const has = await evaluate(`caches.open('tobadak-surat-v21').then(c => c.keys()).then(ks => ks.map(r => new URL(r.url).pathname))`);
  for (const f of ['/bg-desa.svg', '/app.js', '/styles.css', '/index.html']) {
    expect(has.includes(f), `cache tidak memuat ${f}`);
  }
});
await test('Manifest PWA valid', async () => {
  const m = await evaluate(`fetch('manifest.webmanifest').then(r => r.json())`);
  expect(m.theme_color === '#2f5d3a' && m.icons.length === 2, 'manifest tidak sesuai');
});

// ---------- Selesai ----------
ws.close();
chrome.kill();
server.close();
setTimeout(() => fs.rmSync(profile, { recursive: true, force: true }), 500);

const failed = results.filter((r) => !r.ok);
console.log(`\nHasil: ${results.length - failed.length}/${results.length} lulus${failed.length ? `, ${failed.length} gagal` : ''}`);
console.log(`Tangkapan layar: ${SHOT_DIR}`);
process.exitCode = failed.length ? 1 : 0;
