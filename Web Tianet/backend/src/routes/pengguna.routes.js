const express = require('express');
const { authenticate, requireRole } = require('../middleware/auth.middleware');
const {
  listUsers,
  createUser,
  updateUser,
  resetPassword,
} = require('../controllers/pengguna.controller');

const router = express.Router();

router.use(authenticate, requireRole('APPROVER'));
router.get('/', listUsers);
router.post('/', createUser);
router.patch('/:id', updateUser);
router.patch('/:id/password', resetPassword);

module.exports = router;
