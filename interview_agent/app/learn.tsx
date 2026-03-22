import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app/app-header';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { AppButton } from '@/components/ui/button';
import { Colors, UI } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { KNOWLEDGE_BASE } from '@/lib/content/knowledge-base';
import { QUESTION_BANK } from '@/lib/content/question-bank';
import { useRouter } from 'expo-router';

export default function LearnScreen() {
  const router = useRouter();
  const scheme = useColorScheme();
  const palette = Colors[scheme ?? 'light'];

  const weakTags = useMemo(() => ['项目深挖', '系统设计', '表达结构'], []);
  const recKb = useMemo(() => KNOWLEDGE_BASE.slice(0, 3), []);
  const recQ = useMemo(() => QUESTION_BANK.slice(0, 3), []);

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.container} edges={['top']}>
        <AppHeader title="个性化提升" onPressMenu={() => router.back()} />
        <ScrollView contentContainerStyle={styles.body}>
          <Card style={styles.card}>
            <CardHeader>
              <ThemedText type="defaultSemiBold">你的薄弱点（示例）</ThemedText>
              <ThemedText style={{ color: palette.icon }}>来自报告的聚合分析</ThemedText>
            </CardHeader>
            <CardBody>
              <ThemedText style={{ color: palette.icon }}>{weakTags.map((t) => `- ${t}`).join('\n')}</ThemedText>
            </CardBody>
          </Card>

          <Card style={styles.card}>
            <CardHeader>
              <ThemedText type="defaultSemiBold">推荐练习题</ThemedText>
              <ThemedText style={{ color: palette.icon }}>题库差异化（按岗位/能力点）</ThemedText>
            </CardHeader>
            <CardBody>
              {recQ.map((q) => (
                <View key={q.id} style={styles.listItem}>
                  <ThemedText type="defaultSemiBold">{q.title}</ThemedText>
                  <ThemedText style={{ color: palette.icon }}>{q.question}</ThemedText>
                </View>
              ))}
              <AppButton title="去开始一次针对练习" onPress={() => router.push('/roles')} />
            </CardBody>
          </Card>

          <Card style={styles.card}>
            <CardHeader>
              <ThemedText type="defaultSemiBold">推荐学习资料（知识库）</ThemedText>
              <ThemedText style={{ color: palette.icon }}>RAG 检索基础</ThemedText>
            </CardHeader>
            <CardBody>
              {recKb.map((c) => (
                <View key={c.id} style={styles.listItem}>
                  <ThemedText type="defaultSemiBold">{c.title}</ThemedText>
                  <ThemedText style={{ color: palette.icon }}>{c.content}</ThemedText>
                </View>
              ))}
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
  listItem: { gap: 6, paddingVertical: 8 },
});

