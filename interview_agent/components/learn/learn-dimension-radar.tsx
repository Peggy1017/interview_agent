import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Line, Polygon, Text as SvgText, TSpan } from 'react-native-svg';

import { ThemedText } from '@/components/themed-text';
import { APP_FONT_FAMILY } from '@/constants/theme';

type Axis = { label: string; score: number };

type Props = {
  title: string;
  axes: Axis[];
  /** 绘图区域边长 */
  size?: number;
  strokeColor?: string;
  fillColor?: string;
  /** 无数据时淡化展示 */
  dimmed?: boolean;
  /** 弹窗并排等场景：收紧标题与外边距，避免总高度过大 */
  compact?: boolean;
};

const GRID_LEVELS = [0.25, 0.5, 0.75, 1];

function polar(cx: number, cy: number, r: number, angleRad: number) {
  return {
    x: cx + r * Math.cos(angleRad),
    y: cy + r * Math.sin(angleRad),
  };
}

export function LearnDimensionRadar({
  title,
  axes,
  size = 260,
  strokeColor = '#6EB0F8',
  fillColor = 'rgba(110, 176, 248, 0.28)',
  dimmed = false,
  compact = false,
}: Props) {
  const n = Math.max(3, axes.length);
  const cx = size / 2;
  const cy = size / 2;
  /** 略缩小数据半径，为轴旁「维度名+分数」两行留出边距 */
  const R = size * (compact ? 0.28 : 0.3);
  /** 文本块中心所在圆半径（维度名与分数叠在轴方向外侧） */
  const labelR = R + (compact ? 30 : 36);

  const angles = useMemo(
    () => Array.from({ length: n }, (_, i) => -Math.PI / 2 + (2 * Math.PI * i) / n),
    [n],
  );

  const dataPoly = useMemo(() => {
    const pts = axes.map((a, i) => {
      const t = Math.max(0, Math.min(100, a.score)) / 100;
      const ang = angles[i] ?? 0;
      const p = polar(cx, cy, R * t, ang);
      return `${p.x},${p.y}`;
    });
    return pts.join(' ');
  }, [angles, axes, cx, cy, R]);

  const axisLines = angles.map((ang, i) => {
    const outer = polar(cx, cy, R, ang);
    return (
      <Line
        key={`ax-${i}`}
        x1={cx}
        y1={cy}
        x2={outer.x}
        y2={outer.y}
        stroke={dimmed ? 'rgba(100,100,100,0.2)' : 'rgba(30,41,59,0.18)'}
        strokeWidth={1}
      />
    );
  });

  const grids = GRID_LEVELS.map((lv, gi) => {
    const pts = angles
      .map((ang) => {
        const p = polar(cx, cy, R * lv, ang);
        return `${p.x},${p.y}`;
      })
      .join(' ');
    return (
      <Polygon
        key={`g-${gi}`}
        points={pts}
        fill="none"
        stroke={dimmed ? 'rgba(100,100,100,0.12)' : 'rgba(30,41,59,0.1)'}
        strokeWidth={1}
      />
    );
  });

  const labelFill = dimmed ? 'rgba(100,100,100,0.5)' : 'rgba(30,41,59,0.82)';
  const scoreFill = dimmed ? 'rgba(100,100,100,0.55)' : strokeColor;

  /** 轴旁两行文字会超出 0..size，用 viewBox 负边距避免顶部/左右被裁切（如「准确」「语言流畅」） */
  const viewBleed = Math.max(14, Math.round(size * 0.09));

  const labels = axes.map((a, i) => {
    const ang = angles[i] ?? 0;
    const p = polar(cx, cy, labelR, ang);
    const maxChars = compact ? 8 : 10;
    const labelText = a.label.length > maxChars ? `${a.label.slice(0, maxChars - 1)}…` : a.label;
    const scoreText = String(Math.round(Math.max(0, Math.min(100, a.score))));
    const fsLabel = compact ? 12 : 14;
    const fsScore = compact ? 15 : 17;
    return (
      <SvgText
        key={`lb-${i}`}
        x={p.x}
        y={p.y}
        textAnchor="middle"
        alignmentBaseline="middle"
        fontFamily={APP_FONT_FAMILY}>
        <TSpan x={p.x} dy={compact ? -6 : -8} fill={labelFill} fontSize={fsLabel} fontWeight="800">
          {labelText}
        </TSpan>
        <TSpan x={p.x} dy={compact ? 13 : 16} fill={scoreFill} fontSize={fsScore} fontWeight="900">
          {scoreText}
        </TSpan>
      </SvgText>
    );
  });

  return (
    <View style={[styles.wrap, compact && styles.wrapCompact]}>
      <ThemedText
        type="defaultSemiBold"
        style={[styles.title, compact && styles.titleCompact, dimmed && styles.dimText]}>
        {title}
      </ThemedText>
      <Svg
        width={size}
        height={size}
        viewBox={`${-viewBleed} ${-viewBleed} ${size + 2 * viewBleed} ${size + 2 * viewBleed}`}
        preserveAspectRatio="xMidYMid meet"
        style={[styles.svg, styles.svgOverflow]}>
        {grids}
        {axisLines}
        <Circle
          cx={cx}
          cy={cy}
          r={3}
          fill={dimmed ? 'rgba(100,100,100,0.25)' : strokeColor}
        />
        <Polygon
          points={dataPoly}
          fill={dimmed ? 'rgba(150,150,150,0.12)' : fillColor}
          stroke={dimmed ? 'rgba(150,150,150,0.35)' : strokeColor}
          strokeWidth={2}
        />
        {labels}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    marginBottom: 12,
  },
  wrapCompact: {
    marginBottom: 0,
  },
  title: { marginBottom: 8, fontSize: 15, fontWeight: '800' },
  titleCompact: { marginBottom: 4, fontSize: 13, fontWeight: '800' },
  svg: { alignSelf: 'center' },
  svgOverflow: { overflow: 'visible' as const },
  dimText: { opacity: 0.55 },
});
