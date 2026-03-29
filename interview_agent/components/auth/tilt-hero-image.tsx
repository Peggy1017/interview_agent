import { Image } from 'expo-image';
import { Accelerometer } from 'expo-sensors';
import React, { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

/** 圆形头像：手机左右倾斜时，内部图片横向平移（左倾左移、右倾右移） */
const IMAGE_SCALE = 1.38;

type Props = {
  size: number;
  source: number;
};

export function TiltHeroImage({ size, source }: Props) {
  const [offset, setOffset] = useState(0);
  const smooth = useRef(0);
  const maxPan = size * 0.14;

  useEffect(() => {
    if (Platform.OS === 'web') return undefined;

    let subscription: { remove: () => void } | undefined;

    (async () => {
      const available = await Accelerometer.isAvailableAsync();
      if (!available) return;

      Accelerometer.setUpdateInterval(90);
      subscription = Accelerometer.addListener(({ x }) => {
        const clamped = Math.max(-1, Math.min(1, x));
        const target = -clamped * maxPan;
        smooth.current = smooth.current * 0.78 + target * 0.22;
        setOffset(smooth.current);
      });
    })();

    return () => subscription?.remove();
  }, [maxPan]);

  const imgW = size * IMAGE_SCALE;
  const baseX = -(imgW - size) / 2;

  return (
    <View style={[styles.clip, { width: size, height: size, borderRadius: size / 2 }]}>
      <View style={[styles.pan, { width: imgW, height: size, transform: [{ translateX: baseX + offset }] }]}>
        <Image source={source} style={{ width: imgW, height: size }} contentFit="cover" transition={120} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  clip: {
    alignSelf: 'center',
    overflow: 'hidden',
    marginBottom: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.6)',
  },
  pan: {},
});
