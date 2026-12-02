const express = require('express');
const cookieParser = require('cookie-parser');
const healthRoutes = require('./routes/health.routes');
const authRoutes = require('./routes/auth.routes');
const { hideCostPriceForTechnician } = require('./middleware/hide-cost-price.middleware');

const app = express();

app.use(express.json());
app.use(cookieParser());
app.use(hideCostPriceForTechnician);
app.use('/api', healthRoutes);
app.use('/api/auth', authRoutes);

module.exports = app;
