const ExcelJS = require('exceljs');
const { HttpError } = require('../utils/http-error');

const KONDISI_VALUES = ['BARU', 'SECOND', 'KANIBALAN', 'RUSAK'];

const TEMPLATE_COLUMNS = [
  { header: 'Kategori', key: 'kategori', width: 18 },
  { header: 'Merek', key: 'merek', width: 16 },
  { header: 'Seri', key: 'seri', width: 28 },
  { header: 'Kondisi', key: 'kondisi', width: 14 },
  { header: 'Satuan', key: 'satuan', width: 12 },
  { header: 'Lokasi', key: 'lokasi', width: 18 },
  { header: 'Status', key: 'status', width: 16 },
  { header: 'Spesifikasi', key: 'spesifikasi', width: 32 },
  { header: 'Harga Modal', key: 'hargaModal', width: 16 },
  { header: 'Harga Jual', key: 'hargaJual', width: 16 },
  { header: 'Stok', key: 'stok', width: 12 },
  { header: 'Garansi (Bulan)', key: 'garansiBulan', width: 16 },
  { header: 'Stok Minimum', key: 'stokMinimum', width: 16 },
];

const HEADER_ALIASES = {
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
};

function normalizeHeader(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function extractCellValue(cell) {
  if (!cell) return null;
  const raw = cell.value;
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'object') {
    if (Array.isArray(raw.richText)) {
      return raw.richText.map((part) => part.text || '').join('').trim();
    }
    if ('result' in raw) return raw.result;
    if ('text' in raw) return String(raw.text).trim();
    if (raw instanceof Date) return raw.toISOString();
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    return trimmed === '' ? null : trimmed;
  }
  return raw;
}

function parseNonNegativeNumber(value, label, { integerOnly = false } = {}) {
  if (value === null || value === undefined || value === '') {
    return { ok: true, value: null };
  }
  const num = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isFinite(num) || num < 0) {
    return { ok: false, error: `${label} harus berupa angka >= 0.` };
  }
  if (integerOnly && !Number.isInteger(num)) {
    return { ok: false, error: `${label} harus berupa bilangan bulat >= 0.` };
  }
  return { ok: true, value: num };
}

async function buildBarangTemplateWorkbook() {
  const workbook = new ExcelJS.Workbook();
  const dataSheet = workbook.addWorksheet('Data Barang');
  dataSheet.columns = TEMPLATE_COLUMNS;

  const headerRow = dataSheet.getRow(1);
  headerRow.font = { bold: true };
  headerRow.eachCell((cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFE2E8F0' },
    };
  });

  dataSheet.dataValidations.add('D2:D500', {
    type: 'list',
    allowBlank: false,
    formulae: [`"${KONDISI_VALUES.join(',')}"`],
  });

  const guideSheet = workbook.addWorksheet('Petunjuk');
  guideSheet.columns = [
    { header: 'Kolom', key: 'kolom', width: 20 },
    { header: 'Wajib', key: 'wajib', width: 12 },
    { header: 'Keterangan', key: 'keterangan', width: 64 },
  ];
  guideSheet.getRow(1).font = { bold: true };
  guideSheet.addRows([
    { kolom: 'Kategori', wajib: 'Ya', keterangan: 'Harus sesuai nama kategori aktif di sistem (mis. Laptop, Komponen, Aksesori).' },
    { kolom: 'Merek', wajib: 'Ya', keterangan: 'Harus sesuai nama merek aktif di sistem (mis. ASUS, Lenovo, HP).' },
    { kolom: 'Seri', wajib: 'Ya', keterangan: 'Nama atau seri barang.' },
    { kolom: 'Kondisi', wajib: 'Ya', keterangan: 'Pilih salah satu: BARU, SECOND, KANIBALAN, RUSAK.' },
    { kolom: 'Satuan', wajib: 'Ya', keterangan: 'Harus sesuai nama satuan aktif di sistem (mis. unit, meter).' },
    { kolom: 'Lokasi', wajib: 'Ya', keterangan: 'Harus sesuai nama lokasi aktif di sistem (mis. Gudang Utama, Etalase).' },
    { kolom: 'Status', wajib: 'Tidak', keterangan: 'Default TERSEDIA jika dikosongkan.' },
    { kolom: 'Spesifikasi', wajib: 'Tidak', keterangan: 'Deskripsi singkat spesifikasi barang.' },
    { kolom: 'Harga Modal', wajib: 'Tidak', keterangan: 'Angka >= 0.' },
    { kolom: 'Harga Jual', wajib: 'Ya', keterangan: 'Angka >= 0.' },
    { kolom: 'Stok', wajib: 'Tidak', keterangan: 'Angka >= 0, default 0 jika dikosongkan.' },
    { kolom: 'Garansi (Bulan)', wajib: 'Tidak', keterangan: 'Bilangan bulat >= 0.' },
    { kolom: 'Stok Minimum', wajib: 'Tidak', keterangan: 'Angka >= 0.' },
    { kolom: 'Judul Kelompok', wajib: '-', keterangan: 'Baris yang hanya mengisi kolom pertama tanpa detail barang akan dipisahkan sebagai judul kelompok.' },
  ]);

  return workbook.xlsx.writeBuffer();
}

function buildLookupMap(items) {
  const map = new Map();
  for (const item of items) {
    map.set(item.nama.trim().toLowerCase(), item);
  }
  return map;
}

function findHeaderRow(worksheet) {
  const maxScan = Math.min(worksheet.rowCount || 0, 10);
  for (let rowNumber = 1; rowNumber <= maxScan; rowNumber += 1) {
    const row = worksheet.getRow(rowNumber);
    const columnMap = new Map();
    row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
      const normalized = normalizeHeader(extractCellValue(cell));
      const mapped = HEADER_ALIASES[normalized];
      if (mapped && !columnMap.has(mapped)) {
        columnMap.set(mapped, colNumber);
      }
    });
    if (columnMap.has('seri') && columnMap.has('kategori') && columnMap.has('hargaJual')) {
      return { headerRowNumber: rowNumber, columnMap };
    }
  }
  return null;
}

function isGroupHeaderRow(rowValues) {
  const detailKeys = ['merek', 'seri', 'kondisi', 'satuan', 'lokasi', 'hargaModal', 'hargaJual', 'stok'];
  const hasDetail = detailKeys.some((key) => rowValues[key] !== null && rowValues[key] !== undefined);
  return !hasDetail && typeof rowValues.kategori === 'string' && rowValues.kategori.length > 0;
}

async function parseBarangImportWorkbook(buffer, masterData) {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer);
  } catch {
    throw new HttpError(400, 'File Excel tidak dapat dibaca atau rusak.');
  }

  const worksheet = workbook.getWorksheet('Data Barang') || workbook.worksheets[0];
  if (!worksheet) {
    throw new HttpError(400, 'Workbook Excel tidak memiliki worksheet.');
  }

  const headerInfo = findHeaderRow(worksheet);
  if (!headerInfo) {
    throw new HttpError(400, 'Format header Excel tidak dikenali. Gunakan template impor barang.');
  }

  const { headerRowNumber, columnMap } = headerInfo;
  const kategoriMap = buildLookupMap(masterData.kategori);
  const merekMap = buildLookupMap(masterData.merek);
  const satuanMap = buildLookupMap(masterData.satuan);
  const lokasiMap = buildLookupMap(masterData.lokasi);

  const validRows = [];
  const barisGagal = [];
  const barisJudulKelompok = [];

  for (let rowNumber = headerRowNumber + 1; rowNumber <= worksheet.rowCount; rowNumber += 1) {
    const row = worksheet.getRow(rowNumber);
    const raw = {};
    let hasAnyValue = false;

    for (const [field, colNumber] of columnMap.entries()) {
      const value = extractCellValue(row.getCell(colNumber));
      raw[field] = value;
      if (value !== null && value !== undefined && value !== '') {
        hasAnyValue = true;
      }
    }

    if (!hasAnyValue) continue;

    if (isGroupHeaderRow(raw)) {
      barisJudulKelompok.push({
        baris: rowNumber,
        judul: raw.kategori,
      });
      continue;
    }

    const errors = [];

    const kategoriText = raw.kategori == null ? '' : String(raw.kategori).trim();
    const merekText = raw.merek == null ? '' : String(raw.merek).trim();
    const seriText = raw.seri == null ? '' : String(raw.seri).trim();
    const kondisiText = raw.kondisi == null ? '' : String(raw.kondisi).trim().toUpperCase();
    const satuanText = raw.satuan == null ? '' : String(raw.satuan).trim();
    const lokasiText = raw.lokasi == null ? '' : String(raw.lokasi).trim();
    const statusText = raw.status == null || String(raw.status).trim() === ''
      ? 'TERSEDIA'
      : String(raw.status).trim();
    const spesifikasiText = raw.spesifikasi == null || String(raw.spesifikasi).trim() === ''
      ? null
      : String(raw.spesifikasi).trim();

    if (!kategoriText) errors.push('Kategori wajib diisi.');
    if (!merekText) errors.push('Merek wajib diisi.');
    if (!seriText) errors.push('Seri wajib diisi.');
    if (!kondisiText) {
      errors.push('Kondisi wajib diisi.');
    } else if (!KONDISI_VALUES.includes(kondisiText)) {
      errors.push(`Kondisi harus salah satu dari: ${KONDISI_VALUES.join(', ')}.`);
    }
    if (!satuanText) errors.push('Satuan wajib diisi.');
    if (!lokasiText) errors.push('Lokasi wajib diisi.');

    const kategori = kategoriText ? kategoriMap.get(kategoriText.toLowerCase()) : null;
    if (kategoriText && (!kategori || !kategori.aktif)) {
      errors.push(`Kategori "${kategoriText}" tidak ditemukan atau tidak aktif.`);
    }

    const merek = merekText ? merekMap.get(merekText.toLowerCase()) : null;
    if (merekText && (!merek || !merek.aktif)) {
      errors.push(`Merek "${merekText}" tidak ditemukan atau tidak aktif.`);
    }

    const satuan = satuanText ? satuanMap.get(satuanText.toLowerCase()) : null;
    if (satuanText && (!satuan || !satuan.aktif)) {
      errors.push(`Satuan "${satuanText}" tidak ditemukan atau tidak aktif.`);
    }

    const lokasi = lokasiText ? lokasiMap.get(lokasiText.toLowerCase()) : null;
    if (lokasiText && (!lokasi || !lokasi.aktif)) {
      errors.push(`Lokasi "${lokasiText}" tidak ditemukan atau tidak aktif.`);
    }

    const parsedHargaModal = parseNonNegativeNumber(raw.hargaModal, 'Harga Modal');
    if (!parsedHargaModal.ok) errors.push(parsedHargaModal.error);

    if (raw.hargaJual === null || raw.hargaJual === undefined || raw.hargaJual === '') {
      errors.push('Harga Jual wajib diisi.');
    }
    const parsedHargaJual = parseNonNegativeNumber(raw.hargaJual, 'Harga Jual');
    if (!parsedHargaJual.ok) errors.push(parsedHargaJual.error);

    const parsedStok = parseNonNegativeNumber(raw.stok, 'Stok');
    if (!parsedStok.ok) errors.push(parsedStok.error);

    const parsedGaransi = parseNonNegativeNumber(raw.garansiBulan, 'Garansi (Bulan)', { integerOnly: true });
    if (!parsedGaransi.ok) errors.push(parsedGaransi.error);

    const parsedStokMin = parseNonNegativeNumber(raw.stokMinimum, 'Stok Minimum');
    if (!parsedStokMin.ok) errors.push(parsedStokMin.error);

    if (errors.length > 0) {
      barisGagal.push({
        baris: rowNumber,
        seri: seriText || null,
        alasan: errors.join(' '),
      });
      continue;
    }

    validRows.push({
      baris: rowNumber,
      data: {
        kategoriId: kategori.id,
        merekId: merek.id,
        seri: seriText,
        kondisi: kondisiText,
        satuanId: satuan.id,
        lokasiId: lokasi.id,
        status: statusText,
        spesifikasi: spesifikasiText,
        hargaModal: parsedHargaModal.value,
        hargaJual: parsedHargaJual.value,
        stok: parsedStok.value ?? 0,
        garansiBulan: parsedGaransi.value,
        stokMinimum: parsedStokMin.value,
        aktif: true,
      },
    });
  }

  return {
    validRows,
    barisGagal,
    barisJudulKelompok,
  };
}

module.exports = {
  KONDISI_VALUES,
  buildBarangTemplateWorkbook,
  parseBarangImportWorkbook,
};
