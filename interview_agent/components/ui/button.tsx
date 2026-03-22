import React from 'react';
import { Pressable, StyleSheet, ViewStyle } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { UI } from '@/constants/theme';
import { useThemeColor } from '@/hooks/use-theme-color';

export type AppButtonProps = {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost';
  disabled?: boolean;
  style?: ViewStyle;
};

export function AppButton({ title, onPress, variant = 'primary', disabled, style }: AppButtonProps) {
  const tint = useThemeColor({}, 'tint');
  const text = useThemeColor({}, 'text');
  const muted = useThemeColor({}, 'muted');
  const border = useThemeColor({}, 'cardBorder');

  const outlineBg = useThemeColor({}, 'background');

  const bg = variant === 'primary' ? tint : variant === 'secondary' ? muted : 'transparent';
  const fg = variant === 'primary' ? '#fff' : text;
  const borderColor = variant === 'primary' ? 'transparent' : border;
  const borderWidth = variant === 'ghost' ? 0 : 1;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.base,
        { borderWidth, borderColor: borderColor },
        {
          backgroundColor: variant === 'outline' ? outlineBg : bg,
          opacity: disabled ? 0.45 : pressed ? 0.85 : 1,
        },
        style,
      ]}>
      <ThemedText style={{ color: fg, fontWeight: '800' }}>{title}</ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    height: 44,
    paddingHorizontal: 14,
    borderRadius: UI.radius,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

