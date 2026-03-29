import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LearnDimensionRadar } from '@/components/learn/learn-dimension-radar';
import { AppHeader } from '@/components/app/app-header';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { AppButton } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { getApiBaseUrl } from '@/constants/api';
import { Colors, UI } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { fetchLearnPlan, type LearnPlanPayload, type LearnRadarAxis } from '@/lib/api/learn-plan';
import {
  fetchLearnPracticeHistory,
  type LearnPracticeHistoryItem,
} from '@/lib/api/learn-practice';
import { getUsername } from '@/lib/auth/session';
import { getRole, ROLES, type RoleId } from '@/lib/content/roles';
import { getLearnSnapshot, saveLearnSnapshot } from '@/lib/learn-cache';
import { useRouter } from 'expo-router';

const CREAM_BG = '#FFF8F0';
const CARD_CREAM = '#FFFBF5';
const ACCENT = '#6EB0F8';
const HISTORY_PAGE_SIZE = 3;

const DEFAULT_TECH: LearnRadarAxis[] = [
  { label: '准确', score: 0 },
  { label: '深度', score: 0 },
  { label: '联想', score: 0 },
  { label: '问题拆解', score: 0 },
  { label: '回答结构', score: 0 },
];
const DEFAULT_SOFT: LearnRadarAxis[] = [
  { label: '语言流畅', score: 0 },
  { label: '逻辑', score: 0 },
  { label: '自信', score: 0 },
  { label: '互动', score: 0 },
  { label: '理解力', score: 0 },
];

function formatHistoryTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('zh-CN', { dateStyle: 'short', timeStyle: 'short' });
}

/** 用简短文案概括薄弱点（intro + 前几条 weakPoints） */
function buildWeakSummary(plan: LearnPlanPayload): string {
  const chunks: string[] = [];
  const intro = String(plan.intro || '').trim();
  if (intro) {
    const short = intro.length > 220 ? `${intro.slice(0, 220)}…` : intro;
    chunks.push(short);
  }
  const wps = plan.weakPoints.slice(0, 4);
  for (const w of wps) {
    const t = String(w.title || '').trim();
    const d = String(w.detail || '').trim();
    if (!t && !d) continue;
    const line = d.length > 100 ? `${d.slice(0, 100)}…` : d;
    chunks.push(t ? `· ${t}：${line}` : `· ${line}`);
  }
  if (chunks.length === 0) {
    return '暂无薄弱项数据。完成至少一场模拟面试并生成报告后，将在此给出简要分析。';
  }
  return chunks.join('\n');
}

export default function LearnScreen() {
  const router = useRouter();
  const scheme = useColorScheme();
  const palette = Colors[scheme ?? 'light'];
  const { width: windowW } = useWindowDimensions();
  /** 弹窗内双雷达并排，单图边长（避免纵向过高、无需上下滑动） */
  const radarModalInnerW = Math.min(windowW - 40, 440) - 24;
  const radarSize = Math.max(150, Math.min(192, Math.floor((radarModalInnerW - 10) / 2)));

  const [data, setData] = useState<LearnPlanPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedRole, setSelectedRole] = useState<RoleId | null>(null);

  const [histPage, setHistPage] = useState(1);
  const [histLoading, setHistLoading] = useState(false);
  const [histError, setHistError] = useState<string | null>(null);
  const [histItems, setHistItems] = useState<LearnPracticeHistoryItem[]>([]);
  const [histTotal, setHistTotal] = useState(0);

  const [radarModalOpen, setRadarModalOpen] = useState(false);

  const cardChrome = useMemo(
    () => [styles.cardSurface, styles.cardShadow, { borderColor: palette.cardBorder, backgroundColor: CARD_CREAM }],
    [palette.cardBorder],
  );

  const weakCardText = useMemo(() => {
    if (!data) return '';
    const w = String(data.weakAnalysisSummary || '').trim();
    if (w) return w;
    return buildWeakSummary(data);
  }, [data]);

  const radarTechAxes = useMemo(() => {
    const r = data?.radarTechnical;
    return r && r.length === 5 ? r : DEFAULT_TECH;
  }, [data?.radarTechnical]);

  const radarSoftAxes = useMemo(() => {
    const r = data?.radarSoft;
    return r && r.length === 5 ? r : DEFAULT_SOFT;
  }, [data?.radarSoft]);

  const radarOk = data?.radarDataAvailable === true;

  const load = useCallback(async () => {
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
    const snap = await getLearnSnapshot(uid);
    if (snap) {
      setData(snap);
      setLoading(false);
    } else {
      setLoading(true);
    }
    try {
      const plan = await fetchLearnPlan(uid);
      setData(plan);
      setError(null);
      await saveLearnSnapshot(uid, plan);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg);
      const again = await getLearnSnapshot(uid);
      if (again) setData(again);
      else setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadHistory = useCallback(async () => {
    const base = getApiBaseUrl();
    if (!base) {
      setHistError('未配置 EXPO_PUBLIC_API_BASE_URL');
      setHistItems([]);
      setHistTotal(0);
      return;
    }
    const uid = ((await getUsername()) ?? '').trim();
    if (!uid) {
      setHistError(null);
      setHistItems([]);
      setHistTotal(0);
      return;
    }
    setHistLoading(true);
    setHistError(null);
    try {
      const out = await fetchLearnPracticeHistory({
        userId: uid,
        page: histPage,
        pageSize: HISTORY_PAGE_SIZE,
      });
      setHistItems(out.items);
      setHistTotal(out.total);
      if (out.items.length === 0 && histPage > 1) {
        setHistPage(1);
      }
    } catch (e) {
      setHistError(e instanceof Error ? e.message : String(e));
      setHistItems([]);
      setHistTotal(0);
    } finally {
      setHistLoading(false);
    }
  }, [histPage]);

  /** 每次进入本页拉取最新 learn-plan（含薄弱项与雷达），与首页预取缓存叠加；面试结束后返回可看到更新 */
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  useFocusEffect(
    useCallback(() => {
      void loadHistory();
    }, [loadHistory]),
  );

  const histTotalPages = Math.max(1, Math.ceil(histTotal / HISTORY_PAGE_SIZE));

  return (
    <ThemedView style={[styles.container, { backgroundColor: CREAM_BG }]}>
      <SafeAreaView style={[styles.container, { backgroundColor: CREAM_BG }]} edges={['top']}>
        <AppHeader title="个性化提升" onPressMenu={() => router.back()} />
        <ScrollView contentContainerStyle={styles.body}>
          {loading ? (
            <View style={styles.center}>
              <ActivityIndicator size="large" color={ACCENT} />
              <ThemedText style={{ color: palette.icon, marginTop: 12 }}>正在结合你的面试表现生成建议…</ThemedText>
            </View>
          ) : null}

          {error ? (
            <Card style={[styles.card, ...cardChrome]}>
              <CardBody>
                <ThemedText style={{ color: palette.text }}>{error}</ThemedText>
                <View style={{ marginTop: 12 }}>
                  <AppButton title="重试" onPress={() => void load()} style={{ backgroundColor: ACCENT }} />
                </View>
              </CardBody>
            </Card>
          ) : null}

          {!loading && !error && data ? (
            <>
              <Pressable onPress={() => setRadarModalOpen(true)} style={({ pressed }) => [{ opacity: pressed ? 0.92 : 1 }]}>
                <Card style={[styles.card, ...cardChrome]}>
                  <CardHeader>
                    <ThemedText type="defaultSemiBold">薄弱点分析</ThemedText>
                  </CardHeader>
                  <CardBody>
                    <ThemedText style={{ color: palette.text, lineHeight: 22 }}>{weakCardText}</ThemedText>
                    <ThemedText style={{ color: ACCENT, fontSize: 13, marginTop: 10, fontWeight: '600' }}>
                      点击查看雷达图 →
                    </ThemedText>
                  </CardBody>
                </Card>
              </Pressable>

              <Modal
                visible={radarModalOpen}
                animationType="fade"
                transparent
                onRequestClose={() => setRadarModalOpen(false)}>
                <View style={styles.modalRoot}>
                  <Pressable style={StyleSheet.absoluteFill} onPress={() => setRadarModalOpen(false)} />
                  <View
                    style={[styles.modalCard, styles.cardShadow, { borderColor: palette.cardBorder, backgroundColor: CARD_CREAM }]}>
                    <View style={styles.modalBody}>
                      <ThemedText type="defaultSemiBold" style={{ fontSize: 16, marginBottom: 4 }}>
                        能力雷达
                      </ThemedText>
                      <ThemedText
                        style={{ color: palette.icon, fontSize: 12, lineHeight: 17, marginBottom: 8 }}
                        numberOfLines={2}>
                        基于多场已完成面试综合估计；左为技术五维，右为非技术五维。
                      </ThemedText>
                      {!radarOk ? (
                        <ThemedText style={{ color: palette.warning, fontSize: 11, marginBottom: 6 }} numberOfLines={2}>
                          暂无已完成面试数据；有数据后将自动更新。
                        </ThemedText>
                      ) : null}
                      <View style={styles.radarRow}>
                        <View style={styles.radarCol}>
                          <LearnDimensionRadar
                            title="技术"
                            axes={radarTechAxes}
                            size={radarSize}
                            dimmed={!radarOk}
                            compact
                          />
                        </View>
                        <View style={styles.radarCol}>
                          <LearnDimensionRadar
                            title="非技术"
                            axes={radarSoftAxes}
                            size={radarSize}
                            dimmed={!radarOk}
                            compact
                          />
                        </View>
                      </View>
                      <AppButton title="关闭" onPress={() => setRadarModalOpen(false)} style={{ backgroundColor: ACCENT, marginTop: 6 }} />
                    </View>
                  </View>
                </View>
              </Modal>

              <Card style={[styles.card, ...cardChrome]}>
                <CardHeader>
                  <ThemedText type="defaultSemiBold">岗位练习</ThemedText>
                  <ThemedText style={{ color: palette.icon }}>先选择目标岗位，再进入 10 题问答练习</ThemedText>
                </CardHeader>
                <CardBody style={{ gap: 12 }}>
                  <View style={styles.roleRow}>
                    {ROLES.map((r) => {
                      const on = selectedRole === r.id;
                      return (
                        <Pressable
                          key={r.id}
                          onPress={() => setSelectedRole(r.id)}
                          style={[
                            styles.roleChip,
                            {
                              borderColor: on ? ACCENT : palette.cardBorder,
                              backgroundColor: on ? 'rgba(110, 176, 248, 0.12)' : CREAM_BG,
                            },
                          ]}>
                          <ThemedText
                            type="defaultSemiBold"
                            style={{ color: on ? ACCENT : palette.text, fontSize: 14 }}>
                            {r.name}
                          </ThemedText>
                          <ThemedText
                            style={{ color: palette.icon, fontSize: 12, marginTop: 4, lineHeight: 18 }}
                            numberOfLines={2}>
                            {r.subtitle}
                          </ThemedText>
                        </Pressable>
                      );
                    })}
                  </View>
                  <AppButton
                    title="去练习"
                    onPress={() => {
                      if (!selectedRole) return;
                      router.push({ pathname: '/learn-practice', params: { roleId: selectedRole } });
                    }}
                    disabled={!selectedRole}
                    style={{ backgroundColor: ACCENT, opacity: !selectedRole ? 0.5 : 1 }}
                  />
                  <ThemedText style={{ color: palette.icon, fontSize: 12, lineHeight: 18 }}>
                    标注：未完成的练习不保存、不打分；需做完 10 题并生成总评后，才会记入下方历史并计分。
                  </ThemedText>
                </CardBody>
              </Card>

              <Card style={[styles.card, ...cardChrome]}>
                <CardHeader>
                  <ThemedText type="defaultSemiBold">历史练习记录</ThemedText>
                  <ThemedText style={{ color: palette.icon }}>仅展示已完成的岗位练习</ThemedText>
                </CardHeader>
                <CardBody style={{ gap: 12 }}>
                  {histLoading && histItems.length === 0 ? (
                    <View style={styles.histLoading}>
                      <ActivityIndicator color={ACCENT} />
                    </View>
                  ) : null}
                  {histError ? (
                    <ThemedText style={{ color: palette.danger }}>{histError}</ThemedText>
                  ) : null}
                  {!histLoading && !histError && histItems.length === 0 ? (
                    <ThemedText style={{ color: palette.icon }}>暂无记录。完成一次完整练习后将显示在此。</ThemedText>
                  ) : null}
                  {histItems.map((row) => {
                    let roleName: string = row.roleId;
                    try {
                      roleName = getRole(row.roleId).name;
                    } catch {
                      /* keep id */
                    }
                    return (
                      <View key={row.sessionId} style={[styles.histRow, { borderColor: palette.cardBorder }]}>
                        <View style={styles.histLeft}>
                          <ThemedText type="defaultSemiBold" style={{ color: palette.text }} numberOfLines={1}>
                            {roleName}
                          </ThemedText>
                          <ThemedText style={{ color: palette.icon, fontSize: 12, marginTop: 4 }}>
                            {formatHistoryTime(row.completedAt)}
                          </ThemedText>
                          <Pressable
                            onPress={() =>
                              router.push({
                                pathname: '/learn-practice-report',
                                params: { sessionId: row.sessionId },
                              })
                            }
                            style={styles.linkBtn}>
                            <ThemedText style={{ color: ACCENT, fontSize: 13, fontWeight: '600' }}>查看报告</ThemedText>
                          </Pressable>
                        </View>
                        <ThemedText style={[styles.histScore, { color: ACCENT }]}>{row.overallScore}</ThemedText>
                      </View>
                    );
                  })}
                  {histTotal > 0 ? (
                    <View style={styles.pager}>
                      <AppButton
                        title="上一页"
                        onPress={() => setHistPage((p) => Math.max(1, p - 1))}
                        disabled={histPage <= 1 || histLoading}
                        style={{ backgroundColor: palette.cardBorder, flex: 1, minWidth: 0 }}
                      />
                      <ThemedText style={{ color: palette.icon, paddingHorizontal: 8, fontSize: 13 }}>
                        {histPage} / {histTotalPages}
                      </ThemedText>
                      <AppButton
                        title="下一页"
                        onPress={() => setHistPage((p) => p + 1)}
                        disabled={histPage >= histTotalPages || histLoading}
                        style={{ backgroundColor: palette.cardBorder, flex: 1, minWidth: 0 }}
                      />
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
  center: { paddingVertical: 40, alignItems: 'center' },
  card: { borderRadius: UI.radiusLg },
  cardSurface: { borderWidth: 1 },
  cardShadow: {
    shadowColor: '#1e293b',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 6,
  },
  roleRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  roleChip: {
    flex: 1,
    minWidth: '45%',
    borderWidth: 1,
    borderRadius: UI.radius,
    padding: 12,
  },
  histLoading: { paddingVertical: 16, alignItems: 'center' },
  histRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: UI.radius,
    padding: 12,
    gap: 12,
  },
  histLeft: { flex: 1, minWidth: 0 },
  histScore: { fontSize: 22, fontWeight: '900', marginLeft: 8 },
  linkBtn: { alignSelf: 'flex-start', marginTop: 8, paddingVertical: 4 },
  pager: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  modalRoot: {
    flex: 1,
    justifyContent: 'center',
    padding: 20,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
  },
  modalCard: {
    zIndex: 1,
    alignSelf: 'center',
    width: '100%',
    maxWidth: 440,
    borderRadius: UI.radiusLg,
    borderWidth: 1,
    overflow: 'hidden',
  },
  modalBody: { padding: 12, paddingBottom: 14 },
  radarRow: {
    flexDirection: 'row',
    gap: 10,
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  radarCol: { flex: 1, minWidth: 0 },
});
