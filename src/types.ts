export interface SourceReference {
  cell_type: string;
  cell_index: number | null;
  topic: string;
  source_answer?: string | null;
  textbook_section?: string | null;
}

export interface Question {
  id: number | string;
  chapterId?: number;
  difficulty?: string;
  bloom_level?: string;
  question_type?: string;
  knowledge_area?: string;
  cluster_id?: string;
  cluster_title?: string;
  cluster_order?: number;
  order_in_cluster?: number;
  content: string;
  options: Record<string, string>;
  correct_answer: string | null;
  explanation?: string;
  source_reference?: SourceReference;
}

export type ChapterUnitKind =
  | 'cluster'
  | 'precision_collection'
  | 'precision_date'
  | 'precision_congress'
  | 'precision_event'
  | 'precision_person'
  | 'precision_fact';

export interface Chapter {
  chapter: number;
  unitKey?: string;
  unitKind?: ChapterUnitKind;
  isTopic?: boolean;
  parentChapter?: number;
  clusterId?: string;
  topicName?: string;
  chapter_title?: string;
  timeLimit?: number; // Time limit in seconds
  knowledge_map?: {
    topics: string[];
  };
  questions: Question[];
}

export type MemoryLevel = 1 | 2 | 3 | 4;

export interface QuestionProgress {
  questionKey: string;
  chapterId: number;
  questionId: number | string;
  lastLevel: MemoryLevel;
  reviewCount: number;
  correctCount: number;
  wrongCount: number;
  consecutiveMastered: number;
  lastReviewedAt: number;
  nextReviewAt: number;
  intervalMinutes: number;
  lastWasWrong: boolean;
  recoveryStreak?: number;
  recoveryTarget?: number;
}

export interface SRSScheduleSettings {
  level1Minutes: number;
  level2Minutes: number;
  level3Minutes: number;
  level4StartMinutes: number;
  level4MaxMinutes: number;
}

export type SessionMode =
  | 'smart'
  | 'due'
  | 'unseen'
  | 'unmastered'
  | 'reinforcing'
  | 'wrong'
  | 'level1'
  | 'level2'
  | 'level3'
  | 'level4'
  | 'all';

export interface SavedChapterSession {
  unitKey?: string;
  chapterId: number;
  mode: SessionMode;
  modeLabel: string;
  questionIds: (number | string)[];
  initialTotal: number;
  completedCount: number;
  correctInSession: number;
  wrongInSession: number;
  levelCounts: Record<MemoryLevel, number>;
  startedAt: number;
  updatedAt: number;
}

export interface ChapterStats {
  total: number;
  unseen: number;
  unmastered: number;
  mastered: number;
  due: number;
  wrong: number;
  reinforcing: number;
  totalReviews: number;
  level1: number;
  level2: number;
  level3: number;
  level4: number;
}
