const express = require('express');
const { authenticate, requireRole } = require('../middleware/auth.middleware');
const {
  barangMasuk,
  barangKeluar,
  riwayatPergerakanStok,
} = require('../controllers/stok.controller');

const router = express.Router();

router.use(authenticate);
router.post('/barang-masuk', requireRole('ADMIN'), barangMasuk);
router.post('/barang-keluar', requireRole('ADMIN'), barangKeluar);
router.get('/pergerakan', requireRole('ADMIN', 'APPROVER'), riwayatPergerakanStok);

module.exports = router;
