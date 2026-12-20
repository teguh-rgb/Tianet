import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../src/app.js';
import { authenticate, requireRole } from '../src/middleware/auth.middleware.js';
import { hideCostPriceForTechnician } from '../src/middleware/hide-cost-price.middleware.js';
import {
  hashPassword,
  isValidPassword,
  passwordSchema,
  verifyPassword,
} from '../src/utils/password.js';
import { logActivity } from '../src/utils/activity-log.js';

const user = {
  id: 'user-1',
  nama: 'Teknisi Uji',
  username: 'teknisi',
  kataSandiHash: '',
  aktif: true,
  peran: [{ peran: { id: 'role-teknisi', kode: 'TEKNISI', nama: 'Teknisi' } }],
};

const prisma = {
  pengguna: {
    findUnique: vi.fn(async ({ where }) => {
      if (where.username && where.username !== user.username) return null;
      if (where.id && where.id !== user.id) return null;
      return user;
    }),
    update: vi.fn(async ({ data }) => {
      Object.assign(user, data);
      return user;
    }),
  },
  logAktivitas: {
    create: vi.fn(async ({ data }) => ({ id: 'log-1', ...data })),
  },
  $transaction: vi.fn(async (callback) => callback(prisma)),
};

app.get(
  '/api/auth/test-approver',
  authenticate,
  requireRole('APPROVER'),
  (request, response) => response.sendStatus(200),
);

describe('password utilities', () => {
  it('validates the minimum length and verifies bcrypt hashes', async () => {
    expect(passwordSchema.safeParse('short').success).toBe(false);
    expect(isValidPassword('é'.repeat(36))).toBe(true);
    expect(isValidPassword('é'.repeat(37))).toBe(false);

    const hash = await hashPassword('CorrectHorse12!');
    await expect(verifyPassword('CorrectHorse12!', hash)).resolves.toBe(true);
    await expect(verifyPassword('WrongPassword12!', hash)).resolves.toBe(false);
    await expect(hashPassword('short')).rejects.toThrow(TypeError);
  });
});

describe('authentication routes', () => {
  beforeEach(async () => {
    process.env.JWT_SECRET = 'test-secret-that-is-long-enough-123456';
    process.env.COOKIE_SECURE = 'false';
    user.kataSandiHash = await hashPassword('CorrectHorse12!');
    user.aktif = true;
    user.peran = [{ peran: { id: 'role-teknisi', kode: 'TEKNISI', nama: 'Teknisi' } }];
    prisma.pengguna.findUnique.mockClear();
    prisma.pengguna.update.mockClear();
    prisma.logAktivitas.create.mockClear();
    app.locals.prisma = prisma;
  });

  it('sets the sesi cookie and returns current roles without a password hash', async () => {
    const agent = request.agent(app);
    const login = await agent
      .post('/api/auth/login')
      .send({ username: 'teknisi', kataSandi: 'CorrectHorse12!' });

    expect(login.status).toBe(200);
    expect(login.body.pengguna).toEqual({
      id: 'user-1',
      nama: 'Teknisi Uji',
      peran: ['TEKNISI'],
    });
    expect(JSON.stringify(login.body)).not.toContain('kataSandiHash');
    expect(login.headers['set-cookie'][0]).toContain('sesi=');
    expect(login.headers['set-cookie'][0]).toContain('HttpOnly');
    expect(login.headers['set-cookie'][0]).toContain('SameSite=Lax');
    expect(login.headers['set-cookie'][0]).toContain('Max-Age=28800');

    const currentUser = await agent.get('/api/auth/me');
    expect(currentUser.status).toBe(200);
    expect(currentUser.body.pengguna).toEqual({
      id: 'user-1',
      nama: 'Teknisi Uji',
      username: 'teknisi',
      aktif: true,
      peran: [{ id: 'role-teknisi', kode: 'TEKNISI', nama: 'Teknisi' }],
    });
  });

  it('returns the same 401 for a wrong username, password, or inactive account', async () => {
    const wrongUsername = await request(app)
      .post('/api/auth/login')
      .send({ username: 'unknown', kataSandi: 'CorrectHorse12!' });
    const wrongPassword = await request(app)
      .post('/api/auth/login')
      .send({ username: 'teknisi', kataSandi: 'WrongPassword12!' });
    user.aktif = false;
    const inactiveAccount = await request(app)
      .post('/api/auth/login')
      .send({ username: 'teknisi', kataSandi: 'CorrectHorse12!' });

    for (const response of [wrongUsername, wrongPassword, inactiveAccount]) {
      expect(response.status).toBe(401);
      expect(response.body).toEqual({ pesan: 'Nama pengguna atau kata sandi salah.' });
    }
  });

  it('rejects invalid input and unauthenticated requests using the pesan format', async () => {
    const invalidLogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'teknisi', kataSandi: 'short' });
    expect(invalidLogin.status).toBe(400);
    expect(invalidLogin.body).toHaveProperty('pesan');

    const malformedJson = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"username":');
    expect(malformedJson.status).toBe(400);
    expect(malformedJson.body).toEqual({ pesan: 'Permintaan tidak valid.' });

    const missingSession = await request(app).get('/api/auth/me');
    expect(missingSession.status).toBe(401);
    expect(missingSession.body).toEqual({ pesan: 'Autentikasi diperlukan.' });
  });

  it('sets the Secure cookie attribute when COOKIE_SECURE is true', async () => {
    process.env.COOKIE_SECURE = 'true';
    const response = await request(app).post('/api/auth/login').send({
      username: 'teknisi',
      kataSandi: 'CorrectHorse12!',
    });

    expect(response.status).toBe(200);
    expect(response.headers['set-cookie'][0]).toContain('; Secure');
  });

  it('allows configured development frontend origins with credentialed CORS', async () => {
    const preflight = await request(app)
      .options('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'POST');

    expect(preflight.status).toBe(204);
    expect(preflight.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(preflight.headers['access-control-allow-credentials']).toBe('true');

    const denied = await request(app)
      .get('/api/auth/me')
      .set('Origin', 'https://not-allowed.example');
    expect(denied.status).toBe(401);
  });

  it('clears the sesi cookie on logout', async () => {
    const agent = request.agent(app);
    await agent.post('/api/auth/login').send({
      username: 'teknisi',
      kataSandi: 'CorrectHorse12!',
    });

    const logout = await agent.post('/api/auth/logout');
    expect(logout.status).toBe(204);
    expect(logout.headers['set-cookie'][0]).toContain('sesi=;');
    expect(prisma.logAktivitas.create).toHaveBeenCalledTimes(2);
  });

  it('changes the password, rejects the old password, and accepts the new one', async () => {
    const agent = request.agent(app);
    await agent.post('/api/auth/login').send({
      username: 'teknisi',
      kataSandi: 'CorrectHorse12!',
    });

    const samePassword = await agent.put('/api/auth/password').send({
      kataSandiLama: 'CorrectHorse12!',
      kataSandiBaru: 'CorrectHorse12!',
    });
    expect(samePassword.status).toBe(400);

    const incorrectCurrentPassword = await agent.put('/api/auth/password').send({
      kataSandiLama: 'WrongPassword12!',
      kataSandiBaru: 'NewCorrectHorse34!',
    });
    expect(incorrectCurrentPassword.status).toBe(401);

    const changed = await agent.put('/api/auth/password').send({
      kataSandiLama: 'CorrectHorse12!',
      kataSandiBaru: 'NewCorrectHorse34!',
    });
    expect(changed.status).toBe(204);

    const oldPasswordLogin = await request(app).post('/api/auth/login').send({
      username: 'teknisi',
      kataSandi: 'CorrectHorse12!',
    });
    expect(oldPasswordLogin.status).toBe(401);

    const newPasswordLogin = await request(app).post('/api/auth/login').send({
      username: 'teknisi',
      kataSandi: 'NewCorrectHorse34!',
    });
    expect(newPasswordLogin.status).toBe(200);
    expect(JSON.stringify(newPasswordLogin.body)).not.toContain('kataSandiHash');
  }, 10000);

  it('rejects a session immediately when its account is deactivated', async () => {
    const agent = request.agent(app);
    await agent.post('/api/auth/login').send({
      username: 'teknisi',
      kataSandi: 'CorrectHorse12!',
    });

    user.aktif = false;
    const currentUser = await agent.get('/api/auth/me');
    expect(currentUser.status).toBe(401);
    expect(currentUser.body).toEqual({ pesan: 'Autentikasi diperlukan.' });
  });

  it('allows any matching role and denies a technician access to the approver endpoint', async () => {
    const technician = request.agent(app);
    await technician.post('/api/auth/login').send({
      username: 'teknisi',
      kataSandi: 'CorrectHorse12!',
    });
    const denied = await technician.get('/api/auth/test-approver');
    expect(denied.status).toBe(403);
    expect(denied.body).toEqual({
      pesan: 'Anda tidak berhak mengakses fitur ini.',
    });

    user.peran = [
      { peran: { kode: 'TEKNISI', nama: 'Teknisi' } },
      { peran: { kode: 'APPROVER', nama: 'Approver' } },
    ];
    const approver = request.agent(app);
    await approver.post('/api/auth/login').send({
      username: 'teknisi',
      kataSandi: 'CorrectHorse12!',
    });
    expect((await approver.get('/api/auth/test-approver')).status).toBe(200);
  });
});

describe('authorization and sensitive response filtering', () => {
  it('returns 403 when an authenticated user lacks the required role', () => {
    const response = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn(),
    };
    const next = vi.fn();

    requireRole('ADMIN')({
      user: { peran: ['TEKNISI'] },
    }, response, next);

    expect(response.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it('removes hargaModal from technician JSON responses but preserves it for other roles', async () => {
    const responseApp = express();
    responseApp.use((req, res, next) => {
      req.user = { peran: [req.get('x-role') || 'TEKNISI'] };
      next();
    });
    responseApp.use(hideCostPriceForTechnician);
    responseApp.get('/', (req, res) => res.json({
      barang: [{ id: 'barang-1', hargaModal: 100, hargaJual: 150 }],
    }));

    const technicianResponse = await request(responseApp).get('/');
    expect(technicianResponse.body.barang[0]).toEqual({
      id: 'barang-1',
      hargaJual: 150,
    });

    const adminResponse = await request(responseApp).get('/').set('x-role', 'ADMIN');
    expect(adminResponse.body.barang[0].hargaModal).toBe(100);
  });
});

describe('activity logging helper', () => {
  it('omits absent snapshots and strips credentials from provided snapshots', async () => {
    const create = vi.fn(async ({ data }) => data);
    const logStore = { logAktivitas: { create } };

    await logActivity(logStore, {
      penggunaId: 'user-1',
      aksi: 'LOGIN',
      entitas: 'Pengguna',
      entitasId: 'user-1',
      dataSesudah: {
        nama: 'Teknisi Uji',
        kataSandiHash: 'never-log-this-hash',
        nested: { accessToken: 'never-log-this-token' },
      },
    });

    expect(create).toHaveBeenCalledWith({
      data: {
        penggunaId: 'user-1',
        aksi: 'LOGIN',
        entitas: 'Pengguna',
        entitasId: 'user-1',
        dataSesudah: {
          nama: 'Teknisi Uji',
          nested: {},
        },
      },
    });
  });
});
