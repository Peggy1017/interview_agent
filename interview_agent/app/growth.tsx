import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app/app-header';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { getApiBaseUrl } from '@/constants/api';
import { Colors, UI } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { fetchGrowthInsight, type GrowthInsight } from '@/lib/api/growth';
import { getUsername } from '@/lib/auth/session';
import { getGrowthSnapshot, saveGrowthSnapshot } from '@/lib/growth-cache';
import { ROLES, type RoleId } from '@/lib/content/roles';
import { useRouter } from 'expo-router';

const CREAM_BG = '#FFF8F0';
const CARD_CREAM = '#FFFBF5';
const ACCENT = '#6EB0F8';
const CHART_H = 140;
const BAR_W = 18;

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
        setData(snap);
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
        if (snap) setData(snap);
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

  const roleLabel = useMemo(() => ROLES.find((r) => r.id === roleId)?.name ?? '', [roleId]);

  const maxScore = 100;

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

        <ScrollView
          contentContainerStyle={styles.body}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onPullSync} tintColor={ACCENT} />}>
          <View style={styles.roleTabs}>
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
                  <ThemedText style={{ fontWeight: '800', color: active ? ACCENT : palette.text }}>{r.name}</ThemedText>
                </Pressable>
              );
            })}
          </View>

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
                <CardHeader>
                  <ThemedText type="defaultSemiBold">{roleLabel}</ThemedText>
                  <ThemedText style={{ color: palette.icon }}>
                    基于该岗位多场已完成面试的综合分析 · 近 5 次得分由早到晚
                  </ThemedText>
                </CardHeader>
                <CardBody>
                  <View style={styles.trendRow}>
                    <View style={styles.chartWrap}>
                      {data.points.length === 0 ? (
                        <ThemedText style={{ color: palette.icon }}>
                          暂无已完成面试得分，完成模拟面试并出报告后将显示走势。
                        </ThemedText>
                      ) : (
                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          contentContainerStyle={styles.chartScroll}>
                          {data.points.map((p) => {
                            const s = typeof p.score === 'number' && !Number.isNaN(p.score) ? p.score : null;
                            const hPct = s != null ? (s / maxScore) * 100 : 0;
                            return (
                              <View key={p.conversationId} style={styles.col}>
                                <View style={[styles.barBg, { backgroundColor: 'rgba(100,80,50,0.10)' }]}>
                                  {s != null ? (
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
                                <ThemedText style={{ color: palette.tint, fontSize: 12, fontWeight: '700' }}>
                                  {s != null ? s : '—'}
                                </ThemedText>
                              </View>
                            );
                          })}
                        </ScrollView>
                      )}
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

                  {data.intro ? (
                    <ThemedText style={[styles.intro, { color: palette.text, marginTop: 14 }]}>{data.intro}</ThemedText>
                  ) : null}
                </CardBody>
              </Card>

              <Card style={[styles.card, ...cardChrome]}>
                <CardHeader>
                  <ThemedText type="defaultSemiBold">能力维度拆分</ThemedText>
                  <ThemedText style={{ color: palette.icon }}>
                    技术基础 / 项目表达 / 沟通表达 / 语言流畅 · 由大模型结合各场表现生成
                  </ThemedText>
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
                          <View style={styles.dimLine}>
                            <ThemedText style={[styles.dimLabel, { color: palette.icon }]}>为何薄弱</ThemedText>
                            <ThemedText style={{ color: palette.text, lineHeight: 22 }}>{row.whyWeak || '—'}</ThemedText>
                          </View>
                          <View style={styles.dimLine}>
                            <ThemedText style={[styles.dimLabel, { color: palette.icon }]}>如何改进</ThemedText>
                            <ThemedText style={{ color: palette.text, lineHeight: 22 }}>{row.improve || '—'}</ThemedText>
                          </View>
                          <View style={styles.dimLine}>
                            <ThemedText style={[styles.dimLabel, { color: palette.icon }]}>下次针对性练习</ThemedText>
                            <ThemedText style={{ color: palette.text, lineHeight: 22 }}>{row.nextPractice || '—'}</ThemedText>
                          </View>
                        </View>
                      ))
                    )}
                  </View>

                  {data.focusAdvice ? (
                    <View style={[styles.focusBox, { borderTopColor: palette.cardBorder, marginTop: 18, paddingTop: 16 }]}>
                      <ThemedText type="defaultSemiBold" style={{ marginBottom: 8 }}>
                        重点提升建议
                      </ThemedText>
                      <ThemedText style={{ color: palette.text, lineHeight: 22 }}>{data.focusAdvice}</ThemedText>
                    </View>
                  ) : null}
                </CardBody>
              </Card>
            </>
          ) : null}
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  body: { padding: 16, gap: 12, paddingBottom: 28 },
  card: { borderRadius: UI.radiusLg },
  cardSurface: { borderWidth: 1 },
  cardShadow: {
    shadowColor: '#1e293b',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 6,
  },
  roleTabs: { flexDirection: 'row', gap: 10, marginBottom: 4 },
  roleTab: {
    flex: 1,
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: UI.radiusLg,
    borderWidth: 1,
    alignItems: 'center',
  },
  loadingBox: { paddingVertical: 40, alignItems: 'center' },
  trendRow: { flexDirection: 'row', alignItems: 'stretch', gap: 12 },
  chartWrap: { flex: 1, minWidth: 0 },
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
  intro: { lineHeight: 22 },
  dimBlock: { gap: 8 },
  dimTitle: { fontWeight: '800', fontSize: 15 },
  dimLine: { gap: 4 },
  dimLabel: { fontSize: 12, fontWeight: '700' },
  focusBox: { borderTopWidth: StyleSheet.hairlineWidth },
});
