const express = require('express');
const { authenticate, requireRole } = require('../middleware/auth.middleware');
const { listLogs } = require('../controllers/log.controller');

const router = express.Router();

router.use(authenticate, requireRole('APPROVER'));
router.get('/', listLogs);

module.exports = router;
