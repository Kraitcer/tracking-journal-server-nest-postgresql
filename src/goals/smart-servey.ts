export type SmartServey = {
  specific: {
    status: 'newGoal' | 'corresponds';
    definition: string;
    currentNameConclusion: string | null;
    proposedNames: string[] | null;
  };
  mesurable: {
    status: 'newGoal' | 'corresponds';
    definition: string;
    currentGoalConclusion: string | null;
    proposedMeasures: string[] | null;
  };
  actionable: {
    status: 'newGoal' | 'corresponds';
    definition: string;
    currentGoalConclusion: string | null;
    proposedActions: string[] | null;
  };
  resonable: {
    status: 'newGoal' | 'corresponds';
    definition: string;
    currentGoalConclusion: string | null;
    proposedReasons: string[] | null;
  };
  timeBound: {
    status: 'newGoal' | 'corresponds';
    definition: string;
    currentGoalConclusion: string | null;
    proposedTimeFrames: string[] | null;
  };
};
