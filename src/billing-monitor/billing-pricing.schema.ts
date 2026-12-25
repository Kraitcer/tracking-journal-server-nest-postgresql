import Joi from 'joi';

export type EditorRule = {
  roleId: string | null;
  modelId: string;
  salePricePerThousand: string;
  maxPricePerThousand: string;
  paymentFeePercent: string;
  taxPercent: '4' | '6';
};

export type ProviderEditorRule = {
  id?: string;
  roleId: string | null;
  providerId: string;
  additionalCostPerThousand: string;
  marginPercent: string;
  paymentFeePercent: string;
  taxPercent: '4' | '6';
};

export type ProviderFixedEditorRule = {
  id?: string;
  roleId: string | null;
  providerId: string;
  salePricePerThousand: string;
  maxPricePerThousand: string;
  paymentFeePercent: string;
  taxPercent: '4' | '6';
};

export type LegacyRule = {
  roleId?: string | null;
  modelId?: string | null;
  marginPercent: number;
  maxPrice: number;
  isDefault?: boolean;
};

const amount = Joi.string()
  .pattern(/^(?:0|[1-9]\d{0,9})(?:\.\d{1,8})?$/)
  .required();

const editorRuleSchema = Joi.object({
  roleId: Joi.string().trim().min(1).max(191).allow(null).required(),
  modelId: Joi.string().trim().min(1).max(191).required(),
  salePricePerThousand: amount,
  maxPricePerThousand: amount,
  paymentFeePercent: Joi.string()
    .pattern(/^(?:0|[1-9]\d?)(?:\.\d{1,2})?$/)
    .required(),
  taxPercent: Joi.string().valid('4', '6').required(),
}).required();

const providerEditorRuleSchema = Joi.object({
  id: Joi.string().trim().min(1).max(191),
  roleId: Joi.string().trim().min(1).max(191).allow(null).required(),
  providerId: Joi.string().trim().min(1).max(191).required(),
  additionalCostPerThousand: amount,
  marginPercent: Joi.string()
    .pattern(/^(?:0|[1-9]\d?)(?:\.\d{1,2})?$/)
    .required(),
  paymentFeePercent: Joi.string()
    .pattern(/^(?:0|[1-9]\d?)(?:\.\d{1,2})?$/)
    .required(),
  taxPercent: Joi.string().valid('4', '6').required(),
}).required();

const providerFixedEditorRuleSchema = Joi.object({
  id: Joi.string().trim().min(1).max(191),
  roleId: Joi.string().trim().min(1).max(191).allow(null).required(),
  providerId: Joi.string().trim().min(1).max(191).required(),
  salePricePerThousand: amount,
  maxPricePerThousand: amount,
  paymentFeePercent: Joi.string()
    .pattern(/^(?:0|[1-9]\d?)(?:\.\d{1,2})?$/)
    .required(),
  taxPercent: Joi.string().valid('4', '6').required(),
}).required();

const legacyRuleSchema = Joi.object({
  roleId: Joi.string().trim().min(1).max(191).allow(null),
  modelId: Joi.string().trim().min(1).max(191).allow(null),
  marginPercent: Joi.number().min(-999).max(999).precision(5).required(),
  maxPrice: Joi.number().min(0).precision(10).required(),
  isDefault: Joi.boolean(),
}).required();

export const pricingRulesSchema = Joi.object<{
  rules: Array<ProviderEditorRule | ProviderFixedEditorRule | EditorRule | LegacyRule>;
}>({
  rules: Joi.array()
    .items(Joi.alternatives().try(
      providerEditorRuleSchema,
      providerFixedEditorRuleSchema,
      editorRuleSchema,
      legacyRuleSchema,
    ))
    .min(1)
    .required(),
}).required();
