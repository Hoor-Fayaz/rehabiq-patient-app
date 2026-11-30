import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useAppContext } from '../../context/AppContext';
import { RehabIQTheme } from '../../theme';

export interface BilingualHeaderProps {
  titleEn: string;
  titleUr?: string;
  onBack?: () => void;
  rightActionLabel?: string;
  onRightAction?: () => void;
  darkOverlay?: boolean;
}

export const BilingualHeader: React.FC<BilingualHeaderProps> = ({
  titleEn,
  titleUr,
  onBack,
  rightActionLabel = '•••',
  onRightAction,
  darkOverlay = false,
}) => {
  const { language, isRTL } = useAppContext();
  const isUr = language === 'ur';

  const textColor = darkOverlay ? '#FFFFFF' : RehabIQTheme.colors.textPrimary;
  const subColor = darkOverlay
    ? 'rgba(255, 255, 255, 0.85)'
    : RehabIQTheme.colors.textSecondary;
  const btnBg = darkOverlay
    ? 'rgba(255, 255, 255, 0.18)'
    : RehabIQTheme.colors.surface;

  const displayTitle = isUr && titleUr ? titleUr : titleEn;

  return (
    <View style={[styles.container, isRTL && styles.rowReverse]}>
      {onBack ? (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Back"
          style={[
            styles.iconButton,
            { backgroundColor: btnBg },
            !darkOverlay && styles.lightBorder,
          ]}
          onPress={onBack}>
          <Text style={[styles.iconText, { color: textColor }]}>
            {isRTL ? '→' : '←'}
          </Text>
        </TouchableOpacity>
      ) : (
        <View style={styles.iconSpacer} />
      )}

      <View style={styles.centerBox}>
        <Text
          style={[
            styles.titlePrimary,
            { color: textColor },
            isUr && styles.titleUrdu,
          ]}>
          {displayTitle}
        </Text>
        {!isUr && titleUr ? (
          <Text style={[styles.hiddenA11y, { color: subColor }]}>{titleUr}</Text>
        ) : null}
      </View>

      {onRightAction ? (
        <TouchableOpacity
          accessibilityRole="button"
          style={[
            styles.iconButton,
            { backgroundColor: btnBg },
            !darkOverlay && styles.lightBorder,
          ]}
          onPress={onRightAction}>
          <Text style={[styles.iconText, { color: textColor }]}>
            {rightActionLabel}
          </Text>
        </TouchableOpacity>
      ) : (
        <View style={styles.iconSpacer} />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: RehabIQTheme.spacing.xl,
    paddingVertical: RehabIQTheme.spacing.md,
  },
  rowReverse: {
    flexDirection: 'row-reverse',
  },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lightBorder: {
    borderWidth: 1,
    borderColor: RehabIQTheme.colors.border,
  },
  iconSpacer: {
    width: 40,
    height: 40,
  },
  iconText: {
    fontSize: 16,
    fontWeight: '600',
  },
  centerBox: {
    alignItems: 'center',
    flex: 1,
    paddingHorizontal: RehabIQTheme.spacing.sm,
  },
  titlePrimary: {
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  titleUrdu: {
    fontSize: 19,
    lineHeight: 28,
  },
  hiddenA11y: {
    fontSize: 1,
    height: 1,
    opacity: 0.01,
  },
});
