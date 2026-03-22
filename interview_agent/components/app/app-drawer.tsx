import { Image } from 'expo-image';
import React from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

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

export function AppDrawer(props: { open: boolean; onClose: () => void; title?: string; subtitle?: string; items: DrawerItem[] }) {
  const bg = useThemeColor({}, 'background');
  const border = useThemeColor({}, 'cardBorder');
  const tint = useThemeColor({}, 'tint');
  const text = useThemeColor({}, 'text');
  const icon = useThemeColor({}, 'icon');

  return (
    <Modal visible={props.open} transparent animationType="fade" onRequestClose={props.onClose}>
      <Pressable style={styles.overlay} onPress={props.onClose}>
        <Pressable style={[styles.drawer, { backgroundColor: bg, borderColor: border }]} onPress={() => {}}>
          <SafeAreaView edges={['top', 'bottom']} style={styles.safe}>
            <View style={styles.brandRow}>
              <View style={[styles.avatarWrap, { borderColor: tint }]}>
                <Image
                  source={require('@/logo/agent_picture.jpg')}
                  style={styles.avatarImage}
                  contentFit="cover"
                  transition={120}
                />
              </View>
              <View style={{ flex: 1 }}>
                <ThemedText type="defaultSemiBold">{props.title ?? '面面小智'}</ThemedText>
                {props.subtitle ? <ThemedText style={{ color: icon, marginTop: 2 }}>{props.subtitle}</ThemedText> : null}
              </View>
            </View>

            <View style={[styles.divider, { backgroundColor: border }]} />

            <View style={{ gap: 6 }}>
              {props.items.map((it) => (
                <Pressable
                  key={it.key}
                  onPress={it.onPress}
                  style={({ pressed }) => [
                    styles.item,
                    { backgroundColor: pressed ? 'rgba(0,0,0,0.05)' : 'transparent' },
                  ]}>
                  <IconSymbol name={it.icon} size={18} color={text} />
                  <ThemedText style={styles.itemText}>{it.label}</ThemedText>
                </Pressable>
              ))}
            </View>
          </SafeAreaView>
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
    paddingTop: 10,
    paddingBottom: 14,
    gap: 10,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
  },
  avatarWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    overflow: 'hidden',
    backgroundColor: 'rgba(22,119,255,0.08)',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  divider: { height: 1, width: '100%' },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: UI.radius,
  },
  itemText: { fontSize: 16, fontWeight: '600' },
});

