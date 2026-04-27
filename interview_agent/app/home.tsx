import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image } from 'expo-image';
import { Alert, Animated, Easing, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppDrawer, type DrawerItem } from '@/components/app/app-drawer';
import { AppHeader } from '@/components/app/app-header';
import { PageFrame } from '@/components/app/page-frame';
import { WebShell } from '@/components/app/web-shell';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { AppButton } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { getApiBaseUrl } from '@/constants/api';
import { brandHeaderTitleStyle, Colors, UI } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import {
  averageRecentCompletedScoresForRole,
  countCompletedConversationsForRole,
  fetchInterviewConversations,
  getInterviewResumeParams,
} from '@/lib/api/interviews';
import { prefetchUserProfile } from '@/lib/api/user-profile';
import { getAvatarUrl, getInterviewRolePrefs, getMotto, getTargetRoleId, getUsername } from '@/lib/auth/session';
import { getRole, sortRolesByPreference, type RoleId } from '@/lib/content/roles';
import { prefetchInsightCaches } from '@/lib/insight-prefetch';
import { useFocusEffect, useRouter } from 'expo-router';

/** 与登录页统一的奶油色；卡片略提亮以区分层次 */
const CREAM_BG = '#FFF8F0';
const CARD_CREAM = '#FFFBF5';

/** 快速进入面试：主色偏浅、降低饱和度 */
const QUICK_ENTRY_BLUE = '#6EB0F8';

function MarqueeTitle({ text, color }: { text: string; color: string }) {
  const { width } = useWindowDimensions();
  const isWeb = Platform.OS === 'web';
  const trackW = Math.min(520, Math.max(240, Math.round(width * 0.46)));
  /** 文字完全出入屏的额外留白（避免边缘残影） */
  const EDGE_GAP = 24;

  const x = useRef(new Animated.Value(0)).current;
  const animRef = useRef<Animated.CompositeAnimation | null>(null);
  const aliveRef = useRef(true);
  const [textW, setTextW] = useState(0);

  const restart = useCallback(() => {
    animRef.current?.stop();
    if (!isWeb || !text || textW <= 0) {
      x.setValue(0);
      return;
    }
    // 明确规定边界位置（以容器左边缘为 0）：
    // - 起点：文字整体在右侧屏外（从 trackW + EDGE_GAP 开始向左进入）
    // - 终点：文字整体在左侧屏外（滚到 -(textW + EDGE_GAP) 完全消失）
    const startX = trackW + EDGE_GAP;
    const endX = -(textW + EDGE_GAP);

    // 速度：约 70px/s，最短 8s，最长 22s
    const distance = Math.abs(startX - endX);
    const duration = Math.max(8000, Math.min(22000, Math.round((distance / 70) * 1000)));

    const runOnce = () => {
      if (!aliveRef.current) return;
      x.setValue(startX);
      animRef.current = Animated.timing(x, { toValue: endX, duration, easing: Easing.linear, useNativeDriver: true });
      animRef.current.start(({ finished }) => {
        if (!finished || !aliveRef.current) return;
        // 完全消失后立即从右侧重新开始
        setTimeout(() => {
          if (!aliveRef.current) return;
          runOnce();
        }, 0);
      });
    };

    runOnce();
  }, [isWeb, text, textW, trackW, x]);

  useEffect(() => {
    aliveRef.current = true;
    // 首次进入/窗口变化时先把文字放到右侧屏外，避免出现“进来就裁掉一半”的闪烁
    if (isWeb) x.setValue(trackW + EDGE_GAP);
    restart();
    return () => {
      aliveRef.current = false;
      animRef.current?.stop();
    };
  }, [EDGE_GAP, isWeb, restart, trackW, x]);

  return (
    <View style={{ width: trackW, overflow: 'hidden', height: 22, justifyContent: 'center' }}>
      <Animated.View style={{ transform: [{ translateX: x }] }}>
        <ThemedText
          numberOfLines={1}
          onLayout={(e) => {
            const w = e.nativeEvent.layout.width;
            if (Math.abs(w - textW) > 2) setTextW(w);
          }}
          style={{ color, fontWeight: '800', fontSize: 16, lineHeight: 20 }}>
          {text}
        </ThemedText>
      </Animated.View>
    </View>
  );
}

export default function HomeScreen() {
  const router = useRouter();
  const scheme = useColorScheme();
  const palette = Colors[scheme ?? 'light'];
  const { width } = useWindowDimensions();
  const isWide = width >= 860;
  /** Web 宽屏为常驻侧边栏，不需要左上角抽屉按钮 */
  const showWebSidebar = Platform.OS === 'web' && width >= 980;

  const [drawerOpen, setDrawerOpen] = useState(false);

  const [targetRoleId, setTargetRoleId] = useState<RoleId>('java_backend');
  const [targetRoleName, setTargetRoleName] = useState<string>('Java 后端工程师');
  const [recentScoreLabel, setRecentScoreLabel] = useState<string>('—');
  /** 目标岗位下已完成面试场数 */
  const [completedForTargetRole, setCompletedForTargetRole] = useState<number | null>(null);
  const [avatarUri, setAvatarUri] = useState<string | null>(null);
  const [motto, setMotto] = useState<string>('保持稳定输出，持续变强。');
  const [primaryRoleId, setPrimaryRoleId] = useState<string>('');
  const [secondaryRoleId, setSecondaryRoleId] = useState<string>('');

  const interviewNavLock = useRef(false);
  /** 已登录用户进入首页后预拉一次个人资料，减轻「个人中心」首屏等待 */
  const profilePrefetched = useRef(false);
  const openInterviewForRole = useCallback(
    async (rid: RoleId) => {
      if (interviewNavLock.current) return;
      interviewNavLock.current = true;
      try {
        const uid = (await getUsername())?.trim() ?? '';
        const p = await getInterviewResumeParams(uid, rid);
        router.push({
          pathname: '/interview',
          params: p.conversationId
            ? { roleId: p.roleId, conversationId: p.conversationId }
            : { roleId: p.roleId },
        });
      } finally {
        setTimeout(() => {
          interviewNavLock.current = false;
        }, 500);
      }
    },
    [router],
  );

  const loadPersonalized = useCallback(async () => {
    let scoreRole: RoleId = 'java_backend';
    try {
      const tid = await getTargetRoleId();
      const rid = ((tid as string) || 'java_backend') as RoleId;
      scoreRole = rid;
      setTargetRoleId(rid);
      setTargetRoleName(getRole(rid).name);
    } catch {
      setTargetRoleId('java_backend');
      setTargetRoleName(getRole('java_backend').name);
    }

    try {
      const av = (await getAvatarUrl())?.trim();
      setAvatarUri(av && av.length > 0 ? av : null);
    } catch {
      setAvatarUri(null);
    }

    try {
      const m = (await getMotto())?.trim();
      if (m) setMotto(m);
    } catch {
      /* ignore */
    }

    try {
      const rp = await getInterviewRolePrefs();
      setPrimaryRoleId(rp.primaryRoleId ?? '');
      setSecondaryRoleId(rp.secondaryRoleId ?? '');
    } catch {
      setPrimaryRoleId('');
      setSecondaryRoleId('');
    }

    const base = getApiBaseUrl();
    const uid = (await getUsername())?.trim();
    if (!base || !uid) {
      setRecentScoreLabel('—');
      setCompletedForTargetRole(null);
      return;
    }

    if (!profilePrefetched.current) {
      profilePrefetched.current = true;
      void prefetchUserProfile(uid);
    }

    try {
      const list = await fetchInterviewConversations(uid);
      setCompletedForTargetRole(countCompletedConversationsForRole(list, scoreRole));
      const recent = averageRecentCompletedScoresForRole(list, scoreRole, 3);
      if (recent != null) {
        const rounded = Number.isInteger(recent) ? String(recent) : String(Math.round(recent * 10) / 10);
        setRecentScoreLabel(rounded);
      } else {
        setRecentScoreLabel('暂无');
      }
    } catch {
      setRecentScoreLabel('—');
      setCompletedForTargetRole(null);
    }
  }, []);

  useEffect(() => {
    loadPersonalized();
  }, [loadPersonalized]);

  /** 进入首页后后台预取能力总评 / 报告 / 个性化提升，与登录页预取互补（含冷却） */
  useEffect(() => {
    void (async () => {
      const uid = (await getUsername())?.trim();
      if (uid) prefetchInsightCaches(uid);
    })();
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadPersonalized();
    }, [loadPersonalized]),
  );

  const drawerItems = useMemo(
    (): DrawerItem[] => [
      { key: 'home', label: '首页', icon: 'house.fill', onPress: () => router.replace('/home') },
      { key: 'roles', label: '岗位选择', icon: 'briefcase.fill', onPress: () => router.push('/roles') },
      { key: 'start', label: '开始面试', icon: 'play.fill', onPress: () => router.push('/roles') },
      { key: 'history', label: '历史记录', icon: 'chart.line.uptrend.xyaxis', onPress: () => router.push('/history') },
      { key: 'growth', label: '能力总评', icon: 'paperplane.fill', onPress: () => router.push('/growth') },
      { key: 'learn', label: '个性化提升', icon: 'paperclip', onPress: () => router.push('/learn') },
      { key: 'custom', label: '定制面试官', icon: 'sparkles', onPress: () => router.push('/custom-interviewer' as never) },
      { key: 'profile', label: '个人中心', icon: 'person.crop.circle.fill', onPress: () => router.push('/profile') },
    ],
    [router],
  );

  const drawerSections = useMemo(() => {
    const wrap = (it: DrawerItem) => ({
      ...it,
      onPress: () => {
        setDrawerOpen(false);
        it.onPress();
      },
    });
    const serviceRows: DrawerItem[] = [
      {
        key: 'settings',
        label: '设置',
        icon: 'gearshape.fill',
        onPress: () => router.push('/profile'),
      },
      {
        key: 'support',
        label: '联系客服',
        icon: 'headphones',
        onPress: () => {
          Alert.alert(
            '联系客服',
            '如有使用问题或建议，可前往「个人中心」管理账号与面试偏好；也可通过应用商店评价留言，我们会尽快查看。',
            [{ text: '知道了' }],
          );
        },
      },
    ];
    return [
      { title: '面试', items: drawerItems.slice(0, 4).map(wrap) },
      { title: '分析与个人', items: drawerItems.slice(4).map(wrap) },
      { title: '服务', items: serviceRows.map(wrap) },
    ];
  }, [drawerItems, router]);

  const cardChrome = useMemo(
    () => [styles.cardSurface, { borderColor: palette.cardBorder, backgroundColor: CARD_CREAM }],
    [palette.cardBorder],
  );

  const rolesOrderedForHome = useMemo(() => {
    const ordered = sortRolesByPreference(targetRoleId);
    const preferred = primaryRoleId ? ordered.find((r) => r.id === primaryRoleId) : null;
    const secondary = secondaryRoleId ? ordered.find((r) => r.id === secondaryRoleId) : null;

    /** 首页岗位选择：只展示个人中心选择的两个面试官卡片（主/副）；允许只选一个；去重 */
    const picked = [preferred, secondary].filter(Boolean) as typeof ordered;
    const deduped = picked.filter((r, i, arr) => arr.findIndex((x) => x.id === r.id) === i);
    return deduped;
  }, [primaryRoleId, secondaryRoleId, targetRoleId]);

  return (
    <ThemedView style={[styles.container, { backgroundColor: CREAM_BG }]}>
      <SafeAreaView style={[styles.container, { backgroundColor: CREAM_BG }]} edges={['top']}>
        <AppHeader
          title={Platform.OS === 'web' ? <MarqueeTitle text={motto} color={palette.text} /> : '面面小智'}
          leading={showWebSidebar ? 'none' : 'menu'}
          onPressMenu={showWebSidebar ? undefined : () => setDrawerOpen(true)}
          titleStyle={brandHeaderTitleStyle}
          right={
            <Pressable
              onPress={() => router.push('/profile')}
              hitSlop={12}
              style={({ pressed }) => [
                styles.headerProfileHit,
                { opacity: pressed ? 0.72 : 1 },
              ]}>
              {avatarUri ? (
                <View style={[styles.headerAvatarRing, { borderColor: palette.tint }]}>
                  <Image source={{ uri: avatarUri }} style={styles.headerAvatarImg} contentFit="cover" />
                </View>
              ) : (
                <IconSymbol name="person.crop.circle.fill" size={22} color={palette.icon} />
              )}
            </Pressable>
          }
        />

        <WebShell>
          <ScrollView contentContainerStyle={[styles.body, { backgroundColor: CREAM_BG }]}>
            <PageFrame gap={20}>
              {Platform.OS !== 'web' ? (
                <>
                  <Card style={[styles.hero, styles.cardShadow, ...cardChrome]}>
                    <CardHeader>
                      <ThemedText type="subtitle" style={[styles.homeSectionHeading, styles.homeSectionHeadingShadow]}>
                        欢迎回来
                      </ThemedText>
                      <ThemedText style={[styles.homeSectionSubtitle, { color: palette.icon }]}>
                        随时可用的AI面试教练，助你提升求职竞争力
                      </ThemedText>
                    </CardHeader>
                    <CardBody style={{ paddingTop: 0 }}>
                      <View style={styles.personalRow}>
                        <View style={[styles.personalCellBase, styles.personalCellTarget]}>
                          <ThemedText style={[styles.personalLabel, { color: palette.icon }]}>目标岗位</ThemedText>
                          <ThemedText numberOfLines={2} style={[styles.personalValue, { color: palette.text }]}>
                            {targetRoleName}
                          </ThemedText>
                        </View>
                        <View style={[styles.personalDivider, { backgroundColor: palette.cardBorder }]} />
                        <View style={[styles.personalCellBase, styles.personalCellMetric]}>
                          <ThemedText style={[styles.personalLabel, { color: palette.icon }]}>近期得分</ThemedText>
                          <View style={styles.scoreLine}>
                            <ThemedText style={[styles.personalValue, { color: palette.text }]}>
                              {recentScoreLabel}
                              {recentScoreLabel !== '—' && recentScoreLabel !== '暂无' ? (
                                <ThemedText style={{ color: palette.icon, fontSize: 14, fontWeight: '600' }}> 分</ThemedText>
                              ) : null}
                            </ThemedText>
                          </View>
                        </View>
                        <View style={[styles.personalDivider, { backgroundColor: palette.cardBorder }]} />
                        <View style={[styles.personalCellBase, styles.personalCellMetric]}>
                          <ThemedText style={[styles.personalLabel, { color: palette.icon }]}>已完成面试</ThemedText>
                          <ThemedText style={[styles.personalValue, { color: palette.text }]}>
                            {completedForTargetRole === null ? '—' : `${completedForTargetRole} 场`}
                          </ThemedText>
                        </View>
                      </View>
                    </CardBody>
                  </Card>

                  <Card style={[styles.card, styles.cardShadow, ...cardChrome]}>
                    <CardHeader>
                      <ThemedText
                        type="subtitle"
                        style={[styles.homeSectionHeading, styles.homeSectionHeadingShadow, { color: palette.text }]}>
                        岗位选择
                      </ThemedText>
                      <ThemedText style={[styles.homeSectionSubtitle, { color: palette.icon }]}>
                        选择岗位进入对应题库与评估标准
                      </ThemedText>
                    </CardHeader>
                    <CardBody>
                      {rolesOrderedForHome.length === 0 ? (
                        <View style={{ gap: 10 }}>
                          <ThemedText style={{ color: palette.icon, fontSize: 13, lineHeight: 18 }}>
                            还未在「个人中心」选择主/副面试官岗位。
                          </ThemedText>
                          <View style={{ alignItems: 'flex-start' }}>
                            <AppButton title="去个人中心选择" onPress={() => router.push('/profile')} />
                          </View>
                        </View>
                      ) : (
                        <View style={styles.roleList}>
                          {rolesOrderedForHome.map((r) => (
                            <Pressable
                              key={r.id}
                              onPress={() => void openInterviewForRole(r.id)}
                              style={({ pressed }) => [
                                styles.roleRow,
                                {
                                  borderColor: palette.cardBorder,
                                  backgroundColor: CREAM_BG,
                                  transform: [{ translateY: pressed ? 0 : -0.5 }],
                                  shadowOpacity: pressed ? 0.02 : 0.06,
                                },
                              ]}>
                              <View style={styles.roleRowTop}>
                                <View style={styles.roleTextCol}>
                                  <ThemedText type="defaultSemiBold">{r.name}</ThemedText>
                                  <ThemedText style={[styles.roleSubtitle, { color: palette.icon }]}>{r.subtitle}</ThemedText>
                                </View>
                                <View style={styles.roleEntryBtnWrap}>
                                  <AppButton
                                    title="进入面试"
                                    onPress={() => void openInterviewForRole(r.id)}
                                    style={{ backgroundColor: QUICK_ENTRY_BLUE }}
                                  />
                                </View>
                              </View>
                              <ScrollView
                                horizontal
                                showsHorizontalScrollIndicator={false}
                                style={styles.tagRowBelow}
                                contentContainerStyle={styles.tagRowBelowContent}>
                                {r.coreStacks.slice(0, 4).map((t) => (
                                  <View
                                    key={t}
                                    style={[
                                      styles.tag,
                                      styles.tagCompact,
                                      { backgroundColor: 'rgba(22,119,255,0.10)', borderColor: 'rgba(22,119,255,0.25)' },
                                    ]}>
                                    <ThemedText style={{ color: palette.tint, fontSize: 11, fontWeight: '700' }}>{t}</ThemedText>
                                  </View>
                                ))}
                              </ScrollView>
                            </Pressable>
                          ))}
                        </View>
                      )}
                    </CardBody>
                  </Card>

                  <Card style={[styles.card, styles.cardShadow, ...cardChrome]}>
                    <CardHeader>
                      <ThemedText
                        type="subtitle"
                        style={[styles.homeSectionHeading, styles.homeSectionHeadingShadow, { color: palette.text }]}>
                        快捷入口
                      </ThemedText>
                      <ThemedText style={[styles.homeSectionSubtitle, { color: palette.icon }]}>
                        历史、成长、提升计划一站式
                      </ThemedText>
                    </CardHeader>
                    <CardBody>
                      <View style={styles.quickGrid}>
                        {[
                          { label: '历史面试记录', to: '/history' },
                          { label: '能力总评', to: '/growth' },
                          { label: '个性化学习提升', to: '/learn' },
                          { label: '定制面试官', to: '/custom-interviewer' },
                        ].map((x) => (
                          <Pressable
                            key={x.label}
                            onPress={() => router.push(x.to as never)}
                            style={({ pressed }) => [
                              styles.quickTile,
                              {
                                backgroundColor: pressed ? palette.tint : CREAM_BG,
                                borderColor: palette.cardBorder,
                              },
                            ]}>
                            {({ pressed }) => (
                              <ThemedText style={{ color: pressed ? '#fff' : palette.text, fontWeight: '800' }}>
                                {x.label}
                              </ThemedText>
                            )}
                          </Pressable>
                        ))}
                      </View>
                    </CardBody>
                  </Card>
                </>
              ) : (
                <View style={[styles.grid, isWide ? styles.gridWide : null]}>
                  <View style={[styles.heroStack, isWide && styles.heroStackWide]}>
                    <Card style={[styles.hero, styles.cardShadow, ...cardChrome]}>
                <CardHeader>
                  <ThemedText type="subtitle" style={[styles.homeSectionHeading, styles.homeSectionHeadingShadow]}>
                    欢迎回来
                  </ThemedText>
                  <ThemedText style={[styles.homeSectionSubtitle, { color: palette.icon }]}>
                    随时可用的AI面试教练，助你提升求职竞争力
                  </ThemedText>
                </CardHeader>
                <CardBody style={{ paddingTop: 0 }}>
                  <View style={styles.personalRow}>
                    <View style={[styles.personalCellBase, styles.personalCellTarget]}>
                      <ThemedText style={[styles.personalLabel, { color: palette.icon }]}>目标岗位</ThemedText>
                      <ThemedText numberOfLines={2} style={[styles.personalValue, { color: palette.text }]}>
                        {targetRoleName}
                      </ThemedText>
                    </View>
                    <View style={[styles.personalDivider, { backgroundColor: palette.cardBorder }]} />
                    <View style={[styles.personalCellBase, styles.personalCellMetric]}>
                      <ThemedText style={[styles.personalLabel, { color: palette.icon }]}>近期得分</ThemedText>
                      <View style={styles.scoreLine}>
                        <ThemedText style={[styles.personalValue, { color: palette.text }]}>
                          {recentScoreLabel}
                          {recentScoreLabel !== '—' && recentScoreLabel !== '暂无' ? (
                            <ThemedText style={{ color: palette.icon, fontSize: 14, fontWeight: '600' }}> 分</ThemedText>
                          ) : null}
                        </ThemedText>
                      </View>
                    </View>
                    <View style={[styles.personalDivider, { backgroundColor: palette.cardBorder }]} />
                    <View style={[styles.personalCellBase, styles.personalCellMetric]}>
                      <ThemedText style={[styles.personalLabel, { color: palette.icon }]}>已完成面试</ThemedText>
                      <ThemedText style={[styles.personalValue, { color: palette.text }]}>
                        {completedForTargetRole === null ? '—' : `${completedForTargetRole} 场`}
                      </ThemedText>
                    </View>
                  </View>
                </CardBody>
              </Card>

              <Card style={[styles.card, styles.cardShadow, ...cardChrome]}>
                <CardHeader>
                  <ThemedText
                    type="subtitle"
                    style={[styles.homeSectionHeading, styles.homeSectionHeadingShadow, { color: palette.text }]}>
                    岗位选择
                  </ThemedText>
                  <ThemedText style={[styles.homeSectionSubtitle, { color: palette.icon }]}>
                    选择岗位进入对应题库与评估标准
                  </ThemedText>
                </CardHeader>
                <CardBody>
                  {rolesOrderedForHome.length === 0 ? (
                    <View style={{ gap: 10 }}>
                      <ThemedText style={{ color: palette.icon, fontSize: 13, lineHeight: 18 }}>
                        还未在「个人中心」选择主/副面试官岗位。
                      </ThemedText>
                      <View style={{ alignItems: 'flex-start' }}>
                        <AppButton title="去个人中心选择" onPress={() => router.push('/profile')} />
                      </View>
                    </View>
                  ) : (
                    <View style={styles.roleList}>
                      {rolesOrderedForHome.map((r) => (
                        <Pressable
                          key={r.id}
                          onPress={() => void openInterviewForRole(r.id)}
                          style={({ pressed }) => [
                            styles.roleRow,
                            {
                              borderColor: palette.cardBorder,
                              backgroundColor: CREAM_BG,
                              transform: [{ translateY: pressed ? 0 : -0.5 }],
                              shadowOpacity: pressed ? 0.02 : 0.06,
                            },
                          ]}>
                          <View style={styles.roleRowTop}>
                            <View style={styles.roleTextCol}>
                              <ThemedText type="defaultSemiBold">{r.name}</ThemedText>
                              <ThemedText style={[styles.roleSubtitle, { color: palette.icon }]}>{r.subtitle}</ThemedText>
                            </View>
                            <View style={styles.roleEntryBtnWrap}>
                              <AppButton
                                title="进入面试"
                                onPress={() => void openInterviewForRole(r.id)}
                                style={{ backgroundColor: QUICK_ENTRY_BLUE }}
                              />
                            </View>
                          </View>
                          <ScrollView
                            horizontal
                            showsHorizontalScrollIndicator={false}
                            style={styles.tagRowBelow}
                            contentContainerStyle={styles.tagRowBelowContent}>
                            {r.coreStacks.slice(0, 4).map((t) => (
                              <View
                                key={t}
                                style={[
                                  styles.tag,
                                  styles.tagCompact,
                                  { backgroundColor: 'rgba(22,119,255,0.10)', borderColor: 'rgba(22,119,255,0.25)' },
                                ]}>
                                <ThemedText style={{ color: palette.tint, fontSize: 11, fontWeight: '700' }}>{t}</ThemedText>
                              </View>
                            ))}
                          </ScrollView>
                        </Pressable>
                      ))}
                    </View>
                  )}
                </CardBody>
              </Card>
            </View>

            <Card style={[styles.card, styles.cardShadow, ...cardChrome]}>
              <CardHeader>
                <ThemedText
                  type="subtitle"
                  style={[styles.homeSectionHeading, styles.homeSectionHeadingShadow, { color: palette.text }]}>
                  快捷入口
                </ThemedText>
                <ThemedText style={[styles.homeSectionSubtitle, { color: palette.icon }]}>
                  历史、成长、提升计划一站式
                </ThemedText>
              </CardHeader>
              <CardBody>
                <View style={styles.quickGrid}>
                  {[
                    { label: '历史面试记录', to: '/history' },
                    { label: '能力总评', to: '/growth' },
                    { label: '个性化学习提升', to: '/learn' },
                    { label: '定制面试官', to: '/custom-interviewer' },
                  ].map((x) => (
                    <Pressable
                      key={x.label}
                      onPress={() => router.push(x.to as never)}
                      style={({ pressed }) => [
                        styles.quickTile,
                        {
                          backgroundColor: pressed ? palette.tint : CREAM_BG,
                          borderColor: palette.cardBorder,
                        },
                      ]}>
                      {({ pressed }) => (
                        <ThemedText style={{ color: pressed ? '#fff' : palette.text, fontWeight: '800' }}>
                          {x.label}
                        </ThemedText>
                      )}
                    </Pressable>
                  ))}
                </View>
              </CardBody>
            </Card>
            </View>
              )}
            </PageFrame>
          </ScrollView>
        </WebShell>
      </SafeAreaView>

      <AppDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} title="面面小智" sections={drawerSections} />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  headerProfileHit: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerAvatarRing: {
    width: 34,
    height: 34,
    borderRadius: 17,
    overflow: 'hidden',
    borderWidth: 1,
  },
  headerAvatarImg: { width: '100%', height: '100%' },
  body: { padding: 16, paddingBottom: 24 },
  grid: { gap: 12 },
  gridWide: { flexDirection: 'row', flexWrap: 'wrap' },
  /** 欢迎卡片与下方主按钮在宽屏下同列，避免按钮被挤到下一列空白处 */
  heroStack: { gap: 12, width: '100%' },
  heroStackWide: { flexGrow: 1, minWidth: 360 },
  cardSurface: {
    borderWidth: 1,
  },
  /** 首页主卡片：略强于全局 UI.shadow，增强层次 */
  cardShadow: {
    shadowColor: '#1e293b',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.14,
    shadowRadius: 18,
    elevation: 10,
  },
  hero: { borderRadius: UI.radiusLg, flexGrow: 1, minWidth: 360 },
  /** 与原顶栏标题一致（20 / subtitle） */
  homeSectionHeading: { lineHeight: 24 },
  /** 区块标题轻微阴影，增强层次（奶油底上略压深边） */
  homeSectionHeadingShadow: {
    textShadowColor: 'rgba(15, 23, 42, 0.22)',
    textShadowOffset: { width: 0, height: 1.5 },
    textShadowRadius: 3,
  },
  /** 区块标题下灰色说明：略小于正文 */
  homeSectionSubtitle: { fontSize: 13, lineHeight: 20 },
  personalRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    paddingVertical: 4,
  },
  /** 三列宽 3 : 2 : 2 */
  personalCellBase: { minWidth: 0, gap: 6, justifyContent: 'center' },
  personalCellTarget: { flex: 3 },
  personalCellMetric: { flex: 2 },
  personalDivider: { width: StyleSheet.hairlineWidth, marginHorizontal: 8 },
  personalLabel: { fontSize: 12, fontWeight: '600' },
  personalValue: { fontSize: 16, fontWeight: '800' },
  scoreLine: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap' },
  roleList: { gap: 10 },
  /** 上：文案 + 进入面试；下：整行标签（避免与按钮同列被裁切） */
  roleRow: {
    flexDirection: 'column',
    gap: 8,
    alignItems: 'stretch',
    borderWidth: 1,
    borderRadius: UI.radiusLg,
    padding: 12,
  },
  roleRowTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    width: '100%',
  },
  roleTextCol: { flex: 1, minWidth: 0, gap: 4 },
  /** 岗位副标题（工程化/性能…）略小于正文 */
  roleSubtitle: { fontSize: 12, lineHeight: 18 },
  roleEntryBtnWrap: { flexShrink: 0, alignSelf: 'flex-start', marginTop: 10 },
  /** 标签在按钮下方占满宽，单行略小字号；极窄屏可横滑 */
  tagRowBelow: { width: '100%', flexGrow: 0 },
  tagRowBelowContent: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 2, paddingRight: 2 },
  tag: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    flexShrink: 0,
  },
  tagCompact: { paddingHorizontal: 7, paddingVertical: 3 },
  card: { borderRadius: UI.radiusLg, minWidth: 360, flexGrow: 1 },
  quickGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  quickTile: {
    width: '48%',
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: UI.radiusLg,
    borderWidth: 1,
    justifyContent: 'center',
  },
});
