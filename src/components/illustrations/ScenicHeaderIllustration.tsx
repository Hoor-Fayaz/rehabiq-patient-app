import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

export interface ScenicHeaderIllustrationProps {
  height?: number;
}

/**
 * Renders the serene layered sage/forest mountain, warm morning sun, and calm water
 * landscape banner from Reference 1 (Patient Dashboard header).
 */
export const ScenicHeaderIllustration: React.FC<
  ScenicHeaderIllustrationProps
> = ({ height = 175 }) => {
  return (
    <View style={[styles.container, { height }]} pointerEvents="none">
      <Svg
        width="100%"
        height="100%"
        viewBox="0 0 400 180"
        preserveAspectRatio="none">
        {/* Soft warm morning sky backdrop */}
        <Rect x="0" y="0" width="400" height="180" fill="#EBF1EC" />
        <Path
          d="M 0 0 L 400 0 L 400 130 Q 260 140 0 115 Z"
          fill="#E4EDE7"
        />

        {/* Soft warm sunrise glow & sun on the right */}
        <Circle cx="308" cy="64" r="36" fill="rgba(246, 213, 158, 0.35)" />
        <Circle cx="308" cy="64" r="23" fill="#F5D39B" />

        {/* Distant misty mountain range */}
        <Path
          d="M 120 135 L 185 88 L 235 112 L 295 72 L 355 102 L 400 78 L 400 145 L 120 145 Z"
          fill="#B8CEC2"
        />

        {/* Mid-ground sage ridge */}
        <Path
          d="M 155 142 L 222 96 L 274 118 L 336 82 L 400 112 L 400 154 L 155 154 Z"
          fill="#7FA391"
        />

        {/* Foreground deep forest mountain slopes */}
        <Path
          d="M 190 148 L 262 104 L 315 124 L 372 92 L 400 106 L 400 162 L 190 162 Z"
          fill="#4A725E"
        />

        {/* Soft mist band */}
        <Path
          d="M 140 136 Q 270 126 400 138 L 400 150 Q 270 142 140 148 Z"
          fill="rgba(247, 246, 242, 0.55)"
        />

        {/* Calm lake / valley fade into the warm off-white page background */}
        <Path
          d="M 0 136 Q 160 128 400 144 L 400 180 L 0 180 Z"
          fill="#D7E4DC"
        />
        <Path
          d="M 0 154 Q 200 144 400 158 L 400 180 L 0 180 Z"
          fill="#F7F6F2"
        />
      </Svg>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    overflow: 'hidden',
  },
});
