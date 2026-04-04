import { forwardRef } from 'react';
import { TextInput, type TextInputProps } from 'react-native';

import { APP_FONT_FAMILY } from '@/constants/theme';

/**
 * 与 {@link ThemedText} 使用同一套字体，避免各处 TextInput 漏设 fontFamily。
 */
export const ThemedTextInput = forwardRef<TextInput, TextInputProps>(function ThemedTextInput(
  { style, ...rest },
  ref,
) {
  return <TextInput ref={ref} style={[{ fontFamily: APP_FONT_FAMILY }, style]} {...rest} />;
});
