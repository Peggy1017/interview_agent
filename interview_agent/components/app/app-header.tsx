import React from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type TextStyle } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { UI } from '@/constants/theme';
import { useThemeColor } from '@/hooks/use-theme-color';

export function AppHeader(props: {
  title: string | React.ReactNode;
  /** 仅首页用抽屉菜单；其它页面用返回；无左侧按钮（如登录页仅标题）用 none */
  leading?: 'menu' | 'back' | 'none';
  onPressMenu?: () => void;
  right?: React.ReactNode;
  /** 覆盖标题字号等（如首页与卡片大标题对调） */
  titleStyle?: StyleProp<TextStyle>;
}) {
  const leading = props.leading ?? 'back';
  const icon = useThemeColor({}, 'icon');
  const border = useThemeColor({}, 'cardBorder');
  const iconName = leading === 'menu' ? 'line.3.horizontal' : 'chevron.left';

  return (
    <View style={[styles.wrap, { borderColor: border }]}>
      {leading === 'none' ? (
        <View style={styles.btn} />
      ) : (
        <Pressable
          onPress={props.onPressMenu}
          hitSlop={12}
          disabled={!props.onPressMenu}
          style={({ pressed }) => [
            styles.btn,
            { opacity: props.onPressMenu ? (pressed ? 0.7 : 1) : 0 },
          ]}>
          <IconSymbol name={iconName} size={leading === 'back' ? 26 : 22} color={icon} />
        </Pressable>
      )}

      {typeof props.title === 'string' ? (
        <ThemedText type="subtitle" style={[styles.title, props.titleStyle]} numberOfLines={1}>
          {props.title}
        </ThemedText>
      ) : (
        <View style={[styles.titleNode, props.titleStyle as never]}>{props.title}</View>
      )}

      <View style={styles.btn}>{props.right}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    height: 56,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
  },
  btn: {
    width: 40,
    height: 40,
    borderRadius: UI.radius,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { flex: 1, textAlign: 'center' },
  titleNode: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});

