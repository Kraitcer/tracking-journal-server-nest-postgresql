import {
  HttpStatus,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
  type INestApplication,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaService } from '../database/prisma.service.js';
import { BillingMonitorAccessController } from './billing-monitor-access.controller.js';
import { BillingMonitorAccess, BillingMonitorGuard } from './billing-monitor.access.js';
import { BillingMonitorController } from './billing-monitor.controller.js';
import { BillingMonitorService } from './billing-monitor.service.js';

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

describe('billing monitor access', () => {
  let app: INestApplication;
  const findMany = vi.fn();
  const service = {
    findMonitor: vi.fn().mockReturnValue({}),
    findPricingRoles: vi.fn().mockReturnValue([]),
    syncAiHere: vi.fn().mockReturnValue({}),
    updatePricingRules: vi.fn().mockReturnValue({}),
    deletePricingRule: vi.fn().mockReturnValue([]),
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [BillingMonitorController, BillingMonitorAccessController],
      providers: [
        BillingMonitorAccess,
        BillingMonitorGuard,
        { provide: PrismaService, useValue: { rolePermission: { findMany } } },
        { provide: BillingMonitorService, useValue: service },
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

  it('requires authentication to discover access or read billing', async () => {
    await request(app.getHttpServer()).get('/billing-access').expect(HttpStatus.UNAUTHORIZED);
    await request(app.getHttpServer()).get('/billing-monitor').expect(HttpStatus.UNAUTHORIZED);
    expect(findMany).not.toHaveBeenCalled();
  });

  it('reports page access separately and denies data to a page-only user', async () => {
    grant('view');
    await request(app.getHttpServer())
      .get('/billing-access')
      .set('Authorization', 'Bearer test')
      .expect(200, { view: true, read: false, write: false });
    expect(findMany).toHaveBeenCalledWith({
      where: {
        role: { users: { some: { id: 'user-1', isActive: true } } },
        permission: {
          entity: 'billing-monitor',
          route: '/billing-monitor',
          action: { in: ['view', 'read', 'write'] },
        },
      },
      select: { permission: { select: { action: true } } },
    });
    await request(app.getHttpServer())
      .get('/billing-monitor')
      .set('Authorization', 'Bearer test')
      .expect(403);
    await request(app.getHttpServer())
      .get('/billing-monitor/roles')
      .set('Authorization', 'Bearer test')
      .expect(403);
    expect(service.findMonitor).not.toHaveBeenCalled();
  });

  it('allows data reads only with read permission and blocks updates', async () => {
    grant('view', 'read');
    await request(app.getHttpServer())
      .get('/billing-monitor')
      .set('Authorization', 'Bearer test')
      .expect(200);
    await request(app.getHttpServer())
      .get('/billing-monitor/roles')
      .set('Authorization', 'Bearer test')
      .expect(200, []);
    await request(app.getHttpServer())
      .post('/billing-monitor/sync')
      .set('Authorization', 'Bearer test')
      .expect(403);
    await request(app.getHttpServer())
      .put('/billing-monitor/pricing-rules')
      .set('Authorization', 'Bearer test')
      .send({})
      .expect(403);
    await request(app.getHttpServer())
      .delete('/billing-monitor/pricing-rules/rule-1')
      .set('Authorization', 'Bearer test')
      .expect(403);
    expect(service.syncAiHere).not.toHaveBeenCalled();
    expect(service.updatePricingRules).not.toHaveBeenCalled();
  });

  it('requires read and write for mutations and enforces revocation', async () => {
    grant('write');
    await request(app.getHttpServer())
      .post('/billing-monitor/sync')
      .set('Authorization', 'Bearer test')
      .expect(403);
    await request(app.getHttpServer())
      .put('/billing-monitor/pricing-rules')
      .set('Authorization', 'Bearer test')
      .send({})
      .expect(403);
    await request(app.getHttpServer())
      .delete('/billing-monitor/pricing-rules/rule-1')
      .set('Authorization', 'Bearer test')
      .expect(403);
    grant('read', 'write');
    await request(app.getHttpServer())
      .post('/billing-monitor/sync')
      .set('Authorization', 'Bearer test')
      .expect(201);
    await request(app.getHttpServer())
      .put('/billing-monitor/pricing-rules')
      .set('Authorization', 'Bearer test')
      .send({})
      .expect(200);
    await request(app.getHttpServer())
      .delete('/billing-monitor/pricing-rules/rule-1')
      .set('Authorization', 'Bearer test')
      .expect(200, []);
    grant();
    await request(app.getHttpServer())
      .get('/billing-monitor')
      .set('Authorization', 'Bearer test')
      .expect(403);
  });
});
