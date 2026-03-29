import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app/app-header';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { AppButton } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { FormattedFeedbackText } from '@/components/ui/formatted-feedback-text';
import { getApiBaseUrl } from '@/constants/api';
import { Colors, UI } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { fetchLearnPracticeSession, type LearnPracticeSessionDetail } from '@/lib/api/learn-practice';
import { getUsername } from '@/lib/auth/session';
import { getRole, type RoleId } from '@/lib/content/roles';
import { useLocalSearchParams, useRouter } from 'expo-router';

const CREAM_BG = '#FFF8F0';
const CARD_CREAM = '#FFFBF5';
const ACCENT = '#6EB0F8';

function paramFirst(v: string | string[] | undefined): string | undefined {
  const s = Array.isArray(v) ? v[0] : v;
  return typeof s === 'string' && s.length > 0 ? s : undefined;
}

function formatTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('zh-CN', { dateStyle: 'short', timeStyle: 'short' });
}

/** 中文排版：首行及换行后各空两格（全角） */
const FEEDBACK_INDENT = '\u3000\u3000';

function indentFeedbackLines(text: string): string {
  return String(text ?? '')
    .split('\n')
    .map((line) => (line.trim() === '' ? '' : FEEDBACK_INDENT + line.trim()))
    .join('\n');
}

export default function LearnPracticeReportScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ sessionId?: string }>();
  const sessionId = paramFirst(params.sessionId) ?? '';

  const scheme = useColorScheme();
  const palette = Colors[scheme ?? 'light'];

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<LearnPracticeSessionDetail | null>(null);

  const cardChrome = useMemo(
    () => [styles.cardSurface, styles.cardShadow, { borderColor: palette.cardBorder, backgroundColor: CARD_CREAM }],
    [palette.cardBorder],
  );

  const load = useCallback(async () => {
    setError(null);
    const base = getApiBaseUrl();
    if (!base) {
      setError('未配置 EXPO_PUBLIC_API_BASE_URL');
      setLoading(false);
      setDetail(null);
      return;
    }
    if (!sessionId.trim()) {
      setError('缺少 sessionId');
      setLoading(false);
      setDetail(null);
      return;
    }
    const uid = ((await getUsername()) ?? '').trim();
    if (!uid) {
      setError('请先登录');
      setLoading(false);
      setDetail(null);
      return;
    }
    setLoading(true);
    try {
      const d = await fetchLearnPracticeSession({ userId: uid, sessionId: sessionId.trim() });
      setDetail(d);
    } catch (e) {
      setDetail(null);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    void load();
  }, [load]);

  const roleLabel = useMemo(() => {
    if (!detail) return '';
    try {
      return getRole(detail.roleId as RoleId).name;
    } catch {
      return detail.roleId;
    }
  }, [detail]);

  return (
    <ThemedView style={[styles.container, { backgroundColor: CREAM_BG }]}>
      <SafeAreaView style={[styles.container, { backgroundColor: CREAM_BG }]} edges={['top']}>
        <AppHeader title="练习报告" onPressMenu={() => router.back()} />

        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={ACCENT} />
            <ThemedText style={{ color: palette.icon, marginTop: 12 }}>加载中…</ThemedText>
          </View>
        ) : error ? (
          <ScrollView contentContainerStyle={styles.body}>
            <Card style={[styles.card, ...cardChrome]}>
              <CardBody>
                <ThemedText style={{ color: palette.text }}>{error}</ThemedText>
                <View style={{ marginTop: 12 }}>
                  <AppButton title="返回" onPress={() => router.back()} style={{ backgroundColor: ACCENT }} />
                </View>
              </CardBody>
            </Card>
          </ScrollView>
        ) : detail ? (
          <ScrollView contentContainerStyle={styles.body}>
            <Card style={[styles.card, ...cardChrome]}>
              <CardHeader>
                <ThemedText type="defaultSemiBold">{roleLabel}</ThemedText>
                <ThemedText style={{ color: palette.icon }}>{formatTime(detail.completedAt)}</ThemedText>
              </CardHeader>
              <CardBody style={{ gap: 12 }}>
                <View style={styles.scoreBlock}>
                  <ThemedText style={[styles.scoreLabel, { color: palette.text }]}>综合得分</ThemedText>
                  <View style={styles.scoreMainRow}>
                    <ThemedText
                      style={[
                        styles.scoreNum,
                        { color: ACCENT },
                        Platform.OS === 'android' ? { includeFontPadding: false } : null,
                      ]}>
                      {detail.overallScore}
                    </ThemedText>
                    <ThemedText style={[styles.scoreUnit, { color: palette.icon }]}>/ 100</ThemedText>
                  </View>
                </View>
                <ThemedText style={{ color: palette.text, lineHeight: 24 }}>{detail.overallFeedback}</ThemedText>
              </CardBody>
            </Card>

            {detail.rounds.map((r, i) => (
              <Card key={`r-${i}`} style={[styles.card, ...cardChrome]}>
                <CardHeader style={styles.roundCardHeader}>
                  <View style={styles.roundCardTitle}>
                    <ThemedText type="defaultSemiBold">第 {i + 1} 题</ThemedText>
                  </View>
                  <ThemedText style={[styles.roundCardScore, { color: ACCENT }]}>{r.score} / 100</ThemedText>
                </CardHeader>
                <CardBody style={{ gap: 10 }}>
                  <ThemedText style={{ color: palette.icon, fontSize: 13, fontWeight: '700' }}>题目</ThemedText>
                  <ThemedText style={{ color: palette.text, lineHeight: 22, fontWeight: '700' }}>{r.question}</ThemedText>
                  <ThemedText style={{ color: palette.icon, fontSize: 13, marginTop: 4 }}>你的作答</ThemedText>
                  <ThemedText style={{ color: palette.text, lineHeight: 22 }}>{r.answer}</ThemedText>
                  <ThemedText style={{ color: palette.icon, fontSize: 13, marginTop: 4 }}>单题反馈</ThemedText>
                  <FormattedFeedbackText
                    text={indentFeedbackLines(r.feedback)}
                    style={{ color: palette.text, lineHeight: 22 }}
                  />
                </CardBody>
              </Card>
            ))}

            <AppButton title="返回" onPress={() => router.back()} style={{ backgroundColor: ACCENT }} />
          </ScrollView>
        ) : null}
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  body: { padding: 16, gap: 12, paddingBottom: 32 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
  card: { borderRadius: UI.radiusLg },
  cardSurface: { borderWidth: 1 },
  cardShadow: {
    shadowColor: '#1e293b',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 6,
  },
  /** 纵向排列避免 Card overflow:hidden 在窄屏横向裁切大号分数 */
  scoreBlock: { alignItems: 'center', gap: 8 },
  scoreLabel: { fontSize: 15, fontWeight: '600' },
  scoreMainRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 6,
  },
  /** lineHeight ≥ fontSize，避免 Android 上数字顶部/底部被裁切 */
  scoreNum: { fontSize: 36, fontWeight: '900', lineHeight: 44, flexShrink: 0 },
  scoreUnit: { fontSize: 15, fontWeight: '700', lineHeight: 20, marginBottom: 4, flexShrink: 0 },
  /** 题号左上、分数右上 */
  roundCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
  },
  roundCardTitle: { flex: 1, minWidth: 0 },
  roundCardScore: { fontSize: 16, fontWeight: '800', flexShrink: 0 },
});
