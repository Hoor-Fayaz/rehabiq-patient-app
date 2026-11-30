import { ExerciseSessionRecord, ExerciseWithAssignment } from '../types';

export type RootStackParamList = {
  Login: undefined;
  MainTabs: undefined;
  ExerciseLibrary: undefined;
  CameraSetup: {
    exercise: ExerciseWithAssignment;
  };
  LiveTracking: {
    exercise: ExerciseWithAssignment;
    lockedPersonId?: string | null;
  };
  SessionSummary: {
    session: ExerciseSessionRecord;
    exercise: ExerciseWithAssignment;
    recordedVideoUri?: string | null;
  };
  RehabIQCoach: {
    initialPrompt?: string;
  } | undefined;
  PatientProfile: undefined;
};
