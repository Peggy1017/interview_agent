import React from 'react';
import { StyleSheet, View, type StyleProp, type TextStyle } from 'react-native';

import { ThemedText } from '@/components/themed-text';

const PARAGRAPH_GAP = 10;

type Props = {
  text: string;
  style?: StyleProp<TextStyle>;
};

/**
 * 将模型返回的文本按空行拆成多段展示，段内仍保留单行换行（\n），便于阅读长反馈。
 */
function trimEndOnly(s: string): string {
  return s.replace(/\s+$/, '');
}

export function FormattedFeedbackText({ text, style }: Props) {
  const raw = String(text ?? '');
  const body = trimEndOnly(raw);
  if (!body.replace(/\s/g, '')) return null;
  const paragraphs = body.split(/\n\s*\n/).filter((p) => p.replace(/\s/g, '').length > 0);
  if (paragraphs.length <= 1) {
    return <ThemedText style={style}>{body}</ThemedText>;
  }
  return (
    <View style={styles.wrap}>
      {paragraphs.map((p, i) => (
        <ThemedText key={i} style={style}>
          {trimEndOnly(p)}
        </ThemedText>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignSelf: 'stretch', gap: PARAGRAPH_GAP },
});
