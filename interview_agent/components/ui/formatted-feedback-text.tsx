import { StyleSheet, View, type StyleProp, type TextStyle } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { splitBoldSegments } from '@/lib/format-assistant-display';

const PARAGRAPH_GAP = 10;

type Props = {
  text: string;
  style?: StyleProp<TextStyle>;
};

function trimEndOnly(s: string): string {
  return s.replace(/\s+$/, '');
}

function renderParagraph(p: string, style: StyleProp<TextStyle>, key: number) {
  const body = trimEndOnly(p);
  if (!body.replace(/\s/g, '')) return null;
  const segments = splitBoldSegments(body);
  const hasBold = segments.some((s) => s.bold && s.text.length > 0);
  if (!hasBold) {
    return (
      <ThemedText key={key} style={style}>
        {body}
      </ThemedText>
    );
  }
  return (
    <ThemedText key={key} style={style}>
      {segments.map((seg, i) =>
        seg.bold && seg.text.length > 0 ? (
          <ThemedText key={i} style={[style, styles.boldSeg]}>
            {seg.text}
          </ThemedText>
        ) : (
          seg.text
        ),
      )}
    </ThemedText>
  );
}

/**
 * 多段展示；段内去掉 # / 列表符 / 代码围栏等 markdown，**关键词** 保留为加粗。
 */
export function FormattedFeedbackText({ text, style }: Props) {
  const raw = String(text ?? '');
  const body = trimEndOnly(raw);
  if (!body.replace(/\s/g, '')) return null;
  const paragraphs = body.split(/\n\s*\n/).filter((p) => p.replace(/\s/g, '').length > 0);
  if (paragraphs.length <= 1) {
    return renderParagraph(body, style, 0);
  }
  return (
    <View style={styles.wrap}>
      {paragraphs.map((p, i) => renderParagraph(p, style, i))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignSelf: 'stretch', gap: PARAGRAPH_GAP },
  boldSeg: { fontWeight: '700' },
});
