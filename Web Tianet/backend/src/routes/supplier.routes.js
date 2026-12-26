const express = require('express');
const { authenticate, requireRole } = require('../middleware/auth.middleware');
const {
  listSupplier,
  getSupplierById,
  createSupplier,
  updateSupplier,
} = require('../controllers/supplier.controller');

const router = express.Router();

router.use(authenticate);
router.get('/', requireRole('ADMIN', 'APPROVER'), listSupplier);
router.get('/:id', requireRole('ADMIN', 'APPROVER'), getSupplierById);
router.post('/', requireRole('ADMIN'), createSupplier);
router.patch('/:id', requireRole('ADMIN'), updateSupplier);

module.exports = router;
