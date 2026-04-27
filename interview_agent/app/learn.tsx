import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LearnDimensionRadar } from '@/components/learn/learn-dimension-radar';
import { AppHeader } from '@/components/app/app-header';
import { PageFrame } from '@/components/app/page-frame';
import { WebShell } from '@/components/app/web-shell';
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
import { getInterviewRolePrefs, getUsername } from '@/lib/auth/session';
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

/** 兜底正文：首行总结（无「总结：」前缀，弹窗内单独加粗），以下 1.2.3… 分点，「：」前含序号小标题 */
function firstSummarySentence(s: string, maxLen: number): string {
  const t = s.trim();
  if (!t) return '';
  const m = t.match(/^[^。！？]+[。！？]?/);
  const one = m ? m[0].trim() : t;
  return one.length > maxLen ? `${one.slice(0, maxLen)}…` : one;
}

/** 解析薄弱点弹窗正文：去掉历史前缀「总结：」；分析行在首个全角/半角冒号处拆成加粗标签与正文 */
function parseWeakAnalysisModal(raw: string): { summary: string; analysisLines: { labelBold: string; body: string }[] } {
  const lines = String(raw || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length === 0) {
    return { summary: '', analysisLines: [] };
  }
  let summary = '';
  let rest = lines;
  const first = lines[0];
  if (/^总结[：:]/.test(first)) {
    summary = first.replace(/^总结[：:]\s*/, '').trim();
    rest = lines.slice(1);
  } else if (/^\d+\.\s/.test(first)) {
    summary = '';
    rest = lines;
  } else {
    summary = first;
    rest = lines.slice(1);
  }
  const analysisLines = rest.map((line) => {
    const idx = line.search(/[：:]/);
    if (idx >= 0) {
      return { labelBold: line.slice(0, idx + 1), body: line.slice(idx + 1).trim() };
    }
    return { labelBold: '', body: line };
  });
  return { summary, analysisLines };
}

function buildWeakSummary(plan: LearnPlanPayload): string {
  const intro = String(plan.intro || '').trim();
  const wps = plan.weakPoints.filter((w) => String(w.title || '').trim() || String(w.detail || '').trim());
  if (!intro && wps.length === 0) {
    return [
      '暂无薄弱项数据；完成至少一场模拟面试并生成报告后，将在此给出简要分析。',
      '1. 先完成模拟面试并生成多维度报告：系统将依据报告更新雷达与薄弱项。',
      '2. 综合多场表现：雷达与分点分析会随数据增多而更准确。',
      '3. 推荐练习与验证：可结合列表逐项巩固并在新面试中验证。',
    ].join('\n');
  }
  const summaryBody = intro
    ? firstSummarySentence(intro, 120)
    : wps[0]
      ? `当前最需关注「${wps[0].title}」，建议结合雷达与下方列表逐项改进。`
      : '数据不足，请继续完成面试以完善分析。';
  const lines: string[] = [summaryBody];
  const wantPoints = Math.min(6, Math.max(3, wps.length || 3));
  for (let i = 0; i < wantPoints; i++) {
    const w = wps[i];
    if (w) {
      const d = w.detail.length > 200 ? `${w.detail.slice(0, 200)}…` : w.detail;
      lines.push(`${i + 1}. ${w.title}：${d}`);
    } else {
      lines.push(`${i + 1}. 巩固建议：请结合下方薄弱点列表与推荐练习继续巩固。`);
    }
  }
  return lines.join('\n');
}

export default function LearnScreen() {
  const router = useRouter();
  const scheme = useColorScheme();
  const palette = Colors[scheme ?? 'light'];
  const { width: windowW, height: windowH } = useWindowDimensions();
  /** 首屏卡片内双雷达并排，单图边长（与卡片内边距匹配） */
  const radarCardInnerW = Math.min(windowW - 32, 440) - 28;
  const radarSizeMain = Math.max(130, Math.min(192, Math.floor((radarCardInnerW - 10) / 2)));

  const [data, setData] = useState<LearnPlanPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedRole, setSelectedRole] = useState<RoleId | null>(null);

  const [histPage, setHistPage] = useState(1);
  const [histLoading, setHistLoading] = useState(false);
  const [histError, setHistError] = useState<string | null>(null);
  const [histItems, setHistItems] = useState<LearnPracticeHistoryItem[]>([]);
  const [histTotal, setHistTotal] = useState(0);

  const [weakModalOpen, setWeakModalOpen] = useState(false);
  const [preferredTwo, setPreferredTwo] = useState<{ primary: string | null; secondary: string | null }>({ primary: null, secondary: null });

  const practiceRoles = useMemo(() => {
    const ids = [preferredTwo.primary, preferredTwo.secondary].filter(Boolean) as string[];
    const unique = Array.from(new Set(ids));
    return unique
      .map((id) => {
        try {
          return getRole(id);
        } catch {
          return null;
        }
      })
      .filter(Boolean) as (typeof ROLES);
  }, [preferredTwo.primary, preferredTwo.secondary]);

  /** 若个人中心修改了主/副岗位，确保当前选中岗位仍在列表内 */
  useEffect(() => {
    if (!selectedRole) return;
    if (practiceRoles.length === 0) {
      setSelectedRole(null);
      return;
    }
    if (!practiceRoles.some((r) => r.id === selectedRole)) {
      setSelectedRole(practiceRoles[0].id);
    }
  }, [practiceRoles, selectedRole]);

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

  const weakModalParsed = useMemo(() => parseWeakAnalysisModal(weakCardText), [weakCardText]);

  /**
   * 薄弱点弹窗：加宽可读区域；竖向与横向之比 4:3（高:宽），即 height = width × 4/3。
   * 若按当前宽度算出的高度超出屏幕，则先压高度再反推宽度以保持比例。
   */
  const weakModalSize = useMemo(() => {
    const hPad = 40; // 与 modalRoot padding 20×2 对齐
    const innerW = windowW - hPad;
    /** 尽量用满横向空间，上限 560，避免旧版 300 封顶过窄 */
    let width = Math.min(560, Math.max(240, innerW));
    const maxH = Math.max(320, windowH - hPad - 24);
    let height = Math.round((width * 4) / 3);
    if (height > maxH) {
      height = maxH;
      width = Math.round((height * 3) / 4);
    }
    return { width, height };
  }, [windowW, windowH]);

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

  useFocusEffect(
    useCallback(() => {
      void (async () => {
        try {
          const rp = await getInterviewRolePrefs();
          setPreferredTwo({ primary: rp.primaryRoleId ?? null, secondary: rp.secondaryRoleId ?? null });
        } catch {
          setPreferredTwo({ primary: null, secondary: null });
        }
      })();
    }, []),
  );

  const histTotalPages = Math.max(1, Math.ceil(histTotal / HISTORY_PAGE_SIZE));

  return (
    <ThemedView style={[styles.container, { backgroundColor: CREAM_BG }]}>
      <SafeAreaView style={[styles.container, { backgroundColor: CREAM_BG }]} edges={['top']}>
        <AppHeader title="个性化提升" onPressMenu={() => router.back()} />
        <WebShell>
          <ScrollView contentContainerStyle={styles.body}>
            <PageFrame gap={20}>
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
              <Card style={[styles.card, ...cardChrome]}>
                <CardHeader>
                  <ThemedText type="defaultSemiBold" style={styles.sectionTitle}>
                    能力雷达
                  </ThemedText>
                </CardHeader>
                <CardBody style={{ paddingTop: 0 }}>
                  {!radarOk ? (
                    <ThemedText style={{ color: palette.warning, fontSize: 12, marginBottom: 8 }} numberOfLines={3}>
                      暂无已完成面试数据；有数据后将自动更新。
                    </ThemedText>
                  ) : null}
                  <View style={styles.radarRow}>
                    <View style={styles.radarCol}>
                      <LearnDimensionRadar
                        title="技术"
                        axes={radarTechAxes}
                        size={radarSizeMain}
                        dimmed={!radarOk}
                        compact
                      />
                    </View>
                    <View style={styles.radarCol}>
                      <LearnDimensionRadar
                        title="非技术"
                        axes={radarSoftAxes}
                        size={radarSizeMain}
                        dimmed={!radarOk}
                        compact
                      />
                    </View>
                  </View>
                  <Pressable
                    onPress={() => setWeakModalOpen(true)}
                    style={({ pressed }) => [styles.weakLinkRow, { opacity: pressed ? 0.85 : 1 }]}>
                    <ThemedText style={{ color: ACCENT, fontSize: 13, fontWeight: '600' }}>
                      点击查看薄弱点分析 →
                    </ThemedText>
                  </Pressable>
                </CardBody>
              </Card>

              <Modal
                visible={weakModalOpen}
                animationType="fade"
                transparent
                onRequestClose={() => setWeakModalOpen(false)}>
                <View style={styles.modalRoot}>
                  <Pressable style={StyleSheet.absoluteFill} onPress={() => setWeakModalOpen(false)} />
                  <View
                    style={[
                      styles.modalCard,
                      styles.cardShadow,
                      {
                        borderColor: palette.cardBorder,
                        backgroundColor: CARD_CREAM,
                        width: weakModalSize.width,
                        height: weakModalSize.height,
                      },
                    ]}>
                    <ScrollView
                      style={{ flex: 1 }}
                      contentContainerStyle={styles.weakModalScroll}
                      keyboardShouldPersistTaps="handled"
                      showsVerticalScrollIndicator>
                      <ThemedText style={[styles.weakModalTitle, { color: palette.text }]}>薄弱点分析</ThemedText>
                      {weakModalParsed.summary ? (
                        <ThemedText style={[styles.weakModalSummary, { color: palette.text }]}>
                          {weakModalParsed.summary}
                        </ThemedText>
                      ) : null}
                      {weakModalParsed.summary && weakModalParsed.analysisLines.length > 0 ? (
                        <View style={styles.weakModalSectionGap} />
                      ) : null}
                      {weakModalParsed.analysisLines.map((row, i) => {
                        const mb = i === weakModalParsed.analysisLines.length - 1 ? 0 : 10;
                        return row.labelBold ? (
                          <ThemedText
                            key={i}
                            style={[styles.weakModalAnalysisLine, { color: palette.text, marginBottom: mb }]}>
                            <ThemedText style={[styles.weakModalLabelBold, { color: palette.text }]}>
                              {row.labelBold}
                            </ThemedText>
                            {row.body ? (
                              <ThemedText style={{ color: palette.text, fontWeight: '400' }}>
                                {row.body.startsWith(' ') ? row.body : ` ${row.body}`}
                              </ThemedText>
                            ) : null}
                          </ThemedText>
                        ) : (
                          <ThemedText
                            key={i}
                            style={[styles.weakModalAnalysisLine, { color: palette.text, marginBottom: mb }]}>
                            {row.body}
                          </ThemedText>
                        );
                      })}
                      <AppButton
                        title="关闭"
                        onPress={() => setWeakModalOpen(false)}
                        style={{ backgroundColor: ACCENT, marginTop: 14 }}
                      />
                    </ScrollView>
                  </View>
                </View>
              </Modal>

              <Card style={[styles.card, ...cardChrome]}>
                <CardHeader>
                  <ThemedText type="defaultSemiBold" style={styles.sectionTitle}>
                    岗位练习
                  </ThemedText>
                </CardHeader>
                <CardBody style={{ gap: 12 }}>
                  {practiceRoles.length === 0 ? (
                    <View style={{ gap: 10 }}>
                      <ThemedText style={{ color: palette.icon, fontSize: 13, lineHeight: 18 }}>
                        还未在「个人中心」选择主/副面试官岗位。
                      </ThemedText>
                      <View style={{ alignItems: 'flex-start' }}>
                        <AppButton title="去个人中心选择" onPress={() => router.push('/profile')} />
                      </View>
                    </View>
                  ) : (
                    <View style={styles.roleRow}>
                      {practiceRoles.map((r) => {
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
                            <ThemedText type="defaultSemiBold" style={{ color: on ? ACCENT : palette.text, fontSize: 14 }}>
                              {r.name}
                            </ThemedText>
                            <ThemedText style={{ color: palette.icon, fontSize: 12, marginTop: 4, lineHeight: 18 }} numberOfLines={2}>
                              {r.subtitle}
                            </ThemedText>
                          </Pressable>
                        );
                      })}
                    </View>
                  )}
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
                    标注：未完成的练习不保存、不打分
                  </ThemedText>
                </CardBody>
              </Card>

              <Card style={[styles.card, ...cardChrome]}>
                <CardHeader>
                  <ThemedText type="defaultSemiBold" style={styles.sectionTitle}>
                    历史练习记录
                  </ThemedText>
                  <ThemedText style={{ color: palette.icon, fontSize: 12, lineHeight: 18 }}>
                    仅展示已完成的岗位练习
                  </ThemedText>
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
    borderRadius: UI.radiusLg,
    borderWidth: 1,
    overflow: 'hidden',
  },
  weakModalScroll: { padding: 12, paddingBottom: 14, flexGrow: 1 },
  weakModalTitle: { fontSize: 19, fontWeight: '800', marginBottom: 10, letterSpacing: 0.3 },
  weakModalSummary: { fontSize: 15, fontWeight: '700', lineHeight: 22 },
  weakModalSectionGap: { height: 14 },
  weakModalAnalysisLine: { fontSize: 14, lineHeight: 21 },
  weakModalLabelBold: { fontWeight: '800' },
  weakLinkRow: { marginTop: 4, paddingVertical: 6 },
  radarRow: {
    flexDirection: 'row',
    gap: 10,
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  radarCol: { flex: 1, minWidth: 0 },
  sectionTitle: { fontSize: 18, lineHeight: 24, fontWeight: '800' },
});
