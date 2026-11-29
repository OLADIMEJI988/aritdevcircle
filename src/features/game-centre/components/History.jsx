import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Crown, History as HistoryIcon } from 'lucide-react';
import { Card, EmptyState } from './ui';
import { ROUTES } from '../config';
import { formatDayLabel, formatDuration } from '../lib/time';

function Mine({ mine, signedIn }) {
  if (!signedIn) return <span className="text-[#7d7d7d]">Sign in to see</span>;
  if (!mine) return <span className="text-[#7d7d7d]">Didn't play</span>;
  if (mine.status === 'expired') return <span className="text-[#BBBABA]">Timed out</span>;
  if (mine.status === 'invalid') return <span className="text-[#BBBABA]">Not valid</span>;
  return (
    <span className="text-white">
      <span className="exo tabular-nums">{mine.score}/{mine.total}</span>
      {mine.qualified ? <> · <span className="exo tabular-nums">{formatDuration(mine.durationMs)}</span> · <span className="font-medium text-[#fc4f7b]">#{mine.rank}</span></> : <span className="text-[#9a9a9a]"> · not ranked</span>}
    </span>
  );
}

/** Real, closed challenges only (from the database). */
export default function History({ rows, signedIn }) {
  if (!rows.length) {
    return (
      <Card>
        <EmptyState compact icon={HistoryIcon} title="No previous challenges yet">
          Once a challenge has closed, its results and leaderboard will be kept here.
        </EmptyState>
      </Card>
    );
  }
  return (
    <Card className="divide-y divide-[#262626] overflow-hidden">
      {rows.map((r) => (
        <div key={r.challenge.id} className="flex flex-col gap-2 px-4 py-4 transition hover:bg-white/[0.02] sm:flex-row sm:items-center sm:gap-4">
          <div className="shrink-0 sm:w-[170px]">
            <p className="font-medium text-white">{formatDayLabel(r.challenge.challengeDate)}</p>
            <p className="truncate text-[13px] text-[#9a9a9a]">{r.challenge.title}</p>
          </div>
          <div className="flex-1 text-[14px]">
            <p className="text-[11px] uppercase tracking-wider text-[#7d7d7d]">Your result</p>
            <Mine mine={r.mine} signedIn={signedIn} />
          </div>
          <div className="min-w-0 flex-1 text-[14px]">
            <p className="text-[11px] uppercase tracking-wider text-[#7d7d7d]">Winner</p>
            {r.winner
              ? <p className="flex items-center gap-1.5 truncate text-[#E3E3E3]"><Crown size={13} className="shrink-0 text-[#fc4f7b]" aria-hidden="true" /><span className="truncate">{r.winner.name}</span> <span className="exo tabular-nums text-[#9a9a9a]">{formatDuration(r.winner.durationMs)}</span></p>
              : <span className="text-[#7d7d7d]">No ranked players</span>}
          </div>
          <div className="flex shrink-0 gap-4 text-[14px]">
            {r.mine && <Link to={ROUTES.results(r.challenge.id)} className="text-[#BBBABA] underline-offset-4 hover:text-white hover:underline">Results</Link>}
            <Link to={ROUTES.leaderboard(r.challenge.id)} className="inline-flex items-center text-[#fc4f7b] underline-offset-4 hover:underline">Leaderboard <ChevronRight size={15} aria-hidden="true" /></Link>
          </div>
        </div>
      ))}
    </Card>
  );
}
