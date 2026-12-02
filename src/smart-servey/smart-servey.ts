import Joi from 'joi';

export type SmartParamsStatus =
  | 'excellent'
  | 'good'
  | 'needs_improvement'
  | 'poor'
  | 'not_enough_data';

export type SmartAssessment = {
  status: SmartParamsStatus;
  score: number | null;
  confidence: number;
  definition: string;
  currentGoalConclusion: string | null;
  evidence: string[];
  missingInformation: string[];
};

export type SmartServey = {
  goal_id: string;
  createdAt: Date;
  specific: SmartAssessment & {
    currentNameConclusion: string | null;
    proposedNames: string[] | null;
  };
  measurable: SmartAssessment & { proposedMeasures: string[] | null };
  actionable: SmartAssessment & { proposedActions: string[] | null };
  reasonable: SmartAssessment & { proposedReasons: string[] | null };
  timeBound: SmartAssessment & { proposedTimeFrames: string[] | null };
};

export type SmartCriteria = Omit<SmartServey, 'goal_id' | 'createdAt'>;

const definitions = {
  specific:
    'Specific оценивает, насколько название цели ясно и однозначно передаёт предполагаемый результат, изменение или достижение.',
  measurable:
    'Measurable оценивает, насколько достижение цели можно объективно проверить с помощью критериев, показателей, наблюдаемых результатов или условий завершения.',
  actionable:
    'Actionable оценивает наличие конкретных действий, задач и последовательности шагов, ведущих к ожидаемому результату.',
  reasonable:
    'Reasonable оценивает рациональность цели в контексте проекта, других целей, приоритетов и предполагаемой ценности результата.',
  timeBound:
    'Time-bound оценивает наличие и реалистичность временных рамок с учётом объёма работы, зависимостей и контекста.',
};

function emptyAssessment(definition: string): SmartAssessment {
  return {
    status: 'not_enough_data',
    score: 0,
    confidence: 0,
    definition,
    currentGoalConclusion: null,
    evidence: [],
    missingInformation: [],
  };
}

export function initialCriteria(): SmartCriteria {
  return {
    specific: {
      ...emptyAssessment(definitions.specific),
      currentNameConclusion: null,
      proposedNames: null,
    },
    measurable: { ...emptyAssessment(definitions.measurable), proposedMeasures: null },
    actionable: { ...emptyAssessment(definitions.actionable), proposedActions: null },
    reasonable: { ...emptyAssessment(definitions.reasonable), proposedReasons: null },
    timeBound: { ...emptyAssessment(definitions.timeBound), proposedTimeFrames: null },
  };
}

const text = Joi.string().trim().min(1).max(4000);
const optionalText = text.allow(null).required();
const list = Joi.array().items(text).max(30).required();
const proposals = list.allow(null);
const assessment = {
  status: Joi.string()
    .valid('excellent', 'good', 'needs_improvement', 'poor', 'not_enough_data')
    .required(),
  score: Joi.number().min(0).max(10).allow(null).required(),
  confidence: Joi.number().min(0).max(1).required(),
  definition: text.required(),
  currentGoalConclusion: optionalText,
  evidence: list,
  missingInformation: list,
};

export const smartCriteriaSchema = Joi.object({
  specific: Joi.object({
    ...assessment,
    currentNameConclusion: optionalText,
    proposedNames: proposals,
  }).required(),
  measurable: Joi.object({ ...assessment, proposedMeasures: proposals }).required(),
  actionable: Joi.object({ ...assessment, proposedActions: proposals }).required(),
  reasonable: Joi.object({ ...assessment, proposedReasons: proposals }).required(),
  timeBound: Joi.object({ ...assessment, proposedTimeFrames: proposals }).required(),
}).required();
