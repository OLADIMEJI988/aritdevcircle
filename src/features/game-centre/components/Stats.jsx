import React from 'react';
import { Flame, Target, Timer, CalendarCheck } from 'lucide-react';
import { Card } from './ui';
import { formatDuration } from '../lib/time';

function Stat({ icon: Icon, label, value, accent }) {
  return (
    <div className="rounded-xl border border-[#313131] bg-black/30 p-3.5">
      <div className="flex items-center gap-2 text-[12px] uppercase tracking-wider text-[#9a9a9a]"><Icon size={14} className={accent ? 'text-[#fc4f7b]' : ''} aria-hidden="true" />{label}</div>
      <p className="exo tabular-nums mt-1.5 text-[24px] text-white">{value}</p>
    </div>
  );
}

const DOT = {
  perfect: 'bg-[#fc4f7b] border-[#fc4f7b]',
  played: 'bg-[#fc4f7b]/30 border-[#fc4f7b]/60',
  missed: 'bg-transparent border-[#3a3a3a]',
  open: 'bg-transparent border-[#fc4f7b] border-dashed',
};
const DOT_LABEL = { perfect: 'perfect score', played: 'played', missed: 'missed', open: 'open now' };

const ZERO = { streak: 0, played: 0, perfect: 0, bestTimeMs: null, bestStreak: 0 };

export function StatsCard({ stats: raw, form, hasPlayer }) {
  const stats = raw || ZERO;
  return (
    <Card className="p-5">
      <h3 className="text-white text-[18px] font-medium tracking-wide mb-4">Your performance</h3>
      <div className="grid grid-cols-2 gap-3">
        <Stat icon={Flame} accent label="Streak" value={stats.streak} />
        <Stat icon={CalendarCheck} label="Played" value={stats.played} />
        <Stat icon={Target} label="Perfect scores" value={stats.perfect} />
        <Stat icon={Timer} label="Best time" value={stats.bestTimeMs != null ? formatDuration(stats.bestTimeMs) : '—'} />
      </div>
      <div className="mt-5">
        <p className="text-[12px] uppercase tracking-wider text-[#9a9a9a] mb-2">Recent challenges</p>
        {form.length ? (
          <ul className="flex gap-1.5">
            {form.map((d, i) => (
              <li key={d.challengeId} className="flex-1" title={DOT_LABEL[d.state]}>
                <span className={`block h-6 rounded-md border ${DOT[d.state]}`} />
                <span className="sr-only">Challenge {i + 1}: {DOT_LABEL[d.state]}</span>
              </li>
            ))}
          </ul>
        ) : <p className="rounded-xl border border-dashed border-[#3a3a3a] px-3 py-3 text-[13px] text-[#7d7d7d]">Your results will appear here once challenges are published.</p>}
        <div className="mt-2 flex items-center justify-between text-[11px] text-[#7d7d7d]">
          <span>{stats.bestStreak > 0 ? `Best streak: ${stats.bestStreak} day${stats.bestStreak === 1 ? '' : 's'}` : (hasPlayer ? 'Play to build a streak' : 'Sign in to track your streak')}</span>
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-[#fc4f7b]" /> perfect</span>
        </div>
      </div>
    </Card>
  );
}
