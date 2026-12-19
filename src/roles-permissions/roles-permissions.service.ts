import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { type Body, httpError, joiValidate } from '../common/http.js';
import { PrismaService } from '../database/prisma.service.js';
import {
  permissionCreateSchema,
  permissionUpdateSchema,
  reorderSchema,
  roleCreateSchema,
  roleUpdateSchema,
} from './roles-permissions.schema.js';

const roleInclude = {
  permissions: { include: { permission: true } },
} satisfies Prisma.RoleInclude;

function publicRole(
  role: Prisma.RoleGetPayload<{ include: typeof roleInclude }>,
) {
  return {
    ...role,
    permissions: role.permissions.map(({ permission }) => permission),
  };
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}

@Injectable()
export class RolesPermissionsService {
  constructor(private readonly prisma: PrismaService) {}

  async findRoles() {
    const roles = await this.prisma.role.findMany({
      include: roleInclude,
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
    return roles.map(publicRole);
  }

  findPermissions() {
    return this.prisma.permission.findMany({
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
  }

  async createRole(body: Body) {
    const payload = joiValidate(roleCreateSchema, body);
    await this.assertPermissionsExist(payload.permissionIds ?? []);
    const lastRole = await this.prisma.role.aggregate({
      _max: { sortOrder: true },
    });

    try {
      const role = await this.prisma.role.create({
        data: {
          name: payload.name,
          description: payload.description || null,
          sortOrder: (lastRole._max.sortOrder ?? -1) + 1,
          permissions: {
            create: (payload.permissionIds ?? []).map(
              (permissionId: string) => ({
                permission: { connect: { id: permissionId } },
              }),
            ),
          },
        },
        include: roleInclude,
      });
      return publicRole(role);
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw httpError(HttpStatus.CONFLICT, 'Role name already exists');
      }
      throw error;
    }
  }

  async updateRole(id: string, body: Body) {
    const payload = joiValidate(roleUpdateSchema, body);
    if (payload.permissionIds !== undefined) {
      await this.assertPermissionsExist(payload.permissionIds);
    }

    try {
      const role = await this.prisma.$transaction(async (transaction) => {
        const existing = await transaction.role.findUnique({ where: { id } });
        if (!existing) throw httpError(HttpStatus.NOT_FOUND, 'Role not found');

        await transaction.role.update({
          where: { id },
          data: {
            ...(payload.name !== undefined ? { name: payload.name } : {}),
            ...(payload.description !== undefined
              ? { description: payload.description || null }
              : {}),
            ...(payload.permissionIds !== undefined
              ? {
                  permissions: {
                    deleteMany: {},
                    create: payload.permissionIds.map(
                      (permissionId: string) => ({
                        permission: { connect: { id: permissionId } },
                      }),
                    ),
                  },
                }
              : {}),
          },
          include: roleInclude,
        });

        return transaction.role.findUniqueOrThrow({
          where: { id },
          include: roleInclude,
        });
      });
      return publicRole(role);
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw httpError(HttpStatus.CONFLICT, 'Role name already exists');
      }
      throw error;
    }
  }

  async removeRole(id: string) {
    const role = await this.prisma.role.findUnique({
      where: { id },
      select: { id: true, _count: { select: { users: true } } },
    });
    if (!role) throw httpError(HttpStatus.NOT_FOUND, 'Role not found');
    if (role._count.users) {
      throw httpError(
        HttpStatus.CONFLICT,
        'Remove this role from its users before deleting it',
      );
    }
    const result = await this.prisma.role.deleteMany({ where: { id } });
    if (!result.count) throw httpError(HttpStatus.NOT_FOUND, 'Role not found');
    return { message: 'Role deleted' };
  }

  async createPermission(body: Body) {
    const payload = joiValidate(permissionCreateSchema, body);
    const lastPermission = await this.prisma.permission.aggregate({
      _max: { sortOrder: true },
    });
    try {
      return await this.prisma.permission.create({
        data: {
          entity: payload.entity,
          route: payload.route,
          action: payload.action,
          description: payload.description,
          sortOrder: (lastPermission._max.sortOrder ?? -1) + 1,
        },
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw httpError(
          HttpStatus.CONFLICT,
          'Permission with this entity, route, and action already exists',
        );
      }
      throw error;
    }
  }

  async updatePermission(id: string, body: Body) {
    const payload = joiValidate(permissionUpdateSchema, body);
    try {
      const result = await this.prisma.permission.updateMany({
        where: { id },
        data: {
          ...(payload.entity !== undefined ? { entity: payload.entity } : {}),
          ...(payload.route !== undefined ? { route: payload.route } : {}),
          ...(payload.action !== undefined ? { action: payload.action } : {}),
          ...(payload.description !== undefined
            ? { description: payload.description }
            : {}),
          updatedAt: new Date(),
        },
      });
      if (!result.count) {
        throw httpError(HttpStatus.NOT_FOUND, 'Permission not found');
      }
      return this.prisma.permission.findUniqueOrThrow({ where: { id } });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw httpError(
          HttpStatus.CONFLICT,
          'Permission with this entity, route, and action already exists',
        );
      }
      throw error;
    }
  }

  async removePermission(id: string) {
    const permission = await this.prisma.permission.findUnique({
      where: { id },
      select: { id: true, _count: { select: { roles: true } } },
    });
    if (!permission) {
      throw httpError(HttpStatus.NOT_FOUND, 'Permission not found');
    }
    if (permission._count.roles) {
      throw httpError(
        HttpStatus.CONFLICT,
        'Remove this permission from its roles before deleting it',
      );
    }
    try {
      await this.prisma.permission.delete({ where: { id } });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2003'
      ) {
        throw httpError(
          HttpStatus.CONFLICT,
          'Remove this permission from its roles before deleting it',
        );
      }
      throw error;
    }
    return { message: 'Permission deleted' };
  }

  async reorderRoles(body: Body) {
    const { ids } = joiValidate(reorderSchema, body);
    return this.reorder('role', ids);
  }

  async reorderPermissions(body: Body) {
    const { ids } = joiValidate(reorderSchema, body);
    return this.reorder('permission', ids);
  }

  private async reorder(
    model: 'role' | 'permission',
    ids: string[],
  ): Promise<{ message: string }> {
    const existingIds =
      model === 'role'
        ? (await this.prisma.role.findMany({ select: { id: true } })).map(
            ({ id }) => id,
          )
        : (await this.prisma.permission.findMany({ select: { id: true } })).map(
            ({ id }) => id,
          );
    if (
      existingIds.length !== ids.length ||
      existingIds.some((id) => !ids.includes(id))
    ) {
      throw httpError(
        HttpStatus.BAD_REQUEST,
        'Order must include every record',
      );
    }

    if (model === 'role') {
      await this.prisma.$transaction(
        ids.map((id, sortOrder) =>
          this.prisma.role.update({ where: { id }, data: { sortOrder } }),
        ),
      );
    } else {
      await this.prisma.$transaction(
        ids.map((id, sortOrder) =>
          this.prisma.permission.update({
            where: { id },
            data: { sortOrder },
          }),
        ),
      );
    }
    return { message: 'Order updated' };
  }

  private async assertPermissionsExist(permissionIds: string[]) {
    if (!permissionIds.length) return;
    const found = await this.prisma.permission.count({
      where: { id: { in: permissionIds } },
    });
    if (found !== permissionIds.length) {
      throw httpError(HttpStatus.BAD_REQUEST, 'Unknown permission ID');
    }
  }
}
