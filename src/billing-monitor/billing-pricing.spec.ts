import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { pricingRulesSchema } from './billing-pricing.schema.js';
import { BillingMonitorService } from './billing-monitor.service.js';

describe('billing pricing rule persistence', () => {
  const tx = {
    $executeRaw: vi.fn().mockResolvedValue(1),
    billingProvider: { findFirst: vi.fn() },
    billingModel: { findFirst: vi.fn() },
    role: { findUnique: vi.fn() },
    billingPricingRule: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      findMany: vi.fn().mockResolvedValue([]),
    },
  };
  const prisma = {
    $transaction: vi.fn((callback: (transaction: typeof tx) => unknown) => callback(tx)),
    billingPricingRule: { findMany: vi.fn().mockResolvedValue([]) },
  };
  const service = new BillingMonitorService(prisma as unknown as PrismaService);
  const rule = {
    roleId: null,
    modelId: 'model-1',
    salePricePerThousand: '0',
    maxPricePerThousand: '2.5',
    paymentFeePercent: '3.5',
    taxPercent: '4',
  };
  const providerRule = {
    roleId: null,
    providerId: 'provider-1',
    additionalCostPerThousand: '0.1',
    marginPercent: '20',
    paymentFeePercent: '3.5',
    taxPercent: '4',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    tx.billingProvider.findFirst.mockResolvedValue({ id: 'provider-1' });
    tx.billingModel.findFirst.mockResolvedValue({ id: 'model-1' });
    tx.role.findUnique.mockResolvedValue({ id: 'role-1' });
    tx.billingPricingRule.findFirst.mockResolvedValue(null);
    tx.billingPricingRule.findUnique.mockResolvedValue(null);
  });

  it('creates a service-wide rule instead of a competing model rule', async () => {
    await service.updatePricingRules({ rules: [providerRule] });
    expect(tx.billingProvider.findFirst).toHaveBeenCalledWith({
      where: { id: 'provider-1', adapterType: 'aihere_api' },
      select: { id: true },
    });
    expect(tx.billingPricingRule.findFirst).toHaveBeenCalledWith({
      where: { roleId: null, modelId: null, providerId: 'provider-1' },
    });
    expect(tx.billingPricingRule.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        roleId: null,
        modelId: null,
        providerId: 'provider-1',
        salePricePerThousand: null,
        additionalCostPerThousand: '0.1',
        marginPercent: '20',
        isDefault: true,
      }),
    });
  });

  it('updates an identified service rule when its service or role changes', async () => {
    tx.billingPricingRule.findUnique.mockResolvedValue({ id: 'existing-rule' });
    tx.billingPricingRule.findFirst.mockResolvedValue(null);
    await service.updatePricingRules({
      rules: [{
        ...providerRule,
        id: 'existing-rule',
        roleId: 'role-1',
        providerId: 'provider-1',
      }],
    });
    expect(tx.billingPricingRule.findUnique).toHaveBeenCalledWith({
      where: { id: 'existing-rule' },
    });
    expect(tx.billingPricingRule.update).toHaveBeenCalledWith({
      where: { id: 'existing-rule' },
      data: expect.objectContaining({
        roleId: 'role-1',
        providerId: 'provider-1',
        modelId: null,
        additionalCostPerThousand: '0.1',
      }),
    });
  });

  it('rejects a new service rule if that service and role already have one', async () => {
    tx.billingPricingRule.findFirst.mockResolvedValue({ id: 'existing-rule' });
    await expect(service.updatePricingRules({ rules: [providerRule] }))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(tx.billingPricingRule.create).not.toHaveBeenCalled();
    expect(tx.billingPricingRule.update).not.toHaveBeenCalled();
  });

  it('saves zero and the commission and tax as a global model rule', async () => {
    await service.updatePricingRules({ rules: [rule] });
    expect(tx.billingPricingRule.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        roleId: null,
        modelId: 'model-1',
        salePricePerThousand: '0',
        maxPricePerThousand: '2.5',
        paymentFeePercent: '3.5',
        taxPercent: '4',
        isDefault: true,
        marginPercent: null,
      }),
    });
  });

  it('updates the chosen role without replacing the global rule', async () => {
    tx.billingPricingRule.findFirst.mockResolvedValue({ id: 'role-rule' });
    await service.updatePricingRules({
      rules: [{ ...rule, roleId: 'role-1', salePricePerThousand: '1.5', taxPercent: '6' }],
    });
    expect(tx.billingPricingRule.findFirst).toHaveBeenCalledWith({
      where: { roleId: 'role-1', modelId: 'model-1', providerId: null },
    });
    expect(tx.billingPricingRule.update).toHaveBeenCalledWith({
      where: { id: 'role-rule' },
      data: expect.objectContaining({ salePricePerThousand: '1.5', taxPercent: '6', isDefault: false }),
    });
  });

  it.each([
    { salePricePerThousand: '-1' },
    { salePricePerThousand: '3' },
    { maxPricePerThousand: '0' },
    { paymentFeePercent: '96' },
    { taxPercent: '5' },
  ])('rejects invalid editor values %o before writing', async (changes) => {
    await expect(service.updatePricingRules({ rules: [{ ...rule, ...changes }] }))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each([
    { additionalCostPerThousand: '-1' },
    { marginPercent: '96' },
  ])('rejects invalid service formula values %o before writing', async (changes) => {
    await expect(service.updatePricingRules({
      rules: [{ ...providerRule, ...changes }],
    })).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('keeps the legacy rule contract available and clears editor values', async () => {
    tx.billingPricingRule.findFirst.mockResolvedValue({ id: 'legacy' });
    await service.updatePricingRules({
      rules: [{ roleId: 'role-1', modelId: null, marginPercent: 20, maxPrice: 2.5 }],
    });
    expect(tx.billingPricingRule.update).toHaveBeenCalledWith({
      where: { id: 'legacy' },
      data: expect.objectContaining({ marginPercent: 20, salePricePerThousand: null }),
    });

  });

  it('accepts more than one hundred price cards without imposing a schema cap', () => {
    const result = pricingRulesSchema.validate({
      rules: Array.from({ length: 101 }, () => providerRule),
    }, { convert: false });
    expect(result.error).toBeUndefined();
  });

  it('deletes a saved price rule and returns the updated list', async () => {
    tx.billingPricingRule.findUnique.mockResolvedValue({ id: 'rule-1' });
    await service.deletePricingRule('rule-1');
    expect(tx.billingPricingRule.findUnique).toHaveBeenCalledWith({
      where: { id: 'rule-1' },
      select: { id: true },
    });
    expect(tx.billingPricingRule.delete).toHaveBeenCalledWith({
      where: { id: 'rule-1' },
    });
    expect(tx.billingPricingRule.findMany).toHaveBeenCalledWith({
      orderBy: { updatedAt: 'desc' },
    });
  });

  it('reports a missing price rule instead of returning a success-shaped result', async () => {
    tx.billingPricingRule.findUnique.mockResolvedValue(null);
    await expect(service.deletePricingRule('missing'))
      .rejects.toBeInstanceOf(NotFoundException);
    expect(tx.billingPricingRule.delete).not.toHaveBeenCalled();
  });
});
