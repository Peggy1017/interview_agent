/**
 * Below are the colors that are used in the app. The colors are defined in the light and dark mode.
 * There are many other ways to style your app. For example, [Nativewind](https://www.nativewind.dev/), [Tamagui](https://tamagui.dev/), [unistyles](https://reactnativeunistyles.vercel.app), etc.
 */

import { Platform, type TextStyle } from 'react-native';

/** 文源宋体 可变版（Web 由 `app/global.css` 从 ZeoSeven CDN 加载；原生未注册该字体会回退系统字体） */
export const APP_FONT_FAMILY = 'WenYuan Serif SC VF';

/** 供 StyleSheet / TextInput 等与 ThemedText 对齐 */
export const appFontStyle = { fontFamily: APP_FONT_FAMILY, fontWeight: 'normal' as const };

/** 顶栏品牌名「面面小智」：首页、登录、注册共用，与 AppHeader `titleStyle` 搭配 */
export const brandHeaderTitleStyle: TextStyle = {
  fontSize: 28,
  lineHeight: 34,
  fontWeight: '700',
};

// Ruijie-like tech blue
const tintColorLight = '#1677FF';
const tintColorDark = '#1677FF';

export const Colors = {
  light: {
    text: '#0F172A',
    background: '#FFFFFF',
    tint: tintColorLight,
    icon: '#64748B',
    card: '#FFFFFF',
    cardBorder: '#E5E7EB',
    muted: '#F3F4F6',
    success: '#10B981',
    warning: '#F59E0B',
    danger: '#EF4444',
    tabIconDefault: '#687076',
    tabIconSelected: tintColorLight,
  },
  dark: {
    text: '#E5E7EB',
    background: '#0B1220',
    tint: tintColorDark,
    icon: '#94A3B8',
    card: '#0F172A',
    cardBorder: '#1F2937',
    muted: '#111827',
    success: '#34D399',
    warning: '#FBBF24',
    danger: '#F87171',
    tabIconDefault: '#9BA1A6',
    tabIconSelected: tintColorDark,
  },
};

export const UI = {
  radius: 8,
  radiusLg: 12,
  shadow: {
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
};

const stack = (fallback: string) => `"${APP_FONT_FAMILY}", ${fallback}`;

export const Fonts = Platform.select({
  ios: {
    sans: APP_FONT_FAMILY,
    serif: APP_FONT_FAMILY,
    rounded: APP_FONT_FAMILY,
    mono: 'ui-monospace',
  },
  default: {
    sans: APP_FONT_FAMILY,
    serif: APP_FONT_FAMILY,
    rounded: APP_FONT_FAMILY,
    mono: 'monospace',
  },
  web: {
    sans: stack(
      "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
    ),
    serif: stack("Georgia, 'Times New Roman', serif"),
    rounded: stack("'SF Pro Rounded', 'Hiragino Maru Gothic ProN', Meiryo, 'MS PGothic', sans-serif"),
    mono: stack("SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace"),
  },
});
