import Joi from 'joi';

export const updateUserSchema = Joi.object({
  firstName: Joi.string().trim().min(1).max(50).optional(),
  lastName: Joi.string().trim().min(1).max(50).optional(),
  profileName: Joi.string().trim().allow('').max(50).optional(),
  isActive: Joi.boolean().optional(),
  role: Joi.string().trim().min(1).max(191).optional(),
}).min(1);
