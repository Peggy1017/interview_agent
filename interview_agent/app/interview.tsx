import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image } from 'expo-image';
import {
  ActivityIndicator,
  Animated,
  Easing,
  FlatList,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { Audio } from 'expo-av';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app/app-header';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { AppButton } from '@/components/ui/button';
import { FormattedFeedbackText } from '@/components/ui/formatted-feedback-text';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Colors, UI } from '@/constants/theme';
import { useAudioRecorder } from '@/hooks/use-audio-recorder';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { getApiBaseUrl, getDefaultAiId } from '@/constants/api';
import { streamInterviewAssistantReply, streamInterviewVoiceReply } from '@/lib/agent/interview-agent';
import { getAvatarUrl, getInterviewPrefs, getUsername } from '@/lib/auth/session';
import type { ChatMessage } from '@/lib/chat/types';
import { transcribeAudio } from '@/lib/audio/openai-transcribe';
import { getRole, type RoleId } from '@/lib/content/roles';
import {
  buildNextAssistantTurn,
  createInitialEngineState,
  getInterviewPhaseForApi,
  MAX_MAIN_ROUNDS,
  type EngineState,
} from '@/lib/interview/engine';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';

const CREAM_BG = '#FFF8F0';
const CARD_CREAM = '#FFFBF5';
const MIC_BLUE = '#6EB0F8';
const AGENT_AVATAR = require('@/logo/agent_picture.jpg');

const QUICK_PHRASES = [
  '好的，我补充一下：',
  '我的理解是…',
  '请再详细说明一下考查点',
  '谢谢面试官，我准备好了',
];

type MessageRow = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  thinking?: string;
  voice?: { uri: string; durationMs?: number };
};

type InterviewTabMeta = {
  key: string;
  title: string;
  conversationId: string | null;
  roleId: RoleId;
};

type TabSnapshot = { messages: ChatMessage[]; engine: EngineState };

function mkId() {
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

/** 标签文案：岗位名；同场多标签同岗位时加「（1）」「（2）」区分 */
function interviewTabLabel(t: InterviewTabMeta, all: InterviewTabMeta[]): string {
  const name = getRole(t.roleId).name;
  const same = all.filter((x) => x.roleId === t.roleId);
  if (same.length <= 1) return name;
  const i = same.findIndex((x) => x.key === t.key) + 1;
  return `${name}（${i}）`;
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
  /** expo-router 的 router 引用可能每帧变化；若放进 useCallback 依赖会导致 effect 死循环 */
  const routerRef = useRef(router);
  routerRef.current = router;

  const params = useLocalSearchParams<{ roleId?: string; conversationId?: string; historyComplete?: string }>();
  const roleId = (paramFirst(params.roleId) as RoleId) ?? 'java_backend';
  const conversationIdParam = paramFirst(params.conversationId);
  /** 从历史「已完成」进入：只读浏览对话，引擎视为已结束 */
  const historyCompleteParam = paramFirst(params.historyComplete) === '1';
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
  /** 与微信类似：点麦克风后中间为「按住 说话」，点键盘图标回到文字输入 */
  const [voiceComposerMode, setVoiceComposerMode] = useState(false);
  const [isPlusOpen, setIsPlusOpen] = useState(false);
  /** 右上角「新对话」展开：Java后端 / web前端 */
  const [newTabMenuOpen, setNewTabMenuOpen] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>(() => []);
  /**
   * 与后端续写必须始终用「当前会话 id」：仅用 React state 会在首轮 setState 未提交前、或重挂载后仍为 null → 后端再建一条 Mongo 会话。
   * 首轮成功后用 setParams 把 conversationId 写进 URL，并与 ref 同步，避免离开再进丢失。
   */
  const conversationIdRef = useRef<string | null>(null);

  const [tabs, setTabs] = useState<InterviewTabMeta[]>([]);
  const [activeKey, setActiveKey] = useState('');
  const activeKeyRef = useRef('');
  activeKeyRef.current = activeKey;
  const tabSnapshotsRef = useRef<Record<string, TabSnapshot>>({});
  const messagesRef = useRef<ChatMessage[]>([]);
  const engineRef = useRef<EngineState>(createInitialEngineState(roleId));
  const interviewInitRef = useRef(false);

  messagesRef.current = messages;
  engineRef.current = engine;

  const [userId, setUserId] = useState<string>('guest');
  /** 首屏在首条消息就绪前为 true */
  const [initializing, setInitializing] = useState(true);
  /** 用 Keyboard 事件抬升底部，避免 RN KeyboardAvoidingView + padding 与 onLayout 互相触发 → 死循环 */
  const [keyboardPad, setKeyboardPad] = useState(0);

  const append = useCallback((msg: ChatMessage) => setMessages((p) => [...p, msg]), []);

  const rows: MessageRow[] = useMemo(
    () =>
      messages.map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        thinking: m.thinking,
        voice: m.voice,
      })),
    [messages]
  );

  const [playingVoiceId, setPlayingVoiceId] = useState<string | null>(null);
  const voiceSoundRef = useRef<Audio.Sound | null>(null);

  const stopVoicePlayback = useCallback(async () => {
    const s = voiceSoundRef.current;
    voiceSoundRef.current = null;
    setPlayingVoiceId(null);
    if (!s) return;
    try {
      await s.stopAsync();
    } catch {
      /* ignore */
    }
    try {
      await s.unloadAsync();
    } catch {
      /* ignore */
    }
  }, []);

  const toggleUserVoicePlayback = useCallback(
    async (messageId: string, uri: string) => {
      if (playingVoiceId === messageId) {
        await stopVoicePlayback();
        return;
      }
      await stopVoicePlayback();
      try {
        await Audio.setAudioModeAsync({
          allowsRecordingIOS: false,
          playsInSilentModeIOS: true,
        });
        const { sound } = await Audio.Sound.createAsync({ uri });
        voiceSoundRef.current = sound;
        setPlayingVoiceId(messageId);
        sound.setOnPlaybackStatusUpdate((st) => {
          if (st.isLoaded && 'didJustFinish' in st && st.didJustFinish) {
            void stopVoicePlayback();
          }
        });
        await sound.playAsync();
      } catch {
        setHint('无法播放该条语音');
        await stopVoicePlayback();
      }
    },
    [playingVoiceId, stopVoicePlayback],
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

  const [userAvatarUri, setUserAvatarUri] = useState<string | null>(null);
  useFocusEffect(
    useCallback(() => {
      void getAvatarUrl().then((u) => setUserAvatarUri(u?.trim() && u.trim().length > 0 ? u.trim() : null));
      return () => {
        void stopVoicePlayback();
      };
    }, [stopVoicePlayback]),
  );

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

  const persistActiveTabSnapshot = useCallback(() => {
    const k = activeKeyRef.current;
    if (!k) return;
    tabSnapshotsRef.current[k] = {
      messages: messagesRef.current,
      engine: engineRef.current,
    };
  }, []);

  /**
   * 播种新会话（不 replace 路由，由调用方处理 URL）。
   * 返回快照供写入 tabSnapshotsRef。
   */
  const seedNewChatLocal = useCallback(async (rid: RoleId): Promise<TabSnapshot> => {
    conversationIdRef.current = null;
    const prefs = await getInterviewPrefs();
    const { state, assistantText } = buildNextAssistantTurn({
      state: createInitialEngineState(rid),
      chatHistory: [],
      feedbackMode: prefs.feedbackMode,
    });
    const msgs: ChatMessage[] = [
      { id: mkId(), role: 'assistant', content: assistantText, createdAt: Date.now() },
    ];
    setEngine(state);
    setMessages(msgs);
    setHint(null);
    setInitializing(false);
    return { messages: msgs, engine: state };
  }, []);

  /** 仅保留一个标签并重新开始（加载失败等） */
  const resetToSingleFreshTab = useCallback(async () => {
    const key = mkId();
    tabSnapshotsRef.current = {};
    setTabs([{ key, title: '对话 1', conversationId: null, roleId }]);
    setActiveKey(key);
    activeKeyRef.current = key;
    conversationIdRef.current = null;
    routerRef.current.setParams({ roleId, conversationId: undefined });
    const snap = await seedNewChatLocal(roleId);
    tabSnapshotsRef.current[key] = snap;
  }, [roleId, seedNewChatLocal]);

  /** 新建标签页（指定岗位：Java后端 / web前端）；勿用 replace，否则整页重挂载会清空多标签 */
  const addInterviewTabWithRole = useCallback(
    async (rid: RoleId) => {
      setNewTabMenuOpen(false);
      persistActiveTabSnapshot();
      const newKey = mkId();
      setTabs((prev) => [...prev, { key: newKey, title: `对话 ${prev.length + 1}`, conversationId: null, roleId: rid }]);
      setActiveKey(newKey);
      activeKeyRef.current = newKey;
      conversationIdRef.current = null;
      setDraft('');
      setIsPlusOpen(false);
      routerRef.current.setParams({ roleId: rid, conversationId: undefined });
      const snap = await seedNewChatLocal(rid);
      tabSnapshotsRef.current[newKey] = snap;
    },
    [persistActiveTabSnapshot, seedNewChatLocal],
  );

  const selectInterviewTab = useCallback(
    (key: string) => {
      if (key === activeKeyRef.current) return;
      setNewTabMenuOpen(false);
      persistActiveTabSnapshot();
      const snap = tabSnapshotsRef.current[key];
      const meta = tabs.find((t) => t.key === key);
      if (!snap || !meta) return;
      setMessages(snap.messages);
      setEngine(snap.engine);
      conversationIdRef.current = meta.conversationId;
      setActiveKey(key);
      activeKeyRef.current = key;
      setDraft('');
      setIsPlusOpen(false);
      if (meta.conversationId) {
        routerRef.current.setParams({ roleId: meta.roleId, conversationId: meta.conversationId });
      } else {
        routerRef.current.setParams({ roleId: meta.roleId, conversationId: undefined });
      }
    },
    [persistActiveTabSnapshot, tabs],
  );

  const closeInterviewTab = useCallback(
    (key: string) => {
      if (tabs.length <= 1) return;
      persistActiveTabSnapshot();
      const idx = tabs.findIndex((t) => t.key === key);
      const nextTabs = tabs.filter((t) => t.key !== key);
      delete tabSnapshotsRef.current[key];
      setTabs(nextTabs);
      if (activeKey === key) {
        const fallback = nextTabs[Math.max(0, idx - 1)] ?? nextTabs[0];
        if (!fallback) return;
        const snap = tabSnapshotsRef.current[fallback.key];
        if (snap) {
          setMessages(snap.messages);
          setEngine(snap.engine);
        }
        conversationIdRef.current = fallback.conversationId;
        setActiveKey(fallback.key);
        activeKeyRef.current = fallback.key;
        setDraft('');
        if (fallback.conversationId) {
          routerRef.current.setParams({ roleId: fallback.roleId, conversationId: fallback.conversationId });
        } else {
          routerRef.current.setParams({ roleId: fallback.roleId, conversationId: undefined });
        }
      }
    },
    [activeKey, persistActiveTabSnapshot, tabs],
  );

  /** 首屏只跑一次：单标签 + 带 conversationId 则拉历史，否则播种 */
  useEffect(() => {
    if (interviewInitRef.current) return;
    interviewInitRef.current = true;
    const key = mkId();
    setActiveKey(key);
    activeKeyRef.current = key;

    if (conversationIdParam) {
      setTabs([{ key, title: '历史会话', conversationId: conversationIdParam, roleId }]);
      setInitializing(true);
      conversationIdRef.current = conversationIdParam;
      let cancelled = false;
      (async () => {
        const base = getApiBaseUrl();
        if (!base) {
          if (!cancelled) {
            setHint('未配置 EXPO_PUBLIC_API_BASE_URL，无法加载历史会话');
            await resetToSingleFreshTab();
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
          const eng = historyCompleteParam
            ? ({ ...createInitialEngineState(rid), stage: 'closing_done' as const } satisfies EngineState)
            : createInitialEngineState(rid);
          setMessages(msgs);
          setEngine(eng);
          engineRef.current = eng;
          setHint(null);
          tabSnapshotsRef.current[key] = { messages: msgs, engine: eng };
        } catch {
          if (!cancelled) {
            setHint('无法加载该会话，已开启新对话');
            await resetToSingleFreshTab();
          }
        } finally {
          if (!cancelled) setInitializing(false);
        }
      })();
      return () => {
        cancelled = true;
      };
    }

    setTabs([{ key, title: '对话 1', conversationId: null, roleId }]);
    conversationIdRef.current = null;
    void seedNewChatLocal(roleId).then((snap) => {
      tabSnapshotsRef.current[key] = snap;
    });
  }, [conversationIdParam, historyCompleteParam, resetToSingleFreshTab, roleId, seedNewChatLocal]);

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
            interviewCompleted: nextState.stage === 'closing_done',
            interviewPhase: getInterviewPhaseForApi(nextState),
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
          const ak = activeKeyRef.current;
          setTabs((prev) =>
            prev.map((t) => (t.key === ak ? { ...t, conversationId: result.conversationId! } : t)),
          );
          routerRef.current.setParams({ conversationId: result.conversationId });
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
    [append, engine, roleId, scheduleScrollToEnd, scrollToEnd, userId]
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

    const apiBase = getApiBaseUrl();
    /** 时长以 useAudioRecorder 墙钟兜底为准，不再用不可靠的 durationMs 拦截（避免录了几秒仍提示过短） */

    const uriLower = result.uri.toLowerCase();
    const isMp4ish = uriLower.includes('.mp4') || uriLower.endsWith('mp4');
    const voiceAudioType = isMp4ish ? 'audio/mp4' : 'audio/m4a';
    const voiceAudioName = isMp4ish ? 'recording.mp4' : 'recording.m4a';

    /** 已配置后端：音频直传服务端，ASR（qwen3-asr-flash-filetrans/flash）+ 流式回复 */
    if (apiBase) {
      setHint('正在上传并识别…');
      setIsSending(true);
      const prefs = await getInterviewPrefs();
      const feedbackMode = prefs.feedbackMode;
      const userMsgId = mkId();
      const assistantId = mkId();
      const placeholderUser: ChatMessage = {
        id: userMsgId,
        role: 'user',
        content: '（语音识别中…）',
        voice: { uri: result.uri, durationMs: result.durationMs },
        createdAt: Date.now(),
      };
      append(placeholderUser);
      append({ id: assistantId, role: 'assistant', content: '', createdAt: Date.now() });
      scrollToEnd();

      const { state: nextStateForCompleted } = buildNextAssistantTurn({
        state: engineRef.current,
        chatHistory: [...messagesRef.current, placeholderUser],
        feedbackMode,
      });

      try {
        const streamResult = await streamInterviewVoiceReply(
          {
            audioUri: result.uri,
            audioName: voiceAudioName,
            audioType: voiceAudioType,
            userId,
            conversationId: conversationIdRef.current,
            roleId,
            aiId: getDefaultAiId(),
            interviewCompleted: nextStateForCompleted.stage === 'closing_done',
            interviewPhase: getInterviewPhaseForApi(nextStateForCompleted),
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

        if (streamResult.conversationId) {
          conversationIdRef.current = streamResult.conversationId;
          const ak = activeKeyRef.current;
          setTabs((prev) =>
            prev.map((t) => (t.key === ak ? { ...t, conversationId: streamResult.conversationId! } : t)),
          );
          routerRef.current.setParams({ conversationId: streamResult.conversationId });
        }

        const transcript = streamResult.userTranscript?.trim() ?? '';
        setMessages((prev) => {
          const mapped = prev.map((m) =>
            m.id === userMsgId
              ? {
                  ...m,
                  content: transcript || '（未识别到文字）',
                  voice: { uri: result.uri, durationMs: result.durationMs },
                }
              : m,
          );
          if (streamResult.text) {
            const withAssistant = mapped.map((m) =>
              m.id === assistantId ? { ...m, content: streamResult.text } : m,
            );
            const { state: ns } = buildNextAssistantTurn({
              state: engineRef.current,
              chatHistory: withAssistant,
              feedbackMode,
            });
            setEngine(ns);
            return withAssistant;
          }
          const { state: ns } = buildNextAssistantTurn({
            state: engineRef.current,
            chatHistory: mapped,
            feedbackMode,
          });
          setEngine(ns);
          return mapped;
        });

        if (typeof result.durationMs === 'number' && result.durationMs > 0 && transcript) {
          const wpmApprox = Math.round(
            (transcript.length / Math.max(result.durationMs / 1000, 1)) * 60 * 0.35,
          );
          setHint(`表达分析（粗略）：语速≈${wpmApprox} wpm`);
        } else {
          setHint(null);
        }
      } catch (e: any) {
        setHint(null);
        setMessages((prev) => prev.filter((m) => m.id !== userMsgId && m.id !== assistantId));
        append({
          id: mkId(),
          role: 'assistant',
          content: `语音处理失败：${e?.message ?? 'Unknown error'}`,
          createdAt: Date.now(),
        });
      } finally {
        setIsSending(false);
        scrollToEnd();
      }
      return;
    }

    /** 无后端：沿用客户端 OpenAI 转写 */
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
  }, [
    append,
    recorder,
    roleId,
    scheduleScrollToEnd,
    scrollToEnd,
    sendText,
    userId,
  ]);

  const applyQuickPhrase = useCallback((phrase: string) => {
    setDraft((d) => {
      const t = d.trim();
      return t ? `${t} ${phrase}` : phrase;
    });
  }, []);

  const renderItem = useCallback(
    ({ item }: { item: MessageRow }) => {
      const isUser = item.role === 'user';
      const showTypingDots = !isUser && isSending && item.content === '';
      const thinkingPreview = !isUser && item.thinking?.trim();
      const avatarSize = 40;
      const userAvatarEl =
        userAvatarUri != null ? (
          <Image
            source={{ uri: userAvatarUri }}
            style={[styles.msgAvatar, { width: avatarSize, height: avatarSize, borderRadius: avatarSize / 2 }]}
            contentFit="cover"
          />
        ) : (
          <View
            style={[
              styles.msgAvatar,
              styles.msgAvatarFallback,
              { width: avatarSize, height: avatarSize, borderRadius: avatarSize / 2, borderColor: palette.cardBorder },
            ]}>
            <IconSymbol name="person.crop.circle.fill" size={20} color={palette.icon} />
          </View>
        );
      const agentAvatarEl = (
        <Image
          source={AGENT_AVATAR}
          style={[styles.msgAvatar, { width: avatarSize, height: avatarSize, borderRadius: avatarSize / 2 }]}
          contentFit="cover"
        />
      );
      return (
        <View style={[styles.msgBlock, isUser ? styles.weChatRowOut : styles.weChatRowIn]}>
          {!isUser ? (
            <View style={styles.weChatAvatarSlot}>{agentAvatarEl}</View>
          ) : null}
          <View
            style={[
              styles.bubble,
              styles.bubbleShadow,
              {
                backgroundColor: isUser ? palette.tint : CARD_CREAM,
                borderColor: isUser ? 'transparent' : palette.cardBorder,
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
            ) : isUser && item.voice ? (
              <View style={styles.voiceBubbleCol}>
                <Pressable
                  onPress={() => toggleUserVoicePlayback(item.id, item.voice!.uri)}
                  style={({ pressed }) => [
                    styles.voiceBar,
                    {
                      width: (() => {
                        const sec = Math.max(1, Math.ceil((item.voice!.durationMs ?? 1000) / 1000));
                        return Math.min(240, Math.max(96, 72 + sec * 14));
                      })(),
                      opacity: pressed ? 0.88 : 1,
                    },
                  ]}
                  accessibilityLabel={playingVoiceId === item.id ? '暂停语音' : '播放语音'}>
                  <IconSymbol
                    name={playingVoiceId === item.id ? 'pause.fill' : 'play.fill'}
                    size={18}
                    color="#fff"
                  />
                  <View style={styles.voiceBarTrack}>
                    <View style={[styles.voiceBarFakeWave, { width: '100%' }]} />
                  </View>
                  <ThemedText style={styles.voiceBarSec}>
                    {Math.max(1, Math.ceil((item.voice!.durationMs ?? 1000) / 1000))}″
                  </ThemedText>
                </Pressable>
                {item.content.startsWith('（识别') ? (
                  <ThemedText style={[styles.voiceSubText, { color: 'rgba(255,255,255,0.85)' }]}>
                    {item.content}
                  </ThemedText>
                ) : (
                  <ThemedText style={[styles.voiceSubText, { color: '#fff' }]}>{item.content}</ThemedText>
                )}
              </View>
            ) : isUser ? (
              <ThemedText style={[styles.bubbleText, { color: '#fff' }]}>{item.content}</ThemedText>
            ) : (
              <FormattedFeedbackText
                text={item.content}
                style={[styles.bubbleText, { color: palette.text }]}
              />
            )}
          </View>
          {isUser ? <View style={styles.weChatAvatarSlot}>{userAvatarEl}</View> : null}
        </View>
      );
    },
    [
      isSending,
      palette.cardBorder,
      palette.icon,
      palette.tint,
      palette.text,
      userAvatarUri,
      playingVoiceId,
      toggleUserVoicePlayback,
    ]
  );

  return (
    <ThemedView style={[styles.container, { backgroundColor: CREAM_BG }]}>
      <SafeAreaView style={[styles.container, { backgroundColor: CREAM_BG }]} edges={['top']}>
        <AppHeader
          title={role.name}
          onPressMenu={() => {
            setNewTabMenuOpen(false);
            router.back();
          }}
          right={
            <View style={styles.headerPlusWrap}>
              <Pressable
                onPress={() => setNewTabMenuOpen((o) => !o)}
                hitSlop={12}
                accessibilityLabel="新对话"
                style={({ pressed }) => [{ opacity: pressed ? 0.7 : 1 }]}>
                <IconSymbol name="plus" size={22} color={palette.icon} />
              </Pressable>
            </View>
          }
        />

        {tabs.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            style={[styles.tabBar, { borderBottomColor: palette.cardBorder }]}
            contentContainerStyle={styles.tabBarContent}>
            {tabs.map((t) => {
              const active = activeKey === t.key;
              return (
                <View key={t.key} style={styles.tabRow}>
                  <Pressable
                    onPress={() => selectInterviewTab(t.key)}
                    style={[styles.tabItem, active && styles.tabItemActive]}>
                    <ThemedText
                      numberOfLines={1}
                      style={[styles.tabItemText, active ? styles.tabItemTextActive : styles.tabItemTextInactive]}>
                      {interviewTabLabel(t, tabs)}
                    </ThemedText>
                  </Pressable>
                  {tabs.length > 1 ? (
                    <Pressable
                      onPress={() => closeInterviewTab(t.key)}
                      hitSlop={8}
                      style={styles.tabCloseHit}
                      accessibilityLabel="关闭标签">
                      <ThemedText style={styles.tabCloseGlyph}>×</ThemedText>
                    </Pressable>
                  ) : null}
                </View>
              );
            })}
          </ScrollView>
        ) : null}

        <View style={[styles.container, { paddingBottom: keyboardPad, backgroundColor: CREAM_BG }]}>
          <View style={[styles.room, isWide ? styles.roomWide : null, { backgroundColor: CREAM_BG }]}>
            {isWide ? (
              <View style={[styles.side, { borderColor: palette.cardBorder, backgroundColor: CARD_CREAM }]}>
                <View style={styles.aiAvatar}>
                  <Image source={AGENT_AVATAR} style={StyleSheet.absoluteFillObject} contentFit="cover" />
                </View>
                <ThemedText type="defaultSemiBold">面试官</ThemedText>
                <ThemedText style={{ color: palette.icon }}>
                  实时提示：结构化回答（结论先行）{'\n'}补充指标/边界/取舍{'\n'}遇到追问先澄清再回答
                </ThemedText>
              </View>
            ) : null}

            <View style={[styles.main, { backgroundColor: CREAM_BG }]}>
              {initializing ? (
                <View style={styles.loadingBox}>
                  <ActivityIndicator size="large" color={palette.tint} />
                  <ThemedText style={{ color: palette.icon, marginTop: 12 }}>加载历史对话…</ThemedText>
                </View>
              ) : (
                <FlatList
                  ref={listRef}
                  data={rows}
                  extraData={playingVoiceId}
                  keyExtractor={(r) => r.id}
                  renderItem={renderItem}
                  style={{ backgroundColor: CREAM_BG }}
                  ListFooterComponent={
                    isSending && rows.length > 0 && rows[rows.length - 1].role === 'user' ? (
                      <View style={[styles.msgBlock, styles.weChatRowIn, { marginTop: 4 }]}>
                        <View style={styles.weChatAvatarSlot}>
                          <Image
                            source={AGENT_AVATAR}
                            style={[styles.msgAvatar, { width: 40, height: 40, borderRadius: 20 }]}
                            contentFit="cover"
                          />
                        </View>
                        <View
                          style={[
                            styles.bubble,
                            styles.bubbleShadow,
                            styles.bubbleAssistant,
                            {
                              backgroundColor: CARD_CREAM,
                              borderColor: palette.cardBorder,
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

              {engine.stage === 'closing_done' ? (
                <View style={[styles.hintRow, { paddingHorizontal: 16, gap: 10 }]}>
                  <ThemedText style={{ color: palette.icon, flex: 1 }}>
                    面试已结束。点击下方查看本场面试报告；聊天中的文字为面试官当场反馈。
                  </ThemedText>
                  <AppButton
                    title="本场报告"
                    onPress={() => {
                      const cid = conversationIdRef.current;
                      if (cid) {
                        router.push({ pathname: '/report', params: { conversationId: cid, roleId } });
                      } else {
                        router.push('/report');
                      }
                    }}
                    style={{ backgroundColor: MIC_BLUE, minWidth: 100 }}
                  />
                </View>
              ) : null}

              {recorder.state.status === 'error' ? (
                <View style={styles.hintRow}>
                  <ThemedText style={{ color: palette.danger }}>{recorder.state.error}</ThemedText>
                </View>
              ) : null}

              {isPlusOpen ? (
                <View style={[styles.plusPanel, { borderColor: palette.cardBorder, backgroundColor: CARD_CREAM }]}>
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
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={styles.quickPhrasesContent}>
                  {QUICK_PHRASES.map((phrase) => (
                    <Pressable
                      key={phrase}
                      onPress={() => applyQuickPhrase(phrase)}
                      disabled={isSending || initializing || engine.stage === 'closing_done'}
                      style={({ pressed }) => [
                        styles.quickChip,
                        {
                          borderColor: palette.cardBorder,
                          backgroundColor: CARD_CREAM,
                          opacity: pressed ? 0.85 : isSending || initializing || engine.stage === 'closing_done' ? 0.5 : 1,
                        },
                      ]}>
                      <ThemedText style={{ fontSize: 13, fontWeight: '600', color: palette.text }} numberOfLines={1}>
                        {phrase}
                      </ThemedText>
                    </Pressable>
                  ))}
                </ScrollView>
                <View
                  style={[
                    styles.composer,
                    {
                      borderColor: palette.cardBorder,
                      backgroundColor: CARD_CREAM,
                      shadowColor: '#1e293b',
                    },
                    UI.shadow,
                  ]}>
                  <Pressable
                    onPress={() => {
                      if (recorder.isRecording) return;
                      if (!voiceComposerMode) Keyboard.dismiss();
                      setVoiceComposerMode((v) => !v);
                    }}
                    disabled={isSending || initializing || engine.stage === 'closing_done'}
                    style={({ pressed }) => [
                      styles.iconBtn,
                      {
                        borderColor: voiceComposerMode ? palette.cardBorder : MIC_BLUE,
                        backgroundColor: 'transparent',
                        opacity: pressed ? 0.85 : 1,
                      },
                    ]}>
                    {voiceComposerMode ? (
                      <IconSymbol name="keyboard" size={20} color={palette.text} />
                    ) : (
                      <IconSymbol name="mic.fill" size={18} color={MIC_BLUE} />
                    )}
                  </Pressable>

                  {voiceComposerMode ? (
                    <Pressable
                      onPressIn={onMicPressIn}
                      onPressOut={onMicPressOut}
                      disabled={isSending || initializing || engine.stage === 'closing_done'}
                      style={({ pressed }) => [
                        styles.voiceHoldBar,
                        {
                          backgroundColor: recorder.isRecording ? 'rgba(110,176,248,0.18)' : 'transparent',
                          opacity: pressed ? 0.92 : 1,
                        },
                      ]}>
                      <ThemedText
                        style={{
                          fontSize: 16,
                          fontWeight: '600',
                          color: recorder.isRecording ? MIC_BLUE : palette.icon,
                        }}>
                        {recorder.isRecording ? '松开 发送' : '按住 说话'}
                      </ThemedText>
                    </Pressable>
                  ) : (
                    <TextInput
                      value={draft}
                      onChangeText={setDraft}
                      placeholder="输入你的回答…"
                      placeholderTextColor={palette.icon}
                      style={[styles.input, { color: palette.text }]}
                      multiline
                      editable={!isSending && !initializing && engine.stage !== 'closing_done'}
                    />
                  )}

            <Pressable
              onPress={() => sendText(draft)}
              disabled={
                voiceComposerMode || isSending || !draft.trim() || initializing || engine.stage === 'closing_done'
              }
              style={({ pressed }) => [
                styles.sendBtn,
                {
                  backgroundColor:
                    draft.trim() && !isSending && !initializing && engine.stage !== 'closing_done'
                      ? MIC_BLUE
                      : palette.icon,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}>
              <ThemedText style={{ color: '#fff', fontWeight: '700' }}>发送</ThemedText>
            </Pressable>

                  <Pressable
                    onPress={() => setIsPlusOpen((v) => !v)}
                    disabled={isSending || initializing || engine.stage === 'closing_done'}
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
              <View style={[styles.side, { borderColor: palette.cardBorder, backgroundColor: CARD_CREAM }]}>
                <ThemedText type="defaultSemiBold">进度</ThemedText>
                <ThemedText style={{ color: palette.icon }}>
                  进度：主问答 {Math.min(engine.round, MAX_MAIN_ROUNDS)}/{MAX_MAIN_ROUNDS} 轮
                </ThemedText>
                <ThemedText style={{ color: palette.icon }}>
                  小提示：技术题用“概念→原理→例子→边界”{'\n'}项目题用 STAR+指标{'\n'}场景题讲方案对比与风险
                </ThemedText>
              </View>
            ) : null}
          </View>
        </View>
      </SafeAreaView>

      {newTabMenuOpen ? (
        <Pressable
          style={[styles.newTabBackdrop, { backgroundColor: 'rgba(0,0,0,0.2)' }]}
          onPress={() => setNewTabMenuOpen(false)}
        />
      ) : null}
      {newTabMenuOpen ? (
        <View
          style={[
            styles.newTabDropdown,
            {
              top: insets.top + 56,
              borderColor: palette.cardBorder,
              backgroundColor: CARD_CREAM,
              shadowColor: '#1e293b',
            },
          ]}
          pointerEvents="box-none">
          <Pressable
            onPress={() => void addInterviewTabWithRole('java_backend')}
            style={({ pressed }) => [styles.newTabDropdownRow, { opacity: pressed ? 0.75 : 1 }]}>
            <ThemedText style={styles.newTabDropdownText}>Java后端</ThemedText>
          </Pressable>
          <View style={[styles.newTabDropdownDivider, { backgroundColor: palette.cardBorder }]} />
          <Pressable
            onPress={() => void addInterviewTabWithRole('web_frontend')}
            style={({ pressed }) => [styles.newTabDropdownRow, { opacity: pressed ? 0.75 : 1 }]}>
            <ThemedText style={styles.newTabDropdownText}>web前端</ThemedText>
          </Pressable>
        </View>
      ) : null}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  headerPlusWrap: { alignItems: 'center', justifyContent: 'center' },
  newTabBackdrop: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 90,
  },
  newTabDropdown: {
    position: 'absolute',
    right: 12,
    zIndex: 91,
    minWidth: 120,
    borderRadius: UI.radiusLg,
    borderWidth: 1,
    overflow: 'hidden',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.14,
    shadowRadius: 14,
    elevation: 12,
  },
  newTabDropdownRow: {
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  newTabDropdownText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#111',
    textAlign: 'center',
  },
  newTabDropdownDivider: {
    height: StyleSheet.hairlineWidth,
  },
  tabBar: {
    maxHeight: 38,
    borderBottomWidth: StyleSheet.hairlineWidth,
    backgroundColor: CREAM_BG,
  },
  tabBarContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  /** 单行：岗位名 + 关闭，无蓝底圆角气泡 */
  tabRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
  },
  tabItem: {
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  tabItemActive: {
    borderBottomColor: '#111',
  },
  tabItemText: {
    fontSize: 13,
    lineHeight: 18,
  },
  tabItemTextActive: {
    color: '#111',
    fontWeight: '700',
  },
  tabItemTextInactive: {
    color: '#555',
    fontWeight: '500',
  },
  tabCloseHit: {
    paddingLeft: 0,
    paddingRight: 4,
    paddingVertical: 2,
    justifyContent: 'center',
  },
  tabCloseGlyph: {
    fontSize: 15,
    lineHeight: 17,
    color: '#666',
    fontWeight: '700',
  },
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
    overflow: 'hidden',
  },
  main: { flex: 1 },
  loadingBox: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingVertical: 40 },
  listContent: { paddingHorizontal: 10, paddingVertical: 10, gap: 10, flexGrow: 1 },
  /** 微信式：左对齐一行 [头像][气泡]，右对齐一行 [气泡][头像]，头像与气泡顶对齐 */
  msgBlock: { width: '100%', flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  weChatRowIn: { justifyContent: 'flex-start' },
  weChatRowOut: { justifyContent: 'flex-end' },
  weChatAvatarSlot: { marginTop: 2 },
  msgAvatar: { overflow: 'hidden' },
  msgAvatarFallback: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    backgroundColor: CARD_CREAM,
  },
  bubble: {
    maxWidth: '72%',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    flexShrink: 1,
  },
  bubbleShadow: {
    shadowColor: '#1e293b',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.12,
    shadowRadius: 10,
    elevation: 4,
  },
  bubbleUser: { borderTopRightRadius: 4 },
  bubbleAssistant: { borderTopLeftRadius: 4 },
  bubbleText: { fontSize: 16, lineHeight: 22 },
  voiceBubbleCol: { gap: 8, maxWidth: '100%' },
  voiceBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.22)',
  },
  voiceBarTrack: { flex: 1, height: 4, borderRadius: 2, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.28)' },
  voiceBarFakeWave: { height: 4, backgroundColor: 'rgba(255,255,255,0.55)' },
  voiceBarSec: { fontSize: 13, fontWeight: '800', color: '#fff', minWidth: 28 },
  voiceSubText: { fontSize: 15, lineHeight: 22 },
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
  quickPhrasesContent: { gap: 8, paddingBottom: 10, alignItems: 'center' },
  quickChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: 280,
  },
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
  /** 语音模式中间条：与输入框同高，按住录音 */
  voiceHoldBar: {
    flex: 1,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  sendBtn: { height: 44, paddingHorizontal: 14, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  iconBtn: { width: 44, height: 44, borderRadius: 12, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
});

