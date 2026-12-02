const express = require('express');
const {
  authenticate,
  optionalAuthenticate,
} = require('../middleware/auth.middleware');
const {
  login,
  currentUser,
  logout,
} = require('../controllers/auth.controller');

const router = express.Router();

router.post('/login', login);
router.get('/me', authenticate, currentUser);
router.post('/logout', optionalAuthenticate, logout);

module.exports = router;
