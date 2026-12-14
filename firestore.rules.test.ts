/**
 * Payload-First Security Rule Invariant Verification ("Dirty Dozen" Payloads)
 * Evaluates all 12 adversarial payloads against the MANUU Girls Hostel Firestore schema & rule invariants.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  collection: string;
  payload: Record<string, unknown>;
  expectedOutcome: 'PERMISSION_DENIED';
  enforcedByRule: string;
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated complaint creation',
    collection: 'complaints/CMP_1',
    payload: { title: 'Broken fan', geoVerified: true },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'isSignedIn() checks request.auth != null',
  },
  {
    id: 2,
    name: 'Unverified email admin spoofing',
    collection: 'notices/NTC_1',
    payload: { email: 'bushrabintjabin@gmail.com', email_verified: false },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'isSignedIn() and isAdmin() enforce request.auth.token.email_verified == true',
  },
  {
    id: 3,
    name: 'Self-promotion to warden during user creation',
    collection: 'users/student_uid_1',
    payload: { uid: 'student_uid_1', role: 'warden' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: "users create requires incoming().role == 'student' || isAdmin()",
  },
  {
    id: 4,
    name: 'Role escalation via user profile update',
    collection: 'users/student_uid_1',
    payload: { role: 'warden' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'users update enforces incoming().role == existing().role for non-admins',
  },
  {
    id: 5,
    name: 'Out-of-hostel complaint bypass (geoVerified=false or distance > 1000m)',
    collection: 'complaints/CMP_OUTSIDE',
    payload: { geoVerified: false, verifiedDistanceMeters: 2500 },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'isValidComplaint requires data.geoVerified == true && verifiedDistanceMeters <= 1000',
  },
  {
    id: 6,
    name: 'Complaint without server-signed geofenceToken',
    collection: 'complaints/CMP_NOTOKEN',
    payload: { geoVerified: true, geofenceToken: '' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'isValidComplaint requires geofenceToken.size() >= 32',
  },
  {
    id: 7,
    name: 'Shadow ghost field injection on complaint',
    collection: 'complaints/CMP_GHOST',
    payload: { title: 'Tap leak', isUrgentOverride: true },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'isValidComplaint enforces strict keys().hasAll() && keys().hasOnly()',
  },
  {
    id: 8,
    name: 'Identity spoofing (creating complaint under another studentUid)',
    collection: 'complaints/CMP_SPOOF',
    payload: { studentUid: 'victim_uid_999' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'complaints create enforces incoming().studentUid == request.auth.uid',
  },
  {
    id: 9,
    name: 'Student attempting self-attendance creation (Warden-only roll call)',
    collection: 'attendance/2026-12-14_24MANUU001',
    payload: { markedBy: 'student-self', status: 'present' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: "attendance create requires isAdmin() and incoming().markedBy == 'warden'",
  },
  {
    id: 10,
    name: 'Path poisoning with invalid document ID characters',
    collection: 'complaints/bad..id..300chars',
    payload: { complaintId: 'bad..id' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: "isValidId() restricts IDs to ^[a-zA-Z0-9_\\-]+$ with size <= 128",
  },
  {
    id: 11,
    name: 'Non-owner scraping complaints list without owner filter',
    collection: 'complaints',
    payload: { query: 'unfiltered list' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'complaints allow list checks resource.data.studentUid == request.auth.uid || isAdmin()',
  },
  {
    id: 12,
    name: 'Student resolving their own complaint or editing wardenNote',
    collection: 'complaints/CMP_1',
    payload: { status: 'resolved', wardenNote: 'Approved by self' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: "complaints update locks status == 'open' and wardenNote == existing().wardenNote for students",
  },
];
