import { Image } from 'expo-image';
import React from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { UI } from '@/constants/theme';
import { useThemeColor } from '@/hooks/use-theme-color';

export type DrawerItem = {
  key: string;
  label: string;
  icon: Parameters<typeof IconSymbol>[0]['name'];
  onPress: () => void;
};

export type DrawerSection = {
  title: string;
  items: DrawerItem[];
};

/** 与首页一致的奶油色侧边栏背景 */
const DRAWER_BG = '#FFF8F0';
const DRAWER_BORDER = '#E8DFD6';

const TITLE_STYLE = { fontSize: 28, lineHeight: 34, fontWeight: '700' as const };

export function AppDrawer(props: {
  open: boolean;
  onClose: () => void;
  title?: string;
  sections: DrawerSection[];
}) {
  const insets = useSafeAreaInsets();
  const tint = useThemeColor({}, 'tint');
  const text = useThemeColor({}, 'text');

  const renderItem = (it: DrawerItem) => (
    <Pressable
      key={it.key}
      onPress={it.onPress}
      style={({ pressed }) => [
        styles.item,
        { backgroundColor: pressed ? 'rgba(0,0,0,0.06)' : 'transparent' },
      ]}>
      <IconSymbol name={it.icon} size={20} color={text} />
      <ThemedText style={styles.itemText}>{it.label}</ThemedText>
    </Pressable>
  );

  return (
    <Modal visible={props.open} transparent animationType="fade" onRequestClose={props.onClose}>
      <Pressable style={styles.overlay} onPress={props.onClose}>
        <Pressable style={[styles.drawer, { backgroundColor: DRAWER_BG, borderColor: DRAWER_BORDER }]} onPress={() => {}}>
          <View
            style={[
              styles.safe,
              {
                paddingTop: insets.top + 28,
                paddingBottom: Math.max(insets.bottom, 14),
              },
            ]}>
            <View style={styles.brandRow}>
              <View style={[styles.avatarWrap, { borderColor: tint }]}>
                <Image
                  source={require('@/logo/agent_picture.jpg')}
                  style={styles.avatarImage}
                  contentFit="cover"
                  transition={120}
                />
              </View>
              <View style={{ flex: 1, justifyContent: 'center' }}>
                <ThemedText style={TITLE_STYLE}>{props.title ?? '面面小智'}</ThemedText>
              </View>
            </View>

            <View style={[styles.divider, { backgroundColor: DRAWER_BORDER }]} />

            <View style={styles.sectionsWrap}>
              {props.sections.map((section) => (
                <View key={section.title} style={styles.sectionBlock}>
                  <ThemedText style={styles.sectionLabel}>{section.title}</ThemedText>
                  <View style={styles.itemList}>{section.items.map(renderItem)}</View>
                </View>
              ))}
            </View>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.35)',
    flexDirection: 'row',
  },
  drawer: {
    width: 304,
    borderRightWidth: 1,
    borderTopRightRadius: UI.radiusLg,
    borderBottomRightRadius: UI.radiusLg,
    overflow: 'hidden',
  },
  safe: {
    flex: 1,
    paddingHorizontal: 16,
    gap: 12,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingBottom: 4,
  },
  avatarWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    overflow: 'hidden',
    backgroundColor: 'rgba(22,119,255,0.08)',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  divider: { height: StyleSheet.hairlineWidth, width: '100%', marginTop: 4 },
  sectionsWrap: { gap: 18 },
  sectionBlock: { gap: 8 },
  sectionLabel: {
    fontSize: 17,
    lineHeight: 22,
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
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: UI.radius,
  },
  itemText: { fontSize: 15, lineHeight: 20, fontWeight: '600' },
});
