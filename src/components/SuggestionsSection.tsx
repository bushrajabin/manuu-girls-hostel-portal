import React, { useState } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { Lightbulb } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { HostelBlock, Suggestion, SuggestionTopic, UserProfile } from '../types';

interface Props {
  profile: UserProfile;
  suggestions: Suggestion[];
  onSubmitted: () => void;
}

const TOPICS: SuggestionTopic[] = [
  'Hostel Facilities',
  'Mess & Dining',
  'WiFi & Study',
  'Security & Rules',
  'Other',
];

export const SuggestionsSection: React.FC<Props> = ({
  profile,
  suggestions,
  onSubmitted,
}) => {
  const [topic, setTopic] = useState<SuggestionTopic>('Hostel Facilities');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const hostelBlock: HostelBlock =
    profile.hostelBlock === 'Administration' ? 'Qurratul Ain' : profile.hostelBlock;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    if (message.trim().length < 5) {
      setError('Please write at least 5 characters for your suggestion.');
      return;
    }

    setSubmitting(true);
    const suggestionId = `SUG_${Date.now()}_${profile.uid.slice(0, 6)}`;
    try {
      await setDoc(doc(db, 'suggestions', suggestionId), {
        suggestionId,
        studentUid: profile.uid,
        studentName: profile.displayName,
        rollNumber: profile.rollNumber,
        hostelBlock,
        roomNumber: profile.roomNumber,
        topic,
        message: message.trim().slice(0, 1200),
        status: 'new',
        wardenReply: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setMessage('');
      setSuccessMsg('Thank you! Your suggestion has been sent to the Hostel Warden.');
      onSubmitted();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, `suggestions/${suggestionId}`);
      } catch (wrapped) {
        setError(wrapped instanceof Error ? wrapped.message : 'Unable to submit suggestion.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <form
        onSubmit={handleSubmit}
        className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
      >
        <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
          <Lightbulb className="w-4 h-4 text-purple-700" />
          <h2 className="text-lg font-bold text-slate-900">Hostel Suggestion Box</h2>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1.5">Topic</label>
          <select
            value={topic}
            onChange={(e) => setTopic(e.target.value as SuggestionTopic)}
            className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-purple-700"
          >
            {TOPICS.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1.5">
            Your Suggestion
          </label>
          <textarea
            required
            rows={4}
            maxLength={1200}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Share ideas to improve hostel life, mess quality, or study rooms..."
            className="w-full rounded-xl border border-slate-300 p-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-700"
          />
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
            {error}
          </div>
        )}
        {successMsg && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
            {successMsg}
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full min-h-[46px] rounded-xl bg-purple-700 px-4 text-sm font-semibold text-white hover:bg-purple-800 disabled:opacity-60 transition-colors"
        >
          {submitting ? 'Submitting...' : 'Submit Suggestion'}
        </button>
      </form>

      <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6">
        <h3 className="text-base font-semibold text-slate-900 pb-4 border-b border-slate-100">
          Your Submitted Suggestions
        </h3>
        {suggestions.length === 0 ? (
          <p className="py-10 text-center text-sm text-slate-500">
            No suggestions submitted yet. Share constructive feedback directly with the Warden.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {suggestions.map((s) => (
              <div key={s.suggestionId} className="py-4">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="font-semibold text-slate-900">{s.topic}</span>
                  <span className="capitalize font-semibold text-purple-800">{s.status}</span>
                </div>
                <p className="mt-1.5 text-sm text-slate-700">{s.message}</p>
                {s.wardenReply && (
                  <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                    <span className="font-semibold text-slate-900">Warden Reply:</span>{' '}
                    {s.wardenReply}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
