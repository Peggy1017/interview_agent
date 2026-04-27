import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app/app-header';
import { PageFrame } from '@/components/app/page-frame';
import { WebShell } from '@/components/app/web-shell';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { getApiBaseUrl } from '@/constants/api';
import { Colors, UI } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import {
  fetchGrowthInsight,
  normalizeGrowthInsightData,
  type GrowthInsight,
  type GrowthPoint,
} from '@/lib/api/growth';
import { getUsername } from '@/lib/auth/session';
import { getGrowthSnapshot, saveGrowthSnapshot } from '@/lib/growth-cache';
import { ROLES, type RoleId } from '@/lib/content/roles';
import { useRouter } from 'expo-router';

const CREAM_BG = '#FFF8F0';
const CARD_CREAM = '#FFFBF5';
const ACCENT = '#6EB0F8';
const CHART_H = 140;
const BAR_W = 18;
const CHART_SLOT_COUNT = 4;

const TREND_UP = '综合得分呈明显上升趋势';
const TREND_DOWN = '综合得分呈明显下降趋势';
const TREND_VOL = '综合得分呈明显波动趋势';

/** 走势句：首行、去「总结：」；与 growth-insight 规范化对齐，便于旧缓存展示 */
function trendSummaryForDisplay(data: GrowthInsight): string {
  let raw = String(data.summary || '').trim();
  if (!raw && typeof data.intro === 'string') {
    raw = data.intro.trim().split(/\n/).find((x) => x.trim()) ?? '';
  }
  if (!raw) return '';
  const line = raw
    .split(/\n/)
    .map((x) => x.trim())
    .find(Boolean) ?? raw;
  let s = line
    .replace(/^总结[：:]\s*/i, '')
    .replace(/[。.]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return '';
  if (s === TREND_UP || s === TREND_DOWN || s === TREND_VOL) return s;
  if (s === '综合得分呈上升趋势' || (s.includes('上升') && !s.includes('下降') && !s.includes('波动')))
    return TREND_UP;
  if (s === '综合得分呈下降趋势' || (s.includes('下降') && !s.includes('上升'))) return TREND_DOWN;
  if (s.includes('波动')) return TREND_VOL;
  return s;
}

/** 维度内小标题：与后端一致最多 6 字（旧缓存超长则截断） */
function pointSummaryDisplay(s: string): string {
  const raw = String(s || '').trim();
  if (!raw) return '';
  const chars = Array.from(raw);
  return chars.length <= 6 ? raw : chars.slice(0, 6).join('');
}

/** 重点提升建议：按行分点，去掉行首序号或项目符号 */
function parseFocusAdviceLines(raw: string): string[] {
  const t = String(raw || '').trim();
  if (!t) return [];
  const lines = t
    .split(/\n+/)
    .map((l) => l.replace(/^\d+\s*[.、:：)]\s*/, '').replace(/^[•\-\*＊·]\s*/, '').trim())
    .filter(Boolean);
  return lines.length > 0 ? lines : [t];
}

export default function GrowthScreen() {
  const router = useRouter();
  const scheme = useColorScheme();
  const palette = Colors[scheme ?? 'light'];

  const [roleId, setRoleId] = useState<RoleId>('java_backend');
  const [data, setData] = useState<GrowthInsight | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cardChrome = useMemo(
    () => [styles.cardSurface, styles.cardShadow, { borderColor: palette.cardBorder, backgroundColor: CARD_CREAM }],
    [palette.cardBorder],
  );

  const load = useCallback(async (opts?: { refresh?: boolean }) => {
    setError(null);
    const base = getApiBaseUrl();
    if (!base) {
      setError('未配置 EXPO_PUBLIC_API_BASE_URL');
      setLoading(false);
      setData(null);
      return;
    }
    const uid = ((await getUsername()) ?? '').trim();
    if (!uid) {
      setError('请先登录');
      setLoading(false);
      setData(null);
      return;
    }

    if (opts?.refresh) {
      setRefreshing(true);
    } else {
      const snap = await getGrowthSnapshot(uid, roleId);
      if (snap) {
        setData(normalizeGrowthInsightData(snap));
        setLoading(false);
      } else {
        setLoading(true);
      }
    }

    try {
      const g = await fetchGrowthInsight(uid, roleId, { refresh: opts?.refresh });
      setData(g);
      setError(null);
      await saveGrowthSnapshot(uid, roleId, g);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg);
      if (!opts?.refresh) {
        const snap = await getGrowthSnapshot(uid, roleId);
        if (snap) setData(normalizeGrowthInsightData(snap));
        else setData(null);
      } else {
        setData(null);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [roleId]);

  useEffect(() => {
    void load();
  }, [load]);

  const onPullSync = useCallback(() => {
    setRefreshing(true);
    void load({ refresh: false });
  }, [load]);

  const onRefreshInsight = useCallback(() => {
    void load({ refresh: true });
  }, [load]);

  const chartSlots = useMemo(() => {
    const pts = data?.points ?? [];
    if (pts.length === 0) return [];
    const pad = Math.max(0, CHART_SLOT_COUNT - pts.length);
    const slots: (GrowthPoint & { ghost?: boolean })[] = [];
    for (let i = 0; i < pad; i++) {
      slots.push({ conversationId: `_ghost_${i}`, date: '—', score: null, ghost: true });
    }
    pts.forEach((p) => slots.push({ ...p, ghost: false }));
    return slots;
  }, [data?.points]);

  const trendSummary = useMemo(() => (data ? trendSummaryForDisplay(data) : ''), [data]);

  const focusAdviceLines = useMemo(
    () => (data?.focusAdvice ? parseFocusAdviceLines(data.focusAdvice) : []),
    [data?.focusAdvice],
  );

  const maxScore = 100;

  /** 柱状图区灰色描边（与岗位 Java/Web 无关，统一视觉） */
  const chartFrameBorder = scheme === 'dark' ? 'rgba(255,255,255,0.22)' : '#C8C8C8';

  return (
    <ThemedView style={[styles.container, { backgroundColor: CREAM_BG }]}>
      <SafeAreaView style={[styles.container, { backgroundColor: CREAM_BG }]} edges={['top']}>
        <AppHeader
          title="能力总评"
          onPressMenu={() => router.back()}
          right={
            <Pressable
              onPress={onRefreshInsight}
              disabled={loading || refreshing}
              hitSlop={10}
              style={({ pressed }) => [{ opacity: loading || refreshing ? 0.4 : pressed ? 0.7 : 1 }]}>
              <IconSymbol name="arrow.clockwise" size={22} color={ACCENT} />
            </Pressable>
          }
        />

        <WebShell>
          <ScrollView
            contentContainerStyle={[styles.body]}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onPullSync} tintColor={ACCENT} />}>
            <PageFrame gap={20}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.roleTabs}
            keyboardShouldPersistTaps="handled">
            {ROLES.map((r) => {
              const active = r.id === roleId;
              return (
                <Pressable
                  key={r.id}
                  onPress={() => setRoleId(r.id)}
                  style={({ pressed }) => [
                    styles.roleTab,
                    {
                      borderColor: active ? ACCENT : palette.cardBorder,
                      backgroundColor: active ? 'rgba(110,176,248,0.18)' : CREAM_BG,
                      opacity: pressed ? 0.9 : 1,
                    },
                  ]}>
                  <ThemedText style={{ fontWeight: '800', color: active ? ACCENT : palette.text }} numberOfLines={1}>
                    {r.name}
                  </ThemedText>
                </Pressable>
              );
            })}
          </ScrollView>

          {loading ? (
            <View style={styles.loadingBox}>
              <ActivityIndicator size="large" color={ACCENT} />
              <ThemedText style={{ color: palette.icon, marginTop: 10 }}>加载成长数据与能力分析…</ThemedText>
            </View>
          ) : error ? (
            <Card style={[styles.card, ...cardChrome]}>
              <CardBody>
                <ThemedText style={{ color: palette.text }}>{error}</ThemedText>
              </CardBody>
            </Card>
          ) : data ? (
            <>
              <Card style={[styles.card, ...cardChrome]}>
                <CardBody>
                  <View style={styles.trendRow}>
                    <View style={styles.chartWrap}>
                      <View style={[styles.chartFrame, { borderColor: chartFrameBorder }]}>
                        {data.points.length === 0 ? (
                          <ThemedText style={{ color: palette.icon, paddingVertical: 4 }}>
                            暂无已完成面试得分，完成模拟面试并出报告后将显示走势。
                          </ThemedText>
                        ) : (
                          <>
                            <ScrollView
                              horizontal
                              showsHorizontalScrollIndicator
                              persistentScrollbar={Platform.OS === 'android'}
                              contentContainerStyle={styles.chartScroll}>
                              {chartSlots.map((p) => {
                                const ghost = p.ghost === true;
                                const s = typeof p.score === 'number' && !Number.isNaN(p.score) ? p.score : null;
                                const hPct = s != null ? (s / maxScore) * 100 : 0;
                                return (
                                  <View key={p.conversationId} style={styles.col}>
                                    <View style={[styles.barBg, { backgroundColor: 'rgba(100,80,50,0.10)' }]}>
                                      {ghost ? (
                                        <View style={styles.barGhostFill} />
                                      ) : s != null ? (
                                        <View
                                          style={[
                                            styles.barFill,
                                            {
                                              height: `${hPct}%`,
                                              backgroundColor: ACCENT,
                                            },
                                          ]}
                                        />
                                      ) : (
                                        <View style={[styles.barPlaceholder, { borderColor: palette.cardBorder }]} />
                                      )}
                                    </View>
                                    <ThemedText style={{ color: palette.icon, fontSize: 11 }}>{p.date}</ThemedText>
                                    <ThemedText
                                      style={{
                                        color: ghost ? palette.icon : palette.tint,
                                        fontSize: 12,
                                        fontWeight: '700',
                                        opacity: ghost ? 0.55 : 1,
                                      }}>
                                      {s != null ? s : '—'}
                                    </ThemedText>
                                  </View>
                                );
                              })}
                            </ScrollView>
                          </>
                        )}
                      </View>
                    </View>

                    <View style={[styles.scoreRight, { borderColor: palette.cardBorder }]}>
                      <View style={styles.scoreBlock}>
                        <ThemedText style={{ color: palette.icon, fontSize: 11, fontWeight: '600' }}>综合分数</ThemedText>
                        <ThemedText style={[styles.scoreNumLg, { color: ACCENT }]}>
                          {data.latestCompositeScore != null ? data.latestCompositeScore : '—'}
                        </ThemedText>
                        <ThemedText style={{ color: palette.icon, fontSize: 10 }}>最近一场有分</ThemedText>
                      </View>
                      <View style={[styles.scoreDivider, { backgroundColor: palette.cardBorder }]} />
                      <View style={styles.scoreBlock}>
                        <ThemedText style={{ color: palette.icon, fontSize: 11, fontWeight: '600' }}>平均综合分</ThemedText>
                        <ThemedText style={[styles.scoreNumSm, { color: palette.text }]}>
                          {data.averageScore != null ? data.averageScore : '—'}
                        </ThemedText>
                        <ThemedText style={{ color: palette.icon, fontSize: 10 }}>/ 100</ThemedText>
                      </View>
                    </View>
                  </View>

                  {trendSummary ? (
                    <View style={{ marginTop: 14 }}>
                      <ThemedText style={[styles.introHeadline, { color: palette.text }]}>{trendSummary}</ThemedText>
                    </View>
                  ) : null}
                </CardBody>
              </Card>

              <Card style={[styles.card, ...cardChrome]}>
                <CardHeader>
                  <ThemedText style={[styles.sectionHeading, { color: palette.text }]}>能力维度拆分</ThemedText>
                </CardHeader>
                <CardBody>
                  <View style={{ gap: 16 }}>
                    {data.dimensionAnalysis.length === 0 ? (
                      <ThemedText style={{ color: palette.icon }}>
                        {data.points.length === 0
                          ? '完成该岗位模拟面试后，将生成四维度说明与练习建议。'
                          : '暂无维度分析，请稍后重试或检查大模型配置。'}
                      </ThemedText>
                    ) : (
                      data.dimensionAnalysis.map((row, idx) => (
                        <View key={`${row.dimension}-${idx}`} style={styles.dimBlock}>
                          <ThemedText style={[styles.dimTitle, { color: ACCENT }]}>{row.dimension}</ThemedText>
                          <View style={{ gap: 10 }}>
                            {row.points.map((p, j) => (
                              <View key={`${idx}-${j}`} style={styles.dimPointBlock}>
                                <ThemedText style={[styles.dimPointSummary, { color: palette.text }]}>
                                  {pointSummaryDisplay(p.summary)}
                                </ThemedText>
                                {p.analysis ? (
                                  <ThemedText style={[styles.dimPointAnalysis, { color: palette.text }]}>
                                    {p.analysis}
                                  </ThemedText>
                                ) : null}
                              </View>
                            ))}
                          </View>
                        </View>
                      ))
                    )}
                  </View>

                </CardBody>
              </Card>

              {focusAdviceLines.length > 0 ? (
                <Card style={[styles.card, ...cardChrome]}>
                  <CardHeader>
                    <ThemedText style={[styles.sectionHeading, { color: palette.text }]}>重点提升建议</ThemedText>
                  </CardHeader>
                  <CardBody>
                    <View style={{ gap: 12 }}>
                      {focusAdviceLines.map((line, fi) => (
                        <View key={`fa-${fi}-${line.slice(0, 10)}`} style={styles.focusBulletRow}>
                          <ThemedText style={[styles.focusBulletMark, { color: ACCENT }]}>•</ThemedText>
                          <ThemedText style={[styles.focusBulletText, { color: palette.text }]}>{line}</ThemedText>
                        </View>
                      ))}
                    </View>
                  </CardBody>
                </Card>
              ) : null}
            </>
          ) : null}
          </PageFrame>
          </ScrollView>
        </WebShell>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  body: { padding: 16, gap: 12, paddingBottom: 28 },
  card: { borderRadius: UI.radiusLg },
  cardSurface: { borderWidth: 1 },
  /** 岗位 Tab 下方内容卡：略强的浮起感 */
  cardShadow: {
    shadowColor: '#1e293b',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.14,
    shadowRadius: 22,
    elevation: 14,
  },
  roleTabs: { flexDirection: 'row', gap: 10, marginBottom: 4, paddingRight: 6 },
  roleTab: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: UI.radiusLg,
    borderWidth: 1,
    alignItems: 'center',
    flexShrink: 0,
    minWidth: 132,
  },
  loadingBox: { paddingVertical: 40, alignItems: 'center' },
  /** 与卡片上沿留出间距（CardBody 无 paddingTop） */
  trendRow: { flexDirection: 'row', alignItems: 'stretch', gap: 12, marginTop: 20 },
  chartWrap: { flex: 1, minWidth: 0 },
  /** 柱状图灰色围框 */
  chartFrame: {
    borderWidth: 1,
    borderRadius: UI.radius,
    paddingHorizontal: 10,
    paddingTop: 18,
    paddingBottom: 8,
  },
  chartScroll: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, paddingRight: 4 },
  col: { width: 48, alignItems: 'center', gap: 4 },
  barBg: {
    width: BAR_W,
    height: CHART_H,
    borderRadius: 999,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  barFill: { width: BAR_W, borderRadius: 999 },
  /** 不足 4 场时左侧占位：浅灰柱表示暂无该场次数据 */
  barGhostFill: {
    width: BAR_W,
    height: '100%',
    borderRadius: 999,
    backgroundColor: 'rgba(110, 106, 100, 0.20)',
  },
  barPlaceholder: { width: BAR_W, height: 28, borderRadius: 4, borderWidth: 1, borderStyle: 'dashed' },
  scoreRight: {
    width: 112,
    borderRadius: UI.radiusLg,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 8,
    backgroundColor: 'rgba(110,176,248,0.08)',
    justifyContent: 'center',
  },
  scoreBlock: { alignItems: 'center', gap: 2 },
  scoreDivider: { height: StyleSheet.hairlineWidth, width: '80%', alignSelf: 'center', marginVertical: 10 },
  scoreNumLg: { fontSize: 26, fontWeight: '900', lineHeight: 32 },
  scoreNumSm: { fontSize: 22, fontWeight: '800', lineHeight: 28 },
  introHeadline: { fontSize: 16, fontWeight: '800', lineHeight: 24 },
  /** 能力维度拆分 / 重点提升建议 区块标题 */
  sectionHeading: { fontSize: 20, fontWeight: '900', lineHeight: 26 },
  dimBlock: { gap: 10 },
  dimTitle: { fontWeight: '800', fontSize: 18, lineHeight: 26 },
  dimPointBlock: { gap: 6 },
  /** 维度内小点标题：不超过 6 字，略紧凑 */
  dimPointSummary: { fontSize: 15, fontWeight: '800', lineHeight: 22 },
  /** 分析：偏口语展示，字重略轻 */
  dimPointAnalysis: { fontSize: 15, fontWeight: '400', lineHeight: 24 },
  focusBulletRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  focusBulletMark: { fontSize: 16, fontWeight: '800', lineHeight: 24, marginTop: 1 },
  focusBulletText: { flex: 1, fontSize: 15, fontWeight: '400', lineHeight: 24 },
});
