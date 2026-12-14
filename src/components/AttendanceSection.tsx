import React, { useState } from 'react';
import { CalendarCheck, CheckCircle2, LocateFixed, ShieldAlert } from 'lucide-react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { AttendanceRecord, AttendanceStatus, HostelBlock, UserProfile } from '../types';
import { verifyInsideHostel } from '../utils/geofence';

interface Props {
  profile: UserProfile;
  records: AttendanceRecord[];
  todayRecord: AttendanceRecord | null;
  onRecorded: () => void;
}

export const AttendanceSection: React.FC<Props> = ({
  profile,
  records,
  todayRecord,
  onRecorded,
}) => {
  const [selectedStatus, setSelectedStatus] = useState<'present' | 'late' | 'leave'>('present');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const todayIso = new Date().toISOString().slice(0, 10);
  const hostelBlock: HostelBlock =
    profile.hostelBlock === 'Administration' ? 'Qurratul Ain' : profile.hostelBlock;

  const handleCheckIn = async () => {
    setError(null);
    setSuccessMsg(null);
    setSubmitting(true);

    try {
      const geo = await verifyInsideHostel('attendance');
      if (!geo.verified || !geo.geofenceToken) {
        setError(geo.error || 'Could not confirm you are inside the hostel.');
        setSubmitting(false);
        return;
      }

      const recordId = `${todayIso}_${profile.rollNumber}`;
      const path = `attendance/${recordId}`;

      try {
        await setDoc(doc(db, 'attendance', recordId), {
          recordId,
          date: todayIso,
          rollNumber: profile.rollNumber,
          studentName: profile.displayName,
          hostelBlock,
          floor: profile.floor || 'Floor 1',
          roomNumber: profile.roomNumber,
          studentUid: profile.uid,
          status: selectedStatus as AttendanceStatus,
          markedBy: 'student-self',
          geoVerified: true,
          verifiedDistanceMeters: geo.distanceMeters ?? 0,
          geofenceToken: geo.geofenceToken,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }

      setSuccessMsg(
        `Attendance marked "${selectedStatus}" (${geo.distanceMeters}m inside hostel).`
      );
      onRecorded();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Attendance submission failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 space-y-4 shadow-xs">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <CalendarCheck className="w-4 h-4 text-purple-700" />
            <h2 className="text-base font-bold text-slate-900">Today&apos;s Attendance</h2>
          </div>
          <span className="text-xs font-mono text-slate-500 tabular-nums">{todayIso}</span>
        </div>

        {todayRecord ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-800 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-emerald-950 capitalize">
                Marked: {todayRecord.status}
              </p>
              <p className="text-xs text-emerald-800 mt-1 tabular-nums">
                {todayRecord.markedBy === 'warden' ? 'Warden Roll Call' : 'GPS Verified'} ·{' '}
                {todayRecord.verifiedDistanceMeters}m inside hostel
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-1.5 bg-slate-100 p-1 rounded-xl">
              {(
                [
                  { id: 'present', label: 'Present' },
                  { id: 'late', label: 'Late' },
                  { id: 'leave', label: 'Leave' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSelectedStatus(opt.id)}
                  className={`min-h-[38px] px-2.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                    selectedStatus === opt.id
                      ? 'bg-white text-purple-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-3 flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                <p className="text-xs text-red-800 leading-relaxed">{error}</p>
              </div>
            )}

            {successMsg && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                {successMsg}
              </div>
            )}

            <button
              type="button"
              onClick={handleCheckIn}
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] rounded-xl bg-purple-700 px-4 text-sm font-semibold text-white hover:bg-purple-800 disabled:opacity-60 transition-colors"
            >
              <LocateFixed className="w-4 h-4" />
              <span>{submitting ? 'Checking Location...' : 'Mark Today’s Attendance'}</span>
            </button>
          </div>
        )}
      </div>

      <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 shadow-xs">
        <div className="flex items-center justify-between gap-4 pb-3 border-b border-slate-100">
          <h3 className="text-base font-bold text-slate-900">Attendance History</h3>
          <span className="text-xs text-slate-500 tabular-nums">{records.length} entries</span>
        </div>

        {records.length === 0 ? (
          <p className="py-10 text-center text-sm text-slate-500">
            No attendance entries recorded yet.
          </p>
        ) : (
          <div className="overflow-x-auto max-h-[380px] overflow-y-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2.5 pr-3 font-medium">Date</th>
                  <th className="py-2.5 pr-3 font-medium">Status</th>
                  <th className="py-2.5 pr-3 font-medium">Room</th>
                  <th className="py-2.5 font-medium text-right">Method</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {records.map((rec) => (
                  <tr key={rec.recordId} className="hover:bg-slate-50/70">
                    <td className="py-2.5 pr-3 font-mono text-xs text-slate-900 tabular-nums">
                      {rec.date}
                    </td>
                    <td className="py-2.5 pr-3 capitalize font-medium text-slate-900">
                      {rec.status}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-600">
                      {rec.roomNumber} ({rec.floor || rec.hostelBlock})
                    </td>
                    <td className="py-2.5 text-xs text-slate-500 text-right">
                      {rec.markedBy === 'warden' ? 'Warden' : `GPS (${rec.verifiedDistanceMeters}m)`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
