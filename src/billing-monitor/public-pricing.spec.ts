import { ServiceUnavailableException, type INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import { AuthGuard } from '../users/auth.guard.js';
import { BillingMonitorService } from './billing-monitor.service.js';
import { PublicPricingController } from './public-pricing.controller.js';

describe('public pricing', () => {
  const prisma = {
    billingProvider: { findUnique: vi.fn() },
    billingPricingRule: { findFirst: vi.fn() },
  };
  const service = new BillingMonitorService(prisma as unknown as PrismaService);
  const decimal = (value: string) => new Prisma.Decimal(value);

  beforeEach(() => {
    vi.clearAllMocks();
    prisma.billingProvider.findUnique.mockResolvedValue({
      id: 'provider-1',
      isActive: true,
      extra: {
        aihereImageCatalog: {
          prices: [
            { label: 'image-1k', name: 'Image 1K', group: 'Image', subtitle: 'Text to Image', final: '2' },
            { label: 'image-upscale', name: 'Upscale', group: 'Image', subtitle: 'Image Upscale', final: '1' },
          ],
        },
        aihereUsage: { total_spent: 999 },
      },
      models: [
        {
          externalId: 'text-1', title: 'Text 1', extra: { family: 'GPT' },
          priceSnapshots: [{ priceIn: decimal('100'), priceOut: decimal('300'), capturedAt: new Date('2026-12-25') }],
        },
        {
          externalId: 'old', title: 'Removed model', extra: { family: 'GPT' },
          priceSnapshots: [{ priceIn: decimal('10'), priceOut: decimal('20'), capturedAt: new Date('2026-12-24') }],
        },
      ],
    });
    prisma.billingPricingRule.findFirst.mockResolvedValue({
      additionalCostPerThousand: decimal('10'),
      marginPercent: decimal('20'),
      paymentFeePercent: decimal('6'),
      taxPercent: decimal('4'),
    });
  });

  it('uses the guest rule and exposes only token prices and catalog details', async () => {
    expect(await service.findPublicPricing()).toEqual({
      tokenPriceRub: '0.3',
      textModels: [{ id: 'text-1', name: 'Text 1', family: 'GPT', input: '100', output: '300' }],
      imageModels: [{ id: 'image-1k', name: 'Image 1K', family: 'Image', description: 'Text to Image', price: '10' }],
    });
    expect(prisma.billingPricingRule.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { providerId: 'provider-1', modelId: null, role: { name: 'guest' } },
    }));
  });

  it('does not publish an invented price without a valid guest rule', async () => {
    prisma.billingPricingRule.findFirst.mockResolvedValueOnce(null);
    await expect(service.findPublicPricing()).rejects.toBeInstanceOf(ServiceUnavailableException);
    prisma.billingPricingRule.findFirst.mockResolvedValueOnce({
      additionalCostPerThousand: decimal('0'),
      marginPercent: decimal('90'),
      paymentFeePercent: decimal('6'),
      taxPercent: decimal('4'),
    });
    await expect(service.findPublicPricing()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('allows unauthenticated access through the global auth guard', async () => {
    const module = await Test.createTestingModule({
      controllers: [PublicPricingController],
      providers: [
        { provide: BillingMonitorService, useValue: { findPublicPricing: () => service.findPublicPricing() } },
        { provide: PrismaService, useValue: prisma },
        { provide: APP_GUARD, useClass: AuthGuard },
      ],
    }).compile();
    const app: INestApplication = module.createNestApplication();
    await app.init();
    try {
      await request(app.getHttpServer()).get('/pricing').expect(200).expect((response) => {
        expect(response.body.tokenPriceRub).toBe('0.3');
        expect(response.body.aihereUsage).toBeUndefined();
      });
    } finally {
      await app.close();
    }
  });
});
