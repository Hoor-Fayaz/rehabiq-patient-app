import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ExerciseDemonstrationView } from '../illustrations/ExerciseDemonstrationView';
import { RehabIQTheme } from '../../theme';
import { ExerciseWithAssignment, SupportedLanguage } from '../../types';

export interface ExerciseLibraryCardProps {
  exercise: ExerciseWithAssignment;
  language: SupportedLanguage;
  isSelected?: boolean;
  onSelectPress?: (exercise: ExerciseWithAssignment) => void;
  onStartPress: (exercise: ExerciseWithAssignment) => void;
}

export const ExerciseLibraryCard: React.FC<ExerciseLibraryCardProps> = ({
  exercise,
  language,
  isSelected = false,
  onSelectPress,
  onStartPress,
}) => {
  const isUr = language === 'ur';
  const targetDeg =
    exercise.assignment?.target_range ?? exercise.default_target_range;
  const sets = exercise.assignment?.prescribed_sets ?? exercise.default_sets;
  const reps = exercise.assignment?.prescribed_reps ?? exercise.default_reps;
  const estMinutes = Math.max(2, sets + 1);

  return (
    <TouchableOpacity
      activeOpacity={0.9}
      onPress={() => {
        if (onSelectPress) {
          onSelectPress(exercise);
        } else if (exercise.isUnlocked) {
          onStartPress(exercise);
        }
      }}
      style={[
        styles.playlistRowCard,
        isSelected && styles.playlistRowSelected,
        !exercise.isUnlocked && styles.playlistRowLocked,
        isUr && styles.rtlContainer,
      ]}>
      <View style={[styles.rowMain, isUr && styles.rowReverse]}>
        {/* Compact Anatomical Thumbnail with Play/Lock Overlay (Reference 2) */}
        <ExerciseDemonstrationView
          exerciseId={exercise.exercise_id}
          variant="thumbnail"
          isUnlocked={exercise.isUnlocked}
        />

        {/* Playlist Title & Duration Meta (Reference 2) */}
        <View
          style={[
            styles.textColumn,
            isUr ? styles.alignRight : styles.alignLeft,
          ]}>
          <Text
            style={[styles.exerciseTitle, isUr && styles.textRight]}
            numberOfLines={1}>
            {isUr ? exercise.name_ur : exercise.name}
          </Text>
          {!isUr ? (
            <Text style={styles.hiddenA11y}>{exercise.name_ur}</Text>
          ) : (
            <Text style={styles.hiddenA11y}>{exercise.name}</Text>
          )}
          <Text style={[styles.durationMeta, isUr && styles.textRight]}>
            ⏱ {estMinutes} {isUr ? 'منٹ' : 'min'} • {sets}{' '}
            {isUr ? 'سیٹ' : 'sets'} × {reps} {isUr ? 'تکرار' : 'reps'} •{' '}
            {targetDeg}°
          </Text>
          <Text
            style={[styles.cameraMeta, isUr && styles.textRight]}
            numberOfLines={1}>
            {isUr
              ? exercise.recommended_camera_setup_ur
              : exercise.recommended_camera_setup}
          </Text>
        </View>

        {/* Action / Status Pill on Right */}
        <View style={styles.rightCol}>
          {exercise.isUnlocked ? (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={`Start ${exercise.name}`}
              style={styles.playActionBtn}
              onPress={() => onStartPress(exercise)}>
              <Text style={styles.playActionText}>
                {isUr ? 'شروع' : 'Start'}
              </Text>
            </TouchableOpacity>
          ) : (
            <View style={styles.lockedBadge}>
              <Text style={styles.lockedBadgeText}>
                {isUr ? 'مقفل' : 'Locked'}
              </Text>
            </View>
          )}
        </View>
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  playlistRowCard: {
    backgroundColor: RehabIQTheme.colors.surface,
    borderRadius: RehabIQTheme.borderRadius.lg,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: RehabIQTheme.colors.borderSubtle,
  },
  playlistRowSelected: {
    borderColor: RehabIQTheme.colors.primary,
    backgroundColor: '#FAFDFB',
  },
  playlistRowLocked: {
    opacity: 0.88,
  },
  rtlContainer: {},
  rowMain: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  rowReverse: {
    flexDirection: 'row-reverse',
  },
  textColumn: {
    flex: 1,
  },
  alignLeft: {
    alignItems: 'flex-start',
  },
  alignRight: {
    alignItems: 'flex-end',
  },
  textRight: {
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  exerciseTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: RehabIQTheme.colors.textPrimary,
  },
  durationMeta: {
    fontSize: 12,
    color: RehabIQTheme.colors.textSecondary,
    marginTop: 3,
    fontWeight: '500',
  },
  cameraMeta: {
    fontSize: 11,
    color: RehabIQTheme.colors.textMuted,
    marginTop: 2,
  },
  rightCol: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  playActionBtn: {
    backgroundColor: RehabIQTheme.colors.primary,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: RehabIQTheme.borderRadius.pill,
  },
  playActionText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  lockedBadge: {
    backgroundColor: RehabIQTheme.colors.surfaceMuted,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RehabIQTheme.borderRadius.pill,
  },
  lockedBadgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: RehabIQTheme.colors.textMuted,
  },
  hiddenA11y: {
    fontSize: 1,
    height: 1,
    opacity: 0.01,
  },
});
