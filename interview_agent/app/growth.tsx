import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app/app-header';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Colors, UI } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useRouter } from 'expo-router';

type Point = { date: string; overall: number };

export default function GrowthScreen() {
  const router = useRouter();
  const scheme = useColorScheme();
  const palette = Colors[scheme ?? 'light'];

  const points: Point[] = useMemo(
    () => [
      { date: '03-01', overall: 62 },
      { date: '03-05', overall: 66 },
      { date: '03-09', overall: 70 },
      { date: '03-13', overall: 74 },
      { date: '03-17', overall: 78 },
    ],
    []
  );

  const max = Math.max(...points.map((p) => p.overall));

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.container} edges={['top']}>
        <AppHeader title="能力成长曲线" onPressMenu={() => router.back()} />
        <ScrollView contentContainerStyle={styles.body}>
          <Card style={styles.card}>
            <CardHeader>
              <ThemedText type="defaultSemiBold">趋势（演示）</ThemedText>
              <ThemedText style={{ color: palette.icon }}>近 5 次综合得分走势</ThemedText>
            </CardHeader>
            <CardBody>
              <View style={styles.chart}>
                {points.map((p) => (
                  <View key={p.date} style={styles.col}>
                    <View style={[styles.barBg, { backgroundColor: 'rgba(0,0,0,0.08)' }]}>
                      <View style={[styles.barFill, { height: `${(p.overall / max) * 100}%`, backgroundColor: palette.tint }]} />
                    </View>
                    <ThemedText style={{ color: palette.icon, fontSize: 12 }}>{p.date}</ThemedText>
                  </View>
                ))}
              </View>
            </CardBody>
          </Card>

          <Card style={styles.card}>
            <CardHeader>
              <ThemedText type="defaultSemiBold">薄弱项（示例）</ThemedText>
              <ThemedText style={{ color: palette.icon }}>基于历史报告聚合</ThemedText>
            </CardHeader>
            <CardBody>
              <ThemedText style={{ color: palette.icon }}>
                - 项目深挖：指标与取舍表达不足{'\n'}
                - 场景题：方案对比与风险识别不够系统{'\n'}
                - 表达：语速偏快，结论先行不稳定
              </ThemedText>
            </CardBody>
          </Card>
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  body: { padding: 16, gap: 12, paddingBottom: 24 },
  card: { borderRadius: UI.radius },
  chart: { flexDirection: 'row', gap: 10, alignItems: 'flex-end' },
  col: { width: 46, alignItems: 'center', gap: 6 },
  barBg: { width: 18, height: 140, borderRadius: 999, overflow: 'hidden', justifyContent: 'flex-end' },
  barFill: { width: 18, borderRadius: 999 },
});

