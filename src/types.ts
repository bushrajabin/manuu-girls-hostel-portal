export type HostelBlock = 'Qurratul Ain' | 'Gulzar' | 'Block C' | 'Block D';
export type UserHostelBlock = HostelBlock | 'Administration';
export type UserRole = 'student' | 'warden';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  rollNumber: string;
  hostelBlock: UserHostelBlock;
  floor: string;
  roomNumber: string;
  phone: string;
  department: string;
  role: UserRole;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StudentDirectoryEntry {
  rollNumber: string;
  fullName: string;
  hostelBlock: HostelBlock;
  floor: string;
  roomNumber: string;
  phone: string;
  department: string;
  status: 'active' | 'on-leave' | 'alumni';
  linkedUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AttendanceStatus = 'present' | 'leave' | 'absent' | 'late';

export interface AttendanceRecord {
  recordId: string;
  date: string;
  rollNumber: string;
  studentName: string;
  hostelBlock: HostelBlock;
  floor: string;
  roomNumber: string;
  studentUid: string;
  status: AttendanceStatus;
  markedBy: 'student-self' | 'warden';
  geoVerified: boolean;
  verifiedDistanceMeters: number;
  geofenceToken: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type ComplaintCategory =
  | 'Bathroom / Washroom'
  | 'Plumbing / Water / Tap'
  | 'Fan not working'
  | 'WiFi / Internet'
  | 'Cleanliness / Housekeeping'
  | 'Electrical'
  | 'Security'
  | 'Medical'
  | 'Mess/Water'
  | 'Other';

export type ComplaintPriority = 'Normal' | 'Urgent' | 'Emergency';
export type ComplaintStatus = 'open' | 'in-progress' | 'resolved';

export interface Complaint {
  complaintId: string;
  studentUid: string;
  studentName: string;
  rollNumber: string;
  phone: string;
  hostelBlock: HostelBlock;
  floor: string;
  roomNumber: string;
  category: ComplaintCategory;
  priority: ComplaintPriority;
  title: string;
  description: string;
  status: ComplaintStatus;
  wardenNote: string;
  geoVerified: boolean;
  verifiedLat: number;
  verifiedLng: number;
  verifiedDistanceMeters: number;
  verificationMethod: 'gps-geofence' | 'gate-pin';
  geofenceToken: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type SuggestionTopic =
  | 'Hostel Facilities'
  | 'Mess & Dining'
  | 'WiFi & Study'
  | 'Security & Rules'
  | 'Other';

export type SuggestionStatus = 'new' | 'reviewed' | 'implemented';

export interface Suggestion {
  suggestionId: string;
  studentUid: string;
  studentName: string;
  rollNumber: string;
  hostelBlock: HostelBlock;
  roomNumber: string;
  topic: SuggestionTopic;
  message: string;
  status: SuggestionStatus;
  wardenReply: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type MealType = 'Breakfast' | 'Lunch' | 'Evening Tea' | 'Dinner';

export interface FoodFeedback {
  feedbackId: string;
  date: string;
  mealType: MealType;
  hostelBlock: HostelBlock;
  studentUid: string;
  studentName: string;
  rollNumber: string;
  rating: number;
  hygieneRating: number;
  comment: string;
  geoVerified: boolean;
  createdAt?: unknown;
}

export interface MessStats {
  date: string;
  totalReviews: number;
  sumRating: number;
  sumHygiene: number;
  updatedAt?: unknown;
}

export interface MessMenuDay {
  dayKey: 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday' | 'Sunday';
  breakfast: string;
  lunch: string;
  eveningTea: string;
  dinner: string;
  updatedByUid: string;
  updatedAt?: unknown;
}

export interface HostelNotice {
  noticeId: string;
  title: string;
  body: string;
  category: 'General' | 'Mess' | 'Curfew' | 'Urgent';
  authorUid: string;
  authorName: string;
  createdAt?: unknown;
}

export interface HostelConfig {
  hostelName: string;
  campusAddress: string;
  centerLat: number;
  centerLng: number;
  radiusMeters: number;
  maxAccuracyMeters: number;
  strictGeofenceOnly: boolean;
  updatedByUid: string;
  updatedAt?: unknown;
}

export interface GeofenceVerificationResult {
  verified: boolean;
  insideHostel?: boolean;
  distanceMeters?: number;
  radiusMeters?: number;
  accuracyMeters?: number;
  maxAccuracyMeters?: number;
  verifiedLat?: number;
  verifiedLng?: number;
  verificationMethod?: 'gps-geofence' | 'gate-pin';
  geofenceToken?: string;
  verifiedAt?: string;
  expiresAt?: string;
  error?: string;
}
