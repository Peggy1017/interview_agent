import React from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { FormattedFeedbackText } from '@/components/ui/formatted-feedback-text';

export type PracticeOverallFeedbackFields = {
  overallFeedback: string;
  overallSummary?: string | null;
  overallTechnical?: string | null;
  overallNonTechnical?: string | null;
};

type Palette = { text: string; icon: string };

/**
 * 综合得分下方总评：新数据为三段（总结 / 技术分析 / 非技术分析）；旧数据仅 overallFeedback。
 */
export function LearnPracticeOverallFeedbackSections({
  data,
  palette,
}: {
  data: PracticeOverallFeedbackFields;
  palette: Palette;
}) {
  const sum = (data.overallSummary ?? '').trim();
  const tech = (data.overallTechnical ?? '').trim();
  const soft = (data.overallNonTechnical ?? '').trim();
  const legacy = (data.overallFeedback ?? '').trim();
  const structured = Boolean(sum || tech || soft);

  if (!structured && legacy) {
    return (
      <FormattedFeedbackText text={legacy} style={[styles.body, { color: palette.text, lineHeight: 24 }]} />
    );
  }

  if (!structured && !legacy) {
    return <ThemedText style={{ color: palette.icon }}>暂无总评。</ThemedText>;
  }

  return (
    <View style={styles.wrap}>
      <View style={styles.block}>
        <ThemedText style={[styles.sectionTitle, { color: palette.icon }]}>总结</ThemedText>
        <FormattedFeedbackText
          text={sum || '—'}
          style={[styles.body, { color: palette.text, lineHeight: 24 }]}
        />
      </View>
      <View style={styles.block}>
        <ThemedText style={[styles.sectionTitle, { color: palette.icon }]}>技术分析</ThemedText>
        <FormattedFeedbackText
          text={tech || '—'}
          style={[styles.body, { color: palette.text, lineHeight: 24 }]}
        />
      </View>
      <View style={styles.block}>
        <ThemedText style={[styles.sectionTitle, { color: palette.icon }]}>非技术分析</ThemedText>
        <FormattedFeedbackText
          text={soft || '—'}
          style={[styles.body, { color: palette.text, lineHeight: 24 }]}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 16, alignSelf: 'stretch' },
  block: { gap: 6 },
  sectionTitle: { fontSize: 13, fontWeight: '800' },
  body: { fontSize: 15 },
});
