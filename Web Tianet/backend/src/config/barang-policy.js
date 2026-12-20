// [ASUMSI SEMENTARA - menunggu konfirmasi klien/Pak Dian]
const ALLOW_SELF_APPROVAL = false;
// [ASUMSI SEMENTARA - menunggu konfirmasi klien/Pak Dian]
const DEFAULT_PAGE = 1;
// [ASUMSI SEMENTARA - menunggu konfirmasi klien/Pak Dian]
const DEFAULT_LIMIT = 20;
// [ASUMSI SEMENTARA - menunggu konfirmasi klien/Pak Dian]
const MAX_LIMIT = 100;
// [ASUMSI SEMENTARA - menunggu konfirmasi klien/Pak Dian]
const BARANG_STATUS_METADATA = Object.freeze({
  aktif: Object.freeze({ kode: 'AKTIF', label: 'Aktif' }),
  nonaktif: Object.freeze({ kode: 'NONAKTIF', label: 'Nonaktif' }),
});
// [ASUMSI SEMENTARA - menunggu konfirmasi klien/Pak Dian]
const BARANG_STATUS_FILTERS = Object.freeze(['aktif', 'nonaktif', 'semua']);
// [ASUMSI SEMENTARA - menunggu konfirmasi klien/Pak Dian]
const LEGACY_BARANG_STATUS_FILTERS = Object.freeze(['TERSEDIA', 'PROMO']);
// [ASUMSI SEMENTARA - menunggu konfirmasi klien/Pak Dian]
const BARANG_SORT_BY_ALLOWLIST = Object.freeze([
  'id',
  'kategoriId',
  'merekId',
  'satuanId',
  'lokasiId',
  'seri',
  'kondisi',
  'status',
  'spesifikasi',
  'hargaJual',
  'stok',
  'garansiBulan',
  'stokMinimum',
  'aktif',
  'dibuatPada',
  'diubahPada',
]);
// [ASUMSI SEMENTARA - menunggu konfirmasi klien/Pak Dian]
const BARANG_SORT_ORDER_ALLOWLIST = Object.freeze(['asc', 'desc']);
// [ASUMSI SEMENTARA - menunggu konfirmasi klien/Pak Dian]
const DEFAULT_BARANG_SORT_BY = 'dibuatPada';
// [ASUMSI SEMENTARA - menunggu konfirmasi klien/Pak Dian]
const DEFAULT_BARANG_SORT_ORDER = 'desc';
// [ASUMSI SEMENTARA - menunggu konfirmasi klien/Pak Dian]
const NULL_KATEGORI_ID = '__tanpa_kategori__';
// [ASUMSI SEMENTARA - menunggu konfirmasi klien/Pak Dian]
const NULL_MEREK_ID = '__tanpa_merek__';
// [ASUMSI SEMENTARA - menunggu konfirmasi klien/Pak Dian]
const DUPLICATE_BARANG_MESSAGE = 'Barang aktif dengan nama, merek, dan kategori yang sama sudah ada.';
// [ASUMSI SEMENTARA - menunggu konfirmasi klien/Pak Dian]
const IMPORT_HEADER_ALIASES = Object.freeze({
  kategori: 'kategori',
  merek: 'merek',
  seri: 'seri',
  'seri/nama': 'seri',
  nama: 'seri',
  'nama barang': 'seri',
  kondisi: 'kondisi',
  satuan: 'satuan',
  lokasi: 'lokasi',
  'lokasi simpan': 'lokasi',
  status: 'status',
  spesifikasi: 'spesifikasi',
  'harga modal': 'hargaModal',
  hargamodal: 'hargaModal',
  'harga jual': 'hargaJual',
  hargajual: 'hargaJual',
  stok: 'stok',
  'garansi (bulan)': 'garansiBulan',
  'garansi bulan': 'garansiBulan',
  garansibulan: 'garansiBulan',
  garansi: 'garansiBulan',
  'stok minimum': 'stokMinimum',
  stokminimum: 'stokMinimum',
});

function normalizeIdentityPart(value, fallback) {
  if (value === null || value === undefined) return fallback;
  return String(value).trim().toLowerCase().replace(/\s+/g, ' ');
}

function normalizeBarangIdentity(barang) {
  return JSON.stringify([
    normalizeIdentityPart(barang.seri ?? barang.nama, ''),
    normalizeIdentityPart(barang.merekId, NULL_MEREK_ID),
    normalizeIdentityPart(barang.kategoriId, NULL_KATEGORI_ID),
  ]);
}

function statusMetadataFor(aktif) {
  return aktif ? BARANG_STATUS_METADATA.aktif : BARANG_STATUS_METADATA.nonaktif;
}

module.exports = {
  ALLOW_SELF_APPROVAL,
  BARANG_SORT_BY_ALLOWLIST,
  BARANG_SORT_ORDER_ALLOWLIST,
  BARANG_STATUS_FILTERS,
  DEFAULT_BARANG_SORT_BY,
  DEFAULT_BARANG_SORT_ORDER,
  DEFAULT_LIMIT,
  DEFAULT_PAGE,
  DUPLICATE_BARANG_MESSAGE,
  IMPORT_HEADER_ALIASES,
  LEGACY_BARANG_STATUS_FILTERS,
  MAX_LIMIT,
  normalizeBarangIdentity,
  statusMetadataFor,
};
