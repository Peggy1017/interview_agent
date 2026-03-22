import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app/app-header';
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

function roleLabel(roleId: string): string {
  return ROLES.find((x) => x.id === roleId)?.name ?? roleId;
}

function formatDate(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export default function HistoryScreen() {
  const router = useRouter();
  const colorScheme = useColorScheme();
  const palette = Colors[colorScheme ?? 'light'];

  const [userId, setUserId] = useState<string>('guest');
  const [items, setItems] = useState<ServerConversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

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

  const chartPoints = useMemo(() => {
    const last5 = items.slice(0, 5).reverse();
    const max = Math.max(...last5.map((c) => c.messageCount ?? 0), 1);
    return last5.map((c) => ({
      id: c.id,
      label: formatDate(c.updatedAt),
      short: new Date(c.updatedAt).toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' }),
      heightPct: Math.min(100, Math.round(((c.messageCount ?? 0) / max) * 100)),
    }));
  }, [items]);

  const maxTurns = useMemo(() => Math.max(...items.map((c) => c.messageCount ?? 0), 0), [items]);
  const minTurns = useMemo(() => {
    const nums = items.map((c) => c.messageCount ?? 0).filter((n) => n > 0);
    return nums.length ? Math.min(...nums) : 0;
  }, [items]);

  const completedItems = useMemo(() => items.filter((c) => c.completed === true), [items]);
  const ongoingItems = useMemo(() => items.filter((c) => c.completed !== true), [items]);

  const renderConversationRow = (c: ServerConversation) => (
    <Pressable
      key={c.id}
      onPress={() =>
        router.push({
          pathname: '/interview',
          params: { conversationId: c.id, roleId: c.roleId },
        })
      }
      style={({ pressed }) => [
        styles.row,
        {
          borderColor: palette.cardBorder,
          backgroundColor: palette.card,
          opacity: pressed ? 0.85 : 1,
        },
      ]}>
      <View style={{ flex: 1, gap: 4 }}>
        <ThemedText type="defaultSemiBold">{roleLabel(c.roleId)}</ThemedText>
        <ThemedText style={{ color: palette.icon, fontSize: 13 }}>
          {formatDate(c.updatedAt)} · {c.messageCount ?? 0} 条消息 · AI: {c.aiId}
          {c.completed && c.completedAt ? ` · 完成于 ${formatDate(c.completedAt)}` : ''}
        </ThemedText>
      </View>
      <ThemedText style={{ color: palette.tint, fontWeight: '800' }}>›</ThemedText>
    </Pressable>
  );

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.container} edges={['top']}>
        <AppHeader title="历史面试记录" onPressMenu={() => router.back()} />

        <ScrollView
          contentContainerStyle={styles.body}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={palette.tint} />}>
          {loading ? (
            <View style={styles.center}>
              <ActivityIndicator size="large" color={palette.tint} />
              <ThemedText style={{ color: palette.icon, marginTop: 12 }}>加载中…</ThemedText>
            </View>
          ) : null}

          {error ? (
            <Card style={styles.card}>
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
            <Card style={styles.card}>
              <CardBody>
                <ThemedText style={{ color: palette.icon }}>暂无模拟面试记录。去岗位页开始一场面试后，会话会保存在服务器。</ThemedText>
                <View style={{ marginTop: 12 }}>
                  <AppButton title="选择岗位" onPress={() => router.push('/roles')} />
                </View>
              </CardBody>
            </Card>
          ) : null}

          {!loading && !error && items.length > 0 ? (
            <Card style={styles.card}>
              <CardHeader>
                <ThemedText type="defaultSemiBold">活跃度（近 {chartPoints.length} 场 · 消息条数）</ThemedText>
                <ThemedText style={{ color: palette.icon }}>
                  最多 {maxTurns} 条 / 场，较少 {minTurns} 条 / 场（仅统计已入库消息）
                </ThemedText>
              </CardHeader>
              <CardBody>
                <View style={styles.chart}>
                  {chartPoints.map((p) => (
                    <View key={p.id} style={styles.chartCol}>
                      <View style={[styles.chartBarBg, { backgroundColor: 'rgba(0,0,0,0.08)' }]}>
                        <View style={[styles.chartBarFill, { height: `${p.heightPct}%`, backgroundColor: palette.tint }]} />
                      </View>
                      <ThemedText style={{ color: palette.icon, fontSize: 11 }} numberOfLines={1}>
                        {p.short}
                      </ThemedText>
                    </View>
                  ))}
                </View>
              </CardBody>
            </Card>
          ) : null}

          {!loading && !error && items.length > 0 ? (
            <Card style={styles.card}>
              <CardHeader>
                <ThemedText type="defaultSemiBold">已完成面试</ThemedText>
                <ThemedText style={{ color: palette.icon }}>
                  已进入收尾轮并由服务端标记完成（约 10 轮技术问答后）
                </ThemedText>
              </CardHeader>
              <CardBody style={{ gap: 10 }}>
                {completedItems.length === 0 ? (
                  <ThemedText style={{ color: palette.icon }}>暂无已完成记录</ThemedText>
                ) : (
                  completedItems.map(renderConversationRow)
                )}
              </CardBody>
            </Card>
          ) : null}

          {!loading && !error && items.length > 0 ? (
            <Card style={styles.card}>
              <CardHeader>
                <ThemedText type="defaultSemiBold">未完成面试</ThemedText>
                <ThemedText style={{ color: palette.icon }}>可点击继续上一场对话</ThemedText>
              </CardHeader>
              <CardBody style={{ gap: 10 }}>
                {ongoingItems.length === 0 ? (
                  <ThemedText style={{ color: palette.icon }}>暂无进行中记录</ThemedText>
                ) : (
                  ongoingItems.map(renderConversationRow)
                )}
              </CardBody>
            </Card>
          ) : null}

          {!loading && !error ? (
            <Card style={styles.card}>
              <CardHeader>
                <ThemedText type="defaultSemiBold">更多</ThemedText>
              </CardHeader>
              <CardBody>
                <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
                  <AppButton title="查看报告" onPress={() => router.push('/report')} />
                  <AppButton title="成长曲线" variant="secondary" onPress={() => router.push('/growth')} />
                </View>
              </CardBody>
            </Card>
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
  card: { borderRadius: UI.radius },
  chart: { flexDirection: 'row', gap: 10, marginTop: 12, alignItems: 'flex-end' },
  chartCol: { flex: 1, minWidth: 40, alignItems: 'center', gap: 6 },
  chartBarBg: { width: 18, height: 120, borderRadius: 999, overflow: 'hidden', justifyContent: 'flex-end' },
  chartBarFill: { width: 18, borderRadius: 999 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: UI.radius,
    borderWidth: 1,
  },
});
