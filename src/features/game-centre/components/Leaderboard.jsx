import React from 'react';
import { Crown, Timer } from 'lucide-react';
import { Avatar, Card } from './ui';
import { BUBBLE } from '../theme';
import { formatDuration } from '../lib/time';

function RankBadge({ rank, size = 36 }) {
  const top = rank <= 3;
  const style = { width: size, height: size };
  if (rank === 1) return <span style={{ ...style, background: BUBBLE }} className="inline-flex items-center justify-center rounded-full text-[#2a0a12] font-bold shrink-0">1</span>;
  if (rank === 2) return <span style={{ ...style, background: 'linear-gradient(180deg,#F4F4F5,#A1A1AA)' }} className="inline-flex items-center justify-center rounded-full text-[#18181b] font-bold shrink-0">2</span>;
  if (rank === 3) return <span style={{ ...style, background: 'linear-gradient(180deg,#F5D0B5,#B9774A)' }} className="inline-flex items-center justify-center rounded-full text-[#2b1606] font-bold shrink-0">3</span>;
  return <span style={style} className={`inline-flex items-center justify-center rounded-full border border-[#3a3a3a] text-[#CECECE] text-[14px] shrink-0 ${top ? '' : 'font-medium'}`}>{rank ?? '–'}</span>;
}

export function LeaderRow({ entry, compact = false }) {
  const first = entry.rank === 1;
  const medal = entry.rank != null && entry.rank <= 3;
  return (
    <li
      aria-label={`${entry.rank ? `Rank ${entry.rank}, ` : ''}${entry.name}${entry.isYou ? ' (you)' : ''}, ${formatDuration(entry.durationMs)}`}
      className={`flex min-w-0 items-center gap-2 rounded-xl border px-2 xsm:gap-3 xsm:px-3 ${compact ? 'py-2' : 'py-3'} transition
        ${entry.isYou ? 'border-[#fc4f7b] bg-[#fc4f7b]/10 shadow-[0_0_8px_rgba(255,79,118,0.35)]' : first ? 'border-[#fc4f7b]/60 bg-[#fc4f7b]/[0.06]' : medal ? 'border-[#3a3a3a] bg-white/[0.03]' : 'border-transparent hover:bg-white/[0.03]'}`}
    >
      <RankBadge rank={entry.rank} size={compact ? 32 : 38} />
      <Avatar name={entry.name} url={entry.avatarUrl} size={compact ? 34 : 42} ring={first} />
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 items-center gap-1.5 text-white xsm:gap-2">
          <span className="min-w-0 truncate font-medium">{entry.name}</span>
          {first && <Crown size={16} className="hidden shrink-0 text-[#fc4f7b] xsm:block" aria-label="Leader" />}
          {entry.isYou && <span className="rounded-full bg-[#fc4f7b] px-2 py-[1px] text-[11px] font-semibold text-white shrink-0">You</span>}
        </p>
        {!compact && entry.rank != null && <p className="truncate text-[12px] text-[#9a9a9a]">{entry.score}/{entry.total} correct</p>}
        {entry.rank == null && <p className="truncate text-[12px] text-[#9a9a9a]">{entry.status === 'expired' ? 'Timed out' : entry.status === 'invalid' ? 'Not valid' : `${entry.score}/${entry.total} correct · not ranked`}</p>}
      </div>
      <p className="exo tabular-nums flex shrink-0 items-center gap-1 text-[15px] text-white xsm:gap-1.5 xsm:text-[17px] lg:text-[18px]">
        {entry.durationMs != null && <Timer size={14} className="hidden text-[#fc4f7b] min-[340px]:block" aria-hidden="true" />}
        {entry.durationMs != null ? formatDuration(entry.durationMs) : '—'}
      </p>
    </li>
  );
}

/** Ranked list. `you` is appended (after a divider) when they are ranked outside the shown rows. */
export function LeaderList({ entries, you, compact = false, empty = 'No perfect scores yet. Be the first on the board.' }) {
  if (!entries.length) {
    return <p className="rounded-xl border border-dashed border-[#3a3a3a] px-4 py-8 text-center text-[#BBBABA]">{empty}</p>;
  }
  const youShown = you && entries.some((e) => e.userId === you.userId);
  return (
    <ol className="space-y-1.5">
      {entries.map((e) => <LeaderRow key={e.userId} entry={e} compact={compact} />)}
      {you && !youShown && (
        <>
          <li aria-hidden="true" className="text-center text-[#6b6b6b] leading-3 tracking-[0.4em]">···</li>
          <LeaderRow entry={you} compact={compact} />
        </>
      )}
    </ol>
  );
}

/** Top-3 podium for the full leaderboard page. */
export function Podium({ entries }) {
  if (!entries.length) return null;
  // visual order: 2nd, 1st, 3rd
  const order = [entries[1], entries[0], entries[2]];
  const heights = ['pt-8', 'pt-0', 'pt-12'];
  return (
    <div className="grid grid-cols-3 items-end gap-2 sm:gap-4 max-w-[640px] mx-auto mb-8" aria-label="Top three">
      {order.map((e, i) => {
        if (!e) return <div key={`empty-${i}`} />;
        const first = e.rank === 1;
        return (
          <div key={e.userId} className={heights[i]}>
            <Card feature={first} className={`${first ? '' : ''} text-center px-2 sm:px-4 py-4 sm:py-5 ${e.isYou ? 'ring-2 ring-[#fc4f7b]' : ''}`}>
              <div className="flex flex-col items-center gap-2">
                {first ? <Crown size={22} className="text-[#fc4f7b]" aria-hidden="true" /> : <span className="h-[22px]" />}
                <Avatar name={e.name} url={e.avatarUrl} size={first ? 64 : 52} ring={first} />
                <RankBadge rank={e.rank} size={28} />
                <p className="w-full truncate text-white text-[14px] sm:text-[16px] font-medium">{e.name}{e.isYou ? ' (you)' : ''}</p>
                <p className="exo tabular-nums text-[#fc4f7b] text-[17px] sm:text-[20px]">{formatDuration(e.durationMs)}</p>
              </div>
            </Card>
          </div>
        );
      })}
    </div>
  );
}
