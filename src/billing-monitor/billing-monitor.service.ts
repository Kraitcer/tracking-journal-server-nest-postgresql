import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { appConfig, getAiServiceToken } from '../config.js';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { pricingRulesSchema } from './billing-pricing.schema.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const AIHERE_NAME = 'AI Here';
const GUEST_ROLE_ID = 'cmxulnvf80001i0kbrket90eb';
const IMAGE_MODEL_TYPE = 'image';
const IMAGE_MODEL_PREFIX = 'aihere:image:';

type AiHereModel = {
  id: string;
  name: string;
  family: string;
  context_tokens: number;
  price_input_per_1m: number;
  price_output_per_1m: number;
};

type AiHereUsage = {
  date_from: string;
  date_to: string;
  total_spent: number;
  synced_at: string;
  days: Array<{
    date: string;
    spent: number;
    requests: number;
    failed: number;
  }>;
  models: Array<{
    model: string;
    kind: string;
    spent: number;
    requests: number;
    failed: number;
  }>;
};

type AiHereImagePrice = {
  label: string;
  name: string;
  subtitle: string;
  group: string;
  final: string;
};

function isAiHereImagePrice(item: unknown): item is AiHereImagePrice {
  return (
    item !== null &&
    typeof item === 'object' &&
    'label' in item &&
    typeof item.label === 'string' &&
    'name' in item &&
    typeof item.name === 'string' &&
    'subtitle' in item &&
    typeof item.subtitle === 'string' &&
    'group' in item &&
    typeof item.group === 'string' &&
    'final' in item &&
    typeof item.final === 'string' &&
    /^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(item.final)
  );
}

@Injectable()
export class BillingMonitorService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BillingMonitorService.name);
  private timer?: ReturnType<typeof setInterval>;
  private syncInFlight?: ReturnType<BillingMonitorService['performSync']>;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    void this.syncAiHereIfStale().catch((error: unknown) => {
      this.logger.error(
        `Initial AI Here billing sync failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
    this.timer = setInterval(() => {
      void this.syncAiHere().catch((error: unknown) => {
        this.logger.error(
          `AI Here billing sync failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
    }, DAY_MS);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async syncAiHereIfStale() {
    const provider = await this.prisma.billingProvider.findUnique({
      where: { name: AIHERE_NAME },
    });
    const extra = provider?.extra;
    const lastSync =
      extra && typeof extra === 'object' && !Array.isArray(extra)
        ? extra.aihereLastSync
        : null;
    if (
      provider &&
      lastSync &&
      typeof lastSync === 'object' &&
      !Array.isArray(lastSync) &&
      lastSync.catalog === 'ok' &&
      lastSync.imageCatalog === 'ok' &&
      lastSync.balance === 'ok' &&
      lastSync.usage === 'ok' &&
      typeof lastSync.attemptedAt === 'string' &&
      Date.now() - Date.parse(lastSync.attemptedAt) < DAY_MS
    ) {
      const imageCount = await this.prisma.billingModel.count({
        where: { providerId: provider.id, entityType: IMAGE_MODEL_TYPE },
      });
      if (imageCount > 0) return;
    }
    await this.syncAiHere();
  }

  async findMonitor() {
    const provider = await this.prisma.billingProvider.findUnique({
      where: { name: AIHERE_NAME },
      include: {
        balances: true,
        models: {
          where: { entityType: 'model' },
          include: {
            priceSnapshots: {
              orderBy: { capturedAt: 'desc' },
              take: 1,
            },
          },
        },
        spendEvents: {
          orderBy: { spentAt: 'desc' },
          take: 100,
        },
      },
    });
    if (!provider) {
      return {
        providers: [],
        syncStatus: 'not_synced',
        pricingRules: await this.prisma.billingPricingRule.findMany({
          orderBy: { updatedAt: 'desc' },
        }),
      };
    }
    const latestPriceAt = provider.models.reduce<Date | null>(
      (latest, model) => {
        const capturedAt = model.priceSnapshots[0]?.capturedAt;
        return capturedAt && (!latest || capturedAt > latest)
          ? capturedAt
          : latest;
      },
      null,
    );
    const previousPrices = latestPriceAt
      ? await this.prisma.billingPriceSnapshot.findMany({
          where: {
            modelId: { in: provider.models.map((model) => model.id) },
            capturedAt: { lte: new Date(latestPriceAt.getTime() - 7 * DAY_MS) },
          },
          orderBy: { capturedAt: 'desc' },
          distinct: ['modelId'],
        })
      : [];
    return {
      providers: [
        {
          ...provider,
          spendEvents: provider.spendEvents.map((event) => ({
            ...event,
            tokensIn: event.tokensIn?.toString() ?? null,
            tokensOut: event.tokensOut?.toString() ?? null,
          })),
          models: provider.models.map((model) => ({
            ...model,
            previousPriceSnapshot:
              previousPrices.find((price) => price.modelId === model.id) ??
              null,
          })),
        },
      ],
      syncStatus: provider.models.some(
        (model) => model.priceSnapshots.length > 0,
      )
        ? 'synced'
        : 'not_synced',
      pricingRules: await this.prisma.billingPricingRule.findMany({
        orderBy: { updatedAt: 'desc' },
      }),
    };
  }

  findPricingRoles() {
    return this.prisma.role.findMany({
      select: { id: true, name: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  async findPublicPricing() {
    const provider = await this.prisma.billingProvider.findUnique({
      where: { name: AIHERE_NAME },
      select: {
        id: true,
        isActive: true,
        models: {
          select: {
            externalId: true,
            title: true,
            entityType: true,
            extra: true,
            priceSnapshots: {
              orderBy: { capturedAt: 'desc' },
              take: 1,
              select: { priceIn: true, priceOut: true, unit: true, capturedAt: true },
            },
          },
        },
      },
    });
    if (!provider?.isActive) {
      throw new ServiceUnavailableException('Pricing catalog is not available');
    }

    const rule = await this.prisma.billingPricingRule.findFirst({
      where: { providerId: provider.id, modelId: null, roleId: GUEST_ROLE_ID },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      select: {
        additionalCostPerThousand: true,
        marginPercent: true,
        paymentFeePercent: true,
        taxPercent: true,
      },
    });
    if (
      !rule ||
      rule.additionalCostPerThousand === null ||
      rule.marginPercent === null ||
      rule.paymentFeePercent === null ||
      rule.taxPercent === null
    ) {
      throw new ServiceUnavailableException('Guest pricing is not configured');
    }
    const percentages = rule.marginPercent.add(rule.paymentFeePercent).add(rule.taxPercent);
    if (
      rule.additionalCostPerThousand.lt(0) ||
      rule.marginPercent.lt(0) ||
      rule.paymentFeePercent.lt(0) ||
      rule.taxPercent.lt(0) ||
      percentages.gte(100)
    ) {
      throw new ServiceUnavailableException('Guest pricing is invalid');
    }
    const tokenPriceRub = new Prisma.Decimal(200)
      .add(rule.additionalCostPerThousand)
      .div(new Prisma.Decimal(1).sub(percentages.div(100)))
      .div(1000);
    const latestTextCatalogAt = provider.models.reduce(
      (latest, model) => model.entityType === 'model'
        ? Math.max(latest, model.priceSnapshots[0]?.capturedAt.getTime() ?? 0)
        : latest,
      0,
    );
    const latestImageCatalogAt = provider.models.reduce(
      (latest, model) => model.entityType === IMAGE_MODEL_TYPE
        ? Math.max(latest, model.priceSnapshots[0]?.capturedAt.getTime() ?? 0)
        : latest,
      0,
    );
    return {
      tokenPriceRub: tokenPriceRub.toString(),
      textModels: provider.models.flatMap((model) => {
        const price = model.priceSnapshots[0];
        if (model.entityType !== 'model' || !price || price.unit !== 'token' ||
          price.capturedAt.getTime() !== latestTextCatalogAt) return [];
        const modelExtra = model.extra;
        const family =
          modelExtra && typeof modelExtra === 'object' && !Array.isArray(modelExtra) &&
          typeof modelExtra.family === 'string' && modelExtra.family.trim()
            ? modelExtra.family
            : 'Другие модели';
        return [{
          id: model.externalId,
          name: model.title || model.externalId,
          family,
          input: price.priceIn.toString(),
          output: price.priceOut.toString(),
        }];
      }),
      imageModels: provider.models.flatMap((model) => {
        const price = model.priceSnapshots[0];
        const extra = model.extra;
        if (model.entityType !== IMAGE_MODEL_TYPE || !price ||
          price.unit !== 'RUB/image' || price.capturedAt.getTime() !== latestImageCatalogAt ||
          !extra || typeof extra !== 'object' || Array.isArray(extra) ||
          typeof extra.label !== 'string' || typeof extra.subtitle !== 'string' ||
          typeof extra.group !== 'string' ||
          /segment|upscale|layers|decomposition|ref(?:erence)?$/i.test(extra.label) ||
          (extra.subtitle && !/(?:text|image).*to image/i.test(extra.subtitle))) return [];
        return [{
          id: extra.label,
          name: model.title || extra.label,
          family: extra.group || 'Другие модели',
          description: extra.subtitle,
          price: price.priceOut.div('0.2').toString(),
        }];
      }),
    };
  }

  async syncAiHere() {
    if (this.syncInFlight) return this.syncInFlight;
    const pending = this.performSync();
    this.syncInFlight = pending;
    try {
      return await pending;
    } finally {
      this.syncInFlight = undefined;
    }
  }

  private async performSync() {
    if (!appConfig.aiServiceUrl) {
      throw new Error('AI_SERVICE_URL is not configured');
    }
    const headers = {
      Authorization: `Bearer ${getAiServiceToken()}`,
      Accept: 'application/json',
    };

    const provider = await this.prisma.billingProvider.upsert({
      where: { name: AIHERE_NAME },
      create: {
        name: AIHERE_NAME,
        adapterType: 'aihere_api',
        isActive: true,
      },
      update: { isActive: true, adapterType: 'aihere_api' },
    });

    const catalog = await this.runSyncPart('catalog', async () => {
      const catalogResponse = await fetch(
        `${appConfig.aiServiceUrl}/v1/models`,
        { headers, signal: AbortSignal.timeout(appConfig.aiRequestTimeoutMs) },
      );
      if (!catalogResponse.ok) {
        throw new Error(
          `AI Here catalog sync failed: HTTP ${catalogResponse.status}`,
        );
      }
      const catalog = (await catalogResponse.json()) as {
        models: AiHereModel[];
        stale: boolean;
      };

      const capturedAt = new Date();
      await this.prisma.$transaction(async (transaction) => {
        for (const model of catalog.models) {
          const billingModel = await transaction.billingModel.upsert({
            where: {
              providerId_externalId: {
                providerId: provider.id,
                externalId: model.id,
              },
            },
            create: {
              providerId: provider.id,
              externalId: model.id,
              title: model.name,
              entityType: 'model',
              extra: {
                family: model.family,
                contextTokens: model.context_tokens,
              },
            },
            update: {
              title: model.name,
              extra: {
                family: model.family,
                contextTokens: model.context_tokens,
              },
            },
          });
          if (!catalog.stale) {
            await transaction.billingPriceSnapshot.create({
              data: {
                providerId: provider.id,
                modelId: billingModel.id,
                priceIn: model.price_input_per_1m.toString(),
                priceOut: model.price_output_per_1m.toString(),
                unit: 'token',
                extra: {
                  catalogStale: false,
                  source: 'aihere_catalog',
                },
                capturedAt,
              },
            });
          }
        }
      });
      return catalog;
    });

    const imageCatalog = await this.runSyncPart('image catalog', async () => {
      const response = await fetch(
        `${appConfig.aiServiceUrl}/v1/provider/aihere/image-prices`,
        { headers, signal: AbortSignal.timeout(appConfig.aiRequestTimeoutMs) },
      );
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data: unknown = await response.json();
      if (
        !data ||
        typeof data !== 'object' ||
        !('generated_at' in data) ||
        typeof data.generated_at !== 'string' ||
        !('prices' in data) ||
        !Array.isArray(data.prices) ||
        data.prices.length === 0 ||
        !data.prices.every(isAiHereImagePrice)
      ) {
        throw new Error('Invalid image catalog response');
      }
      if (new Set(data.prices.map((item) => item.label)).size !== data.prices.length) {
        throw new Error('Duplicate image catalog labels');
      }
      const prices = data.prices;
      const capturedAt = new Date();
      await this.prisma.$transaction(async (transaction) => {
        for (const item of prices) {
          const externalId = `${IMAGE_MODEL_PREFIX}${item.label}`;
          const extra = { label: item.label, subtitle: item.subtitle, group: item.group };
          const model = await transaction.billingModel.upsert({
            where: { providerId_externalId: { providerId: provider.id, externalId } },
            create: {
              providerId: provider.id,
              externalId,
              title: item.name,
              entityType: IMAGE_MODEL_TYPE,
              extra,
            },
            update: { title: item.name, entityType: IMAGE_MODEL_TYPE, extra },
          });
          await transaction.billingPriceSnapshot.create({
            data: {
              providerId: provider.id,
              modelId: model.id,
              priceIn: '0',
              priceOut: item.final,
              unit: 'RUB/image',
              capturedAt,
            },
          });
        }
      });
      return {
        generated_at: data.generated_at,
        prices: data.prices,
        synced_at: new Date().toISOString(),
      };
    });

    const balance = await this.runSyncPart('balance', () =>
      this.syncBalance(provider.id, headers),
    );
    const usage = await this.runSyncPart('usage', () =>
      this.syncUsage(headers),
    );
    const syncResult = {
      catalog: !catalog ? 'error' : catalog.stale ? 'stale' : 'ok',
      imageCatalog: imageCatalog ? 'ok' : 'error',
      balance: balance ? 'ok' : 'error',
      usage: usage ? 'ok' : 'error',
      attemptedAt: new Date().toISOString(),
    } as const;
    const extra =
      provider.extra &&
      typeof provider.extra === 'object' &&
      !Array.isArray(provider.extra)
        ? provider.extra
        : {};
    await this.prisma.billingProvider.update({
      where: { id: provider.id },
      data: {
        extra: {
          ...extra,
          ...(usage ? { aihereUsage: usage } : {}),
          ...(imageCatalog ? { aihereImageCatalog: imageCatalog } : {}),
          aihereLastSync: syncResult,
        },
      },
    });
    return { ...(await this.findMonitor()), syncResult };
  }

  private async runSyncPart<T>(
    name: string,
    operation: () => Promise<T>,
  ): Promise<T | null> {
    try {
      return await operation();
    } catch (error) {
      this.logger.warn(
        `AI Here ${name} sync failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return null;
    }
  }

  private async syncBalance(
    providerId: string,
    headers: Record<string, string>,
  ) {
    const response = await fetch(
      `${appConfig.aiServiceUrl}/v1/provider/aihere/balance`,
      { headers, signal: AbortSignal.timeout(appConfig.aiRequestTimeoutMs) },
    );
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const balance = (await response.json()) as {
      amount: number;
      currency: string;
      synced_at: string;
    };
    await this.prisma.billingBalance.upsert({
      where: { providerId },
      create: {
        providerId,
        amount: balance.amount.toString(),
        currency: balance.currency,
        syncedAt: new Date(balance.synced_at),
      },
      update: {
        amount: balance.amount.toString(),
        currency: balance.currency,
        syncedAt: new Date(balance.synced_at),
      },
    });
    return true;
  }

  private async syncUsage(
    headers: Record<string, string>,
  ): Promise<AiHereUsage> {
    const response = await fetch(
      `${appConfig.aiServiceUrl}/v1/provider/aihere/usage`,
      { headers, signal: AbortSignal.timeout(appConfig.aiRequestTimeoutMs) },
    );
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return (await response.json()) as AiHereUsage;
  }

  async updatePricingRules(body: Record<string, unknown>) {
    const { error, value } = pricingRulesSchema.validate(body, {
      convert: false,
    });
    if (error) throw new BadRequestException(error.details[0].message);
    for (const rule of value.rules) {
      if ('additionalCostPerThousand' in rule) {
        const marginAndFees = new Prisma.Decimal(rule.marginPercent)
          .add(rule.paymentFeePercent)
          .add(rule.taxPercent);
        if (marginAndFees.gte(100)) {
          throw new BadRequestException(
            'Invalid margin, fee and tax rates',
          );
        }
      } else if ('salePricePerThousand' in rule) {
        const price = new Prisma.Decimal(rule.salePricePerThousand);
        const maximum = new Prisma.Decimal(rule.maxPricePerThousand);
        const fees = new Prisma.Decimal(rule.paymentFeePercent).add(
          rule.taxPercent,
        );
        if (maximum.lte(0) || price.gt(maximum) || fees.gte(100)) {
          throw new BadRequestException(
            'Invalid price ceiling or fee and tax rates',
          );
        }
      }
    }
    await this.prisma.$transaction(async (transaction) => {
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(741952011)`;
      for (const rule of value.rules) {
        const roleId = rule.roleId ?? null;
        const providerId = 'providerId' in rule ? rule.providerId : null;
        const modelId = 'modelId' in rule ? rule.modelId ?? null : null;
        if ('providerId' in rule) {
          const provider = await transaction.billingProvider.findFirst({
            where: { id: rule.providerId, adapterType: 'aihere_api' },
            select: { id: true },
          });
          if (!provider) {
            throw new BadRequestException('AI Here service not found');
          }
        } else if (
          'salePricePerThousand' in rule &&
          'modelId' in rule &&
          rule.modelId
        ) {
          const model = await transaction.billingModel.findFirst({
            where: {
              id: rule.modelId,
              provider: { adapterType: 'aihere_api' },
            },
            select: { id: true },
          });
          if (!model) throw new BadRequestException('AI Here model not found');
        }
        if (
          roleId &&
          !(await transaction.role.findUnique({
            where: { id: roleId },
            select: { id: true },
          }))
        ) {
          throw new BadRequestException('Role not found');
        }
        const fields = 'additionalCostPerThousand' in rule
          ? {
              marginPercent: rule.marginPercent,
              maxPrice: new Prisma.Decimal(0),
              additionalCostPerThousand: rule.additionalCostPerThousand,
              salePricePerThousand: null,
              maxPricePerThousand: null,
              paymentFeePercent: rule.paymentFeePercent,
              taxPercent: rule.taxPercent,
              isDefault: roleId === null,
            }
          : 'salePricePerThousand' in rule
            ? {
                marginPercent: null,
                maxPrice: new Prisma.Decimal(rule.maxPricePerThousand).div(1000),
                additionalCostPerThousand: null,
                salePricePerThousand: rule.salePricePerThousand,
                maxPricePerThousand: rule.maxPricePerThousand,
                paymentFeePercent: rule.paymentFeePercent,
                taxPercent: rule.taxPercent,
                isDefault: roleId === null,
              }
            : {
                marginPercent: rule.marginPercent,
                maxPrice: rule.maxPrice,
                additionalCostPerThousand: null,
                salePricePerThousand: null,
                maxPricePerThousand: null,
                paymentFeePercent: null,
                taxPercent: null,
                isDefault: rule.isDefault === true,
              };
        const ruleId = 'id' in rule ? rule.id : undefined;
        const existing = ruleId
          ? await transaction.billingPricingRule.findUnique({
              where: { id: ruleId },
            })
          : await transaction.billingPricingRule.findFirst({
              where: { roleId, modelId, providerId },
            });
        const isProviderFormula =
          'providerId' in rule && 'additionalCostPerThousand' in rule;
        if (ruleId && !existing) {
          throw new NotFoundException('Pricing rule not found');
        }
        if (isProviderFormula) {
          const competingRule = await transaction.billingPricingRule.findFirst({
            where: {
              roleId,
              modelId,
              providerId,
            },
          });
          if (
            (ruleId && competingRule && competingRule.id !== ruleId) ||
            (!ruleId && competingRule)
          ) {
            throw new BadRequestException(
              'A pricing rule already exists for this service and role',
            );
          }
        }
        if (existing) {
          await transaction.billingPricingRule.update({
            where: { id: existing.id },
            data: { roleId, modelId, providerId, ...fields },
          });
        } else {
          await transaction.billingPricingRule.create({
            data: {
              roleId,
              modelId,
              providerId,
              ...fields,
            },
          });
        }
      }
    });
    return this.prisma.billingPricingRule.findMany({
      orderBy: { updatedAt: 'desc' },
    });
  }

  async deletePricingRule(id: string) {
    return this.prisma.$transaction(async (transaction) => {
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(741952011)`;
      const rule = await transaction.billingPricingRule.findUnique({
        where: { id },
        select: { id: true },
      });
      if (!rule) throw new NotFoundException('Pricing rule not found');
      await transaction.billingPricingRule.delete({ where: { id } });
      return transaction.billingPricingRule.findMany({
        orderBy: { updatedAt: 'desc' },
      });
    });
  }
}
