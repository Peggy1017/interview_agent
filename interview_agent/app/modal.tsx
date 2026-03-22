import React from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app/app-header';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { AppButton } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { UI } from '@/constants/theme';
import { useRouter } from 'expo-router';

export default function ModalScreen() {
  const router = useRouter();
  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.container} edges={['top']}>
        <AppHeader title="弹窗页（演示）" onPressMenu={() => router.back()} />
        <View style={styles.body}>
          <Card style={styles.card}>
            <CardHeader>
              <ThemedText type="defaultSemiBold">关于 / 帮助（占位）</ThemedText>
              <ThemedText style={{ opacity: 0.7 }}>
                这里可以放：产品介绍、使用指南、隐私声明、版本信息等。
              </ThemedText>
            </CardHeader>
            <CardBody>
              <AppButton title="返回" onPress={() => router.back()} />
            </CardBody>
          </Card>
        </View>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  body: { flex: 1, padding: 16 },
  card: { borderRadius: UI.radius },
});
