import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { ScenicHeaderIllustration } from '../../components/illustrations/ScenicHeaderIllustration';
import { useAppContext } from '../../context/AppContext';
import { apiClient } from '../../services/api/apiClient';
import { RehabIQTheme } from '../../theme';

export const LoginScreen: React.FC = () => {
  const {
    login,
    strings,
    language,
    setLanguage,
    isRTL,
    sessionExpiredMessage,
    clearSessionExpiredMessage,
  } = useAppContext();
  const isUr = language === 'ur';

  const [email, setEmail] = useState<string>('ayesha.malik@rehabiq.pk');
  const [password, setPassword] = useState<string>('RehabIQ2026!');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [showServerConfig, setShowServerConfig] = useState<boolean>(false);
  const [serverUrl, setServerUrl] = useState<string>(apiClient.getBaseUrl());

  useEffect(() => {
    let active = true;
    void apiClient.initialize().then(() => {
      if (active) setServerUrl(apiClient.getBaseUrl());
    });
    return () => {
      active = false;
    };
  }, []);

  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSignIn = async () => {
    setErrorMsg(null);
    clearSessionExpiredMessage();
    setLoading(true);
    try {
      await apiClient.initialize();
      apiClient.setBaseUrl(serverUrl);
      await apiClient.persistBaseUrl();
      await login(email, password);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : strings.auth.connectionError,
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.safeArea}>
      <View style={styles.rootWrap}>
        <ScenicHeaderIllustration height={220} />

        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={[
            styles.scrollContent,
            isRTL && styles.rtlContainer,
          ]}
          scrollEnabled={true}
          bounces={true}
          alwaysBounceVertical={true}
          showsVerticalScrollIndicator={true}
          nestedScrollEnabled={true}
          keyboardShouldPersistTaps="handled">
          {/* Top Language Selection Pill */}
          <View
            style={[
              styles.topBarRow,
              isRTL ? styles.rowReverse : styles.rowNormal,
            ]}>
            <View style={styles.brandChip}>
              <View style={styles.brandDot} />
              <Text style={styles.brandChipText}>RehabIQ</Text>
            </View>

            <View style={styles.langSwitchRow}>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Select English"
                style={[
                  styles.langButton,
                  language === 'en' && styles.langButtonActive,
                ]}
                onPress={() => void setLanguage('en')}>
                <Text
                  style={[
                    styles.langButtonText,
                    language === 'en' && styles.langButtonTextActive,
                  ]}>
                  English
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Select Urdu"
                style={[
                  styles.langButton,
                  language === 'ur' && styles.langButtonActive,
                ]}
                onPress={() => void setLanguage('ur')}>
                <Text
                  style={[
                    styles.langButtonText,
                    language === 'ur' && styles.langButtonTextActive,
                  ]}>
                  اردو
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Editorial Brand Header */}
          <View
            style={[
              styles.brandHeaderBox,
              isRTL ? styles.alignRight : styles.alignLeft,
            ]}>
            <View style={styles.logoBadge}>
              <Text style={styles.logoText}>✦</Text>
            </View>
            <Text style={[styles.appName, isUr && styles.textRight]}>
              {strings.appName}
            </Text>
            <Text style={[styles.tagline, isUr && styles.textRight]}>
              {strings.tagline}
            </Text>
          </View>

          {/* Elevated White Sign In Card */}
          <View style={styles.card}>
            <Text style={[styles.cardTitle, isUr && styles.textRight]}>
              {strings.auth.loginTitle}
            </Text>
            <Text style={[styles.cardSubtitle, isUr && styles.textRight]}>
              {strings.auth.loginSubtitle}
            </Text>

            <Text style={[styles.inputLabel, isUr && styles.textRight]}>
              {strings.auth.emailLabel}
            </Text>
            <TextInput
              style={[styles.input, isUr && styles.textRight]}
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              placeholder="ayesha.malik@rehabiq.pk"
              placeholderTextColor={RehabIQTheme.colors.textMuted}
            />

            <Text style={[styles.inputLabel, isUr && styles.textRight]}>
              {strings.auth.passwordLabel}
            </Text>
            <View
              style={[
                styles.passwordFieldWrap,
                isRTL && styles.rowReverse,
              ]}>
              <TextInput
                style={[styles.passwordInput, isUr && styles.textRight]}
                value={password}
                onChangeText={setPassword}
                secureTextEntry={!showPassword}
                placeholder="••••••••"
                placeholderTextColor={RehabIQTheme.colors.textMuted}
              />
              <TouchableOpacity
                accessibilityRole="button"
                style={styles.showHideBtn}
                onPress={() => setShowPassword(prev => !prev)}>
                <Text style={styles.showHideText}>
                  {showPassword
                    ? strings.auth.hidePassword
                    : strings.auth.showPassword}
                </Text>
              </TouchableOpacity>
            </View>

            {/* Collapsible Server URL Setting */}
            <TouchableOpacity
              style={[
                styles.serverToggleRow,
                isRTL && styles.rowReverse,
              ]}
              onPress={() => setShowServerConfig(prev => !prev)}>
              <Text style={styles.serverToggleText}>
                ⚙ {strings.auth.serverSettingsToggle}
              </Text>
              <Text style={styles.serverToggleChevron}>
                {showServerConfig ? '▲' : '▼'}
              </Text>
            </TouchableOpacity>

            {showServerConfig && (
              <View style={styles.serverConfigBox}>
                <Text style={[styles.inputLabel, isUr && styles.textRight]}>
                  {strings.auth.backendUrlLabel}
                </Text>
                <TextInput
                  style={styles.input}
                  value={serverUrl}
                  onChangeText={setServerUrl}
                  autoCapitalize="none"
                  placeholder={apiClient.getBaseUrl()}
                />
              </View>
            )}

            {sessionExpiredMessage && !errorMsg ? (
              <View testID="session-expired-banner" style={styles.sessionExpiredBox}>
                <Text style={[styles.sessionExpiredText, isUr && styles.textRight]}>
                  {sessionExpiredMessage}
                </Text>
              </View>
            ) : null}

            {errorMsg ? (
              <View style={styles.errorBox}>
                <Text style={[styles.errorText, isUr && styles.textRight]}>
                  {errorMsg}
                </Text>
              </View>
            ) : null}

            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={strings.auth.signInButton}
              style={styles.signInBtn}
              onPress={() => void handleSignIn()}
              disabled={loading}>
              {loading ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.signInBtnText}>
                  {strings.auth.signInButton}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </ScrollView>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    minHeight: 0,
    backgroundColor: RehabIQTheme.colors.background,
  },
  rootWrap: {
    flex: 1,
    minHeight: 0,
    position: 'relative',
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: RehabIQTheme.spacing.xl,
    paddingTop: RehabIQTheme.spacing.lg,
    paddingBottom: 48,
    flexGrow: 1,
  },
  rtlContainer: {},
  topBarRow: {
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: RehabIQTheme.spacing.xl,
  },
  rowNormal: {
    flexDirection: 'row',
  },
  rowReverse: {
    flexDirection: 'row-reverse',
  },
  brandChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.85)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RehabIQTheme.borderRadius.pill,
  },
  brandDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: RehabIQTheme.colors.primary,
    marginRight: 6,
  },
  brandChipText: {
    fontSize: 13,
    fontWeight: '700',
    color: RehabIQTheme.colors.primary,
  },
  langSwitchRow: {
    flexDirection: 'row',
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    borderRadius: RehabIQTheme.borderRadius.pill,
    padding: 3,
    borderWidth: 1,
    borderColor: RehabIQTheme.colors.border,
  },
  langButton: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: RehabIQTheme.borderRadius.pill,
  },
  langButtonActive: {
    backgroundColor: RehabIQTheme.colors.primary,
  },
  langButtonText: {
    fontSize: 13,
    fontWeight: '600',
    color: RehabIQTheme.colors.textSecondary,
  },
  langButtonTextActive: {
    color: '#FFFFFF',
  },
  brandHeaderBox: {
    marginTop: 8,
    marginBottom: RehabIQTheme.spacing.xl,
  },
  alignLeft: {
    alignItems: 'flex-start',
  },
  alignRight: {
    alignItems: 'flex-end',
  },
  logoBadge: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: RehabIQTheme.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: RehabIQTheme.spacing.md,
  },
  logoText: {
    color: '#F5D39B',
    fontSize: 22,
    fontWeight: '700',
  },
  appName: {
    fontSize: 32,
    fontWeight: '800',
    color: RehabIQTheme.colors.textPrimary,
    letterSpacing: -0.6,
  },
  tagline: {
    fontSize: 15,
    color: RehabIQTheme.colors.textSecondary,
    marginTop: 4,
    fontWeight: '500',
  },
  textRight: {
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  card: {
    backgroundColor: RehabIQTheme.colors.surface,
    borderRadius: RehabIQTheme.borderRadius.xl,
    padding: RehabIQTheme.spacing.xxl,
    borderWidth: 1,
    borderColor: RehabIQTheme.colors.borderSubtle,
    ...RehabIQTheme.shadows.card,
  },
  cardTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: RehabIQTheme.colors.textPrimary,
    letterSpacing: -0.3,
  },
  cardSubtitle: {
    fontSize: 13,
    color: RehabIQTheme.colors.textSecondary,
    marginTop: 4,
    marginBottom: RehabIQTheme.spacing.lg,
    lineHeight: 19,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: RehabIQTheme.colors.textSecondary,
    marginBottom: 6,
    marginTop: RehabIQTheme.spacing.sm,
  },
  input: {
    backgroundColor: RehabIQTheme.colors.background,
    borderRadius: RehabIQTheme.borderRadius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    color: RehabIQTheme.colors.textPrimary,
    borderWidth: 1,
    borderColor: RehabIQTheme.colors.border,
  },
  passwordFieldWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: RehabIQTheme.colors.background,
    borderRadius: RehabIQTheme.borderRadius.md,
    borderWidth: 1,
    borderColor: RehabIQTheme.colors.border,
    paddingHorizontal: 14,
  },
  passwordInput: {
    flex: 1,
    paddingVertical: 12,
    fontSize: 14,
    color: RehabIQTheme.colors.textPrimary,
  },
  showHideBtn: {
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  showHideText: {
    fontSize: 12,
    fontWeight: '700',
    color: RehabIQTheme.colors.primary,
  },
  serverToggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: RehabIQTheme.spacing.lg,
    paddingVertical: 6,
  },
  serverToggleText: {
    fontSize: 12,
    fontWeight: '600',
    color: RehabIQTheme.colors.textMuted,
  },
  serverToggleChevron: {
    fontSize: 10,
    color: RehabIQTheme.colors.textMuted,
  },
  serverConfigBox: {
    marginTop: 4,
  },
  sessionExpiredBox: {
    backgroundColor: '#FEF3C7',
    borderColor: '#F59E0B',
    borderWidth: 1,
    borderRadius: RehabIQTheme.borderRadius.sm,
    padding: 12,
    marginTop: RehabIQTheme.spacing.md,
  },
  sessionExpiredText: {
    color: '#92400E',
    fontSize: 12,
    fontWeight: '600',
  },
  errorBox: {
    backgroundColor: RehabIQTheme.colors.dangerBg,
    borderRadius: RehabIQTheme.borderRadius.sm,
    padding: 12,
    marginTop: RehabIQTheme.spacing.md,
  },
  errorText: {
    color: RehabIQTheme.colors.danger,
    fontSize: 12,
    fontWeight: '600',
  },
  signInBtn: {
    backgroundColor: RehabIQTheme.colors.primary,
    borderRadius: RehabIQTheme.borderRadius.lg,
    paddingVertical: 15,
    alignItems: 'center',
    marginTop: RehabIQTheme.spacing.xl,
  },
  signInBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
});
