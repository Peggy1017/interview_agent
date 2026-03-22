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
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';

import { AppHeader } from '@/components/app/app-header';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { getApiBaseUrl } from '@/constants/api';
import { Colors, UI } from '@/constants/theme';
import { changePasswordRemote } from '@/lib/api/auth';
import { fetchUserProfile, patchUserProfile, type ServerUserProfile } from '@/lib/api/user-profile';
import {
  cacheProfileFromServer,
  getAvatarUrl,
  getEmail,
  getInterviewPrefs,
  getMotto,
  getTargetRoleId,
  getUsername,
  logoutLocal,
  saveInterviewPrefs,
  saveMottoLocal,
  saveTargetRoleId,
  type InterviewPrefs,
} from '@/lib/auth/session';
import { ROLES, type RoleId } from '@/lib/content/roles';
import { useColorScheme } from '@/hooks/use-color-scheme';

const ROUND_OPTIONS = [5, 8, 10, 12, 15] as const;

function cacheFieldsFromServer(p: ServerUserProfile) {
  return {
    username: p.username,
    email: p.email,
    targetRoleId: p.targetRoleId,
    interviewPrefs: p.interviewPrefs,
    avatar: p.avatar,
    motto: p.motto,
    currentTheme: p.currentTheme,
  };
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
  const [avatarUri, setAvatarUri] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [profileHint, setProfileHint] = useState<string | null>(null);
  /** 与 MongoDB User 对齐的展示字段 */
  const [motto, setMotto] = useState('');
  const [mottoBusy, setMottoBusy] = useState(false);
  const [avatarUploading, setAvatarUploading] = useState(false);

  const [pwdOpen, setPwdOpen] = useState(false);
  const [pwdCurrent, setPwdCurrent] = useState('');
  const [pwdNew, setPwdNew] = useState('');
  const [pwdNew2, setPwdNew2] = useState('');
  const [pwdBusy, setPwdBusy] = useState(false);
  const initialLoad = useRef(true);

  const loadLocalFallback = useCallback(async (u: string) => {
    const e = (await getEmail())?.trim() ?? '';
    const tr = (await getTargetRoleId()) as RoleId | null;
    const p = await getInterviewPrefs();
    const av = await getAvatarUrl();
    const mo = await getMotto();
    setUsername(u || '未登录');
    setEmail(e || '未填写');
    setTargetRoleId(tr === 'web_frontend' ? 'web_frontend' : 'java_backend');
    setPrefs(p);
    setAvatarUri(av);
    setMotto(mo?.trim() ?? '');
  }, []);

  const load = useCallback(async () => {
    setProfileHint(null);
    const u = (await getUsername())?.trim() ?? '';
    if (!u) {
      setUsername('未登录');
      setEmail('未填写');
      setPrefs(await getInterviewPrefs());
      setMotto('');
      setLoading(false);
      return;
    }

    if (apiBase) {
      try {
        const p = await fetchUserProfile(u);
        await cacheProfileFromServer(cacheFieldsFromServer(p));
        setUsername(p.username);
        setEmail(p.email);
        setTargetRoleId(p.targetRoleId);
        setPrefs(p.interviewPrefs);
        setAvatarUri(p.avatar);
        setMotto(p.motto?.trim() ?? '');
      } catch (e: any) {
        const msg = String(e?.message ?? '');
        const is404 = msg.includes('404') || /not\s*found/i.test(msg);
        setProfileHint(
          is404
            ? `服务器找不到用户「${u}」（HTTP 404）。常见原因：① 曾在未配置后端时仅用本机登录，数据库里尚无该账号——请到「注册」用同一用户名注册，或换已注册账号登录；② 用户名与库里不一致（区分大小写）。当前已显示本机缓存。`
            : msg
              ? `无法从服务器加载资料：${msg}，已显示本地缓存。`
              : '无法从服务器加载资料，已显示本地缓存。'
        );
        await loadLocalFallback(u);
      }
    } else {
      setProfileHint('未配置 EXPO_PUBLIC_API_BASE_URL，资料仅保存在本机。');
      await loadLocalFallback(u);
    }
    setLoading(false);
  }, [apiBase, loadLocalFallback]);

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
        await cacheProfileFromServer(cacheFieldsFromServer(updated));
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

  const persistTargetRole = async (rid: RoleId) => {
    setTargetRoleId(rid);
    const user = (await getUsername())?.trim();
    if (apiBase && user) {
      try {
        const updated = await patchUserProfile(user, { targetRoleId: rid });
        await cacheProfileFromServer(cacheFieldsFromServer(updated));
        setAvatarUri(updated.avatar);
        setMotto(updated.motto?.trim() ?? '');
      } catch (e: any) {
        Alert.alert('同步失败', e?.message ?? '请检查网络与后端');
        await saveTargetRoleId(rid);
      }
    } else {
      await saveTargetRoleId(rid);
    }
  };

  const persistMotto = async (next: string) => {
    const user = (await getUsername())?.trim();
    if (!apiBase || !user) {
      setMotto(next);
      await saveMottoLocal(next.trim() ? next : null);
      return;
    }
    setMottoBusy(true);
    try {
      const updated = await patchUserProfile(user, { motto: next.trim() ? next.trim() : null });
      await cacheProfileFromServer(cacheFieldsFromServer(updated));
      setMotto(updated.motto?.trim() ?? '');
    } catch (e: any) {
      Alert.alert('同步失败', e?.message ?? '请检查网络与后端');
    } finally {
      setMottoBusy(false);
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
        await cacheProfileFromServer(cacheFieldsFromServer(updated));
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
      await cacheProfileFromServer(cacheFieldsFromServer(updated));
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

  const onLogout = () => {
    Alert.alert('退出登录', '确定要退出当前账号吗？', [
      { text: '取消', style: 'cancel' },
      {
        text: '退出',
        style: 'destructive',
        onPress: async () => {
          await logoutLocal();
          router.replace('/login');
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

  const roleName = ROLES.find((r) => r.id === targetRoleId)?.name ?? targetRoleId;

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.container} edges={['top']}>
        <AppHeader title="个人中心" onPressMenu={() => router.back()} />
        {loading ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator size="large" color={palette.tint} />
          </View>
        ) : (
          <ScrollView
            contentContainerStyle={styles.body}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={palette.tint} />}>
            {profileHint ? (
              <View style={[styles.hintBanner, { backgroundColor: palette.muted, borderColor: palette.cardBorder }]}>
                <ThemedText style={{ color: palette.icon, fontSize: 13 }}>{profileHint}</ThemedText>
              </View>
            ) : null}

            <Card style={styles.card}>
              <CardHeader>
                <ThemedText type="defaultSemiBold">用户信息</ThemedText>
                <ThemedText style={{ color: palette.icon }}>
                  {apiBase ? '数据来自 MongoDB（后端）' : '后端未连接，仅本机缓存'}
                </ThemedText>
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
                <ThemedText style={{ color: palette.icon, fontSize: 12 }}>点击头像上传或更换（需已配置后端并登录）</ThemedText>
                <View style={{ width: '100%', gap: 8 }}>
                  <Row label="用户名" value={username} palette={palette} />
                  <Row label="邮箱" value={email} palette={palette} />
                  <Row label="目标岗位" value={roleName} palette={palette} />
                </View>
                <View style={{ width: '100%', gap: 6 }}>
                  <ThemedText style={{ color: palette.icon, fontSize: 13 }}>座右铭</ThemedText>
                  <TextInput
                    value={motto}
                    editable={!mottoBusy}
                    onChangeText={setMotto}
                    onEndEditing={() => void persistMotto(motto)}
                    placeholder="写一句激励自己的话"
                    placeholderTextColor={palette.icon}
                    multiline
                    style={[
                      styles.mottoInput,
                      { borderColor: palette.cardBorder, color: palette.text, backgroundColor: palette.background },
                    ]}
                  />
                </View>
                <ThemedText style={{ color: palette.icon, fontSize: 13, alignSelf: 'flex-start' }}>
                  切换目标岗位后，新开始的面试将按该岗位题库与标准进行；已配置后端时会同步到数据库。
                </ThemedText>
                <View style={styles.rolePick}>
                  {ROLES.map((r) => (
                    <Pressable
                      key={r.id}
                      onPress={() => persistTargetRole(r.id)}
                      style={[
                        styles.roleChip,
                        {
                          borderColor: targetRoleId === r.id ? palette.tint : palette.cardBorder,
                          backgroundColor: targetRoleId === r.id ? 'rgba(22,119,255,0.12)' : palette.background,
                        },
                      ]}>
                      <ThemedText style={{ fontWeight: '800', color: targetRoleId === r.id ? palette.tint : palette.text, fontSize: 13 }}>
                        {r.name}
                      </ThemedText>
                    </Pressable>
                  ))}
                </View>
              </CardBody>
            </Card>

            <Card style={styles.card}>
              <CardHeader>
                <ThemedText type="defaultSemiBold">设置</ThemedText>
                <ThemedText style={{ color: palette.icon }}>面试偏好与账号安全</ThemedText>
              </CardHeader>
              <CardBody style={{ gap: 16 }}>
                <ThemedText type="defaultSemiBold">面试偏好</ThemedText>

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
                            backgroundColor: prefs?.interviewRounds === n ? 'rgba(22,119,255,0.12)' : palette.background,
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
                      palette={palette}
                      disabled={!prefs}
                    />
                    <SegmentButton
                      label="English"
                      active={prefs?.interviewLanguage === 'en'}
                      onPress={() => prefs && persistPrefs({ ...prefs, interviewLanguage: 'en' })}
                      palette={palette}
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
                      palette={palette}
                      disabled={!prefs}
                    />
                    <SegmentButton
                      label="总结时反馈"
                      active={prefs?.feedbackMode === 'summary'}
                      onPress={() => prefs && persistPrefs({ ...prefs, feedbackMode: 'summary' })}
                      palette={palette}
                      disabled={!prefs}
                    />
                  </View>
                </View>

                <ThemedText style={{ color: palette.icon, fontSize: 12 }}>
                  说明：已连接后端时偏好会写入 MongoDB；引擎与提示词可在后续版本读取该配置。
                </ThemedText>

                <Pressable
                  onPress={onChangePassword}
                  style={({ pressed }) => [styles.settingRow, { opacity: pressed ? 0.75 : 1, borderColor: palette.cardBorder }]}>
                  <MaterialIcons name="lock-outline" size={22} color={palette.text} />
                  <ThemedText style={{ flex: 1, fontWeight: '700' }}>修改密码</ThemedText>
                  <ThemedText style={{ color: palette.icon }}>›</ThemedText>
                </Pressable>

                <Pressable
                  onPress={onLogout}
                  style={({ pressed }) => [styles.settingRow, { opacity: pressed ? 0.75 : 1, borderColor: palette.cardBorder }]}>
                  <MaterialIcons name="logout" size={22} color={palette.danger} />
                  <ThemedText style={{ flex: 1, fontWeight: '700', color: palette.danger }}>退出登录</ThemedText>
                  <ThemedText style={{ color: palette.icon }}>›</ThemedText>
                </Pressable>
              </CardBody>
            </Card>
          </ScrollView>
        )}

        <Modal visible={pwdOpen} transparent animationType="fade" onRequestClose={() => !pwdBusy && setPwdOpen(false)}>
          <Pressable style={styles.modalOverlay} onPress={() => !pwdBusy && setPwdOpen(false)}>
            <Pressable style={[styles.modalCard, { backgroundColor: palette.card, borderColor: palette.cardBorder }]} onPress={() => {}}>
              <ThemedText type="defaultSemiBold" style={{ marginBottom: 12 }}>
                修改密码
              </ThemedText>
              <TextInput
                placeholder="当前密码"
                placeholderTextColor={palette.icon}
                secureTextEntry
                value={pwdCurrent}
                onChangeText={setPwdCurrent}
                style={[styles.pwdInput, { borderColor: palette.cardBorder, color: palette.text }]}
              />
              <TextInput
                placeholder="新密码（至少 6 位）"
                placeholderTextColor={palette.icon}
                secureTextEntry
                value={pwdNew}
                onChangeText={setPwdNew}
                style={[styles.pwdInput, { borderColor: palette.cardBorder, color: palette.text }]}
              />
              <TextInput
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
      </SafeAreaView>
    </ThemedView>
  );
}

function Row(props: { label: string; value: string; palette: (typeof Colors)['light'] | (typeof Colors)['dark'] }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
      <ThemedText style={{ color: props.palette.icon, minWidth: 72 }}>{props.label}</ThemedText>
      <ThemedText style={{ flex: 1, fontWeight: '700', textAlign: 'right' }} numberOfLines={2}>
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
  mottoInput: {
    minHeight: 64,
    borderWidth: 1,
    borderRadius: UI.radius,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    textAlignVertical: 'top',
  },
  rolePick: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignSelf: 'stretch', justifyContent: 'center' },
  roleChip: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: UI.radiusLg,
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
});
