import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Image } from 'expo-image';
import React, { useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app/app-header';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { getApiBaseUrl } from '@/constants/api';
import { UI } from '@/constants/theme';
import { loginWithPassword } from '@/lib/api/auth';
import { cacheProfileFromServer, saveUsername } from '@/lib/auth/session';
import { useRouter } from 'expo-router';

/** 用户名：字母数字下划线，2–32 位 */
function isValidUsername(v: string) {
  const s = v.trim();
  return /^[a-zA-Z0-9_]{2,32}$/.test(s);
}

export default function LoginScreen() {
  const router = useRouter();
  const { width, height } = useWindowDimensions();
  const heroSize = Math.round(Math.min(width - 32, height * 0.25));

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [showPwd, setShowPwd] = useState(false);

  const [focusUser, setFocusUser] = useState(false);
  const [focusPwd, setFocusPwd] = useState(false);

  const primary = '#1677FF';
  const border = '#E5E7EB';
  const bg = '#FFFFFF';
  const mutedText = '#94A3B8';

  const canLogin = useMemo(
    () => isValidUsername(username) && password.length >= 6,
    [username, password],
  );

  return (
    <ThemedView style={[styles.container, { backgroundColor: bg }]}>
      <SafeAreaView style={styles.container} edges={['top']}>
        <AppHeader title="登录" leading="none" />

        <View style={styles.body}>
          <View style={styles.form}>
            <View style={[styles.heroImageWrap, { width: heroSize, height: heroSize, borderRadius: heroSize / 2 }]}>
              <Image
                source={require('@/logo/agent_wisdom.png')}
                style={styles.heroImage}
                contentFit="cover"
                transition={120}
              />
            </View>

            <TextInput
              value={username}
              onChangeText={setUsername}
              placeholder="用户名"
              placeholderTextColor={mutedText}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="username"
              onFocus={() => setFocusUser(true)}
              onBlur={() => setFocusUser(false)}
              style={[
                styles.input,
                {
                  borderColor: focusUser ? primary : border,
                  color: focusUser ? primary : '#0F172A',
                  backgroundColor: bg,
                },
              ]}
            />

            <View style={styles.passwordWrap}>
              <TextInput
                value={password}
                onChangeText={setPassword}
                placeholder="密码"
                placeholderTextColor={mutedText}
                secureTextEntry={!showPwd}
                autoCapitalize="none"
                autoComplete="password"
                onFocus={() => setFocusPwd(true)}
                onBlur={() => setFocusPwd(false)}
                style={[
                  styles.input,
                  styles.inputWithIcon,
                  {
                    borderColor: focusPwd ? primary : border,
                    color: focusPwd ? primary : '#0F172A',
                    backgroundColor: bg,
                  },
                ]}
              />
              <Pressable onPress={() => setShowPwd((v) => !v)} hitSlop={10} style={styles.eyeBtn}>
                <MaterialIcons name={showPwd ? 'visibility-off' : 'visibility'} size={20} color={mutedText} />
              </Pressable>
            </View>

            <Pressable
              disabled={!canLogin}
              onPress={async () => {
                const base = getApiBaseUrl();
                if (base) {
                  try {
                    const r = await loginWithPassword(username.trim(), password);
                    await cacheProfileFromServer({
                      username: r.username,
                      email: r.email,
                      targetRoleId: r.targetRoleId,
                      interviewPrefs: r.interviewPrefs,
                      avatar: r.avatar,
                      motto: r.motto,
                      currentTheme: r.currentTheme,
                    });
                  } catch (e: any) {
                    Alert.alert('登录失败', e?.message ?? '请检查网络与账号密码');
                    return;
                  }
                } else {
                  try {
                    await saveUsername(username.trim());
                  } catch {
                    /* ignore storage errors */
                  }
                }
                router.replace('/home');
              }}
              style={({ pressed }) => [
                styles.primaryBtn,
                {
                  backgroundColor: primary,
                  opacity: !canLogin ? 0.45 : pressed ? 0.9 : 1,
                  transform: [{ translateY: pressed ? -2 : 0 }],
                },
              ]}>
              <ThemedText style={{ color: '#fff', fontWeight: '900' }}>登录</ThemedText>
            </Pressable>

            <View style={styles.helperRow}>
              <Pressable
                onPress={() => setRemember((v) => !v)}
                style={({ pressed }) => [{ opacity: pressed ? 0.8 : 1 }, styles.rememberRow]}>
                <View style={[styles.checkbox, { borderColor: border, backgroundColor: remember ? primary : 'transparent' }]}>
                  {remember ? <MaterialIcons name="check" size={16} color="#fff" /> : null}
                </View>
                <ThemedText style={{ color: mutedText }}>记住我</ThemedText>
              </Pressable>

              <Pressable onPress={() => {}} style={({ pressed }) => [{ opacity: pressed ? 0.8 : 1 }]}>
                {({ pressed }) => (
                  <ThemedText style={{ color: pressed ? primary : mutedText, fontWeight: '700' }}>忘记密码？</ThemedText>
                )}
              </Pressable>
            </View>

            <Pressable
              onPress={() => router.replace('/register')}
              style={({ pressed }) => [{ opacity: pressed ? 0.8 : 1 }, styles.bottomLink]}>
              <ThemedText style={{ color: mutedText }}>
                还没有账号？
                <ThemedText style={{ color: primary, fontWeight: '900' }}> 去注册</ThemedText>
              </ThemedText>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  body: { flex: 1, paddingHorizontal: 16, paddingTop: 8 },
  form: { gap: 12, paddingTop: 6 },
  heroImageWrap: {
    alignSelf: 'center',
    overflow: 'hidden',
    marginBottom: 12,
    backgroundColor: '#F1F5F9',
  },
  heroImage: {
    width: '100%',
    height: '100%',
  },
  input: {
    height: 48,
    borderWidth: 1,
    borderRadius: UI.radiusLg,
    paddingHorizontal: 14,
    fontSize: 16,
  },
  passwordWrap: { position: 'relative' },
  inputWithIcon: { paddingRight: 44 },
  eyeBtn: {
    position: 'absolute',
    right: 10,
    top: 0,
    height: 48,
    width: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtn: {
    height: 52,
    borderRadius: UI.radiusLg,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
    ...UI.shadow,
  },
  helperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  rememberRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  checkbox: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomLink: { alignSelf: 'center', marginTop: 14, paddingVertical: 8 },
});
