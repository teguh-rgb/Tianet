const express = require('express');
const { authenticate, requireRole } = require('../middleware/auth.middleware');
const { listRoles } = require('../controllers/peran.controller');

const router = express.Router();

router.use(authenticate, requireRole('APPROVER'));
router.get('/', listRoles);

module.exports = router;
