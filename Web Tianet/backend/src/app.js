const express = require('express');
const cookieParser = require('cookie-parser');
const cors = require('cors');
const healthRoutes = require('./routes/health.routes');
const authRoutes = require('./routes/auth.routes');
const penggunaRoutes = require('./routes/pengguna.routes');
const peranRoutes = require('./routes/peran.routes');
const logRoutes = require('./routes/log.routes');
const stokRoutes = require('./routes/stok.routes');
const barangRoutes = require('./routes/barang.routes');
const masterRoutes = require('./routes/master.routes');
const supplierRoutes = require('./routes/supplier.routes');
const pelangganRoutes = require('./routes/pelanggan.routes');
const servisRoutes = require('./routes/servis.routes');
const { hideCostPriceForTechnician } = require('./middleware/hide-cost-price.middleware');

const app = express();

const configuredOrigins = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);
const developmentOrigins = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
];

app.use(cors({
  credentials: true,
  origin(origin, callback) {
    if (!origin) return callback(null, true);
    const allowed = configuredOrigins.length > 0
      ? configuredOrigins.includes(origin)
      : process.env.NODE_ENV === 'production'
        ? false
        : developmentOrigins.includes(origin);
    return callback(null, allowed);
  },
}));
app.use(express.json());
app.use(cookieParser());
app.use(hideCostPriceForTechnician);
app.use('/api', healthRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/pengguna', penggunaRoutes);
app.use('/api/peran', peranRoutes);
app.use('/api/log', logRoutes);
app.use('/api/stok', stokRoutes);
app.use('/api/supplier', supplierRoutes);
app.use('/api/pelanggan', pelangganRoutes);
app.use('/api/servis', servisRoutes);
app.use('/api', masterRoutes);
app.use('/api/barang', barangRoutes);
app.use((error, request, response, next) => {
  if (error && Number.isInteger(error.status) && error.pesan) {
    return response.status(error.status).json({ pesan: error.pesan });
  }

  if (error instanceof SyntaxError && error.status === 400 && 'body' in error) {
    return response.status(400).json({ pesan: 'Permintaan tidak valid.' });
  }

  console.error(error);
  return response.status(500).json({ pesan: 'Terjadi kesalahan pada server.' });
});

module.exports = app;
