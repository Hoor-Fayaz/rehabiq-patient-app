import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { RehabIQTheme } from '../../theme';
import { RepetitionMetric } from '../../types';

export interface FormByRepetitionChartProps {
  metrics: RepetitionMetric[];
  title: string;
  subtitle: string;
  legendLabel: string;
}

/**
 * Renders the "Form by repetition" 12-bar chart card shown in Figure A4 (page 24).
 */
export const FormByRepetitionChart: React.FC<FormByRepetitionChartProps> = ({
  metrics,
  title,
  subtitle,
  legendLabel,
}) => {
  // Display up to 12 repetition bars matching Figure A4
  const displaySlots = Array.from({ length: 12 }, (_, idx) => {
    const repNo = idx + 1;
    const found = metrics.find(m => m.rep_no === repNo);
    return {
      repNo,
      score: found?.form_score ?? null,
      hasFlag: (found?.violation_flags.length ?? 0) > 0,
    };
  });

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.subtitle}>{subtitle}</Text>
        </View>
        <View style={styles.legendRow}>
          <View style={styles.legendDot} />
          <Text style={styles.legendText}>{legendLabel}</Text>
        </View>
      </View>

      <View style={styles.barsRow}>
        {displaySlots.map(slot => {
          const scoreVal = slot.score ?? 0;
          const heightPct = slot.score !== null ? Math.max(22, scoreVal) : 14;
          const isAmber = slot.hasFlag || (slot.score !== null && slot.score < 78);
          return (
            <View key={slot.repNo} style={styles.barColumn}>
              <View style={styles.barTrack}>
                <View
                  style={[
                    styles.barFill,
                    {
                      height: `${heightPct}%`,
                      backgroundColor:
                        slot.score === null
                          ? '#E5E7EB'
                          : isAmber
                            ? '#F59E0B'
                            : RehabIQTheme.colors.primary,
                    },
                  ]}
                />
              </View>
              <Text style={styles.barIndexText}>{slot.repNo}</Text>
            </View>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: RehabIQTheme.colors.surface,
    borderRadius: RehabIQTheme.borderRadius.lg,
    padding: RehabIQTheme.spacing.lg,
    borderWidth: 1,
    borderColor: RehabIQTheme.colors.border,
    marginBottom: RehabIQTheme.spacing.md,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: RehabIQTheme.spacing.md,
  },
  title: {
    fontSize: 14,
    fontWeight: '700',
    color: RehabIQTheme.colors.textPrimary,
  },
  subtitle: {
    fontSize: 11,
    color: RehabIQTheme.colors.textMuted,
    marginTop: 2,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: RehabIQTheme.colors.primary,
    marginRight: 6,
  },
  legendText: {
    fontSize: 11,
    color: RehabIQTheme.colors.textSecondary,
    fontWeight: '500',
  },
  barsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    height: 76,
    paddingTop: 8,
  },
  barColumn: {
    flex: 1,
    alignItems: 'center',
  },
  barTrack: {
    width: 14,
    height: 52,
    backgroundColor: '#F3F4F6',
    borderRadius: 4,
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  barFill: {
    width: '100%',
    borderRadius: 4,
  },
  barIndexText: {
    fontSize: 10,
    color: RehabIQTheme.colors.textMuted,
    marginTop: 5,
  },
});
