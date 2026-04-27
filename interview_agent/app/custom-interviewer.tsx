import React, { useCallback, useMemo, useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';

import { AppHeader } from '@/components/app/app-header';
import { PageFrame } from '@/components/app/page-frame';
import { WebShell } from '@/components/app/web-shell';
import { ThemedText } from '@/components/themed-text';
import { ThemedTextInput } from '@/components/themed-text-input';
import { ThemedView } from '@/components/themed-view';
import { AppButton } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { getApiBaseUrl } from '@/constants/api';
import { Colors, UI } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';

const CREAM_BG = '#FFF8F0';
const CARD_CREAM = '#FFFBF5';
const ACCENT = '#6EB0F8';
const INPUT_BG = '#FFFFFF';

type UploadMdResult = {
  ok: boolean;
  saved?: { knowledgeRootKey: string; category: string; fileName: string };
  java?: { ok: boolean; message?: string; error?: string };
  error?: string;
};

type PickedMdFile = {
  uri: string;
  name: string;
  mimeType?: string | null;
  /** Web: 原生 File（无需依赖 expo-document-picker） */
  file?: File;
};

type CreateRoleResult = {
  ok: boolean;
  role: { roleId: string; displayName: string; group: string; aiId: string; knowledgeRootKey: string };
};

async function createCustomRole(apiBase: string, displayName: string): Promise<CreateRoleResult> {
  const url = `${apiBase.replace(/\/$/, '')}/api/roles/custom`;
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ displayName }) });
  const text = await res.text();
  if (!res.ok) {
    try {
      const j = JSON.parse(text) as { error?: string };
      throw new Error(j.error ?? `HTTP ${res.status}`);
    } catch {
      throw new Error(`HTTP ${res.status}: ${text.slice(0, 240)}`);
    }
  }
  return JSON.parse(text) as CreateRoleResult;
}

async function uploadKnowledgeMd(opts: {
  apiBase: string;
  uri: string;
  name: string;
  mimeType?: string | null;
  file?: File;
  category: 'Basic_Knowledge' | 'Practical';
  knowledgeRootKey: string;
}): Promise<UploadMdResult> {
  const url = `${opts.apiBase.replace(/\/$/, '')}/api/knowledge/upload-md`;
  const form = new FormData();
  form.append('category', opts.category);
  form.append('knowledgeRootKey', opts.knowledgeRootKey);

  if (Platform.OS === 'web') {
    if (opts.file) {
      form.append('file', opts.file, opts.name);
    } else {
      const resp = await fetch(opts.uri);
      const blob = await resp.blob();
      form.append('file', blob, opts.name);
    }
  } else {
    form.append(
      'file',
      {
        uri: opts.uri,
        name: opts.name,
        type: opts.mimeType ?? 'text/markdown',
      } as unknown as Blob,
    );
  }

  const res = await fetch(url, { method: 'POST', body: form });
  const text = await res.text();
  if (!res.ok) {
    try {
      const j = JSON.parse(text) as { error?: string };
      throw new Error(j.error ?? `HTTP ${res.status}`);
    } catch {
      throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
    }
  }
  return JSON.parse(text) as UploadMdResult;
}

export default function CustomInterviewerScreen() {
  const router = useRouter();
  const scheme = useColorScheme();
  const palette = Colors[scheme ?? 'light'];

  const apiBase = getApiBaseUrl();

  const [interviewerName, setInterviewerName] = useState('');
  const [basicFile, setBasicFile] = useState<PickedMdFile | null>(null);
  const [practicalFile, setPracticalFile] = useState<PickedMdFile | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadHint, setUploadHint] = useState<string | null>(null);

  const cardChrome = useMemo(
    () => [styles.cardSurface, styles.cardShadow, { borderColor: palette.cardBorder, backgroundColor: CARD_CREAM }],
    [palette.cardBorder],
  );

  const pickMdFile = useCallback(async (): Promise<PickedMdFile | null> => {
    if (!apiBase) {
      Alert.alert('提示', '请先配置 EXPO_PUBLIC_API_BASE_URL');
      return null;
    }

    /** Web：不依赖 expo-document-picker，直接用原生 input[type=file] */
    if (Platform.OS === 'web') {
      return await new Promise<PickedMdFile | null>((resolve) => {
        try {
          if (typeof document === 'undefined') return resolve(null);
          const input = document.createElement('input');
          input.type = 'file';
          input.accept = '.md,text/markdown,text/plain';
          input.multiple = false;
          input.onchange = () => {
            const f = input.files?.[0] ?? null;
            if (!f) return resolve(null);
            const name = f.name || 'knowledge.md';
            if (!name.toLowerCase().endsWith('.md')) {
              Alert.alert('提示', '请选择 .md 文件');
              return resolve(null);
            }
            const uri = URL.createObjectURL(f);
            resolve({ uri, name, mimeType: f.type || 'text/markdown', file: f });
          };
          input.click();
        } catch {
          resolve(null);
        }
      });
    }

    let DocumentPicker: any;
    try {
      const mod = await import('expo-document-picker');
      // expo-document-picker 在不同打包/版本下可能导出在 default 或命名导出上
      DocumentPicker = (mod as any).default ?? mod;
    } catch {
      Alert.alert('缺少依赖', '未安装 expo-document-picker，请运行 npx expo install expo-document-picker');
      return null;
    }

    if (typeof DocumentPicker?.getDocumentAsync !== 'function') {
      Alert.alert(
        '选择文件失败',
        '当前环境下 DocumentPicker 不可用。请确认已安装并正确集成 expo-document-picker（Web 端建议重新安装依赖并重启 dev server）。',
      );
      return null;
    }

    const result = await DocumentPicker.getDocumentAsync({
      copyToCacheDirectory: true,
      multiple: false,
      type: Platform.OS === 'web' ? '*/*' : ['text/markdown', 'text/plain', 'application/octet-stream'],
    });
    if (result.canceled) return null;

    const asset = result.assets?.[0];
    if (!asset?.uri) return null;

    const name = asset.name || 'knowledge.md';
    if (!name.toLowerCase().endsWith('.md')) {
      Alert.alert('提示', '请选择 .md 文件');
      return null;
    }
    return { uri: asset.uri, name, mimeType: asset.mimeType ?? null };
  }, [apiBase]);

  const submit = useCallback(async () => {
    if (!apiBase) {
      Alert.alert('提示', '请先配置 EXPO_PUBLIC_API_BASE_URL');
      return;
    }
    if (!interviewerName.trim()) {
      Alert.alert('提示', '请先输入面试官名称');
      return;
    }
    if (!basicFile?.uri || !practicalFile?.uri) {
      Alert.alert('提示', '请先分别选择「基础知识」与「实操训练」的 Markdown 文件');
      return;
    }

    setUploading(true);
    setUploadHint('正在创建面试官并上传两份知识（含 Java RAG 同步）…');
    try {
      const roleOut = await createCustomRole(apiBase, interviewerName.trim());
      const basicOut = await uploadKnowledgeMd({
        apiBase,
        uri: basicFile.uri,
        name: basicFile.name,
        mimeType: basicFile.mimeType ?? null,
        file: basicFile.file,
        category: 'Basic_Knowledge',
        knowledgeRootKey: roleOut.role.knowledgeRootKey,
      });
      const practicalOut = await uploadKnowledgeMd({
        apiBase,
        uri: practicalFile.uri,
        name: practicalFile.name,
        mimeType: practicalFile.mimeType ?? null,
        file: practicalFile.file,
        category: 'Practical',
        knowledgeRootKey: roleOut.role.knowledgeRootKey,
      });

      const javaMsgA = basicOut.java?.ok ? 'Java 建库：成功' : `Java 建库：${basicOut.java?.error ?? '未执行'}`;
      const javaMsgB = practicalOut.java?.ok ? 'Java 建库：成功' : `Java 建库：${practicalOut.java?.error ?? '未执行'}`;
      setUploadHint(`上传成功。RoleId=${roleOut.role.roleId}；基础：${javaMsgA}；实操：${javaMsgB}`);
      Alert.alert('成功', `已创建面试官：${roleOut.role.displayName}\nRoleId：${roleOut.role.roleId}\n现在可去个人中心选择。`);
    } catch (e) {
      setUploadHint(e instanceof Error ? e.message : String(e));
    } finally {
      setUploading(false);
    }
  }, [apiBase, interviewerName, basicFile, practicalFile]);

  return (
    <ThemedView style={[styles.container, { backgroundColor: CREAM_BG }]}>
      <SafeAreaView style={[styles.container, { backgroundColor: CREAM_BG }]} edges={['top']}>
        <AppHeader title="定制面试官" onPressMenu={() => router.back()} />
        <WebShell>
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            <PageFrame>
              <View style={styles.formWrap}>
                <Card style={[styles.card, ...cardChrome]}>
                  <CardHeader>
                    <ThemedText type="defaultSemiBold">定制面试官</ThemedText>
                    <ThemedText style={{ color: palette.icon, fontSize: 12, lineHeight: 18 }}>
                      填写名称，并分别上传「基础知识」「实操训练」两份 Markdown。创建成功后，可在个人中心选择该面试官。
                    </ThemedText>
                  </CardHeader>
                  <CardBody style={{ gap: 14 }}>
                    <View style={{ gap: 8 }}>
                      <ThemedText style={{ color: palette.text, fontSize: 16, fontWeight: '900' }}>面试官名称</ThemedText>
                      <ThemedTextInput
                        value={interviewerName}
                        onChangeText={setInterviewerName}
                        placeholder="例如：Python 算法"
                        placeholderTextColor={palette.icon}
                        style={[
                          styles.input,
                          { borderColor: palette.cardBorder, color: palette.text, backgroundColor: INPUT_BG },
                        ]}
                      />
                    </View>

                  <Pressable
                    onPress={() => void (async () => {
                      const f = await pickMdFile();
                      if (f) setBasicFile(f);
                    })()}
                    disabled={uploading}
                    style={({ pressed }) => [
                      styles.pickRow,
                      {
                        borderColor: palette.cardBorder,
                        backgroundColor: pressed ? 'rgba(110,176,248,0.10)' : CREAM_BG,
                        opacity: uploading ? 0.6 : pressed ? 0.9 : 1,
                      },
                    ]}>
                    <View style={[styles.pickIcon, { backgroundColor: 'rgba(110,176,248,0.16)', borderColor: 'rgba(110,176,248,0.30)' }]}>
                      <IconSymbol name="doc.text.fill" size={18} color={ACCENT} />
                    </View>
                    <View style={{ flex: 1, gap: 4 }}>
                      <ThemedText style={{ fontWeight: '900', color: palette.text }}>基础知识（Markdown）</ThemedText>
                      <ThemedText style={{ color: palette.icon, fontSize: 12 }} numberOfLines={1}>
                        {basicFile?.name ? basicFile.name : '请选择 .md 文件'}
                      </ThemedText>
                    </View>
                    <ThemedText style={{ color: palette.icon }}>›</ThemedText>
                  </Pressable>

                  <Pressable
                    onPress={() => void (async () => {
                      const f = await pickMdFile();
                      if (f) setPracticalFile(f);
                    })()}
                    disabled={uploading}
                    style={({ pressed }) => [
                      styles.pickRow,
                      {
                        borderColor: palette.cardBorder,
                        backgroundColor: pressed ? 'rgba(110,176,248,0.10)' : CREAM_BG,
                        opacity: uploading ? 0.6 : pressed ? 0.9 : 1,
                      },
                    ]}>
                    <View style={[styles.pickIcon, { backgroundColor: 'rgba(110,176,248,0.16)', borderColor: 'rgba(110,176,248,0.30)' }]}>
                      <IconSymbol name="hammer.fill" size={18} color={ACCENT} />
                    </View>
                    <View style={{ flex: 1, gap: 4 }}>
                      <ThemedText style={{ fontWeight: '900', color: palette.text }}>实操训练（Markdown）</ThemedText>
                      <ThemedText style={{ color: palette.icon, fontSize: 12 }} numberOfLines={1}>
                        {practicalFile?.name ? practicalFile.name : '请选择 .md 文件'}
                      </ThemedText>
                    </View>
                    <ThemedText style={{ color: palette.icon }}>›</ThemedText>
                  </Pressable>

                  <AppButton
                    title={uploading ? '创建中…' : '创建并上传'}
                    onPress={() => void submit()}
                    disabled={uploading}
                    style={{ backgroundColor: ACCENT, opacity: uploading ? 0.6 : 1 }}
                  />
                  {uploadHint ? (
                    <View style={[styles.hintBox, { borderColor: palette.cardBorder, backgroundColor: CREAM_BG }]}>
                      <ThemedText style={{ color: uploadHint.includes('成功') ? palette.text : palette.icon, fontSize: 12, lineHeight: 18 }}>
                      {uploadHint}
                      </ThemedText>
                    </View>
                  ) : null}
                </CardBody>
              </Card>
              </View>
            </PageFrame>
          </ScrollView>
        </WebShell>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  body: { padding: 16, paddingBottom: 28 },
  formWrap: {
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    paddingTop: 18,
    paddingBottom: 6,
  },
  card: { borderRadius: UI.radiusLg },
  cardSurface: { borderWidth: 1 },
  cardShadow: {
    shadowColor: '#1e293b',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.12,
    shadowRadius: 18,
    elevation: 10,
  },
  pickRow: {
    borderWidth: 1,
    borderRadius: UI.radiusLg,
    paddingVertical: 14,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  pickIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  input: {
    borderWidth: 1,
    borderRadius: UI.radius,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  hintBox: {
    borderWidth: 1,
    borderRadius: UI.radiusLg,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
});

