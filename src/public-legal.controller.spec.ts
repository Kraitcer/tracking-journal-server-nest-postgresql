import { type INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaService } from './database/prisma.service.js';
import { PublicLegalController } from './public-legal.controller.js';
import { AuthGuard } from './users/auth.guard.js';

describe('public legal information', () => {
  let app: INestApplication;
  const variables = [
    'PUBLIC_LEGAL_OPERATOR_NAME',
    'PUBLIC_LEGAL_TAX_ID',
    'PUBLIC_LEGAL_REGISTRATION_NUMBER',
    'PUBLIC_LEGAL_ADDRESS',
    'PUBLIC_LEGAL_EMAIL',
    'PUBLIC_LEGAL_SERVICE_NAME',
    'PUBLIC_LEGAL_PAYMENT_PROVIDER',
    'PUBLIC_LEGAL_MINIMUM_TOP_UP_RUB',
    'PUBLIC_LEGAL_PRIVACY_POLICY_URL',
    'PUBLIC_LEGAL_PRICING_URL',
    'PUBLIC_LEGAL_AI_PROVIDER',
  ];

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [PublicLegalController],
      providers: [
        { provide: PrismaService, useValue: {} },
        { provide: APP_GUARD, useClass: AuthGuard },
      ],
    }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
  });

  beforeEach(() => {
    for (const name of variables) vi.stubEnv(name, '');
    vi.stubEnv('PRIVATE_TEST_VALUE', 'must-not-be-published');
  });

  afterEach(() => vi.unstubAllEnvs());
  afterAll(async () => app.close());

  it('returns only configured public fields without authentication', async () => {
    vi.stubEnv('PUBLIC_LEGAL_OPERATOR_NAME', '  Test operator  ');
    vi.stubEnv('PUBLIC_LEGAL_EMAIL', 'support@example.test');
    vi.stubEnv('PUBLIC_LEGAL_PRICING_URL', '/pricing');
    await request(app.getHttpServer())
      .get('/api/legal-information')
      .expect(200)
      .expect('Cache-Control', 'no-store')
      .expect({
        operatorName: 'Test operator',
        taxId: null,
        registrationNumber: null,
        address: null,
        email: 'support@example.test',
        serviceName: null,
        paymentProvider: null,
        minimumTopUpRub: null,
        privacyPolicyUrl: null,
        pricingUrl: '/pricing',
        aiProvider: null,
      });
  });

  it('reads current environment values on each request', async () => {
    vi.stubEnv('PUBLIC_LEGAL_OPERATOR_NAME', 'First');
    await request(app.getHttpServer())
      .get('/api/legal-information')
      .expect(200)
      .expect((response) => expect(response.body.operatorName).toBe('First'));
    vi.stubEnv('PUBLIC_LEGAL_OPERATOR_NAME', 'Second');
    await request(app.getHttpServer())
      .get('/api/legal-information')
      .expect(200)
      .expect((response) => expect(response.body.operatorName).toBe('Second'));
  });
});
