import Joi from 'joi';

const nonEmptyString = (max: number) => Joi.string().trim().min(1).max(max);

export const roleCreateSchema = Joi.object({
  name: nonEmptyString(120).required(),
  description: Joi.string().trim().allow('').max(1000).optional(),
  permissionIds: Joi.array().items(nonEmptyString(191)).unique().optional(),
});

export const roleUpdateSchema = Joi.object({
  name: nonEmptyString(120).optional(),
  description: Joi.string().trim().allow('').max(1000).optional(),
  permissionIds: Joi.array().items(nonEmptyString(191)).unique().optional(),
}).min(1);

export const permissionCreateSchema = Joi.object({
  entity: nonEmptyString(120).required(),
  route: nonEmptyString(200).required(),
  action: nonEmptyString(120).required(),
  description: nonEmptyString(2000).required(),
});

export const permissionUpdateSchema = Joi.object({
  entity: nonEmptyString(120).optional(),
  route: nonEmptyString(200).optional(),
  action: nonEmptyString(120).optional(),
  description: nonEmptyString(2000).optional(),
}).min(1);

export const reorderSchema = Joi.object({
  ids: Joi.array().items(nonEmptyString(191)).unique().required(),
});
