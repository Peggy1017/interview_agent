import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app/app-header';
import { PageFrame } from '@/components/app/page-frame';
import { ThemedText } from '@/components/themed-text';
import { ThemedTextInput } from '@/components/themed-text-input';
import { ThemedView } from '@/components/themed-view';
import { AppButton } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { LearnPracticeOverallFeedbackSections } from '@/components/learn-practice-overall-feedback';
import { FormattedFeedbackText } from '@/components/ui/formatted-feedback-text';
import { getApiBaseUrl } from '@/constants/api';
import { Colors, UI } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import {
  fetchLearnPracticeQuestions,
  gradeLearnPracticeAnswer,
  summarizeLearnPractice,
  type LearnPracticeRound,
  type LearnPracticeSummaryPayload,
} from '@/lib/api/learn-practice';
import { getUsername } from '@/lib/auth/session';
import { getRole, ROLES, type RoleId } from '@/lib/content/roles';
import { useLocalSearchParams, useRouter } from 'expo-router';

const CREAM_BG = '#FFF8F0';
const CARD_CREAM = '#FFFBF5';
const ACCENT = '#6EB0F8';
const TOTAL = 10;

/** 跳过本题：本地记 0 分，不请求单题评分模型（与 agent_setting isSkippedPracticeAnswer 一致） */
const SKIP_ROUND_ANSWER = '（已跳过）';
const SKIP_ROUND_FEEDBACK = '你已跳过本题，本题记 0 分。可直接进入下一题。';

function paramFirst(v: string | string[] | undefined): string | undefined {
  const s = Array.isArray(v) ? v[0] : v;
  return typeof s === 'string' && s.length > 0 ? s : undefined;
}

export default function LearnPracticeScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ roleId?: string }>();
  const roleId = (paramFirst(params.roleId) as RoleId) ?? 'java_backend';
  const roleMeta = useMemo(() => ROLES.find((r) => r.id === roleId) ?? ROLES[0], [roleId]);

  const scheme = useColorScheme();
  const palette = Colors[scheme ?? 'light'];
  const insets = useSafeAreaInsets();
  const { height: winH } = useWindowDimensions();
  /** 练习页：内容区至少一屏高，底部留白由 spacer 吸收，避免题目与输入全挤在上半屏 */
  const practiceScrollMinH = Math.max(440, winH - insets.top - 56 - insets.bottom - 12);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [questions, setQuestions] = useState<string[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answer, setAnswer] = useState('');
  const [grading, setGrading] = useState(false);
  const roundsRef = useRef<LearnPracticeRound[]>([]);
  /** 本题已提交，等待点「下一题」或最后一题后进入总评 */
  const [pendingFeedback, setPendingFeedback] = useState<{ score: number; feedback: string } | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summary, setSummary] = useState<LearnPracticeSummaryPayload | null>(null);

  const cardChrome = useMemo(
    () => [styles.cardSurface, styles.cardShadow, { borderColor: palette.cardBorder, backgroundColor: CARD_CREAM }],
    [palette.cardBorder],
  );

  const loadQuestions = useCallback(async () => {
    setError(null);
    setSummary(null);
    setPendingFeedback(null);
    roundsRef.current = [];
    setCurrentIndex(0);
    setAnswer('');
    const base = getApiBaseUrl();
    if (!base) {
      setError('未配置 EXPO_PUBLIC_API_BASE_URL');
      setLoading(false);
      return;
    }
    const uid = ((await getUsername()) ?? '').trim();
    if (!uid) {
      setError('请先登录');
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const { questions: qs } = await fetchLearnPracticeQuestions(uid, roleId);
      const texts = qs.map((q) => String(q.text || '').trim()).filter(Boolean);
      if (texts.length !== TOTAL) {
        throw new Error(`题目数量异常（${texts.length}/${TOTAL}）`);
      }
      setQuestions(texts);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setQuestions([]);
    } finally {
      setLoading(false);
    }
  }, [roleId]);

  useEffect(() => {
    void loadQuestions();
  }, [loadQuestions]);

  const currentQuestion = questions[currentIndex] ?? '';

  const gradeWithAnswer = useCallback(
    async (answerText: string) => {
      const uid = ((await getUsername()) ?? '').trim();
      const a = answerText.trim();
      if (!uid || !a || !currentQuestion) return;
      setGrading(true);
      setError(null);
      try {
        const { score, feedback, dimensionScores } = await gradeLearnPracticeAnswer({
          userId: uid,
          roleId,
          questionIndex: currentIndex,
          question: currentQuestion,
          answer: a,
        });
        const round: LearnPracticeRound = {
          question: currentQuestion,
          answer: a,
          score,
          feedback,
          ...(dimensionScores && Object.keys(dimensionScores).length >= 8 ? { dimensionScores } : {}),
        };
        roundsRef.current = [...roundsRef.current, round];
        setPendingFeedback({ score, feedback });
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setGrading(false);
      }
    },
    [currentIndex, currentQuestion, roleId],
  );

  const onSubmitAnswer = useCallback(() => {
    void gradeWithAnswer(answer);
  }, [answer, gradeWithAnswer]);

  const onSkipQuestion = useCallback(() => {
    if (!currentQuestion) return;
    const round: LearnPracticeRound = {
      question: currentQuestion,
      answer: SKIP_ROUND_ANSWER,
      score: 0,
      feedback: SKIP_ROUND_FEEDBACK,
    };
    roundsRef.current = [...roundsRef.current, round];
    setError(null);
    setPendingFeedback({ score: 0, feedback: SKIP_ROUND_FEEDBACK });
  }, [currentQuestion]);

  const goNextOrFinish = useCallback(async () => {
    if (!pendingFeedback) return;
    if (currentIndex < TOTAL - 1) {
      setCurrentIndex((i) => i + 1);
      setAnswer('');
      setPendingFeedback(null);
      return;
    }
    const uid = ((await getUsername()) ?? '').trim();
    if (!uid) return;
    setSummaryLoading(true);
    setError(null);
    try {
      const fullRounds = roundsRef.current;
      if (fullRounds.length !== TOTAL) {
        throw new Error('练习记录不完整');
      }
      const s = await summarizeLearnPractice({ userId: uid, roleId, rounds: fullRounds });
      setSummary(s);
      setPendingFeedback(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSummaryLoading(false);
    }
  }, [currentIndex, pendingFeedback, roleId]);

  const roleLabel = useMemo(() => {
    try {
      return getRole(roleId).name;
    } catch {
      return roleMeta.name;
    }
  }, [roleId, roleMeta.name]);

  return (
    <ThemedView style={[styles.container, { backgroundColor: CREAM_BG }]}>
      <SafeAreaView style={[styles.container, { backgroundColor: CREAM_BG }]} edges={['top']}>
        <AppHeader title={`岗位练习 · ${roleLabel}`} onPressMenu={() => router.back()} />

        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={ACCENT} />
            <ThemedText style={{ color: palette.icon, marginTop: 12 }}>正在生成 10 道练习题…</ThemedText>
          </View>
        ) : error && questions.length === 0 ? (
          <ScrollView contentContainerStyle={styles.body}>
            <PageFrame>
            <Card style={[styles.card, ...cardChrome]}>
              <CardBody>
                <ThemedText style={{ color: palette.text }}>{error}</ThemedText>
                <View style={{ marginTop: 12 }}>
                  <AppButton title="重试" onPress={() => void loadQuestions()} style={{ backgroundColor: ACCENT }} />
                </View>
              </CardBody>
            </Card>
            </PageFrame>
          </ScrollView>
        ) : summary ? (
          <ScrollView contentContainerStyle={styles.body}>
            <PageFrame>
            <Card style={[styles.card, ...cardChrome]}>
              <CardHeader>
                <ThemedText type="defaultSemiBold">练习完成</ThemedText>
                <ThemedText style={{ color: palette.icon }}>共 {TOTAL} 题</ThemedText>
              </CardHeader>
              <CardBody style={{ gap: 12 }}>
                <View style={styles.scoreBig}>
                  <ThemedText style={{ color: palette.icon, fontSize: 13 }}>总体得分</ThemedText>
                  <ThemedText style={[styles.scoreNum, { color: ACCENT }]}>{summary.overallScore}</ThemedText>
                  <ThemedText style={{ color: palette.icon, fontSize: 12 }}>/ 100</ThemedText>
                  <ThemedText style={{ color: palette.icon, fontSize: 11, marginTop: 6, textAlign: 'center' }}>
                    综合分为 10 题得分取算术平均。单题分由技术五维占八成、非技术三维占二成合成。
                  </ThemedText>
                </View>
                <LearnPracticeOverallFeedbackSections
                  data={{
                    overallFeedback: summary.overallFeedback,
                    overallSummary: summary.overallSummary,
                    overallTechnical: summary.overallTechnical,
                    overallNonTechnical: summary.overallNonTechnical,
                  }}
                  palette={{ text: palette.text, icon: palette.icon }}
                />
                {summary.sessionId ? (
                  <AppButton
                    title="查看完整报告"
                    onPress={() =>
                      router.push({
                        pathname: '/learn-practice-report',
                        params: { sessionId: summary.sessionId },
                      })
                    }
                    style={{ backgroundColor: ACCENT }}
                  />
                ) : null}
                <AppButton title="返回个性化提升" onPress={() => router.back()} style={{ backgroundColor: ACCENT }} />
              </CardBody>
            </Card>
            </PageFrame>
          </ScrollView>
        ) : (
          <KeyboardAvoidingView
            style={styles.flex1}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}>
            <ScrollView
              contentContainerStyle={[
                styles.bodyPractice,
                {
                  minHeight: practiceScrollMinH,
                  flexGrow: 1,
                  justifyContent: 'space-between',
                },
              ]}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag">
              <PageFrame>
                <ThemedText style={[styles.progress, { color: palette.icon }]}>
                  第 {currentIndex + 1} / {TOTAL} 题
                </ThemedText>

                <Card style={[styles.card, ...cardChrome]}>
                  <CardHeader>
                    <ThemedText type="defaultSemiBold">题目</ThemedText>
                  </CardHeader>
                  <CardBody style={styles.cardBodyAir}>
                    <ThemedText style={[styles.questionText, { color: palette.text }]}>{currentQuestion}</ThemedText>
                  </CardBody>
                </Card>

                {!pendingFeedback ? (
                  <>
                    <Card style={[styles.card, ...cardChrome]}>
                      <CardHeader>
                        <ThemedText type="defaultSemiBold">你的回答</ThemedText>
                      </CardHeader>
                      <CardBody style={styles.cardBodyAir}>
                        <ThemedTextInput
                          value={answer}
                          onChangeText={setAnswer}
                          placeholder="在此输入回答，尽量结构化、可量化…"
                          placeholderTextColor={palette.icon}
                          multiline
                          editable={!grading}
                          style={[
                            styles.input,
                            {
                              color: palette.text,
                              borderColor: palette.cardBorder,
                              backgroundColor: CREAM_BG,
                            },
                          ]}
                          textAlignVertical="top"
                        />
                      </CardBody>
                    </Card>
                    {error ? (
                      <ThemedText style={{ color: palette.danger, marginBottom: 4 }}>{error}</ThemedText>
                    ) : null}
                    <View style={styles.actionCol}>
                      <AppButton
                        title={grading ? '评分中…' : '提交答案'}
                        onPress={() => onSubmitAnswer()}
                        disabled={grading || !answer.trim()}
                        style={{ backgroundColor: ACCENT, opacity: grading || !answer.trim() ? 0.55 : 1 }}
                      />
                      <AppButton
                        title={grading ? '评分中…' : '跳过本题（记0分）'}
                        onPress={() => onSkipQuestion()}
                        disabled={grading}
                        variant="secondary"
                      />
                    </View>
                  </>
                ) : (
                  <>
                    <Card style={[styles.card, ...cardChrome]}>
                      <CardHeader>
                        <ThemedText type="defaultSemiBold">本题得分</ThemedText>
                        <ThemedText style={{ color: ACCENT, fontSize: 22, fontWeight: '900' }}>
                          {pendingFeedback.score} / 100
                        </ThemedText>
                      </CardHeader>
                      <CardBody style={styles.cardBodyAir}>
                        <FormattedFeedbackText
                          text={pendingFeedback.feedback}
                          style={{ color: palette.text, lineHeight: 24 }}
                        />
                      </CardBody>
                    </Card>
                    {error ? (
                      <ThemedText style={{ color: palette.danger, marginBottom: 4 }}>{error}</ThemedText>
                    ) : null}
                    <View style={styles.actionCol}>
                      <AppButton
                        title={
                          summaryLoading
                            ? '生成总评中…'
                            : currentIndex < TOTAL - 1
                              ? '下一题'
                              : '完成并查看总评'
                        }
                        onPress={() => void goNextOrFinish()}
                        disabled={summaryLoading}
                        style={{ backgroundColor: ACCENT, opacity: summaryLoading ? 0.6 : 1 }}
                      />
                    </View>
                  </>
                )}
              <View style={styles.practiceSpacer} />
              </PageFrame>
            </ScrollView>
          </KeyboardAvoidingView>
        )}
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex1: { flex: 1 },
  body: { padding: 16, gap: 12, paddingBottom: 32 },
  /** 答题中：块间距略放大，并与底部 spacer 搭配平衡竖向空间 */
  bodyPractice: {
    paddingHorizontal: 16,
    paddingTop: 20,
    paddingBottom: 32,
  },
  practiceSpacer: { flexGrow: 1, minHeight: 32 },
  cardBodyAir: { paddingTop: 14, paddingBottom: 16 },
  questionText: { fontSize: 16, lineHeight: 26 },
  actionCol: { gap: 14, marginTop: 4 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
  progress: { fontSize: 14, fontWeight: '700', marginBottom: 2 },
  card: { borderRadius: UI.radiusLg },
  cardSurface: { borderWidth: 1 },
  cardShadow: {
    shadowColor: '#1e293b',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 6,
  },
  input: {
    minHeight: 172,
    borderWidth: 1,
    borderRadius: UI.radius,
    padding: 14,
    fontSize: 16,
    lineHeight: 24,
  },
  scoreBig: { alignItems: 'center', gap: 4, marginBottom: 8 },
  scoreNum: { fontSize: 44, fontWeight: '900', lineHeight: 52 },
});
