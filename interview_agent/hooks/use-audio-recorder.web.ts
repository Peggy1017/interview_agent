import { useCallback, useMemo, useRef, useState } from 'react';

type RecorderState =
  | { status: 'idle' }
  | { status: 'requesting_permission' }
  | { status: 'recording' }
  | { status: 'stopping' }
  | { status: 'error'; error: string };

/**
 * Web：MediaRecorder + blob URL，供 FormData fetch 上传（与原生 expo-av 录音接口一致）。
 */
export function useAudioRecorder() {
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const recordingStartedAtRef = useRef<number | null>(null);
  const [state, setState] = useState<RecorderState>({ status: 'idle' });
  const [lastUri, setLastUri] = useState<string | null>(null);
  const [lastDurationMs, setLastDurationMs] = useState<number | null>(null);

  const isRecording = state.status === 'recording' || state.status === 'stopping';

  const start = useCallback(async () => {
    try {
      if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') {
        setState({ status: 'error', error: '当前浏览器不支持网页录音（需要 MediaRecorder）。请使用文字输入。' });
        return;
      }
      if (mediaRecorderRef.current) return;

      setState({ status: 'requesting_permission' });
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];

      const mimeCandidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
      const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';

      const mr = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      mediaRecorderRef.current = mr;

      mr.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };

      mr.start(200);
      recordingStartedAtRef.current = Date.now();
      setLastUri(null);
      setLastDurationMs(null);
      setState({ status: 'recording' });
    } catch (e: unknown) {
      mediaRecorderRef.current = null;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      const msg = e instanceof Error ? e.message : String(e);
      setState({
        status: 'error',
        error: msg.includes('Permission') || msg.includes('NotAllowed')
          ? '麦克风权限被拒绝。请在浏览器地址栏允许麦克风后重试。'
          : msg || '无法开始录音。',
      });
    }
  }, []);

  const stop = useCallback(async (): Promise<{ uri: string; durationMs?: number } | null> => {
    const mr = mediaRecorderRef.current;
    if (!mr) return null;

    setState({ status: 'stopping' });
    mediaRecorderRef.current = null;

    return new Promise((resolve) => {
      const done = () => {
        streamRef.current?.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      };

      mr.addEventListener(
        'stop',
        () => {
          try {
            const blob = new Blob(chunksRef.current, { type: mr.mimeType || 'audio/webm' });
            const uri = URL.createObjectURL(blob);
            const fromWall =
              recordingStartedAtRef.current != null ? Date.now() - recordingStartedAtRef.current : 0;
            recordingStartedAtRef.current = null;
            const durationMs = fromWall > 0 ? fromWall : undefined;
            setLastUri(uri);
            setLastDurationMs(typeof durationMs === 'number' ? durationMs : null);
            setState({ status: 'idle' });
            done();
            resolve({ uri, durationMs });
          } catch (e: unknown) {
            recordingStartedAtRef.current = null;
            setState({ status: 'error', error: e instanceof Error ? e.message : '录音处理失败' });
            done();
            resolve(null);
          }
        },
        { once: true },
      );

      try {
        if (mr.state !== 'inactive') mr.stop();
        else {
          done();
          setState({ status: 'idle' });
          resolve(null);
        }
      } catch (e: unknown) {
        recordingStartedAtRef.current = null;
        setState({ status: 'error', error: e instanceof Error ? e.message : '停止录音失败' });
        done();
        resolve(null);
      }
    });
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
    [state, isRecording, lastUri, lastDurationMs, start, stop, resetError],
  );
}
