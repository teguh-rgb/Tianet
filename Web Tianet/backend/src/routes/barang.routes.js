const express = require('express');
const multer = require('multer');
const { authenticate, requireRole } = require('../middleware/auth.middleware');
const { HttpError } = require('../utils/http-error');
const {
  listBarang,
  getBarangById,
  createBarang,
  updateBarang,
  listBarangLogs,
  downloadImportTemplate,
  importBarang,
  createPengajuanHapus,
  listPengajuanHapus,
  reviewPengajuanHapus,
} = require('../controllers/barang.controller');

const MAX_EXCEL_BYTES = 5 * 1024 * 1024;
const EXCEL_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_EXCEL_BYTES },
  fileFilter(request, file, callback) {
    const filename = (file.originalname || '').toLowerCase();
    if (filename && !filename.endsWith('.xlsx')) {
      return callback(new HttpError(400, 'Format file harus .xlsx.'));
    }
    if (file.mimetype !== EXCEL_MIME_TYPE) {
      return callback(new HttpError(400, 'Tipe file harus Excel (.xlsx).'));
    }
    return callback(null, true);
  },
});

function uploadExcelFile(request, response, next) {
  upload.single('file')(request, response, (error) => {
    if (!error) return next();
    if (error instanceof HttpError) return next(error);
    if (error instanceof multer.MulterError) {
      if (error.code === 'LIMIT_FILE_SIZE') {
        return next(new HttpError(400, 'Ukuran file Excel maksimal 5 MB.'));
      }
      if (error.code === 'LIMIT_UNEXPECTED_FILE') {
        return next(new HttpError(400, 'Gunakan field "file" untuk mengunggah file Excel (.xlsx).'));
      }
      return next(new HttpError(400, 'File unggahan tidak valid.'));
    }
    return next(error);
  });
}

const router = express.Router();

router.use(authenticate);

// Route statis harus didaftarkan sebelum route dinamis /:id.
router.get('/impor/template', requireRole('ADMIN'), downloadImportTemplate);
router.post('/impor', requireRole('ADMIN'), uploadExcelFile, importBarang);
router.get('/pengajuan-hapus', requireRole('APPROVER', 'ADMIN'), listPengajuanHapus);
router.patch('/pengajuan-hapus/:pengajuanId', requireRole('APPROVER'), reviewPengajuanHapus);

router.get('/', requireRole('APPROVER', 'ADMIN', 'KASIR', 'TEKNISI'), listBarang);
router.post('/', requireRole('ADMIN'), createBarang);

router.get('/:id/log', requireRole('APPROVER'), listBarangLogs);
router.post('/:id/pengajuan-hapus', requireRole('ADMIN'), createPengajuanHapus);
router.get('/:id', requireRole('APPROVER', 'ADMIN', 'KASIR', 'TEKNISI'), getBarangById);
router.put('/:id', requireRole('ADMIN'), updateBarang);
router.patch('/:id', requireRole('ADMIN'), updateBarang);

module.exports = router;
