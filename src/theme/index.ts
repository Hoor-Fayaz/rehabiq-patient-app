export const RehabIQTheme = {
  colors: {
    // Core backgrounds & surfaces (Reference 1, 2, 3B)
    background: '#F7F6F2', // Warm Off-White / Alabaster
    surface: '#FFFFFF', // Pure Clean White elevated cards
    surfaceMuted: '#EFECE6', // Subtle warm stone muted surface
    surfaceSage: '#E6F0EC', // Soft Sage card tint (Reference 1 middle card)
    surfaceCream: '#F4EFE6', // Warm Cream card tint (Reference 1 left card)
    surfaceSlate: '#ECEEF6', // Soft Lavender-Slate card tint (Reference 1 right card)

    // Primary & secondary brand greens (Reference 1 & 2)
    primary: '#244435', // Deep Forest Green
    primaryPanel: '#2D4F3E', // Dominant Hero Panel Forest Green (Reference 1)
    primaryLight: '#E6F0EC', // Soft Sage tint
    primaryDark: '#193126', // Darker Forest press state
    sage: '#5E8370', // Muted Sage Green accent
    sageLight: '#7A9E8B', // Lighter sage for arcs & progress bars
    movementArc: '#2D6A5A', // Curved exercise movement arc (Reference 2)

    // Bilateral Pose Tracking Colors (Reference 3A)
    poseLeftBlue: '#4A90D9', // Left-side limbs (Steel / Cerulean Blue)
    poseRightAmber: '#E89846', // Right-side limbs (Warm Amber / Terracotta)
    poseCenterWhite: '#F8FAFC', // Axial / torso / head-neck connectors (Crisp Ivory)
    poseJointRing: '#FFFFFF', // Outer joint ring

    // Legacy compatibility aliases mapped to the new palette
    skeletonCyan: '#4A90D9',
    skeletonGhost: 'rgba(248, 250, 252, 0.85)',
    navyBubble: '#244435',

    // Typography colors
    textPrimary: '#18221D', // Deep Forest Charcoal
    textSecondary: '#526058', // Soft Charcoal-Sage
    textMuted: '#78857D', // Muted Grey-Sage

    // Borders & dividers
    border: '#E4E2DC',
    borderSubtle: '#ECEAE4',

    // Semantic feedback
    success: '#2E6F4E',
    successBg: '#E5F2EC',
    warning: '#C88A2B',
    warningBg: '#FDF3E1',
    danger: '#B84A4A',
    dangerBg: '#FCEAEA',

    // Camera HUD overlays
    cameraOverlayDark: 'rgba(20, 28, 24, 0.58)',
    cameraPillBg: 'rgba(24, 34, 29, 0.72)',
  },
  spacing: {
    xs: 4,
    sm: 8,
    md: 12,
    lg: 16,
    xl: 20,
    xxl: 24,
    xxxl: 32,
  },
  borderRadius: {
    sm: 10,
    md: 14,
    lg: 18,
    xl: 24,
    xxl: 30,
    pill: 999,
  },
  shadows: {
    card: {
      shadowColor: '#18221D',
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.06,
      shadowRadius: 16,
      elevation: 3,
    },
    hero: {
      shadowColor: '#18221D',
      shadowOffset: { width: 0, height: 10 },
      shadowOpacity: 0.11,
      shadowRadius: 24,
      elevation: 6,
    },
  },
  typography: {
    headingXL: {
      fontSize: 28,
      fontWeight: '700' as const,
      lineHeight: 36,
      letterSpacing: -0.4,
    },
    headingLG: {
      fontSize: 22,
      fontWeight: '700' as const,
      lineHeight: 30,
      letterSpacing: -0.2,
    },
    headingMD: {
      fontSize: 17,
      fontWeight: '600' as const,
      lineHeight: 24,
    },
    body: {
      fontSize: 14,
      fontWeight: '400' as const,
      lineHeight: 21,
    },
    bodySmall: {
      fontSize: 12,
      fontWeight: '400' as const,
      lineHeight: 18,
    },
    urduHeading: {
      fontSize: 24,
      fontWeight: '700' as const,
      lineHeight: 38,
    },
    urduBody: {
      fontSize: 16,
      lineHeight: 28,
    },
  },
};

export type ThemeType = typeof RehabIQTheme;
