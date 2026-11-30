import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import {
  getAnatomicalViolationHighlights,
  isBoneHighlighted,
  isJointHighlighted,
} from '../src/utils/skeletonHighlight';
import { MovementRuleViolation, NormalizedPoseFrame } from '../src/types';

// Mock react-native and react-native-svg primitives for headless Node Jest rendering
jest.mock('react-native', () => {
  const ReactLib = require('react');
  const createMockComponent = (name: string) => {
    const Comp = (props: Record<string, unknown>) =>
      ReactLib.createElement(name, props, props.children);
    Comp.displayName = name;
    return Comp;
  };
  return {
    View: createMockComponent('View'),
    Text: createMockComponent('Text'),
    StyleSheet: {
      create: (styles: Record<string, unknown>) => styles,
      absoluteFill: {
        position: 'absolute',
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
      },
    },
    Dimensions: {
      get: () => ({ width: 393, height: 852 }),
    },
  };
});

jest.mock('react-native-svg', () => {
  const ReactLib = require('react');
  const createSvgMock = (name: string) => (props: Record<string, unknown>) =>
    ReactLib.createElement(name, props, props.children);
  return {
    __esModule: true,
    default: createSvgMock('Svg'),
    Svg: createSvgMock('Svg'),
    Circle: createSvgMock('Circle'),
    Line: createSvgMock('Line'),
    Path: createSvgMock('Path'),
    Rect: createSvgMock('Rect'),
    Text: createSvgMock('Text'),
  };
});

import { Circle, Line } from 'react-native-svg';
import { LiveSkeletonOverlay } from '../src/components/camera/LiveSkeletonOverlay';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

describe('White/Red AR Skeleton Highlighting System', () => {
  const mockFrame = {
    frameId: 100,
    timestampMs: Date.now(),
    source: 'vision_native' as const,
    joints: {
      nose: { x: 0.5, y: 0.15, confidence: 0.95 },
      left_eye: { x: 0.48, y: 0.13, confidence: 0.95 },
      right_eye: { x: 0.52, y: 0.13, confidence: 0.95 },
      left_ear: { x: 0.45, y: 0.14, confidence: 0.9 },
      right_ear: { x: 0.55, y: 0.14, confidence: 0.9 },
      left_shoulder: { x: 0.4, y: 0.25, confidence: 0.95 },
      right_shoulder: { x: 0.6, y: 0.25, confidence: 0.95 },
      left_elbow: { x: 0.35, y: 0.4, confidence: 0.9 },
      right_elbow: { x: 0.65, y: 0.4, confidence: 0.9 },
      left_wrist: { x: 0.32, y: 0.55, confidence: 0.9 },
      right_wrist: { x: 0.68, y: 0.55, confidence: 0.9 },
      left_hip: { x: 0.42, y: 0.55, confidence: 0.95 },
      right_hip: { x: 0.58, y: 0.55, confidence: 0.95 },
      left_knee: { x: 0.42, y: 0.75, confidence: 0.95 },
      right_knee: { x: 0.58, y: 0.75, confidence: 0.95 },
      left_ankle: { x: 0.42, y: 0.95, confidence: 0.9 },
      right_ankle: { x: 0.58, y: 0.95, confidence: 0.9 },
    },
    boundingBox: { minX: 0.3, minY: 0.1, maxX: 0.7, maxY: 0.98 },
  } as unknown as NormalizedPoseFrame;

  test('1. Normal movement: when no violations exist, all joints and bones remain WHITE', () => {
    const highlights = getAnatomicalViolationHighlights([]);
    expect(highlights.hasViolations).toBe(false);
    expect(highlights.highlightedJoints.size).toBe(0);
    expect(highlights.highlightedBones.size).toBe(0);

    // Verify key joints are not highlighted
    expect(
      isJointHighlighted('left_shoulder', highlights.highlightedJoints),
    ).toBe(false);
    expect(isJointHighlighted('left_knee', highlights.highlightedJoints)).toBe(
      false,
    );
    expect(
      isBoneHighlighted(
        'left_shoulder',
        'left_elbow',
        highlights.highlightedBones,
      ),
    ).toBe(false);
    expect(
      isBoneHighlighted('left_hip', 'left_knee', highlights.highlightedBones),
    ).toBe(false);
  });

  test('2. Single violation: TRUNK_LEAN turns torso joints and bones RED, while arms and legs remain WHITE', () => {
    const trunkViolation: MovementRuleViolation = {
      code: 'TRUNK_LEAN',
      title_en: 'Trunk leaned right',
      title_ur: 'دھڑ دائیں طرف جھک گیا',
      cue_en: 'Keep your trunk upright and steady.',
      cue_ur: 'اپنا دھڑ سیدھا اور مستحکم رکھیں۔',
      severity: 'Mild',
      set_no: 1,
      rep_no: 1,
      timestamp_ms: Date.now(),
      measured_angle_deg: 18,
      target_angle_deg: 0,
    };

    const highlights = getAnatomicalViolationHighlights([trunkViolation]);
    expect(highlights.hasViolations).toBe(true);

    // Torso elements MUST be red (highlighted)
    expect(
      isJointHighlighted('left_shoulder', highlights.highlightedJoints),
    ).toBe(true);
    expect(
      isJointHighlighted('right_shoulder', highlights.highlightedJoints),
    ).toBe(true);
    expect(isJointHighlighted('left_hip', highlights.highlightedJoints)).toBe(
      true,
    );
    expect(isJointHighlighted('right_hip', highlights.highlightedJoints)).toBe(
      true,
    );
    expect(
      isBoneHighlighted(
        'left_shoulder',
        'right_shoulder',
        highlights.highlightedBones,
      ),
    ).toBe(true);
    expect(
      isBoneHighlighted(
        'left_shoulder',
        'left_hip',
        highlights.highlightedBones,
      ),
    ).toBe(true);
    expect(
      isBoneHighlighted(
        'right_shoulder',
        'right_hip',
        highlights.highlightedBones,
      ),
    ).toBe(true);

    // Arms and lower legs MUST remain white (not highlighted)
    expect(isJointHighlighted('left_elbow', highlights.highlightedJoints)).toBe(
      false,
    );
    expect(isJointHighlighted('left_wrist', highlights.highlightedJoints)).toBe(
      false,
    );
    expect(
      isJointHighlighted('right_elbow', highlights.highlightedJoints),
    ).toBe(false);
    expect(
      isJointHighlighted('right_wrist', highlights.highlightedJoints),
    ).toBe(false);
    expect(isJointHighlighted('left_knee', highlights.highlightedJoints)).toBe(
      false,
    );
    expect(isJointHighlighted('left_ankle', highlights.highlightedJoints)).toBe(
      false,
    );
    expect(
      isBoneHighlighted(
        'left_shoulder',
        'left_elbow',
        highlights.highlightedBones,
      ),
    ).toBe(false);
    expect(
      isBoneHighlighted('left_knee', 'left_ankle', highlights.highlightedBones),
    ).toBe(false);
  });

  test('3. Single violation: KNEE_VALGUS highlights only the affected leg, leaving torso and arms WHITE', () => {
    const kneeViolation: MovementRuleViolation = {
      code: 'KNEE_VALGUS',
      title_en: 'Left knee bent inward',
      title_ur: 'بایاں گھٹنا اندر کی طرف جھکاؤ',
      cue_en: 'Keep your knee aligned over your foot.',
      cue_ur: 'اپنے گھٹنے کو پاؤں کی سیدھ میں رکھیں۔',
      severity: 'Needs focus',
      set_no: 1,
      rep_no: 1,
      timestamp_ms: Date.now(),
      measured_angle_deg: 9,
      target_angle_deg: 0,
    };

    const highlights = getAnatomicalViolationHighlights([kneeViolation]);
    expect(highlights.hasViolations).toBe(true);

    // Left leg elements MUST be highlighted
    expect(isJointHighlighted('left_knee', highlights.highlightedJoints)).toBe(
      true,
    );
    expect(isJointHighlighted('left_ankle', highlights.highlightedJoints)).toBe(
      true,
    );
    expect(
      isBoneHighlighted('left_hip', 'left_knee', highlights.highlightedBones),
    ).toBe(true);
    expect(
      isBoneHighlighted('left_knee', 'left_ankle', highlights.highlightedBones),
    ).toBe(true);

    // Right leg, torso, and arms MUST remain white
    expect(isJointHighlighted('right_knee', highlights.highlightedJoints)).toBe(
      false,
    );
    expect(isJointHighlighted('left_elbow', highlights.highlightedJoints)).toBe(
      false,
    );
    expect(
      isJointHighlighted('right_elbow', highlights.highlightedJoints),
    ).toBe(false);
    expect(
      isBoneHighlighted('right_hip', 'right_knee', highlights.highlightedBones),
    ).toBe(false);
    expect(
      isBoneHighlighted(
        'left_shoulder',
        'left_elbow',
        highlights.highlightedBones,
      ),
    ).toBe(false);
  });

  test('4. Multiple simultaneous violations: highlights ALL affected regions while leaving unaffected regions WHITE', () => {
    const trunkViolation: MovementRuleViolation = {
      code: 'TRUNK_LEAN',
      title_en: 'Trunk leaned right',
      title_ur: 'دھڑ دائیں طرف جھک گیا',
      cue_en: 'Keep your trunk upright.',
      cue_ur: 'اپنا دھڑ سیدھا رکھیں۔',
      severity: 'Mild',
      set_no: 1,
      rep_no: 2,
      timestamp_ms: Date.now(),
      measured_angle_deg: 16,
      target_angle_deg: 0,
    };
    const kneeViolation: MovementRuleViolation = {
      code: 'KNEE_VALGUS',
      title_en: 'Left knee bent inward',
      title_ur: 'بایاں گھٹنا اندر کی طرف جھکاؤ',
      cue_en: 'Keep knee aligned.',
      cue_ur: 'گھٹنا سیدھا رکھیں۔',
      severity: 'Needs focus',
      set_no: 1,
      rep_no: 2,
      timestamp_ms: Date.now(),
      measured_angle_deg: 8,
      target_angle_deg: 0,
    };

    const highlights = getAnatomicalViolationHighlights([
      trunkViolation,
      kneeViolation,
    ]);
    expect(highlights.hasViolations).toBe(true);

    // Both torso AND left knee regions MUST be highlighted
    expect(
      isJointHighlighted('left_shoulder', highlights.highlightedJoints),
    ).toBe(true);
    expect(isJointHighlighted('left_knee', highlights.highlightedJoints)).toBe(
      true,
    );
    expect(
      isBoneHighlighted(
        'left_shoulder',
        'right_shoulder',
        highlights.highlightedBones,
      ),
    ).toBe(true);
    expect(
      isBoneHighlighted('left_hip', 'left_knee', highlights.highlightedBones),
    ).toBe(true);

    // Arms MUST remain white
    expect(isJointHighlighted('left_elbow', highlights.highlightedJoints)).toBe(
      false,
    );
    expect(isJointHighlighted('left_wrist', highlights.highlightedJoints)).toBe(
      false,
    );
    expect(
      isJointHighlighted('right_elbow', highlights.highlightedJoints),
    ).toBe(false);
    expect(
      isJointHighlighted('right_wrist', highlights.highlightedJoints),
    ).toBe(false);
    expect(
      isBoneHighlighted(
        'left_shoulder',
        'left_elbow',
        highlights.highlightedBones,
      ),
    ).toBe(false);
    expect(
      isBoneHighlighted(
        'right_shoulder',
        'right_elbow',
        highlights.highlightedBones,
      ),
    ).toBe(false);
  });

  test('5. Automatic return to WHITE: once patient corrects form, highlights immediately clear', () => {
    // During error
    const activeHighlights = getAnatomicalViolationHighlights([
      {
        code: 'SHOULDER_ASYMMETRY',
        title_en: 'Shoulder elevation asymmetry',
        title_ur: 'کندھوں کا غیر متوازن اٹھانا',
        cue_en: 'Keep shoulders level.',
        cue_ur: 'دونوں کندھوں کو برابر رکھیں۔',
        severity: 'Mild',
        set_no: 1,
        rep_no: 3,
        timestamp_ms: Date.now(),
        measured_angle_deg: 18,
        target_angle_deg: 0,
      },
    ]);
    expect(activeHighlights.hasViolations).toBe(true);
    expect(
      isJointHighlighted('left_shoulder', activeHighlights.highlightedJoints),
    ).toBe(true);

    // After correction (next frame has no violations)
    const correctedHighlights = getAnatomicalViolationHighlights([]);
    expect(correctedHighlights.hasViolations).toBe(false);
    expect(correctedHighlights.highlightedJoints.size).toBe(0);
    expect(correctedHighlights.highlightedBones.size).toBe(0);
    expect(
      isJointHighlighted(
        'left_shoulder',
        correctedHighlights.highlightedJoints,
      ),
    ).toBe(false);
  });

  test('6. LiveSkeletonOverlay renders correct SVG lines and circles in WHITE vs RED', () => {
    // 6a. Render with no violations -> Lines are white (#FFFFFF)
    let rendererNormal: TestRenderer.ReactTestRenderer | undefined;
    act(() => {
      rendererNormal = TestRenderer.create(
        <LiveSkeletonOverlay
          frame={mockFrame}
          containerWidth={390}
          containerHeight={844}
          activeViolations={[]}
        />,
      );
    });

    const rootNormal = rendererNormal!.root;
    const linesNormal = rootNormal.findAllByType(Line);
    expect(linesNormal.length).toBeGreaterThan(0);
    // When no violations exist, every single foreground bone line must be #FFFFFF
    const redLinesNormal = linesNormal.filter(l => l.props.stroke === '#EF4444');
    expect(redLinesNormal.length).toBe(0);

    const whiteLinesNormal = linesNormal.filter(
      l => l.props.stroke === '#FFFFFF',
    );
    expect(whiteLinesNormal.length).toBeGreaterThan(0);
    // All foreground anatomical lines must be white
    const foregroundLines = linesNormal.filter(
      l => l.props.stroke === '#FFFFFF' || l.props.stroke === '#EF4444',
    );
    expect(foregroundLines.every(l => l.props.stroke === '#FFFFFF')).toBe(true);
    rendererNormal!.unmount();

    // 6b. Render with TRUNK_LEAN violation -> Torso lines turn #EF4444, limbs remain #FFFFFF
    let rendererError: TestRenderer.ReactTestRenderer | undefined;
    act(() => {
      rendererError = TestRenderer.create(
        <LiveSkeletonOverlay
          frame={mockFrame}
          containerWidth={390}
          containerHeight={844}
          activeViolations={[
            {
              code: 'TRUNK_LEAN',
              title_en: 'Trunk leaned right',
              title_ur: 'دھڑ دائیں طرف جھک گیا',
              cue_en: 'Keep upright.',
              cue_ur: 'سیدھے رہیں۔',
              severity: 'Mild',
              set_no: 1,
              rep_no: 1,
              timestamp_ms: Date.now(),
              measured_angle_deg: 17,
              target_angle_deg: 0,
            },
          ]}
        />,
      );
    });

    const rootError = rendererError!.root;
    const linesError = rootError.findAllByType(Line);
    const redLinesError = linesError.filter(l => l.props.stroke === '#EF4444');
    const whiteLinesError = linesError.filter(l => l.props.stroke === '#FFFFFF');

    // Affected torso lines must be red
    expect(redLinesError.length).toBeGreaterThan(0);
    // Unaffected limb lines must remain white
    expect(whiteLinesError.length).toBeGreaterThan(0);

    // Joint circles: torso joints must be red (#EF4444), limbs white (#FFFFFF)
    const circlesError = rootError.findAllByType(Circle);
    const redCircles = circlesError.filter(c => c.props.fill === '#EF4444');
    const whiteCircles = circlesError.filter(c => c.props.fill === '#FFFFFF');

    expect(redCircles.length).toBeGreaterThan(0);
    expect(whiteCircles.length).toBeGreaterThan(0);
    rendererError!.unmount();
  });
});
