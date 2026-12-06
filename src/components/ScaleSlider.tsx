import React, { useRef, useState } from 'react';
import { View, Text, TouchableOpacity, PanResponder } from 'react-native';
import { ThemePalette } from '../types/theme';

interface ScaleSliderProps {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  presets?: number[];
  rangeLabels?: [string, string, string];
  onChange: (nextVal: number) => void;
  theme: ThemePalette;
}

const DEFAULT_PRESETS = [50, 70, 85, 100, 150, 225, 300, 350];

export default function ScaleSlider({
  value,
  min = 50,
  max = 350,
  step = 5,
  presets = DEFAULT_PRESETS,
  rangeLabels,
  onChange,
  theme,
}: ScaleSliderProps) {
  const [trackWidth, setTrackWidth] = useState(260);
  const trackWidthRef = useRef(260);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const trackRef = useRef<any>(null);
  const trackPageX = useRef(0);

  const clampAndStep = (raw: number) => {
    const clamped = Math.min(max, Math.max(min, raw));
    return Math.round(clamped / step) * step;
  };

  const updateFromPageX = (pageX: number) => {
    if (trackWidthRef.current <= 0) return;
    const relX = pageX - trackPageX.current;
    const ratio = Math.min(1, Math.max(0, relX / trackWidthRef.current));
    onChangeRef.current(clampAndStep(min + ratio * (max - min)));
  };

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (evt) => {
        trackRef.current?.measureInWindow((x: number) => {
          trackPageX.current = x;
          updateFromPageX(evt.nativeEvent.pageX);
        });
      },
      onPanResponderMove: (evt) => {
        updateFromPageX(evt.nativeEvent.pageX);
      },
    })
  ).current;

  const pct = Math.min(1, Math.max(0, (value - min) / (max - min)));
  const labels = rangeLabels || [`${min}% (Tiny)`, '100% (Default)', `${max}% (Huge)`];

  return (
    <View>
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 8,
        }}
      >
        <Text style={{ fontSize: 13, fontWeight: '800', color: theme.textPrimary }}>
          Current: {value}%
        </Text>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          <TouchableOpacity
            onPress={() => onChange(clampAndStep(value - 10))}
            style={{
              backgroundColor: theme.pillBg,
              paddingHorizontal: 11,
              paddingVertical: 5,
              borderRadius: 6,
            }}
          >
            <Text style={{ color: theme.pillText, fontWeight: '800', fontSize: 12 }}>−10%</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => onChange(clampAndStep(value + 10))}
            style={{
              backgroundColor: theme.accentBg,
              paddingHorizontal: 11,
              paddingVertical: 5,
              borderRadius: 6,
            }}
          >
            <Text style={{ color: theme.accentText, fontWeight: '800', fontSize: 12 }}>+10%</Text>
          </TouchableOpacity>
        </View>
      </View>

      <View
        ref={trackRef}
        onLayout={(e) => {
          const w = e.nativeEvent.layout.width;
          trackWidthRef.current = w;
          setTrackWidth(w);
          trackRef.current?.measureInWindow((x: number) => {
            trackPageX.current = x;
          });
        }}
        {...panResponder.panHandlers}
        style={{
          height: 34,
          justifyContent: 'center',
          marginBottom: 4,
        }}
      >
        <View
          style={{
            height: 7,
            borderRadius: 4,
            backgroundColor: theme.pillBg,
            overflow: 'hidden',
          }}
        >
          <View
            style={{
              width: `${pct * 100}%`,
              height: '100%',
              backgroundColor: theme.accentBg,
            }}
          />
        </View>
        <View
          style={{
            position: 'absolute',
            left: Math.max(0, Math.min(trackWidth - 24, pct * trackWidth - 12)),
            width: 24,
            height: 24,
            borderRadius: 12,
            backgroundColor: theme.accentBg,
            borderWidth: 3,
            borderColor: '#ffffff',
            elevation: 3,
          }}
        />
      </View>

      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 }}>
        <Text style={{ fontSize: 10, color: theme.textMuted }}>{labels[0]}</Text>
        <Text style={{ fontSize: 10, color: theme.textMuted }}>{labels[1]}</Text>
        <Text style={{ fontSize: 10, color: theme.textMuted }}>{labels[2]}</Text>
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
        {presets.map((p) => {
          const active = value === p;
          return (
            <TouchableOpacity
              key={p}
              onPress={() => onChange(p)}
              style={{
                paddingHorizontal: 9,
                paddingVertical: 4,
                borderRadius: 6,
                borderWidth: 1,
                backgroundColor: active ? theme.accentBg : theme.panelBg,
                borderColor: active ? theme.accentBg : theme.border,
              }}
            >
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: '700',
                  color: active ? theme.accentText : theme.textPrimary,
                }}
              >
                {p}%
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}