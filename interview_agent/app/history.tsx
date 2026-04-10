import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  LayoutChangeEvent,
  NativeSyntheticEvent,
  NativeScrollEvent,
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
import { fetchInterviewConversations, type ServerConversation } from '@/lib/api/interviews';
import { getUsername } from '@/lib/auth/session';
import { ROLES } from '@/lib/content/roles';
import { Colors, UI } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useRouter } from 'expo-router';

const CREAM_BG = '#FFF8F0';
const CARD_CREAM = '#FFFBF5';
const PAGE_SIZE = 3;

/** GitHub 式热力图：约一年周列 */
const HEATMAP_WEEKS = 53;
const HEAT_GAP = 4;
/** 单列汉字「一」…「日」，需足够宽度避免被 ScrollView 挤压裁切 */
const HEAT_ROW_LABEL_W = 34;
/** 周一=0 … 周日=6 */
const WEEKDAY_LABELS = ['一', '二', '三', '四', '五', '六', '日'];
const HEAT_CELL = 18;
/** 无完成记录 */
const HEAT_EMPTY = '#E8E0D4';
/** 由浅到深：当日完成场次相对越多（相对热力图内 max）蓝色越深 */
const HEAT_BLUES = ['#D6EAFC', '#A8D4F6', '#7AB8F0', '#5299E0', '#2563EB'] as const;
/** 热力图外：底部 scrub 滑块等与数据档无关的强调色 */
const HEAT_ACCENT = '#6EB0F8';

function heatBgForCount(count: number, maxCount: number): string {
  if (count <= 0) return HEAT_EMPTY;
  if (maxCount <= 0) return HEAT_BLUES[HEAT_BLUES.length - 1];
  const step = Math.ceil((count / maxCount) * HEAT_BLUES.length);
  const idx = Math.min(HEAT_BLUES.length - 1, Math.max(0, step - 1));
  return HEAT_BLUES[idx];
}

function heatNumColorForCount(count: number, maxCount: number): string {
  if (count <= 0 || maxCount <= 0) return '#ffffff';
  return count / maxCount >= 0.55 ? '#ffffff' : '#0c4a6e';
}

function startOfLocalDay(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function toLocalYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addDays(base: Date, days: number): Date {
  const x = new Date(base);
  x.setDate(x.getDate() + days);
  return x;
}

/** 该周周一 00:00（本地） */
function mondayOfWeekContaining(date: Date): Date {
  const d = startOfLocalDay(date);
  const dow = d.getDay();
  const toMon = dow === 0 ? -6 : 1 - dow;
  return addDays(d, toMon);
}

function roleLabel(roleId: string): string {
  return ROLES.find((x) => x.id === roleId)?.name ?? roleId;
}

/** 历史卡片：完整日期时间，与「时间，轮次」同一行展示 */
function formatHistoryWhen(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function jobTitle(c: ServerConversation): string {
  const t = c.title?.trim();
  if (t && t !== '模拟面试') return t;
  return roleLabel(c.roleId);
}

/** 一问一答为一对，用消息条数估算轮次 */
function pairRoundCount(c: ServerConversation): number {
  return Math.floor((c.messageCount ?? 0) / 2);
}

function roundLabel(c: ServerConversation, completed: boolean): string {
  const n = pairRoundCount(c);
  if (completed) return `共 ${n} 轮`;
  if (n <= 0) return '待开始';
  return `第 ${n} 轮`;
}

function weaknessDisplay(c: ServerConversation, completed: boolean): string {
  const w = c.weaknesses?.trim();
  if (w) return w;
  if (completed) return '暂无薄弱项记录';
  return '面试进行中，结束后可查看薄弱项分析';
}

function scoreDisplay(c: ServerConversation): string {
  if (typeof c.score === 'number' && !Number.isNaN(c.score)) return String(Math.round(c.score));
  return '—';
}

type ListTab = 'completed' | 'ongoing';

export default function HistoryScreen() {
  const router = useRouter();
  const colorScheme = useColorScheme();
  const palette = Colors[colorScheme ?? 'light'];

  const [userId, setUserId] = useState<string>('guest');
  const [items, setItems] = useState<ServerConversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [listTab, setListTab] = useState<ListTab>('completed');
  const [pageCompleted, setPageCompleted] = useState(1);
  const [pageOngoing, setPageOngoing] = useState(1);

  const heatScrollRef = useRef<ScrollView>(null);
  const [heatLayoutW, setHeatLayoutW] = useState(0);
  const [heatContentW, setHeatContentW] = useState(0);
  const [heatScrollX, setHeatScrollX] = useState(0);
  const [scrubTrackW, setScrubTrackW] = useState(0);

  const load = useCallback(async () => {
    setError(null);
    const uid = (await getUsername())?.trim() || 'guest';
    setUserId(uid);
    try {
      const list = await fetchInterviewConversations(uid);
      setItems(list);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : '加载失败');
      setItems([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    load();
  }, [load]);

  const completedItems = useMemo(() => items.filter((c) => c.completed === true), [items]);
  const ongoingItems = useMemo(() => items.filter((c) => c.completed !== true), [items]);

  const completedTotalPages =
    completedItems.length === 0 ? 0 : Math.ceil(completedItems.length / PAGE_SIZE);
  const ongoingTotalPages = ongoingItems.length === 0 ? 0 : Math.ceil(ongoingItems.length / PAGE_SIZE);

  const pCompleted =
    completedItems.length === 0 ? 1 : Math.min(Math.max(1, pageCompleted), completedTotalPages);
  const pOngoing =
    ongoingItems.length === 0 ? 1 : Math.min(Math.max(1, pageOngoing), ongoingTotalPages);

  const completedPageSlice = useMemo(
    () => completedItems.slice((pCompleted - 1) * PAGE_SIZE, pCompleted * PAGE_SIZE),
    [completedItems, pCompleted],
  );
  const ongoingPageSlice = useMemo(
    () => ongoingItems.slice((pOngoing - 1) * PAGE_SIZE, pOngoing * PAGE_SIZE),
    [ongoingItems, pOngoing],
  );

  useEffect(() => {
    if (completedTotalPages > 0 && pageCompleted > completedTotalPages) setPageCompleted(completedTotalPages);
  }, [pageCompleted, completedTotalPages]);

  useEffect(() => {
    if (ongoingTotalPages > 0 && pageOngoing > ongoingTotalPages) setPageOngoing(ongoingTotalPages);
  }, [pageOngoing, ongoingTotalPages]);

  /** 按「面试完成日」汇总当日已完成场次数（仅 completed=true） */
  const heatmapModel = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of items) {
      if (c.completed !== true) continue;
      const raw = c.completedAt?.trim()
        ? new Date(String(c.completedAt))
        : new Date(c.updatedAt);
      if (Number.isNaN(raw.getTime())) continue;
      const key = toLocalYmd(startOfLocalDay(raw));
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    let maxCount = 0;
    counts.forEach((v) => {
      if (v > maxCount) maxCount = v;
    });

    const today = startOfLocalDay(new Date());
    const monThis = mondayOfWeekContaining(today);
    const anchor = addDays(monThis, -(HEATMAP_WEEKS - 1) * 7);

    const columns: { ymd: string; count: number; isFuture: boolean }[][] = [];
    for (let w = 0; w < HEATMAP_WEEKS; w++) {
      const weekStart = addDays(anchor, w * 7);
      const col: { ymd: string; count: number; isFuture: boolean }[] = [];
      for (let r = 0; r < 7; r++) {
        const cellDate = startOfLocalDay(addDays(weekStart, r));
        const isFuture = cellDate > today;
        const ymd = toLocalYmd(cellDate);
        const count = isFuture ? 0 : counts.get(ymd) ?? 0;
        col.push({ ymd, count, isFuture });
      }
      columns.push(col);
    }
    return { columns, maxCount, todayYmd: toLocalYmd(today) };
  }, [items]);

  useEffect(() => {
    if (!loading && heatContentW > 0) {
      const id = requestAnimationFrame(() => {
        heatScrollRef.current?.scrollToEnd({ animated: false });
      });
      return () => cancelAnimationFrame(id);
    }
  }, [loading, heatContentW, items.length]);

  const onHeatScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    setHeatScrollX(e.nativeEvent.contentOffset.x);
  }, []);

  const scrubMetrics = useMemo(() => {
    const maxScroll = Math.max(0, heatContentW - heatLayoutW);
    const thumbW =
      scrubTrackW > 0 && heatContentW > 0 && heatLayoutW > 0
        ? Math.max(28, Math.min(scrubTrackW, (heatLayoutW / heatContentW) * scrubTrackW))
        : 28;
    const maxThumbLeft = Math.max(0, scrubTrackW - thumbW);
    const thumbLeft = maxScroll > 0 && maxThumbLeft > 0 ? (heatScrollX / maxScroll) * maxThumbLeft : 0;
    return { thumbW, thumbLeft, maxScroll };
  }, [heatContentW, heatLayoutW, heatScrollX, scrubTrackW]);

  const onScrubTrackLayout = useCallback((e: LayoutChangeEvent) => {
    setScrubTrackW(e.nativeEvent.layout.width);
  }, []);

  const cardChrome = useMemo(
    () => [styles.cardSurface, styles.cardShadow, { borderColor: palette.cardBorder, backgroundColor: CARD_CREAM }],
    [palette.cardBorder],
  );

  const openCompleted = useCallback(() => {
    setListTab('completed');
    setPageCompleted(1);
  }, []);

  const openOngoing = useCallback(() => {
    setListTab('ongoing');
    setPageOngoing(1);
  }, []);

  const goInterview = (c: ServerConversation, opts?: { completed?: boolean }) => {
    router.push({
      pathname: '/interview',
      params: {
        conversationId: c.id,
        roleId: c.roleId,
        ...(opts?.completed ? { historyComplete: '1' } : {}),
      },
    });
  };

  const goReport = (c: ServerConversation) => {
    router.push({
      pathname: '/report',
      params: { conversationId: c.id, roleId: c.roleId },
    });
  };

  const renderHistoryCard = (c: ServerConversation, completed: boolean) => {
    const metaLeft = `${formatHistoryWhen(c.updatedAt)}，${roundLabel(c, completed)}`;
    const scoreText = scoreDisplay(c);

    return (
      <View
        key={c.id}
        style={[
          styles.historyCard,
          {
            borderColor: palette.cardBorder,
            backgroundColor: CREAM_BG,
          },
        ]}>
        <Pressable
          onPress={() => goInterview(c, completed ? { completed: true } : undefined)}
          style={({ pressed }) => [{ opacity: pressed ? 0.92 : 1 }]}>
          <ThemedText type="defaultSemiBold" style={styles.historyJob}>
            {jobTitle(c)}
          </ThemedText>

          <View style={styles.historyMetaRow}>
            <ThemedText style={[styles.historyMetaLeft, { color: palette.icon }]} numberOfLines={2}>
              {metaLeft}
            </ThemedText>
            <ThemedText style={[styles.historyScore, { color: palette.tint }]}>{scoreText}</ThemedText>
          </View>

          <View style={styles.historyWeakBlock}>
            <ThemedText style={[styles.historyWeakLabel, { color: palette.icon }]}>薄弱项</ThemedText>
            <ThemedText style={[styles.historyWeakText, { color: palette.text }]} numberOfLines={3}>
              {weaknessDisplay(c, completed)}
            </ThemedText>
          </View>
        </Pressable>

        <Pressable
          onPress={() => (completed ? goReport(c) : goInterview(c))}
          style={({ pressed }) => [
            styles.historyCta,
            {
              borderTopColor: palette.cardBorder,
              opacity: pressed ? 0.85 : 1,
            },
          ]}>
          <ThemedText style={[styles.historyCtaText, { color: palette.tint }]}>
            {completed ? '单场报告' : '继续面试'}
          </ThemedText>
        </Pressable>
      </View>
    );
  };

  const renderPagination = (
    page: number,
    totalPages: number,
    setPage: React.Dispatch<React.SetStateAction<number>>,
    count: number,
  ) => (
    <View style={styles.pagination}>
      <Pressable
        onPress={() => setPage((p) => Math.max(1, p - 1))}
        disabled={totalPages === 0 || page <= 1}
        style={({ pressed }) => [
          styles.pageBtn,
          {
            borderColor: palette.cardBorder,
            opacity: totalPages === 0 || page <= 1 ? 0.4 : pressed ? 0.8 : 1,
          },
        ]}>
        <ThemedText style={{ fontWeight: '700', color: palette.text }}>上一页</ThemedText>
      </Pressable>
      <ThemedText style={{ color: palette.icon, fontWeight: '600' }}>
        {totalPages === 0 ? '暂无分页' : `第 ${page} / ${totalPages} 页`}
      </ThemedText>
      <Pressable
        onPress={() => setPage((p) => Math.min(totalPages, p + 1))}
        disabled={totalPages === 0 || page >= totalPages}
        style={({ pressed }) => [
          styles.pageBtn,
          {
            borderColor: palette.cardBorder,
            opacity: totalPages === 0 || page >= totalPages ? 0.4 : pressed ? 0.8 : 1,
          },
        ]}>
        <ThemedText style={{ fontWeight: '700', color: palette.text }}>下一页</ThemedText>
      </Pressable>
    </View>
  );

  return (
    <ThemedView style={[styles.container, { backgroundColor: CREAM_BG }]}>
      <SafeAreaView style={[styles.container, { backgroundColor: CREAM_BG }]} edges={['top']}>
        <AppHeader title="历史面试记录" onPressMenu={() => router.back()} />

        <WebShell>
          <ScrollView
            contentContainerStyle={[styles.body, { backgroundColor: CREAM_BG }]}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={palette.tint} />}>
            <PageFrame gap={20}>
          {loading ? (
            <View style={styles.center}>
              <ActivityIndicator size="large" color={palette.tint} />
              <ThemedText style={{ color: palette.icon, marginTop: 12 }}>加载中…</ThemedText>
            </View>
          ) : null}

          {error ? (
            <Card style={[styles.card, ...cardChrome]}>
              <CardBody>
                <ThemedText style={{ color: palette.danger }}>{error}</ThemedText>
                <ThemedText style={{ color: palette.icon, marginTop: 8 }}>
                  请确认已配置 EXPO_PUBLIC_API_BASE_URL，且本机 agent_setting 已启动；当前用户：{userId}
                </ThemedText>
                <View style={{ marginTop: 12 }}>
                  <AppButton title="重试" onPress={() => { setLoading(true); load(); }} />
                </View>
              </CardBody>
            </Card>
          ) : null}

          {!loading && !error && items.length === 0 ? (
            <Card style={[styles.card, ...cardChrome]}>
              <CardBody>
                <ThemedText style={{ color: palette.icon }}>暂无模拟面试记录。去岗位页开始一场面试后，会话会保存在服务器。</ThemedText>
                {__DEV__ ? (
                  <ThemedText style={{ color: palette.icon, marginTop: 10, fontSize: 12, lineHeight: 18 }}>
                    热力图演示：在 interview_agent 目录运行 npm run seed:heatmap（会为每场已完成会话写入模拟对话，点进记录可看到气泡内容）。语法检查：npm run
                    check:seed-heatmap。当前用户：{userId}；须与种子一致（默认 UserA）。未登录为 guest 时 Bash：SEED_USER_ID=guest npm run
                    seed:heatmap；PowerShell：{`$env:SEED_USER_ID='guest'; npm run seed:heatmap`}。
                  </ThemedText>
                ) : null}
                <View style={{ marginTop: 12 }}>
                  <AppButton title="选择岗位" onPress={() => router.push('/roles')} />
                </View>
              </CardBody>
            </Card>
          ) : null}

          {!loading && !error && items.length > 0 ? (
            <Card style={[styles.card, ...cardChrome]}>
              <CardHeader>
                <ThemedText type="defaultSemiBold">面试活跃度</ThemedText>
                <View style={{ gap: 4 }}>
                  <ThemedText style={{ color: palette.icon, fontSize: 12, lineHeight: 18 }}>
                    数字为当日已完成场数；蓝色越深表示相对越活跃
                  </ThemedText>
                 
                </View>
              </CardHeader>
              <CardBody>
                <View style={styles.heatWrap}>
                  <View style={styles.heatRow}>
                    <View style={[styles.heatRowLabels, { width: HEAT_ROW_LABEL_W }]}>
                      {WEEKDAY_LABELS.map((label) => (
                        <View key={label} style={[styles.heatRowLabelCell, { height: HEAT_CELL }]}>
                          <ThemedText style={styles.heatRowLabelText} numberOfLines={1}>
                            {label}
                          </ThemedText>
                        </View>
                      ))}
                    </View>
                    <ScrollView
                      ref={heatScrollRef}
                      horizontal
                      nestedScrollEnabled
                      showsHorizontalScrollIndicator
                      scrollEventThrottle={16}
                      onScroll={onHeatScroll}
                      onLayout={(e) => setHeatLayoutW(e.nativeEvent.layout.width)}
                      onContentSizeChange={(w) => setHeatContentW(w)}
                      style={styles.heatScrollView}
                      contentContainerStyle={styles.heatScrollContent}>
                      {heatmapModel.columns.map((col, wi) => (
                        <View key={wi} style={styles.heatCol}>
                          {col.map((cell, ri) => (
                            <Pressable
                              key={`${wi}-${ri}`}
                              onPress={() => {
                                if (cell.isFuture) return;
                                Alert.alert(
                                  cell.ymd,
                                  cell.count > 0
                                    ? `当日完成面试：${cell.count} 场`
                                    : '当日无已完成面试',
                                );
                              }}
                              style={({ pressed }) => [
                                styles.heatCell,
                                {
                                  backgroundColor: cell.isFuture
                                    ? HEAT_EMPTY
                                    : heatBgForCount(cell.count, heatmapModel.maxCount),
                                },
                                cell.ymd === heatmapModel.todayYmd && styles.heatCellToday,
                                { opacity: cell.isFuture ? 0.25 : pressed ? 0.88 : 1 },
                              ]}>
                              {!cell.isFuture && cell.count > 0 ? (
                                <ThemedText
                                  style={[
                                    styles.heatCellNum,
                                    { color: heatNumColorForCount(cell.count, heatmapModel.maxCount) },
                                  ]}
                                  numberOfLines={1}>
                                  {cell.count > 99 ? '99+' : String(cell.count)}
                                </ThemedText>
                              ) : null}
                            </Pressable>
                          ))}
                        </View>
                      ))}
                    </ScrollView>
                  </View>

                  {scrubMetrics.maxScroll > 0 ? (
                    <View style={styles.scrubOuter}>
                      <View style={[styles.scrubTrack, { backgroundColor: '#E8DFD6' }]} onLayout={onScrubTrackLayout}>
                        <View
                          style={[
                            styles.scrubThumb,
                            {
                              width: scrubMetrics.thumbW,
                              left: scrubMetrics.thumbLeft,
                              backgroundColor: HEAT_ACCENT,
                            },
                          ]}
                        />
                      </View>
                    </View>
                  ) : null}
                </View>
              </CardBody>
            </Card>
          ) : null}

          {!loading && !error && items.length > 0 ? (
            <View style={styles.filterRow}>
              <Pressable
                onPress={openCompleted}
                style={({ pressed }) => [
                  styles.filterTile,
                  ...cardChrome,
                  listTab === 'completed' && { borderColor: palette.tint, backgroundColor: 'rgba(110,176,248,0.12)' },
                  { opacity: pressed ? 0.92 : 1 },
                ]}>
                <ThemedText type="defaultSemiBold" style={{ fontSize: 15 }}>
                  已完成面试
                </ThemedText>
                <ThemedText style={{ color: palette.icon, marginTop: 6, fontSize: 22, fontWeight: '800' }}>
                  {completedItems.length} 场
                </ThemedText>
              </Pressable>
              <Pressable
                onPress={openOngoing}
                style={({ pressed }) => [
                  styles.filterTile,
                  ...cardChrome,
                  listTab === 'ongoing' && { borderColor: palette.tint, backgroundColor: 'rgba(110,176,248,0.12)' },
                  { opacity: pressed ? 0.92 : 1 },
                ]}>
                <ThemedText type="defaultSemiBold" style={{ fontSize: 15 }}>
                  未完成面试
                </ThemedText>
                <ThemedText style={{ color: palette.icon, marginTop: 6, fontSize: 22, fontWeight: '800' }}>
                  {ongoingItems.length} 场
                </ThemedText>
              </Pressable>
            </View>
          ) : null}

          {!loading && !error && items.length > 0 && listTab === 'completed' ? (
            <Card style={[styles.card, ...cardChrome]}>
              <CardHeader>
                <ThemedText type="defaultSemiBold">已完成面试</ThemedText>
                <ThemedText style={{ color: palette.icon }}>共 {completedItems.length} 场，每页 {PAGE_SIZE} 条</ThemedText>
              </CardHeader>
              <CardBody style={{ gap: 10 }}>
                {completedItems.length === 0 ? (
                  <ThemedText style={{ color: palette.icon }}>暂无已完成记录</ThemedText>
                ) : (
                  completedPageSlice.map((c) => renderHistoryCard(c, true))
                )}
                {renderPagination(pCompleted, completedTotalPages, setPageCompleted, completedItems.length)}
              </CardBody>
            </Card>
          ) : null}

          {!loading && !error && items.length > 0 && listTab === 'ongoing' ? (
            <Card style={[styles.card, ...cardChrome]}>
              <CardHeader>
                <ThemedText type="defaultSemiBold">未完成面试</ThemedText>
                <ThemedText style={{ color: palette.icon }}>共 {ongoingItems.length} 场，每页 {PAGE_SIZE} 条 · 可点击继续对话</ThemedText>
              </CardHeader>
              <CardBody style={{ gap: 10 }}>
                {ongoingItems.length === 0 ? (
                  <ThemedText style={{ color: palette.icon }}>暂无进行中记录</ThemedText>
                ) : (
                  ongoingPageSlice.map((c) => renderHistoryCard(c, false))
                )}
                {renderPagination(pOngoing, ongoingTotalPages, setPageOngoing, ongoingItems.length)}
              </CardBody>
            </Card>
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
  cardSurface: { borderWidth: 1 },
  cardShadow: {
    shadowColor: '#1e293b',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.14,
    shadowRadius: 18,
    elevation: 10,
  },
  card: { borderRadius: UI.radiusLg },
  filterRow: { flexDirection: 'row', gap: 10 },
  filterTile: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 16,
    paddingHorizontal: 12,
    borderRadius: UI.radiusLg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pagination: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
    paddingTop: 12,
    gap: 8,
  },
  pageBtn: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: UI.radius,
    borderWidth: 1,
    backgroundColor: CREAM_BG,
  },
  heatWrap: { marginTop: 4, gap: 10 },
  heatRow: { flexDirection: 'row', alignItems: 'flex-start' },
  heatRowLabels: {
    paddingTop: 0,
    marginRight: 6,
    gap: HEAT_GAP,
    flexShrink: 0,
    alignSelf: 'stretch',
  },
  heatRowLabelCell: {
    justifyContent: 'center',
    alignItems: 'center',
    width: '100%',
  },
  heatRowLabelText: { fontSize: 9, lineHeight: 11, color: '#78716c', fontWeight: '600' },
  heatScrollView: { flex: 1, minWidth: 0 },
  heatScrollContent: {
    flexDirection: 'row',
    gap: HEAT_GAP,
    paddingRight: 6,
    paddingVertical: 2,
  },
  heatCol: { gap: HEAT_GAP },
  heatCell: {
    width: HEAT_CELL,
    height: HEAT_CELL,
    borderRadius: 3,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  heatCellNum: {
    fontSize: 10,
    lineHeight: 12,
    fontWeight: '800',
    color: '#fff',
    textAlign: 'center',
  },
  heatCellToday: {
    borderWidth: 1.5,
    borderColor: '#0c4a6e',
  },
  scrubOuter: { gap: 6, marginTop: 4 },
  scrubTrack: {
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
    position: 'relative' as const,
  },
  scrubThumb: {
    position: 'absolute',
    top: 0,
    height: 8,
    borderRadius: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: UI.radius,
    borderWidth: 1,
  },
  historyCard: {
    borderRadius: UI.radiusLg,
    borderWidth: 1,
    overflow: 'hidden',
  },
  historyJob: { fontSize: 17, paddingHorizontal: 14, paddingTop: 14, paddingBottom: 8 },
  historyMetaRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 14,
    paddingBottom: 10,
  },
  historyMetaLeft: { flex: 1, fontSize: 14, lineHeight: 20 },
  historyScore: { fontSize: 22, fontWeight: '800', minWidth: 36, textAlign: 'right', lineHeight: 26 },
  historyWeakBlock: { paddingHorizontal: 14, paddingBottom: 12, gap: 4 },
  historyWeakLabel: { fontSize: 12, fontWeight: '600' },
  historyWeakText: { fontSize: 14, lineHeight: 20 },
  historyCta: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  historyCtaText: { fontSize: 16, fontWeight: '700' },
});
