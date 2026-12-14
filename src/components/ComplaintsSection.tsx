import React, { useState } from 'react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { LocateFixed, MessageSquareWarning, ShieldAlert } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  Complaint,
  ComplaintCategory,
  ComplaintPriority,
  GeofenceVerificationResult,
  HostelBlock,
  UserProfile,
} from '../types';
import { verifyInsideHostel } from '../utils/geofence';

interface Props {
  profile: UserProfile;
  complaints: Complaint[];
  onChanged: () => void;
}

const CATEGORIES: ComplaintCategory[] = [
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

const PRIORITIES: ComplaintPriority[] = ['Normal', 'Urgent', 'Emergency'];

function statusLabel(status: Complaint['status']): string {
  if (status === 'open') return 'Pending';
  if (status === 'in-progress') return 'In Progress';
  return 'Solved';
}

export const ComplaintsSection: React.FC<Props> = ({ profile, complaints, onChanged }) => {
  const [category, setCategory] = useState<ComplaintCategory>('Bathroom / Washroom');
  const [priority, setPriority] = useState<ComplaintPriority>('Normal');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');

  const [geoState, setGeoState] = useState<GeofenceVerificationResult | null>(null);
  const [verifyingGeo, setVerifyingGeo] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState<'all' | 'open' | 'in-progress' | 'resolved'>('all');

  const hostelBlock: HostelBlock =
    profile.hostelBlock === 'Administration' ? 'Qurratul Ain' : profile.hostelBlock;

  const handleQuickGpsCheck = async () => {
    setError(null);
    setVerifyingGeo(true);
    try {
      const result = await verifyInsideHostel('complaint');
      setGeoState(result);
      if (!result.verified) {
        setError(
          result.error ||
            'Outside hostel perimeter. Complaints are accepted only from inside the hostel.'
        );
      }
    } catch (err) {
      setGeoState({ verified: false });
      setError(err instanceof Error ? err.message : 'Unable to check location.');
    } finally {
      setVerifyingGeo(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    const effectiveTitle = title.trim() || `${category} - Room ${profile.roomNumber}`;
    if (effectiveTitle.length < 3 || description.trim().length < 3) {
      setError('Please enter a short description of your complaint.');
      return;
    }

    setSubmitting(true);
    try {
      const geo =
        geoState?.verified && geoState.geofenceToken
          ? geoState
          : await verifyInsideHostel('complaint');

      setGeoState(geo);
      if (!geo.verified || !geo.geofenceToken) {
        setError(
          geo.error ||
            'Blocked: Complaints can only be submitted when inside MANUU Girls Hostel.'
        );
        setSubmitting(false);
        return;
      }

      const complaintId = `CMP_${Date.now()}_${profile.uid.slice(0, 6)}`;
      try {
        await setDoc(doc(db, 'complaints', complaintId), {
          complaintId,
          studentUid: profile.uid,
          studentName: profile.displayName,
          rollNumber: profile.rollNumber,
          phone: profile.phone || '',
          hostelBlock,
          floor: profile.floor || 'Floor 1',
          roomNumber: profile.roomNumber,
          category,
          priority,
          title: effectiveTitle.slice(0, 140),
          description: description.trim().slice(0, 1500),
          status: 'open',
          wardenNote: '',
          geoVerified: true,
          verifiedLat: geo.verifiedLat ?? 17.42676,
          verifiedLng: geo.verifiedLng ?? 78.36025,
          verifiedDistanceMeters: geo.distanceMeters ?? 0,
          verificationMethod: geo.verificationMethod ?? 'gps-geofence',
          geofenceToken: geo.geofenceToken,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `complaints/${complaintId}`);
      }

      setTitle('');
      setDescription('');
      setPriority('Normal');
      setSuccessMsg(`Complaint submitted (${geo.distanceMeters}m inside hostel).`);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit complaint.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEscalatePriority = async (c: Complaint) => {
    if (c.status !== 'open' || c.priority === 'Emergency') return;
    try {
      await updateDoc(doc(db, 'complaints', c.complaintId), {
        priority: 'Urgent',
        updatedAt: serverTimestamp(),
      });
      onChanged();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `complaints/${c.complaintId}`);
    }
  };

  const filtered =
    filterStatus === 'all' ? complaints : complaints.filter((c) => c.status === filterStatus);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <form
        onSubmit={handleSubmit}
        className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 space-y-4 shadow-xs"
      >
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <MessageSquareWarning className="w-4 h-4 text-purple-700" />
            <h2 className="text-base font-bold text-slate-900">New Complaint</h2>
          </div>
          <button
            type="button"
            onClick={handleQuickGpsCheck}
            disabled={verifyingGeo}
            className="inline-flex items-center gap-1 text-xs font-medium text-purple-700 hover:underline whitespace-nowrap"
          >
            <LocateFixed className="w-3.5 h-3.5" />
            <span>
              {verifyingGeo
                ? 'Checking GPS...'
                : geoState?.verified
                ? `Inside (${geoState.distanceMeters}m)`
                : 'Check GPS'}
            </span>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as ComplaintCategory)}
              className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-purple-700"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Priority</label>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as ComplaintPriority)}
              className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-purple-700"
            >
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Subject (Optional)
          </label>
          <input
            type="text"
            maxLength={140}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={`Room ${profile.roomNumber} (${profile.floor || hostelBlock})`}
            className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-700"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
          <textarea
            required
            rows={4}
            maxLength={1500}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe the issue in your room or floor..."
            className="w-full rounded-xl border border-slate-300 p-3 text-sm focus:outline-none focus:ring-2 focus:ring-purple-700"
          />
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
          type="submit"
          disabled={submitting}
          className="w-full min-h-[44px] rounded-xl bg-purple-700 px-4 text-sm font-semibold text-white hover:bg-purple-800 disabled:opacity-60 transition-colors"
        >
          {submitting ? 'Verifying Hostel & Submitting...' : 'Submit Complaint'}
        </button>
      </form>

      <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-slate-100">
          <h3 className="text-base font-bold text-slate-900">
            Your Complaints ({filtered.length})
          </h3>

          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl self-start">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'open', label: 'Pending' },
                { id: 'in-progress', label: 'In Progress' },
                { id: 'resolved', label: 'Solved' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilterStatus(item.id)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                  filterStatus === item.id
                    ? 'bg-white text-purple-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-500">
            No complaints yet. Complaints submitted inside the hostel appear here.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 max-h-[460px] overflow-y-auto">
            {filtered.map((c) => (
              <article key={c.complaintId} className="py-3.5 first:pt-3.5 last:pb-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs text-slate-500 tabular-nums">
                    <span className="font-semibold text-slate-900">{c.category}</span>
                    <span aria-hidden="true">·</span>
                    <span>{c.priority}</span>
                  </div>
                  <span
                    className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      c.status === 'resolved'
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                        : c.status === 'in-progress'
                        ? 'bg-amber-50 text-amber-700 border border-amber-200'
                        : 'bg-purple-50 text-purple-800 border border-purple-200'
                    }`}
                  >
                    {statusLabel(c.status)}
                  </span>
                </div>

                <p className="mt-1 text-sm font-medium text-slate-900">{c.title}</p>
                <p className="mt-0.5 text-xs text-slate-600 leading-relaxed">{c.description}</p>

                {c.wardenNote && (
                  <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                    <span className="font-semibold text-slate-900">Remarks:</span> {c.wardenNote}
                  </div>
                )}

                {c.status === 'open' && c.priority === 'Normal' && (
                  <button
                    type="button"
                    onClick={() => handleEscalatePriority(c)}
                    className="mt-2 text-xs font-medium text-purple-700 hover:underline"
                  >
                    Mark Urgent
                  </button>
                )}
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
