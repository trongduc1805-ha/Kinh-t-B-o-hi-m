import { Chapter, Question } from '../types';

const SHORT_CHAPTER_NAMES: Record<number, string> = {
  1: 'Khái niệm, đối tượng, phương pháp và ý nghĩa',
  2: 'Cơ sở, quá trình hình thành và phát triển',
  3: 'Độc lập dân tộc và Chủ nghĩa xã hội',
  4: 'Đảng Cộng sản và Nhà nước của dân',
  5: 'Đại đoàn kết dân tộc và đoàn kết quốc tế',
  6: 'Văn hóa, đạo đức và con người',
};

export function getShortChapterName(chapterNum: number, rawTitle?: string): string {
  if (SHORT_CHAPTER_NAMES[chapterNum]) {
    return SHORT_CHAPTER_NAMES[chapterNum];
  }
  if (!rawTitle) return `Chương ${chapterNum}`;
  return rawTitle.replace(/^CHƯƠNG\s*[IVXLCDM\d]+[\s:\-.]*/i, '').trim() || `Chương ${chapterNum}`;
}

export function resolveCorrectAnswer(q: Question): string {
  return (q.correct_answer || q.source_reference?.source_answer || '').trim().toUpperCase();
}

export function getQuestionTopic(q: Question): string {
  return (q.knowledge_area || q.source_reference?.topic || 'Khác').trim();
}

export function buildTopicUnitsForChapter(chapter: Chapter): Chapter[] {
  const topicOrder: string[] = [...(chapter.knowledge_map?.topics || [])];
  const grouped = new Map<string, Question[]>();

  (chapter.questions || []).forEach((q) => {
    const topic = getQuestionTopic(q);
    if (!grouped.has(topic)) {
      grouped.set(topic, []);
      if (!topicOrder.includes(topic)) {
        topicOrder.push(topic);
      }
    }
    grouped.get(topic)!.push(q);
  });

  return topicOrder
    .filter((topic) => (grouped.get(topic)?.length || 0) > 0)
    .map((topic) => ({
      chapter: chapter.chapter,
      unitKey: `topic_${chapter.chapter}_${topic}`,
      isTopic: true,
      parentChapter: chapter.chapter,
      topicName: topic,
      chapter_title: topic,
      questions: grouped.get(topic)!,
    }));
}
