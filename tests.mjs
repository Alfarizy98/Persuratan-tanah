import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const U = require('./utils.js');
const T = require('./templates.js');
const S = require('./storage.js');

function makeMemStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k)
  };
}

test('terbilang dan formatRupiah dari ribuan sampai miliar', () => {
  assert.equal(U.formatRupiah(70000000), 'Rp 70.000.000');
  assert.equal(U.terbilang(70000000), 'Tujuh Puluh Juta Rupiah');
  assert.equal(U.terbilang(1500), 'Seribu Lima Ratus Rupiah');
  assert.equal(U.terbilang(2500000000), 'Dua Miliar Lima Ratus Juta Rupiah');
});

test('format tanggal surat dan tanggal lahir', () => {
  assert.equal(U.formatTanggalSurat('2026-11-16'), '16 November 2026');
  assert.equal(U.formatTanggalLahir('1998-05-23'), '23 Mei 1998');
  assert.equal(U.formatTanggalSurat('30/11/26'), '30 November 2026');
  assert.equal(U.formatTanggalLahir('23 Mei 1998'), '23 Mei 1998');
  assert.deepEqual(U.parseDateParts('23 Mei 1998'), { y: 1998, m: 5, d: 23 });
  assert.deepEqual(U.parseDateParts('30 November 2026'), { y: 2026, m: 11, d: 30 });
  assert.deepEqual(U.parseDateParts('3/5/1998'), { y: 1998, m: 5, d: 3 });
  assert.deepEqual(U.parseDateParts('3/5/98'), { y: 1998, m: 5, d: 3 });
  assert.deepEqual(U.parseDateParts('3-5-1998'), { y: 1998, m: 5, d: 3 });
});

test('validasi NIK tepat 16 digit angka', () => {
  assert.equal(U.validateNIK('7606011234560001'), '');
  assert.notEqual(U.validateNIK('12345'), '');
  assert.notEqual(U.validateNIK('760601123456000A'), '');
  assert.notEqual(U.validateNIK(''), '');
});

test('render template Ganti Rugi, Hibah, Sporadik sesuai aturan persuratan & tanpa umur saksi', () => {
  const settings = { nama_kades: 'KORNELIUS', desa: 'Tobadak', kecamatan: 'Tobadak', kabupaten: 'Mamuju Tengah' };
  const pihak = {
    nama: 'Budi Santoso', tempat_lahir: 'Tobadak', tanggal_lahir: '1985-04-12',
    nik: '7606011204850001', agama: 'Islam', pekerjaan: 'Petani', alamat: 'Dusun Salugatta'
  };
  const baseData = {
    pihak1: pihak,
    pihak2: { ...pihak, nama: 'Andi Wijaya', nik: '7606011204850002' },
    objek: { jenis_tanah: 'Tanah Pekarangan', luas: '325', rt: '02', dusun: 'Salugatta', harga: '70000000', tahun: '2026' },
    perolehan: { cara: 'Ganti Rugi', dari: 'H. Rahman', tahun: '2021' },
    batas: { utara: 'Jalan', timur: 'Kebun Amir', selatan: 'Sungai', barat: 'Tanah Kas Desa' },
    saksi: [
      { nama: 'Saksi Satu', jabatan: 'Kepala Dusun', pekerjaan: 'Kadus', alamat: 'Tobadak' },
      { nama: 'Saksi Dua', jabatan: 'Ketua RT', pekerjaan: 'Ketua RT', alamat: 'Tobadak' },
      { nama: 'Saksi Tiga', jabatan: 'Saksi Pihak I' },
      { nama: 'Saksi Empat', jabatan: 'Saksi Pihak II' }
    ],
    penutup: { tempat: 'Tobadak', tanggal: '2026-11-16' }
  };

  const htmlGR = T.renderLetter('ganti_rugi', baseData, settings);
  assert.match(htmlGR, /PIHAK I \(PERTAMA\) \/ PENJUAL/);
  assert.match(htmlGR, /PIHAK II \(KEDUA\) \/ PEMBELI/);
  assert.match(htmlGR, /Tujuh Puluh Juta Rupiah/);
  assert.match(htmlGR, /Materai<br\/>10\.000/);
  assert.match(htmlGR, /KORNELIUS/);

  const htmlHibah = T.renderLetter('hibah', baseData, settings);
  assert.match(htmlHibah, /PIHAK I \(PERTAMA\) \/ PEMBERI HIBAH/);
  assert.doesNotMatch(htmlHibah, /Pihak II : -/);

  const htmlSporadik = T.renderLetter('sporadik', baseData, settings);
  assert.match(htmlSporadik, /SPORADIK/);
  assert.match(htmlSporadik, /SAKSI-SAKSI :/);
  assert.match(htmlSporadik, /Tahun/);
  assert.equal(U.validateForm('sporadik', baseData).length, 0);
  assert.equal(U.validateForm('ganti_rugi', baseData).length, 0);
  assert.equal(U.validateForm('hibah', baseData).length, 0);
  assert.ok(U.validateForm('ganti_rugi', { ...baseData, objek: { ...baseData.objek, harga: '' } }).length > 0);
  assert.ok(U.validateForm('hibah', { ...baseData, pihak2: { ...baseData.pihak2, nik: '123' } }).length > 0);
});

test('arsip sementara kedaluwarsa otomatis setelah 72 jam & verifikasi PIN', async () => {
  const mem = makeMemStorage();
  const t0 = 1_700_000_000_000;
  S.saveDraft({ jenis: 'hibah', judul: 'Draf Lama', data: {} }, mem, t0);
  assert.equal(S.loadDrafts(mem, t0 + 71 * 3600 * 1000).length, 1);
  assert.equal(S.loadDrafts(mem, t0 + 72 * 3600 * 1000 + 1).length, 0);

  assert.equal(await S.verifyPin('1234', mem), true);
  assert.equal(await S.verifyPin('9999', mem), false);
  await S.setPin('5678', mem);
  assert.equal(await S.verifyPin('5678', mem), true);
});

test('salin data pihak II, transaksi, batas, dan perolehan dari Ganti Rugi & Hibah ke Sporadik', () => {
  const target = {
    pihak1: { nama: 'Lama', tempat_lahir: '', tanggal_lahir: '', nik: '', agama: 'Islam', pekerjaan: '', alamat: '' },
    objek: { dusun: '', rt: '', desa: 'Tobadak', kecamatan: 'Tobadak', kabupaten: 'Mamuju Tengah', njb: '123', status_tanah: 'Tanah Negara', penggunaan: 'Kebun', luas: '' },
    perolehan: { cara: 'Warisan', dari: 'Awal', tahun: '2000' },
    batas: { utara: '', timur: '', selatan: '', barat: '' }
  };

  const draftGantiRugi = {
    jenis: 'ganti_rugi',
    data: {
      pihak1: { nama: 'Penjual Satu' },
      pihak2: {
        nama: 'Pembeli Dua', tempat_lahir: 'Tobadak', tanggal_lahir: '1990-01-10',
        nik: '7606011001900001', agama: 'Islam', pekerjaan: 'Petani', alamat: 'Dusun Maju'
      },
      objek: {
        jenis_tanah: 'Tanah Pekarangan', luas: '450', rt: '03', dusun: 'Maju',
        desa: 'Tobadak', kecamatan: 'Tobadak', kabupaten: 'Mamuju Tengah', tahun: '2024', harga: '50000000'
      },
      batas: { utara: 'Jalan', timur: 'Budi', selatan: 'Sungai', barat: 'Sari' }
    }
  };

  const copiedGR = U.copyToSporadikData(target, draftGantiRugi);
  assert.equal(copiedGR.pihak1.nama, 'Pembeli Dua');
  assert.equal(copiedGR.pihak1.nik, '7606011001900001');
  assert.equal(copiedGR.objek.luas, '450');
  assert.equal(copiedGR.objek.dusun, 'Maju');
  assert.equal(copiedGR.objek.rt, '03');
  assert.equal(copiedGR.objek.penggunaan, 'Pekarangan');
  assert.equal(copiedGR.objek.njb, '123');
  assert.deepEqual(copiedGR.batas, { utara: 'Jalan', timur: 'Budi', selatan: 'Sungai', barat: 'Sari' });
  assert.deepEqual(copiedGR.perolehan, { cara: 'Ganti Rugi', dari: 'Penjual Satu', tahun: '2024' });

  const draftHibah = {
    jenis: 'hibah',
    data: {
      pihak1: { nama: 'Pemberi Hibah' },
      pihak2: { nama: 'Penerima Hibah', tempat_lahir: 'Mamuju', tanggal_lahir: '1995-05-05', nik: '7606010505950002', agama: 'Kristen', pekerjaan: 'Wiraswasta', alamat: 'Dusun Indah' },
      objek: { luas: '600', rt: '01', dusun: 'Indah', desa: 'Tobadak', kecamatan: 'Tobadak', kabupaten: 'Mamuju Tengah', tahun: '2023' },
      batas: { utara: 'Ali', timur: 'Jalan', selatan: 'Kantor', barat: 'Parit' }
    }
  };

  const copiedHibah = U.copyToSporadikData(target, draftHibah);
  assert.equal(copiedHibah.pihak1.nama, 'Penerima Hibah');
  assert.deepEqual(copiedHibah.perolehan, { cara: 'Hibah', dari: 'Pemberi Hibah', tahun: '2023' });

  const partial = U.copyToSporadikData(target, draftHibah, {
    pihak2: true,
    transaksi: false,
    batas: true,
    perolehan: false
  });
  assert.equal(partial.pihak1.nama, 'Penerima Hibah');
  assert.equal(partial.objek.luas, '');
  assert.deepEqual(partial.batas, { utara: 'Ali', timur: 'Jalan', selatan: 'Kantor', barat: 'Parit' });
  assert.deepEqual(partial.perolehan, { cara: 'Warisan', dari: 'Awal', tahun: '2000' });
});

test('render nomor dan tanggal registrasi pada semua jenis surat', () => {
  const settings = { nama_kades: 'KORNELIUS', desa: 'Tobadak', kecamatan: 'Tobadak', kabupaten: 'Mamuju Tengah' };
  const data = {
    pihak1: { nama: 'A' },
    pihak2: { nama: 'B' },
    objek: { luas: '100' },
    batas: { utara: 'U', timur: 'T', selatan: 'S', barat: 'B' },
    perolehan: { cara: 'Ganti Rugi', dari: 'A', tahun: '2026' },
    saksi: [{}, {}, {}, {}],
    penutup: { tempat: 'Tobadak', tanggal: '2026-11-30', no_reg: '140/012/TBD/XI/2026', tgl_reg: '2026-11-30' }
  };

  for (const jenis of ['ganti_rugi', 'hibah', 'sporadik']) {
    const html = T.renderLetter(jenis, data, settings);
    assert.match(html, /140\/012\/TBD\/XI\/2026/);
    assert.match(html, /30 November 2026/);
  }

  const xssData = { ...data, penutup: { ...data.penutup, tanggal: '<img src=x onerror=alert(1)>' } };
  for (const jenis of ['ganti_rugi', 'hibah', 'sporadik']) {
    const html = T.renderLetter(jenis, xssData, settings);
    assert.doesNotMatch(html, /<img src=x/);
    assert.match(html, /&lt;img src=x/);
  }
});
