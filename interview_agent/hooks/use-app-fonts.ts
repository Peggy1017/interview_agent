import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { APP_FONT_FAMILY } from '@/constants/theme';
import { WENYUAN_SERIF_SC_VF_TTF_URL } from '@/constants/wenyuan-font';

/** 避免首屏在字体未注册前闪一下系统字体 */
void SplashScreen.preventAutoHideAsync();

/**
 * 在 iOS / Android（含 Expo Go）用 `expo-font` 从网络加载 TTF 并注册为 `APP_FONT_FAMILY`。
 * Web 仍由 `app/global.css` 的 @import 负责，此处传空 map 以免重复拉取大文件。
 */
export function useAppFonts(): boolean {
  const [loaded, error] = useFonts(
    Platform.OS === 'web'
      ? {}
      : {
          [APP_FONT_FAMILY]: WENYUAN_SERIF_SC_VF_TTF_URL,
        },
  );

  useEffect(() => {
    if (loaded || error) {
      void SplashScreen.hideAsync();
    }
  }, [loaded, error]);

  return loaded || error != null;
}
