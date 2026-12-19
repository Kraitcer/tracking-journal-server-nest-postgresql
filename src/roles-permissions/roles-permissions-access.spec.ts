import {
  HttpStatus,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../database/prisma.service.js';
import {
  RolesPermissionsAccess,
  RolesPermissionsGuard,
} from './roles-permissions-access.js';
import { RolesPermissionsAccessController } from './roles-permissions-access.controller.js';
import { RolesPermissionsController } from './roles-permissions.controller.js';
import { RolesPermissionsService } from './roles-permissions.service.js';

@Injectable()
class TestAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest();
    if (req.headers.authorization === 'Bearer test') {
      req.user = { id: 'user-1' };
      return true;
    }
    throw new UnauthorizedException();
  }
}

describe('roles and permissions access', () => {
  let app: INestApplication;
  const findMany = vi.fn();
  const service = {
    findRoles: vi.fn().mockReturnValue([]),
    findPermissions: vi.fn().mockReturnValue([]),
    createRole: vi.fn().mockReturnValue({}),
    updateRole: vi.fn().mockReturnValue({}),
    removeRole: vi.fn().mockReturnValue({}),
    reorderRoles: vi.fn().mockReturnValue({}),
    createPermission: vi.fn().mockReturnValue({}),
    updatePermission: vi.fn().mockReturnValue({}),
    removePermission: vi.fn().mockReturnValue({}),
    reorderPermissions: vi.fn().mockReturnValue({}),
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [
        RolesPermissionsController,
        RolesPermissionsAccessController,
      ],
      providers: [
        RolesPermissionsAccess,
        RolesPermissionsGuard,
        { provide: PrismaService, useValue: { rolePermission: { findMany } } },
        { provide: RolesPermissionsService, useValue: service },
        { provide: APP_GUARD, useClass: TestAuthGuard },
      ],
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    findMany.mockResolvedValue([]);
  });

  afterAll(async () => {
    await app.close();
  });

  function grant(...actions: string[]) {
    findMany.mockResolvedValue(
      actions.map((action) => ({ permission: { action } })),
    );
  }

  it('requires authentication even to discover access', async () => {
    await request(app.getHttpServer())
      .get('/role-access')
      .expect(HttpStatus.UNAUTHORIZED);
    await request(app.getHttpServer())
      .get('/roles-permissions/roles')
      .expect(HttpStatus.UNAUTHORIZED);
    expect(findMany).not.toHaveBeenCalled();
  });

  it('reports the current assignments and denies a guest', async () => {
    await request(app.getHttpServer())
      .get('/role-access')
      .set('Authorization', 'Bearer test')
      .expect(200, { read: false, write: false });
    await request(app.getHttpServer())
      .get('/roles-permissions/roles')
      .set('Authorization', 'Bearer test')
      .expect(403);
    expect(findMany).toHaveBeenCalledWith({
      where: {
        role: { users: { some: { id: 'user-1', isActive: true } } },
        permission: {
          entity: 'roles-permissions',
          route: '/roles-permissions',
          action: { in: ['read', 'write'] },
        },
      },
      select: { permission: { select: { action: true } } },
    });
  });

  it('permits reads but rejects every mutation for a read-only role', async () => {
    grant('read');
    for (const path of [
      '/roles-permissions/roles',
      '/roles-permissions/permissions',
    ]) {
      await request(app.getHttpServer())
        .get(path)
        .set('Authorization', 'Bearer test')
        .expect(200);
      await request(app.getHttpServer())
        .post(path)
        .set('Authorization', 'Bearer test')
        .send({})
        .expect(403);
      await request(app.getHttpServer())
        .put(`${path}/reorder`)
        .set('Authorization', 'Bearer test')
        .send({})
        .expect(403);
      await request(app.getHttpServer())
        .put(`${path}/id`)
        .set('Authorization', 'Bearer test')
        .send({})
        .expect(403);
      await request(app.getHttpServer())
        .delete(`${path}/id`)
        .set('Authorization', 'Bearer test')
        .expect(403);
    }
    expect(service.createRole).not.toHaveBeenCalled();
    expect(service.updatePermission).not.toHaveBeenCalled();
  });

  it('checks read and write independently and applies revocation immediately', async () => {
    grant('write');
    await request(app.getHttpServer())
      .get('/roles-permissions/roles')
      .set('Authorization', 'Bearer test')
      .expect(403);
    for (const path of [
      '/roles-permissions/roles',
      '/roles-permissions/permissions',
    ]) {
      await request(app.getHttpServer())
        .post(path)
        .set('Authorization', 'Bearer test')
        .send({})
        .expect(201);
      await request(app.getHttpServer())
        .put(`${path}/reorder`)
        .set('Authorization', 'Bearer test')
        .send({})
        .expect(200);
      await request(app.getHttpServer())
        .put(`${path}/id`)
        .set('Authorization', 'Bearer test')
        .send({})
        .expect(200);
      await request(app.getHttpServer())
        .delete(`${path}/id`)
        .set('Authorization', 'Bearer test')
        .expect(200);
    }
    grant('read', 'write');
    await request(app.getHttpServer())
      .get('/roles-permissions/permissions')
      .set('Authorization', 'Bearer test')
      .expect(200);
    grant();
    await request(app.getHttpServer())
      .delete('/roles-permissions/roles/id')
      .set('Authorization', 'Bearer test')
      .expect(403);
  });
});
