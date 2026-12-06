import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Animated,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useVideoPlayer, VideoView } from 'expo-video';

export type ResourceId = 'catalog';

interface LaunchHubScreenProps {
  onSelectResource: (id: ResourceId) => void;
  skipIntro?: boolean;
}

const INTRO_START_SEC = 0.0;
const LOGO_HOLD_SEC = 9.2;
const PLAYBACK_SPEED = 1.4;

export default function LaunchHubScreen({
  onSelectResource,
  skipIntro = false,
}: LaunchHubScreenProps) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const isPortrait = height >= width;

  const [introDone, setIntroDone] = useState(skipIntro);
  const introDoneRef = useRef(skipIntro);
  const btnOpacity = useRef(new Animated.Value(skipIntro ? 1 : 0)).current;
  const btnTranslateY = useRef(new Animated.Value(skipIntro ? 0 : 14)).current;

  const player = useVideoPlayer(require('../../assets/splash-intro.mp4'), (p) => {
    p.loop = false;
    p.muted = false;
    p.volume = 1.0;
    p.playbackRate = PLAYBACK_SPEED;
    p.timeUpdateEventInterval = 0.1;

    if (skipIntro) {
      p.currentTime = LOGO_HOLD_SEC;
      p.pause();
    } else {
      p.currentTime = INTRO_START_SEC;
      p.play();
    }
  });

  const revealCatalogButton = () => {
    if (introDoneRef.current) return;
    introDoneRef.current = true;
    setIntroDone(true);

    Animated.parallel([
      Animated.timing(btnOpacity, {
        toValue: 1,
        duration: 350,
        useNativeDriver: true,
      }),
      Animated.timing(btnTranslateY, {
        toValue: 0,
        duration: 350,
        useNativeDriver: true,
      }),
    ]).start();
  };

  useEffect(() => {
    if (skipIntro) {
      revealCatalogButton();
      return;
    }

    const timeSub = player.addListener('timeUpdate', ({ currentTime }) => {
      if (currentTime >= LOGO_HOLD_SEC && !introDoneRef.current) {
        player.pause();
        revealCatalogButton();
      }
    });

    const endSub = player.addListener('playToEnd', () => {
      revealCatalogButton();
    });

    const fallbackTimer = setTimeout(() => {
      if (!introDoneRef.current) {
        revealCatalogButton();
      }
    }, 8000);

    return () => {
      timeSub.remove();
      endSub.remove();
      clearTimeout(fallbackTimer);
    };
  }, [player, skipIntro]);

  const handleReplay = () => {
    introDoneRef.current = false;
    setIntroDone(false);
    btnOpacity.setValue(0);
    btnTranslateY.setValue(14);
    player.currentTime = INTRO_START_SEC;
    player.playbackRate = PLAYBACK_SPEED;
    player.play();
  };

  const catalogButton = (
    <Animated.View
      pointerEvents={introDone ? 'auto' : 'none'}
      style={{
        opacity: btnOpacity,
        transform: [{ translateY: btnTranslateY }],
        alignItems: 'center',
      }}
    >
      <TouchableOpacity
        onPress={() => onSelectResource('catalog')}
        activeOpacity={0.85}
        style={{
          backgroundColor: 'rgba(18, 20, 23, 0.94)',
          borderColor: '#f59e0b',
          borderWidth: 2,
          borderRadius: 12,
          paddingVertical: isPortrait ? 13 : 9,
          paddingHorizontal: isPortrait ? 36 : 24,
          elevation: 8,
        }}
      >
        <Text
          style={{
            color: '#f8fafc',
            fontSize: isPortrait ? 17 : 14,
            fontWeight: '800',
            letterSpacing: 0.6,
          }}
        >
          Catalog
        </Text>
      </TouchableOpacity>
    </Animated.View>
  );

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: '#121417',
        paddingTop: isPortrait ? Math.max(insets.top, 16) : 0,
        paddingBottom: isPortrait ? Math.max(insets.bottom, 16) : 0,
      }}
    >
      <StatusBar style="light" hidden={!isPortrait} />

      {isPortrait ? (
        /* PORTRAIT: Structured launch stage so the widescreen video doesn't float in empty black void */
        <View
          style={{
            flex: 1,
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingHorizontal: 18,
            paddingVertical: 20,
          }}
        >
          <View style={{ alignItems: 'center', marginTop: 12 }}>
            <Text
              style={{
                color: '#f59e0b',
                fontSize: 12,
                fontWeight: '800',
                letterSpacing: 2.2,
              }}
            >
              BLSL
            </Text>
            <Text
              style={{
                color: '#cbd5e1',
                fontSize: 13,
                fontWeight: '700',
                marginTop: 2,
              }}
            >
              BANWARI LAL SHAM LAL
            </Text>
          </View>

          <View
            style={{
              width: '100%',
              aspectRatio: 16 / 9,
              borderRadius: 14,
              overflow: 'hidden',
              borderWidth: 1,
              borderColor: '#2a2f37',
              backgroundColor: '#0b0c0e',
            }}
          >
            <VideoView
              player={player}
              style={{ width: '100%', height: '100%' }}
              contentFit="contain"
              nativeControls={false}
              allowsPictureInPicture={false}
            />
          </View>

          <View style={{ alignItems: 'center', gap: 12, marginBottom: 16, minHeight: 84 }}>
            {catalogButton}
            <Text style={{ color: '#64748b', fontSize: 12, fontWeight: '600' }}>
              Bills of Supply & Master Catalog
            </Text>
          </View>
        </View>
      ) : (
        /* LANDSCAPE: Full-screen video with button tucked low so it doesn't overlap subtitle text */
        <View style={{ flex: 1 }}>
          <VideoView
            player={player}
            style={{ width: '100%', height: '100%' }}
            contentFit="cover"
            nativeControls={false}
            allowsPictureInPicture={false}
          />

          <View
            pointerEvents="box-none"
            style={{
              position: 'absolute',
              bottom: '4%',
              left: 0,
              right: 0,
              alignItems: 'center',
              zIndex: 20,
            }}
          >
            {catalogButton}
          </View>
        </View>
      )}

      {/* Replay Pill */}
      {introDone && (
        <TouchableOpacity
          onPress={handleReplay}
          style={{
            position: 'absolute',
            bottom: Math.max(insets.bottom, 14),
            right: Math.max(insets.right, 14),
            backgroundColor: 'rgba(24, 27, 32, 0.85)',
            borderColor: 'rgba(255, 255, 255, 0.18)',
            borderWidth: 1,
            borderRadius: 20,
            paddingVertical: 6,
            paddingHorizontal: 12,
            zIndex: 30,
          }}
        >
          <Text style={{ color: '#cbd5e1', fontSize: 11, fontWeight: '700' }}>
            ↻ Replay
          </Text>
        </TouchableOpacity>
      )}
    </View>
  );
}