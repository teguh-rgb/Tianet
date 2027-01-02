const express = require('express');
const { authenticate, requireRole } = require('../middleware/auth.middleware');
const {
  listPelanggan,
  getPelangganById,
  createPelanggan,
  updatePelanggan,
  nonaktifkanPelanggan,
  listPelangganLogs,
} = require('../controllers/pelanggan.controller');

const router = express.Router();

router.use(authenticate);

router.get('/', requireRole('APPROVER', 'ADMIN', 'KASIR', 'TEKNISI'), listPelanggan);
router.post('/', requireRole('ADMIN', 'KASIR'), createPelanggan);

router.get('/:id/log', requireRole('APPROVER'), listPelangganLogs);
router.get('/:id', requireRole('APPROVER', 'ADMIN', 'KASIR', 'TEKNISI'), getPelangganById);
router.put('/:id', requireRole('ADMIN', 'KASIR'), updatePelanggan);
router.patch('/:id', requireRole('ADMIN', 'KASIR', 'APPROVER'), updatePelanggan);
router.delete('/:id', requireRole('ADMIN', 'APPROVER'), nonaktifkanPelanggan);

module.exports = router;
