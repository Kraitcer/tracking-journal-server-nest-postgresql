import { RolesPermissionsService } from './roles-permissions.service.js';
import { PrismaService } from '../database/prisma.service.js';

describe('RolesPermissionsService', () => {
  const role = {
    findMany: vi.fn(),
    findUnique: vi.fn(),
    update: vi.fn(),
    deleteMany: vi.fn(),
  };
  const permission = {
    findMany: vi.fn(),
    findUnique: vi.fn(),
    delete: vi.fn(),
    update: vi.fn(),
  };
  const prisma = {
    role,
    permission,
    $transaction: vi.fn(),
  };
  const service = new RolesPermissionsService(
    prisma as unknown as PrismaService,
  );

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('refuses to delete a permission assigned to a role', async () => {
    permission.findUnique.mockResolvedValue({
      id: 'permission-1',
      _count: { roles: 1 },
    });

    await expect(
      service.removePermission('permission-1'),
    ).rejects.toMatchObject({ status: 409 });
    expect(permission.delete).not.toHaveBeenCalled();
  });

  it('rejects a reorder that omits an existing role', async () => {
    role.findMany.mockResolvedValue([{ id: 'role-1' }, { id: 'role-2' }]);

    await expect(
      service.reorderRoles({ ids: ['role-1'] }),
    ).rejects.toMatchObject({ status: 400 });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('persists role order transactionally', async () => {
    role.findMany.mockResolvedValue([{ id: 'role-1' }, { id: 'role-2' }]);
    role.update.mockResolvedValue({});
    prisma.$transaction.mockResolvedValue([]);

    await expect(
      service.reorderRoles({ ids: ['role-2', 'role-1'] }),
    ).resolves.toEqual({ message: 'Order updated' });
    expect(prisma.$transaction).toHaveBeenCalledOnce();
    expect(role.update).toHaveBeenNthCalledWith(1, {
      where: { id: 'role-2' },
      data: { sortOrder: 0 },
    });
    expect(role.update).toHaveBeenNthCalledWith(2, {
      where: { id: 'role-1' },
      data: { sortOrder: 1 },
    });
  });

  it('refuses to delete a role assigned to a user', async () => {
    role.findUnique.mockResolvedValue({
      id: 'guest',
      _count: { users: 2 },
    });

    await expect(service.removeRole('guest')).rejects.toMatchObject({
      status: 409,
    });
    expect(role.deleteMany).not.toHaveBeenCalled();
  });
});
