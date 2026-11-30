import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import { RehabIQTheme } from '../../theme';

export interface ExerciseDemonstrationViewProps {
  exerciseId: number;
  variant?: 'hero' | 'thumbnail';
  isUnlocked?: boolean;
  progressRatio?: number;
}

/**
 * Renders the realistic, anatomically proportioned human exercise demonstration
 * with the curved green movement-arc indicator and bottom progress bar from Reference 2.
 */
export const ExerciseDemonstrationView: React.FC<
  ExerciseDemonstrationViewProps
> = ({
  exerciseId,
  variant = 'hero',
  isUnlocked = true,
  progressRatio = 0.62,
}) => {
  const isHero = variant === 'hero';
  const skinTone = '#C68B6B';
  const skinShadow = '#B27657';
  const hairColor = '#231F1D';
  const topColor = '#3E7E70'; // Muted teal-sage athletic top (Reference 2)
  const leggingColor = '#2E3432'; // Charcoal athletic leggings (Reference 2)
  const leggingBack = '#222725';
  const arcColor = '#2D6A5A'; // Curved green movement arc (Reference 2)

  // Categorize posture by the 12 approved FYP exercises
  const renderAnatomicalFigure = () => {
    // Exercise 10 (Lumbar Flexion) or default spinal mobility showcase (matches Reference 2 hero posture)
    if (exerciseId === 10) {
      return (
        <>
          {/* Curved Movement Arc above arched back (Reference 2) */}
          <Path
            d="M 88 64 Q 160 18 232 64"
            stroke={arcColor}
            strokeWidth={3.2}
            fill="none"
            strokeLinecap="round"
          />
          {/* Subtle floor shadow */}
          <Path
            d="M 62 162 Q 165 156 274 162 Q 165 168 62 162 Z"
            fill="rgba(24, 34, 29, 0.09)"
          />
          {/* Back arm & hand */}
          <Path
            d="M 114 96 L 108 156 L 95 159"
            stroke={skinShadow}
            strokeWidth={9}
            strokeLinecap="round"
            fill="none"
          />
          {/* Back thigh & lower leg */}
          <Path
            d="M 186 96 L 194 156 L 246 158"
            stroke={leggingBack}
            strokeWidth={14}
            strokeLinecap="round"
            fill="none"
          />
          {/* Arched mid-back & ribcage in teal athletic top */}
          <Path
            d="M 112 94 Q 146 58 186 92"
            stroke={topColor}
            strokeWidth={20}
            strokeLinecap="round"
            fill="none"
          />
          {/* Waist / abdomen transition */}
          <Path
            d="M 144 77 Q 166 78 184 93"
            stroke={skinTone}
            strokeWidth={14}
            strokeLinecap="round"
            fill="none"
          />
          {/* Front thigh & kneeling shin in charcoal leggings */}
          <Path
            d="M 182 94 L 190 156 L 244 158"
            stroke={leggingColor}
            strokeWidth={16}
            strokeLinecap="round"
            fill="none"
          />
          {/* Foot */}
          <Path
            d="M 244 158 L 264 160"
            stroke={skinTone}
            strokeWidth={8}
            strokeLinecap="round"
            fill="none"
          />
          {/* Head & tucked neck */}
          <Circle cx="102" cy="112" r="14" fill={skinTone} />
          <Path
            d="M 90 112 Q 92 94 110 98 Q 116 110 104 122 Z"
            fill={hairColor}
          />
          {/* Front supporting arm & palm */}
          <Path
            d="M 118 92 L 114 157 L 98 159"
            stroke={skinTone}
            strokeWidth={10}
            strokeLinecap="round"
            fill="none"
          />
        </>
      );
    }

    // Exercise 6: Standing Hip Abduction / Leg Abduction
    if (exerciseId === 6) {
      return (
        <>
          {/* Curved lateral movement arc */}
          <Path
            d="M 188 152 Q 222 120 228 84"
            stroke={arcColor}
            strokeWidth={3}
            fill="none"
            strokeLinecap="round"
          />
          {/* Floor shadow */}
          <Path
            d="M 95 166 Q 160 160 225 166 Q 160 171 95 166 Z"
            fill="rgba(24, 34, 29, 0.09)"
          />
          {/* Standing left leg */}
          <Path
            d="M 148 98 L 145 132 L 143 162"
            stroke={leggingBack}
            strokeWidth={13}
            strokeLinecap="round"
            fill="none"
          />
          {/* Abducted right leg (lifted ~45 deg to the side) */}
          <Path
            d="M 164 98 L 192 122 L 216 142"
            stroke={leggingColor}
            strokeWidth={13}
            strokeLinecap="round"
            fill="none"
          />
          {/* Pelvis & Torso in athletic top */}
          <Path
            d="M 156 56 L 156 96"
            stroke={topColor}
            strokeWidth={22}
            strokeLinecap="round"
            fill="none"
          />
          {/* Arms stabilized at waist / slight abduction */}
          <Path
            d="M 144 58 L 126 82 L 136 96"
            stroke={skinTone}
            strokeWidth={8}
            strokeLinecap="round"
            fill="none"
          />
          <Path
            d="M 168 58 L 190 76 L 204 72"
            stroke={skinTone}
            strokeWidth={8}
            strokeLinecap="round"
            fill="none"
          />
          {/* Head & Hair */}
          <Circle cx="156" cy="36" r="12" fill={skinTone} />
          <Path
            d="M 145 34 Q 156 20 168 34 Q 164 26 145 34 Z"
            fill={hairColor}
          />
        </>
      );
    }

    // Exercise 7 (Squat) or Exercise 9 (Forward Lunge) or Exercise 5 (Hip Flexion)
    if (exerciseId === 7 || exerciseId === 9 || exerciseId === 5) {
      return (
        <>
          {/* Curved movement arc above torso/hips */}
          <Path
            d="M 102 52 Q 160 22 218 52"
            stroke={arcColor}
            strokeWidth={3}
            fill="none"
            strokeLinecap="round"
          />
          {/* Floor shadow */}
          <Path
            d="M 92 165 Q 160 159 228 165 Q 160 170 92 165 Z"
            fill="rgba(24, 34, 29, 0.09)"
          />
          {/* Back leg in squat */}
          <Path
            d="M 176 106 L 136 112 L 152 160"
            stroke={leggingBack}
            strokeWidth={13}
            strokeLinecap="round"
            fill="none"
          />
          {/* Front leg in controlled 90-deg squat */}
          <Path
            d="M 182 108 L 138 110 L 156 162"
            stroke={leggingColor}
            strokeWidth={15}
            strokeLinecap="round"
            fill="none"
          />
          {/* Inclined athletic torso */}
          <Path
            d="M 156 62 L 180 104"
            stroke={topColor}
            strokeWidth={21}
            strokeLinecap="round"
            fill="none"
          />
          {/* Forward counter-balanced arms (like Reference 3A) */}
          <Path
            d="M 152 64 L 126 84 L 114 58"
            stroke={skinTone}
            strokeWidth={8.5}
            strokeLinecap="round"
            fill="none"
          />
          {/* Head & Ponytail */}
          <Circle cx="148" cy="40" r="12" fill={skinTone} />
          <Path
            d="M 142 30 Q 158 26 164 46"
            stroke={hairColor}
            strokeWidth={6}
            strokeLinecap="round"
            fill="none"
          />
        </>
      );
    }

    // Exercise 8: Seated Knee Flexion/Extension
    if (exerciseId === 8) {
      return (
        <>
          {/* Curved knee extension arc */}
          <Path
            d="M 182 152 Q 218 134 226 102"
            stroke={arcColor}
            strokeWidth={3}
            fill="none"
            strokeLinecap="round"
          />
          {/* Subtle seat platform */}
          <Path
            d="M 118 118 L 158 118 L 158 162"
            stroke="#CBD5CE"
            strokeWidth={5}
            strokeLinecap="round"
            fill="none"
          />
          {/* Seated thigh & extended lower leg */}
          <Path
            d="M 136 106 L 178 106 L 222 110"
            stroke={leggingColor}
            strokeWidth={14}
            strokeLinecap="round"
            fill="none"
          />
          {/* Upright torso */}
          <Path
            d="M 136 58 L 136 104"
            stroke={topColor}
            strokeWidth={20}
            strokeLinecap="round"
            fill="none"
          />
          {/* Arms resting on seat */}
          <Path
            d="M 136 64 L 146 92 L 160 102"
            stroke={skinTone}
            strokeWidth={8}
            strokeLinecap="round"
            fill="none"
          />
          {/* Head */}
          <Circle cx="136" cy="38" r="12" fill={skinTone} />
        </>
      );
    }

    // Exercises 1, 2, 3, 4, 11, 12: Upper body / Shoulder Abduction, Arm Raising, Trunk Bending
    return (
      <>
        {/* Overhead curved movement arc (Reference 2 style) */}
        <Path
          d="M 92 60 Q 160 16 228 60"
          stroke={arcColor}
          strokeWidth={3.2}
          fill="none"
          strokeLinecap="round"
        />
        {/* Floor shadow */}
        <Path
          d="M 105 166 Q 160 160 215 166 Q 160 171 105 166 Z"
          fill="rgba(24, 34, 29, 0.09)"
        />
        {/* Standing legs */}
        <Path
          d="M 148 102 L 146 162"
          stroke={leggingBack}
          strokeWidth={13}
          strokeLinecap="round"
          fill="none"
        />
        <Path
          d="M 170 102 L 172 162"
          stroke={leggingColor}
          strokeWidth={13}
          strokeLinecap="round"
          fill="none"
        />
        {/* Torso */}
        <Path
          d="M 159 56 L 159 100"
          stroke={topColor}
          strokeWidth={24}
          strokeLinecap="round"
          fill="none"
        />
        {/* Abducted / raised bilateral arms */}
        <Path
          d="M 145 58 L 112 46 L 92 36"
          stroke={skinTone}
          strokeWidth={8.5}
          strokeLinecap="round"
          fill="none"
        />
        <Path
          d="M 173 58 L 206 46 L 226 36"
          stroke={skinTone}
          strokeWidth={8.5}
          strokeLinecap="round"
          fill="none"
        />
        {/* Head */}
        <Circle cx="159" cy="36" r="12" fill={skinTone} />
        <Path
          d="M 148 34 Q 159 20 170 34 Z"
          fill={hairColor}
        />
      </>
    );
  };

  if (!isHero) {
    return (
      <View style={styles.thumbnailContainer} pointerEvents="none">
        <Svg width="100%" height="100%" viewBox="50 10 220 165">
          <Rect x="50" y="10" width="220" height="165" fill="#E8ECE9" rx="16" />
          {renderAnatomicalFigure()}
        </Svg>
        <View
          style={[
            styles.thumbPlayCircle,
            !isUnlocked && styles.thumbLockCircle,
          ]}>
          <Text style={styles.thumbPlayIcon}>{isUnlocked ? '▶' : '🔒'}</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.heroCanvasWrap} pointerEvents="none">
      <Svg width="100%" height={185} viewBox="0 0 320 185">
        {renderAnatomicalFigure()}
      </Svg>
      {/* Bottom Exercise Excursion / Progress Bar (Reference 2) */}
      <View style={styles.progressTrack}>
        <View
          style={[
            styles.progressFill,
            { width: `${Math.round(Math.max(0.15, Math.min(1, progressRatio)) * 100)}%` },
          ]}
        />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  heroCanvasWrap: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: RehabIQTheme.borderRadius.lg,
    paddingTop: 6,
    overflow: 'hidden',
  },
  progressTrack: {
    height: 4,
    backgroundColor: '#E6ECE9',
    borderRadius: 2,
    width: '100%',
    marginTop: 6,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: RehabIQTheme.colors.movementArc,
    borderRadius: 2,
  },
  thumbnailContainer: {
    width: 74,
    height: 52,
    borderRadius: 12,
    backgroundColor: '#E8ECE9',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  thumbPlayCircle: {
    position: 'absolute',
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(36, 68, 53, 0.2)',
  },
  thumbLockCircle: {
    backgroundColor: 'rgba(24, 34, 29, 0.65)',
  },
  thumbPlayIcon: {
    fontSize: 9,
    color: RehabIQTheme.colors.primary,
    fontWeight: '800',
  },
});
