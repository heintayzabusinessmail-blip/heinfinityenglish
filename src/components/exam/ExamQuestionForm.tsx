import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link2, Plus, Scissors, Trash2 } from 'lucide-react';
import type {
  ExamAudioAsset,
  ExamBlueprintPart,
  ExamEssayTopic,
  ExamQuestionKeyEntry,
  ExamQuestionType,
  ExamReadingPassage,
  ExamStudentItem,
} from '../../types/exam';
import { makeOpaqueToken } from '../../utils/examStudio';

interface ExamQuestionFormProps {
  part: ExamBlueprintPart;
  initialItem?: ExamStudentItem | null;
  initialKey?: ExamQuestionKeyEntry | null;
  defaultType?: ExamQuestionType;
  defaultUnit?: string;
  defaultPoints?: number;
  passages: ExamReadingPassage[];
  audioAssets: ExamAudioAsset[];
  essayTopics: ExamEssayTopic[];
  onChangeEssayTopics?: (topics: ExamEssayTopic[]) => void;
  onLivePreview: (item: ExamStudentItem, keyEntry: ExamQuestionKeyEntry) => void;
  onSave: (
    item: ExamStudentItem,
    keyEntry: ExamQuestionKeyEntry,
    addAnother: boolean
  ) => void;
  onCancel: () => void;
}

const QUESTION_TYPES: Array<{
  id: ExamQuestionType;
  en: string;
  my: string;
  exampleEn: string;
  exampleMy: string;
}> = [
  {
    id: 'multiple_choice',
    en: 'Multiple choice',
    my: 'ရွေးချယ်ရန် (A/B/C/D)',
    exampleEn: 'Example: "She ____ to work by bus every morning." -> goes',
    exampleMy: 'ဥပမာ - "She ____ to work by bus every morning." -> goes',
  },
  {
    id: 'true_false_ng',
    en: 'True / False / Not given',
    my: 'မှန် / မှား / မဖော်ပြထား',
    exampleEn: 'Example: "The library opens at 7 am on Sundays." -> False',
    exampleMy: 'ဥပမာ - "The library opens at 7 am on Sundays." -> False',
  },
  {
    id: 'matching',
    en: 'Matching',
    my: 'တွဲဖက်ရန်',
    exampleEn: 'Example: Match 3–4 words on the left with their meanings on the right.',
    exampleMy: 'ဥပမာ - ဘယ်ဘက်စကားလုံးများကို ညာဘက်အဓိပ္ပာယ်များနှင့် တွဲပါ။',
  },
  {
    id: 'word_order',
    en: 'Word order',
    my: 'စကားလုံး အစီအစဉ်စီရန်',
    exampleEn: 'Example: Type "Have you ever visited Bagan?" — the app splits it into cards.',
    exampleMy: 'ဥပမာ - "Have you ever visited Bagan?" ဟု ရိုက်ပါ — ကတ်များအဖြစ် အလိုအလျောက် ခွဲပေးမည်။',
  },
  {
    id: 'sorting',
    en: 'Sorting into groups',
    my: 'အုပ်စုခွဲထည့်ရန်',
    exampleEn: 'Example: Sort "since 2020", "for two hours" into groups "Since" and "For".',
    exampleMy: 'ဥပမာ - "since 2020", "for two hours" တို့ကို "Since" နှင့် "For" အုပ်စုခွဲပါ။',
  },
  {
    id: 'find_mistake',
    en: 'Find the mistake',
    my: 'အမှားရှာပြီး ပြင်ရန်',
    exampleEn: 'Example: Split sentence -> tap wrong part "go" -> right correction "went".',
    exampleMy: 'ဥပမာ - ဝါကျကို ခွဲပါ -> မှားနေသည့် "go" ကို နှိပ်ပါ -> အမှန် "went" ဟု ထည့်ပါ။',
  },
  {
    id: 'stress_tap',
    en: 'Word stress tap',
    my: 'အသံဖိရွတ်ရမည့်အပိုင်း နှိပ်ရန်',
    exampleEn: 'Example: Split "in-for-MA-tion" into 4 parts and tap "MA".',
    exampleMy: 'ဥပမာ - "in-for-MA-tion" ကို ၄ ပိုင်းခွဲပြီး "MA" ကို နှိပ်ပါ။',
  },
  {
    id: 'fill_blank',
    en: 'Fill in the blank',
    my: 'ကွက်လပ်ဖြည့်ရန်',
    exampleEn: 'Example: "We have lived here ____ 2019." Accepted: since',
    exampleMy: 'ဥပမာ - "We have lived here ____ 2019." လက်ခံမည့်အဖြေ - since',
  },
  {
    id: 'essay',
    en: 'Essay writing',
    my: 'စာစီစာကုံး ရေးရန်',
    exampleEn: 'Example: Write 120–200 words about a skill you want to learn. (10 points)',
    exampleMy: 'ဥပမာ - သင်လေ့လာချင်သော ကျွမ်းကျင်မှုတစ်ခုအကြောင်း စာလုံး ၁၂၀–၂၀၀ ရေးပါ။ (၁၀ မှတ်)',
  },
];

function defaultTypeForPartCode(code: ExamBlueprintPart['code']): ExamQuestionType {
  switch (code) {
    case 'W':
      return 'word_order';
    case 'P':
      return 'stress_tap';
    case 'Essay':
      return 'essay';
    default:
      return 'multiple_choice';
  }
}

export const ExamQuestionForm: React.FC<ExamQuestionFormProps> = ({
  part,
  initialItem,
  initialKey,
  defaultType,
  defaultUnit = '',
  defaultPoints,
  passages,
  audioAssets,
  essayTopics,
  onChangeEssayTopics,
  onLivePreview,
  onSave,
  onCancel,
}) => {
  const { i18n } = useTranslation();
  const isMy = i18n.language === 'my';

  const qId = useMemo(
    () => initialItem?.id || makeOpaqueToken(`q_p${part.partNumber}`),
    [initialItem?.id, part.partNumber]
  );

  const [type, setType] = useState<ExamQuestionType>(
    initialItem?.type || defaultType || defaultTypeForPartCode(part.code)
  );
  const [prompt, setPrompt] = useState(initialItem?.prompt || '');
  const [points, setPoints] = useState<number>(
    initialItem?.points ?? defaultPoints ?? (part.code === 'Essay' ? 10 : 1)
  );
  const [unitTag, setUnitTag] = useState(initialItem?.unitTag || defaultUnit || '');
  const [lessonCode, setLessonCode] = useState(
    initialItem?.lessonCode || initialKey?.lessonCode || ''
  );
  const [grammarTopic, setGrammarTopic] = useState(
    initialItem?.grammarTopic || initialKey?.grammarTopic || ''
  );
  const [difficulty, setDifficulty] = useState<'easy' | 'medium' | 'hard'>(
    initialKey?.difficulty || 'medium'
  );
  const [explanation, setExplanation] = useState(initialKey?.explanation || '');
  const [passageId, setPassageId] = useState(initialItem?.passageId || passages[0]?.id || '');
  const [audioId, setAudioId] = useState(initialItem?.audioId || audioAssets[0]?.id || '');

  // 1. Multiple Choice
  const [mcOptions, setMcOptions] = useState<Array<{ id: string; text: string }>>(() => {
    if (initialItem?.type === 'multiple_choice' && initialItem.options?.length) {
      return initialItem.options;
    }
    return [
      { id: makeOpaqueToken('opt'), text: '' },
      { id: makeOpaqueToken('opt'), text: '' },
      { id: makeOpaqueToken('opt'), text: '' },
      { id: makeOpaqueToken('opt'), text: '' },
    ];
  });
  const [mcCorrectId, setMcCorrectId] = useState<string>(() => {
    if (initialItem?.type === 'multiple_choice' && initialKey?.correctOptionId) {
      return initialKey.correctOptionId;
    }
    return '';
  });

  // 2. True / False / Not given
  const [tfCorrect, setTfCorrect] = useState<'true' | 'false' | 'not_given'>(() => {
    if (initialItem?.type === 'true_false_ng' && initialItem.options && initialKey?.correctOptionId) {
      const found = initialItem.options.find((o) => o.id === initialKey.correctOptionId);
      const low = (found?.text || '').toLowerCase();
      if (low.includes('false')) return 'false';
      if (low.includes('not')) return 'not_given';
    }
    return 'true';
  });
  const [tfOptionIds] = useState(() => {
    if (initialItem?.type === 'true_false_ng' && initialItem.options?.length === 3) {
      return {
        true: initialItem.options[0].id,
        false: initialItem.options[1].id,
        not_given: initialItem.options[2].id,
      };
    }
    return {
      true: makeOpaqueToken('tf'),
      false: makeOpaqueToken('tf'),
      not_given: makeOpaqueToken('tf'),
    };
  });

  // 3. Matching
  const [matchPairs, setMatchPairs] = useState<
    Array<{ leftId: string; rightId: string; leftText: string; rightText: string }>
  >(() => {
    if (initialItem?.type === 'matching' && initialItem.matchingLeft?.length) {
      const rightMap = new Map(
        (initialItem.matchingRight || []).map((r) => [r.rightId, r.rightText])
      );
      return initialItem.matchingLeft.map((l) => {
        const mappedRightId = initialKey?.correctMatchMap?.[l.leftId] || makeOpaqueToken('mr');
        return {
          leftId: l.leftId,
          rightId: mappedRightId,
          leftText: l.leftText,
          rightText: rightMap.get(mappedRightId) || '',
        };
      });
    }
    return [
      { leftId: makeOpaqueToken('ml'), rightId: makeOpaqueToken('mr'), leftText: '', rightText: '' },
      { leftId: makeOpaqueToken('ml'), rightId: makeOpaqueToken('mr'), leftText: '', rightText: '' },
      { leftId: makeOpaqueToken('ml'), rightId: makeOpaqueToken('mr'), leftText: '', rightText: '' },
    ];
  });

  // 4. Word Order
  const [wordSentenceInput, setWordSentenceInput] = useState(() => {
    if (initialItem?.type === 'word_order' && initialKey?.correctWordOrder?.length) {
      const tokMap = new Map((initialItem.wordTokens || []).map((t) => [t.tokenId, t.text]));
      return initialKey.correctWordOrder.map((id) => tokMap.get(id) || id).join(' ');
    }
    return '';
  });
  const [wordCards, setWordCards] = useState<Array<{ tokenId: string; text: string }>>(() => {
    if (initialItem?.type === 'word_order' && initialKey?.correctWordOrder?.length) {
      const tokMap = new Map((initialItem.wordTokens || []).map((t) => [t.tokenId, t.text]));
      return initialKey.correctWordOrder.map((id) => ({
        tokenId: tokMap.has(id) ? id : makeOpaqueToken('w'),
        text: tokMap.get(id) || id,
      }));
    }
    return [];
  });
  const [altSentences, setAltSentences] = useState<string[]>(() =>
    (initialKey?.altWordOrders || []).map((arr) => (Array.isArray(arr) ? arr.join(' ') : String(arr)))
  );

  // 5. Sorting
  const [sortGroups, setSortGroups] = useState<
    Array<{ groupId: string; label: string; itemsText: string }>
  >(() => {
    if (initialItem?.type === 'sorting' && initialItem.sortingGroups?.length) {
      return initialItem.sortingGroups.map((g) => {
        const itemsInGroup = (initialItem.sortingItems || [])
          .filter((it) => initialKey?.correctSortMap?.[it.tokenId] === g.groupId)
          .map((it) => it.text);
        return {
          groupId: g.groupId,
          label: g.label,
          itemsText: itemsInGroup.join(', '),
        };
      });
    }
    return [
      { groupId: makeOpaqueToken('sg'), label: '', itemsText: '' },
      { groupId: makeOpaqueToken('sg'), label: '', itemsText: '' },
    ];
  });

  // 6. Find Mistake
  const [mistakeSentence, setMistakeSentence] = useState(() =>
    initialItem?.type === 'find_mistake'
      ? (initialItem.sentenceSegments || []).map((s) => s.text).join(' | ')
      : ''
  );
  const [mistakeSegments, setMistakeSegments] = useState<Array<{ segmentId: string; text: string }>>(
    () => (initialItem?.type === 'find_mistake' ? initialItem.sentenceSegments || [] : [])
  );
  const [wrongSegId, setWrongSegId] = useState(initialKey?.correctMistakeSegmentId || '');
  const [mistakeChoices, setMistakeChoices] = useState<Array<{ id: string; text: string }>>(() => {
    if (initialItem?.type === 'find_mistake' && initialItem.correctionOptions?.length) {
      return initialItem.correctionOptions;
    }
    return [
      { id: makeOpaqueToken('cor'), text: '' },
      { id: makeOpaqueToken('cor'), text: '' },
      { id: makeOpaqueToken('cor'), text: '' },
    ];
  });
  const [correctMistakeId, setCorrectMistakeId] = useState(
    initialKey?.correctCorrectionOptionId || ''
  );

  // 7. Stress Tap
  const [stressInput, setStressInput] = useState(() =>
    initialItem?.type === 'stress_tap'
      ? (initialItem.stressUnits || []).map((u) => u.text).join('-')
      : ''
  );
  const [stressUnits, setStressUnits] = useState<Array<{ unitId: string; text: string }>>(() =>
    initialItem?.type === 'stress_tap' ? initialItem.stressUnits || [] : []
  );
  const [stressedUnitId, setStressedUnitId] = useState(initialKey?.correctStressUnitId || '');

  // 8. Fill Blank
  const [acceptedBlanksText, setAcceptedBlanksText] = useState(() =>
    initialKey?.acceptedAnswers?.join('\n') || ''
  );

  // 9. Essay
  const [minWords, setMinWords] = useState(initialItem?.minWords ?? 120);
  const [maxWords, setMaxWords] = useState(initialItem?.maxWords ?? 220);

  const [formError, setFormError] = useState<string | null>(null);

  // Ensure default mcCorrectId points to first option when empty
  useEffect(() => {
    if (type === 'multiple_choice' && !mcCorrectId && mcOptions.length > 0) {
      setMcCorrectId(mcOptions[0].id);
    }
    if (type === 'find_mistake' && !correctMistakeId && mistakeChoices.length > 0) {
      setCorrectMistakeId(mistakeChoices[0].id);
    }
  }, [type, mcCorrectId, mcOptions, correctMistakeId, mistakeChoices]);

  // Build preview item & keyEntry whenever inputs change
  const built = useMemo(() => {
    const cleanPrompt =
      prompt.trim() ||
      (type === 'word_order'
        ? 'Put the words in the right order.'
        : type === 'matching'
          ? 'Match each word with its meaning.'
          : type === 'sorting'
            ? 'Sort each item into the right group.'
            : type === 'find_mistake'
              ? 'Tap the wrong part and choose the right correction.'
              : type === 'stress_tap'
                ? 'Tap the stressed part.'
                : '');

    const baseItem: ExamStudentItem = {
      id: qId,
      partNumber: part.partNumber,
      partCode: part.code,
      orderIndex: initialItem?.orderIndex || 1,
      type,
      prompt: cleanPrompt,
      points: Math.max(1, Number(points) || 1),
      ...(unitTag.trim() ? { unitTag: unitTag.trim() } : {}),
      ...(lessonCode.trim() ? { lessonCode: lessonCode.trim() } : {}),
      ...(grammarTopic.trim() ? { grammarTopic: grammarTopic.trim() } : {}),
      ...(part.code === 'R' && passageId ? { passageId } : {}),
      ...(part.code === 'L' && audioId ? { audioId } : {}),
    };

    const baseKey: ExamQuestionKeyEntry = {
      questionId: qId,
      partNumber: part.partNumber,
      partCode: part.code,
      type,
      points: Math.max(1, Number(points) || 1),
      difficulty,
      ...(unitTag.trim() ? { unitTag: unitTag.trim() } : {}),
      ...(lessonCode.trim() ? { lessonCode: lessonCode.trim() } : {}),
      ...(grammarTopic.trim() ? { grammarTopic: grammarTopic.trim() } : {}),
      ...(explanation.trim() ? { explanation: explanation.trim() } : {}),
      ...(initialKey?.fromQuestionBank ? { fromQuestionBank: true, bankQuestionId: initialKey.bankQuestionId } : {}),
    };

    if (type === 'multiple_choice') {
      const cleanOpts = mcOptions.filter((o) => o.text.trim());
      baseItem.options = cleanOpts;
      const corr = cleanOpts.find((o) => o.id === mcCorrectId) || cleanOpts[0];
      if (corr) {
        baseKey.correctOptionId = corr.id;
        baseKey.correctDisplay = corr.text;
      }
    } else if (type === 'true_false_ng') {
      baseItem.options = [
        { id: tfOptionIds.true, text: 'True' },
        { id: tfOptionIds.false, text: 'False' },
        { id: tfOptionIds.not_given, text: 'Not given' },
      ];
      baseKey.correctOptionId = tfOptionIds[tfCorrect];
      baseKey.correctDisplay =
        tfCorrect === 'true' ? 'True' : tfCorrect === 'false' ? 'False' : 'Not given';
    } else if (type === 'matching') {
      const validPairs = matchPairs.filter((p) => p.leftText.trim() && p.rightText.trim());
      baseItem.matchingLeft = validPairs.map((p) => ({
        leftId: p.leftId,
        leftText: p.leftText.trim(),
      }));
      // Shuffle right side deterministically so student preview looks realistic
      const rightSide = validPairs.map((p) => ({
        rightId: p.rightId,
        rightText: p.rightText.trim(),
      }));
      baseItem.matchingRight =
        rightSide.length > 1 ? [...rightSide.slice(1), rightSide[0]] : rightSide;
      const correctMatches: Record<string, string> = {};
      validPairs.forEach((p) => {
        correctMatches[p.leftId] = p.rightId;
      });
      baseKey.correctMatchMap = correctMatches;
      baseKey.correctDisplay = validPairs.map((p) => `${p.leftText} = ${p.rightText}`).join('; ');
    } else if (type === 'word_order') {
      const cards = wordCards.filter((c) => c.text.trim());
      // Shuffle cards slightly for student display
      const shuffled = cards.length > 2 ? [...cards.slice(1), cards[0]] : cards;
      baseItem.wordTokens = shuffled;
      baseKey.correctWordOrder = cards.map((c) => c.text);
      const cleanAlts = altSentences
        .map((s) => s.trim().split(/\s+/).filter(Boolean))
        .filter((arr) => arr.length >= 2);
      if (cleanAlts.length > 0) baseKey.altWordOrders = cleanAlts;
      baseKey.correctDisplay = cards.map((c) => c.text).join(' ');
    } else if (type === 'sorting') {
      const validGroups = sortGroups.filter((g) => g.label.trim());
      baseItem.sortingGroups = validGroups.map((g) => ({
        groupId: g.groupId,
        label: g.label.trim(),
      }));
      const sortingItems: Array<{ tokenId: string; text: string }> = [];
      const correctSortMap: Record<string, string> = {};
      validGroups.forEach((g, gi) => {
        const partsList = g.itemsText
          .split(/[,;\n]/)
          .map((s) => s.trim())
          .filter(Boolean);
        partsList.forEach((text, ii) => {
          const tid = `${qId}_si_${gi}_${ii}`;
          sortingItems.push({ tokenId: tid, text });
          correctSortMap[tid] = g.groupId;
        });
      });
      baseItem.sortingItems = sortingItems;
      baseKey.correctSortMap = correctSortMap;
      baseKey.correctDisplay = validGroups.map((g) => `${g.label}: ${g.itemsText}`).join(' | ');
    } else if (type === 'find_mistake') {
      const segs = mistakeSegments.filter((s) => s.text.trim());
      const choices = mistakeChoices.filter((c) => c.text.trim());
      baseItem.sentenceSegments = segs;
      baseItem.correctionOptions = choices;
      baseKey.correctMistakeSegmentId = wrongSegId || segs[0]?.segmentId || '';
      baseKey.correctCorrectionOptionId = correctMistakeId || choices[0]?.id || '';
      const wrongTxt = segs.find((s) => s.segmentId === baseKey.correctMistakeSegmentId)?.text || '';
      const corrTxt = choices.find((c) => c.id === baseKey.correctCorrectionOptionId)?.text || '';
      baseKey.correctDisplay = wrongTxt && corrTxt ? `${wrongTxt} -> ${corrTxt}` : corrTxt;
    } else if (type === 'stress_tap') {
      const units = stressUnits.filter((u) => u.text.trim());
      baseItem.stressUnits = units;
      baseKey.correctStressUnitId = stressedUnitId || units[0]?.unitId || '';
      baseKey.correctDisplay =
        units.find((u) => u.unitId === baseKey.correctStressUnitId)?.text || '';
    } else if (type === 'fill_blank') {
      baseItem.placeholder = 'Type your answer...';
      const accepted = acceptedBlanksText
        .split(/[\n|]/)
        .map((s: string) => s.trim())
        .filter(Boolean);
      baseKey.acceptedAnswers = accepted;
      baseKey.correctDisplay = accepted[0] || '';
    } else if (type === 'essay') {
      baseItem.minWords = Math.max(20, Number(minWords) || 120);
      baseItem.maxWords = Math.max(baseItem.minWords + 10, Number(maxWords) || 220);
      baseKey.correctDisplay = 'Teacher-marked essay (10 pts rubric)';
    }

    return { item: baseItem, keyEntry: baseKey };
  }, [
    qId,
    part.partNumber,
    part.code,
    initialItem?.orderIndex,
    type,
    prompt,
    points,
    unitTag,
    lessonCode,
    grammarTopic,
    difficulty,
    explanation,
    passageId,
    audioId,
    mcOptions,
    mcCorrectId,
    tfOptionIds,
    tfCorrect,
    matchPairs,
    wordCards,
    altSentences,
    sortGroups,
    mistakeSegments,
    mistakeChoices,
    wrongSegId,
    correctMistakeId,
    stressUnits,
    stressedUnitId,
    acceptedBlanksText,
    minWords,
    maxWords,
    initialKey?.fromQuestionBank,
    initialKey?.bankQuestionId,
  ]);

  const onLivePreviewRef = useRef(onLivePreview);
  onLivePreviewRef.current = onLivePreview;

  useEffect(() => {
    onLivePreviewRef.current(built.item, built.keyEntry);
  }, [built]);

  // Helpers for Word Order sentence splitting & join/split cards
  const handleSplitWordSentence = (raw: string) => {
    setWordSentenceInput(raw);
    const words = raw.trim().split(/\s+/).filter(Boolean);
    setWordCards(words.map((w) => ({ tokenId: makeOpaqueToken('w'), text: w })));
  };

  const handleJoinCardWithNext = (idx: number) => {
    if (idx >= wordCards.length - 1) return;
    const next = [...wordCards];
    next[idx] = {
      tokenId: next[idx].tokenId,
      text: `${next[idx].text} ${next[idx + 1].text}`,
    };
    next.splice(idx + 1, 1);
    setWordCards(next);
  };

  const handleSplitCard = (idx: number) => {
    const partsList = wordCards[idx].text.trim().split(/\s+/).filter(Boolean);
    if (partsList.length <= 1) return;
    const next = [...wordCards];
    next.splice(
      idx,
      1,
      ...partsList.map((w) => ({ tokenId: makeOpaqueToken('w'), text: w }))
    );
    setWordCards(next);
  };

  // Helpers for Find Mistake sentence splitting
  const handleSplitMistakeSentence = (raw: string) => {
    setMistakeSentence(raw);
    const partsList = raw.includes('|')
      ? raw
          .split('|')
          .map((s) => s.trim())
          .filter(Boolean)
      : raw.trim().split(/\s+/).filter(Boolean);
    const nextSegs = partsList.map((text, idx) => ({
      segmentId: mistakeSegments[idx]?.segmentId || makeOpaqueToken('seg'),
      text,
    }));
    setMistakeSegments(nextSegs);
    if (!nextSegs.some((s) => s.segmentId === wrongSegId) && nextSegs[0]) {
      setWrongSegId(nextSegs[0].segmentId);
    }
  };

  // Helpers for Stress Tap splitting
  const handleSplitStress = (raw: string) => {
    setStressInput(raw);
    const partsList = raw.includes('-')
      ? raw
          .split('-')
          .map((s) => s.trim())
          .filter(Boolean)
      : raw.trim().split(/\s+/).filter(Boolean);
    const nextUnits = partsList.map((text, idx) => ({
      unitId: stressUnits[idx]?.unitId || makeOpaqueToken('st'),
      text,
    }));
    setStressUnits(nextUnits);
    if (!nextUnits.some((u) => u.unitId === stressedUnitId) && nextUnits[0]) {
      setStressedUnitId(nextUnits[0].unitId);
    }
  };

  const validateAndSubmit = (addAnother: boolean) => {
    setFormError(null);
    const { item, keyEntry } = built;
    if (!item.prompt.trim()) {
      setFormError(isMy ? 'မေးခွန်းစာသား ထည့်ပေးပါ။' : 'Please write the question text.');
      return;
    }
    if (type === 'multiple_choice') {
      if (!item.options || item.options.length < 2) {
        setFormError(
          isMy ? 'အနည်းဆုံး ရွေးချယ်စရာ ၂ ခု ထည့်ပါ။' : 'Add at least 2 answer options.'
        );
        return;
      }
      if (!keyEntry.correctOptionId) {
        setFormError(isMy ? 'အဖြေမှန် ၁ ခု ရွေးပါ။' : 'Please mark one correct answer.');
        return;
      }
    } else if (type === 'matching') {
      if (!item.matchingLeft || item.matchingLeft.length < 2) {
        setFormError(isMy ? 'အနည်းဆုံး အတွဲ ၂ တွဲ ထည့်ပါ။' : 'Add at least 2 matching pairs.');
        return;
      }
    } else if (type === 'word_order') {
      if (!item.wordTokens || item.wordTokens.length < 2) {
        setFormError(
          isMy ? 'စာကြောင်းအမှန် ရိုက်ထည့်ပါ (စကားလုံး ၂ လုံးအထက်)။' : 'Type a sentence with at least 2 word cards.'
        );
        return;
      }
    } else if (type === 'sorting') {
      if (!item.sortingGroups || item.sortingGroups.length < 2 || !item.sortingItems?.length) {
        setFormError(
          isMy
            ? 'အနည်းဆုံး အုပ်စု ၂ ခုနှင့် စကားလုံးများ ထည့်ပါ။'
            : 'Add at least 2 groups and items inside them.'
        );
        return;
      }
    } else if (type === 'find_mistake') {
      if (!item.sentenceSegments || item.sentenceSegments.length < 2) {
        setFormError(
          isMy ? 'ဝါကျကို အနည်းဆုံး ၂ ပိုင်းခွဲပါ။' : 'Split the sentence into at least 2 parts.'
        );
        return;
      }
      if (!keyEntry.correctMistakeSegmentId) {
        setFormError(isMy ? 'မှားနေသည့်အပိုင်းကို နှိပ်ရွေးပါ။' : 'Tap the wrong part in the sentence.');
        return;
      }
      if (!item.correctionOptions || item.correctionOptions.length < 2) {
        setFormError(
          isMy
            ? 'အဖြေမှန်နှင့် အခြားရွေးချယ်စရာ အနည်းဆုံး ၂ ခု ထည့်ပါ။'
            : 'Add at least 2 correction choices and mark the right one.'
        );
        return;
      }
    } else if (type === 'stress_tap') {
      if (!item.stressUnits || item.stressUnits.length < 2) {
        setFormError(
          isMy ? 'အနည်းဆုံး အပိုင်း ၂ ပိုင်း ခွဲပါ။' : 'Split the word or sentence into at least 2 parts.'
        );
        return;
      }
      if (!keyEntry.correctStressUnitId) {
        setFormError(isMy ? 'အသံဖိရမည့်အပိုင်းကို နှိပ်ရွေးပါ။' : 'Tap the stressed part.');
        return;
      }
    } else if (type === 'fill_blank') {
      if (!item.prompt.includes('____')) {
        setFormError(
          isMy
            ? 'ကွက်လပ်နေရာအတွက် ____ ထည့်ပေးပါ။'
            : 'Include ____ in the question where the blank should be.'
        );
        return;
      }
      if (!keyEntry.acceptedAnswers || keyEntry.acceptedAnswers.length === 0) {
        setFormError(
          isMy ? 'လက်ခံမည့် အဖြေအမှန် အနည်းဆုံး ၁ ခု ထည့်ပါ။' : 'Add at least one accepted answer.'
        );
        return;
      }
    }

    onSave(item, keyEntry, addAnother);
  };

  const activeTypeInfo = QUESTION_TYPES.find((q) => q.id === type) || QUESTION_TYPES[0];

  return (
    <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-lg p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-stone-200 dark:border-slate-700">
        <div>
          <h3 className="text-base font-semibold text-stone-900 dark:text-slate-100">
            {initialItem
              ? isMy
                ? 'မေးခွန်း ပြင်ဆင်ရန်'
                : 'Edit question'
              : isMy
                ? 'မေးခွန်းအသစ် ထည့်ရန်'
                : 'Add question'}
          </h3>
          <p className="text-xs text-stone-500 dark:text-slate-400">
            {part.title} ({part.code})
          </p>
        </div>
        <select
          value={type}
          onChange={(e) => setType(e.target.value as ExamQuestionType)}
          className="px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-sm bg-white dark:bg-slate-800 text-stone-900 dark:text-slate-100 min-h-[42px]"
        >
          {QUESTION_TYPES.map((qt) => (
            <option key={qt.id} value={qt.id}>
              {isMy ? qt.my : qt.en}
            </option>
          ))}
        </select>
      </div>

      {/* One short example */}
      <p className="text-xs text-stone-600 dark:text-slate-300 bg-stone-50 dark:bg-slate-800/60 border border-stone-200 dark:border-slate-700 rounded-md px-3 py-2">
        {isMy ? activeTypeInfo.exampleMy : activeTypeInfo.exampleEn}
      </p>

      {/* Reading Passage / Listening Audio Link */}
      {part.code === 'R' && passages.length > 0 && (
        <div>
          <label className="block text-xs font-medium text-stone-700 dark:text-slate-300 mb-1">
            {isMy ? 'တွဲဖက်မည့် စာပိုဒ်' : 'Reading text for this question'}
          </label>
          <select
            value={passageId}
            onChange={(e) => setPassageId(e.target.value)}
            className="w-full px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-sm bg-white dark:bg-slate-800 text-stone-900 dark:text-slate-100 min-h-[42px]"
          >
            <option value="">{isMy ? '-- စာပိုဒ် မရွေးပါ --' : '-- No passage linked --'}</option>
            {passages.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </div>
      )}

      {part.code === 'L' && audioAssets.length > 0 && (
        <div>
          <label className="block text-xs font-medium text-stone-700 dark:text-slate-300 mb-1">
            {isMy ? 'တွဲဖက်မည့် အသံဖိုင်' : 'Listening audio for this question'}
          </label>
          <select
            value={audioId}
            onChange={(e) => setAudioId(e.target.value)}
            className="w-full px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-sm bg-white dark:bg-slate-800 text-stone-900 dark:text-slate-100 min-h-[42px]"
          >
            <option value="">{isMy ? '-- အသံဖိုင် မရွေးပါ --' : '-- No audio linked --'}</option>
            {audioAssets.map((a) => (
              <option key={a.id} value={a.id}>
                {a.title}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Main Question / Statement / Task Prompt */}
      <div>
        <label className="block text-xs font-medium text-stone-700 dark:text-slate-300 mb-1">
          {type === 'true_false_ng'
            ? isMy
              ? 'ဖော်ပြချက် စာကြောင်း'
              : 'Statement'
            : type === 'essay'
              ? isMy
                ? 'စာစီစာကုံး ညွှန်ကြားချက်'
                : 'Essay task instructions'
              : type === 'fill_blank'
                ? isMy
                  ? 'ကွက်လပ် (____) ပါဝင်သော ဝါကျ'
                  : 'Sentence with ____ for the blank'
                : isMy
                  ? 'မေးခွန်း'
                  : 'Question'}
        </label>
        <textarea
          rows={type === 'essay' ? 3 : 2}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder={
            type === 'fill_blank'
              ? 'We have lived here ____ 2019.'
              : type === 'word_order'
                ? 'Put the words in order to make a question.'
                : 'Write the question clearly...'
          }
          className="w-full px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-sm bg-white dark:bg-slate-800 text-stone-900 dark:text-slate-100"
        />
      </div>

      {/* TYPE-SPECIFIC FIELDS */}
      {type === 'multiple_choice' && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-medium text-stone-700 dark:text-slate-300">
              {isMy ? 'ရွေးချယ်စရာများ (အဖြေမှန်ကို နှိပ်ရွေးပါ)' : 'Options (tap the right answer)'}
            </label>
            {mcOptions.length < 6 && (
              <button
                type="button"
                onClick={() =>
                  setMcOptions((prev) => [...prev, { id: makeOpaqueToken('opt'), text: '' }])
                }
                className="inline-flex items-center gap-1 text-xs font-medium text-rose-800 dark:text-rose-300 hover:underline"
              >
                <Plus className="w-3.5 h-3.5" />
                {isMy ? 'ရွေးစရာ ထပ်ထည့်' : 'Add option'}
              </button>
            )}
          </div>
          {mcOptions.map((opt, idx) => {
            const isCorr = mcCorrectId === opt.id;
            return (
              <div key={opt.id} className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMcCorrectId(opt.id)}
                  className={`w-10 h-10 rounded-md border text-xs font-semibold shrink-0 transition-colors ${
                    isCorr
                      ? 'bg-emerald-700 border-emerald-700 text-white'
                      : 'border-stone-300 dark:border-slate-600 text-stone-600 dark:text-slate-300 hover:border-emerald-600'
                  }`}
                  title={isMy ? 'အဖြေမှန်အဖြစ် သတ်မှတ်' : 'Mark as right answer'}
                >
                  {String.fromCharCode(65 + idx)}
                </button>
                <input
                  type="text"
                  value={opt.text}
                  onChange={(e) =>
                    setMcOptions((prev) =>
                      prev.map((o) => (o.id === opt.id ? { ...o, text: e.target.value } : o))
                    )
                  }
                  placeholder={`Option ${String.fromCharCode(65 + idx)}`}
                  className="flex-1 px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-sm bg-white dark:bg-slate-800 text-stone-900 dark:text-slate-100 min-h-[42px]"
                />
                {mcOptions.length > 2 && (
                  <button
                    type="button"
                    onClick={() => setMcOptions((prev) => prev.filter((o) => o.id !== opt.id))}
                    className="p-2 text-stone-400 hover:text-rose-700"
                    aria-label="Remove option"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {type === 'true_false_ng' && (
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-stone-700 dark:text-slate-300">
            {isMy ? 'အဖြေမှန်' : 'Right answer'}
          </label>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'true', label: 'True' },
                { id: 'false', label: 'False' },
                { id: 'not_given', label: 'Not given' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTfCorrect(opt.id)}
                className={`py-2.5 px-3 border rounded-md text-sm font-medium min-h-[44px] transition-colors ${
                  tfCorrect === opt.id
                    ? 'bg-emerald-700 border-emerald-700 text-white'
                    : 'border-stone-300 dark:border-slate-600 text-stone-700 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {type === 'matching' && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-medium text-stone-700 dark:text-slate-300">
              {isMy
                ? 'တွဲဖက်ရမည့် အတွဲများ (ကျောင်းသားဘက်တွင် ညာဘက်ကို အလိုအလျောက် ရောနှောပြမည်)'
                : 'Matching pairs (the app mixes the right side for students)'}
            </label>
            {matchPairs.length < 6 && (
              <button
                type="button"
                onClick={() =>
                  setMatchPairs((prev) => [
                    ...prev,
                    {
                      leftId: makeOpaqueToken('ml'),
                      rightId: makeOpaqueToken('mr'),
                      leftText: '',
                      rightText: '',
                    },
                  ])
                }
                className="inline-flex items-center gap-1 text-xs font-medium text-rose-800 dark:text-rose-300 hover:underline"
              >
                <Plus className="w-3.5 h-3.5" /> {isMy ? 'အတွဲ ထပ်ထည့်' : 'Add pair'}
              </button>
            )}
          </div>
          {matchPairs.map((pair, idx) => (
            <div key={pair.leftId} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
              <input
                type="text"
                value={pair.leftText}
                onChange={(e) =>
                  setMatchPairs((prev) =>
                    prev.map((p, i) => (i === idx ? { ...p, leftText: e.target.value } : p))
                  )
                }
                placeholder={`Left ${idx + 1}`}
                className="sm:col-span-5 px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-sm bg-white dark:bg-slate-800 min-h-[42px]"
              />
              <input
                type="text"
                value={pair.rightText}
                onChange={(e) =>
                  setMatchPairs((prev) =>
                    prev.map((p, i) => (i === idx ? { ...p, rightText: e.target.value } : p))
                  )
                }
                placeholder={`Matching meaning ${idx + 1}`}
                className="sm:col-span-6 px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-sm bg-white dark:bg-slate-800 min-h-[42px]"
              />
              <div className="sm:col-span-1 flex justify-end">
                {matchPairs.length > 2 && (
                  <button
                    type="button"
                    onClick={() => setMatchPairs((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-2 text-stone-400 hover:text-rose-700"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {type === 'word_order' && (
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-stone-700 dark:text-slate-300 mb-1">
              {isMy ? 'စာကြောင်းအမှန် ရိုက်ထည့်ပါ' : 'Type the right sentence'}
            </label>
            <input
              type="text"
              value={wordSentenceInput}
              onChange={(e) => handleSplitWordSentence(e.target.value)}
              placeholder="Have you ever visited Bagan?"
              className="w-full px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-sm bg-white dark:bg-slate-800 min-h-[42px]"
            />
          </div>
          {wordCards.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs text-stone-500 dark:text-slate-400">
                {isMy
                  ? 'စကားလုံးကတ်များ (ကတ် ၂ ခု ပေါင်းရန် သို့မဟုတ် ခွဲရန် နှိပ်ပါ)'
                  : 'Word cards (join two cards together or split a card back apart)'}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {wordCards.map((card, idx) => (
                  <div
                    key={card.tokenId}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-stone-300 dark:border-slate-600 rounded-md bg-stone-50 dark:bg-slate-800 text-sm"
                  >
                    <span className="font-medium">{card.text}</span>
                    {card.text.includes(' ') && (
                      <button
                        type="button"
                        onClick={() => handleSplitCard(idx)}
                        title="Split card"
                        className="p-1 text-stone-500 hover:text-rose-700"
                      >
                        <Scissors className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {idx < wordCards.length - 1 && (
                      <button
                        type="button"
                        onClick={() => handleJoinCardWithNext(idx)}
                        title="Join with next word"
                        className="p-1 text-stone-500 hover:text-emerald-700"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-stone-700 dark:text-slate-300">
                {isMy ? 'အခြား လက်ခံနိုင်သော စာကြောင်းအမှန်များ (ရွေးချယ်ရန်)' : 'Other right sentences (optional)'}
              </label>
              <button
                type="button"
                onClick={() => setAltSentences((prev) => [...prev, ''])}
                className="text-xs font-medium text-rose-800 dark:text-rose-300 hover:underline"
              >
                + {isMy ? 'ထပ်ထည့်' : 'Add alternative'}
              </button>
            </div>
            {altSentences.map((s, idx) => (
              <div key={idx} className="flex gap-2">
                <input
                  type="text"
                  value={s}
                  onChange={(e) =>
                    setAltSentences((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))
                  }
                  placeholder="Another accepted word order..."
                  className="flex-1 px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-sm bg-white dark:bg-slate-800"
                />
                <button
                  type="button"
                  onClick={() => setAltSentences((prev) => prev.filter((_, i) => i !== idx))}
                  className="p-2 text-stone-400 hover:text-rose-700"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {type === 'sorting' && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-medium text-stone-700 dark:text-slate-300">
              {isMy ? 'အုပ်စု ၂ ခုမှ ၄ ခု (စကားလုံးများကို ကော်မာခံ၍ ရေးပါ)' : 'Groups (2–4 groups; separate items with commas)'}
            </label>
            {sortGroups.length < 4 && (
              <button
                type="button"
                onClick={() =>
                  setSortGroups((prev) => [
                    ...prev,
                    { groupId: makeOpaqueToken('sg'), label: '', itemsText: '' },
                  ])
                }
                className="text-xs font-medium text-rose-800 dark:text-rose-300 hover:underline"
              >
                + {isMy ? 'အုပ်စု ထပ်ထည့်' : 'Add group'}
              </button>
            )}
          </div>
          {sortGroups.map((grp, idx) => (
            <div
              key={grp.groupId}
              className="p-3 border border-stone-200 dark:border-slate-700 rounded-md space-y-2 bg-stone-50/50 dark:bg-slate-800/40"
            >
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={grp.label}
                  onChange={(e) =>
                    setSortGroups((prev) =>
                      prev.map((g, i) => (i === idx ? { ...g, label: e.target.value } : g))
                    )
                  }
                  placeholder={`Group ${idx + 1} name (e.g. Since)`}
                  className="flex-1 px-3 py-1.5 border border-stone-300 dark:border-slate-600 rounded text-sm bg-white dark:bg-slate-800"
                />
                {sortGroups.length > 2 && (
                  <button
                    type="button"
                    onClick={() => setSortGroups((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-1.5 text-stone-400 hover:text-rose-700"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
              <input
                type="text"
                value={grp.itemsText}
                onChange={(e) =>
                  setSortGroups((prev) =>
                    prev.map((g, i) => (i === idx ? { ...g, itemsText: e.target.value } : g))
                  )
                }
                placeholder="Items in this group, e.g. 2020, Monday, last July"
                className="w-full px-3 py-1.5 border border-stone-300 dark:border-slate-600 rounded text-sm bg-white dark:bg-slate-800"
              />
            </div>
          ))}
        </div>
      )}

      {type === 'find_mistake' && (
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-stone-700 dark:text-slate-300 mb-1">
              {isMy
                ? 'အမှားပါသော ဝါကျ (အပိုင်းခွဲရန် | သုံးနိုင်သည်၊ မသုံးပါက စကားလုံးတစ်လုံးချင်း ခွဲပေးမည်)'
                : 'Sentence with one mistake (use | to group words, or just type spaces)'}
            </label>
            <input
              type="text"
              value={mistakeSentence}
              onChange={(e) => handleSplitMistakeSentence(e.target.value)}
              placeholder="Yesterday | I go | to the market | with my sister."
              className="w-full px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-sm bg-white dark:bg-slate-800 min-h-[42px]"
            />
          </div>
          {mistakeSegments.length > 0 && (
            <div>
              <p className="text-xs font-medium text-stone-700 dark:text-slate-300 mb-1.5">
                {isMy ? 'မှားနေသည့်အပိုင်းကို နှိပ်ရွေးပါ' : 'Tap the wrong part'}
              </p>
              <div className="flex flex-wrap gap-2">
                {mistakeSegments.map((seg) => (
                  <button
                    key={seg.segmentId}
                    type="button"
                    onClick={() => setWrongSegId(seg.segmentId)}
                    className={`px-3 py-2 border rounded-md text-sm font-medium min-h-[42px] ${
                      wrongSegId === seg.segmentId
                        ? 'bg-rose-800 border-rose-800 text-white'
                        : 'border-stone-300 dark:border-slate-600 text-stone-800 dark:text-slate-200'
                    }`}
                  >
                    {seg.text}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-stone-700 dark:text-slate-300">
                {isMy ? 'ပြင်ဆင်ရန် ရွေးစရာများ (အမှန်ကို နှိပ်ရွေးပါ)' : 'Correction choices (tap the right one)'}
              </label>
              {mistakeChoices.length < 4 && (
                <button
                  type="button"
                  onClick={() =>
                    setMistakeChoices((prev) => [...prev, { id: makeOpaqueToken('cor'), text: '' }])
                  }
                  className="text-xs font-medium text-rose-800 dark:text-rose-300 hover:underline"
                >
                  + {isMy ? 'ရွေးစရာ ထပ်ထည့်' : 'Add choice'}
                </button>
              )}
            </div>
            {mistakeChoices.map((ch, idx) => (
              <div key={ch.id} className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCorrectMistakeId(ch.id)}
                  className={`px-3 h-10 rounded-md border text-xs font-semibold shrink-0 ${
                    correctMistakeId === ch.id
                      ? 'bg-emerald-700 border-emerald-700 text-white'
                      : 'border-stone-300 dark:border-slate-600 text-stone-600 dark:text-slate-300'
                  }`}
                >
                  {correctMistakeId === ch.id ? 'Right' : `#${idx + 1}`}
                </button>
                <input
                  type="text"
                  value={ch.text}
                  onChange={(e) =>
                    setMistakeChoices((prev) =>
                      prev.map((c) => (c.id === ch.id ? { ...c, text: e.target.value } : c))
                    )
                  }
                  placeholder={idx === 0 ? 'Right correction (e.g. I went)' : 'Wrong choice'}
                  className="flex-1 px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-sm bg-white dark:bg-slate-800 min-h-[42px]"
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {type === 'stress_tap' && (
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-stone-700 dark:text-slate-300 mb-1">
              {isMy
                ? 'အပိုင်းခွဲထားသော စကားလုံး သို့မဟုတ် ဝါကျ (- ဖြင့် ခွဲပါ)'
                : 'Word or sentence split with - (hyphens) or spaces'}
            </label>
            <input
              type="text"
              value={stressInput}
              onChange={(e) => handleSplitStress(e.target.value)}
              placeholder="in-for-ma-tion"
              className="w-full px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-sm bg-white dark:bg-slate-800 min-h-[42px]"
            />
          </div>
          {stressUnits.length > 0 && (
            <div>
              <p className="text-xs font-medium text-stone-700 dark:text-slate-300 mb-1.5">
                {isMy ? 'အသံဖိရွတ်ရမည့်အပိုင်းကို နှိပ်ရွေးပါ' : 'Tap the stressed part'}
              </p>
              <div className="flex flex-wrap gap-2">
                {stressUnits.map((u) => (
                  <button
                    key={u.unitId}
                    type="button"
                    onClick={() => setStressedUnitId(u.unitId)}
                    className={`px-4 py-2.5 border rounded-md text-base font-semibold min-h-[46px] ${
                      stressedUnitId === u.unitId
                        ? 'bg-emerald-700 border-emerald-700 text-white'
                        : 'border-stone-300 dark:border-slate-600 text-stone-800 dark:text-slate-200'
                    }`}
                  >
                    {u.text}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {type === 'fill_blank' && (
        <div>
          <label className="block text-xs font-medium text-stone-700 dark:text-slate-300 mb-1">
            {isMy
              ? 'လက်ခံမည့် အဖြေအမှန်များ (တစ်ကြောင်းလျှင် တစ်ခု ရေးပါ)'
              : 'Accepted right answers (one per line)'}
          </label>
          <textarea
            rows={3}
            value={acceptedBlanksText}
            onChange={(e) => setAcceptedBlanksText(e.target.value)}
            placeholder={"since\nsince the year"}
            className="w-full px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-sm bg-white dark:bg-slate-800"
          />
        </div>
      )}

      {type === 'essay' && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-stone-700 dark:text-slate-300 mb-1">
                {isMy ? 'အနည်းဆုံး စာလုံးရေ' : 'Min words'}
              </label>
              <input
                type="number"
                min={20}
                max={2000}
                value={minWords}
                onChange={(e) => setMinWords(Number(e.target.value) || 120)}
                className="w-full px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-sm bg-white dark:bg-slate-800 tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 dark:text-slate-300 mb-1">
                {isMy ? 'အများဆုံး စာလုံးရေ' : 'Max words'}
              </label>
              <input
                type="number"
                min={30}
                max={3000}
                value={maxWords}
                onChange={(e) => setMaxWords(Number(e.target.value) || 220)}
                className="w-full px-3 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-sm bg-white dark:bg-slate-800 tabular-nums"
              />
            </div>
          </div>

          {/* Fixed 10-point rubric */}
          <div className="p-3 rounded-md bg-stone-50 dark:bg-slate-800/60 border border-stone-200 dark:border-slate-700 text-xs space-y-1">
            <p className="font-semibold text-stone-800 dark:text-slate-200">
              {isMy ? 'အမှတ်ပေးစနစ် (စုစုပေါင်း ၁၀ မှတ်)' : 'Essay marking guide (10 points total)'}
            </p>
            <p className="text-stone-600 dark:text-slate-300">
              Task 3 · Organisation 2 · Grammar 3 · Vocabulary 2
            </p>
          </div>

          {/* Optional 2-4 essay topics so students get different topics automatically */}
          {onChangeEssayTopics && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-stone-700 dark:text-slate-300">
                  {isMy
                    ? 'ခေါင်းစဉ်ခွဲများ (၂ ခုမှ ၄ ခု ထည့်ပါက ကျောင်းသားတစ်ဦးချင်း ခွဲပေးမည်)'
                    : 'Optional topics (add 2–4 topics so students get different topics)'}
                </label>
                {essayTopics.length < 4 && (
                  <button
                    type="button"
                    onClick={() =>
                      onChangeEssayTopics([
                        ...essayTopics,
                        {
                          index: essayTopics.length,
                          title: `Topic ${essayTopics.length + 1}`,
                          prompt: '',
                          minWords,
                          maxWords,
                        },
                      ])
                    }
                    className="text-xs font-medium text-rose-800 dark:text-rose-300 hover:underline"
                  >
                    + {isMy ? 'ခေါင်းစဉ် ထပ်ထည့်' : 'Add topic'}
                  </button>
                )}
              </div>
              {essayTopics.map((topic, idx) => (
                <div
                  key={idx}
                  className="p-2.5 border border-stone-200 dark:border-slate-700 rounded-md space-y-1.5"
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={topic.title}
                      onChange={(e) =>
                        onChangeEssayTopics(
                          essayTopics.map((t, i) =>
                            i === idx ? { ...t, title: e.target.value } : t
                          )
                        )
                      }
                      placeholder={`Topic ${idx + 1} title`}
                      className="flex-1 px-2.5 py-1.5 border border-stone-300 dark:border-slate-600 rounded text-xs bg-white dark:bg-slate-800"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        onChangeEssayTopics(
                          essayTopics
                            .filter((_, i) => i !== idx)
                            .map((t, i) => ({ ...t, index: i }))
                        )
                      }
                      className="p-1 text-stone-400 hover:text-rose-700"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    value={topic.prompt}
                    onChange={(e) =>
                      onChangeEssayTopics(
                        essayTopics.map((t, i) =>
                          i === idx ? { ...t, prompt: e.target.value, minWords, maxWords } : t
                        )
                      )
                    }
                    placeholder="Write the topic prompt..."
                    className="w-full px-2.5 py-1.5 border border-stone-300 dark:border-slate-600 rounded text-xs bg-white dark:bg-slate-800"
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Common metadata row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-stone-200 dark:border-slate-700">
        <div>
          <label className="block text-xs text-stone-600 dark:text-slate-400 mb-1">
            {isMy ? 'အမှတ်' : 'Points'}
          </label>
          <input
            type="number"
            min={1}
            max={20}
            value={points}
            onChange={(e) => setPoints(Math.max(1, Number(e.target.value) || 1))}
            className="w-full px-2.5 py-2 border border-stone-300 dark:border-slate-600 rounded text-sm bg-white dark:bg-slate-800 tabular-nums"
          />
        </div>
        <div>
          <label className="block text-xs text-stone-600 dark:text-slate-400 mb-1">
            {isMy ? 'ယူနစ်' : 'Unit'}
          </label>
          <input
            type="text"
            value={unitTag}
            onChange={(e) => setUnitTag(e.target.value)}
            placeholder="Unit 1"
            className="w-full px-2.5 py-2 border border-stone-300 dark:border-slate-600 rounded text-sm bg-white dark:bg-slate-800"
          />
        </div>
        <div>
          <label className="block text-xs text-stone-600 dark:text-slate-400 mb-1">
            {isMy ? 'သင်ခန်းစာ' : 'Lesson'}
          </label>
          <input
            type="text"
            value={lessonCode}
            onChange={(e) => setLessonCode(e.target.value)}
            placeholder="1A"
            className="w-full px-2.5 py-2 border border-stone-300 dark:border-slate-600 rounded text-sm bg-white dark:bg-slate-800"
          />
        </div>
        <div>
          <label className="block text-xs text-stone-600 dark:text-slate-400 mb-1">
            {isMy ? 'ခက်ခဲမှု' : 'Difficulty'}
          </label>
          <select
            value={difficulty}
            onChange={(e) => setDifficulty(e.target.value as 'easy' | 'medium' | 'hard')}
            className="w-full px-2.5 py-2 border border-stone-300 dark:border-slate-600 rounded text-sm bg-white dark:bg-slate-800"
          >
            <option value="easy">{isMy ? 'လွယ်' : 'Easy'}</option>
            <option value="medium">{isMy ? 'အလယ်အလတ်' : 'Medium'}</option>
            <option value="hard">{isMy ? 'ခက်' : 'Hard'}</option>
          </select>
        </div>
      </div>

      {/* Teacher-only explanation & skill point */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div>
          <label className="block text-xs text-stone-600 dark:text-slate-400 mb-1">
            {isMy ? 'ရှင်းလင်းချက် (ဆရာသာမြင်ရ)' : 'Explanation (saved in answer key only)'}
          </label>
          <input
            type="text"
            value={explanation}
            onChange={(e) => setExplanation(e.target.value)}
            placeholder="Why this answer is right..."
            className="w-full px-2.5 py-2 border border-stone-300 dark:border-slate-600 rounded text-sm bg-white dark:bg-slate-800"
          />
        </div>
        <div>
          <label className="block text-xs text-stone-600 dark:text-slate-400 mb-1">
            {isMy ? 'သဒ္ဒါ / စွမ်းရည်အချက်' : 'Skill / grammar point'}
          </label>
          <input
            type="text"
            value={grammarTopic}
            onChange={(e) => setGrammarTopic(e.target.value)}
            placeholder="Present perfect"
            className="w-full px-2.5 py-2 border border-stone-300 dark:border-slate-600 rounded text-sm bg-white dark:bg-slate-800"
          />
        </div>
      </div>

      {formError && (
        <div className="p-3 rounded-md bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200">
          {formError}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-stone-200 dark:border-slate-700">
        <button
          type="button"
          onClick={onCancel}
          className="px-3.5 py-2 border border-stone-300 dark:border-slate-600 rounded-md text-sm font-medium text-stone-700 dark:text-slate-200 min-h-[42px]"
        >
          {isMy ? 'မလုပ်တော့ပါ' : 'Cancel'}
        </button>
        {!initialItem && (
          <button
            type="button"
            onClick={() => validateAndSubmit(true)}
            className="px-3.5 py-2 border border-rose-800 text-rose-800 dark:text-rose-300 dark:border-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-md text-sm font-medium min-h-[42px]"
          >
            {isMy ? 'သိမ်းပြီး နောက်တစ်ပုဒ်ထည့်' : 'Save and add another'}
          </button>
        )}
        <button
          type="button"
          onClick={() => validateAndSubmit(false)}
          className="px-4 py-2 bg-rose-800 hover:bg-rose-900 text-white rounded-md text-sm font-medium min-h-[42px]"
        >
          {isMy ? 'သိမ်းမည်' : 'Save question'}
        </button>
      </div>
    </div>
  );
};
