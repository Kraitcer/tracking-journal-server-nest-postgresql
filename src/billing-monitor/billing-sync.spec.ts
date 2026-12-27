import { PrismaService } from '../database/prisma.service.js';
import { BillingMonitorService } from './billing-monitor.service.js';

vi.mock('../config.js', () => ({
  appConfig: { aiServiceUrl: 'http://ai-service', aiRequestTimeoutMs: 1000 },
  getAiServiceToken: () => 'test-service-token',
}));

describe('AI Here billing synchronization', () => {
  const tx = {
    billingModel: { upsert: vi.fn().mockResolvedValue({ id: 'model-1' }) },
    billingPriceSnapshot: { create: vi.fn().mockResolvedValue({}) },
  };
  const prisma = {
    $transaction: vi.fn((callback: (transaction: typeof tx) => unknown) =>
      callback(tx),
    ),
    billingProvider: {
      upsert: vi.fn(),
      update: vi.fn().mockResolvedValue({}),
      findUnique: vi.fn().mockResolvedValue(null),
    },
    billingBalance: { upsert: vi.fn().mockResolvedValue({}) },
    billingModel: { count: vi.fn() },
    billingPriceSnapshot: { findMany: vi.fn().mockResolvedValue([]) },
    billingPricingRule: { findMany: vi.fn().mockResolvedValue([]) },
  };
  const service = new BillingMonitorService(prisma as unknown as PrismaService);
  const catalog = {
    stale: false,
    models: [
      {
        id: 'test-model',
        name: 'Test model',
        family: 'test',
        context_tokens: 100,
        price_input_per_1m: 100,
        price_output_per_1m: 1000,
      },
    ],
  };
  const usage = {
    date_from: '2026-11-24',
    date_to: '2026-12-23',
    total_spent: 0,
    days: [],
    models: [],
    synced_at: '2026-12-23T12:00:00Z',
  };
  const imageCatalog = {
    generated_at: '2026-12-23T12:00:00Z',
    prices: [
      { label: 'image-1k', name: 'Image 1K', subtitle: '', group: 'Image', final: '2.17' },
      { label: 'image-2k', name: 'Image 2K', subtitle: '', group: 'Image', final: '3.26' },
    ],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    prisma.billingProvider.upsert.mockResolvedValue({
      id: 'provider-1',
      extra: {
        retained: 'value',
        aihereUsage: { total_spent: 17 },
        aihereImageCatalog: { prices: [{ label: 'old' }] },
      },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  function mockResponses(
    options: {
      catalogFails?: boolean;
      balanceFails?: boolean;
      usageFails?: boolean;
      imageCatalogFails?: boolean;
      invalidImageCatalog?: boolean;
      stale?: boolean;
    } = {},
  ) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/v1/models'))
          return options.catalogFails
            ? new Response(null, { status: 502 })
            : Response.json({ ...catalog, stale: !!options.stale });
        if (url.endsWith('/image-prices'))
          return options.imageCatalogFails
            ? new Response(null, { status: 502 })
            : Response.json(options.invalidImageCatalog ? { prices: [] } : imageCatalog);
        if (url.endsWith('/balance'))
          return options.balanceFails
            ? new Response(null, { status: 502 })
            : Response.json({
                amount: 12.5,
                currency: 'RUB',
                synced_at: '2026-12-23T12:00:00Z',
              });
        if (url.endsWith('/usage'))
          return options.usageFails
            ? new Response(null, { status: 502 })
            : Response.json(usage);
        throw new Error(`Unexpected request: ${url}`);
      }),
    );
  }

  it('stores the balance and aggregate usage and reports successful synchronization', async () => {
    mockResponses();
    const result = await service.syncAiHere();
    expect(result.syncResult).toMatchObject({
      catalog: 'ok',
      imageCatalog: 'ok',
      balance: 'ok',
      usage: 'ok',
    });

    expect(prisma.billingBalance.upsert).toHaveBeenCalledOnce();
    expect(prisma.billingProvider.update).toHaveBeenCalledWith({
      where: { id: 'provider-1' },
      data: {
        extra: expect.objectContaining({
          retained: 'value',
          aihereUsage: usage,
          aihereImageCatalog: expect.objectContaining(imageCatalog),
        }),
      },
    });
    expect(tx.billingPriceSnapshot.create).toHaveBeenCalledTimes(3);
    expect(tx.billingModel.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({
        externalId: 'aihere:image:image-1k',
        entityType: 'image',
        extra: { label: 'image-1k', subtitle: '', group: 'Image' },
      }),
    }));
    expect(tx.billingPriceSnapshot.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ priceOut: '2.17', unit: 'RUB/image' }),
    }));
  });

  it('refreshes a recent legacy catalog when image models are not yet stored', async () => {
    mockResponses();
    prisma.billingProvider.findUnique.mockResolvedValueOnce({
      id: 'provider-1',
      extra: {
        aihereLastSync: {
          catalog: 'ok',
          imageCatalog: 'ok',
          balance: 'ok',
          usage: 'ok',
          attemptedAt: new Date().toISOString(),
        },
      },
    });
    prisma.billingModel.count.mockResolvedValueOnce(0);
    service.onModuleInit();
    try {
      await vi.waitFor(() => expect(prisma.billingProvider.update).toHaveBeenCalledOnce());
      expect(prisma.billingModel.count).toHaveBeenCalledWith({
        where: { providerId: 'provider-1', entityType: 'image' },
      });
      expect(tx.billingPriceSnapshot.create).toHaveBeenCalledTimes(3);
    } finally {
      service.onModuleDestroy();
    }
  });

  it.each([{ imageCatalogFails: true }, { invalidImageCatalog: true }])(
    'retains the last image catalog on fetch or validation failure',
    async (options) => {
      mockResponses(options);
      const result = await service.syncAiHere();
      expect(result.syncResult).toMatchObject({ catalog: 'ok', imageCatalog: 'error' });
      expect(prisma.billingProvider.update).toHaveBeenCalledWith({
        where: { id: 'provider-1' },
        data: {
          extra: expect.objectContaining({
            aihereImageCatalog: { prices: [{ label: 'old' }] },
          }),
        },
      });
      expect(tx.billingPriceSnapshot.create).toHaveBeenCalledOnce();
    },
  );

  it('reports a failed balance while preserving successful usage', async () => {
    mockResponses({ balanceFails: true });
    const result = await service.syncAiHere();
    expect(result.syncResult).toMatchObject({
      catalog: 'ok',
      balance: 'error',
      usage: 'ok',
    });
    expect(prisma.billingBalance.upsert).not.toHaveBeenCalled();
    expect(prisma.billingProvider.update).toHaveBeenCalledWith({
      where: { id: 'provider-1' },
      data: { extra: expect.objectContaining({ aihereUsage: usage }) },
    });
  });

  it('retains previous usage on failure and does not create fresh snapshots from stale catalog', async () => {
    mockResponses({ usageFails: true, stale: true });
    const result = await service.syncAiHere();
    expect(result.syncResult).toMatchObject({
      catalog: 'stale',
      balance: 'ok',
      usage: 'error',
    });
    expect(prisma.billingProvider.update).toHaveBeenCalledWith({
      where: { id: 'provider-1' },
      data: {
        extra: expect.objectContaining({ aihereUsage: { total_spent: 17 } }),
      },
    });
    expect(tx.billingPriceSnapshot.create).toHaveBeenCalledTimes(2);
  });

  it('updates balance and usage and reports a catalog failure', async () => {
    mockResponses({ catalogFails: true });
    const result = await service.syncAiHere();
    expect(result.syncResult).toMatchObject({
      catalog: 'error',
      balance: 'ok',
      usage: 'ok',
    });
    expect(prisma.billingBalance.upsert).toHaveBeenCalledOnce();
    expect(tx.billingPriceSnapshot.create).toHaveBeenCalledTimes(2);
  });

  it('coalesces overlapping sync requests', async () => {
    mockResponses();
    await Promise.all([service.syncAiHere(), service.syncAiHere()]);
    expect(prisma.billingProvider.upsert).toHaveBeenCalledOnce();
    expect(prisma.billingBalance.upsert).toHaveBeenCalledOnce();
  });
});
