import React, { useState } from 'react';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { Search, ShieldCheck } from 'lucide-react';
import { db, handleFirestoreError, OperationType, WARDEN_BOOTSTRAP_EMAIL } from '../firebase';
import type { HostelBlock, StudentDirectoryEntry, UserProfile } from '../types';

interface Props {
  uid: string;
  email: string;
  defaultName: string;
  onComplete: (profile: UserProfile) => void;
}

const HOSTEL_BLOCKS: HostelBlock[] = ['Qurratul Ain', 'Gulzar', 'Block C', 'Block D'];
const FLOORS = ['Ground', 'Floor 1', 'Floor 2', 'Floor 3', 'Floor 4'];

export const ProfileOnboarding: React.FC<Props> = ({ uid, email, defaultName, onComplete }) => {
  const isBootstrapWarden = email.toLowerCase() === WARDEN_BOOTSTRAP_EMAIL.toLowerCase();

  const [displayName, setDisplayName] = useState(defaultName || '');
  const [rollNumber, setRollNumber] = useState(isBootstrapWarden ? 'WARDEN-01' : '');
  const [hostelBlock, setHostelBlock] = useState<HostelBlock>('Qurratul Ain');
  const [floor, setFloor] = useState('Floor 1');
  const [roomNumber, setRoomNumber] = useState(isBootstrapWarden ? 'Office' : '');
  const [phone, setPhone] = useState('');
  const [department, setDepartment] = useState(isBootstrapWarden ? 'Provost Office' : '');
  const [lookupStatus, setLookupStatus] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLookupRoll = async () => {
    const clean = rollNumber.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (clean.length < 2) return;
    setRollNumber(clean);
    setLookupStatus('Checking hostel roster...');
    try {
      const snap = await getDoc(doc(db, 'students', clean));
      if (snap.exists()) {
        const entry = snap.data() as StudentDirectoryEntry;
        setDisplayName(entry.fullName);
        setHostelBlock(entry.hostelBlock);
        setFloor(entry.floor || 'Floor 1');
        setRoomNumber(entry.roomNumber);
        setPhone(entry.phone || '');
        setDepartment(entry.department || '');
        setLookupStatus(`Matched in ${entry.hostelBlock}, Room ${entry.roomNumber} (${entry.floor})`);
      } else {
        setLookupStatus('Roll number not pre-imported yet — complete your details below.');
      }
    } catch {
      setLookupStatus(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanRoll = rollNumber.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (cleanRoll.length < 2 || cleanRoll.length > 32) {
      setError('Enter a valid Roll Number / Hostel ID (2–32 letters or digits).');
      return;
    }
    if (!displayName.trim() || !roomNumber.trim()) {
      setError('Full name and room number are required.');
      return;
    }

    setSaving(true);
    try {
      const adminSnap = await getDoc(doc(db, 'admins', uid));
      const isWarden = isBootstrapWarden || adminSnap.exists();
      const role = isWarden ? 'warden' : 'student';

      const payload: UserProfile = {
        uid,
        email,
        displayName: displayName.trim().slice(0, 100),
        rollNumber: cleanRoll,
        hostelBlock: isWarden ? 'Administration' : hostelBlock,
        floor: isWarden ? 'Office' : floor.trim().slice(0, 24),
        roomNumber: roomNumber.trim().slice(0, 24),
        phone: phone.trim().slice(0, 20),
        department: department.trim().slice(0, 80),
        role,
      };

      await setDoc(doc(db, 'users', uid), {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (!isWarden) {
        try {
          const studentRef = doc(db, 'students', cleanRoll);
          const studentSnap = await getDoc(studentRef);
          if (studentSnap.exists()) {
            const existingStudent = studentSnap.data() as StudentDirectoryEntry;
            if (!existingStudent.linkedUid) {
              await updateDoc(studentRef, {
                linkedUid: uid,
                updatedAt: serverTimestamp(),
              });
            }
          }
        } catch {
          // Non-fatal
        }
      }

      onComplete(payload);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
      } catch (wrapped) {
        setError(wrapped instanceof Error ? wrapped.message : 'Unable to save profile.');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F5FA] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 p-6 sm:p-8 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-xl bg-gradient-to-r from-purple-700 to-pink-600 flex items-center justify-center text-white shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Complete Hostel Registration</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {email} · {isBootstrapWarden ? 'Warden / Admin Account' : 'Student Verification'}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              University Roll Number / Hostel ID
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                required
                value={rollNumber}
                onChange={(e) => setRollNumber(e.target.value)}
                placeholder="e.g. 24MANUU0142"
                className="flex-1 min-h-[44px] rounded-xl border border-slate-300 px-3.5 text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-purple-700"
              />
              {!isBootstrapWarden && (
                <button
                  type="button"
                  onClick={handleLookupRoll}
                  className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>Lookup</span>
                </button>
              )}
            </div>
            {lookupStatus && <p className="mt-1.5 text-xs text-purple-800">{lookupStatus}</p>}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Full Name</label>
              <input
                type="text"
                required
                maxLength={100}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Enter your full name"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-700"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Phone Number
              </label>
              <input
                type="tel"
                maxLength={20}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="e.g. 9876543210"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-purple-700"
              />
            </div>
          </div>

          {!isBootstrapWarden && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Block</label>
                <select
                  value={hostelBlock}
                  onChange={(e) => setHostelBlock(e.target.value as HostelBlock)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-purple-700"
                >
                  {HOSTEL_BLOCKS.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Floor</label>
                <select
                  value={floor}
                  onChange={(e) => setFloor(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-purple-700"
                >
                  {FLOORS.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Room No.
                </label>
                <input
                  type="text"
                  required
                  maxLength={24}
                  value={roomNumber}
                  onChange={(e) => setRoomNumber(e.target.value)}
                  placeholder="e.g. 208"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-purple-700"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Department / Course
            </label>
            <input
              type="text"
              maxLength={80}
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              placeholder="e.g. B.Tech CS / M.A. Urdu / B.Ed"
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-700"
            />
          </div>

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="w-full min-h-[46px] rounded-xl bg-purple-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-purple-800 disabled:opacity-60 transition-colors"
          >
            {saving ? 'Saving Profile...' : 'Enter Hostel Portal'}
          </button>
        </form>
      </div>
    </div>
  );
};
