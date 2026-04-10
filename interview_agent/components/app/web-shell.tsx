import React, { PropsWithChildren } from 'react';
import { Platform, StyleProp, StyleSheet, View, ViewStyle, useWindowDimensions } from 'react-native';

import { WebSidebar, WEB_SIDEBAR_WIDTH } from '@/components/app/web-sidebar';
import { WebRightRail } from '@/components/app/web-right-rail';

export function WebShell(
  props: PropsWithChildren<{
    /** 桌面端阈值；小于该宽度仍按移动端体验 */
    minWidth?: number;
    style?: StyleProp<ViewStyle>;
    contentStyle?: StyleProp<ViewStyle>;
  }>,
) {
  const { width } = useWindowDimensions();
  const isWeb = Platform.OS === 'web';
  const minWidth = props.minWidth ?? 980;
  const showSidebar = isWeb && width >= minWidth;
  const showRightRail = isWeb && width >= 1320;

  if (!showSidebar) {
    return <View style={[styles.wrap, props.style]}>{props.children}</View>;
  }

  return (
    <View style={[styles.row, props.style]}>
      <WebSidebar />
      <View style={[styles.main, { minWidth: 0, paddingLeft: 0, marginLeft: 0 }, props.contentStyle]}>
        {props.children}
      </View>
      {showRightRail ? <WebRightRail /> : null}
    </View>
  );
}

export const WEB_SHELL_LEFT_INSET = WEB_SIDEBAR_WIDTH;

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  row: { flex: 1, flexDirection: 'row' },
  main: { flex: 1 },
});

