import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app/app-header';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Colors, UI } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { ROLES } from '@/lib/content/roles';
import { useRouter } from 'expo-router';

type ScoreRow = { label: string; score: number; hint: string };

export default function ReportScreen() {
  const router = useRouter();
  const colorScheme = useColorScheme();
  const palette = Colors[colorScheme ?? 'light'];

  // Demo report: front-end only; later we can feed in real transcript + LLM analysis.
  const role = ROLES[0];
  const scores: ScoreRow[] = useMemo(
    () => [
      { label: '技术正确性', score: 78, hint: '概念整体正确，但需要更多边界与例子' },
      { label: '知识深度', score: 72, hint: '能说明“是什么”，但“为什么/取舍”略少' },
      { label: '逻辑与结构', score: 80, hint: '表达结构清晰，建议用 STAR/指标化更稳定' },
      { label: '岗位匹配度', score: 76, hint: '与核心栈相关性较高，建议补充关键项目细节' },
      { label: '表达表现', score: 70, hint: '语速略快，建议“结论先行+分点”' },
    ],
    []
  );

  const overall = Math.round(scores.reduce((a, b) => a + b.score, 0) / scores.length);

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.container} edges={['top']}>
        <AppHeader title="多维度评分报告" onPressMenu={() => router.back()} />

        <ScrollView contentContainerStyle={styles.body}>
          <Card style={styles.card}>
            <CardHeader>
              <ThemedText type="defaultSemiBold">岗位</ThemedText>
              <ThemedText style={{ color: palette.icon }}>{role.name}</ThemedText>
            </CardHeader>
          </Card>

          <Card style={styles.card}>
            <CardHeader>
              <ThemedText type="defaultSemiBold">综合得分</ThemedText>
            </CardHeader>
            <CardBody>
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
                <ThemedText style={{ fontSize: 44, fontWeight: '900' }}>{overall}</ThemedText>
                <ThemedText style={{ color: palette.icon, marginBottom: 10 }}>/ 100</ThemedText>
              </View>
              <ThemedText style={{ color: palette.icon }}>建议：优先补齐“项目深挖细节”和“系统性表达”。</ThemedText>
            </CardBody>
          </Card>

          <Card style={styles.card}>
            <CardHeader>
              <ThemedText type="defaultSemiBold">多维度分析</ThemedText>
              <ThemedText style={{ color: palette.icon }}>技术 + 表达 + 逻辑 + 匹配度</ThemedText>
            </CardHeader>
            <CardBody>
              <View style={{ gap: 10 }}>
                {scores.map((s) => (
                  <View key={s.label} style={{ gap: 6 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                      <ThemedText>{s.label}</ThemedText>
                      <ThemedText style={{ color: palette.icon }}>{s.score}</ThemedText>
                    </View>
                    <View style={[styles.barBg, { backgroundColor: 'rgba(0,0,0,0.08)' }]}>
                      <View style={[styles.barFill, { width: `${s.score}%`, backgroundColor: palette.tint }]} />
                    </View>
                    <ThemedText style={{ color: palette.icon }}>{s.hint}</ThemedText>
                  </View>
                ))}
              </View>
            </CardBody>
          </Card>

          <Card style={styles.card}>
            <CardHeader>
              <ThemedText type="defaultSemiBold">改进建议（示例）</ThemedText>
              <ThemedText style={{ color: palette.icon }}>可生成个性化练习计划</ThemedText>
            </CardHeader>
            <CardBody>
              <ThemedText style={{ color: palette.icon }}>
                - 训练“结论先行”：每个问题先用 1 句话给结论，再分 3 点展开{'\n'}
                - 项目复盘模板：背景/指标/你做了什么/难点与取舍/结果{'\n'}
                - 每天 20 分钟：选 1 道题→录音→复盘→二次回答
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
  body: { padding: 16, gap: 12, paddingBottom: 28 },
  card: { borderRadius: UI.radius },
  barBg: { height: 10, borderRadius: 999, overflow: 'hidden' },
  barFill: { height: 10, borderRadius: 999 },
});

