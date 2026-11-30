import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

export interface GhostPoseGuideOverlayProps {
  exerciseId: number;
  isReady: boolean;
}

/**
 * Renders subtle framing corner brackets on the Camera Setup screen.
 * Does NOT draw any synthetic mannequins, fake skeletons, or grey backdrops.
 * Real detected skeleton is drawn dynamically by LiveSkeletonOverlay.
 */
export const GhostPoseGuideOverlay: React.FC<GhostPoseGuideOverlayProps> = ({
  isReady,
}) => {
  const bracketColor = isReady
    ? '#10B981' // Emerald green when ready
    : 'rgba(232, 152, 70, 0.9)'; // Warm amber while framing

  return (
    <View style={styles.overlayContainer} pointerEvents="none">
      <Svg width="100%" height="100%" viewBox="0 0 360 640">
        {/* Top-Left Corner Bracket */}
        <Path
          d="M 36 120 L 36 72 L 84 72"
          stroke={bracketColor}
          strokeWidth={3.5}
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Top-Right Corner Bracket */}
        <Path
          d="M 324 120 L 324 72 L 276 72"
          stroke={bracketColor}
          strokeWidth={3.5}
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Bottom-Left Corner Bracket */}
        <Path
          d="M 36 500 L 36 548 L 84 548"
          stroke={bracketColor}
          strokeWidth={3.5}
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Bottom-Right Corner Bracket */}
        <Path
          d="M 324 500 L 324 548 L 276 548"
          stroke={bracketColor}
          strokeWidth={3.5}
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    </View>
  );
};

const styles = StyleSheet.create({
  overlayContainer: {
    ...StyleSheet.absoluteFill,
  },
});
