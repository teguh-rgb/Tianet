const express = require('express');
const { authenticate } = require('../middleware/auth.middleware');
const {
  barangMasuk,
  barangKeluar,
  riwayatPergerakanStok,
} = require('../controllers/stok.controller');

const router = express.Router();

router.use(authenticate);
router.post('/barang-masuk', barangMasuk);
router.post('/barang-keluar', barangKeluar);
router.get('/pergerakan', riwayatPergerakanStok);

module.exports = router;
