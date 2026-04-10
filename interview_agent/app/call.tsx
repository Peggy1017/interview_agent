import React from 'react';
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
import { useRouter } from 'expo-router';

export default function CallScreen() {
  const router = useRouter();
  const colorScheme = useColorScheme();
  const palette = Colors[colorScheme ?? 'light'];

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.container} edges={['top']}>
        <AppHeader title="实时对话" onPressMenu={() => router.back()} />

        <WebShell>
          <ScrollView contentContainerStyle={styles.body}>
            <PageFrame gap={20}>
            <Card style={styles.card}>
              <CardHeader>
                <ThemedText type="defaultSemiBold">实时对话（占位）</ThemedText>
                <ThemedText style={{ color: palette.icon }}>用于接入实时语音流 / WebRTC / 低延迟对话</ThemedText>
              </CardHeader>
              <CardBody>
                <ThemedText style={{ color: palette.icon }}>
                  这里后续可实现：{'\n'}
                  - 与 AI 面试官实时语音双向对话{'\n'}
                  - 语速/停顿/情绪等表达特征实时分析{'\n'}
                  - 关键点提示与追问节奏控制
                </ThemedText>
                <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
                  <AppButton title="返回面试房间" onPress={() => router.back()} />
                  <AppButton title="查看能力总评（演示）" variant="secondary" onPress={() => router.push('/growth')} />
                </View>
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
});

