export interface DiffSegment {
  text: string;
  highlighted: boolean;
}

interface WordToken {
  raw: string;
  norm: string;
  index: number;
}

function normalizeWord(token: string): string {
  return token
    .replace(/^[.,;:!?()"'“”‘’[\]{}–—\-/]+|[.,;:!?()"'“”‘’[\]{}–—\-/]+$/g, '')
    .toLocaleLowerCase('vi');
}

function tokenizePreservingWhitespace(text: string): {
  parts: string[];
  words: WordToken[];
} {
  const parts = text.split(/(\s+)/).filter((part) => part.length > 0);
  const words: WordToken[] = [];

  parts.forEach((part, index) => {
    if (!/^\s+$/.test(part)) {
      const norm = normalizeWord(part);
      if (norm.length > 0) {
        words.push({ raw: part, norm, index });
      }
    }
  });

  return { parts, words };
}

function computeLcsMatchedIndices(
  sourceWords: WordToken[],
  targetWords: WordToken[]
): { matchedSource: Set<number>; matchedTarget: Set<number> } {
  const m = sourceWords.length;
  const n = targetWords.length;

  const dp: Uint16Array[] = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (sourceWords[i - 1].norm === targetWords[j - 1].norm) {
        dp[i][j] = dp[i - 1][j - 1] + 1;
      } else {
        dp[i][j] = dp[i - 1][j] >= dp[i][j - 1] ? dp[i - 1][j] : dp[i][j - 1];
      }
    }
  }

  const matchedSource = new Set<number>();
  const matchedTarget = new Set<number>();
  let i = m;
  let j = n;

  while (i > 0 && j > 0) {
    if (sourceWords[i - 1].norm === targetWords[j - 1].norm) {
      matchedSource.add(i - 1);
      matchedTarget.add(j - 1);
      i--;
      j--;
    } else if (dp[i - 1][j] >= dp[i][j - 1]) {
      i--;
    } else {
      j--;
    }
  }

  return { matchedSource, matchedTarget };
}

function buildSegmentsFromUnmatchedWords(
  parts: string[],
  words: WordToken[],
  matchedWordPositions: Set<number>
): { segments: DiffSegment[]; hasHighlights: boolean } {
  if (words.length === 0) {
    return { segments: [{ text: parts.join(''), highlighted: false }], hasHighlights: false };
  }

  const sharedCount = matchedWordPositions.size;
  const diffCount = words.length - sharedCount;

  // Avoid noisy full-sentence highlights when two long options share virtually nothing
  const isShortOption = words.length <= 7;
  const hasMeaningfulScaffold = sharedCount >= 2 && diffCount < words.length * 0.85;

  if (diffCount === 0 || (!isShortOption && !hasMeaningfulScaffold)) {
    return { segments: [{ text: parts.join(''), highlighted: false }], hasHighlights: false };
  }

  const highlightedPartIndices = new Set<number>();
  words.forEach((word, wordIdx) => {
    if (!matchedWordPositions.has(wordIdx)) {
      highlightedPartIndices.add(word.index);
    }
  });

  // Bridge whitespace tokens sandwiched between two highlighted word tokens for clean phrase spans
  for (let idx = 1; idx < parts.length - 1; idx++) {
    if (
      /^\s+$/.test(parts[idx]) &&
      highlightedPartIndices.has(idx - 1) &&
      highlightedPartIndices.has(idx + 1)
    ) {
      highlightedPartIndices.add(idx);
    }
  }

  const segments: DiffSegment[] = [];
  for (let idx = 0; idx < parts.length; idx++) {
    const highlighted = highlightedPartIndices.has(idx);
    const prev = segments[segments.length - 1];
    if (prev && prev.highlighted === highlighted) {
      prev.text += parts[idx];
    } else {
      segments.push({ text: parts[idx], highlighted });
    }
  }

  return {
    segments,
    hasHighlights: segments.some((seg) => seg.highlighted),
  };
}

export interface OptionDiffResult {
  wrongSegmentsByKey: Record<string, DiffSegment[]>;
  correctSegments: DiffSegment[];
  hasAnyDiffHighlight: boolean;
}

/**
 * Computes word/phrase-level differences between user-selected wrong option(s)
 * and the correct option so the learner immediately spots the distinguishing words.
 */
export function computeAnswerDifferences(
  options: Record<string, string>,
  correctKey: string,
  wrongKeys: string[]
): OptionDiffResult {
  const entries = Object.entries(options || {});
  const correctEntry = entries.find(([k]) => k.toUpperCase() === correctKey.toUpperCase());
  const resolvedCorrectKey = correctEntry?.[0];
  const correctText = correctEntry?.[1] || '';

  if (!resolvedCorrectKey || !correctText || wrongKeys.length === 0) {
    return {
      wrongSegmentsByKey: {},
      correctSegments: [{ text: correctText, highlighted: false }],
      hasAnyDiffHighlight: false,
    };
  }

  const correctTokenized = tokenizePreservingWhitespace(correctText);
  const wrongSegmentsByKey: Record<string, DiffSegment[]> = {};

  let bestComparisonMatchedTarget: Set<number> | null = null;
  let bestScore = -1;
  let hasAnyDiffHighlight = false;

  for (const wKey of wrongKeys) {
    const wrongEntry = entries.find(([k]) => k.toUpperCase() === wKey.toUpperCase());
    if (!wrongEntry) continue;

    const [actualWrongKey, wrongText] = wrongEntry;
    if (!wrongText || actualWrongKey === resolvedCorrectKey) continue;

    const wrongTokenized = tokenizePreservingWhitespace(wrongText);
    const { matchedSource, matchedTarget } = computeLcsMatchedIndices(
      wrongTokenized.words,
      correctTokenized.words
    );

    const wrongDiff = buildSegmentsFromUnmatchedWords(
      wrongTokenized.parts,
      wrongTokenized.words,
      matchedSource
    );
    wrongSegmentsByKey[actualWrongKey] = wrongDiff.segments;
    if (wrongDiff.hasHighlights) {
      hasAnyDiffHighlight = true;
    }

    // Prefer the wrong option with highest structural similarity to highlight the sharpest distinction on the correct answer
    const similarityScore = matchedTarget.size;
    if (similarityScore > bestScore) {
      bestScore = similarityScore;
      bestComparisonMatchedTarget = matchedTarget;
    }
  }

  const correctDiff = bestComparisonMatchedTarget
    ? buildSegmentsFromUnmatchedWords(
        correctTokenized.parts,
        correctTokenized.words,
        bestComparisonMatchedTarget
      )
    : { segments: [{ text: correctText, highlighted: false }], hasHighlights: false };

  if (correctDiff.hasHighlights) {
    hasAnyDiffHighlight = true;
  }

  return {
    wrongSegmentsByKey,
    correctSegments: correctDiff.segments,
    hasAnyDiffHighlight,
  };
}
