const express = require('express');
const { authenticate, requireRole } = require('../middleware/auth.middleware');
const {
  listKategori,
  listMerek,
  listSatuan,
  listLokasi,
} = require('../controllers/master.controller');

const router = express.Router();
const masterAccess = [authenticate, requireRole('ADMIN', 'APPROVER')];

router.get('/kategori', ...masterAccess, listKategori);
router.get('/merek', ...masterAccess, listMerek);
router.get('/satuan', ...masterAccess, listSatuan);
router.get('/lokasi', ...masterAccess, listLokasi);

module.exports = router;
