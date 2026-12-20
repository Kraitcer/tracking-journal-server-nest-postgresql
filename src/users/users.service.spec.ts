import bcrypt from 'bcryptjs';
import { jwtVerify } from 'jose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UsersService } from './users.service.js';

const secret = new TextEncoder().encode(
  'unit-test-secret-with-at-least-32-bytes',
);
const google = vi.hoisted(() => ({ verifyIdToken: vi.fn() }));

vi.mock('../config.js', () => ({
  appConfig: { googleClientId: 'test-client-id' },
  getJwtSecret: () => secret,
}));

vi.mock('google-auth-library', () => ({
  OAuth2Client: class {
    verifyIdToken = google.verifyIdToken;
  },
}));

describe('UsersService authentication', () => {
  const prisma = {
    user: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      aggregate: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    $transaction: vi.fn(),
    userSession: {
      create: vi.fn().mockResolvedValue({ id: 'session-1' }),
      updateMany: vi.fn(),
    },
  };
  let service: UsersService;

  beforeEach(() => {
    vi.clearAllMocks();
    prisma.userSession.create.mockResolvedValue({ id: 'session-1' });
    prisma.user.update.mockResolvedValue({});
    prisma.user.aggregate.mockResolvedValue({ _max: { sortOrder: -1 } });
    prisma.$transaction.mockImplementation((operations) =>
      Promise.all(operations),
    );
    service = new UsersService(prisma as never);
  });

  const request = {
    get: vi
      .fn()
      .mockReturnValue(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36',
      ),
    ip: '127.0.0.1',
  } as never;

  it('issues a signed JWT with issuer, audience, and a bounded lifetime', async () => {
    const password = await bcrypt.hash('correct horse battery staple', 4);
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      email: 'user@example.com',
      firstName: 'Test',
      lastName: 'User',
      isActive: true,
      password,
    });

    const result = await service.login({
      email: 'user@example.com',
      password: 'correct horse battery staple',
    }, request);
    const { payload } = await jwtVerify(result.token, secret, {
      issuer: 'tracking-journal',
      audience: 'tracking-journal-api',
    });

    expect(payload._id).toBe('user-1');
    expect(payload.sid).toBe('session-1');
    expect(payload.exp).toBeGreaterThan(payload.iat!);
    expect(payload.exp! - payload.iat!).toBeLessThanOrEqual(30 * 24 * 60 * 60);
    expect(prisma.userSession.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'user-1',
          device: 'Chrome · Windows',
          ipAddress: '127.0.0.1',
        }),
      }),
    );
  });

  it('refuses credentials for inactive users', async () => {
    const password = await bcrypt.hash('correct horse battery staple', 4);
    prisma.user.findUnique.mockResolvedValue({
      id: 'inactive-user',
      email: 'user@example.com',
      firstName: 'Test',
      lastName: 'User',
      isActive: false,
      password,
    });

    await expect(
      service.login({
        email: 'user@example.com',
        password: 'correct horse battery staple',
      }, request),
    ).rejects.toMatchObject({ status: 401 });
  });

  it('rejects legacy plaintext passwords until the database migration runs', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'legacy-user',
      email: 'user@example.com',
      firstName: 'Test',
      lastName: 'User',
      isActive: true,
      password: 'legacy-password',
    });

    await expect(
      service.login({
        email: 'user@example.com',
        password: 'legacy-password',
      }, request),
    ).rejects.toMatchObject({ status: 400 });
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('does not accept a client-selected user ID during registration', async () => {
    prisma.user.create.mockResolvedValue({
      id: 'server-generated-id',
      email: 'user@example.com',
      firstName: 'Test',
      lastName: 'User',
      profileName: '',
      isActive: true,
      role: 'cmxulnvf80001i0kbrket90eb',
    });

    const result = await service.register({
      _id: 'client-selected-id',
      email: 'user@example.com',
      password: 'correct horse battery staple',
      firstName: 'Test',
      lastName: 'User',
      profileName: 'Test User',
    }, request);

    expect(prisma.user.create.mock.calls[0][0].data).not.toHaveProperty('id');
    expect(prisma.user.create.mock.calls[0][0].data).not.toHaveProperty('role');
    expect(prisma.user.create.mock.calls[0][0].data.sortOrder).toBe(0);
    expect(result.user.id).toBe('server-generated-id');
    expect(result.user.role).toBe('cmxulnvf80001i0kbrket90eb');
  });

  it('uses the database default role when registering a Google user', async () => {
    google.verifyIdToken.mockResolvedValue({
      getPayload: () => ({
        sub: 'google-id',
        email: 'google@example.com',
        email_verified: true,
        given_name: 'Test',
        family_name: 'User',
      }),
    });
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.create.mockResolvedValue({
      id: 'google-user',
      email: 'google@example.com',
      firstName: 'Test',
      lastName: 'User',
      isActive: true,
      role: 'cmxulnvf80001i0kbrket90eb',
    });

    const result = await service.googleLogin({ idToken: 'test-token' }, request);

    expect(prisma.user.create.mock.calls[0][0].data).not.toHaveProperty('role');
    expect(prisma.user.create.mock.calls[0][0].data.sortOrder).toBe(0);
    expect(result.user.role).toBe('cmxulnvf80001i0kbrket90eb');
  });

  it('ends existing sessions when an account is deactivated', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'user-1' });
    prisma.user.update.mockResolvedValue({
      id: 'user-1',
      isActive: false,
      online: false,
    });

    await service.update('user-1', { isActive: false });

    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'user-1' },
        data: expect.objectContaining({ isActive: false, online: false }),
      }),
    );
    expect(prisma.userSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'user-1', endedAt: null },
        data: { endedAt: expect.any(Date) },
      }),
    );
  });

  it('reorders selected users before the rest of the list', async () => {
    prisma.user.findMany.mockResolvedValue([
      { id: 'user-1' },
      { id: 'user-2' },
      { id: 'user-3' },
    ]);

    await service.reorder({ ids: ['user-2', 'user-1'] });

    expect(prisma.user.update).toHaveBeenNthCalledWith(1, {
      where: { id: 'user-2' },
      data: { sortOrder: 0 },
    });
    expect(prisma.user.update).toHaveBeenNthCalledWith(2, {
      where: { id: 'user-1' },
      data: { sortOrder: 1 },
    });
    expect(prisma.user.update).toHaveBeenNthCalledWith(3, {
      where: { id: 'user-3' },
      data: { sortOrder: 2 },
    });
  });

  it('rejects reordering users outside the loaded prefix', async () => {
    prisma.user.findMany.mockResolvedValue([
      { id: 'user-1' },
      { id: 'user-2' },
      { id: 'user-3' },
    ]);

    await expect(
      service.reorder({ ids: ['user-1', 'user-3'] }),
    );

    expect(prisma.user.update).toHaveBeenNthCalledWith(1, {
      where: { id: 'user-1' },
      data: { sortOrder: 0 },
    });
    expect(prisma.user.update).toHaveBeenNthCalledWith(2, {
      where: { id: 'user-3' },
      data: { sortOrder: 1 },
    });
    expect(prisma.user.update).toHaveBeenNthCalledWith(3, {
      where: { id: 'user-2' },
      data: { sortOrder: 2 },
    });
  });

  it('rejects unknown user IDs without changing the order', async () => {
    prisma.user.findMany.mockResolvedValue([{ id: 'user-1' }]);

    await expect(
      service.reorder({ ids: ['unknown-user'] }),
    ).rejects.toMatchObject({ status: 400 });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
