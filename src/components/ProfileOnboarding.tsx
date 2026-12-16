import React, { useState } from 'react';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { ShieldCheck } from 'lucide-react';
import { db, handleFirestoreError, OperationType, WARDEN_BOOTSTRAP_EMAIL } from '../firebase';
import type { HostelBlock, StudentDirectoryEntry, UserProfile } from '../types';
import {
  formatIndianPhoneE164,
  getPhoneValidationHint,
  isValidIndianPhoneDigits,
  sanitizeIndianPhoneDigits,
} from '../utils/phone';

interface Props {
  uid: string;
  email: string;
  defaultName: string;
  onComplete: (profile: UserProfile) => void;
}

const HOSTEL_BLOCKS: HostelBlock[] = ['Qurratul Ain', 'Gulzar', 'Ismat'];
const FLOORS = ['Ground', 'Floor 1', 'Floor 2'];

export const ProfileOnboarding: React.FC<Props> = ({ uid, email, defaultName, onComplete }) => {
  const isBootstrapWarden = email.toLowerCase() === WARDEN_BOOTSTRAP_EMAIL.toLowerCase();

  const [displayName, setDisplayName] = useState(defaultName || '');
  const [rollNumber, setRollNumber] = useState(isBootstrapWarden ? 'WARDEN-01' : '');
  const [hostelBlock, setHostelBlock] = useState<HostelBlock>('Qurratul Ain');
  const [floor, setFloor] = useState('Floor 1');
  const [roomNumber, setRoomNumber] = useState(isBootstrapWarden ? 'Office' : '');
  const [phone, setPhone] = useState('');
  const [department, setDepartment] = useState(isBootstrapWarden ? 'Provost Office' : '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

    const cleanPhone = sanitizeIndianPhoneDigits(phone);
    if ((!isBootstrapWarden || cleanPhone.length > 0) && !isValidIndianPhoneDigits(cleanPhone)) {
      setError('Enter a valid 10-digit Indian mobile number (+91) starting with 6–9.');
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
        phone: formatIndianPhoneE164(cleanPhone),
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
            <input
              type="text"
              required
              value={rollNumber}
              onChange={(e) => setRollNumber(e.target.value)}
              placeholder="e.g. 24MANUU0142"
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3.5 text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-purple-700"
            />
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
                Phone Number (+91)
              </label>
              <div className="flex items-stretch rounded-xl border border-slate-300 overflow-hidden focus-within:ring-2 focus-within:ring-purple-700">
                <span className="inline-flex items-center px-3 bg-slate-50 border-r border-slate-200 text-xs font-mono font-semibold text-slate-700 select-none">
                  +91
                </span>
                <input
                  type="tel"
                  required={!isBootstrapWarden}
                  inputMode="numeric"
                  maxLength={10}
                  pattern="[6-9][0-9]{9}"
                  title="Enter 10-digit Indian mobile number starting with 6–9"
                  value={phone}
                  onChange={(e) => setPhone(sanitizeIndianPhoneDigits(e.target.value))}
                  placeholder="9876543210"
                  className="w-full min-w-0 min-h-[44px] px-3.5 text-sm font-mono focus:outline-none"
                />
              </div>
              {(() => {
                const hint = getPhoneValidationHint(phone);
                if (!hint) return null;
                return (
                  <p
                    className={`mt-1 text-[11px] font-medium ${
                      hint.valid ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {hint.message}
                  </p>
                );
              })()}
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
