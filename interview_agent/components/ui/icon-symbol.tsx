// Fallback for using MaterialIcons on Android and web.

import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { SymbolWeight, SymbolViewProps } from 'expo-symbols';
import { ComponentProps } from 'react';
import { OpaqueColorValue, type StyleProp, type TextStyle } from 'react-native';

type IconMapping = Record<SymbolViewProps['name'], ComponentProps<typeof MaterialIcons>['name']>;
type IconSymbolName = keyof typeof MAPPING;

/**
 * Add your SF Symbols to Material Icons mappings here.
 * - see Material Icons in the [Icons Directory](https://icons.expo.fyi).
 * - see SF Symbols in the [SF Symbols](https://developer.apple.com/sf-symbols/) app.
 */
const MAPPING = {
  'house.fill': 'home',
  'paperplane.fill': 'send',
  'chevron.left.forwardslash.chevron.right': 'code',
  'chevron.right': 'chevron-right',
  'chevron.left': 'chevron-left',
  'line.3.horizontal': 'menu',
  'phone.fill': 'phone',
  /** 新对话 */
  'square.and.pencil': 'post-add',
  'mic.fill': 'mic',
  /** 语音模式切回键盘输入 */
  keyboard: 'keyboard',
  plus: 'add',
  'paperclip': 'attach-file',
  /** PDF / Word 简历 */
  'doc.text.fill': 'description',
  photo: 'photo-camera',
  'briefcase.fill': 'work',
  'play.fill': 'play-arrow',
  'pause.fill': 'pause',
  'chart.line.uptrend.xyaxis': 'show-chart',
  'gearshape.fill': 'settings',
  /** 联系客服 / 帮助 */
  headphones: 'headset',
  'person.crop.circle.fill': 'account-circle',
  /** 刷新 */
  'arrow.clockwise': 'refresh',
} as IconMapping;

/**
 * An icon component that uses native SF Symbols on iOS, and Material Icons on Android and web.
 * This ensures a consistent look across platforms, and optimal resource usage.
 * Icon `name`s are based on SF Symbols and require manual mapping to Material Icons.
 */
export function IconSymbol({
  name,
  size = 24,
  color,
  style,
}: {
  name: IconSymbolName;
  size?: number;
  color: string | OpaqueColorValue;
  style?: StyleProp<TextStyle>;
  weight?: SymbolWeight;
}) {
  return <MaterialIcons color={color} size={size} name={MAPPING[name]} style={style} />;
}
