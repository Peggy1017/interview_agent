import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image } from 'expo-image';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  FlatList,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { Audio } from 'expo-av';
import * as Linking from 'expo-linking';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app/app-header';
import { ThemedText } from '@/components/themed-text';
import { ThemedTextInput } from '@/components/themed-text-input';
import { ThemedView } from '@/components/themed-view';
import { AppButton } from '@/components/ui/button';
import { FormattedFeedbackText } from '@/components/ui/formatted-feedback-text';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Colors, UI } from '@/constants/theme';
import { useAudioRecorder } from '@/hooks/use-audio-recorder';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { getApiBaseUrl } from '@/constants/api';
import { extractInterviewDocument } from '@/lib/api/interview-document';
import { streamInterviewAssistantReply, streamInterviewVoiceReply } from '@/lib/agent/interview-agent';
import { getAvatarUrl, getInterviewPrefs, getInterviewRolePrefs, getUsername } from '@/lib/auth/session';
import type { ChatMessage } from '@/lib/chat/types';
import { transcribeAudio } from '@/lib/audio/openai-transcribe';
import { getRole, type RoleId } from '@/lib/content/roles';
import {
  buildNextAssistantTurn,
  createInitialEngineState,
  getInterviewPhaseForApi,
  type EngineState,
} from '@/lib/interview/engine';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';

const CREAM_BG = '#FFF8F0';
const CARD_CREAM = '#FFFBF5';
const MIC_BLUE = '#6EB0F8';
const AGENT_AVATAR = require('@/logo/agent_picture.jpg');

const QUICK_PHRASES_ZH = [
  '好的，我补充一下：',
  '我的理解是…',
  '请再详细说明一下考查点',
  '谢谢面试官，我准备好了',
];

const QUICK_PHRASES_EN = [
  'Let me add: ',
  'My understanding is…',
  'Could you clarify what you are looking for?',
  'Thank you—I am ready.',
];

type MessageRow = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  thinking?: string;
  voice?: { uri: string; durationMs?: number };
  /** 上传的 PDF/Word，与 ChatMessage.attachment 对应 */
  document?: { uri: string; name: string; mimeType?: string };
};

type InterviewTabMeta = {
  key: string;
  title: string;
  conversationId: string | null;
  roleId: RoleId;
};

type TabSnapshot = { messages: ChatMessage[]; engine: EngineState; candidateProfileContext?: string };

function mkId() {
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function normalizeCandidateProfileContext(text: string, fileName: string, lang: 'zh' | 'en'): string {
  const body = String(text || '').trim();
  if (!body) return '';
  const header =
    lang === 'en'
      ? `[Candidate profile document: ${fileName}] Keep this as persistent candidate context for the whole interview.`
      : `【候选人资料文件：${fileName}】请将以下内容作为整场面试持续参考的候选人资料`;
  const merged = `${header}\n\n${body}`;
  return merged.length > 12000 ? merged.slice(0, 12000) : merged;
}

function buildUploadedProfileUserMessage(fileName: string, lang: 'zh' | 'en'): string {
  return lang === 'en'
    ? `I have uploaded ${fileName}. Please use the candidate profile from the system context and continue the interview.`
    : `我已上传《${fileName}》，请结合系统消息中的候选人资料继续面试。`;
}

function isTerminalInterviewPhase(phase?: string): boolean {
  const normalized = String(phase || '')
    .replace(/^Phase:\s*/i, '')
    .trim();
  return normalized === '面试总结';
}

/** 标签文案：岗位名；同场多标签同岗位时加「（1）」「（2）」区分 */
function interviewTabLabel(t: InterviewTabMeta, all: InterviewTabMeta[]): string {
  const name = getRole(t.roleId).name;
  const same = all.filter((x) => x.roleId === t.roleId);
  if (same.length <= 1) return name;
  const i = same.findIndex((x) => x.key === t.key) + 1;
  return `${name}（${i}）`;
}

/** AI 等待回复时的三点呼吸动画（与个人中心「面试偏好 · 语言」一致） */
function ThinkingDots({ color, interviewLang }: { color: string; interviewLang?: 'zh' | 'en' }) {
  const label = interviewLang === 'en' ? 'Thinking' : '正在思考';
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
      <ThemedText style={{ color, fontSize: 14 }}>{label}</ThemedText>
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

/** 与 uploadResumeOrSelfIntroDoc 中 header 结束语一致，用于拆分「提取正文」展示 */
const DOC_BODY_SEP_ZH = '请一并综合理解。\n\n';
const DOC_BODY_SEP_EN = 'combine both.\n\n';

function splitUploadedDocumentBody(content: string): string | null {
  let idx = content.indexOf(DOC_BODY_SEP_ZH);
  if (idx !== -1) {
    const body = content.slice(idx + DOC_BODY_SEP_ZH.length).trim();
    return body.length > 0 ? body : null;
  }
  idx = content.indexOf(DOC_BODY_SEP_EN);
  if (idx !== -1) {
    const body = content.slice(idx + DOC_BODY_SEP_EN.length).trim();
    return body.length > 0 ? body : null;
  }
  return null;
}

async function openInterviewDocumentFile(uri: string): Promise<void> {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined') {
      window.open(uri, '_blank', 'noopener,noreferrer');
    }
    return;
  }
  try {
    if (await Linking.canOpenURL(uri)) {
      await Linking.openURL(uri);
      return;
    }
  } catch {
    /* ignore */
  }
  Alert.alert('无法打开文件', '请使用系统文件管理器打开该文档，或重新上传。');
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
  /** 仅展示历史对话与本场报告，无输入、无多标签、无新对话 */
  const readOnlyHistoryView = historyCompleteParam;
  const role = getRole(roleId);

  const colorScheme = useColorScheme();
  const palette = Colors[colorScheme ?? 'light'];
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isWide = width >= 980;
  const showWideChrome = isWide && !readOnlyHistoryView;

  const recorder = useAudioRecorder();
  const listRef = useRef<FlatList<MessageRow>>(null);

  const [engine, setEngine] = useState<EngineState>(() => createInitialEngineState(roleId));
  const [draft, setDraft] = useState('');
  /** 与微信类似：点麦克风后中间为「按住 说话」，点键盘图标回到文字输入 */
  const [voiceComposerMode, setVoiceComposerMode] = useState(false);
  const [isPlusOpen, setIsPlusOpen] = useState(false);
  /** 右上角「新对话」展开：Java后端 / web前端 */
  const [newTabMenuOpen, setNewTabMenuOpen] = useState(false);
  const [preferredTwo, setPreferredTwo] = useState<{ primary: string | null; secondary: string | null }>({
    primary: null,
    secondary: null,
  });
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
  const candidateProfileContextRef = useRef('');
  const engineRef = useRef<EngineState>(createInitialEngineState(roleId));
  const interviewInitRef = useRef(false);

  messagesRef.current = messages;
  engineRef.current = engine;

  const [userId, setUserId] = useState<string>('guest');
  /** 首屏在首条消息就绪前为 true */
  const [initializing, setInitializing] = useState(true);
  /** 用 Keyboard 事件抬升底部，避免 RN KeyboardAvoidingView + padding 与 onLayout 互相触发 → 死循环 */
  const [keyboardPad, setKeyboardPad] = useState(0);

  /** 模型 JSON 中 answerRelevance=off_topic 的累计次数；>3 次弹出「请集中注意力」 */
  const offTopicAnswerCountRef = useRef(0);
  const [focusModalVisible, setFocusModalVisible] = useState(false);
  const [focusModalLang, setFocusModalLang] = useState<'zh' | 'en'>('zh');
  const [docExtractModal, setDocExtractModal] = useState<{ fileName: string; body: string } | null>(null);

  const append = useCallback((msg: ChatMessage) => setMessages((p) => [...p, msg]), []);

  useEffect(() => {
    offTopicAnswerCountRef.current = 0;
    setFocusModalVisible(false);
  }, [activeKey]);

  const rows: MessageRow[] = useMemo(
    () =>
      messages.map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        thinking: m.thinking,
        voice: m.voice,
        document:
          m.attachment?.kind === 'document'
            ? {
                uri: m.attachment.uri,
                name: m.attachment.name,
                ...(m.attachment.mimeType ? { mimeType: m.attachment.mimeType } : {}),
              }
            : undefined,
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

  const streamBubbleOpacity = useRef(new Animated.Value(1)).current;
  const streamFadeStartedRef = useRef(false);
  const [streamingAssistantId, setStreamingAssistantId] = useState<string | null>(null);

  const kickStreamFadeIfNeeded = useCallback(
    (chunk: string) => {
      if (!chunk) return;
      if (streamFadeStartedRef.current) return;
      streamFadeStartedRef.current = true;
      streamBubbleOpacity.setValue(0);
      requestAnimationFrame(() => {
        Animated.timing(streamBubbleOpacity, {
          toValue: 1,
          duration: 360,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }).start();
      });
    },
    [streamBubbleOpacity],
  );

  const resetStreamBubbleFade = useCallback(() => {
    streamFadeStartedRef.current = false;
    setStreamingAssistantId(null);
    streamBubbleOpacity.stopAnimation();
    streamBubbleOpacity.setValue(1);
  }, [streamBubbleOpacity]);

  useEffect(() => {
    getUsername().then((u) => setUserId(u?.trim() || 'guest'));
  }, []);

  const [userAvatarUri, setUserAvatarUri] = useState<string | null>(null);
  /** 与个人中心「面试偏好 · 语言」同步，快捷短语与中英文输入一致 */
  const [composerInterviewLang, setComposerInterviewLang] = useState<'zh' | 'en'>('zh');
  const quickPhrasesList = useMemo(
    () => (composerInterviewLang === 'en' ? QUICK_PHRASES_EN : QUICK_PHRASES_ZH),
    [composerInterviewLang],
  );

  useFocusEffect(
    useCallback(() => {
      void getAvatarUrl().then((u) => setUserAvatarUri(u?.trim() && u.trim().length > 0 ? u.trim() : null));
      void getInterviewPrefs().then((p) => setComposerInterviewLang(p.interviewLanguage === 'en' ? 'en' : 'zh'));
      void getInterviewRolePrefs()
        .then((rp) => setPreferredTwo({ primary: rp.primaryRoleId ?? null, secondary: rp.secondaryRoleId ?? null }))
        .catch(() => setPreferredTwo({ primary: null, secondary: null }));
      return () => {
        void stopVoicePlayback();
      };
    }, [stopVoicePlayback]),
  );

  const newChatRoleChoices = useMemo(() => {
    const ids = [preferredTwo.primary, preferredTwo.secondary].filter(Boolean) as string[];
    const unique = Array.from(new Set(ids));
    return unique.map((id) => ({
      roleId: id as RoleId,
      label: `${getRole(id).name}${id === preferredTwo.primary ? '（主）' : id === preferredTwo.secondary ? '（副）' : ''}`,
    }));
  }, [preferredTwo.primary, preferredTwo.secondary]);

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
      ...(candidateProfileContextRef.current.trim()
        ? { candidateProfileContext: candidateProfileContextRef.current.trim() }
        : {}),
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
      state: createInitialEngineState(rid, prefs.interviewRounds),
      chatHistory: [],
      feedbackMode: prefs.feedbackMode,
      interviewLanguage: prefs.interviewLanguage,
    });
    const msgs: ChatMessage[] = [
      { id: mkId(), role: 'assistant', content: assistantText, createdAt: Date.now() },
    ];
    setEngine(state);
    setMessages(msgs);
    candidateProfileContextRef.current = '';
    setHint(null);
    setInitializing(false);
    return { messages: msgs, engine: state, candidateProfileContext: '' };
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
      candidateProfileContextRef.current = String(snap.candidateProfileContext || '').trim();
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
          candidateProfileContextRef.current = String(snap.candidateProfileContext || '').trim();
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
      setTabs([{ key, title: role.name, conversationId: conversationIdParam, roleId }]);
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
        const prefsForHistory = await getInterviewPrefs();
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
            candidateProfileContext?: string;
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
            ? ({
                ...createInitialEngineState(rid, prefsForHistory.interviewRounds),
                stage: 'closing_done' as const,
              } satisfies EngineState)
            : createInitialEngineState(rid, prefsForHistory.interviewRounds);
          setMessages(msgs);
          setEngine(eng);
          engineRef.current = eng;
          candidateProfileContextRef.current = String(data.candidateProfileContext || '').trim();
          setHint(null);
          tabSnapshotsRef.current[key] = {
            messages: msgs,
            engine: eng,
            ...(candidateProfileContextRef.current ? { candidateProfileContext: candidateProfileContextRef.current } : {}),
          };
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
  }, [conversationIdParam, historyCompleteParam, resetToSingleFreshTab, role.name, roleId, seedNewChatLocal]);

  useEffect(() => {
    if (initializing) return;
    /** 双 rAF：等新消息写入列表并完成布局后再滚到底，替代原 FlatList onContentSizeChange */
    const id = requestAnimationFrame(() => {
      requestAnimationFrame(() => scrollToEnd());
    });
    return () => cancelAnimationFrame(id);
  }, [initializing, messages.length, scrollToEnd]);

  const nextTurn = useCallback(
    async (updatedMessages: ChatMessage[]) => {
      const prefs = await getInterviewPrefs();
      const feedbackMode = prefs.feedbackMode;
      const interviewLanguage = prefs.interviewLanguage;
      const { state: nextState, assistantText } = buildNextAssistantTurn({
        state: engine,
        chatHistory: updatedMessages,
        feedbackMode,
        interviewLanguage,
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
      streamFadeStartedRef.current = false;
      streamBubbleOpacity.setValue(1);
      setStreamingAssistantId(assistantId);

      // 后端 SSE：/api/ai/chat/stream 流式正文 + 可选 thinking；失败回退非流式或本地引擎文案。
      try {
        // RoleId-driven prompts: keep aiId at the neutral entry point.
        // This avoids stale cached aiId like "interview-coach-java" forcing the wrong role prompt.
        const aiIdToUse = 'interview-coach';
        const result = await streamInterviewAssistantReply(
          {
            roleId,
            messages: updatedMessages,
            deterministicFallback: assistantText,
            userId,
            conversationId: conversationIdRef.current,
            aiId: aiIdToUse,
            interviewCompleted: nextState.stage === 'closing_done',
            interviewPhase: getInterviewPhaseForApi(nextState),
            feedbackMode,
            interviewLanguage,
            mainRoundLimit: nextState.mainRoundLimit,
            candidateProfileContext: candidateProfileContextRef.current,
          },
          {
            onDelta: (chunk) => {
              kickStreamFadeIfNeeded(chunk);
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantId ? { ...m, content: m.content + chunk } : m)),
              );
              scheduleScrollToEnd();
            },
            onThinking: (chunk) => {
              kickStreamFadeIfNeeded(chunk);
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
        const endedByBackend = result.interviewStatus === 'ended' || isTerminalInterviewPhase(result.interviewPhase);
        if (endedByBackend) {
          setEngine((prev) => (prev.stage === 'closing_done' ? prev : { ...prev, stage: 'closing_done' }));
        }
        if (!readOnlyHistoryView && !endedByBackend && nextState.stage !== 'closing_done') {
          const ar = result.answerRelevance;
          if (ar === 'off_topic') {
            offTopicAnswerCountRef.current += 1;
            if (offTopicAnswerCountRef.current > 3) {
              setFocusModalLang(prefs.interviewLanguage === 'en' ? 'en' : 'zh');
              setFocusModalVisible(true);
            }
          } else if (ar === 'on_topic') {
            offTopicAnswerCountRef.current = 0;
          }
        }
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        setHint(`服务端流式失败，已回退本地题目：${msg}`);
        console.error('[interview.nextTurn.stream]', e);
        setMessages((prev) =>
          prev.map((m) => {
            if (m.id !== assistantId) return m;
            if (String(m.content || '').trim()) return m;
            return { ...m, content: assistantText };
          }),
        );
      } finally {
        resetStreamBubbleFade();
        scrollToEnd();
      }
    },
    [
      append,
      engine,
      kickStreamFadeIfNeeded,
      readOnlyHistoryView,
      resetStreamBubbleFade,
      streamBubbleOpacity,
      roleId,
      scheduleScrollToEnd,
      scrollToEnd,
      userId,
    ]
  );

  const continueFocusInterview = useCallback(() => {
    setFocusModalVisible(false);
    offTopicAnswerCountRef.current = 0;
  }, []);

  const exitInterviewFromFocusModal = useCallback(async () => {
    setFocusModalVisible(false);
    offTopicAnswerCountRef.current = 0;
    if (readOnlyHistoryView || engineRef.current.stage === 'closing_done') return;
    setIsSending(true);
    setDraft('');
    const userMsg: ChatMessage = { id: mkId(), role: 'user', content: '结束面试', createdAt: Date.now() };
    const updated = [...messagesRef.current, userMsg];
    setMessages(updated);
    scrollToEnd();
    try {
      await nextTurn(updated);
    } finally {
      setIsSending(false);
    }
  }, [readOnlyHistoryView, nextTurn, scrollToEnd]);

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

  /** PDF / Word：正文只进入系统候选人资料；用户侧仅保留上传动作与附件展示 */
  const uploadResumeOrSelfIntroDoc = useCallback(async () => {
    if (readOnlyHistoryView || engine.stage === 'closing_done' || isSending || initializing) return;
    const apiBase = getApiBaseUrl();
    if (!apiBase) {
      append({
        id: mkId(),
        role: 'assistant',
        content: '未配置 EXPO_PUBLIC_API_BASE_URL，无法上传文档。',
        createdAt: Date.now(),
      });
      setIsPlusOpen(false);
      return;
    }
    let DocumentPicker: typeof import('expo-document-picker');
    try {
      DocumentPicker = await import('expo-document-picker');
    } catch {
      append({
        id: mkId(),
        role: 'assistant',
        content: '未安装 expo-document-picker，请运行 npx expo install expo-document-picker',
        createdAt: Date.now(),
      });
      setIsPlusOpen(false);
      return;
    }
    const result = await DocumentPicker.getDocumentAsync({
      copyToCacheDirectory: true,
      multiple: false,
      type: [
        'application/pdf',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      ],
    });
    if (result.canceled) return;
    const asset = result.assets?.[0];
    if (!asset?.uri) return;
    const name = asset.name || 'document.pdf';
    const lower = name.toLowerCase();
    if (!lower.endsWith('.pdf') && !lower.endsWith('.doc') && !lower.endsWith('.docx')) {
      append({
        id: mkId(),
        role: 'assistant',
        content: '仅支持 PDF 与 Word，请选择 .pdf、.doc 或 .docx。',
        createdAt: Date.now(),
      });
      setIsPlusOpen(false);
      return;
    }
    setIsPlusOpen(false);
    setIsSending(true);
    setHint('正在上传并解析文档…');
    try {
      const { text, fileName } = await extractInterviewDocument({
        apiBase,
        uri: asset.uri,
        name,
        mimeType: asset.mimeType ?? null,
      });
      setHint(null);
      const prefs = await getInterviewPrefs();
      const lang = prefs.interviewLanguage === 'en' ? 'en' : 'zh';
      candidateProfileContextRef.current = normalizeCandidateProfileContext(text, fileName, lang);
      const userMsg: ChatMessage = {
        id: mkId(),
        role: 'user',
        content: buildUploadedProfileUserMessage(fileName, lang),
        createdAt: Date.now(),
        attachment: {
          kind: 'document',
          uri: asset.uri,
          name,
          ...(asset.mimeType ? { mimeType: asset.mimeType } : {}),
        },
      };
      const updated = [...messages, userMsg];
      setMessages(updated);
      scrollToEnd();
      await nextTurn(updated);
    } catch (e: unknown) {
      setHint(null);
      const msg = e instanceof Error ? e.message : String(e);
      append({
        id: mkId(),
        role: 'assistant',
        content: `文档上传或解析失败：${msg}`,
        createdAt: Date.now(),
      });
    } finally {
      setIsSending(false);
    }
  }, [
    append,
    engine.stage,
    initializing,
    isSending,
    messages,
    nextTurn,
    readOnlyHistoryView,
    scrollToEnd,
  ]);

  const onMicPressIn = useCallback(async () => {
    setHint(null);
    if (recorder.state.status === 'error') recorder.resetError();
    await stopVoicePlayback();
    await recorder.start();
  }, [recorder, stopVoicePlayback]);

  const onMicPressOut = useCallback(async () => {
    const result = await recorder.stop();
    if (!result) return;

    const apiBase = getApiBaseUrl();
    /** 时长以 useAudioRecorder 墙钟兜底为准，不再用不可靠的 durationMs 拦截（避免录了几秒仍提示过短） */

    const uriLower = result.uri.toLowerCase();
    const isWebBlob = Platform.OS === 'web' && uriLower.startsWith('blob:');
    const isMp4ish = uriLower.includes('.mp4') || uriLower.endsWith('mp4');
    /** Web：blob 实际 MIME 因浏览器而异，不传 name/type，由 streamInterviewVoiceReply 按 Blob.type 定文件名 */
    const nativeVoiceFile =
      isWebBlob || !isMp4ish
        ? isWebBlob
          ? {}
          : { audioName: 'recording.m4a' as const, audioType: 'audio/m4a' as const }
        : { audioName: 'recording.mp4' as const, audioType: 'audio/mp4' as const };

    /** 已配置后端：音频直传服务端，ASR（qwen3-asr-flash-filetrans/flash）+ 流式回复 */
    if (apiBase) {
      setHint('正在上传并识别…');
      setIsSending(true);
      const prefs = await getInterviewPrefs();
      const aiIdToUse = 'interview-coach';
      const feedbackMode = prefs.feedbackMode;
      const interviewLanguage = prefs.interviewLanguage;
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
      streamFadeStartedRef.current = false;
      streamBubbleOpacity.setValue(1);
      setStreamingAssistantId(assistantId);
      scrollToEnd();

      const { state: nextStateForCompleted } = buildNextAssistantTurn({
        state: engineRef.current,
        chatHistory: [...messagesRef.current, placeholderUser],
        feedbackMode,
        interviewLanguage,
      });

      try {
        const streamResult = await streamInterviewVoiceReply(
          {
            audioUri: result.uri,
            ...nativeVoiceFile,
            userId,
            conversationId: conversationIdRef.current,
            roleId,
            aiId: aiIdToUse,
            interviewCompleted: nextStateForCompleted.stage === 'closing_done',
            interviewPhase: getInterviewPhaseForApi(nextStateForCompleted),
            feedbackMode,
            interviewLanguage,
            candidateProfileContext: candidateProfileContextRef.current,
          },
          {
            onDelta: (chunk) => {
              kickStreamFadeIfNeeded(chunk);
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantId ? { ...m, content: m.content + chunk } : m)),
              );
              scheduleScrollToEnd();
            },
            onThinking: (chunk) => {
              kickStreamFadeIfNeeded(chunk);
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
        const endedByBackend =
          streamResult.interviewStatus === 'ended' || isTerminalInterviewPhase(streamResult.interviewPhase);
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
            const ns = endedByBackend
              ? (engineRef.current.stage === 'closing_done'
                  ? engineRef.current
                  : { ...engineRef.current, stage: 'closing_done' })
              : buildNextAssistantTurn({
                  state: engineRef.current,
                  chatHistory: withAssistant,
                  feedbackMode,
                  interviewLanguage,
                }).state;
            setEngine(ns as EngineState);
            return withAssistant;
          }
          const ns = endedByBackend
            ? (engineRef.current.stage === 'closing_done'
                ? engineRef.current
                : { ...engineRef.current, stage: 'closing_done' })
            : buildNextAssistantTurn({
                state: engineRef.current,
                chatHistory: mapped,
                feedbackMode,
                interviewLanguage,
              }).state;
          setEngine(ns as EngineState);
          return mapped;
        });

        if (!readOnlyHistoryView && !endedByBackend && nextStateForCompleted.stage !== 'closing_done') {
          const ar = streamResult.answerRelevance;
          if (ar === 'off_topic') {
            offTopicAnswerCountRef.current += 1;
            if (offTopicAnswerCountRef.current > 3) {
              setFocusModalLang(prefs.interviewLanguage === 'en' ? 'en' : 'zh');
              setFocusModalVisible(true);
            }
          } else if (ar === 'on_topic') {
            offTopicAnswerCountRef.current = 0;
          }
        }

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
        resetStreamBubbleFade();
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
    kickStreamFadeIfNeeded,
    readOnlyHistoryView,
    recorder,
    resetStreamBubbleFade,
    roleId,
    scheduleScrollToEnd,
    scrollToEnd,
    sendText,
    streamBubbleOpacity,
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
      const extractedDocBody =
        isUser && item.document ? splitUploadedDocumentBody(item.content) : null;
      const showTypingDots = !isUser && isSending && item.content === '';
      const thinkingPreview = !isUser && item.thinking?.trim();
      const liveStream = !isUser && streamingAssistantId === item.id && isSending;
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
            {liveStream ? (
              <>
                {showTypingDots && !thinkingPreview && item.content === '' ? (
                  <ThinkingDots color={palette.icon} interviewLang={composerInterviewLang} />
                ) : null}
                {thinkingPreview || item.content.length > 0 ? (
                  <Animated.View style={{ opacity: streamBubbleOpacity }}>
                    {thinkingPreview ? (
                      <ThemedText
                        style={[styles.thinkingText, { color: palette.icon, borderBottomColor: palette.cardBorder }]}>
                        {thinkingPreview}
                      </ThemedText>
                    ) : null}
                    {item.content.length > 0 ? (
                      <FormattedFeedbackText
                        text={item.content}
                        style={[styles.bubbleText, { color: palette.text }]}
                      />
                    ) : null}
                  </Animated.View>
                ) : null}
              </>
            ) : (
              <>
                {thinkingPreview ? (
                  <ThemedText
                    style={[styles.thinkingText, { color: palette.icon, borderBottomColor: palette.cardBorder }]}>
                    {thinkingPreview}
                  </ThemedText>
                ) : null}
                {showTypingDots ? (
                  <ThinkingDots color={isUser ? '#fff' : palette.icon} interviewLang={composerInterviewLang} />
                ) : isUser && item.document ? (
                  <View style={styles.documentBubbleCol}>
                    <Pressable
                      onPress={() => void openInterviewDocumentFile(item.document!.uri)}
                      style={({ pressed }) => [styles.documentFileRow, { opacity: pressed ? 0.88 : 1 }]}
                      accessibilityLabel="预览上传的文件">
                      <IconSymbol name="doc.text.fill" size={26} color="#fff" />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <ThemedText style={[styles.bubbleText, { color: '#fff', fontWeight: '700' }]} numberOfLines={2}>
                          {item.document.name}
                        </ThemedText>
                        <ThemedText style={styles.documentHint}>点击预览文件</ThemedText>
                      </View>
                      <IconSymbol name="chevron.right" size={18} color="rgba(255,255,255,0.9)" />
                    </Pressable>
                    {extractedDocBody ? (
                      <Pressable
                        onPress={() =>
                          setDocExtractModal({ fileName: item.document!.name, body: extractedDocBody })
                        }>
                        <ThemedText style={styles.documentLink}>查看已提取正文</ThemedText>
                      </Pressable>
                    ) : null}
                  </View>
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
              </>
            )}
          </View>
          {isUser ? <View style={styles.weChatAvatarSlot}>{userAvatarEl}</View> : null}
        </View>
      );
    },
    [
      composerInterviewLang,
      isSending,
      palette.cardBorder,
      palette.icon,
      palette.tint,
      palette.text,
      playingVoiceId,
      streamBubbleOpacity,
      streamingAssistantId,
      toggleUserVoicePlayback,
      userAvatarUri,
      setDocExtractModal,
    ]
  );

  const focusModalCopy = useMemo(
    () =>
      focusModalLang === 'en'
        ? {
            title: 'Please stay focused on the interview.',
            continue: 'Continue interview',
            exit: 'Exit interview',
            hint: 'Several recent answers seemed off-topic. Continue or end this session.',
          }
        : {
            title: '请集中注意力',
            continue: '继续面试',
            exit: '退出面试',
            hint: '检测到多次答非所问，请围绕面试官的问题作答；也可选择结束本场模拟面试。',
          },
    [focusModalLang],
  );

  return (
    <ThemedView style={[styles.container, { backgroundColor: CREAM_BG }]}>
      <SafeAreaView style={[styles.container, { backgroundColor: CREAM_BG }]} edges={['top']}>
        <AppHeader
          title={readOnlyHistoryView ? `${role.name} · 历史对话` : role.name}
          onPressMenu={() => {
            setNewTabMenuOpen(false);
            router.back();
          }}
          right={
            readOnlyHistoryView ? undefined : (
              <View style={styles.headerPlusWrap}>
                <Pressable
                  onPress={() => setNewTabMenuOpen((o) => !o)}
                  hitSlop={12}
                  accessibilityLabel="新对话"
                  style={({ pressed }) => [{ opacity: pressed ? 0.7 : 1 }]}>
                  <IconSymbol name="plus" size={22} color={palette.icon} />
                </Pressable>
              </View>
            )
          }
        />

        {!readOnlyHistoryView && tabs.length > 0 ? (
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
          <View style={[styles.room, showWideChrome ? styles.roomWide : null, { backgroundColor: CREAM_BG }]}>
            {showWideChrome ? (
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
                  extraData={{ playingVoiceId, streamingAssistantId, isSending }}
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
                          <ThinkingDots color={palette.icon} interviewLang={composerInterviewLang} />
                        </View>
                      </View>
                    ) : null
                  }
                  contentContainerStyle={[styles.listContent, readOnlyHistoryView && { paddingBottom: 8 }]}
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
                readOnlyHistoryView ? (
                  <View
                    style={[
                      styles.readOnlyReportBar,
                      { paddingBottom: Math.max(12, insets.bottom + 10), borderTopColor: palette.cardBorder },
                    ]}>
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
                      style={{ backgroundColor: MIC_BLUE, alignSelf: 'stretch' }}
                    />
                  </View>
                ) : (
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
                )
              ) : null}

              {!readOnlyHistoryView && recorder.state.status === 'error' ? (
                <View style={styles.hintRow}>
                  <ThemedText style={{ color: palette.danger }}>{recorder.state.error}</ThemedText>
                </View>
              ) : null}

              {!readOnlyHistoryView && isPlusOpen ? (
                <View style={[styles.plusPanel, { borderColor: palette.cardBorder, backgroundColor: CARD_CREAM }]}>
                  <Pressable
                    onPress={() => void uploadResumeOrSelfIntroDoc()}
                    style={({ pressed }) => [styles.plusItem, styles.plusItemSingle, { opacity: pressed ? 0.7 : 1 }]}>
                    <IconSymbol name="doc.text.fill" size={18} color={palette.text} />
                    <ThemedText style={styles.plusItemText}>上传 PDF / Word</ThemedText>
                  </Pressable>
                </View>
              ) : null}

              {!readOnlyHistoryView ? (
              <View style={[styles.composerOuter, { paddingBottom: Math.max(12, insets.bottom + 10) }]}>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={styles.quickPhrasesContent}>
                  {quickPhrasesList.map((phrase) => (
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
                    <ThemedTextInput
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
              ) : null}
            </View>

            {showWideChrome ? (
              <View style={[styles.side, { borderColor: palette.cardBorder, backgroundColor: CARD_CREAM }]}>
                <ThemedText type="defaultSemiBold">进度</ThemedText>
                <ThemedText style={{ color: palette.icon }}>
                  进度：主问答 {Math.min(engine.round, engine.mainRoundLimit)}/{engine.mainRoundLimit} 轮
                </ThemedText>
                <ThemedText style={{ color: palette.icon }}>
                  小提示：技术题用“概念→原理→例子→边界”{'\n'}项目题用 STAR+指标{'\n'}场景题讲方案对比与风险
                </ThemedText>
              </View>
            ) : null}
          </View>
        </View>
      </SafeAreaView>

      {!readOnlyHistoryView && newTabMenuOpen ? (
        <Pressable
          style={[styles.newTabBackdrop, { backgroundColor: 'rgba(0,0,0,0.2)' }]}
          onPress={() => setNewTabMenuOpen(false)}
        />
      ) : null}
      {!readOnlyHistoryView && newTabMenuOpen ? (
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
          {newChatRoleChoices.length > 0 ? (
            newChatRoleChoices.map((row, i) => (
              <React.Fragment key={row.roleId}>
                <Pressable
                  onPress={() => void addInterviewTabWithRole(row.roleId)}
                  style={({ pressed }) => [styles.newTabDropdownRow, { opacity: pressed ? 0.75 : 1 }]}>
                  <ThemedText style={styles.newTabDropdownText}>{row.label}</ThemedText>
                </Pressable>
                {i !== newChatRoleChoices.length - 1 ? (
                  <View style={[styles.newTabDropdownDivider, { backgroundColor: palette.cardBorder }]} />
                ) : null}
              </React.Fragment>
            ))
          ) : (
            <Pressable
              onPress={() => {
                setNewTabMenuOpen(false);
                router.push('/profile');
              }}
              style={({ pressed }) => [styles.newTabDropdownRow, { opacity: pressed ? 0.75 : 1 }]}>
              <ThemedText style={styles.newTabDropdownText}>去个人中心选择面试官</ThemedText>
            </Pressable>
          )}
        </View>
      ) : null}

      {!readOnlyHistoryView ? (
        <Modal
          visible={focusModalVisible}
          transparent
          animationType="fade"
          onRequestClose={continueFocusInterview}>
          <Pressable style={styles.focusModalBackdrop} onPress={continueFocusInterview}>
            <Pressable
              style={[styles.focusModalCard, { borderColor: palette.cardBorder, backgroundColor: CARD_CREAM }]}
              onPress={(e) => e.stopPropagation()}>
              <ThemedText type="defaultSemiBold" style={styles.focusModalTitle}>
                {focusModalCopy.title}
              </ThemedText>
              <ThemedText style={{ color: palette.icon, marginTop: 10, fontSize: 14, lineHeight: 20 }}>
                {focusModalCopy.hint}
              </ThemedText>
              <View style={styles.focusModalActions}>
                <AppButton
                  title={focusModalCopy.continue}
                  variant="primary"
                  onPress={continueFocusInterview}
                  style={{ flex: 1, backgroundColor: MIC_BLUE }}
                />
                <AppButton
                  title={focusModalCopy.exit}
                  variant="outline"
                  onPress={() => void exitInterviewFromFocusModal()}
                  style={{ flex: 1 }}
                />
              </View>
            </Pressable>
          </Pressable>
        </Modal>
      ) : null}

      <Modal
        visible={docExtractModal != null}
        transparent
        animationType="fade"
        onRequestClose={() => setDocExtractModal(null)}>
        <Pressable style={styles.focusModalBackdrop} onPress={() => setDocExtractModal(null)}>
          <Pressable
            style={[styles.docExtractModalCard, { borderColor: palette.cardBorder, backgroundColor: CARD_CREAM }]}
            onPress={(e) => e.stopPropagation()}>
            <ThemedText type="defaultSemiBold" style={styles.docExtractModalTitle} numberOfLines={2}>
              {docExtractModal?.fileName ?? ''}
            </ThemedText>
            <ThemedText style={{ color: palette.icon, fontSize: 13, marginTop: 6 }}>已提取正文</ThemedText>
            <ScrollView style={styles.docExtractScroll} keyboardShouldPersistTaps="handled">
              <ThemedText style={{ color: palette.text, fontSize: 15, lineHeight: 22 }}>{docExtractModal?.body ?? ''}</ThemedText>
            </ScrollView>
            <AppButton
              title="关闭"
              onPress={() => setDocExtractModal(null)}
              style={{ backgroundColor: MIC_BLUE, marginTop: 12 }}
            />
          </Pressable>
        </Pressable>
      </Modal>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  focusModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  focusModalCard: {
    width: '100%',
    maxWidth: 340,
    borderRadius: UI.radiusLg,
    borderWidth: 1,
    padding: 20,
  },
  focusModalTitle: {
    fontSize: 18,
    textAlign: 'center',
  },
  focusModalActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 22,
  },
  docExtractModalCard: {
    width: '100%',
    maxWidth: 400,
    maxHeight: '82%',
    borderRadius: UI.radiusLg,
    borderWidth: 1,
    padding: 16,
  },
  docExtractModalTitle: { fontSize: 16 },
  docExtractScroll: { maxHeight: 360, marginTop: 10 },
  documentBubbleCol: { gap: 8, maxWidth: '100%', alignSelf: 'stretch' },
  documentFileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  documentHint: { color: 'rgba(255,255,255,0.88)', fontSize: 12, marginTop: 2 },
  documentLink: {
    color: 'rgba(255,255,255,0.95)',
    fontSize: 13,
    textDecorationLine: 'underline',
    fontWeight: '600',
    paddingVertical: 2,
  },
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
  readOnlyReportBar: {
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    backgroundColor: CREAM_BG,
  },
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
  plusItemSingle: { alignSelf: 'stretch' },
  plusItemText: { fontSize: 16 },
  composerOuter: { paddingHorizontal: 12, paddingTop: 8 },
  composer: {
    flexDirection: 'row',
    /** 与语音模式一致：整行垂直居中，避免文字框占位符相对麦克风偏上 */
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderRadius: UI.radiusLg,
  },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 140,
    fontSize: 16,
    lineHeight: 22,
    /** 上下对称，使占位符与首行文字在输入框内垂直居中（≈ (minHeight − lineHeight) / 2） */
    paddingVertical: 5,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'transparent',
    ...(Platform.OS === 'android'
      ? ({ textAlignVertical: 'center' as const } as object)
      : {}),
    ...(Platform.OS === 'web'
      ? ({
          outlineStyle: 'none' as const,
          verticalAlign: 'middle' as const,
        } as object)
      : {}),
  },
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

