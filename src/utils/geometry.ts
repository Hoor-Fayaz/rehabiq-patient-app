import { DetectedPersonCandidate, Joint17Name, Joint17Point } from '../types';

/**
 * Computes the interior angle ABC (in degrees, [0, 180]) at vertex B formed by points A-B-C.
 */
export function calculateJointAngleDeg(
  pointA: Pick<Joint17Point, 'x' | 'y'>,
  vertexB: Pick<Joint17Point, 'x' | 'y'>,
  pointC: Pick<Joint17Point, 'x' | 'y'>,
): number {
  const baX = pointA.x - vertexB.x;
  const baY = pointA.y - vertexB.y;
  const bcX = pointC.x - vertexB.x;
  const bcY = pointC.y - vertexB.y;

  const magBA = Math.hypot(baX, baY);
  const magBC = Math.hypot(bcX, bcY);

  if (magBA < 1e-6 || magBC < 1e-6) {
    return 0;
  }

  const cosTheta = Math.max(-1, Math.min(1, (baX * bcX + baY * bcY) / (magBA * magBC)));
  return Math.round((Math.acos(cosTheta) * 180) / Math.PI);
}

/**
 * Computes lateral tilt angle (in degrees) of a segment (e.g., shoulder line or hip line) relative to horizontal.
 */
export function calculateHorizontalTiltDeg(
  leftPoint: Pick<Joint17Point, 'x' | 'y'>,
  rightPoint: Pick<Joint17Point, 'x' | 'y'>,
): number {
  const dx = Math.abs(rightPoint.x - leftPoint.x);
  const dy = Math.abs(rightPoint.y - leftPoint.y);
  if (dx < 1e-6 && dy < 1e-6) {
    return 0;
  }
  return Math.round((Math.atan2(dy, dx) * 180) / Math.PI);
}

/**
 * Computes trunk lateral lean angle (in degrees) relative to vertical axis from mid-hip to mid-shoulder.
 */
export function calculateTrunkLeanDeg(
  joints: Record<Joint17Name, Joint17Point>,
): { angleDeg: number; direction: 'left' | 'right' | 'neutral' } {
  const lShoulder = joints.left_shoulder;
  const rShoulder = joints.right_shoulder;
  const lHip = joints.left_hip;
  const rHip = joints.right_hip;

  if (lShoulder.isMissing || rShoulder.isMissing || lHip.isMissing || rHip.isMissing) {
    return { angleDeg: 0, direction: 'neutral' };
  }

  const midShoulderX = (lShoulder.x + rShoulder.x) / 2;
  const midShoulderY = (lShoulder.y + rShoulder.y) / 2;
  const midHipX = (lHip.x + rHip.x) / 2;
  const midHipY = (lHip.y + rHip.y) / 2;

  const dx = midShoulderX - midHipX;
  const dy = Math.abs(midHipY - midShoulderY);
  if (dy < 1e-6) {
    return { angleDeg: 0, direction: 'neutral' };
  }

  const angleDeg = Math.round((Math.atan2(Math.abs(dx), dy) * 180) / Math.PI);
  const direction = Math.abs(dx) < 0.02 ? 'neutral' : dx < 0 ? 'left' : 'right';
  return { angleDeg, direction };
}

/**
 * Selects the person candidate tapped by the user on the live camera preview (Section 10.2).
 * Coordinates tapX, tapY are normalized [0, 1].
 */
export function findTappedPersonCandidate(
  candidates: DetectedPersonCandidate[],
  tapX: number,
  tapY: number,
): DetectedPersonCandidate | null {
  if (candidates.length === 0) {
    return null;
  }

  // First check direct bounding-box containment
  const containing = candidates.filter(
    c =>
      tapX >= c.boundingBox.minX - 0.04 &&
      tapX <= c.boundingBox.maxX + 0.04 &&
      tapY >= c.boundingBox.minY - 0.04 &&
      tapY <= c.boundingBox.maxY + 0.04,
  );

  const pool = containing.length > 0 ? containing : candidates;

  // Return closest by Euclidean distance to person center
  let best = pool[0];
  let bestDist = Math.hypot(tapX - best.centerX, tapY - best.centerY);

  for (let i = 1; i < pool.length; i++) {
    const d = Math.hypot(tapX - pool[i].centerX, tapY - pool[i].centerY);
    if (d < bestDist) {
      bestDist = d;
      best = pool[i];
    }
  }

  return bestDist <= 0.35 ? best : null;
}
