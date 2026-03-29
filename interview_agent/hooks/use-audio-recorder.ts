import { useCallback, useMemo, useRef, useState } from 'react';

import { Audio } from 'expo-av';

type RecorderState =
  | { status: 'idle' }
  | { status: 'requesting_permission' }
  | { status: 'recording' }
  | { status: 'stopping' }
  | { status: 'error'; error: string };

export function useAudioRecorder() {
  const recordingRef = useRef<Audio.Recording | null>(null);
  /** 部分机型上 stop 后 durationMillis 恒为 0，用墙钟时间兜底 */
  const recordingStartedAtRef = useRef<number | null>(null);
  const [state, setState] = useState<RecorderState>({ status: 'idle' });
  const [lastUri, setLastUri] = useState<string | null>(null);
  const [lastDurationMs, setLastDurationMs] = useState<number | null>(null);

  const isRecording = state.status === 'recording' || state.status === 'stopping';

  const requestPermission = useCallback(async () => {
    setState({ status: 'requesting_permission' });
    const perm = await Audio.requestPermissionsAsync();
    if (!perm.granted) {
      setState({ status: 'error', error: 'Microphone permission denied.' });
      return false;
    }
    return true;
  }, []);

  const start = useCallback(async () => {
    try {
      if (recordingRef.current) return;

      const ok = await requestPermission();
      if (!ok) return;

      await Audio.setAudioModeAsync({
        allowsRecordingIOS: true,
        playsInSilentModeIOS: true,
      });

      const rec = new Audio.Recording();
      recordingRef.current = rec;

      await rec.prepareToRecordAsync(Audio.RecordingOptionsPresets.HIGH_QUALITY);
      await rec.startAsync();
      recordingStartedAtRef.current = Date.now();
      setLastUri(null);
      setLastDurationMs(null);
      setState({ status: 'recording' });
    } catch (e: any) {
      recordingRef.current = null;
      setState({ status: 'error', error: e?.message ?? 'Failed to start recording.' });
    }
  }, [requestPermission]);

  const stop = useCallback(async (): Promise<{ uri: string; durationMs?: number } | null> => {
    const rec = recordingRef.current;
    if (!rec) return null;
    setState({ status: 'stopping' });
    recordingRef.current = null;

    try {
      const status = await rec.stopAndUnloadAsync();
      const uri = rec.getURI();
      const fromStatus =
        typeof status.durationMillis === 'number' && status.durationMillis > 0
          ? status.durationMillis
          : 0;
      const fromWall =
        recordingStartedAtRef.current != null ? Date.now() - recordingStartedAtRef.current : 0;
      recordingStartedAtRef.current = null;
      /** 优先 SDK 时长；若为 0 则用按压时长（与微信体验一致，避免误判「过短」） */
      const durationMs =
        fromStatus > 0 ? fromStatus : fromWall > 0 ? fromWall : undefined;

      if (!uri) throw new Error('Recording finished but no file URI was produced.');
      setLastUri(uri);
      setLastDurationMs(typeof durationMs === 'number' ? durationMs : null);
      setState({ status: 'idle' });
      return { uri, durationMs };
    } catch (e: any) {
      recordingStartedAtRef.current = null;
      setState({ status: 'error', error: e?.message ?? 'Failed to stop recording.' });
      return null;
    }
  }, []);

  const resetError = useCallback(() => {
    setState({ status: 'idle' });
  }, []);

  return useMemo(
    () => ({
      state,
      isRecording,
      lastUri,
      lastDurationMs,
      start,
      stop,
      resetError,
    }),
    [state, isRecording, lastUri, lastDurationMs, start, stop, resetError]
  );
}

