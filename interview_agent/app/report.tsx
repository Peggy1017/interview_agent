import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { AppButton } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { FormattedFeedbackText } from '@/components/ui/formatted-feedback-text';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { getApiBaseUrl } from '@/constants/api';
import { Colors, UI } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import {
  countCompletedConversationsForRole,
  fetchInterviewConversations,
  fetchInterviewReport,
  pickLatestCompletedConversationForRole,
  type InterviewReportPayload,
  type ServerConversation,
} from '@/lib/api/interviews';
import { getUsername } from '@/lib/auth/session';
import { ROLES, type RoleId } from '@/lib/content/roles';
import { getReportSnapshot, saveReportSnapshot } from '@/lib/report-cache';
import { useLocalSearchParams, useRouter } from 'expo-router';

const CREAM_BG = '#FFF8F0';
const CARD_CREAM = '#FFFBF5';
const ACCENT_BLUE = '#6EB0F8';
const BAR_BG = 'rgba(100, 80, 50, 0.10)';

function withAlpha(color: string, alpha: number): string {
  const a = Math.min(1, Math.max(0, alpha));
  const c = String(color || '').trim();
  const hex3 = /^#([0-9a-f]{3})$/i.exec(c);
  if (hex3) {
    const [r, g, b] = hex3[1].split('').map((x) => parseInt(x + x, 16));
    return `rgba(${r}, ${g}, ${b}, ${a})`;
  }
  const hex6 = /^#([0-9a-f]{6})$/i.exec(c);
  if (hex6) {
    const n = parseInt(hex6[1], 16);
    const r = (n >> 16) & 255;
    const g = (n >> 8) & 255;
    const b = n & 255;
    return `rgba(${r}, ${g}, ${b}, ${a})`;
  }
  return c;
}

/** 解析报告中的「总结：/分析：」分点结构；无则返回 null，走旧版按行列表 */
type ParsedSuggestionItem = { summary: string; analysis: string };

function parseStructuredSuggestions(raw: string): ParsedSuggestionItem[] | null {
  const lines = raw.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return null;
  if (!/总结[：:]/.test(raw)) return null;

  const items: ParsedSuggestionItem[] = [];
  let currentSummary = '';
  const analysisLines: string[] = [];

  const flush = () => {
    if (currentSummary || analysisLines.length > 0) {
      items.push({
        summary: currentSummary.trim() || '—',
        analysis: analysisLines.join('\n').trim() || '—',
      });
    }
    currentSummary = '';
    analysisLines.length = 0;
  };

  for (const line of lines) {
    const sumMatch = line.match(/^总结[：:]\s*(.*)$/);
    const anaMatch = line.match(/^分析[：:]\s*(.*)$/);
    if (sumMatch) {
      flush();
      currentSummary = sumMatch[1] ?? '';
    } else if (anaMatch) {
      analysisLines.push((anaMatch[1] ?? '').trim());
    } else if (currentSummary !== '' || analysisLines.length > 0) {
      analysisLines.push(line);
    }
  }
  flush();

  return items.length > 0 ? items : null;
}

/** 展示改进建议时去掉行首「总结：」「分析：」（界面不再重复这些字眼） */
function stripSuggestionDisplayLine(s: string): string {
  return String(s || '')
    .trim()
    .replace(/^总结[：:]\s*/i, '')
    .replace(/^分析[：:]\s*/i, '')
    .trim();
}

function stripSuggestionDisplayBlock(s: string): string {
  return String(s || '')
    .split(/\n/)
    .map((line) => stripSuggestionDisplayLine(line))
    .filter(Boolean)
    .join('\n')
    .trim();
}

function paramFirst(v: string | string[] | undefined): string | undefined {
  const s = Array.isArray(v) ? v[0] : v;
  return typeof s === 'string' && s.length > 0 ? s : undefined;
}

export default function ReportScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ conversationId?: string; roleId?: string }>();
  const conversationIdParam = paramFirst(params.conversationId);
  const roleIdParam = paramFirst(params.roleId);

  /** 为 true 时优先使用路由里的 conversationId；用户切换岗位后为 false，按岗位取最近一场 */
  const [preferRouteConversation, setPreferRouteConversation] = useState(() => !!conversationIdParam);
  const suppressRoleTabEffectRef = useRef(false);
  const didAlignTabFromDeepLinkReport = useRef(false);

  const colorScheme = useColorScheme();
  const palette = Colors[colorScheme ?? 'light'];
  const chevronColor = withAlpha(palette.icon, 0.55);

  const [roleTab, setRoleTab] = useState<RoleId>(() =>
    roleIdParam === 'web_frontend' ? 'web_frontend' : 'java_backend',
  );
  const [report, setReport] = useState<InterviewReportPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resolvedConversationId, setResolvedConversationId] = useState<string | null>(null);
  const [completedByRole, setCompletedByRole] = useState({ java_backend: 0, web_frontend: 0 });
  /** 单场报告：灰色解释默认收起（多维度 + 改进建议） */
  const [openDimensionFeedback, setOpenDimensionFeedback] = useState<Record<string, boolean>>({});
  const [openSuggestionAnalysis, setOpenSuggestionAnalysis] = useState<Record<string, boolean>>({});

  const toggleDim = useCallback((key: string) => {
    setOpenDimensionFeedback((m) => ({ ...m, [key]: !m[key] }));
  }, []);

  const toggleSug = useCallback((key: string) => {
    setOpenSuggestionAnalysis((m) => ({ ...m, [key]: !m[key] }));
  }, []);

  const cardChrome = useMemo(
    () => [styles.cardSurface, styles.cardShadow, { borderColor: palette.cardBorder, backgroundColor: CARD_CREAM }],
    [palette.cardBorder],
  );

  const load = useCallback(
    async (opts?: { refresh?: boolean }) => {
      const base = getApiBaseUrl();
      if (!base) {
        setError('未配置 EXPO_PUBLIC_API_BASE_URL，无法加载报告');
        setLoading(false);
        setReport(null);
        return;
      }

      const uid = ((await getUsername()) ?? '').trim();
      if (!uid) {
        setError('请先登录');
        setLoading(false);
        setReport(null);
        return;
      }

      let list: ServerConversation[] = [];
      try {
        list = await fetchInterviewConversations(uid);
      } catch {
        setError('无法拉取面试记录');
        setLoading(false);
        setReport(null);
        return;
      }

      setCompletedByRole({
        java_backend: countCompletedConversationsForRole(list, 'java_backend'),
        web_frontend: countCompletedConversationsForRole(list, 'web_frontend'),
      });

      let cid: string | null = null;
      if (preferRouteConversation && conversationIdParam) {
        cid = conversationIdParam;
      } else {
        const latest = pickLatestCompletedConversationForRole(list, roleTab);
        cid = latest?.id ?? null;
      }

      if (!cid) {
        setError('该岗位下暂无已完成的面试，请先完成一场对应岗位的模拟面试');
        setLoading(false);
        setReport(null);
        setResolvedConversationId(null);
        return;
      }

      setResolvedConversationId(cid);

      if (!opts?.refresh) {
        const snap = await getReportSnapshot(uid, roleTab);
        if (snap?.conversationId === cid && snap.report) {
          setReport(snap.report);
          setError(null);
          setLoading(false);
        }
      }

      try {
        const data = await fetchInterviewReport(uid, cid, { refresh: opts?.refresh });
        setReport(data);
        setError(null);
        await saveReportSnapshot(uid, roleTab, cid, data);

        if (conversationIdParam && preferRouteConversation && !didAlignTabFromDeepLinkReport.current && data.roleId) {
          didAlignTabFromDeepLinkReport.current = true;
          const rid = data.roleId === 'web_frontend' ? 'web_frontend' : 'java_backend';
          if (rid !== roleTab) {
            suppressRoleTabEffectRef.current = true;
            setRoleTab(rid);
          }
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        const code = (e as Error & { code?: string }).code;
        if (code === 'NOT_COMPLETED' || msg.includes('未完成')) {
          setError('该场面试尚未结束，无法生成报告。请从首页或历史继续完成面试。');
        } else {
          setError(msg || '加载失败');
        }
        if (!opts?.refresh) {
          const snap = await getReportSnapshot(uid, roleTab);
          if (snap?.conversationId === cid && snap.report) {
            setReport(snap.report);
          } else {
            setReport(null);
          }
        } else {
          setReport(null);
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [roleTab, conversationIdParam, preferRouteConversation],
  );

  useEffect(() => {
    if (suppressRoleTabEffectRef.current) {
      suppressRoleTabEffectRef.current = false;
      return;
    }
    setLoading(true);
    void load();
  }, [load, roleTab]);

  /** 下拉：仅同步服务端已缓存的报告，不触发大模型重新生成 */
  const onPullSync = useCallback(() => {
    setRefreshing(true);
    void load({ refresh: false });
  }, [load]);

  const onRefreshReport = useCallback(() => {
    setRefreshing(true);
    void load({ refresh: true });
  }, [load]);

  const suggestionsLines = useMemo(() => {
    const s = report?.suggestions?.trim() ?? '';
    if (!s) return [];
    return s
      .split(/\n+/)
      .map((x) => x.trim())
      .filter(Boolean);
  }, [report?.suggestions]);

  const suggestionsStructured = useMemo(() => {
    const s = report?.suggestions?.trim() ?? '';
    return s ? parseStructuredSuggestions(s) : null;
  }, [report?.suggestions]);

  /** 带 conversationId：历史/面试结束进入，单场报告；否则为岗位下最近一场 */
  const isSingleSessionRoute = !!conversationIdParam;
  const headerTitle = isSingleSessionRoute ? '单场面试报告' : '多维度评分报告';

  return (
    <ThemedView style={[styles.container, { backgroundColor: CREAM_BG }]}>
      <SafeAreaView style={[styles.container, { backgroundColor: CREAM_BG }]} edges={['top']}>
        <AppHeader
          title={headerTitle}
          onPressMenu={() => router.back()}
          right={
            <Pressable
              onPress={onRefreshReport}
              disabled={loading || refreshing}
              hitSlop={10}
              style={({ pressed }) => [{ opacity: loading || refreshing ? 0.4 : pressed ? 0.7 : 1 }]}>
              <IconSymbol name="arrow.clockwise" size={22} color={ACCENT_BLUE} />
            </Pressable>
          }
        />

        <View style={styles.toolbar}>
          <View style={styles.roleTabs}>
            {ROLES.map((r) => {
              const active = r.id === roleTab;
              const n = r.id === 'web_frontend' ? completedByRole.web_frontend : completedByRole.java_backend;
              return (
                <Pressable
                  key={r.id}
                  onPress={() => {
                    if (r.id === roleTab) return;
                    setPreferRouteConversation(false);
                    setRoleTab(r.id);
                  }}
                  style={({ pressed }) => [
                    styles.roleTab,
                    {
                      borderColor: active ? ACCENT_BLUE : palette.cardBorder,
                      backgroundColor: active ? 'rgba(110,176,248,0.18)' : CREAM_BG,
                      opacity: pressed ? 0.9 : 1,
                    },
                  ]}>
                  <ThemedText style={{ fontWeight: '800', color: active ? ACCENT_BLUE : palette.text }}>{r.name}</ThemedText>
                  <ThemedText style={[styles.roleTabMeta, { color: palette.icon }]}>{n} 场</ThemedText>
                </Pressable>
              );
            })}
          </View>
        </View>

        {loading && !report ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color={ACCENT_BLUE} />
            <ThemedText style={[styles.hint, { color: palette.icon }]}>正在加载报告…</ThemedText>
          </View>
        ) : error ? (
          <ScrollView contentContainerStyle={styles.body} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onPullSync} />}>
            <Card style={[styles.card, ...cardChrome]}>
              <CardBody>
                <ThemedText style={{ color: palette.text }}>{error}</ThemedText>
                <View style={{ marginTop: 16 }}>
                  <AppButton title="返回首页" onPress={() => router.replace('/home')} style={{ backgroundColor: ACCENT_BLUE }} />
                </View>
              </CardBody>
            </Card>
          </ScrollView>
        ) : report ? (
          <WebShell>
            <ScrollView
              contentContainerStyle={styles.body}
              refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onPullSync} tintColor={ACCENT_BLUE} />}>
              <PageFrame gap={20}>
            <Card style={[styles.card, ...cardChrome]}>
              <CardHeader>
                <ThemedText style={[styles.sectionHeading, { color: palette.text }]}>综合得分</ThemedText>
              </CardHeader>
              <CardBody>
                <View style={styles.scoreRow}>
                  <ThemedText
                    allowFontScaling={false}
                    style={[
                      styles.scoreNumber,
                      {
                        color: palette.text,
                        ...(Platform.OS === 'android' ? { includeFontPadding: false } : {}),
                      },
                    ]}>
                    {report.overallScore}
                  </ThemedText>
                  <ThemedText style={[styles.scoreUnit, { color: palette.icon }]}>/ 100</ThemedText>
                </View>
                {report.overallSummary ? (
                  <FormattedFeedbackText
                    text={report.overallSummary}
                    style={[styles.summaryText, { color: palette.icon }]}
                  />
                ) : null}
              </CardBody>
            </Card>

            <Card style={[styles.card, ...cardChrome]}>
              <CardHeader>
                <ThemedText style={[styles.sectionHeading, { color: palette.text }]}>多维度分析</ThemedText>
              </CardHeader>
              <CardBody>
                <View style={{ gap: 14 }}>
                  {report.dimensions.map((d, idx) => {
                    const dimKey = `${idx}-${d.label}`;
                    const isOpen = !!openDimensionFeedback[dimKey];
                    return (
                    <View key={dimKey} style={{ gap: 6 }}>
                      <View style={styles.dimHead}>
                        <ThemedText style={[styles.dimLabel, { color: palette.text }]} numberOfLines={2}>
                          {d.label}
                        </ThemedText>
                        <View style={styles.dimRight}>
                          <ThemedText style={[styles.dimScore, { color: palette.tint }]}>{d.score}</ThemedText>
                          <Pressable
                            onPress={() => toggleDim(dimKey)}
                            hitSlop={10}
                            style={({ pressed }) => [{ opacity: pressed ? 0.7 : 1 }]}>
                            <IconSymbol
                              name="chevron.right"
                              size={18}
                              weight="medium"
                              color={chevronColor}
                              style={{ transform: [{ rotate: isOpen ? '90deg' : '0deg' }] }}
                            />
                          </Pressable>
                        </View>
                      </View>
                      <View style={[styles.barBg, { backgroundColor: BAR_BG }]}>
                        <View style={[styles.barFill, { width: `${Math.min(100, Math.max(0, d.score))}%`, backgroundColor: ACCENT_BLUE }]} />
                      </View>
                      {isOpen ? (
                        <FormattedFeedbackText text={d.feedback} style={{ color: palette.icon, lineHeight: 22 }} />
                      ) : null}
                    </View>
                    );
                  })}
                </View>
              </CardBody>
            </Card>

            <Card style={[styles.card, ...cardChrome]}>
              <CardHeader>
                <ThemedText style={[styles.sectionHeading, { color: palette.text }]}>改进建议</ThemedText>
              </CardHeader>
              <CardBody>
                {suggestionsStructured && suggestionsStructured.length > 0 ? (
                  <View style={{ gap: 16 }}>
                    {suggestionsStructured.map((item, i) => {
                      const head = stripSuggestionDisplayLine(item.summary);
                      const body = stripSuggestionDisplayBlock(item.analysis);
                      const sugKey = `structured-${i}-${head.slice(0, 16)}`;
                      const isOpen = !!openSuggestionAnalysis[sugKey];
                      return (
                        <View key={`sg-${i}-${head.slice(0, 8)}`} style={{ gap: 8 }}>
                          <View style={styles.suggestionHeadRow}>
                            <ThemedText style={{ fontWeight: '700', lineHeight: 24, color: palette.text, flex: 1 }}>
                              {head || '—'}
                            </ThemedText>
                            {body ? (
                              <Pressable
                                onPress={() => toggleSug(sugKey)}
                                hitSlop={10}
                                style={({ pressed }) => [{ opacity: pressed ? 0.7 : 1 }]}>
                                <IconSymbol
                                  name="chevron.right"
                                  size={18}
                                  weight="medium"
                                  color={chevronColor}
                                  style={{ transform: [{ rotate: isOpen ? '90deg' : '0deg' }] }}
                                />
                              </Pressable>
                            ) : null}
                          </View>
                          {body && isOpen ? <ThemedText style={{ lineHeight: 22, color: palette.icon }}>{body}</ThemedText> : null}
                        </View>
                      );
                    })}
                  </View>
                ) : suggestionsLines.length > 0 ? (
                  <View style={{ gap: 10 }}>
                    {suggestionsLines.map((line, i) => {
                      const cleaned = stripSuggestionDisplayLine(line);
                      if (!cleaned) return null;
                      const show = cleaned.startsWith('•') || cleaned.startsWith('-') || /^\d+[.)]/.test(cleaned) ? cleaned : `• ${cleaned}`;
                      return (
                        <ThemedText key={`${i}-${cleaned.slice(0, 12)}`} style={{ color: palette.text, lineHeight: 24 }}>
                          {show}
                        </ThemedText>
                      );
                    })}
                  </View>
                ) : (
                  (() => {
                    const block = stripSuggestionDisplayBlock(report.suggestions || '') || '暂无';
                    const sugKey = 'fallback-block';
                    const isOpen = !!openSuggestionAnalysis[sugKey];
                    return (
                      <View style={{ gap: 8 }}>
                        <View style={styles.suggestionHeadRow}>
                          <ThemedText style={{ fontWeight: '700', lineHeight: 24, color: palette.text, flex: 1 }}>
                            解释
                          </ThemedText>
                          <Pressable
                            onPress={() => toggleSug(sugKey)}
                            hitSlop={10}
                            style={({ pressed }) => [{ opacity: pressed ? 0.7 : 1 }]}>
                            <IconSymbol
                              name="chevron.right"
                              size={18}
                              weight="medium"
                              color={chevronColor}
                              style={{ transform: [{ rotate: isOpen ? '90deg' : '0deg' }] }}
                            />
                          </Pressable>
                        </View>
                        {isOpen ? <ThemedText style={{ color: palette.icon, lineHeight: 22 }}>{block}</ThemedText> : null}
                      </View>
                    );
                  })()
                )}
              </CardBody>
            </Card>

            {resolvedConversationId ? (
              <ThemedText style={[styles.footerMeta, { color: palette.icon }]}>
                会话 {resolvedConversationId.slice(0, 8)}…
                {report.generatedAt
                  ? ` · ${new Date(report.generatedAt).toLocaleString('zh-CN')}`
                  : ''}
              </ThemedText>
            ) : null}
            </PageFrame>
            </ScrollView>
          </WebShell>
        ) : null}
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  toolbar: { paddingHorizontal: 16, paddingBottom: 8 },
  roleTabs: { flexDirection: 'row', gap: 10 },
  roleTab: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: UI.radiusLg,
    borderWidth: 1,
    alignItems: 'center',
    gap: 4,
  },
  /** 岗位名下方「N 场」：灰色、略大于岗位名字号层级 */
  roleTabMeta: { fontSize: 19, fontWeight: '600', marginTop: 4 },
  body: { padding: 16, gap: 12, paddingBottom: 32 },
  card: { borderRadius: UI.radiusLg },
  cardSurface: { borderWidth: 1 },
  cardShadow: {
    shadowColor: '#1e293b',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 6,
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 24,
  },
  hint: { marginTop: 8 },
  scoreRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 8,
  },
  /** lineHeight ≥ fontSize，避免 Android 上数字顶部/底部被裁切 */
  scoreNumber: {
    fontSize: 56,
    lineHeight: 64,
    fontWeight: '900',
    flexShrink: 0,
  },
  scoreUnit: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 10,
    lineHeight: 22,
  },
  summaryText: {
    marginTop: 4,
    lineHeight: 22,
  },
  /** 区块标题：大于各维度小标题 */
  sectionHeading: { fontSize: 22, fontWeight: '900', lineHeight: 28 },
  dimHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
  },
  dimRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dimLabel: { flex: 1, fontSize: 17, fontWeight: '800', lineHeight: 24 },
  dimScore: { fontWeight: '800', fontSize: 17 },
  barBg: { height: 10, borderRadius: 999, overflow: 'hidden' },
  barFill: { height: 10, borderRadius: 999 },
  footerMeta: { fontSize: 12, textAlign: 'center', marginTop: 4 },
  suggestionHeadRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
