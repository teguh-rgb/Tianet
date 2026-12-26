const ExcelJS = require('exceljs');
const {
  DUPLICATE_BARANG_MESSAGE,
  IMPORT_HEADER_ALIASES,
  normalizeBarangIdentity,
} = require('../config/barang-policy');
const { HttpError } = require('../utils/http-error');
const { isValidNonNegativeDecimal } = require('../utils/decimal-validation');

const KONDISI_VALUES = ['BARU', 'SECOND', 'KANIBALAN', 'RUSAK'];
const MAX_IMPORT_ROWS = 5000;
const MAX_UNCOMPRESSED_BYTES = 64 * 1024 * 1024;
const MAX_ARCHIVE_ENTRIES = 1024;
const REQUIRED_IMPORT_COLUMNS = [
  'kategori',
  'merek',
  'seri',
  'kondisi',
  'satuan',
  'lokasi',
  'hargaJual',
];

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

function parseNonNegativeNumber(value, label, { integerOnly = false, precision, scale } = {}) {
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
  if (integerOnly && num > 2147483647) {
    return { ok: false, error: `${label} melebihi batas maksimum sistem.` };
  }
  if (precision && !isValidNonNegativeDecimal(num, precision, scale)) {
    return { ok: false, error: `${label} melebihi presisi maksimum ${precision} digit dengan ${scale} angka desimal.` };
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

  const guideSheet = workbook.addWorksheet('Panduan & Contoh');
  guideSheet.columns = TEMPLATE_COLUMNS.map(({ key, width }) => ({ key, width }));
  guideSheet.mergeCells(1, 1, 1, TEMPLATE_COLUMNS.length);
  guideSheet.getCell(1, 1).value = 'Panduan & Contoh Pengisian Data Barang';
  guideSheet.getCell(1, 1).font = { bold: true, size: 14 };
  guideSheet.mergeCells(2, 1, 2, TEMPLATE_COLUMNS.length);
  guideSheet.getCell(2, 1).value = 'Isi data pada Sheet "Data Barang". Contoh di bawah hanya ilustrasi; sesuaikan nama master dengan data aktif di sistem.';
  guideSheet.getCell(2, 1).alignment = { wrapText: true };
  guideSheet.addRow([]);
  guideSheet.addRow(TEMPLATE_COLUMNS.map(({ header }) => header));
  guideSheet.getRow(4).font = { bold: true };
  guideSheet.addRows([
    ['Jaringan', 'TP-Link', 'Archer C6', 'BARU', 'unit', 'Gudang Utama', 'TERSEDIA', 'Router Wi-Fi dual-band AC1200', 450000, 599000, 4, 12, 1],
    ['Jaringan', 'Vention', 'Kabel LAN CAT6 10 m', 'BARU', 'pcs', 'Gudang Utama', 'TERSEDIA', 'Kabel Ethernet CAT6 panjang 10 meter', 45000, 69000, 20, 0, 5],
    ['Jaringan', 'TP-Link', 'TL-SG1008D', 'BARU', 'unit', 'Etalase', 'TERSEDIA', 'Switch Gigabit 8 port', 235000, 319000, 6, 12, 2],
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
    let hasDuplicateColumn = false;
    row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
      const normalized = normalizeHeader(extractCellValue(cell));
      const mapped = IMPORT_HEADER_ALIASES[normalized];
      if (mapped && !columnMap.has(mapped)) {
        columnMap.set(mapped, colNumber);
      } else if (mapped) {
        hasDuplicateColumn = true;
      }
    });
    if (!hasDuplicateColumn && REQUIRED_IMPORT_COLUMNS.every((field) => columnMap.has(field))) {
      return { headerRowNumber: rowNumber, columnMap };
    }
  }
  return null;
}

function validateWorkbookArchive(buffer) {
  const endOfCentralDirectorySignature = 0x06054b50;
  const centralDirectorySignature = 0x02014b50;
  const localFileSignature = 0x04034b50;
  const minimumEndRecordSize = 22;
  const searchStart = Math.max(0, buffer.length - minimumEndRecordSize - 0xffff);
  let endOffset = -1;

  for (let offset = buffer.length - minimumEndRecordSize; offset >= searchStart; offset -= 1) {
    if (
      buffer.readUInt32LE(offset) === endOfCentralDirectorySignature
      && offset + minimumEndRecordSize + buffer.readUInt16LE(offset + 20) === buffer.length
    ) {
      endOffset = offset;
      break;
    }
  }

  if (endOffset < 0) {
    throw new HttpError(400, 'File Excel tidak dapat dibaca atau rusak.');
  }

  const diskNumber = buffer.readUInt16LE(endOffset + 4);
  const centralDirectoryDisk = buffer.readUInt16LE(endOffset + 6);
  const entriesOnDisk = buffer.readUInt16LE(endOffset + 8);
  const entryCount = buffer.readUInt16LE(endOffset + 10);
  const centralDirectorySize = buffer.readUInt32LE(endOffset + 12);
  const centralDirectoryOffset = buffer.readUInt32LE(endOffset + 16);
  const centralDirectoryEnd = centralDirectoryOffset + centralDirectorySize;

  if (
    diskNumber !== 0
    || centralDirectoryDisk !== 0
    || entriesOnDisk !== entryCount
    || entryCount === 0
    || entryCount > MAX_ARCHIVE_ENTRIES
    || entryCount === 0xffff
    || centralDirectorySize === 0xffffffff
    || centralDirectoryOffset === 0xffffffff
    || centralDirectoryEnd !== endOffset
  ) {
    throw new HttpError(400, 'Struktur file Excel tidak didukung atau rusak.');
  }

  let totalUncompressedBytes = 0;
  let entryOffset = centralDirectoryOffset;

  for (let entryIndex = 0; entryIndex < entryCount; entryIndex += 1) {
    if (
      entryOffset + 46 > centralDirectoryEnd
      || buffer.readUInt32LE(entryOffset) !== centralDirectorySignature
    ) {
      throw new HttpError(400, 'Struktur file Excel tidak didukung atau rusak.');
    }

    const compressedSize = buffer.readUInt32LE(entryOffset + 20);
    const uncompressedSize = buffer.readUInt32LE(entryOffset + 24);
    const filenameLength = buffer.readUInt16LE(entryOffset + 28);
    const extraLength = buffer.readUInt16LE(entryOffset + 30);
    const commentLength = buffer.readUInt16LE(entryOffset + 32);
    const localFileOffset = buffer.readUInt32LE(entryOffset + 42);
    const nextEntryOffset = entryOffset + 46 + filenameLength + extraLength + commentLength;

    if (
      compressedSize === 0xffffffff
      || uncompressedSize === 0xffffffff
      || nextEntryOffset > centralDirectoryEnd
      || localFileOffset + 30 > centralDirectoryOffset
      || buffer.readUInt32LE(localFileOffset) !== localFileSignature
    ) {
      throw new HttpError(400, 'Struktur file Excel tidak didukung atau rusak.');
    }

    const localFilenameLength = buffer.readUInt16LE(localFileOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localFileOffset + 28);
    if (localFileOffset + 30 + localFilenameLength + localExtraLength + compressedSize > centralDirectoryOffset) {
      throw new HttpError(400, 'Struktur file Excel tidak didukung atau rusak.');
    }

    totalUncompressedBytes += uncompressedSize;
    if (totalUncompressedBytes > MAX_UNCOMPRESSED_BYTES) {
      throw new HttpError(400, 'Isi file Excel hasil ekstrak maksimal 64 MB.');
    }

    entryOffset = nextEntryOffset;
  }

  if (entryOffset !== centralDirectoryEnd) {
    throw new HttpError(400, 'Struktur file Excel tidak didukung atau rusak.');
  }
}

function isGroupHeaderRow(rowValues) {
  const detailKeys = ['merek', 'seri', 'kondisi', 'satuan', 'lokasi', 'hargaModal', 'hargaJual', 'stok'];
  const hasDetail = detailKeys.some((key) => rowValues[key] !== null && rowValues[key] !== undefined);
  return !hasDetail && typeof rowValues.kategori === 'string' && rowValues.kategori.length > 0;
}

async function parseBarangImportWorkbook(buffer, masterData) {
  validateWorkbookArchive(buffer);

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
  if (worksheet.rowCount - headerRowNumber > MAX_IMPORT_ROWS) {
    throw new HttpError(400, `File Excel maksimal ${MAX_IMPORT_ROWS} baris data.`);
  }
  const kategoriMap = buildLookupMap(masterData.kategori);
  const merekMap = buildLookupMap(masterData.merek);
  const satuanMap = buildLookupMap(masterData.satuan);
  const lokasiMap = buildLookupMap(masterData.lokasi);

  const validRows = [];
  const barisGagal = [];
  const barisJudulKelompok = [];
  const knownBarangIdentities = new Set(
    (masterData.barangAktif || []).map((barang) => normalizeBarangIdentity(barang)),
  );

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
    if (statusText.length > 64) errors.push('Status maksimal 64 karakter.');
    const spesifikasiText = raw.spesifikasi == null || String(raw.spesifikasi).trim() === ''
      ? null
      : String(raw.spesifikasi).trim();
    if (spesifikasiText && spesifikasiText.length > 2000) {
      errors.push('Spesifikasi maksimal 2000 karakter.');
    }

    if (!kategoriText) errors.push('Kategori wajib diisi.');
    if (!merekText) errors.push('Merek wajib diisi.');
    if (!seriText) errors.push('Seri wajib diisi.');
    if (seriText.length > 191) errors.push('Seri maksimal 191 karakter.');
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

    const parsedHargaModal = parseNonNegativeNumber(raw.hargaModal, 'Harga Modal', {
      precision: 14,
      scale: 2,
    });
    if (!parsedHargaModal.ok) errors.push(parsedHargaModal.error);

    if (raw.hargaJual === null || raw.hargaJual === undefined || raw.hargaJual === '') {
      errors.push('Harga Jual wajib diisi.');
    }
    const parsedHargaJual = parseNonNegativeNumber(raw.hargaJual, 'Harga Jual', {
      precision: 14,
      scale: 2,
    });
    if (!parsedHargaJual.ok) errors.push(parsedHargaJual.error);

    const parsedStok = parseNonNegativeNumber(raw.stok, 'Stok', {
      precision: 14,
      scale: 3,
    });
    if (!parsedStok.ok) errors.push(parsedStok.error);

    const parsedGaransi = parseNonNegativeNumber(raw.garansiBulan, 'Garansi (Bulan)', {
      integerOnly: true,
    });
    if (!parsedGaransi.ok) errors.push(parsedGaransi.error);

    const parsedStokMin = parseNonNegativeNumber(raw.stokMinimum, 'Stok Minimum', {
      precision: 14,
      scale: 3,
    });
    if (!parsedStokMin.ok) errors.push(parsedStokMin.error);

    if (errors.length > 0) {
      barisGagal.push({
        baris: rowNumber,
        seri: seriText || null,
        alasan: errors.join(' '),
      });
      continue;
    }

    const data = {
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
    };
    const identity = normalizeBarangIdentity(data);
    if (knownBarangIdentities.has(identity)) {
      barisGagal.push({
        baris: rowNumber,
        seri: seriText || null,
        alasan: DUPLICATE_BARANG_MESSAGE,
      });
      continue;
    }

    knownBarangIdentities.add(identity);
    validRows.push({
      baris: rowNumber,
      data,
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
