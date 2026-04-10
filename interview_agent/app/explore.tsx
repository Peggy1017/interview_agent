import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app/app-header';
import { PageFrame } from '@/components/app/page-frame';
import { WebShell } from '@/components/app/web-shell';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { AppButton } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Colors, UI } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { KNOWLEDGE_BASE } from '@/lib/content/knowledge-base';
import { QUESTION_BANK } from '@/lib/content/question-bank';
import { useRouter } from 'expo-router';

export default function ExploreScreen() {
  const router = useRouter();
  const scheme = useColorScheme();
  const palette = Colors[scheme ?? 'light'];

  const kb = useMemo(() => KNOWLEDGE_BASE.slice(0, 4), []);
  const qs = useMemo(() => QUESTION_BANK.slice(0, 4), []);

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.container} edges={['top']}>
        <AppHeader title="题库与知识库" onPressMenu={() => router.back()} />

        <WebShell>
          <ScrollView contentContainerStyle={styles.body}>
            <PageFrame gap={20}>
          <Card style={styles.card}>
            <CardHeader>
              <ThemedText type="defaultSemiBold">知识库（RAG 基础）</ThemedText>
              <ThemedText style={{ color: palette.icon }}>核心技术栈 · 常见考点 · 优秀回答框架</ThemedText>
            </CardHeader>
            <CardBody>
              {kb.map((c) => (
                <View key={c.id} style={styles.item}>
                  <ThemedText type="defaultSemiBold">{c.title}</ThemedText>
                  <ThemedText style={{ color: palette.icon }}>{c.content}</ThemedText>
                </View>
              ))}
              <AppButton title="去个性化提升" variant="secondary" onPress={() => router.push('/learn')} />
            </CardBody>
          </Card>

          <Card style={styles.card}>
            <CardHeader>
              <ThemedText type="defaultSemiBold">岗位化题库</ThemedText>
              <ThemedText style={{ color: palette.icon }}>技术题 / 项目深挖 / 场景题 / 行为题</ThemedText>
            </CardHeader>
            <CardBody>
              {qs.map((q) => (
                <View key={q.id} style={styles.item}>
                  <ThemedText type="defaultSemiBold">
                    {q.title} · {q.type}
                  </ThemedText>
                  <ThemedText style={{ color: palette.icon }}>{q.question}</ThemedText>
                </View>
              ))}
              <AppButton title="去开始一次面试" onPress={() => router.push('/roles')} />
            </CardBody>
          </Card>
          </PageFrame>
          </ScrollView>
        </WebShell>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  body: { padding: 16, gap: 12, paddingBottom: 24 },
  card: { borderRadius: UI.radius },
  item: { gap: 6, paddingVertical: 8 },
});

