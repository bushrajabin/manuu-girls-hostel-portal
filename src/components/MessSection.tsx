import React, { useState } from 'react';
import { doc, runTransaction, serverTimestamp } from 'firebase/firestore';
import { Star, Utensils } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { FoodFeedback, HostelBlock, MealType, MessStats, UserProfile } from '../types';

interface Props {
  profile: UserProfile;
  myFeedback: FoodFeedback[];
  todayStats: MessStats | null;
  onSubmitted: () => void;
}

const MEALS: MealType[] = ['Breakfast', 'Lunch', 'Evening Tea', 'Dinner'];

export const MessSection: React.FC<Props> = ({
  profile,
  myFeedback,
  todayStats,
  onSubmitted,
}) => {
  const [mealType, setMealType] = useState<MealType>('Lunch');
  const [rating, setRating] = useState<number>(4);
  const [hygieneRating, setHygieneRating] = useState<number>(4);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const todayIso = new Date().toISOString().slice(0, 10);
  const hostelBlock: HostelBlock =
    profile.hostelBlock === 'Administration' ? 'Qurratul Ain' : profile.hostelBlock;

  const handleSubmitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setSubmitting(true);

    const mealSlug = mealType.replace(/\s+/g, '_');
    const feedbackId = `${todayIso}_${mealSlug}_${profile.uid}`;
    const feedbackRef = doc(db, 'food_feedback', feedbackId);
    const statsRef = doc(db, 'mess_stats', todayIso);

    try {
      await runTransaction(db, async (tx) => {
        const existingFeedback = await tx.get(feedbackRef);
        if (existingFeedback.exists()) {
          throw new Error(`You already submitted feedback for ${mealType} today.`);
        }

        const statsSnap = await tx.get(statsRef);
        if (!statsSnap.exists()) {
          tx.set(statsRef, {
            date: todayIso,
            totalReviews: 1,
            sumRating: rating,
            sumHygiene: hygieneRating,
            updatedAt: serverTimestamp(),
          });
        } else {
          const prev = statsSnap.data() as MessStats;
          tx.update(statsRef, {
            totalReviews: prev.totalReviews + 1,
            sumRating: prev.sumRating + rating,
            sumHygiene: prev.sumHygiene + hygieneRating,
            updatedAt: serverTimestamp(),
          });
        }

        tx.set(feedbackRef, {
          feedbackId,
          date: todayIso,
          mealType,
          hostelBlock,
          studentUid: profile.uid,
          studentName: profile.displayName,
          rollNumber: profile.rollNumber,
          rating,
          hygieneRating,
          comment: comment.trim().slice(0, 600),
          geoVerified: true,
          createdAt: serverTimestamp(),
        });
      });

      setComment('');
      setSuccessMsg(`Thank you! Your ${mealType} feedback was saved.`);
      onSubmitted();
    } catch (err) {
      if (err instanceof Error && err.message.includes('already submitted')) {
        setError(err.message);
      } else {
        try {
          handleFirestoreError(err, OperationType.WRITE, `food_feedback/${feedbackId}`);
        } catch (wrapped) {
          setError(wrapped instanceof Error ? wrapped.message : 'Could not save food feedback.');
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  const avgTaste =
    todayStats && todayStats.totalReviews > 0
      ? (todayStats.sumRating / todayStats.totalReviews).toFixed(1)
      : '—';
  const avgHygiene =
    todayStats && todayStats.totalReviews > 0
      ? (todayStats.sumHygiene / todayStats.totalReviews).toFixed(1)
      : '—';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <form
        onSubmit={handleSubmitFeedback}
        className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
      >
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Utensils className="w-4 h-4 text-purple-700" />
            <h2 className="text-base font-bold text-slate-900">Food Feedback</h2>
          </div>
          <span className="text-xs text-slate-500 tabular-nums">
            Today: Taste {avgTaste}/5 · Hygiene {avgHygiene}/5
          </span>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1.5">Meal</label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 bg-slate-100 p-1 rounded-xl">
            {MEALS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMealType(m)}
                className={`min-h-[38px] px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                  mealType === m
                    ? 'bg-white text-purple-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Taste ({rating}/5)
            </label>
            <div className="flex items-center gap-1.5">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setRating(n)}
                  className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border transition-colors ${
                    n <= rating
                      ? 'border-amber-400 bg-amber-50 text-amber-600'
                      : 'border-slate-200 bg-white text-slate-300'
                  }`}
                  aria-label={`Rate taste ${n} out of 5`}
                >
                  <Star className="w-4 h-4 fill-current" />
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Hygiene ({hygieneRating}/5)
            </label>
            <div className="flex items-center gap-1.5">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setHygieneRating(n)}
                  className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border transition-colors ${
                    n <= hygieneRating
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                      : 'border-slate-200 bg-white text-slate-300'
                  }`}
                  aria-label={`Rate hygiene ${n} out of 5`}
                >
                  <Star className="w-4 h-4 fill-current" />
                </button>
              ))}
            </div>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1.5">
            Remarks (Optional)
          </label>
          <textarea
            rows={3}
            maxLength={600}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Share feedback on food quality or hygiene..."
            className="w-full rounded-xl border border-slate-300 p-3 text-sm focus:outline-none focus:ring-2 focus:ring-purple-700"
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
          className="w-full min-h-[44px] rounded-xl bg-purple-700 px-4 text-sm font-semibold text-white hover:bg-purple-800 disabled:opacity-60 transition-colors"
        >
          {submitting ? 'Submitting...' : 'Submit Food Feedback'}
        </button>
      </form>

      <div className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-6">
        <h3 className="text-base font-bold text-slate-900 pb-3 border-b border-slate-100">
          Your Recent Reviews
        </h3>
        {myFeedback.length === 0 ? (
          <p className="py-10 text-center text-sm text-slate-500">No food reviews submitted yet.</p>
        ) : (
          <div className="divide-y divide-slate-100 max-h-[380px] overflow-y-auto">
            {myFeedback.map((fb) => (
              <div key={fb.feedbackId} className="py-3 text-xs">
                <div className="flex items-center justify-between text-slate-500 tabular-nums">
                  <span className="font-semibold text-slate-900">
                    {fb.mealType} · {fb.date}
                  </span>
                  <span className="font-semibold text-purple-800">
                    Taste {fb.rating}/5 · Hygiene {fb.hygieneRating}/5
                  </span>
                </div>
                {fb.comment && <p className="mt-1 text-slate-600">{fb.comment}</p>}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
