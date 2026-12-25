import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import { httpError } from '../common/http.js';
import { PrismaService } from '../database/prisma.service.js';

const entity = 'billing-monitor';
const route = '/billing-monitor';

@Injectable()
export class BillingMonitorAccess {
  constructor(private readonly prisma: PrismaService) {}

  async forUser(userId: string) {
    const assignments = await this.prisma.rolePermission.findMany({
      where: {
        role: { users: { some: { id: userId, isActive: true } } },
        permission: { entity, route, action: { in: ['view', 'read', 'write'] } },
      },
      select: { permission: { select: { action: true } } },
    });
    return {
      view: assignments.some(({ permission }) => permission.action === 'view'),
      read: assignments.some(({ permission }) => permission.action === 'read'),
      write: assignments.some(({ permission }) => permission.action === 'write'),
    };
  }
}

@Injectable()
export class BillingMonitorGuard implements CanActivate {
  constructor(private readonly access: BillingMonitorAccess) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: { id: string } }>();
    if (!request.user) {
      throw httpError(HttpStatus.UNAUTHORIZED, 'Authentication required');
    }
    const permissions = await this.access.forUser(request.user.id);
    const allowed =
      request.method === 'GET'
        ? permissions.read
        : ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method) &&
          permissions.read &&
          permissions.write;
    if (!allowed) throw httpError(HttpStatus.FORBIDDEN, 'Access denied');
    return true;
  }
}
