import React, { useMemo } from 'react';
import { Image } from 'expo-image';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { UI } from '@/constants/theme';
import { useThemeColor } from '@/hooks/use-theme-color';
import { useRouter } from 'expo-router';

/** 与首页一致的奶油色侧边栏背景（Web 常驻版） */
const DRAWER_BG = '#FFF8F0';
const DRAWER_BORDER = '#E8DFD6';
const WIDTH = 304;

type NavItem = {
  key: string;
  label: string;
  icon: Parameters<typeof IconSymbol>[0]['name'];
  to: string;
};

type NavSection = { title: string; items: NavItem[] };

export function WebSidebar() {
  const router = useRouter();
  const tint = useThemeColor({}, 'tint');
  const text = useThemeColor({}, 'text');

  const sections = useMemo<NavSection[]>(
    () => [
      {
        title: '面试',
        items: [
          { key: 'home', label: '首页', icon: 'house.fill', to: '/home' },
          { key: 'roles', label: '岗位选择', icon: 'briefcase.fill', to: '/roles' },
          { key: 'start', label: '开始面试', icon: 'play.fill', to: '/roles' },
          { key: 'history', label: '历史记录', icon: 'chart.line.uptrend.xyaxis', to: '/history' },
        ],
      },
      {
        title: '分析与个人',
        items: [
          { key: 'growth', label: '能力总评', icon: 'paperplane.fill', to: '/growth' },
          { key: 'learn', label: '个性化提升', icon: 'paperclip', to: '/learn' },
          { key: 'profile', label: '个人中心', icon: 'person.crop.circle.fill', to: '/profile' },
        ],
      },
      {
        title: '服务',
        items: [
          { key: 'settings', label: '设置', icon: 'gearshape.fill', to: '/profile' },
          { key: 'support', label: '联系客服', icon: 'headphones', to: '/profile' },
        ],
      },
    ],
    [],
  );

  const renderItem = (it: NavItem) => (
    <Pressable
      key={it.key}
      onPress={() => router.push(it.to as never)}
      style={({ pressed }) => [styles.item, { backgroundColor: pressed ? 'rgba(0,0,0,0.06)' : 'transparent' }]}>
      <IconSymbol name={it.icon} size={18} color={text} />
      <ThemedText style={styles.itemText}>{it.label}</ThemedText>
    </Pressable>
  );

  return (
    <View style={[styles.sidebar, { backgroundColor: DRAWER_BG, borderColor: DRAWER_BORDER }]}>
      <View style={[styles.safe, { paddingTop: 0, paddingBottom: 12 }]}>
        <View style={styles.brandRow}>
          <View style={[styles.brandAvatarRing, { borderColor: tint }]}>
            <Image source={require('@/logo/agent_picture.png')} style={styles.brandAvatarImg} contentFit="cover" transition={120} />
          </View>
          <ThemedText style={styles.brandTitle}>面面小智</ThemedText>
        </View>

        <View style={[styles.divider, { backgroundColor: DRAWER_BORDER }]} />

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.sectionsWrap}>
          {sections.map((section) => (
            <View key={section.title} style={styles.sectionBlock}>
              <ThemedText style={styles.sectionLabel}>{section.title}</ThemedText>
              <View style={styles.itemList}>{section.items.map(renderItem)}</View>
            </View>
          ))}
        </ScrollView>
      </View>
    </View>
  );
}

export const WEB_SIDEBAR_WIDTH = WIDTH;

const styles = StyleSheet.create({
  sidebar: {
    width: WIDTH,
    borderRightWidth: 1,
  },
  safe: {
    flex: 1,
    paddingHorizontal: 16,
    gap: 12,
  },
  /** 与 AppHeader 高度一致（56），Web 侧栏顶与标题栏对齐 */
  brandRow: { height: 56, flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandAvatarRing: {
    width: 34,
    height: 34,
    borderRadius: 17,
    overflow: 'hidden',
    borderWidth: 1,
    backgroundColor: 'rgba(22,119,255,0.08)',
  },
  brandAvatarImg: { width: '100%', height: '100%' },
  brandTitle: { fontSize: 22, lineHeight: 28, fontWeight: '800' },
  divider: { height: StyleSheet.hairlineWidth, width: '100%', marginTop: 2 },
  sectionsWrap: { gap: 18, paddingBottom: 12 },
  sectionBlock: { gap: 8 },
  sectionLabel: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '800',
    letterSpacing: 0.4,
    color: '#64748b',
    paddingHorizontal: 10,
    marginTop: 2,
  },
  itemList: { gap: 4 },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: UI.radius,
  },
  itemText: { fontSize: 14, lineHeight: 18, fontWeight: '600' },
});

