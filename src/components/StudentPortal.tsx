import React from 'react';
import { CalendarCheck, Lightbulb, MessageSquareWarning, Utensils } from 'lucide-react';
import type {
  AttendanceRecord,
  Complaint,
  FoodFeedback,
  MessStats,
  Suggestion,
  UserProfile,
} from '../types';
import { AttendanceSection } from './AttendanceSection';
import { ComplaintsSection } from './ComplaintsSection';
import { MessSection } from './MessSection';
import { SuggestionsSection } from './SuggestionsSection';

export type StudentTabId = 'complaints' | 'attendance' | 'mess' | 'suggestions';

interface Props {
  profile: UserProfile;
  activeTab: StudentTabId;
  onChangeTab: (tab: StudentTabId) => void;
  attendanceRecords: AttendanceRecord[];
  todayAttendance: AttendanceRecord | null;
  complaints: Complaint[];
  suggestions: Suggestion[];
  myFoodFeedback: FoodFeedback[];
  messStats: MessStats | null;
  onRefresh: () => void;
}

export const StudentPortal: React.FC<Props> = ({
  profile,
  activeTab,
  onChangeTab,
  attendanceRecords,
  todayAttendance,
  complaints,
  suggestions,
  myFoodFeedback,
  messStats,
  onRefresh,
}) => {
  const openComplaints = complaints.filter((c) => c.status !== 'resolved').length;

  const tabs: { id: StudentTabId; label: string; icon: typeof MessageSquareWarning }[] = [
    { id: 'complaints', label: 'Complaints', icon: MessageSquareWarning },
    { id: 'attendance', label: 'Attendance', icon: CalendarCheck },
    { id: 'mess', label: 'Food Feedback', icon: Utensils },
    { id: 'suggestions', label: 'Suggestions', icon: Lightbulb },
  ];

  return (
    <div className="space-y-5">
      {/* Compact Student Summary Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl px-5 py-4 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-base sm:text-lg font-bold text-slate-900">
            {profile.displayName}
          </h1>
          <p className="text-xs text-slate-600 mt-0.5 tabular-nums">
            Roll {profile.rollNumber} · {profile.hostelBlock} · Room {profile.roomNumber}
            {profile.floor ? ` (${profile.floor})` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
          <span
            className={`inline-flex items-center rounded-full px-3 py-1 font-semibold border ${
              todayAttendance
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-amber-50 text-amber-700 border-amber-200'
            }`}
          >
            Today: {todayAttendance ? todayAttendance.status : 'Pending'}
          </span>

          <span className="inline-flex items-center rounded-full px-3 py-1 font-semibold bg-purple-50 text-purple-800 border border-purple-200">
            Open Complaints: {openComplaints}
          </span>
        </div>
      </div>

      {/* Clean Pill Tabs */}
      <div className="flex items-center justify-center sm:justify-start flex-wrap gap-2">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeTab(tab.id)}
              className={`min-h-[40px] inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 border ${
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

      {activeTab === 'complaints' && (
        <ComplaintsSection
          profile={profile}
          complaints={complaints}
          onChanged={onRefresh}
        />
      )}

      {activeTab === 'attendance' && (
        <AttendanceSection
          profile={profile}
          records={attendanceRecords}
          todayRecord={todayAttendance}
          onRecorded={onRefresh}
        />
      )}

      {activeTab === 'mess' && (
        <MessSection
          profile={profile}
          myFeedback={myFoodFeedback}
          todayStats={messStats}
          onSubmitted={onRefresh}
        />
      )}

      {activeTab === 'suggestions' && (
        <SuggestionsSection
          profile={profile}
          suggestions={suggestions}
          onSubmitted={onRefresh}
        />
      )}
    </div>
  );
};
