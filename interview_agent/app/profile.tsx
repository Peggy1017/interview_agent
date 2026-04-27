import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Image } from 'expo-image';
import React, { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';

import { AppHeader } from '@/components/app/app-header';
import { PageFrame } from '@/components/app/page-frame';
import { WebShell } from '@/components/app/web-shell';
import { ThemedText } from '@/components/themed-text';
import { ThemedTextInput } from '@/components/themed-text-input';
import { ThemedView } from '@/components/themed-view';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { getApiBaseUrl } from '@/constants/api';
import { Colors, UI } from '@/constants/theme';
import { changePasswordRemote } from '@/lib/api/auth';
import {
  fetchUserProfile,
  patchUserProfile,
  renameUsername,
  serverProfileToCacheFields,
} from '@/lib/api/user-profile';
import {
  cacheProfileFromServer,
  getAvatarUrl,
  getEmail,
  getInterviewPrefs,
  getInterviewRolePrefs,
  getMotto,
  getTargetRoleId,
  getUsername,
  logoutLocal,
  saveEmail,
  saveInterviewPrefs,
  saveInterviewRolePrefs,
  saveMottoLocal,
  saveTargetRoleId,
  type InterviewPrefs,
  type InterviewRolePrefs,
} from '@/lib/auth/session';
import { getRole, sortRolesByPreference, type RoleId } from '@/lib/content/roles';
import { useColorScheme } from '@/hooks/use-color-scheme';

const ROUND_OPTIONS = [5, 8, 10, 12, 15] as const;

const CREAM_BG = '#FFF8F0';
const CARD_CREAM = '#FFFBF5';

function validUsername(v: string) {
  return /^[a-zA-Z0-9_]{2,32}$/.test(v.trim());
}
function validEmail(v: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
}

export default function ProfileScreen() {
  const router = useRouter();
  const scheme = useColorScheme();
  const palette = Colors[scheme ?? 'light'];
  const { width } = useWindowDimensions();
  const avatarSize = Math.round(Math.min(width - 48, 120));
  const apiBase = getApiBaseUrl();

  const [username, setUsername] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [targetRoleId, setTargetRoleId] = useState<RoleId>('java_backend');
  const [prefs, setPrefs] = useState<InterviewPrefs | null>(null);
  const [rolePrefs, setRolePrefs] = useState<InterviewRolePrefs>({ primaryRoleId: null, secondaryRoleId: null });
  const [roleCatalog, setRoleCatalog] = useState<{ roleId: string; displayName: string; group: string; aiId: string; knowledgeRootKey: string }[]>(
    [],
  );
  const [avatarUri, setAvatarUri] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [profileHint, setProfileHint] = useState<string | null>(null);
  /** 与 MongoDB User 对齐的展示字段 */
  const [motto, setMotto] = useState('');
  const [avatarUploading, setAvatarUploading] = useState(false);

  const [pwdOpen, setPwdOpen] = useState(false);
  const [pwdCurrent, setPwdCurrent] = useState('');
  const [pwdNew, setPwdNew] = useState('');
  const [pwdNew2, setPwdNew2] = useState('');
  const [pwdBusy, setPwdBusy] = useState(false);
  const initialLoad = useRef(true);

  const [editKind, setEditKind] = useState<null | 'username' | 'email' | 'motto'>(null);
  const [editDraft, setEditDraft] = useState('');
  const [fieldBusy, setFieldBusy] = useState(false);

  const loadLocalFallback = useCallback(async (u: string) => {
    const e = (await getEmail())?.trim() ?? '';
    const tr = (await getTargetRoleId()) as RoleId | null;
    const p = await getInterviewPrefs();
    const rp = await getInterviewRolePrefs();
    const av = await getAvatarUrl();
    const mo = await getMotto();
    setUsername(u || '未登录');
    setEmail(e || '未填写');
    setTargetRoleId((tr as string) || 'java_backend');
    setPrefs(p);
    setRolePrefs(rp);
    setAvatarUri(av);
    setMotto(mo?.trim() ?? '');
  }, []);

  const loadRoleCatalog = useCallback(async () => {
    if (!apiBase) {
      setRoleCatalog([]);
      return;
    }
    try {
      const res = await fetch(`${apiBase.replace(/\/$/, '')}/api/roles/catalog`);
      if (!res.ok) {
        setRoleCatalog([]);
        return;
      }
      const json = (await res.json()) as { roles?: unknown };
      const list = Array.isArray(json.roles)
        ? (json.roles as any[]).map((r) => ({
            roleId: String(r?.roleId ?? ''),
            displayName: String(r?.displayName ?? ''),
            group: String(r?.group ?? 'custom'),
            aiId: String(r?.aiId ?? 'interview-coach'),
            knowledgeRootKey: String(r?.knowledgeRootKey ?? ''),
          }))
        : [];
      setRoleCatalog(list.filter((x) => x.roleId && x.displayName));
    } catch {
      setRoleCatalog([]);
    }
  }, [apiBase]);

  const load = useCallback(async () => {
    setProfileHint(null);
    const u = (await getUsername())?.trim() ?? '';
    if (!u) {
      setUsername('未登录');
      setEmail('未填写');
      setPrefs(await getInterviewPrefs());
      setRolePrefs(await getInterviewRolePrefs());
      setMotto('');
      await loadRoleCatalog();
      setLoading(false);
      return;
    }

    /** 先读 AsyncStorage，尽快结束 loading，避免等网络才出现内容 */
    await loadLocalFallback(u);
    setLoading(false);

    if (!apiBase) {
      setProfileHint('未配置 EXPO_PUBLIC_API_BASE_URL，资料仅保存在本机。');
      await loadRoleCatalog();
      return;
    }

    try {
      const p = await fetchUserProfile(u);
      await cacheProfileFromServer(serverProfileToCacheFields(p));
      setUsername(p.username);
      setEmail(p.email);
      setTargetRoleId(p.targetRoleId);
      setPrefs(p.interviewPrefs);
      setRolePrefs(
        p.interviewRolePrefs
          ? { primaryRoleId: p.interviewRolePrefs.primaryRoleId ?? null, secondaryRoleId: p.interviewRolePrefs.secondaryRoleId ?? null }
          : { primaryRoleId: null, secondaryRoleId: null },
      );
      setAvatarUri(p.avatar);
      setMotto(p.motto?.trim() ?? '');
      await loadRoleCatalog();
    } catch (e: any) {
      const msg = String(e?.message ?? '');
      const is404 = msg.includes('404') || /not\s*found/i.test(msg);
      setProfileHint(
        is404
          ? `服务器找不到用户「${u}」（HTTP 404）。常见原因：① 曾在未配置后端时仅用本机登录，数据库里尚无该账号——请到「注册」用同一用户名注册，或换已注册账号登录；② 用户名与库里不一致（区分大小写）。当前已显示本机缓存。`
          : msg
            ? `无法从服务器加载资料：${msg}，已显示本地缓存。`
            : '无法从服务器加载资料，已显示本地缓存。',
      );
      await loadLocalFallback(u);
      await loadRoleCatalog();
    }
  }, [apiBase, loadLocalFallback, loadRoleCatalog]);

  useFocusEffect(
    useCallback(() => {
      void (async () => {
        if (initialLoad.current) {
          setLoading(true);
        }
        await load();
        initialLoad.current = false;
      })();
    }, [load])
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  const persistPrefs = async (next: InterviewPrefs) => {
    setPrefs(next);
    const user = (await getUsername())?.trim();
    if (apiBase && user) {
      try {
        const updated = await patchUserProfile(user, { interviewPrefs: next });
        await saveInterviewPrefs(next);
        await cacheProfileFromServer(serverProfileToCacheFields(updated));
        setAvatarUri(updated.avatar);
        setMotto(updated.motto?.trim() ?? '');
      } catch (e: any) {
        Alert.alert('同步失败', e?.message ?? '请检查网络与后端');
        await saveInterviewPrefs(next);
      }
    } else {
      await saveInterviewPrefs(next);
    }
  };

  const persistTwoRoles = async (next: InterviewRolePrefs) => {
    // Rule confirmed: primaryRoleId overwrites targetRoleId; secondary stays in interviewRolePrefs only.
    const primary = next.primaryRoleId?.trim() || null;
    const secondary = next.secondaryRoleId?.trim() || null;
    const normalized: InterviewRolePrefs = { primaryRoleId: primary, secondaryRoleId: secondary && secondary !== primary ? secondary : null };

    setRolePrefs(normalized);
    if (primary) setTargetRoleId(primary as RoleId);

    const user = (await getUsername())?.trim();
    if (apiBase && user) {
      try {
        const updated = await patchUserProfile(user, {
          interviewRolePrefs: normalized,
          ...(primary ? { targetRoleId: primary as RoleId } : {}),
        });
        await cacheProfileFromServer(serverProfileToCacheFields(updated));
        setTargetRoleId(updated.targetRoleId);
        setRolePrefs(
          updated.interviewRolePrefs
            ? {
                primaryRoleId: updated.interviewRolePrefs.primaryRoleId ?? null,
                secondaryRoleId: updated.interviewRolePrefs.secondaryRoleId ?? null,
              }
            : { primaryRoleId: null, secondaryRoleId: null },
        );
        await saveInterviewRolePrefs(normalized);
      } catch (e: any) {
        Alert.alert('同步失败', e?.message ?? '请检查网络与后端');
        await saveInterviewRolePrefs(normalized);
        if (primary) await saveTargetRoleId(primary);
      }
      return;
    }

    await saveInterviewRolePrefs(normalized);
    if (primary) await saveTargetRoleId(primary);
  };

  const toggleRoleBubble = async (rid: string) => {
    const id = String(rid || '').trim();
    if (!id) return;
    const a = rolePrefs.primaryRoleId;
    const b = rolePrefs.secondaryRoleId;

    // already selected: remove
    if (a === id) {
      await persistTwoRoles({ primaryRoleId: b ?? null, secondaryRoleId: null });
      return;
    }
    if (b === id) {
      await persistTwoRoles({ primaryRoleId: a ?? null, secondaryRoleId: null });
      return;
    }

    // add
    if (!a) {
      await persistTwoRoles({ primaryRoleId: id, secondaryRoleId: b ?? null });
      return;
    }
    if (!b) {
      await persistTwoRoles({ primaryRoleId: a, secondaryRoleId: id });
      return;
    }

    // already 2 selected: replace secondary
    await persistTwoRoles({ primaryRoleId: a, secondaryRoleId: id });
  };

  const persistMotto = async (next: string): Promise<boolean> => {
    const user = (await getUsername())?.trim();
    if (!apiBase || !user) {
      setMotto(next);
      await saveMottoLocal(next.trim() ? next : null);
      return true;
    }
    try {
      const updated = await patchUserProfile(user, { motto: next.trim() ? next.trim() : null });
      await cacheProfileFromServer(serverProfileToCacheFields(updated));
      setMotto(updated.motto?.trim() ?? '');
      return true;
    } catch (e: any) {
      Alert.alert('同步失败', e?.message ?? '请检查网络与后端');
      return false;
    }
  };

  const pickAndUploadAvatar = useCallback(
    async (source: 'library' | 'camera') => {
      if (!apiBase) {
        Alert.alert('提示', '请先配置 EXPO_PUBLIC_API_BASE_URL');
        return;
      }
      const user = (await getUsername())?.trim();
      if (!user) {
        Alert.alert('提示', '请先登录');
        return;
      }
      if (source === 'camera') {
        const cam = await ImagePicker.requestCameraPermissionsAsync();
        if (!cam.granted) {
          Alert.alert('需要相机权限', '请在系统设置中允许使用相机');
          return;
        }
      } else {
        const lib = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!lib.granted) {
          Alert.alert('需要相册权限', '请在系统设置中允许访问相册');
          return;
        }
      }
      const opts = {
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [1, 1] as [number, number],
        quality: 0.65,
        base64: true,
      };
      const result =
        source === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
      if (result.canceled) return;
      const asset = result.assets?.[0];
      if (!asset?.base64) {
        Alert.alert('失败', '无法读取图片数据，请重试或换一张图片。');
        return;
      }
      const mime = asset.mimeType ?? 'image/jpeg';
      const dataUri = `data:${mime};base64,${asset.base64}`;
      setAvatarUploading(true);
      try {
        const updated = await patchUserProfile(user, { avatar: dataUri });
        await cacheProfileFromServer(serverProfileToCacheFields(updated));
        setAvatarUri(updated.avatar);
      } catch (e: any) {
        Alert.alert('上传失败', e?.message ?? '请检查网络与后端；图片过大时请换一张较小的图。');
      } finally {
        setAvatarUploading(false);
      }
    },
    [apiBase],
  );

  const clearAvatarRemote = useCallback(async () => {
    if (!apiBase) return;
    const user = (await getUsername())?.trim();
    if (!user) return;
    setAvatarUploading(true);
    try {
      const updated = await patchUserProfile(user, { avatar: null });
      await cacheProfileFromServer(serverProfileToCacheFields(updated));
      setAvatarUri(updated.avatar);
    } catch (e: any) {
      Alert.alert('清除失败', e?.message ?? '');
    } finally {
      setAvatarUploading(false);
    }
  }, [apiBase]);

  const onAvatarPress = () => {
    if (!apiBase) {
      Alert.alert('提示', '请先配置 EXPO_PUBLIC_API_BASE_URL，头像将同步到 MongoDB。');
      return;
    }
    void (async () => {
      const user = (await getUsername())?.trim();
      if (!user) {
        Alert.alert('提示', '请先登录');
        return;
      }
      Alert.alert('更换头像', '上传后将保存到数据库；建议选用较清晰、体积较小的图片。', [
        { text: '取消', style: 'cancel' },
        { text: '从相册选择', onPress: () => void pickAndUploadAvatar('library') },
        { text: '拍照', onPress: () => void pickAndUploadAvatar('camera') },
        { text: '恢复默认', onPress: () => void clearAvatarRemote() },
      ]);
    })();
  };

  const loggedIn = Boolean(username && username !== '未登录');

  const onLogout = () => {
    if (!loggedIn) {
      router.replace('/login');
      return;
    }
    Alert.alert('退出登录', '确定要退出当前账号吗？本地缓存的登录信息与偏好将清除。', [
      { text: '取消', style: 'cancel' },
      {
        text: '退出',
        style: 'destructive',
        onPress: async () => {
          try {
            await logoutLocal();
            setUsername('未登录');
            setEmail('未填写');
            setMotto('');
            setAvatarUri(null);
            setPrefs(await getInterviewPrefs());
            setTargetRoleId('java_backend');
            setProfileHint(null);
            router.replace('/login');
          } catch (e: any) {
            Alert.alert('退出失败', e?.message ?? '请重试');
          }
        },
      },
    ]);
  };

  const submitChangePassword = async () => {
    if (!apiBase) {
      Alert.alert('提示', '未配置后端地址，无法修改密码。');
      return;
    }
    if (pwdNew.length < 6) {
      Alert.alert('提示', '新密码至少 6 位');
      return;
    }
    if (pwdNew !== pwdNew2) {
      Alert.alert('提示', '两次输入的新密码不一致');
      return;
    }
    const user = (await getUsername())?.trim();
    if (!user) {
      Alert.alert('提示', '未登录');
      return;
    }
    setPwdBusy(true);
    try {
      await changePasswordRemote({ username: user, currentPassword: pwdCurrent, newPassword: pwdNew });
      setPwdOpen(false);
      setPwdCurrent('');
      setPwdNew('');
      setPwdNew2('');
      Alert.alert('成功', '密码已更新');
    } catch (e: any) {
      Alert.alert('失败', e?.message ?? '修改失败');
    } finally {
      setPwdBusy(false);
    }
  };

  const onChangePassword = () => {
    if (!apiBase) {
      Alert.alert('修改密码', '请先配置 EXPO_PUBLIC_API_BASE_URL 并登录已同步到后端的账号。');
      return;
    }
    setPwdOpen(true);
  };

  const openFieldEdit = (kind: 'username' | 'email' | 'motto') => {
    if (!loggedIn) {
      Alert.alert('提示', '请先登录');
      return;
    }
    if (kind === 'username' && !apiBase) {
      Alert.alert('提示', '修改用户名需要已配置后端并登录同步账号。');
      return;
    }
    const initial = kind === 'username' ? username : kind === 'email' ? email : motto;
    setEditDraft(initial);
    setEditKind(kind);
  };

  const submitFieldEdit = async () => {
    const user = (await getUsername())?.trim();
    if (!user || user === '未登录') return;
    const draft = editDraft.trim();
    if (editKind === 'username') {
      if (!validUsername(draft)) {
        Alert.alert('提示', '用户名为 2–32 位字母、数字或下划线');
        return;
      }
      if (draft === user) {
        setEditKind(null);
        return;
      }
      setFieldBusy(true);
      try {
        const p = await renameUsername(user, draft);
        await cacheProfileFromServer(serverProfileToCacheFields(p));
        setUsername(p.username);
        setEmail(p.email);
        setTargetRoleId(p.targetRoleId);
        setPrefs(p.interviewPrefs);
        setAvatarUri(p.avatar);
        setMotto(p.motto?.trim() ?? '');
        setEditKind(null);
      } catch (e: any) {
        Alert.alert('修改失败', e?.message ?? '');
      } finally {
        setFieldBusy(false);
      }
      return;
    }
    if (editKind === 'email') {
      if (!validEmail(draft)) {
        Alert.alert('提示', '请输入有效邮箱');
        return;
      }
      setFieldBusy(true);
      try {
        if (apiBase) {
          const updated = await patchUserProfile(user, { email: draft });
          await cacheProfileFromServer(serverProfileToCacheFields(updated));
          setEmail(updated.email);
        } else {
          await saveEmail(draft);
          setEmail(draft);
        }
        setEditKind(null);
      } catch (e: any) {
        Alert.alert('修改失败', e?.message ?? '');
      } finally {
        setFieldBusy(false);
      }
      return;
    }
    if (editKind === 'motto') {
      setFieldBusy(true);
      try {
        const ok = await persistMotto(draft);
        if (ok) setEditKind(null);
      } finally {
        setFieldBusy(false);
      }
    }
  };

  return (
    <ThemedView style={[styles.container, { backgroundColor: CREAM_BG }]}>
      <SafeAreaView style={[styles.container, { backgroundColor: CREAM_BG }]} edges={['top']}>
        <AppHeader title="个人中心" onPressMenu={() => router.back()} />
        {loading ? (
          <View style={[styles.loadingBox, { backgroundColor: CREAM_BG }]}>
            <ActivityIndicator size="large" color={palette.tint} />
          </View>
        ) : (
          <WebShell>
            <ScrollView
              contentContainerStyle={[styles.body, { backgroundColor: CREAM_BG }]}
              refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={palette.tint} />}>
              <PageFrame gap={20}>
            {profileHint ? (
              <View style={[styles.hintBanner, { backgroundColor: palette.muted, borderColor: palette.cardBorder }]}>
                <ThemedText style={{ color: palette.icon, fontSize: 13 }}>{profileHint}</ThemedText>
              </View>
            ) : null}

            <Card style={[styles.card, styles.cardShadow, { backgroundColor: CARD_CREAM, borderColor: palette.cardBorder }]}>
              <CardHeader>
                <ThemedText type="defaultSemiBold">用户信息</ThemedText>
              </CardHeader>
              <CardBody style={{ gap: 16, alignItems: 'center' }}>
                <Pressable
                  onPress={onAvatarPress}
                  disabled={avatarUploading}
                  style={({ pressed }) => [
                    styles.avatarPress,
                    { width: avatarSize, height: avatarSize, opacity: pressed ? 0.92 : 1 },
                  ]}>
                  <View
                    style={[
                      styles.avatarWrap,
                      {
                        width: avatarSize,
                        height: avatarSize,
                        borderRadius: avatarSize / 2,
                        borderColor: palette.tint,
                      },
                    ]}>
                    {avatarUri ? (
                      <Image source={{ uri: avatarUri }} style={StyleSheet.absoluteFillObject} contentFit="cover" />
                    ) : (
                      <Image source={require('@/logo/agent_picture.jpg')} style={StyleSheet.absoluteFillObject} contentFit="cover" />
                    )}
                    {avatarUploading ? (
                      <View style={[styles.avatarOverlay, { backgroundColor: 'rgba(0,0,0,0.45)' }]}>
                        <ActivityIndicator color="#fff" />
                      </View>
                    ) : null}
                    <View style={[styles.avatarBadge, { backgroundColor: palette.tint }]}>
                      <MaterialIcons name="photo-camera" size={16} color="#fff" />
                    </View>
                  </View>
                </Pressable>
                <View style={{ width: '100%', gap: 2 }}>
                  <Pressable
                    onPress={() => openFieldEdit('username')}
                    style={({ pressed }) => [styles.editRow, { opacity: pressed ? 0.72 : 1 }]}>
                    <Row label="用户名" value={username} palette={palette} />
                    <MaterialIcons name="chevron-right" size={22} color={palette.icon} />
                  </Pressable>
                  <Pressable
                    onPress={() => openFieldEdit('email')}
                    style={({ pressed }) => [styles.editRow, { opacity: pressed ? 0.72 : 1 }]}>
                    <Row label="邮箱" value={email} palette={palette} />
                    <MaterialIcons name="chevron-right" size={22} color={palette.icon} />
                  </Pressable>
                  <Pressable
                    onPress={() => openFieldEdit('motto')}
                    style={({ pressed }) => [styles.editRow, { opacity: pressed ? 0.72 : 1 }]}>
                    <Row label="座右铭" value={motto.trim() ? motto : '未填写'} palette={palette} mutedValue={!motto.trim()} />
                    <MaterialIcons name="chevron-right" size={22} color={palette.icon} />
                  </Pressable>
                </View>
              </CardBody>
            </Card>

            <Card style={[styles.card, styles.cardShadow, { backgroundColor: CARD_CREAM, borderColor: palette.cardBorder }]}>
              <CardHeader>
                <ThemedText type="defaultSemiBold">定制化面试偏好</ThemedText>
              </CardHeader>
              <CardBody style={{ gap: 16, paddingBottom: 14 }}>
                <View style={{ gap: 8 }}>
                  <ThemedText style={{ color: palette.icon, fontSize: 13 }}>面试官岗位（主 / 副）</ThemedText>
                  <View style={styles.rolePick}>
                    {(() => {
                      const builtIn = sortRolesByPreference(targetRoleId).map((r) => ({ id: r.id, label: getRole(r.id).name }));
                      const custom = roleCatalog.map((r) => ({ id: r.roleId, label: r.displayName }));
                      const merged = [...builtIn, ...custom].filter((x) => x.id && x.label);
                      const uniq = merged.filter((x, i, arr) => arr.findIndex((y) => y.id === x.id) === i);
                      return uniq;
                    })().map((r) => {
                      const selected = rolePrefs.primaryRoleId === r.id || rolePrefs.secondaryRoleId === r.id;
                      const isPrimary = rolePrefs.primaryRoleId === r.id;
                      const bubbleBg = selected ? 'rgba(22,119,255,0.16)' : 'rgba(22,119,255,0.08)';
                      return (
                        <Pressable
                          key={r.id}
                          onPress={() => void toggleRoleBubble(r.id)}
                          style={[
                            styles.roleBubble,
                            {
                              borderColor: selected ? palette.tint : palette.cardBorder,
                              backgroundColor: bubbleBg,
                            },
                          ]}>
                          <ThemedText style={{ fontWeight: '900', color: selected ? palette.tint : palette.text, fontSize: 13 }}>
                            {r.label}
                            {isPrimary ? '（主）' : rolePrefs.secondaryRoleId === r.id ? '（副）' : ''}
                          </ThemedText>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                <View style={{ gap: 8 }}>
                  <ThemedText style={{ color: palette.icon, fontSize: 13 }}>面试轮次（技术问答上限，5–15）</ThemedText>
                  <View style={styles.roundRow}>
                    {ROUND_OPTIONS.map((n) => (
                      <Pressable
                        key={n}
                        onPress={() => prefs && persistPrefs({ ...prefs, interviewRounds: n })}
                        disabled={!prefs}
                        style={[
                          styles.roundChip,
                          {
                            borderColor: prefs?.interviewRounds === n ? palette.tint : palette.cardBorder,
                            backgroundColor: prefs?.interviewRounds === n ? 'rgba(22,119,255,0.12)' : CREAM_BG,
                            opacity: prefs ? 1 : 0.5,
                          },
                        ]}>
                        <ThemedText style={{ fontWeight: '900', color: prefs?.interviewRounds === n ? palette.tint : palette.text }}>{n}</ThemedText>
                      </Pressable>
                    ))}
                  </View>
                </View>

                <View style={{ gap: 8 }}>
                  <ThemedText style={{ color: palette.icon, fontSize: 13 }}>使用语言</ThemedText>
                  <View style={styles.segment}>
                    <SegmentButton
                      label="中文"
                      active={prefs?.interviewLanguage === 'zh'}
                      onPress={() => prefs && persistPrefs({ ...prefs, interviewLanguage: 'zh' })}
                      palette={{ ...palette, background: CREAM_BG }}
                      disabled={!prefs}
                    />
                    <SegmentButton
                      label="English"
                      active={prefs?.interviewLanguage === 'en'}
                      onPress={() => prefs && persistPrefs({ ...prefs, interviewLanguage: 'en' })}
                      palette={{ ...palette, background: CREAM_BG }}
                      disabled={!prefs}
                    />
                  </View>
                </View>

                <View style={{ gap: 8 }}>
                  <ThemedText style={{ color: palette.icon, fontSize: 13 }}>反馈方式</ThemedText>
                  <View style={styles.segment}>
                    <SegmentButton
                      label="每轮给反馈"
                      active={prefs?.feedbackMode === 'per_turn'}
                      onPress={() => prefs && persistPrefs({ ...prefs, feedbackMode: 'per_turn' })}
                      palette={{ ...palette, background: CREAM_BG }}
                      disabled={!prefs}
                    />
                    <SegmentButton
                      label="总结时反馈"
                      active={prefs?.feedbackMode === 'summary'}
                      onPress={() => prefs && persistPrefs({ ...prefs, feedbackMode: 'summary' })}
                      palette={{ ...palette, background: CREAM_BG }}
                      disabled={!prefs}
                    />
                  </View>
                </View>
              </CardBody>
            </Card>

            <View style={styles.standaloneActions}>
              <Pressable
                onPress={onChangePassword}
                style={({ pressed }) => [
                  styles.standaloneRow,
                  { borderColor: palette.cardBorder, backgroundColor: CARD_CREAM, opacity: pressed ? 0.88 : 1 },
                ]}>
                <MaterialIcons name="lock-outline" size={22} color={palette.text} />
                <ThemedText style={{ flex: 1, fontWeight: '700' }}>修改密码</ThemedText>
                <ThemedText style={{ color: palette.icon }}>›</ThemedText>
              </Pressable>

              <Pressable
                onPress={onLogout}
                style={({ pressed }) => [
                  styles.standaloneRow,
                  { borderColor: palette.cardBorder, backgroundColor: CARD_CREAM, opacity: pressed ? 0.88 : 1 },
                ]}>
                <MaterialIcons
                  name={loggedIn ? 'logout' : 'login'}
                  size={22}
                  color={loggedIn ? palette.danger : palette.tint}
                />
                <ThemedText
                  style={{ flex: 1, fontWeight: '700', color: loggedIn ? palette.danger : palette.tint }}>
                  {loggedIn ? '退出登录' : '登录'}
                </ThemedText>
                <ThemedText style={{ color: palette.icon }}>›</ThemedText>
              </Pressable>
            </View>
              </PageFrame>
            </ScrollView>
          </WebShell>
        )}

        <Modal visible={pwdOpen} transparent animationType="fade" onRequestClose={() => !pwdBusy && setPwdOpen(false)}>
          <Pressable style={styles.modalOverlay} onPress={() => !pwdBusy && setPwdOpen(false)}>
            <Pressable style={[styles.modalCard, { backgroundColor: palette.card, borderColor: palette.cardBorder }]} onPress={() => {}}>
              <ThemedText type="defaultSemiBold" style={{ marginBottom: 12 }}>
                修改密码
              </ThemedText>
              <ThemedTextInput
                placeholder="当前密码"
                placeholderTextColor={palette.icon}
                secureTextEntry
                value={pwdCurrent}
                onChangeText={setPwdCurrent}
                style={[styles.pwdInput, { borderColor: palette.cardBorder, color: palette.text }]}
              />
              <ThemedTextInput
                placeholder="新密码（至少 6 位）"
                placeholderTextColor={palette.icon}
                secureTextEntry
                value={pwdNew}
                onChangeText={setPwdNew}
                style={[styles.pwdInput, { borderColor: palette.cardBorder, color: palette.text }]}
              />
              <ThemedTextInput
                placeholder="确认新密码"
                placeholderTextColor={palette.icon}
                secureTextEntry
                value={pwdNew2}
                onChangeText={setPwdNew2}
                style={[styles.pwdInput, { borderColor: palette.cardBorder, color: palette.text }]}
              />
              <View style={{ flexDirection: 'row', gap: 12, marginTop: 8 }}>
                <Pressable
                  onPress={() => !pwdBusy && setPwdOpen(false)}
                  style={[styles.modalBtn, { borderColor: palette.cardBorder, flex: 1 }]}>
                  <ThemedText style={{ textAlign: 'center', fontWeight: '700' }}>取消</ThemedText>
                </Pressable>
                <Pressable
                  disabled={pwdBusy}
                  onPress={submitChangePassword}
                  style={[styles.modalBtn, { backgroundColor: palette.tint, flex: 1, opacity: pwdBusy ? 0.6 : 1 }]}>
                  <ThemedText style={{ textAlign: 'center', fontWeight: '800', color: '#fff' }}>{pwdBusy ? '提交中…' : '确定'}</ThemedText>
                </Pressable>
              </View>
            </Pressable>
          </Pressable>
        </Modal>

        <Modal visible={editKind !== null} transparent animationType="fade" onRequestClose={() => !fieldBusy && setEditKind(null)}>
          <Pressable style={styles.modalOverlay} onPress={() => !fieldBusy && setEditKind(null)}>
            <Pressable style={[styles.modalCard, { backgroundColor: CARD_CREAM, borderColor: palette.cardBorder }]} onPress={() => {}}>
              <ThemedText type="defaultSemiBold" style={{ marginBottom: 8 }}>
                {editKind === 'username' ? '修改用户名' : editKind === 'email' ? '修改邮箱' : '修改座右铭'}
              </ThemedText>
              <ThemedTextInput
                value={editDraft}
                onChangeText={setEditDraft}
                placeholder={
                  editKind === 'username'
                    ? '2–32 位字母数字下划线'
                    : editKind === 'email'
                      ? 'name@example.com'
                      : '写一句激励自己的话'
                }
                placeholderTextColor={palette.icon}
                autoCapitalize={editKind === 'email' ? 'none' : 'none'}
                keyboardType={editKind === 'email' ? 'email-address' : 'default'}
                multiline={editKind === 'motto'}
                numberOfLines={editKind === 'motto' ? 4 : 1}
                editable={!fieldBusy}
                style={[
                  styles.fieldEditInput,
                  {
                    borderColor: palette.cardBorder,
                    color: palette.text,
                    backgroundColor: CREAM_BG,
                    minHeight: editKind === 'motto' ? 100 : 44,
                  },
                ]}
              />
              <View style={{ flexDirection: 'row', gap: 12, marginTop: 8 }}>
                <Pressable
                  onPress={() => !fieldBusy && setEditKind(null)}
                  style={[styles.modalBtn, { borderColor: palette.cardBorder, flex: 1 }]}>
                  <ThemedText style={{ textAlign: 'center', fontWeight: '700' }}>取消</ThemedText>
                </Pressable>
                <Pressable
                  disabled={fieldBusy}
                  onPress={() => void submitFieldEdit()}
                  style={[styles.modalBtn, { backgroundColor: palette.tint, flex: 1, opacity: fieldBusy ? 0.6 : 1 }]}>
                  <ThemedText style={{ textAlign: 'center', fontWeight: '800', color: '#fff' }}>
                    {fieldBusy ? '保存中…' : '保存'}
                  </ThemedText>
                </Pressable>
              </View>
            </Pressable>
          </Pressable>
        </Modal>

      </SafeAreaView>
    </ThemedView>
  );
}

function Row(props: {
  label: string;
  value: string;
  palette: (typeof Colors)['light'] | (typeof Colors)['dark'];
  mutedValue?: boolean;
}) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, flex: 1, alignItems: 'center' }}>
      <ThemedText style={{ color: props.palette.icon, minWidth: 72 }}>{props.label}</ThemedText>
      <ThemedText
        style={{
          flex: 1,
          fontWeight: '700',
          textAlign: 'right',
          color: props.mutedValue ? props.palette.icon : props.palette.text,
        }}
        numberOfLines={props.label === '座右铭' ? 4 : 2}>
        {props.value}
      </ThemedText>
    </View>
  );
}

function SegmentButton(props: {
  label: string;
  active: boolean;
  onPress: () => void;
  palette: (typeof Colors)['light'] | (typeof Colors)['dark'];
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={props.onPress}
      disabled={props.disabled}
      style={[
        styles.segBtn,
        {
          borderColor: props.active ? props.palette.tint : props.palette.cardBorder,
          backgroundColor: props.active ? 'rgba(22,119,255,0.12)' : props.palette.background,
          opacity: props.disabled ? 0.45 : 1,
        },
      ]}>
      <ThemedText style={{ fontWeight: '800', fontSize: 13, color: props.active ? props.palette.tint : props.palette.text }}>
        {props.label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  loadingBox: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  body: { padding: 16, gap: 12, paddingBottom: 32 },
  hintBanner: {
    padding: 12,
    borderRadius: UI.radiusLg,
    borderWidth: 1,
  },
  card: { borderRadius: UI.radius },
  avatarPress: { alignItems: 'center', justifyContent: 'center' },
  avatarWrap: {
    overflow: 'hidden',
    borderWidth: 2,
    backgroundColor: 'rgba(22,119,255,0.08)',
  },
  avatarOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarBadge: {
    position: 'absolute',
    right: 4,
    bottom: 4,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.95)',
  },
  cardShadow: {
    shadowColor: '#1e293b',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.14,
    shadowRadius: 18,
    elevation: 10,
  },
  editRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 2,
    width: '100%',
  },
  standaloneActions: {
    gap: 10,
    marginTop: 2,
  },
  standaloneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderRadius: UI.radiusLg,
    borderWidth: 1,
  },
  fieldEditInput: {
    borderWidth: 1,
    borderRadius: UI.radius,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    textAlignVertical: 'top',
  },
  rolePick: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignSelf: 'stretch', justifyContent: 'center' },
  roleBubble: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 999,
    borderWidth: 1,
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: UI.radius,
    borderWidth: 1,
  },
  roundRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  roundChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    minWidth: 44,
    alignItems: 'center',
  },
  segment: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  segBtn: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: UI.radiusLg,
    borderWidth: 1,
    flex: 1,
    alignItems: 'center',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.45)',
    justifyContent: 'center',
    padding: 24,
  },
  modalCard: {
    borderRadius: UI.radiusLg,
    borderWidth: 1,
    padding: 16,
    gap: 10,
  },
  pwdInput: {
    borderWidth: 1,
    borderRadius: UI.radius,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
  },
  modalBtn: {
    paddingVertical: 12,
    borderRadius: UI.radius,
    borderWidth: 1,
  },
  agentPickRow: {
    borderWidth: 1,
    borderRadius: UI.radius,
    paddingVertical: 10,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
});
