const express = require('express');
const { authenticate, requireRole } = require('../middleware/auth.middleware');
const {
  listServis,
  getServisById,
  getTandaTerima,
  createServis,
  listServisLogs,
} = require('../controllers/servis.controller');

const router = express.Router();

router.use(authenticate);

router.get('/', requireRole('APPROVER', 'ADMIN', 'KASIR', 'TEKNISI'), listServis);
router.post('/', requireRole('ADMIN'), createServis);

router.get('/:id/tanda-terima', requireRole('APPROVER', 'ADMIN', 'KASIR', 'TEKNISI'), getTandaTerima);
router.get('/:id/log', requireRole('APPROVER'), listServisLogs);
router.get('/:id', requireRole('APPROVER', 'ADMIN', 'KASIR', 'TEKNISI'), getServisById);

module.exports = router;
