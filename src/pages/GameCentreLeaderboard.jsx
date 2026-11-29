import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Trophy } from 'lucide-react';
import { Button, Card, EmptyState, ErrorNote, Eyebrow, Skeleton } from '../features/game-centre/components/ui';
import Dropdown from '../features/game-centre/components/Dropdown';
import { LeaderList, Podium } from '../features/game-centre/components/Leaderboard';
import { gameApi } from '../features/game-centre/api';
import { useAsync } from '../features/game-centre/hooks';
import { usePlayer } from '../features/game-centre/hooks';
import { ROUTES } from '../features/game-centre/config';
import { formatDayLabel, formatDuration } from '../features/game-centre/lib/time';

const LIFE = { live: 'Live now', closed: 'Closed' };

function Board({ challengeId }) {
  const { player } = usePlayer();
  const [showAll, setShowAll] = useState(false);
  const { data, error, loading, reload } = useAsync(() => gameApi.getLeaderboard(challengeId), [challengeId, player?.id]);
  if (error) return <ErrorNote error={error} onRetry={reload} />;
  if (loading && !data) return <Skeleton className="h-[420px]" />;
  const isLive = data.challenge.lifecycle === 'live';

  return (
    <>
      <div className="mb-6 text-center">
        <p className="text-[13px] uppercase tracking-[0.2em] text-[#fc4f7b]">{isLive ? "Today's challenge" : formatDayLabel(data.challenge.challengeDate, { long: true })} · {data.challenge.topic}</p>
        <p className="mt-1 text-[22px] font-medium text-white">{data.challenge.title}</p>
        <p className="mt-1 text-[14px] text-[#9a9a9a]">{data.qualifiedCount} ranked · {data.participantCount} finished{isLive ? ' so far' : ''}</p>
      </div>

      {data.you && (
        <Card feature className="mb-8 px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[12px] uppercase tracking-wider text-[#fc4f7b]">Your position</p>
              <p className="text-[22px] font-semibold text-white">
                {data.you.rank ? <>#{data.you.rank} <span className="text-[15px] font-normal text-[#BBBABA]">of {data.qualifiedCount} ranked</span></>
                  : <span className="text-[16px] font-medium text-[#E3E3E3]">Not ranked · {data.you.status === 'expired' ? 'timed out' : data.you.status === 'invalid' ? 'not valid' : `${data.you.score}/${data.you.total} correct`}</span>}
              </p>
            </div>
            {data.you.durationMs != null && <p className="exo tabular-nums text-[26px] text-white">{formatDuration(data.you.durationMs)}</p>}
          </div>
        </Card>
      )}
      {!data.you && isLive && (
        <Card className="mb-8 flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <p className="text-[#E3E3E3]">{player ? "You're not on this leaderboard yet." : 'Sign in to play and appear on the leaderboard.'}</p>
          <Button to={ROUTES.home} size="sm">{player ? "Play today's challenge" : 'Go to Game Centre'}</Button>
        </Card>
      )}

      {data.participantCount === 0 ? (
        <Card><EmptyState icon={Trophy} title="No results yet">{isLive ? 'Nobody has finished this challenge yet. Be the first on the board.' : 'Nobody finished this challenge.'}</EmptyState></Card>
      ) : (
        <>
          <Podium entries={data.ranked.slice(0, 3)} />
          <Card className="p-3 sm:p-5">
            <LeaderList entries={showAll ? data.ranked : data.ranked.slice(0, 10)} you={data.you && data.you.rank ? data.you : null} empty="No perfect scores yet. Only attempts with every answer correct are ranked." />
            {data.ranked.length > 10 && (
              <div className="mt-4 text-center"><Button variant="ghost" size="sm" onClick={() => setShowAll((v) => !v)}>{showAll ? 'Show top 10' : `Show all ${data.ranked.length} ranked players`}</Button></div>
            )}
          </Card>
        </>
      )}

      {data.unranked.length > 0 && (
        <details className="group mt-6">
          <summary className="flex cursor-pointer list-none items-center justify-between rounded-2xl border border-[#313131] bg-[#141414]/80 px-5 py-3 text-[#E3E3E3] transition hover:border-[#fc4f7b]">
            <span>Finished without a perfect score <span className="text-[#9a9a9a]">({data.unranked.length})</span></span>
            <span aria-hidden="true" className="transition group-open:rotate-180">⌄</span>
          </summary>
          <div className="mt-3"><LeaderList compact entries={data.unranked.slice(0, 50)} /></div>
          <p className="mt-2 text-[12px] text-[#7d7d7d]">These attempts are shown for transparency but aren't ranked, so a quick wrong answer can never beat a correct one.</p>
        </details>
      )}
    </>
  );
}

export default function GameCentreLeaderboard() {
  const { challengeId: param } = useParams();
  const navigate = useNavigate();
  const { data: list, error, loading, reload } = useAsync(() => gameApi.listChallenges(), []);

  const options = useMemo(() => (list || []).map((c) => ({
    value: c.id,
    label: c.lifecycle === 'live' ? `Today · ${c.title}` : `${formatDayLabel(c.challengeDate)} · ${c.title}`,
    hint: `${LIFE[c.lifecycle] || ''}${c.participants ? ` · ${c.participants} finished` : ''}`.replace(/^ · /, ''),
  })), [list]);

  const current = list && list.length ? (param && list.find((c) => c.id === param) ? param : list[0].id) : null;
  const go = (id) => navigate(ROUTES.leaderboard(id));

  return (
    <div className="mx-auto max-w-[860px] px-5 pt-8 md:px-10 lg:pt-12">
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }} className="mb-8 text-center">
        <Eyebrow>Game Centre</Eyebrow>
        <h1 className="mt-4 text-[38px] font-semibold tracking-wide text-[#E3E3E3] xsm:max-lg:text-5xl lg:text-[56px]">Leaderboard</h1>
        <p className="mx-auto mt-3 max-w-[520px] leading-7 text-[#CECECE]">Perfect scores only, ranked by fastest completion time. Ties go to the earliest submission.</p>
      </motion.div>

      {error ? <ErrorNote error={error} onRetry={reload} /> : loading && !list ? <Skeleton className="h-[420px]" /> : !list.length ? (
        <Card><EmptyState icon={Trophy} title="No leaderboards yet" action={<Button to={ROUTES.home} variant="outline">Back to Game Centre</Button>}>
          A leaderboard appears once an admin publishes a challenge and it opens. Nothing has been played yet.
        </EmptyState></Card>
      ) : (
        <>
          <div className="mx-auto mb-8 max-w-[520px]">
            <Dropdown label="Choose a challenge" value={current} onChange={go} options={options} />
          </div>
          <Board key={current} challengeId={current} />
          <p className="mt-8 text-center text-[12px] text-[#7d7d7d]"><Link to={ROUTES.home} className="underline underline-offset-4 hover:text-white">Back to Game Centre</Link></p>
        </>
      )}
    </div>
  );
}
