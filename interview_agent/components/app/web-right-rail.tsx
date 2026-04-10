import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';

import { ThemedText } from '@/components/themed-text';
import { UI } from '@/constants/theme';
import { useThemeColor } from '@/hooks/use-theme-color';
import { fetchInterviewConversations } from '@/lib/api/interviews';
import { getUsername } from '@/lib/auth/session';

const RAIL_W = 320;
/** 近期窗口：约 12 周（更接近 4:3 的整体比例） */
const RECENT_DAYS = 84;

const CELL_H = 16;
const CELL_W = 12; // 横 : 竖 = 3 : 4
const CELL_GAP = 4;

const PHRASES_ZH = [
  '你已经做得很好了，再坚持一下。',
  '别急，慢一点也没关系，稳定最重要。',
  '每一次练习都在变强。',
  '把回答结构先搭起来，再补细节。',
  '先给结论，再给理由，你会更有力量。',
  '今天的你，比昨天更接近目标。',
  '紧张是正常的，把注意力放在问题上。',
  '你可以的，下一题会更顺。',
  '深呼吸，继续。',
  '你正在积累自己的面试“肌肉记忆”。',
];

function pickOne<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function startOfLocalDay(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function toLocalYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

function scoreCellBg(avgScore: number | null): string {
  if (avgScore == null) return 'transparent';
  const s = Math.max(0, Math.min(100, avgScore));
  const t = s / 100;
  const a = 0.12 + t * 0.78; // 0.12 ~ 0.90
  return `rgba(22, 119, 255, ${a.toFixed(3)})`;
}

export function WebRightRail() {
  const border = useThemeColor({}, 'cardBorder');
  const text = useThemeColor({}, 'text');
  const icon = useThemeColor({}, 'icon');
  const tint = useThemeColor({}, 'tint');

  const [bubbleOpen, setBubbleOpen] = useState(false);
  const [phrase, setPhrase] = useState(() => pickOne(PHRASES_ZH));

  const [scoreByDay, setScoreByDay] = useState<Record<string, number>>({});

  const bob = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(bob, { toValue: 1, duration: 2200, useNativeDriver: true }),
        Animated.timing(bob, { toValue: 0, duration: 2200, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [bob]);

  const translateY = useMemo(
    () =>
      bob.interpolate({
        inputRange: [0, 1],
        outputRange: [6, -6],
      }),
    [bob],
  );

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    let cancelled = false;
    void (async () => {
      try {
        const uid = ((await getUsername()) ?? '').trim();
        if (!uid) {
          if (!cancelled) setScoreByDay({});
          return;
        }
        const list = await fetchInterviewConversations(uid);
        const today = startOfLocalDay(new Date());
        const from = new Date(today);
        from.setDate(from.getDate() - (RECENT_DAYS - 1));
        const fromTs = from.getTime();

        const bucket = new Map<string, { sum: number; n: number }>();
        for (const c of list) {
          if (c.completed !== true) continue;
          const s = typeof c.score === 'number' && !Number.isNaN(c.score) ? c.score : null;
          if (s == null) continue;
          const t = Date.parse(c.completedAt || c.updatedAt || c.createdAt) || 0;
          if (t < fromTs) continue;
          const ymd = toLocalYmd(new Date(t));
          const cur = bucket.get(ymd) ?? { sum: 0, n: 0 };
          cur.sum += s;
          cur.n += 1;
          bucket.set(ymd, cur);
        }

        const out: Record<string, number> = {};
        for (const [ymd, v] of bucket.entries()) {
          out[ymd] = v.n > 0 ? v.sum / v.n : 0;
        }
        if (!cancelled) setScoreByDay(out);
      } catch {
        if (!cancelled) setScoreByDay({});
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const scoreHeatmap = useMemo(() => {
    const today = startOfLocalDay(new Date());
    const start = new Date(today);
    start.setDate(start.getDate() - (RECENT_DAYS - 1));

    const days: { ymd: string; avg: number | null }[] = [];
    for (let i = 0; i < RECENT_DAYS; i++) {
      const d = new Date(start);
      d.setDate(d.getDate() + i);
      const ymd = toLocalYmd(d);
      const v = scoreByDay[ymd];
      days.push({ ymd, avg: typeof v === 'number' ? v : null });
    }

    // 周列：从周一开始对齐
    const weekday0Mon = (dt: Date) => (dt.getDay() + 6) % 7; // Mon=0..Sun=6
    const pad = weekday0Mon(start);
    const padded = Array.from({ length: pad }, (_, i) => ({ ymd: `pad-${i}`, avg: null as number | null, pad: true }))
      .concat(days as any);

    const cols: Array<Array<{ key: string; avg: number | null; pad?: boolean }>> = [];
    for (let i = 0; i < padded.length; i += 7) {
      const col = padded.slice(i, i + 7).map((x: any) => ({ key: x.ymd, avg: x.avg, pad: x.pad }));
      while (col.length < 7) col.push({ key: `pad-tail-${i}-${col.length}`, avg: null, pad: true });
      cols.push(col);
    }

    // “转 90 度”：将周列×星期行的网格转置为 星期行×周列
    const rows: Array<Array<{ key: string; avg: number | null; pad?: boolean }>> = [];
    for (let r = 0; r < 7; r++) {
      rows.push(cols.map((c, ci) => ({ ...c[r], key: `${c[r].key}-r${r}-c${ci}` })));
    }
    return { rows };
  }, [scoreByDay]);

  return (
    <View style={[styles.rail, { width: RAIL_W }]}>
      {/* 与主内容一致：标题栏 56 + 页面内边距 16 */}
      <View style={[styles.sticky, { paddingTop: 72 }]}>
        <Pressable
          onHoverIn={() => {
            setPhrase(pickOne(PHRASES_ZH));
            setBubbleOpen(true);
          }}
          onHoverOut={() => setBubbleOpen(false)}
          style={({ pressed }) => [{ opacity: pressed ? 0.92 : 1 }]}>
          <View style={[styles.card, { borderColor: border }]}>
            <Animated.View style={{ transform: [{ translateY }] }}>
              <View style={[styles.avatarRing, { borderColor: tint }]}>
                <Image source={require('@/logo/agent_picture.png')} style={styles.avatarImg} contentFit="cover" transition={120} />
              </View>
            </Animated.View>

            <ThemedText style={[styles.name, { color: text }]}>面试官小智</ThemedText>
            <ThemedText style={[styles.hint, { color: icon }]}>把注意力放在“结构化表达”上</ThemedText>

            {bubbleOpen ? (
              <View style={[styles.bubble, { borderColor: border }]}>
                <View style={styles.bubbleTail} />
                <ThemedText style={[styles.bubbleText, { color: text }]}>{phrase}</ThemedText>
              </View>
            ) : null}
          </View>
        </Pressable>

        <View style={[styles.heatCard, { borderColor: border }]}>
          <ThemedText style={[styles.heatTitle, { color: text }]}>近期面试情况</ThemedText>
          <ThemedText style={[styles.heatSub, { color: icon }]}>每天已完成面试平均分（越蓝越高）</ThemedText>

          <View style={styles.heatGrid}>
            {scoreHeatmap.rows.map((row, ri) => (
              <View key={`row-${ri}`} style={styles.heatRow}>
                {row.map((cell, ci) => (
                  <View
                    key={`${cell.key}-${ci}`}
                    style={[
                      styles.heatCell,
                      {
                        backgroundColor: scoreCellBg(cell.avg),
                        borderColor: cell.avg == null ? 'rgba(100,80,50,0.08)' : 'transparent',
                      },
                    ]}
                  />
                ))}
              </View>
            ))}
          </View>
        </View>
      </View>
    </View>
  );
}

export const WEB_RIGHT_RAIL_WIDTH = RAIL_W;

const styles = StyleSheet.create({
  rail: { flexShrink: 0 },
  sticky: {
    position: 'sticky' as never,
    top: 0,
    paddingRight: 16,
  },
  card: {
    borderWidth: 1,
    borderRadius: UI.radiusLg,
    backgroundColor: 'rgba(255,255,255,0.45)',
    padding: 14,
    alignItems: 'center',
    gap: 8,
  },
  avatarRing: {
    width: 120,
    height: 120,
    borderRadius: 60,
    overflow: 'hidden',
    borderWidth: 1,
    backgroundColor: 'rgba(22,119,255,0.06)',
  },
  avatarImg: { width: '100%', height: '100%' },
  name: { fontSize: 16, fontWeight: '900' },
  hint: { fontSize: 12, lineHeight: 16, textAlign: 'center' },
  bubble: {
    position: 'absolute',
    left: 10,
    right: 10,
    top: 10,
    transform: [{ translateY: -8 }],
    borderWidth: 1,
    borderRadius: UI.radiusLg,
    backgroundColor: 'rgba(255,255,255,0.92)',
    paddingVertical: 10,
    paddingHorizontal: 12,
    shadowColor: '#0f172a',
    shadowOpacity: 0.12,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  bubbleText: { fontSize: 13, lineHeight: 18, fontWeight: '700', textAlign: 'center' },
  bubbleTail: {
    position: 'absolute',
    bottom: -8,
    left: '50%',
    width: 16,
    height: 16,
    backgroundColor: 'rgba(255,255,255,0.92)',
    transform: [{ translateX: -8 }, { rotate: '45deg' }],
  },
  heatCard: {
    marginTop: 14,
    borderWidth: 1,
    borderRadius: UI.radiusLg,
    backgroundColor: 'rgba(255,255,255,0.45)',
    padding: 12,
    gap: 6,
    /** 窄长热力图：卡片随内容自适应，不强制比例 */
    alignSelf: 'stretch',
  },
  heatTitle: { fontSize: 14, fontWeight: '900' },
  heatSub: { fontSize: 12, lineHeight: 16 },
  /** 90° 旋转后：按“行”逐行渲染，更适配窄长形状 */
  heatGrid: { flexDirection: 'column', gap: CELL_GAP, marginTop: 6, alignSelf: 'flex-start' },
  heatRow: { flexDirection: 'row', gap: CELL_GAP },
  heatCell: {
    width: CELL_W,
    height: CELL_H,
    borderRadius: 3,
    borderWidth: 1,
  },
});

