import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app/app-header';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { AppButton } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Colors, UI } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { getInterviewResumeParams } from '@/lib/api/interviews';
import { getTargetRoleId, getUsername } from '@/lib/auth/session';
import { ROLES, type RoleId } from '@/lib/content/roles';
import { useFocusEffect, useRouter } from 'expo-router';

const CREAM_BG = '#FFF8F0';
const CARD_CREAM = '#FFFBF5';
const PRIMARY_BLUE = '#6EB0F8';

export default function RolesScreen() {
  const router = useRouter();
  const colorScheme = useColorScheme();
  const palette = Colors[colorScheme ?? 'light'];

  const [selected, setSelected] = useState<RoleId>('java_backend');
  const selectedRole = useMemo(() => ROLES.find((r) => r.id === selected)!, [selected]);
  const interviewNavLock = useRef(false);

  const openInterviewWithResume = useCallback(async () => {
    if (interviewNavLock.current) return;
    interviewNavLock.current = true;
    try {
      const uid = (await getUsername())?.trim() ?? '';
      const p = await getInterviewResumeParams(uid, selected);
      router.push({
        pathname: '/interview',
        params: p.conversationId
          ? { roleId: p.roleId, conversationId: p.conversationId }
          : { roleId: p.roleId },
      });
    } finally {
      setTimeout(() => {
        interviewNavLock.current = false;
      }, 500);
    }
  }, [router, selected]);

  const syncDefaultFromProfile = useCallback(async () => {
    try {
      const tid = await getTargetRoleId();
      const rid = (tid === 'web_frontend' || tid === 'java_backend' ? tid : 'java_backend') as RoleId;
      setSelected(rid);
    } catch {
      setSelected('java_backend');
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      syncDefaultFromProfile();
    }, [syncDefaultFromProfile]),
  );

  const cardChrome = [styles.cardSurface, styles.cardShadow, { borderColor: palette.cardBorder, backgroundColor: CARD_CREAM }];

  return (
    <ThemedView style={[styles.container, { backgroundColor: CREAM_BG }]}>
      <SafeAreaView style={[styles.container, { backgroundColor: CREAM_BG }]} edges={['top']}>
        <AppHeader title="岗位选择" onPressMenu={() => router.back()} />

        <ScrollView contentContainerStyle={[styles.body, { backgroundColor: CREAM_BG }]}>
          <Card style={[styles.card, ...cardChrome]}>
            <CardHeader>
              <ThemedText type="defaultSemiBold">选择目标岗位</ThemedText>
              <ThemedText style={{ color: palette.icon }}>题库与评估标准会随岗位变化</ThemedText>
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
                          borderColor: active ? PRIMARY_BLUE : palette.cardBorder,
                          backgroundColor: active ? 'rgba(110,176,248,0.14)' : CREAM_BG,
                          opacity: pressed ? 0.9 : 1,
                        },
                      ]}>
                      <ThemedText type="defaultSemiBold">{r.name}</ThemedText>
                      <ThemedText style={{ color: palette.icon, marginTop: 4, lineHeight: 20 }}>{r.subtitle}</ThemedText>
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

          <Card style={[styles.card, ...cardChrome]}>
            <CardHeader>
              <ThemedText type="defaultSemiBold">评估重点</ThemedText>
              <ThemedText style={{ color: palette.icon }}>更贴近真实面试的差异化标准</ThemedText>
            </CardHeader>
            <CardBody>
              <ThemedText style={{ color: palette.icon }}>
                {selectedRole.evaluationFocus.map((x) => `- ${x}`).join('\n')}
              </ThemedText>
              <AppButton
                title="开始模拟面试"
                onPress={() => void openInterviewWithResume()}
                style={{ backgroundColor: PRIMARY_BLUE }}
              />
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
  cardSurface: { borderWidth: 1 },
  cardShadow: {
    shadowColor: '#1e293b',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.14,
    shadowRadius: 18,
    elevation: 10,
  },
  card: { borderRadius: UI.radiusLg },
  roleCard: {
    borderWidth: 1,
    borderRadius: UI.radius,
    padding: 12,
  },
});

