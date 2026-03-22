import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppDrawer } from '@/components/app/app-drawer';
import { AppHeader } from '@/components/app/app-header';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { AppButton } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Colors, UI } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { ROLES } from '@/lib/content/roles';
import { useRouter } from 'expo-router';

export default function HomeScreen() {
  const router = useRouter();
  const scheme = useColorScheme();
  const palette = Colors[scheme ?? 'light'];
  const { width } = useWindowDimensions();
  const isWide = width >= 860;

  const [drawerOpen, setDrawerOpen] = useState(false);

  const drawerItems = useMemo(
    () => [
      { key: 'home', label: '首页', icon: 'house.fill' as const, onPress: () => router.replace('/home') },
      { key: 'roles', label: '岗位选择', icon: 'briefcase.fill' as const, onPress: () => router.push('/roles') },
      { key: 'start', label: '开始面试', icon: 'play.fill' as const, onPress: () => router.push('/roles') },
      { key: 'history', label: '历史记录', icon: 'chart.line.uptrend.xyaxis' as const, onPress: () => router.push('/history') },
      { key: 'report', label: '我的报告', icon: 'paperplane.fill' as const, onPress: () => router.push('/report') },
      { key: 'growth', label: '成长曲线', icon: 'chart.line.uptrend.xyaxis' as const, onPress: () => router.push('/growth') },
      { key: 'learn', label: '个性化提升', icon: 'paperclip' as const, onPress: () => router.push('/learn') },
      { key: 'profile', label: '个人中心', icon: 'person.crop.circle.fill' as const, onPress: () => router.push('/profile') },
    ],
    [router]
  );

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.container} edges={['top']}>
        <AppHeader
          title="面面小智"
          leading="menu"
          onPressMenu={() => setDrawerOpen(true)}
          right={
            <Pressable
              onPress={() => router.push('/profile')}
              hitSlop={12}
              style={({ pressed }) => [{ opacity: pressed ? 0.7 : 1 }]}>
              <IconSymbol name="person.crop.circle.fill" size={22} color={palette.icon} />
            </Pressable>
          }
        />

        <ScrollView contentContainerStyle={styles.body}>
          <View style={[styles.grid, isWide ? styles.gridWide : null]}>
            <Card style={[styles.hero, UI.shadow]}>
              <CardHeader>
                <ThemedText type="title" style={styles.heroTitle}>
                  欢迎回来
                </ThemedText>
                <ThemedText style={{ color: palette.icon }}>随时可用的AI面试教练，助你提升求职竞争力</ThemedText>
              </CardHeader>
              <CardBody>
                <View style={styles.heroActions}>
                  <AppButton title="快速进入面试" onPress={() => router.push('/roles')} />
                  <AppButton title="查看能力报告" variant="outline" onPress={() => router.push('/report')} />
                </View>
              </CardBody>
            </Card>

            <Card style={styles.card}>
              <CardHeader>
                <ThemedText type="defaultSemiBold">岗位选择</ThemedText>
                <ThemedText style={{ color: palette.icon }}>选择岗位进入对应题库与评估标准</ThemedText>
              </CardHeader>
              <CardBody>
                <View style={styles.roleList}>
                  {ROLES.map((r) => (
                    <Pressable
                      key={r.id}
                      onPress={() => router.push({ pathname: '/interview', params: { roleId: r.id } })}
                      style={({ pressed }) => [
                        styles.roleRow,
                        {
                          borderColor: palette.cardBorder,
                          backgroundColor: palette.background,
                          transform: [{ translateY: pressed ? 0 : -0.5 }],
                          shadowOpacity: pressed ? 0.02 : 0.06,
                        },
                      ]}>
                      <View style={{ flex: 1, gap: 4 }}>
                        <ThemedText type="defaultSemiBold">{r.name}</ThemedText>
                        <ThemedText style={{ color: palette.icon }}>{r.subtitle}</ThemedText>
                        <View style={styles.tagRow}>
                          {r.coreStacks.slice(0, 4).map((t) => (
                            <View
                              key={t}
                              style={[
                                styles.tag,
                                { backgroundColor: 'rgba(22,119,255,0.10)', borderColor: 'rgba(22,119,255,0.25)' },
                              ]}>
                              <ThemedText style={{ color: palette.tint, fontSize: 12, fontWeight: '700' }}>{t}</ThemedText>
                            </View>
                          ))}
                        </View>
                      </View>
                      <AppButton title="进入面试" onPress={() => router.push({ pathname: '/interview', params: { roleId: r.id } })} />
                    </Pressable>
                  ))}
                </View>
              </CardBody>
            </Card>

            <Card style={styles.card}>
              <CardHeader>
                <ThemedText type="defaultSemiBold">快捷入口</ThemedText>
                <ThemedText style={{ color: palette.icon }}>历史、成长、提升计划一站式</ThemedText>
              </CardHeader>
              <CardBody>
                <View style={styles.quickGrid}>
                  {[
                    { label: '历史面试记录', to: '/history' },
                    { label: '能力成长曲线', to: '/growth' },
                    { label: '个性化学习提升', to: '/learn' },
                    { label: '个人中心', to: '/profile' },
                  ].map((x) => (
                    <Pressable
                      key={x.label}
                      onPress={() => router.push(x.to as any)}
                      style={({ pressed }) => [
                        styles.quickTile,
                        {
                          backgroundColor: pressed ? palette.tint : palette.muted,
                          borderColor: palette.cardBorder,
                        },
                      ]}>
                      {({ pressed }) => (
                        <ThemedText style={{ color: pressed ? '#fff' : palette.text, fontWeight: '800' }}>
                          {x.label}
                        </ThemedText>
                      )}
                    </Pressable>
                  ))}
                </View>
              </CardBody>
            </Card>
          </View>
        </ScrollView>
      </SafeAreaView>

      <AppDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="面面小智"
        subtitle="现代简约科技风 · 锐捷蓝 #1677FF"
        items={drawerItems.map((it) => ({
          ...it,
          onPress: () => {
            setDrawerOpen(false);
            it.onPress();
          },
        }))}
      />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  body: { padding: 16, paddingBottom: 24 },
  grid: { gap: 12 },
  gridWide: { flexDirection: 'row', flexWrap: 'wrap' },
  hero: { borderRadius: UI.radiusLg, flexGrow: 1, minWidth: 360 },
  heroTitle: { fontSize: 28, lineHeight: 34 },
  heroActions: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  card: { borderRadius: UI.radiusLg, minWidth: 360, flexGrow: 1 },
  roleList: { gap: 10 },
  roleRow: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: UI.radiusLg,
    padding: 12,
  },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  tag: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  quickGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  quickTile: {
    width: '48%',
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: UI.radiusLg,
    borderWidth: 1,
    justifyContent: 'center',
  },
});

