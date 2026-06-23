const express = require('express');
const cupomController = require('../controllers/cupom.controller');

const router = express.Router();

router.post('/', cupomController.receber);
router.get('/', cupomController.list);

module.exports = router;
