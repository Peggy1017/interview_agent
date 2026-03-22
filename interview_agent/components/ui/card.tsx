import React from 'react';
import { StyleSheet, View, type ViewProps } from 'react-native';

import { UI } from '@/constants/theme';
import { useThemeColor } from '@/hooks/use-theme-color';

export type CardProps = ViewProps & {
  variant?: 'solid' | 'muted';
};

export function Card({ style, variant = 'solid', ...props }: CardProps) {
  const bg = useThemeColor({}, variant === 'muted' ? 'muted' : 'card');
  const border = useThemeColor({}, 'cardBorder');
  return <View style={[styles.base, { backgroundColor: bg, borderColor: border }, style]} {...props} />;
}

export function CardHeader({ style, ...props }: ViewProps) {
  return <View style={[styles.header, style]} {...props} />;
}

export function CardBody({ style, ...props }: ViewProps) {
  return <View style={[styles.body, style]} {...props} />;
}

const styles = StyleSheet.create({
  base: {
    borderWidth: 1,
    borderRadius: UI.radiusLg,
    overflow: 'hidden',
  },
  header: {
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 10,
    gap: 6,
  },
  body: {
    paddingHorizontal: 14,
    paddingBottom: 14,
    gap: 10,
  },
});

