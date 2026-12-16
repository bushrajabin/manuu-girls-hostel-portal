import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  documentId,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import {
  BarChart3,
  CalendarRange,
  CheckSquare,
  Download,
  Lightbulb,
  LocateFixed,
  Pencil,
  Plus,
  Search,
  Smartphone,
  Trash2,
  Upload,
  Users,
  Utensils,
  Wrench,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  AttendanceRecord,
  AttendanceStatus,
  Complaint,
  ComplaintCategory,
  ComplaintStatus,
  FoodFeedback,
  HostelBlock,
  HostelConfig,
  StudentDirectoryEntry,
  Suggestion,
  SuggestionStatus,
  UserProfile,
} from '../types';
import { getDeviceCoordinates } from '../utils/geofence';

interface Props {
  profile: UserProfile;
  hostelConfig: HostelConfig;
  onRefreshGlobal: () => void;
}

type AdminTab =
  | 'complaints'
  | 'floor-report'
  | 'food-feedback'
  | 'suggestions'
  | 'attendance'
  | 'attendance-report'
  | 'students';

const BLOCKS: HostelBlock[] = ['Qurratul Ain', 'Gulzar', 'Block C', 'Block D'];
const FLOORS = ['Ground', 'Floor 1', 'Floor 2', 'Floor 3', 'Floor 4'];

const COMPLAINT_CATEGORIES: ComplaintCategory[] = [
  'Bathroom / Washroom',
  'Plumbing / Water / Tap',
  'Fan not working',
  'WiFi / Internet',
  'Cleanliness / Housekeeping',
  'Electrical',
  'Security',
  'Medical',
  'Mess/Water',
  'Other',
];

function toJsDate(ts: unknown): Date | null {
  if (!ts) return null;
  if (ts instanceof Date) return Number.isNaN(ts.getTime()) ? null : ts;
  if (typeof ts === 'string' || typeof ts === 'number') {
    const parsed = new Date(ts);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  if (typeof ts === 'object' && ts !== null) {
    const obj = ts as { toDate?: () => Date; seconds?: number };
    if (typeof obj.toDate === 'function') {
      try {
        return obj.toDate();
      } catch {
        // Fallback below
      }
    }
    if (typeof obj.seconds === 'number') {
      return new Date(obj.seconds * 1000);
    }
  }
  return null;
}

function formatComplaintDate(ts: unknown): string {
  const d = toJsDate(ts);
  if (!d) return 'Just now';
  return d.toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

function downloadCsv(filename: string, lines: string[]) {
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function sanitizeStudentId(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '-')
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 32);
}

function generateStudentId(name: string, room: string, salt?: number): string {
  const initials = name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4) || 'STU';
  const roomPart =
    room
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 6) || '000';
  const suffix =
    typeof salt === 'number'
      ? String(salt).padStart(3, '0').slice(-3)
      : Math.floor(100 + Math.random() * 900).toString();
  return `MANUU-${roomPart}-${initials}-${suffix}`.slice(0, 32);
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export const WardenDashboard: React.FC<Props> = ({
  profile,
  hostelConfig,
  onRefreshGlobal,
}) => {
  const [subTab, setSubTab] = useState<AdminTab>('complaints');

  // --- Complaints Filter & Drafts ---
  const [allComplaints, setAllComplaints] = useState<Complaint[]>([]);
  const [loadingCmp, setLoadingCmp] = useState(false);
  const [filterMonth, setFilterMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [filterFloor, setFilterFloor] = useState<string>('all');
  const [filterRoom, setFilterRoom] = useState<string>('');
  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<'all' | ComplaintStatus>('all');
  const [filterSearch, setFilterSearch] = useState<string>('');
  const [appliedFilters, setAppliedFilters] = useState({
    month: new Date().toISOString().slice(0, 7),
    floor: 'all',
    room: '',
    category: 'all',
    status: 'all' as 'all' | ComplaintStatus,
    search: '',
  });
  const [statusDrafts, setStatusDrafts] = useState<Record<string, ComplaintStatus>>({});
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [savingRowId, setSavingRowId] = useState<string | null>(null);
  const [cmpSavedBanner, setCmpSavedBanner] = useState<string | null>(null);

  // --- Food Feedback ---
  const [allFoodFeedback, setAllFoodFeedback] = useState<FoodFeedback[]>([]);

  // --- Suggestions ---
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [sugStatusDrafts, setSugStatusDrafts] = useState<Record<string, SuggestionStatus>>({});
  const [sugReplyDrafts, setSugReplyDrafts] = useState<Record<string, string>>({});

  // --- Attendance & Monthly Report ---
  const [attDate, setAttDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [attRecords, setAttRecords] = useState<AttendanceRecord[]>([]);
  const [attTotalToday, setAttTotalToday] = useState<number>(0);
  const [loadingAtt, setLoadingAtt] = useState(false);

  const [reportMonth, setReportMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [reportRecords, setReportRecords] = useState<AttendanceRecord[]>([]);
  const [loadingReport, setLoadingReport] = useState(false);

  // --- Students Roster (3,000+ Paginated) & Admin Settings ---
  const [totalStudentsCount, setTotalStudentsCount] = useState<number>(0);
  const [students, setStudents] = useState<StudentDirectoryEntry[]>([]);
  const [lastStudentDoc, setLastStudentDoc] = useState<QueryDocumentSnapshot | null>(null);
  const [hasMoreStudents, setHasMoreStudents] = useState(false);
  const [blockFilter, setBlockFilter] = useState<'all' | HostelBlock>('all');
  const [rollSearch, setRollSearch] = useState('');
  const [loadingRoster, setLoadingRoster] = useState(false);

  const [newRoll, setNewRoll] = useState('');
  const [newName, setNewName] = useState('');
  const [newBlock, setNewBlock] = useState<HostelBlock>('Qurratul Ain');
  const [newFloor, setNewFloor] = useState('Floor 1');
  const [newRoom, setNewRoom] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newDept, setNewDept] = useState('');

  const [csvInput, setCsvInput] = useState('');
  const [importingCsv, setImportingCsv] = useState(false);
  const [rosterMessage, setRosterMessage] = useState<string | null>(null);

  const [cfgName, setCfgName] = useState(hostelConfig.hostelName);
  const [cfgAddress, setCfgAddress] = useState(hostelConfig.campusAddress);
  const [cfgLat, setCfgLat] = useState(String(hostelConfig.centerLat));
  const [cfgLng, setCfgLng] = useState(String(hostelConfig.centerLng));
  const [cfgRadius, setCfgRadius] = useState(String(hostelConfig.radiusMeters));
  const [cfgAccuracy, setCfgAccuracy] = useState(String(hostelConfig.maxAccuracyMeters));
  const [cfgMessage, setCfgMessage] = useState<string | null>(null);
  const [registeredUsers, setRegisteredUsers] = useState<UserProfile[]>([]);
  const [accessMessage, setAccessMessage] = useState<string | null>(null);

  useEffect(() => {
    setCfgName(hostelConfig.hostelName);
    setCfgAddress(hostelConfig.campusAddress);
    setCfgLat(String(hostelConfig.centerLat));
    setCfgLng(String(hostelConfig.centerLng));
    setCfgRadius(String(hostelConfig.radiusMeters));
    setCfgAccuracy(String(hostelConfig.maxAccuracyMeters));
  }, [hostelConfig]);

  const loadAllComplaints = useCallback(async () => {
    setLoadingCmp(true);
    try {
      const q = query(collection(db, 'complaints'), orderBy('createdAt', 'desc'), limit(200));
      const snap = await getDocs(q);
      const list = snap.docs.map((d) => d.data() as Complaint);
      setAllComplaints(list);
      const sDrafts: Record<string, ComplaintStatus> = {};
      const nDrafts: Record<string, string> = {};
      list.forEach((c) => {
        sDrafts[c.complaintId] = c.status;
        nDrafts[c.complaintId] = c.wardenNote || '';
      });
      setStatusDrafts(sDrafts);
      setNoteDrafts(nDrafts);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'complaints');
    } finally {
      setLoadingCmp(false);
    }
  }, []);

  const loadFoodFeedback = useCallback(async () => {
    try {
      const q = query(collection(db, 'food_feedback'), orderBy('createdAt', 'desc'), limit(100));
      const snap = await getDocs(q);
      setAllFoodFeedback(snap.docs.map((d) => d.data() as FoodFeedback));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'food_feedback');
    }
  }, []);

  const loadSuggestions = useCallback(async () => {
    try {
      const q = query(collection(db, 'suggestions'), orderBy('createdAt', 'desc'), limit(100));
      const snap = await getDocs(q);
      const list = snap.docs.map((d) => d.data() as Suggestion);
      setSuggestions(list);
      const st: Record<string, SuggestionStatus> = {};
      const rp: Record<string, string> = {};
      list.forEach((s) => {
        st[s.suggestionId] = s.status;
        rp[s.suggestionId] = s.wardenReply || '';
      });
      setSugStatusDrafts(st);
      setSugReplyDrafts(rp);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'suggestions');
    }
  }, []);

  const loadAttendance = useCallback(async () => {
    setLoadingAtt(true);
    try {
      const qCount = query(collection(db, 'attendance'), where('date', '==', attDate));
      const countSnap = await getCountFromServer(qCount);
      setAttTotalToday(countSnap.data().count);

      const qList = query(
        collection(db, 'attendance'),
        where('date', '==', attDate),
        limit(150)
      );
      const snap = await getDocs(qList);
      setAttRecords(snap.docs.map((d) => d.data() as AttendanceRecord));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'attendance');
    } finally {
      setLoadingAtt(false);
    }
  }, [attDate]);

  const loadAttendanceReport = useCallback(async () => {
    setLoadingReport(true);
    try {
      const start = `${reportMonth}-01`;
      const end = `${reportMonth}-31`;
      const qList = query(
        collection(db, 'attendance'),
        where('date', '>=', start),
        where('date', '<=', end),
        limit(500)
      );
      const snap = await getDocs(qList);
      setReportRecords(snap.docs.map((d) => d.data() as AttendanceRecord));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'attendance');
    } finally {
      setLoadingReport(false);
    }
  }, [reportMonth]);

  const loadRosterPage = useCallback(
    async (reset: boolean) => {
      setLoadingRoster(true);
      try {
        const countSnap = await getCountFromServer(collection(db, 'students'));
        setTotalStudentsCount(countSnap.data().count);

        const constraints = [];
        if (blockFilter !== 'all') {
          constraints.push(where('hostelBlock', '==', blockFilter));
        }
        constraints.push(orderBy(documentId()));
        if (!reset && lastStudentDoc) {
          constraints.push(startAfter(lastStudentDoc));
        }
        constraints.push(limit(50));

        const q = query(collection(db, 'students'), ...constraints);
        const snap = await getDocs(q);
        const items = snap.docs.map((d) => d.data() as StudentDirectoryEntry);

        setStudents((prev) => (reset ? items : [...prev, ...items]));
        setLastStudentDoc(snap.docs[snap.docs.length - 1] || null);
        setHasMoreStudents(snap.docs.length === 50);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'students');
      } finally {
        setLoadingRoster(false);
      }
    },
    [blockFilter, lastStudentDoc]
  );

  const loadRegisteredUsers = useCallback(async () => {
    try {
      const snap = await getDocs(query(collection(db, 'users'), limit(40)));
      setRegisteredUsers(snap.docs.map((d) => d.data() as UserProfile));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'users');
    }
  }, []);

  useEffect(() => {
    if (subTab === 'complaints' || subTab === 'floor-report') loadAllComplaints();
    if (subTab === 'food-feedback') loadFoodFeedback();
    if (subTab === 'suggestions') loadSuggestions();
    if (subTab === 'attendance') {
      loadAttendance();
      loadRosterPage(true);
    }
    if (subTab === 'attendance-report') loadAttendanceReport();
    if (subTab === 'students') {
      loadRosterPage(true);
      loadRegisteredUsers();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subTab, blockFilter, attDate, reportMonth]);

  // --- Filtered Complaints & Category Counts ---
  const filteredComplaints = useMemo(() => {
    return allComplaints.filter((c) => {
      if (appliedFilters.month) {
        const dt = toJsDate(c.createdAt);
        if (dt) {
          const ym = dt.toISOString().slice(0, 7);
          if (ym !== appliedFilters.month) return false;
        }
      }
      if (appliedFilters.floor !== 'all' && (c.floor || '') !== appliedFilters.floor) {
        return false;
      }
      if (
        appliedFilters.room &&
        !c.roomNumber.toLowerCase().includes(appliedFilters.room.toLowerCase())
      ) {
        return false;
      }
      if (appliedFilters.category !== 'all' && c.category !== appliedFilters.category) {
        return false;
      }
      if (appliedFilters.status !== 'all' && c.status !== appliedFilters.status) {
        return false;
      }
      if (appliedFilters.search) {
        const needle = appliedFilters.search.toLowerCase();
        const hay = `${c.studentName} ${c.rollNumber} ${c.title} ${c.description}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [allComplaints, appliedFilters]);

  const complaintStats = useMemo(() => {
    const pending = filteredComplaints.filter((c) => c.status === 'open').length;
    const inProgress = filteredComplaints.filter((c) => c.status === 'in-progress').length;
    const solved = filteredComplaints.filter((c) => c.status === 'resolved').length;
    const categoryCounts: Record<string, number> = {};
    filteredComplaints.forEach((c) => {
      categoryCounts[c.category] = (categoryCounts[c.category] || 0) + 1;
    });
    return {
      total: filteredComplaints.length,
      pending,
      inProgress,
      solved,
      categoryEntries: Object.entries(categoryCounts).sort((a, b) => b[1] - a[1]),
    };
  }, [filteredComplaints]);

  const floorReportRows = useMemo(() => {
    const map = new Map<
      string,
      { floor: string; total: number; pending: number; inProgress: number; solved: number; categories: Record<string, number> }
    >();
    allComplaints.forEach((c) => {
      const key = c.floor || 'Unassigned';
      const cur = map.get(key) || {
        floor: key,
        total: 0,
        pending: 0,
        inProgress: 0,
        solved: 0,
        categories: {},
      };
      cur.total += 1;
      if (c.status === 'open') cur.pending += 1;
      else if (c.status === 'in-progress') cur.inProgress += 1;
      else cur.solved += 1;
      cur.categories[c.category] = (cur.categories[c.category] || 0) + 1;
      map.set(key, cur);
    });
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [allComplaints]);

  const monthlyAttendanceSummary = useMemo(() => {
    const map = new Map<
      string,
      {
        rollNumber: string;
        studentName: string;
        roomNumber: string;
        floor: string;
        present: number;
        late: number;
        leave: number;
        absent: number;
        total: number;
      }
    >();
    reportRecords.forEach((r) => {
      const cur = map.get(r.rollNumber) || {
        rollNumber: r.rollNumber,
        studentName: r.studentName,
        roomNumber: r.roomNumber,
        floor: r.floor || r.hostelBlock,
        present: 0,
        late: 0,
        leave: 0,
        absent: 0,
        total: 0,
      };
      cur.total += 1;
      if (r.status === 'present') cur.present += 1;
      else if (r.status === 'late') cur.late += 1;
      else if (r.status === 'leave') cur.leave += 1;
      else cur.absent += 1;
      map.set(r.rollNumber, cur);
    });
    return Array.from(map.values()).sort((a, b) => a.rollNumber.localeCompare(b.rollNumber));
  }, [reportRecords]);

  // --- Handlers ---
  const handleSaveComplaintRow = async (c: Complaint) => {
    setSavingRowId(c.complaintId);
    setCmpSavedBanner(null);
    const nextStatus = statusDrafts[c.complaintId] || c.status;
    const nextNote = (noteDrafts[c.complaintId] || '').trim().slice(0, 600);
    try {
      await updateDoc(doc(db, 'complaints', c.complaintId), {
        status: nextStatus,
        wardenNote: nextNote,
        updatedAt: serverTimestamp(),
      });
      setCmpSavedBanner(`Saved update for ${c.studentName} (Room ${c.roomNumber}).`);
      await loadAllComplaints();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `complaints/${c.complaintId}`);
    } finally {
      setSavingRowId(null);
    }
  };

  const handleExportComplaintsCsv = () => {
    const header = 'Index,Date,Student,Roll,Phone,Block,Floor,Room,Category,Status,DistanceMeters,Remarks';
    const rows = filteredComplaints.map((c, idx) => {
      const num = filteredComplaints.length - idx;
      return `${num},"${formatComplaintDate(c.createdAt)}","${c.studentName.replace(/"/g, '""')}",${c.rollNumber},${c.phone || ''},${c.hostelBlock},"${c.floor || ''}",${c.roomNumber},"${c.category}",${c.status},${c.verifiedDistanceMeters},"${(c.wardenNote || '').replace(/"/g, '""')}"`;
    });
    downloadCsv(`manuu-complaints-${appliedFilters.month || 'all'}.csv`, [header, ...rows]);
  };

  const handleSaveSuggestionRow = async (s: Suggestion) => {
    try {
      await updateDoc(doc(db, 'suggestions', s.suggestionId), {
        status: sugStatusDrafts[s.suggestionId] || s.status,
        wardenReply: (sugReplyDrafts[s.suggestionId] || '').trim().slice(0, 600),
        updatedAt: serverTimestamp(),
      });
      loadSuggestions();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `suggestions/${s.suggestionId}`);
    }
  };

  const handleWardenMarkAttendance = async (
    student: StudentDirectoryEntry,
    status: AttendanceStatus
  ) => {
    const recordId = `${attDate}_${student.rollNumber}`;
    try {
      await setDoc(doc(db, 'attendance', recordId), {
        recordId,
        date: attDate,
        rollNumber: student.rollNumber,
        studentName: student.fullName,
        hostelBlock: student.hostelBlock,
        floor: student.floor || 'Floor 1',
        roomNumber: student.roomNumber,
        studentUid: student.linkedUid || profile.uid,
        status,
        markedBy: 'warden',
        geoVerified: true,
        verifiedDistanceMeters: 0,
        geofenceToken: 'warden-rollcall-verified',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      loadAttendance();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `attendance/${recordId}`);
    }
  };

  const handleExactRollSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = rollSearch.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!clean) {
      loadRosterPage(true);
      return;
    }
    setLoadingRoster(true);
    try {
      const snap = await getDoc(doc(db, 'students', clean));
      setStudents(snap.exists() ? [snap.data() as StudentDirectoryEntry] : []);
      setHasMoreStudents(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `students/${clean}`);
    } finally {
      setLoadingRoster(false);
    }
  };

  const handleAddStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setRosterMessage(null);
    if (!newName.trim() || !newRoom.trim()) {
      setRosterMessage('Full name and room number are required.');
      return;
    }

    const sanitized = sanitizeStudentId(newRoll);
    const cleanRoll =
      sanitized.length >= 2 ? sanitized : generateStudentId(newName, newRoom);

    try {
      const studentRef = doc(db, 'students', cleanRoll);
      const existingSnap = await getDoc(studentRef);

      if (existingSnap.exists()) {
        await updateDoc(studentRef, {
          fullName: newName.trim().slice(0, 100),
          hostelBlock: newBlock,
          floor: newFloor.trim().slice(0, 24) || 'Floor 1',
          roomNumber: newRoom.trim().slice(0, 24),
          phone: newPhone.trim().slice(0, 20),
          department: newDept.trim().slice(0, 80),
          status: 'active',
          updatedAt: serverTimestamp(),
        });
        setRosterMessage(
          `Updated ${cleanRoll} (${newName.trim()}) in ${newBlock} · Room ${newRoom}.`
        );
      } else {
        await setDoc(studentRef, {
          rollNumber: cleanRoll,
          fullName: newName.trim().slice(0, 100),
          hostelBlock: newBlock,
          floor: newFloor.trim().slice(0, 24) || 'Floor 1',
          roomNumber: newRoom.trim().slice(0, 24),
          phone: newPhone.trim().slice(0, 20),
          department: newDept.trim().slice(0, 80),
          status: 'active',
          linkedUid: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setRosterMessage(
          `Added ID ${cleanRoll} (${newName.trim()}) to ${newBlock} · Room ${newRoom}.`
        );
      }

      setNewRoll('');
      setNewName('');
      setNewRoom('');
      setNewPhone('');
      setNewDept('');
      loadRosterPage(true);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `students/${cleanRoll}`);
    }
  };

  const handleEditStudent = (s: StudentDirectoryEntry) => {
    setNewRoll(s.rollNumber);
    setNewName(s.fullName);
    setNewBlock(s.hostelBlock);
    setNewFloor(s.floor || 'Floor 1');
    setNewRoom(s.roomNumber);
    setNewPhone(s.phone || '');
    setNewDept(s.department || '');
    setRosterMessage(`Editing ID ${s.rollNumber} — update details above and click Save.`);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleDeleteStudent = async (rollNumber: string) => {
    setRosterMessage(null);
    try {
      await deleteDoc(doc(db, 'students', rollNumber));
      setRosterMessage(`Removed ID ${rollNumber} from roster.`);
      loadRosterPage(true);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `students/${rollNumber}`);
    }
  };

  const handleBulkCsvImport = async () => {
    setRosterMessage(null);
    const lines = csvInput
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => {
        if (!l) return false;
        const lower = l.toLowerCase();
        return !(
          lower.startsWith('rollnumber') ||
          lower.startsWith('roll_number') ||
          lower.startsWith('roll no') ||
          lower.startsWith('id,') ||
          lower.startsWith('fullname,')
        );
      });

    if (lines.length === 0) {
      setRosterMessage(
        'Paste CSV lines: rollNumber,fullName,hostelBlock,floor,roomNumber,phone,department (or leave rollNumber blank for auto-ID)'
      );
      return;
    }

    setImportingCsv(true);
    let createdCount = 0;
    let updatedCount = 0;

    try {
      interface ParsedRow {
        cleanRoll: string;
        fullName: string;
        hostelBlock: HostelBlock;
        floor: string;
        roomNumber: string;
        phone: string;
        department: string;
      }

      const parsedRows: ParsedRow[] = [];
      lines.forEach((line, idx) => {
        const cols = parseCsvLine(line);
        let rawRoll = '';
        let rawName = '';
        let rawBlock = '';
        let rawFloor = '';
        let rawRoom = '';
        let rawPhone = '';
        let rawDept = '';

        // Support both 7-col (with ID) and 6-col (Name first, auto-ID)
        const secondLooksLikeBlock = BLOCKS.includes((cols[1] || '') as HostelBlock);
        if (cols.length >= 6 && secondLooksLikeBlock) {
          [rawName, rawBlock, rawFloor, rawRoom, rawPhone, rawDept] = cols;
        } else {
          [rawRoll, rawName, rawBlock, rawFloor, rawRoom, rawPhone, rawDept] = cols;
        }

        if (!rawName && rawRoll) {
          rawName = rawRoll;
          rawRoll = '';
        }
        if (!rawName) return;

        const sanitized = sanitizeStudentId(rawRoll);
        const cleanRoll =
          sanitized.length >= 2
            ? sanitized
            : generateStudentId(rawName, rawRoom || 'TBD', idx + 1);
        const validBlock: HostelBlock = BLOCKS.includes(rawBlock as HostelBlock)
          ? (rawBlock as HostelBlock)
          : 'Qurratul Ain';

        parsedRows.push({
          cleanRoll,
          fullName: rawName.slice(0, 100),
          hostelBlock: validBlock,
          floor: (rawFloor || 'Floor 1').slice(0, 24),
          roomNumber: (rawRoom || 'TBD').slice(0, 24),
          phone: (rawPhone || '').slice(0, 20),
          department: (rawDept || '').slice(0, 80),
        });
      });

      const chunkSize = 200;
      for (let i = 0; i < parsedRows.length; i += chunkSize) {
        const chunk = parsedRows.slice(i, i + chunkSize);
        const existingFlags = await Promise.all(
          chunk.map((row) => getDoc(doc(db, 'students', row.cleanRoll)).then((s) => s.exists()))
        );

        const batch = writeBatch(db);
        chunk.forEach((row, idx) => {
          const ref = doc(db, 'students', row.cleanRoll);
          if (existingFlags[idx]) {
            batch.update(ref, {
              fullName: row.fullName,
              hostelBlock: row.hostelBlock,
              floor: row.floor,
              roomNumber: row.roomNumber,
              phone: row.phone,
              department: row.department,
              status: 'active',
              updatedAt: serverTimestamp(),
            });
            updatedCount++;
          } else {
            batch.set(ref, {
              rollNumber: row.cleanRoll,
              fullName: row.fullName,
              hostelBlock: row.hostelBlock,
              floor: row.floor,
              roomNumber: row.roomNumber,
              phone: row.phone,
              department: row.department,
              status: 'active',
              linkedUid: '',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            createdCount++;
          }
        });
        await batch.commit();
      }

      setCsvInput('');
      setRosterMessage(
        `Imported ${createdCount + updatedCount} student records (${createdCount} added, ${updatedCount} updated).`
      );
      loadRosterPage(true);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'students');
    } finally {
      setImportingCsv(false);
    }
  };

  const handleCsvFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setCsvInput(reader.result);
    };
    reader.readAsText(file);
  };

  const savePerimeterDoc = async (
    lat: number,
    lng: number,
    rad: number,
    acc: number,
    successText: string
  ) => {
    try {
      await setDoc(doc(db, 'settings', 'hostelConfig'), {
        hostelName: cfgName.trim() || 'MANUU Girls Hostel',
        campusAddress: cfgAddress.trim() || 'Gachibowli, Hyderabad 500032',
        centerLat: lat,
        centerLng: lng,
        radiusMeters: rad,
        maxAccuracyMeters: acc,
        strictGeofenceOnly: true,
        updatedByUid: profile.uid,
        updatedAt: serverTimestamp(),
      });
      setCfgMessage(successText);
      onRefreshGlobal();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'settings/hostelConfig');
    }
  };

  const handleCalibrateCurrentGps = async (mode: 'test' | 'strict') => {
    setCfgMessage(null);
    try {
      const coords = await getDeviceCoordinates();
      const lat = Number(coords.lat.toFixed(6));
      const lng = Number(coords.lng.toFixed(6));
      const nextRad =
        mode === 'test'
          ? Math.min(5000, Math.max(500, Math.ceil(coords.accuracy + 500)))
          : 350;
      const nextAcc =
        mode === 'test'
          ? Math.min(10000, Math.max(500, Math.ceil(coords.accuracy + 500)))
          : 150;

      setCfgLat(String(lat));
      setCfgLng(String(lng));
      setCfgRadius(String(nextRad));
      setCfgAccuracy(String(nextAcc));

      await savePerimeterDoc(
        lat,
        lng,
        nextRad,
        nextAcc,
        mode === 'test'
          ? `Testing GPS active at your location (${lat}, ${lng}, device accuracy ±${Math.round(
              coords.accuracy
            )}m -> tolerance set to ±${nextAcc}m).`
          : `Production Hostel GPS locked at (${lat}, ${lng}, radius 350m, max accuracy ±150m).`
      );
    } catch (err) {
      setCfgMessage(err instanceof Error ? err.message : 'Unable to capture GPS coordinates.');
    }
  };

  const handleSaveGeofence = async (e: React.FormEvent) => {
    e.preventDefault();
    setCfgMessage(null);
    const lat = Number(cfgLat);
    const lng = Number(cfgLng);
    const rad = Math.min(5000, Math.max(50, Number(cfgRadius) || 350));
    const acc = Math.min(10000, Math.max(20, Number(cfgAccuracy) || 150));

    await savePerimeterDoc(
      lat,
      lng,
      rad,
      acc,
      'Hostel perimeter saved and active across all complaint checks.'
    );
  };

  const tabs: { id: AdminTab; label: string; icon: typeof Wrench }[] = [
    { id: 'complaints', label: 'Complaints', icon: Wrench },
    { id: 'floor-report', label: 'Floor Report', icon: BarChart3 },
    { id: 'food-feedback', label: 'Food Feedback', icon: Utensils },
    { id: 'suggestions', label: 'Suggestions', icon: Lightbulb },
    { id: 'attendance', label: 'Attendance', icon: CheckSquare },
    { id: 'attendance-report', label: 'Attendance Report', icon: CalendarRange },
    { id: 'students', label: 'Students', icon: Users },
  ];

  return (
    <div className="space-y-6">
      {/* 7-Tab Navigation Row matching Screenshot 1 */}
      <div className="flex items-center justify-center flex-wrap gap-2.5">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`min-h-[42px] inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 border ${
                active
                  ? 'bg-gradient-to-r from-purple-700 to-fuchsia-600 text-white border-transparent shadow-xs'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-purple-300 hover:text-purple-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: COMPLAINTS */}
      {subTab === 'complaints' && (
        <div className="space-y-5">
          {/* 4-Card KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 text-center">
              <p className="text-2xl font-bold text-slate-900 tabular-nums">
                {complaintStats.total}
              </p>
              <p className="mt-1 text-xs text-slate-500">Total (filtered)</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-5 text-center">
              <p className="text-2xl font-bold text-slate-900 tabular-nums">
                {complaintStats.pending}
              </p>
              <p className="mt-1 text-xs text-slate-500">Pending</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-5 text-center">
              <p className="text-2xl font-bold text-slate-900 tabular-nums">
                {complaintStats.inProgress}
              </p>
              <p className="mt-1 text-xs text-slate-500">In Progress</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-5 text-center">
              <p className="text-2xl font-bold text-slate-900 tabular-nums">
                {complaintStats.solved}
              </p>
              <p className="mt-1 text-xs text-slate-500">Solved</p>
            </div>
          </div>

          {/* Filter & Search Card */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <h3 className="text-sm font-bold text-purple-900">Filter &amp; Search</h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Month</label>
                <input
                  type="month"
                  value={filterMonth}
                  onChange={(e) => setFilterMonth(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Floor</label>
                <select
                  value={filterFloor}
                  onChange={(e) => setFilterFloor(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-2.5 text-xs"
                >
                  <option value="all">All floors</option>
                  {FLOORS.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Room No.
                </label>
                <input
                  type="text"
                  value={filterRoom}
                  onChange={(e) => setFilterRoom(e.target.value)}
                  placeholder="e.g. 204"
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Category
                </label>
                <select
                  value={filterCategory}
                  onChange={(e) => setFilterCategory(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-2.5 text-xs"
                >
                  <option value="all">All categories</option>
                  {COMPLAINT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Status</label>
                <select
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value as 'all' | ComplaintStatus)}
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-2.5 text-xs"
                >
                  <option value="all">All status</option>
                  <option value="open">Pending</option>
                  <option value="in-progress">In Progress</option>
                  <option value="resolved">Solved</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Search</label>
                <input
                  type="text"
                  value={filterSearch}
                  onChange={(e) => setFilterSearch(e.target.value)}
                  placeholder="name / description"
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setAppliedFilters({
                    month: filterMonth,
                    floor: filterFloor,
                    room: filterRoom.trim(),
                    category: filterCategory,
                    status: filterStatus,
                    search: filterSearch.trim(),
                  })
                }
                className="min-h-[36px] rounded-xl bg-purple-700 px-4 text-xs font-semibold text-white hover:bg-purple-800"
              >
                Apply
              </button>
              <button
                type="button"
                onClick={() => {
                  const defaultM = new Date().toISOString().slice(0, 7);
                  setFilterMonth('');
                  setFilterFloor('all');
                  setFilterRoom('');
                  setFilterCategory('all');
                  setFilterStatus('all');
                  setFilterSearch('');
                  setAppliedFilters({
                    month: '',
                    floor: 'all',
                    room: '',
                    category: 'all',
                    status: 'all',
                    search: '',
                  });
                  void defaultM;
                }}
                className="min-h-[36px] rounded-xl border border-slate-300 bg-white px-4 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Reset
              </button>
              <button
                type="button"
                onClick={handleExportComplaintsCsv}
                className="min-h-[36px] rounded-xl border border-purple-300 bg-white px-4 text-xs font-semibold text-purple-800 hover:bg-purple-50"
              >
                CSV
              </button>
            </div>

            {complaintStats.categoryEntries.length > 0 && (
              <p className="text-xs text-purple-900 tabular-nums leading-relaxed">
                {complaintStats.categoryEntries.map(([cat, cnt], idx) => (
                  <span key={cat}>
                    {idx > 0 && <span className="mx-2 text-slate-300">·</span>}
                    <span className="font-medium">
                      {cat}: <strong>{cnt}</strong>
                    </span>
                  </span>
                ))}
              </p>
            )}
          </div>

          {cmpSavedBanner && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900">
              {cmpSavedBanner}
            </div>
          )}

          {/* Scrollable Complaints Table matching Screenshot 1 */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5">
            <p className="text-xs text-slate-500 mb-3 tabular-nums">
              {filteredComplaints.length} complaints. Scroll inside the list to see more.
            </p>

            {loadingCmp ? (
              <p className="py-10 text-center text-sm text-slate-500">Loading complaints...</p>
            ) : filteredComplaints.length === 0 ? (
              <p className="py-10 text-center text-sm text-slate-500">
                No complaints match the current filter.
              </p>
            ) : (
              <div className="overflow-x-auto max-h-[520px] overflow-y-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-purple-50 text-purple-900 sticky top-0 z-10 border-b border-purple-100">
                    <tr>
                      <th className="py-3 px-3 font-semibold">#</th>
                      <th className="py-3 px-3 font-semibold">DATE</th>
                      <th className="py-3 px-3 font-semibold">STUDENT / ROOM</th>
                      <th className="py-3 px-3 font-semibold">CATEGORY</th>
                      <th className="py-3 px-3 font-semibold">DESCRIPTION</th>
                      <th className="py-3 px-3 font-semibold">STATUS</th>
                      <th className="py-3 px-3 font-semibold">REMARKS</th>
                      <th className="py-3 px-3 font-semibold text-right">ACTION</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredComplaints.map((c, idx) => {
                      const rowNum = filteredComplaints.length - idx;
                      const isNewPending = c.status === 'open' && idx === 0;
                      return (
                        <tr
                          key={c.complaintId}
                          className={isNewPending ? 'bg-amber-50/70' : 'hover:bg-slate-50/70'}
                        >
                          <td className="py-3.5 px-3 align-top font-mono tabular-nums text-slate-700">
                            <div>{rowNum}</div>
                            {isNewPending && (
                              <span className="mt-1 inline-block text-[10px] font-bold text-amber-700">
                                New
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-3 align-top text-slate-700 whitespace-nowrap tabular-nums">
                            {formatComplaintDate(c.createdAt)}
                          </td>
                          <td className="py-3.5 px-3 align-top">
                            <p className="font-semibold text-slate-900">{c.studentName}</p>
                            <p className="text-slate-600">
                              Room {c.roomNumber} ({c.floor || c.hostelBlock})
                            </p>
                            <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                              {c.phone || c.rollNumber}
                            </p>
                          </td>
                          <td className="py-3.5 px-3 align-top text-slate-800 whitespace-nowrap">
                            {c.category}
                          </td>
                          <td className="py-3.5 px-3 align-top max-w-xs">
                            <p className="font-medium text-slate-900">{c.title}</p>
                            <p className="text-slate-600 mt-0.5">{c.description}</p>
                            <p className="text-[11px] text-emerald-800 mt-1 tabular-nums">
                              Inside hostel ({c.verifiedDistanceMeters}m)
                            </p>
                          </td>
                          <td className="py-3.5 px-3 align-top">
                            <select
                              value={statusDrafts[c.complaintId] || c.status}
                              onChange={(e) =>
                                setStatusDrafts((prev) => ({
                                  ...prev,
                                  [c.complaintId]: e.target.value as ComplaintStatus,
                                }))
                              }
                              className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2 text-xs"
                            >
                              <option value="open">Pending</option>
                              <option value="in-progress">In Progress</option>
                              <option value="resolved">Solved</option>
                            </select>
                          </td>
                          <td className="py-3.5 px-3 align-top">
                            <input
                              type="text"
                              value={noteDrafts[c.complaintId] || ''}
                              onChange={(e) =>
                                setNoteDrafts((prev) => ({
                                  ...prev,
                                  [c.complaintId]: e.target.value,
                                }))
                              }
                              placeholder="Note (optional)"
                              className="min-h-[36px] w-36 rounded-lg border border-slate-300 px-2.5 text-xs"
                            />
                          </td>
                          <td className="py-3.5 px-3 align-top text-right">
                            <button
                              type="button"
                              onClick={() => handleSaveComplaintRow(c)}
                              disabled={savingRowId === c.complaintId}
                              className="min-h-[36px] rounded-lg bg-purple-700 px-3.5 text-xs font-semibold text-white hover:bg-purple-800 disabled:opacity-60"
                            >
                              {savingRowId === c.complaintId ? '...' : 'Save'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: FLOOR REPORT */}
      {subTab === 'floor-report' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <h3 className="text-base font-bold text-slate-900">Floor-Wise Maintenance Report</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Identifies floor hotspots across pending, in-progress, and solved complaints
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                const header = 'Floor,Total,Pending,InProgress,Solved,TopCategory';
                const rows = floorReportRows.map((r) => {
                  const top =
                    Object.entries(r.categories).sort((a, b) => b[1] - a[1])[0]?.[0] || '—';
                  return `"${r.floor}",${r.total},${r.pending},${r.inProgress},${r.solved},"${top}"`;
                });
                downloadCsv('manuu-floor-report.csv', [header, ...rows]);
              }}
              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-purple-700 px-3.5 text-xs font-semibold text-white hover:bg-purple-800"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          </div>

          {floorReportRows.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500">
              No complaints filed yet to generate a floor report.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-3 pr-4 font-semibold">Floor</th>
                    <th className="py-3 pr-4 font-semibold">Total</th>
                    <th className="py-3 pr-4 font-semibold">Pending</th>
                    <th className="py-3 pr-4 font-semibold">In Progress</th>
                    <th className="py-3 pr-4 font-semibold">Solved</th>
                    <th className="py-3 font-semibold">Top Issue Category</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {floorReportRows.map((row) => {
                    const topCat =
                      Object.entries(row.categories).sort((a, b) => b[1] - a[1])[0]?.[0] || '—';
                    return (
                      <tr key={row.floor}>
                        <td className="py-3 pr-4 font-semibold text-slate-900">{row.floor}</td>
                        <td className="py-3 pr-4 font-mono tabular-nums">{row.total}</td>
                        <td className="py-3 pr-4 font-mono tabular-nums text-amber-700">
                          {row.pending}
                        </td>
                        <td className="py-3 pr-4 font-mono tabular-nums text-purple-800">
                          {row.inProgress}
                        </td>
                        <td className="py-3 pr-4 font-mono tabular-nums text-emerald-800">
                          {row.solved}
                        </td>
                        <td className="py-3 text-slate-700">{topCat}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: FOOD FEEDBACK */}
      {subTab === 'food-feedback' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Resident Food &amp; Hygiene Feedback ({allFoodFeedback.length})
              </h3>
              {allFoodFeedback.length > 0 && (
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  Avg Taste{' '}
                  {(
                    allFoodFeedback.reduce((s, f) => s + f.rating, 0) / allFoodFeedback.length
                  ).toFixed(1)}
                  /5 · Avg Hygiene{' '}
                  {(
                    allFoodFeedback.reduce((s, f) => s + f.hygieneRating, 0) / allFoodFeedback.length
                  ).toFixed(1)}
                  /5
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                const header = 'Date,Meal,Student,Roll,Block,TasteRating,HygieneRating,Comment';
                const rows = allFoodFeedback.map(
                  (f) =>
                    `${f.date},${f.mealType},"${f.studentName.replace(/"/g, '""')}",${f.rollNumber},${f.hostelBlock},${f.rating},${f.hygieneRating},"${(f.comment || '').replace(/"/g, '""')}"`
                );
                downloadCsv('manuu-food-feedback.csv', [header, ...rows]);
              }}
              className="min-h-[36px] inline-flex items-center gap-1.5 rounded-xl bg-purple-700 px-3 text-xs font-semibold text-white hover:bg-purple-800"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>
          </div>

          {allFoodFeedback.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500">
              No food feedback submitted yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[520px] overflow-y-auto">
              {allFoodFeedback.map((fb) => (
                <div key={fb.feedbackId} className="py-3.5 text-xs">
                  <div className="flex items-center justify-between gap-3 text-slate-500 tabular-nums">
                    <span className="font-semibold text-slate-900">
                      {fb.studentName} ({fb.rollNumber}) · {fb.mealType} · {fb.date}
                    </span>
                    <span className="font-semibold text-purple-900 whitespace-nowrap">
                      Taste {fb.rating}/5 · Hygiene {fb.hygieneRating}/5
                    </span>
                  </div>
                  {fb.comment && <p className="mt-1 text-slate-600">{fb.comment}</p>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: SUGGESTIONS */}
      {subTab === 'suggestions' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100">
            <h3 className="text-base font-bold text-slate-900">
              Student Suggestions ({suggestions.length})
            </h3>
          </div>

          {suggestions.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500">
              No student suggestions submitted yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {suggestions.map((s) => (
                <div key={s.suggestionId} className="py-4 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-slate-500">
                    <span>
                      <strong className="text-slate-900">{s.studentName}</strong> ({s.rollNumber} ·
                      Room {s.roomNumber}) · <strong className="text-purple-800">{s.topic}</strong>
                    </span>
                    <span className="capitalize font-semibold text-slate-800">{s.status}</span>
                  </div>
                  <p className="text-sm text-slate-800">{s.message}</p>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <select
                      value={sugStatusDrafts[s.suggestionId] || s.status}
                      onChange={(e) =>
                        setSugStatusDrafts((prev) => ({
                          ...prev,
                          [s.suggestionId]: e.target.value as SuggestionStatus,
                        }))
                      }
                      className="min-h-[38px] rounded-xl border border-slate-300 bg-white px-2.5 text-xs"
                    >
                      <option value="new">New</option>
                      <option value="reviewed">Reviewed</option>
                      <option value="implemented">Implemented</option>
                    </select>
                    <input
                      type="text"
                      value={sugReplyDrafts[s.suggestionId] || ''}
                      onChange={(e) =>
                        setSugReplyDrafts((prev) => ({
                          ...prev,
                          [s.suggestionId]: e.target.value,
                        }))
                      }
                      placeholder="Write warden reply..."
                      className="flex-1 min-h-[38px] rounded-xl border border-slate-300 px-3 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => handleSaveSuggestionRow(s)}
                      className="min-h-[38px] rounded-xl bg-purple-700 px-4 text-xs font-semibold text-white hover:bg-purple-800"
                    >
                      Save
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 5: ATTENDANCE */}
      {subTab === 'attendance' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-2xl p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Daily Hostel Attendance ({attTotalToday} logged on {attDate})
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Warden roll-call attendance records
                </p>
              </div>
              <input
                type="date"
                value={attDate}
                onChange={(e) => setAttDate(e.target.value)}
                className="min-h-[40px] rounded-xl border border-slate-300 px-3 text-xs font-mono"
              />
            </div>

            {loadingAtt ? (
              <p className="py-10 text-center text-sm text-slate-500">Loading attendance...</p>
            ) : attRecords.length === 0 ? (
              <p className="py-10 text-center text-sm text-slate-500">
                No attendance entries recorded for {attDate} yet. Mark students below from the
                roster.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-3 pr-4 font-semibold">Roll Number</th>
                      <th className="py-3 pr-4 font-semibold">Student</th>
                      <th className="py-3 pr-4 font-semibold">Room / Floor</th>
                      <th className="py-3 pr-4 font-semibold">Status</th>
                      <th className="py-3 font-semibold text-right">Method</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {attRecords.map((r) => (
                      <tr key={r.recordId}>
                        <td className="py-3 pr-4 font-mono font-semibold text-slate-900">
                          {r.rollNumber}
                        </td>
                        <td className="py-3 pr-4 text-slate-900">{r.studentName}</td>
                        <td className="py-3 pr-4 text-slate-600">
                          Room {r.roomNumber} ({r.floor || r.hostelBlock})
                        </td>
                        <td className="py-3 pr-4 capitalize font-semibold text-slate-900">
                          {r.status}
                        </td>
                        <td className="py-3 text-right text-slate-500 tabular-nums">
                          {r.markedBy === 'warden'
                            ? 'Warden'
                            : `Self (${r.verifiedDistanceMeters}m)`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-base font-bold text-slate-900">
                Quick Roll Call ({students.length} loaded of {totalStudentsCount})
              </h3>
              <select
                value={blockFilter}
                onChange={(e) => setBlockFilter(e.target.value as 'all' | HostelBlock)}
                className="min-h-[38px] rounded-xl border border-slate-300 bg-white px-3 text-xs"
              >
                <option value="all">All Blocks</option>
                {BLOCKS.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>

            {students.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                Add students in the Students tab to start roll call.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2.5 pr-4 font-semibold">Roll</th>
                      <th className="py-2.5 pr-4 font-semibold">Name</th>
                      <th className="py-2.5 pr-4 font-semibold">Room / Floor</th>
                      <th className="py-2.5 font-semibold text-right">Mark ({attDate})</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {students.map((s) => (
                      <tr key={s.rollNumber}>
                        <td className="py-2.5 pr-4 font-mono font-semibold text-slate-900">
                          {s.rollNumber}
                        </td>
                        <td className="py-2.5 pr-4 text-slate-900">{s.fullName}</td>
                        <td className="py-2.5 pr-4 text-slate-600">
                          Room {s.roomNumber} ({s.floor})
                        </td>
                        <td className="py-2.5 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleWardenMarkAttendance(s, 'present')}
                            className="px-2.5 py-1 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-900 font-medium"
                          >
                            Present
                          </button>
                          <button
                            type="button"
                            onClick={() => handleWardenMarkAttendance(s, 'late')}
                            className="px-2.5 py-1 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 font-medium"
                          >
                            Late
                          </button>
                          <button
                            type="button"
                            onClick={() => handleWardenMarkAttendance(s, 'leave')}
                            className="px-2.5 py-1 rounded-lg border border-purple-200 bg-purple-50 text-purple-900 font-medium"
                          >
                            Leave
                          </button>
                          <button
                            type="button"
                            onClick={() => handleWardenMarkAttendance(s, 'absent')}
                            className="px-2.5 py-1 rounded-lg border border-red-200 bg-red-50 text-red-800 font-medium"
                          >
                            Absent
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 6: ATTENDANCE REPORT */}
      {subTab === 'attendance-report' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Monthly Attendance Report ({reportMonth})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Aggregated present, late, leave, and absent statistics across {reportRecords.length}{' '}
                records
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="month"
                value={reportMonth}
                onChange={(e) => setReportMonth(e.target.value)}
                className="min-h-[38px] rounded-xl border border-slate-300 px-3 text-xs font-mono"
              />
              <button
                type="button"
                onClick={() => {
                  const header = 'RollNumber,Name,Floor,Room,Present,Late,Leave,Absent,Total,AttendancePercent';
                  const rows = monthlyAttendanceSummary.map((r) => {
                    const pct = r.total > 0 ? Math.round(((r.present + r.late) / r.total) * 100) : 0;
                    return `${r.rollNumber},"${r.studentName.replace(/"/g, '""')}","${r.floor}",${r.roomNumber},${r.present},${r.late},${r.leave},${r.absent},${r.total},${pct}%`;
                  });
                  downloadCsv(`manuu-attendance-report-${reportMonth}.csv`, [header, ...rows]);
                }}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-purple-700 px-3.5 text-xs font-semibold text-white hover:bg-purple-800"
              >
                <Download className="w-3.5 h-3.5" />
                <span>CSV</span>
              </button>
            </div>
          </div>

          {loadingReport ? (
            <p className="py-10 text-center text-sm text-slate-500">Computing monthly report...</p>
          ) : monthlyAttendanceSummary.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500">
              No attendance records found for {reportMonth}.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-3 pr-4 font-semibold">Roll</th>
                    <th className="py-3 pr-4 font-semibold">Student Name</th>
                    <th className="py-3 pr-4 font-semibold">Room / Floor</th>
                    <th className="py-3 pr-4 font-semibold">Present</th>
                    <th className="py-3 pr-4 font-semibold">Late</th>
                    <th className="py-3 pr-4 font-semibold">Leave</th>
                    <th className="py-3 pr-4 font-semibold">Absent</th>
                    <th className="py-3 font-semibold text-right">Attendance %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {monthlyAttendanceSummary.map((r) => {
                    const pct =
                      r.total > 0 ? Math.round(((r.present + r.late) / r.total) * 100) : 0;
                    return (
                      <tr key={r.rollNumber}>
                        <td className="py-3 pr-4 font-mono font-semibold text-slate-900">
                          {r.rollNumber}
                        </td>
                        <td className="py-3 pr-4 text-slate-900">{r.studentName}</td>
                        <td className="py-3 pr-4 text-slate-600">
                          Room {r.roomNumber} ({r.floor})
                        </td>
                        <td className="py-3 pr-4 font-mono tabular-nums text-emerald-800">
                          {r.present}
                        </td>
                        <td className="py-3 pr-4 font-mono tabular-nums text-amber-700">{r.late}</td>
                        <td className="py-3 pr-4 font-mono tabular-nums text-purple-800">
                          {r.leave}
                        </td>
                        <td className="py-3 pr-4 font-mono tabular-nums text-red-700">{r.absent}</td>
                        <td className="py-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                          {pct}%
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 7: STUDENTS (3,000+ Directory, Responsive ID Upload, Bulk Import, Geofence, Co-Wardens) */}
      {subTab === 'students' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={handleAddStudent}
              className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-3 min-w-0"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-bold text-slate-900">Add / Update Student</h3>
                <button
                  type="button"
                  onClick={() =>
                    setNewRoll(generateStudentId(newName || 'STU', newRoom || '000'))
                  }
                  className="min-h-[30px] rounded-lg border border-purple-200 bg-purple-50 px-2.5 text-[11px] font-semibold text-purple-800 hover:bg-purple-100 whitespace-nowrap"
                >
                  Auto ID
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="min-w-0">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Student ID / Roll No
                  </label>
                  <input
                    type="text"
                    value={newRoll}
                    onChange={(e) => setNewRoll(e.target.value.toUpperCase())}
                    placeholder="Auto-generated if blank"
                    className="w-full min-w-0 min-h-[40px] rounded-xl border border-slate-300 px-3 text-xs font-mono uppercase"
                  />
                </div>
                <div className="min-w-0">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Student full name"
                    className="w-full min-w-0 min-h-[40px] rounded-xl border border-slate-300 px-3 text-xs"
                  />
                </div>
              </div>

              {newRoll.trim().length > 0 && (
                <p className="text-[11px] text-slate-500 break-all">
                  Saved ID:{' '}
                  <span className="font-mono font-semibold text-purple-800">
                    {sanitizeStudentId(newRoll) || 'Auto'}
                  </span>
                  {students.some((s) => s.rollNumber === sanitizeStudentId(newRoll))
                    ? ' (Existing record — will update)'
                    : ' (New ID)'}
                </p>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <select
                  value={newBlock}
                  onChange={(e) => setNewBlock(e.target.value as HostelBlock)}
                  className="w-full min-w-0 min-h-[40px] rounded-xl border border-slate-300 bg-white px-2.5 text-xs"
                >
                  {BLOCKS.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
                <select
                  value={newFloor}
                  onChange={(e) => setNewFloor(e.target.value)}
                  className="w-full min-w-0 min-h-[40px] rounded-xl border border-slate-300 bg-white px-2.5 text-xs"
                >
                  {FLOORS.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  value={newRoom}
                  onChange={(e) => setNewRoom(e.target.value)}
                  placeholder="Room No *"
                  className="w-full min-w-0 min-h-[40px] rounded-xl border border-slate-300 px-3 text-xs font-mono"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="tel"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  placeholder="Phone Number"
                  className="w-full min-w-0 min-h-[40px] rounded-xl border border-slate-300 px-3 text-xs font-mono"
                />
                <input
                  type="text"
                  value={newDept}
                  onChange={(e) => setNewDept(e.target.value)}
                  placeholder="Department"
                  className="w-full min-w-0 min-h-[40px] rounded-xl border border-slate-300 px-3 text-xs"
                />
              </div>
              <button
                type="submit"
                className="w-full min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-purple-700 px-4 text-xs font-semibold text-white hover:bg-purple-800"
              >
                <Plus className="w-4 h-4" />
                <span>Save Student Record</span>
              </button>
            </form>

            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-3 min-w-0">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-slate-900">
                    Bulk CSV Upload (3,000+ Students)
                  </h3>
                  <p className="text-xs text-slate-500 break-words">
                    rollNumber,fullName,hostelBlock,floor,roomNumber,phone,department (ID auto-fills if omitted)
                  </p>
                </div>
                <label className="min-h-[38px] self-start sm:self-auto inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Load .CSV</span>
                  <input type="file" accept=".csv,text/csv" onChange={handleCsvFileUpload} className="hidden" />
                </label>
              </div>

              <textarea
                rows={4}
                value={csvInput}
                onChange={(e) => setCsvInput(e.target.value)}
                placeholder={`24MANUU0001,Bushra Jabin,Qurratul Ain,Floor 2,208,7549164649,B.Tech CS\n24MANUU0002,Ayesha Khan,Gulzar,Floor 3,301,8790123890,M.A. Urdu`}
                className="w-full rounded-xl border border-slate-300 p-3 text-xs font-mono"
              />

              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-slate-500">
                  Total Registered: <strong className="tabular-nums">{totalStudentsCount}</strong>
                </span>
                <button
                  type="button"
                  onClick={handleBulkCsvImport}
                  disabled={importingCsv}
                  className="min-h-[40px] rounded-xl bg-purple-700 px-4 text-xs font-semibold text-white hover:bg-purple-800 disabled:opacity-60"
                >
                  {importingCsv ? 'Importing...' : 'Import Batch'}
                </button>
              </div>
            </div>
          </div>

          {rosterMessage && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900 break-words">
              {rosterMessage}
            </div>
          )}

          {/* Paginated 3,000-Student Directory */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <form onSubmit={handleExactRollSearch} className="flex flex-wrap sm:flex-nowrap items-center gap-2 w-full sm:w-auto">
                <input
                  type="text"
                  value={rollSearch}
                  onChange={(e) => setRollSearch(e.target.value)}
                  placeholder="Search by Student ID / Roll No..."
                  className="flex-1 min-w-0 sm:w-56 min-h-[38px] rounded-xl border border-slate-300 px-3 text-xs font-mono uppercase"
                />
                <button
                  type="submit"
                  className="min-h-[38px] inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 shrink-0"
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>Find</span>
                </button>
                {rollSearch && (
                  <button
                    type="button"
                    onClick={() => {
                      setRollSearch('');
                      loadRosterPage(true);
                    }}
                    className="min-h-[38px] rounded-xl border border-slate-200 px-3 text-xs text-slate-600 hover:bg-slate-50 shrink-0"
                  >
                    Reset
                  </button>
                )}
              </form>

              <select
                value={blockFilter}
                onChange={(e) => setBlockFilter(e.target.value as 'all' | HostelBlock)}
                className="w-full sm:w-auto min-h-[38px] rounded-xl border border-slate-300 bg-white px-3 text-xs"
              >
                <option value="all">All Blocks ({totalStudentsCount})</option>
                {BLOCKS.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>

            {loadingRoster && students.length === 0 ? (
              <p className="py-10 text-center text-sm text-slate-500">Loading directory...</p>
            ) : students.length === 0 ? (
              <p className="py-10 text-center text-sm text-slate-500">
                No students in directory yet. Add or import CSV records above.
              </p>
            ) : (
              <>
                {/* Mobile Responsive Cards */}
                <div className="md:hidden divide-y divide-slate-100">
                  {students.map((s) => (
                    <div key={s.rollNumber} className="py-3.5 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 space-y-1">
                          <span className="inline-block max-w-full break-all rounded-lg bg-purple-50 border border-purple-200 px-2.5 py-0.5 text-[11px] font-mono font-semibold text-purple-900">
                            {s.rollNumber}
                          </span>
                          <p className="text-sm font-semibold text-slate-900 break-words">
                            {s.fullName}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleEditStudent(s)}
                            aria-label={`Edit ${s.rollNumber}`}
                            className="p-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteStudent(s.rollNumber)}
                            aria-label={`Delete ${s.rollNumber}`}
                            className="p-2 rounded-lg border border-red-200 text-red-700 hover:bg-red-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                        <span>
                          {s.hostelBlock} · {s.floor} · Room {s.roomNumber}
                        </span>
                        {s.phone && <span className="font-mono">{s.phone}</span>}
                        {s.department && <span className="text-slate-500">{s.department}</span>}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-3 pr-4 font-semibold">Student ID / Roll</th>
                        <th className="py-3 pr-4 font-semibold">Name</th>
                        <th className="py-3 pr-4 font-semibold">Block / Floor / Room</th>
                        <th className="py-3 pr-4 font-semibold">Phone</th>
                        <th className="py-3 pr-4 font-semibold">Department</th>
                        <th className="py-3 font-semibold text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {students.map((s) => (
                        <tr key={s.rollNumber}>
                          <td className="py-3 pr-4 font-mono font-semibold text-slate-900 break-all max-w-[180px]">
                            <span className="inline-block rounded-md bg-purple-50 border border-purple-200 px-2 py-0.5 text-[11px] text-purple-900">
                              {s.rollNumber}
                            </span>
                          </td>
                          <td className="py-3 pr-4 text-slate-900 font-medium">{s.fullName}</td>
                          <td className="py-3 pr-4 text-slate-600">
                            {s.hostelBlock} · {s.floor} · Room {s.roomNumber}
                          </td>
                          <td className="py-3 pr-4 font-mono text-slate-600">{s.phone || '—'}</td>
                          <td className="py-3 pr-4 text-slate-500">{s.department || '—'}</td>
                          <td className="py-3 text-right whitespace-nowrap space-x-1.5">
                            <button
                              type="button"
                              onClick={() => handleEditStudent(s)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <Pencil className="w-3 h-3" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteStudent(s.rollNumber)}
                              className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Delete</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            {hasMoreStudents && (
              <div className="mt-4 pt-4 border-t border-slate-100 text-center">
                <button
                  type="button"
                  onClick={() => loadRosterPage(false)}
                  disabled={loadingRoster}
                  className="min-h-[38px] rounded-xl border border-slate-300 px-4 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  {loadingRoster ? 'Loading...' : 'Load Next 50 Students'}
                </button>
              </div>
            )}
          </div>

          {/* Geofence & Play Store Readiness */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <form
              onSubmit={handleSaveGeofence}
              className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-3"
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Inside-Hostel GPS Perimeter
                  </h3>
                  <p className="text-xs text-slate-500">
                    Blocks complaints outside this hostel boundary
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCalibrateCurrentGps('test')}
                    className="min-h-[36px] inline-flex items-center gap-1.5 rounded-xl border border-purple-300 bg-purple-50 px-3 text-xs font-medium text-purple-900 hover:bg-purple-100 whitespace-nowrap"
                  >
                    <LocateFixed className="w-3.5 h-3.5" />
                    <span>Test at Current GPS</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCalibrateCurrentGps('strict')}
                    className="min-h-[36px] inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 text-xs font-medium text-emerald-900 hover:bg-emerald-100 whitespace-nowrap"
                  >
                    <LocateFixed className="w-3.5 h-3.5" />
                    <span>Lock Hostel (Strict)</span>
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Center Latitude
                  </label>
                  <input
                    type="text"
                    value={cfgLat}
                    onChange={(e) => setCfgLat(e.target.value)}
                    placeholder="Latitude"
                    className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Center Longitude
                  </label>
                  <input
                    type="text"
                    value={cfgLng}
                    onChange={(e) => setCfgLng(e.target.value)}
                    placeholder="Longitude"
                    className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 text-xs font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Allowed Radius (50 – 5000 m)
                  </label>
                  <input
                    type="number"
                    min={50}
                    max={5000}
                    value={cfgRadius}
                    onChange={(e) => setCfgRadius(e.target.value)}
                    placeholder="Radius (m)"
                    className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Max GPS Accuracy (20 – 10000 m)
                  </label>
                  <input
                    type="number"
                    min={20}
                    max={10000}
                    value={cfgAccuracy}
                    onChange={(e) => setCfgAccuracy(e.target.value)}
                    placeholder="Max Accuracy (m)"
                    className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 text-xs font-mono"
                  />
                </div>
              </div>
              {cfgMessage && <p className="text-xs text-emerald-800">{cfgMessage}</p>}
              <button
                type="submit"
                className="w-full min-h-[42px] rounded-xl bg-purple-700 px-4 text-xs font-semibold text-white hover:bg-purple-800"
              >
                Save Hostel Perimeter
              </button>
            </form>

            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 space-y-3 text-xs text-slate-600">
              <div className="flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-purple-700" />
                <h3 className="text-base font-bold text-slate-900">
                  Play Store, iOS &amp; PC Deployment
                </h3>
              </div>
              <p>
                PWA manifest, offline cache, iOS icon, and Android Digital Asset Links (
                <code className="font-mono">/.well-known/assetlinks.json</code>) are live.
              </p>
              <p>
                Package for Google Play Store via <strong>Bubblewrap / PWABuilder</strong>, iOS
                App Store via <strong>Capacitor / PWABuilder</strong>, or install directly on PC.
              </p>
            </div>
          </div>

          {/* Warden & Student Panel Role Management */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
            <h3 className="text-base font-bold text-slate-900">
              Warden &amp; Caretaker Panel Access
            </h3>
            {accessMessage && (
              <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
                {accessMessage}
              </p>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-3 font-semibold">Name</th>
                    <th className="py-2 pr-3 font-semibold">Email</th>
                    <th className="py-2 pr-3 font-semibold">Panel</th>
                    <th className="py-2 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {registeredUsers.map((u) => (
                    <tr key={u.uid}>
                      <td className="py-2.5 pr-3 font-medium text-slate-900">{u.displayName}</td>
                      <td className="py-2.5 pr-3 text-slate-600">{u.email}</td>
                      <td className="py-2.5 pr-3 capitalize font-semibold">{u.role}</td>
                      <td className="py-2.5 text-right">
                        {u.uid === profile.uid ? (
                          <span className="text-slate-400">You</span>
                        ) : u.role === 'warden' ? (
                          <button
                            type="button"
                            onClick={async () => {
                              await deleteDoc(doc(db, 'admins', u.uid));
                              await updateDoc(doc(db, 'users', u.uid), {
                                role: 'student',
                                updatedAt: serverTimestamp(),
                              });
                              setAccessMessage(`Moved ${u.displayName} to Student Panel.`);
                              loadRegisteredUsers();
                            }}
                            className="px-2.5 py-1 rounded-lg border border-slate-300 text-slate-700"
                          >
                            Set Student
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={async () => {
                              await setDoc(doc(db, 'admins', u.uid), {
                                uid: u.uid,
                                email: u.email,
                                title: 'Warden / Caretaker',
                                createdAt: serverTimestamp(),
                              });
                              await updateDoc(doc(db, 'users', u.uid), {
                                role: 'warden',
                                updatedAt: serverTimestamp(),
                              });
                              setAccessMessage(`Granted Warden Panel to ${u.displayName}.`);
                              loadRegisteredUsers();
                            }}
                            className="px-2.5 py-1 rounded-lg bg-purple-700 text-white"
                          >
                            Make Warden
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
