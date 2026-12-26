import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../src/app.js';
import { createSessionToken } from '../src/utils/session.js';
import { hashPassword } from '../src/utils/password.js';
import { hapusHargaModal } from '../src/utils/hapus-harga-modal.js';

const roles = [
  { id: 'role-approver', kode: 'APPROVER', nama: 'Approver' },
  { id: 'role-admin', kode: 'ADMIN', nama: 'Admin' },
  { id: 'role-kasir', kode: 'KASIR', nama: 'Kasir' },
  { id: 'role-teknisi', kode: 'TEKNISI', nama: 'Teknisi' },
];

let users;
let logs;
let nextUserId;

function dbUser(user) {
  if (!user) return null;
  return {
    ...user,
    peran: user.roleIds
      .map((roleId) => roles.find((role) => role.id === roleId))
      .filter(Boolean)
      .map((peran) => ({ peran })),
  };
}

function matchingLogs(where = {}) {
  return logs.filter((log) => (
    (!where.penggunaId || log.penggunaId === where.penggunaId)
    && (!where.entitas || log.entitas === where.entitas)
    && (!where.waktu?.gte || log.waktu >= where.waktu.gte)
    && (!where.waktu?.lte || log.waktu <= where.waktu.lte)
  ));
}

function createPrismaMock() {
  const prisma = {
    pengguna: {
      findUnique: vi.fn(async ({ where }) => dbUser(
        users.find((user) => (
          (where.id && user.id === where.id)
          || (where.username && user.username === where.username)
        )),
      )),
      findMany: vi.fn(async ({ where } = {}) => {
        let matched = users.map(dbUser);
        if (where?.aktif !== undefined) {
          matched = matched.filter((user) => user.aktif === where.aktif);
        }
        if (where?.OR?.length) {
          const search = where.OR[0].nama.contains.toLowerCase();
          matched = matched.filter((user) =>
            user.nama.toLowerCase().includes(search)
            || user.username.toLowerCase().includes(search),
          );
        }
        return matched;
      }),
      count: vi.fn(async () => users.filter((user) => (
        user.aktif && user.roleIds.includes('role-approver')
      )).length),
      create: vi.fn(async ({ data }) => {
        const user = {
          id: `user-${nextUserId++}`,
          ...data,
          aktif: true,
          dibuatPada: new Date(),
          diubahPada: new Date(),
          roleIds: [],
        };
        users.push(user);
        const { id, nama, username, aktif } = user;
        return { id, nama, username, aktif };
      }),
      update: vi.fn(async ({ where, data }) => {
        const user = users.find((entry) => entry.id === where.id);
        Object.assign(user, data, { diubahPada: new Date() });
        const { id, nama, username, aktif } = user;
        return { id, nama, username, aktif };
      }),
    },
    peran: {
      findMany: vi.fn(async ({ where } = {}) => (
        where?.kode?.in
          ? roles.filter((role) => where.kode.in.includes(role.kode))
          : roles
      )),
    },
    penggunaPeran: {
      createMany: vi.fn(async ({ data }) => {
        for (const assignment of data) {
          const user = users.find((entry) => entry.id === assignment.penggunaId);
          if (!user.roleIds.includes(assignment.peranId)) {
            user.roleIds.push(assignment.peranId);
          }
        }
        return { count: data.length };
      }),
      deleteMany: vi.fn(async ({ where }) => {
        const user = users.find((entry) => entry.id === where.penggunaId);
        const count = user.roleIds.length;
        user.roleIds = [];
        return { count };
      }),
    },
    logAktivitas: {
      create: vi.fn(async ({ data }) => {
        const log = { id: `log-${logs.length + 1}`, waktu: new Date(), ...data };
        logs.push(log);
        return log;
      }),
      count: vi.fn(async ({ where }) => matchingLogs(where).length),
      findMany: vi.fn(async ({ skip, take, where }) => matchingLogs(where)
        .slice()
        .reverse()
        .slice(skip, skip + take)),
    },
    $transaction: vi.fn(async (callback) => callback(prisma)),
  };
  return prisma;
}

function withSession(userId) {
  return { Cookie: `sesi=${createSessionToken(userId)}` };
}

describe('pengguna and log routes', () => {
  let prisma;
  let approverPassword;

  beforeEach(async () => {
    process.env.JWT_SECRET = 'test-secret-that-is-long-enough-123456';
    users = [
      {
        id: 'approver-1',
        nama: 'Approver',
        username: 'approver',
        kataSandiHash: '',
        aktif: true,
        dibuatPada: new Date(),
        diubahPada: new Date(),
        roleIds: ['role-approver'],
      },
      {
        id: 'teknisi-1',
        nama: 'Teknisi',
        username: 'teknisi',
        kataSandiHash: '',
        aktif: true,
        dibuatPada: new Date(),
        diubahPada: new Date(),
        roleIds: ['role-teknisi'],
      },
      {
        id: 'kasir-1',
        nama: 'Kasir',
        username: 'kasir',
        kataSandiHash: '',
        aktif: true,
        dibuatPada: new Date(),
        diubahPada: new Date(),
        roleIds: ['role-kasir'],
      },
      {
        id: 'admin-1',
        nama: 'Admin',
        username: 'admin',
        kataSandiHash: '',
        aktif: true,
        dibuatPada: new Date(),
        diubahPada: new Date(),
        roleIds: ['role-admin'],
      },
    ];
    approverPassword = 'ApproverPassword12!';
    users[0].kataSandiHash = await hashPassword(approverPassword);
    users.slice(1).forEach((user) => {
      user.kataSandiHash = '$2b$12$test-unused-hash';
    });
    logs = [];
    nextUserId = 1;
    prisma = createPrismaMock();
    app.locals.prisma = prisma;
  });

  it('only allows Approver on user and log list routes', async () => {
    for (const id of ['teknisi-1', 'kasir-1', 'admin-1']) {
      const usersResponse = await request(app)
        .get('/api/pengguna')
        .set(withSession(id));
      const logsResponse = await request(app)
        .get('/api/log')
        .set(withSession(id));
      expect(usersResponse.status).toBe(403);
      expect(usersResponse.body).toHaveProperty('pesan');
      expect(logsResponse.status).toBe(403);
      expect(logsResponse.body).toHaveProperty('pesan');
    }

    const usersResponse = await request(app)
      .get('/api/pengguna')
      .set(withSession('approver-1'));
    const logsResponse = await request(app)
      .get('/api/log')
      .set(withSession('approver-1'));
    expect(usersResponse.status).toBe(200);
    expect(logsResponse.status).toBe(200);
    expect(JSON.stringify(usersResponse.body)).not.toContain('kataSandiHash');
  });

  it('lists roles only for Approver and denies operational roles', async () => {
    const denied = await request(app)
      .get('/api/peran')
      .set(withSession('teknisi-1'));
    expect(denied.status).toBe(403);

    const allowed = await request(app)
      .get('/api/peran')
      .set(withSession('approver-1'));
    expect(allowed.status).toBe(200);
    expect(allowed.body.peran).toEqual([
      { id: 'role-approver', kode: 'APPROVER', nama: 'Approver' },
      { id: 'role-admin', kode: 'ADMIN', nama: 'Admin' },
      { id: 'role-kasir', kode: 'KASIR', nama: 'Kasir' },
      { id: 'role-teknisi', kode: 'TEKNISI', nama: 'Teknisi' },
    ]);

    const adminAllowed = await request(app)
      .get('/api/pengguna')
      .set(withSession('admin-1'));
    expect(adminAllowed.status).toBe(403);
    const adminRoleDenied = await request(app)
      .get('/api/peran')
      .set(withSession('admin-1'));
    expect(adminRoleDenied.status).toBe(403);
  });

  it('filters users by search and active status and returns role objects', async () => {
    users[1].aktif = false;

    const response = await request(app)
      .get('/api/pengguna?search=tek&aktif=false')
      .set(withSession('approver-1'));

    expect(response.status).toBe(200);
    expect(response.body.pengguna).toHaveLength(1);
    expect(response.body.pengguna[0]).toMatchObject({
      id: 'teknisi-1',
      username: 'teknisi',
      aktif: false,
      peran: [{ id: 'role-teknisi', kode: 'TEKNISI', nama: 'Teknisi' }],
    });
  });

  it('creates users with multiple roles and rejects duplicate usernames and unknown roles', async () => {
    const headers = withSession('approver-1');
    const created = await request(app)
      .post('/api/pengguna')
      .set(headers)
      .send({
        nama: 'Teknisi Admin',
        username: 'teknisi-admin',
        kataSandi: 'FirstPassword12!',
        peran: ['TEKNISI', 'ADMIN'],
      });

    expect(created.status).toBe(201);
    expect(created.body.pengguna.peran).toEqual([
      { id: 'role-teknisi', kode: 'TEKNISI', nama: 'Teknisi' },
      { id: 'role-admin', kode: 'ADMIN', nama: 'Admin' },
    ]);
    expect(JSON.stringify(created.body)).not.toContain('kataSandiHash');

    const duplicate = await request(app)
      .post('/api/pengguna')
      .set(headers)
      .send({
        nama: 'Nama Lain',
        username: 'teknisi-admin',
        kataSandi: 'FirstPassword12!',
        peran: ['TEKNISI'],
      });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body).toHaveProperty('pesan');

    const unknownRole = await request(app)
      .post('/api/pengguna')
      .set(headers)
      .send({
        nama: 'Peran Salah',
        username: 'peran-salah',
        kataSandi: 'FirstPassword12!',
        peran: ['MISTERI'],
      });
    expect(unknownRole.status).toBe(400);
    expect(unknownRole.body).toHaveProperty('pesan');
  });

  it('prevents disabling or removing the role of the last active Approver', async () => {
    const deactivate = await request(app)
      .patch('/api/pengguna/approver-1')
      .set(withSession('approver-1'))
      .send({ aktif: false });
    expect(deactivate.status).toBe(409);

    const removeRole = await request(app)
      .patch('/api/pengguna/approver-1')
      .set(withSession('approver-1'))
      .send({ peran: ['ADMIN'] });
    expect(removeRole.status).toBe(409);
    expect(users[0].aktif).toBe(true);
    expect(users[0].roleIds).toEqual(['role-approver']);
  });

  it('writes safe audit rows in each user mutation transaction and deactivated users cannot log in', async () => {
    const headers = withSession('approver-1');
    const created = await request(app)
      .post('/api/pengguna')
      .set(headers)
      .send({
        nama: 'Akun Baru',
        username: 'akun-baru',
        kataSandi: 'InitialPassword12!',
        peran: ['TEKNISI', 'KASIR'],
      });
    const createdId = created.body.pengguna.id;

    const changed = await request(app)
      .patch(`/api/pengguna/${createdId}`)
      .set(headers)
      .send({ nama: 'Nama Diubah', peran: ['TEKNISI'] });
    expect(changed.status).toBe(200);

    const disabled = await request(app)
      .patch(`/api/pengguna/${createdId}`)
      .set(headers)
      .send({ aktif: false });
    expect(disabled.status).toBe(200);

    const reset = await request(app)
      .patch(`/api/pengguna/${createdId}/password`)
      .set(headers)
      .send({ kataSandiBaru: 'ResetPassword34!' });
    expect(reset.status).toBe(204);

    expect(logs).toHaveLength(4);
    expect(logs.map((log) => log.aksi)).toEqual([
      'BUAT_PENGGUNA',
      'UBAH_PENGGUNA',
      'NONAKTIFKAN_PENGGUNA',
      'RESET_KATA_SANDI',
    ]);
    expect(JSON.stringify(logs.map(({ dataSebelum, dataSesudah }) => ({
      dataSebelum,
      dataSesudah,
    })))).not.toMatch(/kataSandi(Hash)?|password/i);

    const inactiveLogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'akun-baru', kataSandi: 'ResetPassword34!' });
    expect(inactiveLogin.status).toBe(401);
    expect(prisma.$transaction).toHaveBeenCalledTimes(4);
  });

  it('filters log rows and returns pagination metadata', async () => {
    logs = [
      {
        id: 'log-a',
        waktu: new Date('2026-12-10T12:00:00.000Z'),
        penggunaId: 'approver-1',
        aksi: 'UBAH',
        entitas: 'Pengguna',
        entitasId: 'teknisi-1',
      },
      {
        id: 'log-b',
        waktu: new Date('2026-12-11T12:00:00.000Z'),
        penggunaId: 'admin-1',
        aksi: 'UBAH',
        entitas: 'Barang',
        entitasId: 'barang-1',
      },
    ];
    const response = await request(app)
      .get('/api/log?penggunaId=approver-1&entitas=Pengguna&tanggalMulai=2026-12-10&tanggalAkhir=2026-12-10&page=1&limit=1')
      .set(withSession('approver-1'));

    expect(response.status).toBe(200);
    expect(response.body.log).toHaveLength(1);
    expect(response.body.log[0].id).toBe('log-a');
    expect(response.body.paginasi).toEqual({
      halaman: 1,
      batas: 1,
      total: 1,
      totalHalaman: 1,
    });
  });
});

describe('hapusHargaModal', () => {
  const item = { id: 'barang-1', hargaModal: 100, hargaJual: 150, laba: 50 };

  it('removes cost and profit whenever user holds TEKNISI role', () => {
    expect(hapusHargaModal({ peran: ['TEKNISI'] }, item)).toEqual({
      id: 'barang-1',
      hargaJual: 150,
    });
    expect(hapusHargaModal({ peran: ['TEKNISI', 'ADMIN'] }, item)).toEqual({
      id: 'barang-1',
      hargaJual: 150,
    });
    expect(hapusHargaModal({ peran: ['ADMIN'] }, item)).toEqual(item);
    expect(item.hargaModal).toBe(100);
  });
});
