import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app/app-header';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { AppButton } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Colors, UI } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { ROLES, type RoleId } from '@/lib/content/roles';
import { useRouter } from 'expo-router';

export default function RolesScreen() {
  const router = useRouter();
  const colorScheme = useColorScheme();
  const palette = Colors[colorScheme ?? 'light'];

  const [selected, setSelected] = useState<RoleId>('java_backend');
  const selectedRole = useMemo(() => ROLES.find((r) => r.id === selected)!, [selected]);

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.container} edges={['top']}>
        <AppHeader title="岗位选择" onPressMenu={() => router.back()} />

        <ScrollView contentContainerStyle={styles.body}>
          <Card style={styles.card}>
            <CardHeader>
              <ThemedText type="defaultSemiBold">选择目标岗位</ThemedText>
              <ThemedText style={{ color: palette.icon }}>
                题库与评估标准会随岗位变化（技术 / 项目深挖 / 场景 / 行为）
              </ThemedText>
            </CardHeader>
            <CardBody>
              <View style={styles.cards}>
                {ROLES.map((r) => {
                  const active = r.id === selected;
                  return (
                    <Pressable
                      key={r.id}
                      onPress={() => setSelected(r.id)}
                      style={({ pressed }) => [
                        styles.roleCard,
                        {
                          borderColor: active ? palette.tint : palette.cardBorder,
                          backgroundColor: active ? 'rgba(22,119,255,0.10)' : palette.card,
                          opacity: pressed ? 0.9 : 1,
                        },
                      ]}>
                      <ThemedText type="defaultSemiBold">{r.name}</ThemedText>
                      <ThemedText style={{ color: palette.icon, marginTop: 4 }}>{r.subtitle}</ThemedText>
                      <ThemedText style={{ color: palette.icon, marginTop: 8 }}>
                        技术栈：{r.coreStacks.slice(0, 6).join('、')}
                        {r.coreStacks.length > 6 ? '…' : ''}
                      </ThemedText>
                    </Pressable>
                  );
                })}
              </View>
            </CardBody>
          </Card>

          <Card style={styles.card}>
            <CardHeader>
              <ThemedText type="defaultSemiBold">评估重点</ThemedText>
              <ThemedText style={{ color: palette.icon }}>更贴近真实面试的差异化标准</ThemedText>
            </CardHeader>
            <CardBody>
              <ThemedText style={{ color: palette.icon }}>
                {selectedRole.evaluationFocus.map((x) => `- ${x}`).join('\n')}
              </ThemedText>
              <AppButton title="开始模拟面试" onPress={() => router.push({ pathname: '/interview', params: { roleId: selected } })} />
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
  cards: { gap: 10 },
  card: { borderRadius: UI.radius },
  roleCard: {
    borderWidth: 1,
    borderRadius: UI.radius,
    padding: 12,
  },
});

