import React, { PropsWithChildren } from 'react';
import { Platform, StyleProp, View, ViewStyle } from 'react-native';

function flattenChildren(children: React.ReactNode): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  React.Children.forEach(children, (child) => {
    if (child == null || child === false) return;
    if (React.isValidElement(child) && child.type === React.Fragment) {
      out.push(...flattenChildren(child.props.children));
      return;
    }
    out.push(child);
  });
  return out;
}

export function PageFrame(
  props: PropsWithChildren<{
    /** Web 端最大内容宽度（默认与首页一致） */
    maxWidth?: number;
    /** Web 端可选水平位移（例如侧边栏展开时） */
    shiftX?: number;
    /** Web 端内容块间距（用于卡片纵向间距） */
    gap?: number;
    /**
     * 移动端内容块间距（用于卡片纵向间距）。
     * 注意：部分 RN/Android 环境下 `ScrollView` 的 `contentContainerStyle.gap` 不生效，
     * 因此这里用「插入 spacer」的方式保证间距稳定。
     */
    mobileGap?: number;
    style?: StyleProp<ViewStyle>;
  }>,
) {
  const isWeb = Platform.OS === 'web';
  const maxWidth = props.maxWidth ?? 1040;
  const shiftX = props.shiftX ?? 0;
  const gap = props.gap ?? 0;
  const mobileGap = props.mobileGap ?? 12;

  const kids = flattenChildren(props.children);

  return (
    <View
      style={[
        { width: '100%' },
        isWeb ? { maxWidth, alignSelf: 'center', ...(gap ? { gap } : {}) } : null,
        isWeb && shiftX ? { transform: [{ translateX: shiftX }] } : null,
        props.style,
      ]}>
      {isWeb || mobileGap <= 0 || kids.length <= 1
        ? props.children
        : kids.map((child, idx) => (
            <React.Fragment key={idx}>
              {idx === 0 ? null : <View style={{ height: mobileGap }} />}
              {child}
            </React.Fragment>
          ))}
    </View>
  );
}

