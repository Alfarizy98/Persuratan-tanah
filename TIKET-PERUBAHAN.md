# Tiket Perubahan – Pembaruan Tampilan Dashboard & Sidebar

**Tanggal:** 15 Desember 2026 · **Status:** Selesai, belum di-commit · **Cakupan:** Tampilan (UI) saja. Isi dan format surat cetak tidak berubah.

---

## TKT-01 · Ilustrasi latar bernuansa desa & jual beli tanah
**Jenis:** Fitur baru · **File:** `bg-desa.svg` (baru), `styles.css`

- Membuat ilustrasi vektor sendiri (SVG, ±6 KB): langit senja, gunung, bukit, pohon kelapa, rumah panggung, hamparan sawah/kebun, **kavling tanah dengan patok batas merah-putih**, papan keterangan, dan pagar bambu.
- Dipasang sebagai latar **hero** di dashboard, dengan gradasi hijau di sisi kiri agar teks tetap terbaca.
- Latar halaman memakai pola **petak kavling** (grid tipis) yang halus. Pada mode gelap pola ini dimatikan.

## TKT-02 · Sidebar navigasi
**Jenis:** Fitur baru · **File:** `index.html`, `styles.css`, `app.js`

Topbar lama diganti sidebar kiri. Fitur dikelompokkan berdasarkan kegunaan:

| Kelompok | Isi | Alasan penempatan |
|---|---|---|
| Identitas (atas) | Logo, nama aplikasi, Desa/Kec./Kab. | Selalu terlihat sebagai identitas kantor |
| **Menu** | Dashboard, Arsip Sementara (+ jumlah draf) | Paling sering dibuka |
| **Buat Surat** | Ganti Rugi Tanah, Hibah Tanah, Sporadik | Langsung membuat surat dari halaman mana pun tanpa kembali ke beranda |
| **Sistem** | Pengaturan | Jarang dipakai, jadi diletakkan di bawah |
| Kaki sidebar | Pasang Offline, Tema, Kunci | Aksi aplikasi, dipisah dari navigasi |

- Menu yang sedang dibuka ditandai (latar terang + garis aksen). Saat mengedit surat, jenis surat yang aktif ikut ditandai.
- **Layar < 1024 px (tablet/HP):** sidebar disembunyikan dan dibuka lewat tombol ☰ di bar atas. Sidebar tertutup jika latar diklik, tombol Esc ditekan, atau menu dipilih.

## TKT-03 · Dashboard baru (pengganti beranda)
**Jenis:** Peningkatan · **File:** `index.html`, `styles.css`, `app.js`

- **Hero:** sapaan "Selamat datang di Desa {nama desa}" (mengikuti Pengaturan) dan tombol cepat *+ Surat Ganti Rugi* serta *Buka Arsip Sementara*.
- **4 kartu ringkasan:** Draf Aktif, Segera Kedaluwarsa (< 24 jam), Sudah Dicetak, Kepala Desa. Diperbarui otomatis tiap 60 detik dan setiap kali ada perubahan.
- **Kartu jenis surat** dengan ikon dan deskripsi.
- **Panel Draf Terbaru:** 5 draf terakhir dengan hitung mundur sisa waktu, tombol *Buka*, dan tautan *Lihat semua*.
- **Panel Tips cetak F4:** ukuran kertas, margin, skala, dan header/footer browser.

## TKT-04 · Palet warna baru (hijau sawah & cokelat tanah)
**Jenis:** Peningkatan · **File:** `styles.css`, `index.html`, `manifest.webmanifest`

- Mode terang: krem, hijau tua `#2f5d3a` (warna utama), cokelat tanah `#b5793a` (aksen). Mode gelap disesuaikan.
- `theme-color` di HTML dan manifest PWA diubah ke `#2f5d3a`.

## TKT-05 · Penyesuaian teknis
**Jenis:** Perawatan · **File:** `app.js`, `styles.css`, `sw.js`

- Aksi arsip dipindah ke satu fungsi `handleArchiveClick` yang dipakai bersama oleh halaman Arsip dan panel Draf Terbaru.
- Fungsi baru: `renderDashboard`, `updateSidebarActive`, `setSidebarOpen`. Tombol dengan atribut `data-goto` berpindah halaman.
- Editor dua kolom (form + pratinjau) sekarang mulai dari lebar 1280 px, karena ruang layar berkurang setelah ada sidebar.
- CSS lama yang tidak terpakai (`.topbar`, `.registry-*`) dihapus.
- Service worker: cache naik ke `tobadak-surat-v17` dan `bg-desa.svg` ditambahkan ke aset offline, supaya perangkat yang sudah memasang aplikasi menerima tampilan baru.

---

## Pengujian
- `node tests.mjs`: **7/7 lulus**.
- Dicek lewat tangkapan layar Chrome headless: dashboard desktop (1440 px), dashboard layar kecil (600 px), dan editor Hibah dalam mode gelap. Semua tampil benar.
- Tata letak cetak tidak disentuh. Aturan `@media print` tetap menyembunyikan semua elemen selain `#print-area`.

---

# Tahap 2 – Minimize Sidebar & Uji Menyeluruh

## TKT-06 · Sidebar bisa diperkecil (minimize)
**Jenis:** Fitur baru · **File:** `index.html`, `styles.css`, `app.js`, `storage.js`, `sw.js`

- Tombol **"Kecilkan menu"** (ikon ‹) di bagian bawah sidebar. Lebar sidebar berubah dari 256 px menjadi 72 px (ikon saja), dengan animasi.
- **Pintasan keyboard `Ctrl+B`** untuk memperkecil/melebarkan. Di HP/tablet, pintasan ini membuka/menutup laci menu.
- Saat diperkecil:
  - Nama aplikasi, label menu, dan judul kelompok disembunyikan. Judul kelompok diganti garis pemisah.
  - Jumlah draf arsip tetap tampil sebagai badge kecil di ikon.
  - Mengarahkan kursor ke ikon menampilkan nama menunya (tooltip).
  - Tombol Pasang Offline, Tema, dan Kunci berubah jadi ikon dan disusun tegak.
- **Status tersimpan** di Pengaturan (`sidebar_collapsed`), jadi tetap diperkecil setelah halaman dimuat ulang atau aplikasi dibuka lagi. Status diterapkan sebelum halaman digambar sehingga tidak berkedip.
- Hanya berlaku di layar ≥ 1024 px. Di HP, laci menu tetap lebar penuh.
- Aksesibilitas: `aria-expanded` dan `aria-label` tombol ikut berubah.
- Tombol Tema, Kunci, dan Pasang Offline sekarang punya ikon.
- Cache service worker naik ke `tobadak-surat-v18`.

## TKT-07 · Uji end-to-end menyeluruh di browser
**Jenis:** Pengujian · **File:** `e2e.mjs` (baru)

Skrip uji otomatis yang membuka aplikasi di Chrome sungguhan, mengklik, dan mengisi formulir seperti operator. Tidak perlu memasang paket npm apa pun.

**Cara menjalankan:** `node e2e.mjs` (butuh Chrome atau Edge; atur `CHROME_PATH` bila lokasinya tidak standar). Tangkapan layar disimpan otomatis, dan tangkapan layar tambahan dibuat bila ada uji yang gagal.

| Kelompok | Yang diuji |
|---|---|
| Akses & PIN | Modal PIN tampil, PIN salah ditolak, PIN benar membuka aplikasi |
| Dashboard | Semua aset termuat (termasuk `bg-desa.svg`), hero, 4 statistik, draf terbaru, kartu surat |
| Minimize sidebar | Lebar 256→72 px, label hilang dan ikon tetap tampil, tooltip, badge, menu tetap berfungsi, status tersimpan setelah reload, Ctrl+B |
| Ganti Rugi | Validasi NIK, terbilang harga, cetak ditolak saat isian kurang, isi lengkap → pratinjau → cetak |
| Tata letak cetak | Hanya surat yang tercetak, ukuran tepat 21,59 × 33 cm |
| Arsip | Simpan draf → badge/statistik/draf terbaru, buka dari dashboard, Lihat semua, duplikat, hapus |
| Sporadik & Hibah | Salin dari Ganti Rugi ke Sporadik, salin data pihak ke Hibah |
| Pengaturan | Ganti desa/Kepala Desa langsung berlaku, ganti PIN, kunci aplikasi, tema gelap tersimpan |
| Responsif | Tanpa scroll horizontal di 1024/1280/1920 px (sidebar lebar dan kecil, semua halaman) dan di HP 390 px, perilaku laci HP |
| Offline (PWA) | Service worker aktif, aset tersimpan di cache, manifest valid |

## TKT-08 · Perbaikan bug: tombol "Kecilkan menu" muncul di HP
**Jenis:** Bug (ditemukan oleh TKT-07) · **File:** `styles.css`

- **Gejala:** di layar HP, tombol "Kecilkan menu" tetap tampil di laci menu padahal tidak berfungsi di sana.
- **Penyebab:** aturan `.btn { display: inline-flex }` letaknya lebih bawah di CSS sehingga menimpa `.side-collapse { display: none }`.
- **Perbaikan:** selektor dibuat lebih spesifik (`.side-foot .side-collapse`).

---

# Tahap 3 – Tombol ☰ di Bar Atas & Animasi Minimize

## TKT-09 · Tombol minimize dipindah ke bar atas (gaya "☰ Beranda")
**Jenis:** Perubahan desain · **File:** `index.html`, `styles.css`, `app.js`

- **Bar atas baru** di semua ukuran layar: tombol **☰** di kiri dan **judul halaman** di sebelahnya, sesuai contoh desain.
  - Judul mengikuti halaman: *Beranda*, *Arsip Sementara*, *Buat Surat › Ganti Rugi Tanah / Hibah Tanah / Sporadik*.
  - Bar atas menempel saat halaman di-scroll, dengan latar semi-transparan.
- **Satu tombol ☰ untuk semua layar.** Di desktop tombol ini memperkecil/melebarkan sidebar. Di HP/tablet tombol ini membuka laci menu. Ctrl+B tetap berfungsi.
- Tombol "Kecilkan menu" di bawah sidebar **dihapus** karena sudah digantikan ☰.
- Menu "Dashboard" di sidebar diganti namanya menjadi **"Beranda"** agar sama dengan judul halaman.
- Tombol Pasang Offline, Tema, dan Kunci di bawah sidebar sekarang bergaya sama dengan menu (ikon + teks), sehingga ikut beranimasi rapi saat sidebar diperkecil.
- `aria-label`/`aria-expanded` tombol ☰ menyesuaikan kondisi: *Kecilkan menu / Lebarkan menu* di desktop, *Buka menu / Tutup menu* di HP.

## TKT-10 · Animasi minimize & sebaliknya
**Jenis:** Fitur baru · **File:** `styles.css`, `app.js`

| Bagian | Animasi |
|---|---|
| Lebar sidebar | 256 ↔ 72 px dalam 0,3 detik dengan kurva *ease* yang halus |
| Ikon menu & logo | **Diam di tempat** selama animasi (tidak melompat ke tengah) |
| Teks menu & nama aplikasi | Saat diperkecil: memudar sambil bergeser ke kiri. Saat dilebarkan: muncul setelah sidebar mulai melebar |
| Judul kelompok (MENU, BUAT SURAT, SISTEM) | Teks memudar menjadi garis pemisah tanpa mengubah tinggi, jadi menu tidak naik-turun |
| Badge jumlah arsip | Muncul dengan efek "pop" di pojok ikon |
| Ikon ☰ | Berubah menjadi panah **→** saat sidebar diperkecil, lalu kembali ke ☰ saat dilebarkan |
| Judul halaman | Muncul dengan efek fade/geser saat berpindah halaman |
| Laci HP | Bergeser masuk/keluar, latar gelap memudar (sebelumnya muncul/hilang mendadak) |

- Saat aplikasi dibuka, sidebar langsung tampil sesuai pilihan terakhir **tanpa animasi**, jadi tidak berkedip.
- Pengguna yang mematikan animasi di pengaturan sistem (*prefers-reduced-motion*) tidak akan melihat animasi.
- Scrollbar sidebar dibuat tipis dan disembunyikan saat diperkecil, supaya ikon tetap di tengah pada layar yang pendek.
- Cache service worker naik ke `tobadak-surat-v19`.

## TKT-11 · Uji E2E diperbarui
**Jenis:** Pengujian · **File:** `e2e.mjs`

Uji baru:
- Bar atas berisi ☰ dan judul "Beranda" yang sejajar.
- **Animasi diuji di tengah jalan:** pada ±120 ms lebar sidebar berada di antara 72 dan 256 px, teks sedang memudar, ikon tidak bergeser, dan ☰ berubah bentuk. Hal yang sama dicek saat melebar kembali.
- Judul halaman berganti untuk Beranda, Arsip, dan editor.
- Saat dimuat ulang, sidebar langsung 72 px tanpa animasi.
- HP: laci sedang bergeser dan latar sedang memudar di tengah animasi, plus `aria-expanded` dan label ☰ yang benar.

---

# Tahap 4 – Penyederhanaan Hero

## TKT-12 · Hapus 2 tombol di hero Beranda
**Jenis:** Perubahan desain · **File:** `index.html`, `styles.css`, `sw.js`, `e2e.mjs`

- Tombol **"+ Surat Ganti Rugi"** dan **"Buka Arsip Sementara"** dihapus dari banner hero. Fungsinya tetap tersedia:
  - Membuat surat Ganti Rugi: kartu *Pilih Jenis Surat* atau menu sidebar *Ganti Rugi Tanah*.
  - Membuka arsip: menu sidebar *Arsip Sementara* atau tautan *Lihat semua* di panel Draf Terbaru.
- Hero sekarang hanya berisi label, sapaan, dan deskripsi singkat.
- CSS yang tidak terpakai lagi (`.hero-actions`, `.btn-glass`, `.hero .btn-primary`) dihapus.
- Cache service worker naik ke `tobadak-surat-v20`.
- Uji E2E ditambah pengecekan bahwa hero tidak berisi tombol.

---

# Tahap 5 – Jenis Surat Baru (Segera Hadir)

## TKT-13 · Surat Keterangan Garapan Sendiri – "Segera Hadir"
**Jenis:** Fitur baru (penanda) · **File:** `index.html`, `styles.css`, `app.js`, `sw.js`, `e2e.mjs`

- **Kartu ke-04 di Beranda:** *Surat Keterangan Garapan Sendiri* dengan label **Segera Hadir**.
  - Keterangan: *"Keterangan bahwa sebidang tanah digarap dan dikelola sendiri oleh pemohon secara terus-menerus, lengkap dengan lokasi, luas, batas-batas, dan saksi. Fitur ini sedang disiapkan."*
  - Tombolnya bertuliskan "Segera Hadir" dan **nonaktif**.
  - Kartu tampil redup dengan garis putus-putus agar jelas berbeda dari surat yang sudah bisa dibuat.
- **Menu di sidebar** (kelompok *Buat Surat*): *Garapan Sendiri* dengan label **Segera**, juga nonaktif. Saat sidebar diperkecil, tooltipnya berbunyi "Garapan Sendiri (segera hadir)".
- Ikon tunas/tanaman dipakai sebagai lambang tanah garapan.
- Belum ada formulir maupun template surat. Bila fitur ini dibuat nanti, label "Segera Hadir" tinggal dihapus dan tombolnya dihubungkan ke editor (`data-new="garapan"`).
- Cache service worker naik ke `tobadak-surat-v21`.
- Uji E2E: jumlah kartu menjadi 4 (3 aktif), keterangan dan label tampil, tombol dan menu nonaktif, dan mengkliknya tidak membuka editor.

## Hasil pengujian akhir
- `node tests.mjs`: **7/7 lulus** (uji unit)
- `node e2e.mjs`: **32/32 lulus** (uji browser), tanpa error konsol, exception JavaScript, atau request gagal

## Belum dikerjakan / catatan
- Uji di perangkat sungguhan (tablet kantor, HP) dan uji cetak ke kertas F4 belum dilakukan.
- Perubahan belum di-commit ke git.
