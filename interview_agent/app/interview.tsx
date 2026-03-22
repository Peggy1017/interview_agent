import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  FlatList,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app/app-header';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Colors, UI } from '@/constants/theme';
import { useAudioRecorder } from '@/hooks/use-audio-recorder';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { getApiBaseUrl, getDefaultAiId } from '@/constants/api';
import { streamInterviewAssistantReply } from '@/lib/agent/interview-agent';
import { getInterviewPrefs, getUsername } from '@/lib/auth/session';
import type { ChatMessage } from '@/lib/chat/types';
import { transcribeAudio } from '@/lib/audio/openai-transcribe';
import { getRole, type RoleId } from '@/lib/content/roles';
import { buildNextAssistantTurn, createInitialEngineState, type EngineState } from '@/lib/interview/engine';
import { useLocalSearchParams, useRouter } from 'expo-router';

type MessageRow = { id: string; role: 'user' | 'assistant'; content: string; thinking?: string };

function mkId() {
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

/** AI 等待回复时的三点呼吸动画 */
function ThinkingDots({ color }: { color: string }) {
  const o1 = useRef(new Animated.Value(0.35)).current;
  const o2 = useRef(new Animated.Value(0.35)).current;
  const o3 = useRef(new Animated.Value(0.35)).current;
  useEffect(() => {
    const pulse = (v: Animated.Value, delayMs: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(delayMs),
          Animated.timing(v, { toValue: 1, duration: 420, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
          Animated.timing(v, { toValue: 0.3, duration: 420, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        ])
      );
    const a1 = pulse(o1, 0);
    const a2 = pulse(o2, 180);
    const a3 = pulse(o3, 360);
    a1.start();
    a2.start();
    a3.start();
    return () => {
      a1.stop();
      a2.stop();
      a3.stop();
    };
  }, [o1, o2, o3]);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
      <ThemedText style={{ color, fontSize: 14 }}>正在思考</ThemedText>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
        {[o1, o2, o3].map((v, i) => (
          <Animated.View
            key={i}
            style={{
              width: 7,
              height: 7,
              borderRadius: 4,
              backgroundColor: color,
              opacity: v,
            }}
          />
        ))}
      </View>
    </View>
  );
}

function paramFirst(v: string | string[] | undefined): string | undefined {
  if (v == null) return undefined;
  const s = Array.isArray(v) ? v[0] : v;
  return typeof s === 'string' && s.length > 0 ? s : undefined;
}

export default function InterviewScreen() {
  const router = useRouter();
  /** expo-router 的 router 引用可能每帧变化；若放进 useCallback 依赖会导致 resetConversation 变来变去 → useEffect 死循环 */
  const routerRef = useRef(router);
  routerRef.current = router;

  const params = useLocalSearchParams<{ roleId?: string; conversationId?: string }>();
  const roleId = (paramFirst(params.roleId) as RoleId) ?? 'java_backend';
  const conversationIdParam = paramFirst(params.conversationId);
  const role = getRole(roleId);

  const colorScheme = useColorScheme();
  const palette = Colors[colorScheme ?? 'light'];
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isWide = width >= 980;

  const recorder = useAudioRecorder();
  const listRef = useRef<FlatList<MessageRow>>(null);

  const [engine, setEngine] = useState<EngineState>(() => createInitialEngineState(roleId));
  const [draft, setDraft] = useState('');
  const [isPlusOpen, setIsPlusOpen] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>(() => []);
  /**
   * 与后端续写必须始终用「当前会话 id」：仅用 React state 会在首轮 setState 未提交前、或重挂载后仍为 null → 后端再建一条 Mongo 会话。
   * 首轮成功后用 setParams 把 conversationId 写进 URL，并与 ref 同步，避免离开再进丢失。
   */
  const conversationIdRef = useRef<string | null>(null);

  useEffect(() => {
    conversationIdRef.current = conversationIdParam ?? null;
  }, [conversationIdParam]);

  const [userId, setUserId] = useState<string>('guest');
  /** 从「历史记录」带 conversationId 进入时，先拉取数据库消息 */
  const [initializing, setInitializing] = useState(() => Boolean(conversationIdParam));
  /** 用 Keyboard 事件抬升底部，避免 RN KeyboardAvoidingView + padding 与 onLayout 互相触发 → 死循环 */
  const [keyboardPad, setKeyboardPad] = useState(0);

  const append = useCallback((msg: ChatMessage) => setMessages((p) => [...p, msg]), []);

  const rows: MessageRow[] = useMemo(
    () => messages.map((m) => ({ id: m.id, role: m.role, content: m.content, thinking: m.thinking })),
    [messages]
  );

  const scrollToEnd = useCallback(() => {
    requestAnimationFrame(() => listRef.current?.scrollToEnd({ animated: true }));
  }, []);

  const scrollRafRef = useRef<number | null>(null);
  const scheduleScrollToEnd = useCallback(() => {
    if (scrollRafRef.current != null) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      scrollToEnd();
    });
  }, [scrollToEnd]);

  useEffect(() => {
    getUsername().then((u) => setUserId(u?.trim() || 'guest'));
  }, []);

  useEffect(() => {
    if (isSending) scrollToEnd();
  }, [isSending, scrollToEnd]);

  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const onShow = (e: { endCoordinates: { height: number } }) => setKeyboardPad(e.endCoordinates.height);
    const onHide = () => setKeyboardPad(0);
    const subShow = Keyboard.addListener(showEvt, onShow);
    const subHide = Keyboard.addListener(hideEvt, onHide);
    return () => {
      subShow.remove();
      subHide.remove();
    };
  }, []);

  /**
   * 仅重置本地会话状态，不调用 router.replace。
   * 在「无 conversationId」首屏初始化时必须用这个：否则每次 replace 都会搅动 Navigation 的 useSyncState，
   * 与 layout effect 叠加可能触发 Maximum update depth（堆栈见 RootLayout / useSyncState）。
   */
  const seedNewChatLocal = useCallback(async (rid: RoleId) => {
    conversationIdRef.current = null;
    const prefs = await getInterviewPrefs();
    const { state, assistantText } = buildNextAssistantTurn({
      state: createInitialEngineState(rid),
      chatHistory: [],
      feedbackMode: prefs.feedbackMode,
    });
    setEngine(state);
    setMessages([
      {
        id: mkId(),
        role: 'assistant',
        content: assistantText,
        createdAt: Date.now(),
      },
    ]);
    setHint(null);
    setInitializing(false);
  }, []);

  /** 用户点「新对话」或从错误恢复：先清 URL 中的 conversationId，再播种本地（避免 ref 仍被旧 id 占住） */
  const resetConversation = useCallback(() => {
    routerRef.current.replace(`/interview?roleId=${encodeURIComponent(roleId)}`);
    void seedNewChatLocal(roleId);
  }, [roleId, seedNewChatLocal]);

  /** 无历史会话 id：只播种本地状态，不 replace（避免导航层死循环） */
  useEffect(() => {
    if (conversationIdParam) return;
    void seedNewChatLocal(roleId);
  }, [conversationIdParam, roleId, seedNewChatLocal]);

  /** 带 conversationId：从数据库恢复消息 */
  useEffect(() => {
    if (!conversationIdParam) return;
    let cancelled = false;
    (async () => {
      setInitializing(true);
      const base = getApiBaseUrl();
      if (!base) {
        if (!cancelled) {
          setHint('未配置 EXPO_PUBLIC_API_BASE_URL，无法加载历史会话');
          resetConversation();
        }
        return;
      }
      const uid = (await getUsername())?.trim() || 'guest';
      try {
        const url = `${base}/api/interviews/conversations/${encodeURIComponent(conversationIdParam)}/messages?userId=${encodeURIComponent(uid)}`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as {
          messages: {
            id: string;
            role: 'user' | 'assistant';
            content: string;
            thinking?: string;
            createdAt: string;
          }[];
          roleId?: string;
        };
        if (cancelled) return;
        const rid = (data.roleId as RoleId) || roleId;
        const msgs: ChatMessage[] = (data.messages || []).map((m, i) => ({
          id: m.id || `srv-${i}`,
          role: m.role,
          content: m.content,
          ...(typeof m.thinking === 'string' && m.thinking.trim() ? { thinking: m.thinking.trim() } : {}),
          createdAt: m.createdAt ? new Date(m.createdAt).getTime() : Date.now(),
        }));
        setMessages(msgs);
        setEngine(createInitialEngineState(rid));
        setHint(null);
      } catch {
        if (!cancelled) {
          setHint('无法加载该会话，已开启新对话');
          resetConversation();
        }
      } finally {
        if (!cancelled) setInitializing(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [conversationIdParam, resetConversation, roleId]);

  useEffect(() => {
    if (initializing) return;
    /** 双 rAF：等新消息写入列表并完成布局后再滚到底，替代原 FlatList onContentSizeChange */
    const id = requestAnimationFrame(() => {
      requestAnimationFrame(() => scrollToEnd());
    });
    return () => cancelAnimationFrame(id);
  }, [initializing, messages.length, scrollToEnd]);

  const ensureMediaPermForImagePicker = useCallback(async () => {
    try {
      const mod: any = await import('expo-image-picker');
      const perm = await mod.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) throw new Error('Photo permission denied.');
      return mod;
    } catch (e: any) {
      throw new Error(
        e?.message?.includes('Cannot find module')
          ? '未安装图片选择依赖：请先运行 `npx expo install expo-image-picker`'
          : e?.message ?? 'Failed to initialize image picker.'
      );
    }
  }, []);

  const pickPhoto = useCallback(async () => {
    try {
      const ImagePicker: any = await ensureMediaPermForImagePicker();
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: 0.9 });
      if (result.canceled) return;
      const uri = result.assets?.[0]?.uri;
      if (!uri) return;
      append({ id: mkId(), role: 'user', content: `（上传占位）已选择照片：${uri}`, createdAt: Date.now() });
      setIsPlusOpen(false);
      scrollToEnd();
    } catch (e: any) {
      append({ id: mkId(), role: 'assistant', content: `选择照片失败：${e?.message ?? 'Unknown error'}`, createdAt: Date.now() });
    }
  }, [append, ensureMediaPermForImagePicker, scrollToEnd]);

  const pickFile = useCallback(async () => {
    try {
      let DocumentPicker: any;
      try {
        DocumentPicker = await import('expo-document-picker');
      } catch {
        throw new Error('未安装文件选择依赖：请先运行 `npx expo install expo-document-picker`');
      }
      const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: false });
      if (result.canceled) return;
      const asset = result.assets?.[0];
      if (!asset?.uri) return;
      append({ id: mkId(), role: 'user', content: `（上传占位）已选择文件：${asset.name ?? ''} ${asset.uri}`, createdAt: Date.now() });
      setIsPlusOpen(false);
      scrollToEnd();
    } catch (e: any) {
      append({ id: mkId(), role: 'assistant', content: `选择文件失败：${e?.message ?? 'Unknown error'}`, createdAt: Date.now() });
    }
  }, [append, scrollToEnd]);

  const nextTurn = useCallback(
    async (updatedMessages: ChatMessage[]) => {
      const prefs = await getInterviewPrefs();
      const feedbackMode = prefs.feedbackMode;
      const { state: nextState, assistantText } = buildNextAssistantTurn({
        state: engine,
        chatHistory: updatedMessages,
        feedbackMode,
      });
      setEngine(nextState);

      const assistantId = mkId();
      const placeholder: ChatMessage = {
        id: assistantId,
        role: 'assistant',
        content: '',
        createdAt: Date.now(),
      };
      append(placeholder);

      // 后端 SSE：/api/ai/chat/stream 流式正文 + 可选 thinking；失败回退非流式或本地引擎文案。
      try {
        const result = await streamInterviewAssistantReply(
          {
            roleId,
            messages: updatedMessages,
            deterministicFallback: assistantText,
            userId,
            conversationId: conversationIdRef.current,
            aiId: getDefaultAiId(),
            interviewCompleted: nextState.stage === 'wrap_up',
            feedbackMode,
          },
          {
            onDelta: (chunk) => {
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantId ? { ...m, content: m.content + chunk } : m)),
              );
              scheduleScrollToEnd();
            },
            onThinking: (chunk) => {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId ? { ...m, thinking: (m.thinking ?? '') + chunk } : m,
                ),
              );
              scheduleScrollToEnd();
            },
          },
        );
        if (result.conversationId) {
          conversationIdRef.current = result.conversationId;
          /** 把会话 id 同步到路由，避免仅存在内存时重挂载后丢失 → 下一轮又建一条 Mongo 会话 */
          if (!conversationIdParam) {
            routerRef.current.setParams({ conversationId: result.conversationId });
          }
        }
        if (result.text) {
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, content: result.text } : m)),
          );
        }
      } catch {
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, content: assistantText } : m)),
        );
      } finally {
        scrollToEnd();
      }
    },
    [append, conversationIdParam, engine, roleId, scheduleScrollToEnd, scrollToEnd, userId]
  );

  const sendText = useCallback(
    async (text: string, audioDurationMs?: number) => {
      const trimmed = text.trim();
      if (!trimmed || isSending) return;
      setHint(null);
      setIsSending(true);
      setDraft('');
      setIsPlusOpen(false);

      const userMsg: ChatMessage = { id: mkId(), role: 'user', content: trimmed, createdAt: Date.now() };
      const updated = [...messages, userMsg];
      setMessages(updated);
      scrollToEnd();

      // Simple expression hints if voice duration provided
      if (typeof audioDurationMs === 'number' && audioDurationMs > 0) {
        const wpmApprox = Math.round((trimmed.length / Math.max(audioDurationMs / 1000, 1)) * 60 * 0.35);
        setHint(`表达分析（粗略）：语速≈${wpmApprox} wpm`);
      }

      try {
        await nextTurn(updated);
      } finally {
        setIsSending(false);
      }
    },
    [isSending, messages, nextTurn, scrollToEnd]
  );

  const onMicPressIn = useCallback(async () => {
    setHint(null);
    if (recorder.state.status === 'error') recorder.resetError();
    await recorder.start();
  }, [recorder]);

  const onMicPressOut = useCallback(async () => {
    const result = await recorder.stop();
    if (!result) return;

    setHint('正在识别语音…');
    try {
      const { text } = await transcribeAudio({ uri: result.uri, languageHint: 'zh' });
      setHint(null);
      await sendText(text, result.durationMs);
    } catch (e: any) {
      setHint(null);
      append({
        id: mkId(),
        role: 'assistant',
        content:
          e?.message?.includes('EXPO_PUBLIC_OPENAI_API_KEY')
            ? '（未配置模型 Key）语音识别需要设置 EXPO_PUBLIC_OPENAI_API_KEY。你也可以先用文本输入。'
            : `语音识别失败：${e?.message ?? 'Unknown error'}`,
        createdAt: Date.now(),
      });
    }
  }, [append, recorder, sendText]);

  const renderItem = useCallback(
    ({ item }: { item: MessageRow }) => {
      const isUser = item.role === 'user';
      const showTypingDots = !isUser && isSending && item.content === '';
      const thinkingPreview = !isUser && item.thinking?.trim();
      return (
        <View style={[styles.bubbleRow, isUser ? styles.bubbleRowRight : styles.bubbleRowLeft]}>
          <View
            style={[
              styles.bubble,
              {
                backgroundColor: isUser ? palette.tint : palette.background,
                borderColor: isUser ? 'transparent' : palette.icon,
              },
              isUser ? styles.bubbleUser : styles.bubbleAssistant,
            ]}>
            {thinkingPreview ? (
              <ThemedText style={[styles.thinkingText, { color: palette.icon, borderBottomColor: palette.cardBorder }]}>
                {thinkingPreview}
              </ThemedText>
            ) : null}
            {showTypingDots ? (
              <ThinkingDots color={isUser ? '#fff' : palette.icon} />
            ) : (
              <ThemedText style={[styles.bubbleText, isUser ? { color: '#fff' } : undefined]}>
                {item.content}
              </ThemedText>
            )}
          </View>
        </View>
      );
    },
    [isSending, palette.background, palette.cardBorder, palette.icon, palette.tint]
  );

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.container} edges={['top']}>
        <AppHeader
          title={role.name}
          onPressMenu={() => router.back()}
          right={
            <Pressable
              onPress={resetConversation}
              hitSlop={12}
              accessibilityLabel="新对话"
              style={({ pressed }) => [{ opacity: pressed ? 0.7 : 1 }]}>
              <IconSymbol name="square.and.pencil" size={22} color={palette.icon} />
            </Pressable>
          }
        />

        <View style={[styles.container, { paddingBottom: keyboardPad }]}>
          <View style={[styles.room, isWide ? styles.roomWide : null]}>
            {isWide ? (
              <View style={[styles.side, { borderColor: palette.cardBorder, backgroundColor: palette.muted }]}>
                <View style={styles.aiAvatar}>
                  <ThemedText style={{ color: palette.tint, fontWeight: '900' }}>AI</ThemedText>
                </View>
                <ThemedText type="defaultSemiBold">面试官</ThemedText>
                <ThemedText style={{ color: palette.icon }}>
                  实时提示：结构化回答（结论先行）{'\n'}补充指标/边界/取舍{'\n'}遇到追问先澄清再回答
                </ThemedText>
              </View>
            ) : null}

            <View style={styles.main}>
              {initializing ? (
                <View style={styles.loadingBox}>
                  <ActivityIndicator size="large" color={palette.tint} />
                  <ThemedText style={{ color: palette.icon, marginTop: 12 }}>加载历史对话…</ThemedText>
                </View>
              ) : (
                <FlatList
                  ref={listRef}
                  data={rows}
                  keyExtractor={(r) => r.id}
                  renderItem={renderItem}
                  ListFooterComponent={
                    isSending && rows.length > 0 && rows[rows.length - 1].role === 'user' ? (
                      <View style={[styles.bubbleRow, styles.bubbleRowLeft, { marginTop: 4 }]}>
                        <View
                          style={[
                            styles.bubble,
                            styles.bubbleAssistant,
                            {
                              backgroundColor: palette.background,
                              borderColor: palette.icon,
                            },
                          ]}>
                          <ThinkingDots color={palette.icon} />
                        </View>
                      </View>
                    ) : null
                  }
                  contentContainerStyle={styles.listContent}
                  keyboardShouldPersistTaps="handled"
                  /** 勿在 onLayout / onContentSizeChange 里 scrollToEnd：会触发布局↔滚动死循环（Maximum update depth） */
                />
              )}

              {hint ? (
                <View style={styles.hintRow}>
                  <ThemedText style={{ color: palette.icon }}>{hint}</ThemedText>
                </View>
              ) : null}

              {recorder.state.status === 'error' ? (
                <View style={styles.hintRow}>
                  <ThemedText style={{ color: palette.danger }}>{recorder.state.error}</ThemedText>
                </View>
              ) : null}

              {isPlusOpen ? (
                <View style={[styles.plusPanel, { borderColor: palette.cardBorder, backgroundColor: palette.card }]}>
                  <Pressable onPress={pickPhoto} style={({ pressed }) => [styles.plusItem, { opacity: pressed ? 0.7 : 1 }]}>
                    <IconSymbol name="photo" size={18} color={palette.text} />
                    <ThemedText style={styles.plusItemText}>上传照片</ThemedText>
                  </Pressable>
                  <Pressable onPress={pickFile} style={({ pressed }) => [styles.plusItem, { opacity: pressed ? 0.7 : 1 }]}>
                    <IconSymbol name="paperclip" size={18} color={palette.text} />
                    <ThemedText style={styles.plusItemText}>上传文件</ThemedText>
                  </Pressable>
                </View>
              ) : null}

              <View style={[styles.composerOuter, { paddingBottom: Math.max(12, insets.bottom + 10) }]}>
                <View
                  style={[
                    styles.composer,
                    {
                      borderColor: palette.cardBorder,
                      backgroundColor: palette.card,
                      shadowColor: '#000',
                    },
                    UI.shadow,
                  ]}>
                  <Pressable
                    onPressIn={onMicPressIn}
                    onPressOut={onMicPressOut}
                    disabled={isSending || initializing}
                    style={({ pressed }) => [
                      styles.iconBtn,
                      { borderColor: palette.tint, backgroundColor: recorder.isRecording ? palette.tint : 'transparent', opacity: pressed ? 0.85 : 1 },
                    ]}>
                    <IconSymbol name="mic.fill" size={18} color={recorder.isRecording ? '#fff' : palette.tint} />
                  </Pressable>

            <TextInput
              value={draft}
              onChangeText={setDraft}
              placeholder="输入你的回答…"
              placeholderTextColor={palette.icon}
              style={[styles.input, { color: palette.text }]}
              multiline
              editable={!isSending && !initializing}
            />

            <Pressable
              onPress={() => sendText(draft)}
              disabled={isSending || !draft.trim() || initializing}
              style={({ pressed }) => [styles.sendBtn, { backgroundColor: draft.trim() ? palette.tint : palette.icon, opacity: pressed ? 0.8 : 1 }]}>
              <ThemedText style={{ color: '#fff', fontWeight: '700' }}>发送</ThemedText>
            </Pressable>

                  <Pressable
                    onPress={() => setIsPlusOpen((v) => !v)}
                    disabled={isSending || initializing}
                    style={({ pressed }) => [
                      styles.iconBtn,
                      { borderColor: palette.cardBorder, backgroundColor: isPlusOpen ? 'rgba(22,119,255,0.10)' : 'transparent', opacity: pressed ? 0.8 : 1 },
                    ]}>
                    <IconSymbol name="plus" size={20} color={palette.text} />
                  </Pressable>
                </View>
              </View>
            </View>

            {isWide ? (
              <View style={[styles.side, { borderColor: palette.cardBorder, backgroundColor: palette.muted }]}>
                <ThemedText type="defaultSemiBold">进度</ThemedText>
                <ThemedText style={{ color: palette.icon }}>轮次：{engine.round}/10</ThemedText>
                <ThemedText style={{ color: palette.icon }}>
                  小提示：技术题用“概念→原理→例子→边界”{'\n'}项目题用 STAR+指标{'\n'}场景题讲方案对比与风险
                </ThemedText>
              </View>
            ) : null}
          </View>
        </View>
      </SafeAreaView>

    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  room: { flex: 1 },
  roomWide: { flexDirection: 'row' },
  side: {
    width: 280,
    borderWidth: 1,
    borderRadius: UI.radius,
    padding: 12,
    margin: 12,
    gap: 10,
  },
  aiAvatar: {
    width: 48,
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(22,119,255,0.35)',
    backgroundColor: 'rgba(22,119,255,0.10)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  main: { flex: 1 },
  loadingBox: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingVertical: 40 },
  listContent: { paddingHorizontal: 12, paddingVertical: 12, gap: 10 },
  bubbleRow: { flexDirection: 'row' },
  bubbleRowLeft: { justifyContent: 'flex-start' },
  bubbleRowRight: { justifyContent: 'flex-end' },
  bubble: { maxWidth: '86%', paddingHorizontal: 12, paddingVertical: 10, borderRadius: 16, borderWidth: 1 },
  bubbleUser: { borderTopRightRadius: 6 },
  bubbleAssistant: { borderTopLeftRadius: 6 },
  bubbleText: { fontSize: 16, lineHeight: 22 },
  thinkingText: {
    fontSize: 13,
    lineHeight: 18,
    opacity: 0.9,
    marginBottom: 8,
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    fontStyle: 'italic',
  },
  hintRow: { paddingHorizontal: 16, paddingBottom: 6 },
  plusPanel: { borderTopWidth: 1, paddingHorizontal: 12, paddingVertical: 10, gap: 8 },
  plusItem: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12 },
  plusItemText: { fontSize: 16 },
  composerOuter: { paddingHorizontal: 12, paddingTop: 8 },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderRadius: UI.radiusLg,
  },
  input: { flex: 1, minHeight: 44, maxHeight: 140, fontSize: 16, lineHeight: 22, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: 'transparent' },
  sendBtn: { height: 44, paddingHorizontal: 14, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  iconBtn: { width: 44, height: 44, borderRadius: 12, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
});

