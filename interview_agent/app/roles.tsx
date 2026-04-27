import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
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
import { getInterviewResumeParams } from '@/lib/api/interviews';
import { getApiBaseUrl } from '@/constants/api';
import { getInterviewRolePrefs, getTargetRoleId, getUsername } from '@/lib/auth/session';
import { getRole, ROLES, type RoleId } from '@/lib/content/roles';
import { useFocusEffect, useRouter } from 'expo-router';

const CREAM_BG = '#FFF8F0';
const CARD_CREAM = '#FFFBF5';
const PRIMARY_BLUE = '#6EB0F8';

function FocusBubbles(props: { items: string[]; accent: string; border: string; text: string; sub: string }) {
  const { width } = useWindowDimensions();
  const size = Math.max(220, Math.min(340, Math.round(width * 0.62)));
  const items = props.items.slice(0, 5);

  const bubbles = [
    { x: 0.5, y: 0.36, r: 0.23 },
    { x: 0.26, y: 0.32, r: 0.16 },
    { x: 0.74, y: 0.30, r: 0.16 },
    { x: 0.30, y: 0.66, r: 0.17 },
    { x: 0.70, y: 0.66, r: 0.17 },
  ];

  return (
    <View style={[styles.bubbleStage, { width: size, height: size }]}>
      {bubbles.map((b, i) => {
        const label = items[i] ?? '';
        const d = Math.round(size * b.r * 2);
        const left = Math.round(size * b.x - d / 2);
        const top = Math.round(size * b.y - d / 2);
        const soft = i === 0 ? 0.14 : 0.10;
        const ring = i === 0 ? 0.28 : 0.18;
        return (
          <View
            key={`b-${i}`}
            style={[
              styles.bubble,
              {
                width: d,
                height: d,
                borderRadius: d / 2,
                left,
                top,
                backgroundColor: `rgba(110,176,248,${soft})`,
                borderColor: `rgba(110,176,248,${ring})`,
              },
            ]}>
            <View style={styles.bubbleInner}>
              <ThemedText
                numberOfLines={3}
                style={[
                  styles.bubbleText,
                  {
                    color: i === 0 ? props.text : props.sub,
                    fontWeight: i === 0 ? '900' : '800',
                    fontSize: i === 0 ? 14 : 12,
                  },
                ]}>
                {label}
              </ThemedText>
            </View>
          </View>
        );
      })}
    </View>
  );
}

export default function RolesScreen() {
  const router = useRouter();
  const colorScheme = useColorScheme();
  const palette = Colors[colorScheme ?? 'light'];
  const apiBase = getApiBaseUrl();

  const [selected, setSelected] = useState<RoleId>('java_backend');
  const [roleCatalog, setRoleCatalog] = useState<{ roleId: string; displayName: string; group: string }[]>([]);
  const selectedRole = useMemo(() => getRole(selected), [selected]);
  const interviewNavLock = useRef(false);
  const [preferredTwo, setPreferredTwo] = useState<{ primary: string | null; secondary: string | null }>({
    primary: null,
    secondary: null,
  });

  const loadRoleCatalog = useCallback(async () => {
    if (!apiBase) {
      setRoleCatalog([]);
      return;
    }
    try {
      const res = await fetch(`${apiBase.replace(/\/$/, '')}/api/roles/catalog`);
      if (!res.ok) {
        setRoleCatalog([]);
        return;
      }
      const json = (await res.json()) as { roles?: unknown };
      const list = Array.isArray(json.roles)
        ? (json.roles as any[]).map((r) => ({
            roleId: String(r?.roleId ?? ''),
            displayName: String(r?.displayName ?? ''),
            group: String(r?.group ?? 'custom'),
          }))
        : [];
      setRoleCatalog(list.filter((x) => x.roleId && x.displayName));
    } catch {
      setRoleCatalog([]);
    }
  }, [apiBase]);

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
      setSelected(((tid as string) || 'java_backend') as RoleId);
    } catch {
      setSelected('java_backend');
    }
  }, []);

  const loadPreferredTwo = useCallback(async () => {
    try {
      const p = await getInterviewRolePrefs();
      setPreferredTwo({ primary: p.primaryRoleId ?? null, secondary: p.secondaryRoleId ?? null });
    } catch {
      setPreferredTwo({ primary: null, secondary: null });
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      syncDefaultFromProfile();
      void loadRoleCatalog();
      void loadPreferredTwo();
    }, [syncDefaultFromProfile, loadRoleCatalog, loadPreferredTwo]),
  );

  const cardChrome = [styles.cardSurface, styles.cardShadow, { borderColor: palette.cardBorder, backgroundColor: CARD_CREAM }];

  return (
    <ThemedView style={[styles.container, { backgroundColor: CREAM_BG }]}>
      <SafeAreaView style={[styles.container, { backgroundColor: CREAM_BG }]} edges={['top']}>
        <AppHeader title="岗位选择" onPressMenu={() => router.back()} />

        <WebShell>
          <ScrollView contentContainerStyle={[styles.body, { backgroundColor: CREAM_BG }]}>
            <PageFrame gap={20}>
            <Card style={[styles.card, ...cardChrome]}>
              <CardHeader>
                <ThemedText style={[styles.bigHeading, { color: palette.text }]}>选择目标岗位</ThemedText>
                <ThemedText style={{ color: palette.icon }}>题库与评估标准会随岗位变化</ThemedText>
              </CardHeader>
              <CardBody>
                <View style={styles.cards}>
                  {(() => {
                    const base = roleCatalog.length
                      ? roleCatalog
                      : ROLES.map((r) => ({ roleId: r.id, displayName: r.name, group: 'builtin' }));
                    const firstIds = [preferredTwo.primary, preferredTwo.secondary].filter(Boolean) as string[];
                    const first = firstIds.map((id) => base.find((x) => x.roleId === id)).filter(Boolean) as typeof base;
                    const rest = base.filter((x) => !firstIds.includes(x.roleId));
                    return [...first, ...rest];
                  })().map((r) => {
                    const active = r.roleId === selected;
                    const meta = getRole(r.roleId);
                    return (
                      <Pressable
                        key={r.roleId}
                        onPress={() => setSelected(r.roleId)}
                        style={({ pressed }) => [
                          styles.roleCard,
                          {
                            borderColor: active ? PRIMARY_BLUE : palette.cardBorder,
                            backgroundColor: active ? 'rgba(110,176,248,0.14)' : CREAM_BG,
                            opacity: pressed ? 0.9 : 1,
                          },
                        ]}>
                        <ThemedText type="defaultSemiBold">{r.displayName || meta.name}</ThemedText>
                        <ThemedText style={{ color: palette.icon, marginTop: 4, lineHeight: 20 }}>{meta.subtitle}</ThemedText>
                        <ThemedText style={{ color: palette.icon, marginTop: 8 }}>
                          技术栈：{meta.coreStacks.slice(0, 6).join('、')}
                          {meta.coreStacks.length > 6 ? '…' : ''}
                        </ThemedText>
                      </Pressable>
                    );
                  })}
                </View>
              </CardBody>
            </Card>

            <Card style={[styles.card, ...cardChrome]}>
              <CardHeader>
                <ThemedText style={[styles.bigHeading, { color: palette.text }]}>评估重点</ThemedText>
                <ThemedText style={{ color: palette.icon }}>更贴近真实面试的差异化标准</ThemedText>
              </CardHeader>
              <CardBody>
                <View style={styles.focusRow}>
                  <FocusBubbles
                    items={selectedRole.evaluationFocus}
                    accent={PRIMARY_BLUE}
                    border={palette.cardBorder}
                    text={palette.text}
                    sub={palette.icon}
                  />
                </View>
                <AppButton
                  title="开始模拟面试"
                  onPress={() => void openInterviewWithResume()}
                  style={{ backgroundColor: PRIMARY_BLUE }}
                />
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
  cards: { gap: 10 },
  bigHeading: { fontSize: 22, lineHeight: 28, fontWeight: '900' },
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
  focusRow: { alignItems: 'center', justifyContent: 'center', paddingVertical: 6 },
  bubbleStage: { position: 'relative', alignSelf: 'center' },
  bubble: {
    position: 'absolute',
    borderWidth: 1,
    shadowColor: '#1e293b',
    shadowOpacity: 0.08,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  bubbleInner: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  bubbleText: { textAlign: 'center', lineHeight: 16 },
});

