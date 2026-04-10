import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import React, { useMemo, useState } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { TiltHeroImage } from '@/components/auth/tilt-hero-image';
import { AppHeader } from '@/components/app/app-header';
import { PageFrame } from '@/components/app/page-frame';
import { ThemedText } from '@/components/themed-text';
import { ThemedTextInput } from '@/components/themed-text-input';
import { ThemedView } from '@/components/themed-view';
import { getApiBaseUrl } from '@/constants/api';
import { brandHeaderTitleStyle, Colors, UI } from '@/constants/theme';
import { registerAccount } from '@/lib/api/auth';
import { cacheProfileFromServer, saveEmail, saveTargetRoleId, saveUsername } from '@/lib/auth/session';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useRouter } from 'expo-router';

const CREAM_BG = '#FFF8F0';
const INPUT_BG = '#FFFFFF';

const BRAND_TITLE = '面面小智';
const SLOGAN = 'AI 陪你练 面试更从容';
/** 与首页主按钮一致的浅蓝 */
const ACCENT = '#6EB0F8';

function isValidUsername(v: string) {
  const s = v.trim();
  return /^[a-zA-Z0-9_]{2,32}$/.test(s);
}

function isValidEmail(v: string) {
  const s = v.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
}

export default function RegisterScreen() {
  const router = useRouter();
  const scheme = useColorScheme();
  const palette = Colors[scheme ?? 'light'];
  const { width, height } = useWindowDimensions();
  const heroSize = Math.round(Math.min(width - 32, height * 0.25));

  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [agree, setAgree] = useState(false);
  const [showPwd, setShowPwd] = useState(false);
  const [showPwd2, setShowPwd2] = useState(false);

  const canRegister = useMemo(() => {
    if (!agree) return false;
    if (!isValidUsername(username)) return false;
    if (!isValidEmail(email)) return false;
    if (password.length < 6) return false;
    if (password !== password2) return false;
    return true;
  }, [agree, username, email, password, password2]);

  const inputBorder = palette.cardBorder;

  return (
    <ThemedView style={[styles.container, { backgroundColor: CREAM_BG }]}>
      <SafeAreaView style={styles.container} edges={['top']}>
        <AppHeader title={BRAND_TITLE} leading="none" titleStyle={brandHeaderTitleStyle} />

        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[styles.scrollContent, Platform.OS === 'web' && styles.scrollContentWeb]}
          showsVerticalScrollIndicator={false}>
          <PageFrame>
            <View style={[styles.form, Platform.OS === 'web' && styles.formWeb]}>
            <TiltHeroImage size={heroSize} source={require('@/logo/agent_wisdom.png')} />

            <ThemedTextInput
              value={username}
              onChangeText={setUsername}
              placeholder="用户名（2–32 位字母数字下划线）"
              placeholderTextColor={palette.icon}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="username"
              style={[styles.input, { borderColor: inputBorder, backgroundColor: INPUT_BG, color: palette.text }]}
            />

            <ThemedTextInput
              value={email}
              onChangeText={setEmail}
              placeholder="邮箱"
              placeholderTextColor={palette.icon}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              style={[styles.input, { borderColor: inputBorder, backgroundColor: INPUT_BG, color: palette.text }]}
            />

            <View style={styles.passwordWrap}>
              <ThemedTextInput
                value={password}
                onChangeText={setPassword}
                placeholder="密码（至少 6 位）"
                placeholderTextColor={palette.icon}
                secureTextEntry={!showPwd}
                autoComplete="new-password"
                autoCapitalize="none"
                style={[
                  styles.input,
                  styles.inputWithIcon,
                  { borderColor: inputBorder, backgroundColor: INPUT_BG, color: palette.text },
                ]}
              />
              <Pressable onPress={() => setShowPwd((v) => !v)} hitSlop={10} style={styles.eyeBtn}>
                <MaterialIcons name={showPwd ? 'visibility-off' : 'visibility'} size={20} color={palette.icon} />
              </Pressable>
            </View>

            <View style={styles.passwordWrap}>
              <ThemedTextInput
                value={password2}
                onChangeText={setPassword2}
                placeholder="确认密码"
                placeholderTextColor={palette.icon}
                secureTextEntry={!showPwd2}
                autoComplete="new-password"
                autoCapitalize="none"
                style={[
                  styles.input,
                  styles.inputWithIcon,
                  { borderColor: inputBorder, backgroundColor: INPUT_BG, color: palette.text },
                ]}
              />
              <Pressable onPress={() => setShowPwd2((v) => !v)} hitSlop={10} style={styles.eyeBtn}>
                <MaterialIcons name={showPwd2 ? 'visibility-off' : 'visibility'} size={20} color={palette.icon} />
              </Pressable>
            </View>

            <Pressable
              disabled={!canRegister}
              onPress={async () => {
                const base = getApiBaseUrl();
                if (base) {
                  try {
                    const r = await registerAccount({
                      username: username.trim(),
                      email: email.trim(),
                      password,
                      targetRoleId: 'java_backend',
                    });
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
                    Alert.alert('注册失败', e?.message ?? '请检查网络或更换用户名/邮箱');
                    return;
                  }
                } else {
                  try {
                    await saveUsername(username.trim());
                    await saveEmail(email.trim());
                    await saveTargetRoleId('java_backend');
                  } catch {
                    /* ignore */
                  }
                }
                router.replace('/login');
              }}
              style={({ pressed }) => [
                styles.primaryBtn,
                {
                  backgroundColor: ACCENT,
                  opacity: !canRegister ? 0.45 : pressed ? 0.85 : 1,
                },
              ]}>
              <ThemedText style={{ color: '#fff', fontWeight: '900' }}>注册</ThemedText>
            </Pressable>

            <Pressable onPress={() => setAgree((v) => !v)} style={styles.agreeRow}>
              <View style={[styles.checkbox, { borderColor: inputBorder, backgroundColor: agree ? ACCENT : 'transparent' }]}>
                {agree ? <MaterialIcons name="check" size={16} color="#fff" /> : null}
              </View>
              <ThemedText style={{ color: palette.icon }}>
                我已阅读并同意
                <ThemedText style={{ color: ACCENT, fontWeight: '800' }}>《用户协议》</ThemedText>
                <ThemedText style={{ color: palette.icon }}> </ThemedText>
                <ThemedText style={{ color: ACCENT, fontWeight: '800' }}>《隐私政策》</ThemedText>
              </ThemedText>
            </Pressable>

            <Pressable
              onPress={() => router.push('/login')}
              style={({ pressed }) => [{ opacity: pressed ? 0.7 : 1 }, styles.bottomLink]}>
              <ThemedText style={{ color: palette.icon }}>
                已有账号？
                <ThemedText style={{ color: ACCENT, fontWeight: '900' }}> 去登录</ThemedText>
              </ThemedText>
            </Pressable>
          </View>

          <View style={[styles.sloganBlock, Platform.OS === 'web' && styles.sloganBlockWeb]}>
            <ThemedText style={styles.slogan}>{SLOGAN}</ThemedText>
            </View>
          </PageFrame>
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 28,
  },
  scrollContentWeb: {
    alignItems: 'center',
  },
  form: { gap: 12, paddingTop: 36, width: '100%' },
  formWeb: {
    maxWidth: 400,
    alignSelf: 'center',
  },
  sloganBlock: {
    flexGrow: 1,
    justifyContent: 'flex-end',
    paddingTop: 32,
    paddingBottom: 34,
    minHeight: 80,
  },
  sloganBlockWeb: {
    alignSelf: 'stretch',
    width: '100%',
    maxWidth: '100%',
  },
  slogan: {
    textAlign: 'center',
    fontSize: 18,
    lineHeight: 26,
    color: '#78716C',
    letterSpacing: 0.5,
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
    height: 48,
    borderRadius: UI.radiusLg,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
    ...UI.shadow,
  },
  agreeRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  checkbox: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomLink: { alignSelf: 'center', marginTop: 10, paddingVertical: 8 },
});
