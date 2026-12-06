import React, { useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  PanResponder,
  useWindowDimensions,
} from 'react-native';
import { ThemePalette } from '../types/theme';

export type KeypadKey =
  | '0'
  | '1'
  | '2'
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | '00'
  | '.'
  | 'BACKSPACE'
  | 'CLEAR'
  | 'DONE';

interface NumericKeypadProps {
  visible: boolean;
  onToggleVisible: () => void;
  locked: boolean;
  onToggleLock: () => void;
  useCustomKeypad: boolean;
  onToggleMode: () => void;
  dock: 'right' | 'left';
  onToggleDock: () => void;
  activeLabel: string | null;
  onKeyPress: (key: KeypadKey) => void;
  theme: ThemePalette;
  scalePercent: number;
}

export default function NumericKeypad({
  visible,
  onToggleVisible,
  locked,
  onToggleLock,
  useCustomKeypad,
  onToggleMode,
  dock,
  onToggleDock,
  activeLabel,
  onKeyPress,
  theme,
  scalePercent,
}: NumericKeypadProps) {
  const { width, height } = useWindowDimensions();

  // Independent calculator scale (50% to 250%), safely bounded to screen size
  const rawScale = Math.min(2.5, Math.max(0.5, (scalePercent || 95) / 100));
  const padWidth = Math.min(
    Math.round(width * 0.92),
    Math.max(170, Math.round(230 * rawScale))
  );
  const keyHeight = Math.min(
    Math.round(height * 0.14),
    Math.max(25, Math.round(37 * rawScale))
  );
  const keyFont = Math.max(11, Math.min(28, Math.round(15.5 * rawScale)));
  const estPadHeight = keyHeight * 4 + 68;

  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const offsetRef = useRef({ x: 0, y: 0 });
  const dragStart = useRef({ x: 0, y: 0 });

  const lockedRef = useRef(locked);
  lockedRef.current = locked;

  const dockRef = useRef(dock);
  dockRef.current = dock;

  const boundsRef = useRef({ width, height, padWidth, estPadHeight });
  boundsRef.current = { width, height, padWidth, estPadHeight };

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => !lockedRef.current,
      onMoveShouldSetPanResponder: (_, g) =>
        !lockedRef.current && (Math.abs(g.dx) > 3 || Math.abs(g.dy) > 3),
      onPanResponderGrant: () => {
        dragStart.current = { ...offsetRef.current };
      },
      onPanResponderMove: (_, gesture) => {
        if (lockedRef.current) return;
        const { width: w, height: h, padWidth: pw, estPadHeight: ph } = boundsRef.current;
        const maxHoriz = Math.max(0, w - pw - 24);
        const minX = dockRef.current === 'right' ? -maxHoriz : 0;
        const maxX = dockRef.current === 'right' ? 0 : maxHoriz;
        const minY = -Math.max(0, h - ph - 32);
        const maxY = 0;

        const nextPos = {
          x: Math.max(minX, Math.min(maxX, dragStart.current.x + gesture.dx)),
          y: Math.max(minY, Math.min(maxY, dragStart.current.y + gesture.dy)),
        };
        offsetRef.current = nextPos;
        setOffset(nextPos);
      },
    })
  ).current;

  const handleSnapDock = () => {
    const reset = { x: 0, y: 0 };
    offsetRef.current = reset;
    setOffset(reset);
    onToggleDock();
  };

  // Controlled from the top bar next to Export so bottom totals stay unobstructed
  if (!visible) {
    return null;
  }

  const rows: { label: string; key: KeypadKey; accent?: 'danger' | 'primary' | 'muted' }[][] = [
    [
      { label: '7', key: '7' },
      { label: '8', key: '8' },
      { label: '9', key: '9' },
      { label: '⌫', key: 'BACKSPACE', accent: 'muted' },
    ],
    [
      { label: '4', key: '4' },
      { label: '5', key: '5' },
      { label: '6', key: '6' },
      { label: 'C', key: 'CLEAR', accent: 'danger' },
    ],
    [
      { label: '1', key: '1' },
      { label: '2', key: '2' },
      { label: '3', key: '3' },
      { label: '00', key: '00', accent: 'muted' },
    ],
    [
      { label: '0', key: '0' },
      { label: '.', key: '.' },
      { label: 'OK ✓', key: 'DONE', accent: 'primary' },
    ],
  ];

  return (
    <View
      style={{
        position: 'absolute',
        bottom: 12,
        right: dock === 'right' ? 12 : undefined,
        left: dock === 'left' ? 12 : undefined,
        transform: [{ translateX: offset.x }, { translateY: offset.y }],
        width: padWidth,
        backgroundColor: theme.navBg,
        borderColor: locked ? theme.accentBg : '#f59e0b',
        borderWidth: 1.5,
        borderRadius: 12,
        padding: 6,
        zIndex: 60,
        elevation: 10,
      }}
    >
      {/* Top Bar: Left = Drag Handle ONLY, Right = Controls */}
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          paddingHorizontal: 2,
          paddingBottom: 5,
          marginBottom: 4,
          borderBottomWidth: 1,
          borderColor: theme.mfgStripBorder,
          gap: 4,
        }}
      >
        <View
          {...panResponder.panHandlers}
          style={{
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            paddingVertical: 3,
            paddingHorizontal: 4,
            borderRadius: 6,
            backgroundColor: locked ? 'transparent' : 'rgba(245, 158, 11, 0.16)',
          }}
        >
          {!locked && (
            <Text style={{ color: '#fbbf24', fontSize: 12, fontWeight: '900', marginRight: 4 }}>
              ⠿
            </Text>
          )}
          <Text
            numberOfLines={1}
            style={{
              color: activeLabel ? '#34d399' : locked ? '#94a3b8' : '#fde68a',
              fontSize: 10,
              fontWeight: '800',
              flex: 1,
            }}
          >
            {activeLabel || (locked ? 'Tap a number' : 'Drag here')}
          </Text>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
          {!locked && (
            <TouchableOpacity
              onPress={handleSnapDock}
              style={{
                backgroundColor: '#334155',
                paddingHorizontal: 6,
                paddingVertical: 4,
                borderRadius: 6,
              }}
            >
              <Text style={{ color: '#ffffff', fontSize: 10, fontWeight: '900' }}>
                {dock === 'right' ? '←' : '→'}
              </Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            onPress={onToggleMode}
            style={{
              backgroundColor: useCustomKeypad ? theme.accentBg : '#475569',
              paddingHorizontal: 6,
              paddingVertical: 4,
              borderRadius: 6,
            }}
          >
            <Text style={{ color: '#ffffff', fontSize: 10, fontWeight: '800' }}>
              {useCustomKeypad ? 'Pad' : 'Sys'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={onToggleLock}
            style={{
              backgroundColor: locked ? '#334155' : '#d97706',
              paddingHorizontal: 6,
              paddingVertical: 4,
              borderRadius: 6,
            }}
          >
            <Text style={{ color: '#ffffff', fontSize: 10, fontWeight: '800' }}>
              {locked ? '🔒' : '🔓'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={onToggleVisible}
            style={{
              backgroundColor: '#334155',
              paddingHorizontal: 6,
              paddingVertical: 4,
              borderRadius: 6,
            }}
          >
            <Text style={{ color: '#ffffff', fontSize: 10, fontWeight: '800' }}>▼</Text>
          </TouchableOpacity>
        </View>
      </View>

      {!useCustomKeypad ? (
        <TouchableOpacity
          onPress={onToggleMode}
          style={{
            paddingVertical: 12,
            alignItems: 'center',
            backgroundColor: 'rgba(255,255,255,0.06)',
            borderRadius: 8,
          }}
        >
          <Text style={{ color: '#cbd5e1', fontSize: 11, fontWeight: '700' }}>
            System Keyboard Active
          </Text>
          <Text style={{ color: '#38bdf8', fontSize: 10, marginTop: 2 }}>
            Tap "Sys" or here to switch to Custom Keypad
          </Text>
        </TouchableOpacity>
      ) : (
        <View style={{ gap: 4 }}>
          {rows.map((row, rIdx) => (
            <View key={rIdx} style={{ flexDirection: 'row', gap: 4 }}>
              {row.map((btn) => {
                const bg =
                  btn.accent === 'primary'
                    ? theme.successBg
                    : btn.accent === 'danger'
                    ? '#991b1b'
                    : btn.accent === 'muted'
                    ? '#334155'
                    : '#1e293b';
                return (
                  <TouchableOpacity
                    key={btn.key}
                    onPress={() => onKeyPress(btn.key)}
                    style={{
                      flex: btn.key === 'DONE' ? 2 : 1,
                      height: keyHeight,
                      backgroundColor: bg,
                      borderRadius: 7,
                      justifyContent: 'center',
                      alignItems: 'center',
                      borderWidth: 1,
                      borderColor: 'rgba(255,255,255,0.1)',
                    }}
                  >
                    <Text
                      style={{
                        color: '#ffffff',
                        fontSize: btn.key === 'DONE' ? Math.max(10, keyFont - 2) : keyFont,
                        fontWeight: '800',
                      }}
                    >
                      {btn.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ))}
        </View>
      )}
    </View>
  );
}