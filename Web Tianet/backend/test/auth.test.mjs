import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../src/app.js';
import { requireRoles } from '../src/middleware/auth.middleware.js';
import { hideCostPriceForTechnician } from '../src/middleware/hide-cost-price.middleware.js';
import { hashPassword, isValidPassword, verifyPassword } from '../src/utils/password.js';
import { logActivity } from '../src/utils/activity-log.js';

const user = {
  id: 'user-1',
  nama: 'Teknisi Uji',
  username: 'teknisi',
  kataSandiHash: '',
  aktif: true,
  peran: [{ peran: { kode: 'TEKNISI', nama: 'Teknisi' } }],
};

const prisma = {
  pengguna: {
    findUnique: vi.fn(async () => user),
  },
  logAktivitas: {
    create: vi.fn(async ({ data }) => ({ id: 'log-1', ...data })),
  },
};

describe('password utilities', () => {
  it('enforces bcrypt byte limits and verifies generated hashes', async () => {
    expect(isValidPassword('short')).toBe(false);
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
    user.kataSandiHash = await hashPassword('CorrectHorse12!');
    prisma.pengguna.findUnique.mockResolvedValue(user);
    prisma.logAktivitas.create.mockClear();
    app.locals.prisma = prisma;
  });

  it('sets an httpOnly eight-hour session cookie and exposes no password hash', async () => {
    const agent = request.agent(app);
    const login = await agent
      .post('/api/auth/login')
      .send({ username: 'teknisi', password: 'CorrectHorse12!' });

    expect(login.status).toBe(200);
    expect(login.body.pengguna).toEqual({
      id: 'user-1',
      nama: 'Teknisi Uji',
      username: 'teknisi',
      peran: [{ kode: 'TEKNISI', nama: 'Teknisi' }],
    });
    expect(login.headers['set-cookie'][0]).toContain('HttpOnly');
    expect(login.headers['set-cookie'][0]).toContain('Max-Age=28800');

    const currentUser = await agent.get('/api/auth/me');
    expect(currentUser.status).toBe(200);
    expect(currentUser.body.pengguna.id).toBe('user-1');
    expect(prisma.logAktivitas.create).toHaveBeenCalledWith({
      data: {
        penggunaId: 'user-1',
        aksi: 'LOGIN',
        entitas: 'Pengguna',
        entitasId: 'user-1',
      },
    });
  });

  it('rejects invalid credentials and unauthenticated session requests', async () => {
    const invalidRequest = await request(app)
      .post('/api/auth/login')
      .send({ username: 'teknisi' });
    expect(invalidRequest.status).toBe(400);

    const invalidLogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'teknisi', password: 'WrongPassword12!' });
    expect(invalidLogin.status).toBe(401);

    const missingSession = await request(app).get('/api/auth/me');
    expect(missingSession.status).toBe(401);
  });

  it('logs out and clears the session cookie', async () => {
    const agent = request.agent(app);
    await agent.post('/api/auth/login').send({
      username: 'teknisi',
      password: 'CorrectHorse12!',
    });

    const logout = await agent.post('/api/auth/logout');
    expect(logout.status).toBe(204);
    expect(logout.headers['set-cookie'][0]).toContain('tianet_session=;');
    expect(prisma.logAktivitas.create).toHaveBeenCalledTimes(2);
  });
});

describe('authorization and sensitive response filtering', () => {
  it('returns 403 when an authenticated user lacks the required role', () => {
    const response = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn(),
    };
    const next = vi.fn();

    requireRoles('ADMIN')({
      user: { peran: [{ kode: 'TEKNISI' }] },
    }, response, next);

    expect(response.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it('removes hargaModal from technician JSON responses but preserves it for other roles', async () => {
    const responseApp = express();
    responseApp.use((req, res, next) => {
      req.user = { peran: [{ kode: req.get('x-role') || 'TEKNISI' }] };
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
