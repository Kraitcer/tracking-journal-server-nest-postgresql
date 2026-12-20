import Joi from 'joi';

export const reorderUsersSchema = Joi.object({
  ids: Joi.array()
    .items(Joi.string().trim().min(1).max(191))
    .unique()
    .min(1)
    .required(),
});
