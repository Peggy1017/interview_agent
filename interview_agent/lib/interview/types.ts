import type { RoleId } from '@/lib/content/roles';
import type { QuestionType } from '@/lib/content/question-bank';

export type InterviewStage =
  | 'intro'
  | 'question'
  | 'follow_up'
  | 'closing_ask'
  | 'closing_done';

export type InterviewTurnMeta = {
  stage: InterviewStage;
  roleId: RoleId;
  questionId?: string;
  questionType?: QuestionType;
  followUpOfQuestionId?: string;
};

export type InterviewSession = {
  id: string;
  roleId: RoleId;
  startedAt: number;
  endedAt?: number;
  turns: {
    id: string;
    role: 'user' | 'assistant';
    content: string;
    createdAt: number;
    meta?: Partial<InterviewTurnMeta>;
    audio?: {
      durationMs?: number;
    };
  }[];
};

