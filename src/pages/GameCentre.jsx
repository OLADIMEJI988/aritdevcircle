import React, { useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowRight, CalendarClock, CheckCircle2, Clock, Crown, ListChecks, Timer, Trophy, Users, Zap } from 'lucide-react';
import { Avatar, Button, Card, EmptyState, Eyebrow, ErrorNote, SectionTitle, Skeleton, StatusPill } from '../features/game-centre/components/ui';
import { LeaderList } from '../features/game-centre/components/Leaderboard';
import { StatsCard } from '../features/game-centre/components/Stats';
import History from '../features/game-centre/components/History';
import { AuthForm } from '../features/game-centre/components/AuthForm';
import { gameApi } from '../features/game-centre/api';
import { usePlayer, useAsync, useNow } from '../features/game-centre/hooks';
import { ROUTES } from '../features/game-centre/config';
import { formatDateTime, formatDuration, formatMinutes, formatRemaining } from '../features/game-centre/lib/time';

/** Asks the backend again once a moment (start / close) has passed, so the card moves to its next state by itself. */
function useRefreshAt(targetMs, reload) {
  const now = useNow(1000);
  const last = useRef(0);
  useEffect(() => {
    if (targetMs && now >= targetMs && Date.now() - last.current > 3000) { last.current = Date.now(); reload(); }
  }, [now, targetMs, reload]);
  return now;
}

function Facts({ challenge }) {
  return (
    <ul className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-[14px] text-[#E3E3E3]">
      <li className="flex items-center gap-2"><ListChecks size={16} className="text-[#fc4f7b]" aria-hidden="true" />{challenge.questionCount} questions</li>
      <li className="flex items-center gap-2"><Timer size={16} className="text-[#fc4f7b]" aria-hidden="true" />Timed · max {formatMinutes(challenge.timeLimitSeconds)}</li>
      <li className="flex items-center gap-2"><Zap size={16} className="text-[#fc4f7b]" aria-hidden="true" />{challenge.maxAttempts === 1 ? 'One attempt' : `${challenge.maxAttempts} attempts`}</li>
    </ul>
  );
}

/** Today's challenge is published but its window hasn't opened: preview + countdown. */
function UpcomingCard({ data, onChanged }) {
  const { player } = usePlayer();
  const { challenge } = data.today;
  const now = useRefreshAt(challenge.startsAt, onChanged);
  const remaining = challenge.startsAt - now;
  return (
    <Card feature className="p-6 sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <StatusPill status="scheduled" />
        <p className="flex items-center gap-2 text-[14px] text-[#E3E3E3]">
          <Clock size={15} className="text-[#fc4f7b]" aria-hidden="true" />
          {remaining > 0 ? <>Starts in <span className="exo tabular-nums font-semibold">{formatRemaining(remaining)}</span></> : 'Starting…'}
        </p>
      </div>
      <p className="mt-6 text-[13px] uppercase tracking-[0.2em] text-[#fc4f7b]">Today's challenge · {challenge.topic}</p>
      <h2 className="mt-1 text-[30px] font-semibold leading-tight tracking-wide text-white sm:text-[40px]">{challenge.title}</h2>
      <p className="mt-3 max-w-[560px] leading-7 text-[#CECECE]">{challenge.description || `Answer all ${challenge.questionCount} questions correctly, as fast as you can.`}</p>
      <Facts challenge={challenge} />
      <p className="mt-4 text-[14px] text-[#BBBABA]">Opens {formatDateTime(challenge.startsAt)} · closes {formatDateTime(challenge.closesAt)}</p>
      <div className="mt-7">
        {player === undefined ? <Skeleton className="h-12 w-52" /> : !player ? (
          <div className="max-w-[520px] rounded-2xl border border-[#fc4f7b]/60 bg-black/40 p-5">
            <p className="mb-1 font-medium text-white">Get ready</p>
            <AuthForm onDone={onChanged} note="Sign in or create an account now so you can jump straight in when it opens." />
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-4">
            <Button size="lg" disabled aria-disabled="true">Opens soon</Button>
            <p className="text-[13px] text-[#BBBABA]">You're signed in. This page unlocks the moment the countdown ends.</p>
          </div>
        )}
      </div>
    </Card>
  );
}

/** Today's challenge has ended: keep it visible with a summary of what happened. */
function CompletedCard({ data }) {
  const { player } = usePlayer();
  const { challenge, summary, attempt, upcoming } = data.today;
  const you = data.leaderboard?.you || data.leaderboard?.youUnranked || null;
  const played = attempt && attempt.attemptsUsed > 0;
  const w = summary.winner;
  return (
    <Card feature className="p-6 sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <StatusPill status="ended" />
        <p className="flex items-center gap-2 text-[14px] text-[#E3E3E3]">
          <CheckCircle2 size={15} className="text-[#fc4f7b]" aria-hidden="true" /> Closed {formatDateTime(challenge.closesAt)}
        </p>
      </div>

      <p className="mt-6 text-[13px] uppercase tracking-[0.2em] text-[#fc4f7b]">Today's game has ended · {challenge.topic}</p>
      <h2 className="mt-1 text-[30px] font-semibold leading-tight tracking-wide text-white sm:text-[40px]">{challenge.title}</h2>
      <p className="mt-3 max-w-[560px] leading-7 text-[#CECECE]">{challenge.description || `${challenge.questionCount} questions, all answered correctly to qualify.`}</p>

      <ul className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-[14px] text-[#E3E3E3]">
        <li className="flex items-center gap-2"><ListChecks size={16} className="text-[#fc4f7b]" aria-hidden="true" />{challenge.questionCount} questions</li>
        <li className="flex items-center gap-2"><Timer size={16} className="text-[#fc4f7b]" aria-hidden="true" />Max {formatMinutes(challenge.timeLimitSeconds)} per attempt</li>
        <li className="flex items-center gap-2"><Clock size={16} className="text-[#fc4f7b]" aria-hidden="true" />Ran {formatDateTime(challenge.startsAt)} to {formatDateTime(challenge.closesAt)}</li>
        <li className="flex items-center gap-2"><Users size={16} className="text-[#fc4f7b]" aria-hidden="true" />{summary.participantCount} {summary.participantCount === 1 ? 'player' : 'players'}</li>
      </ul>

      {!summary.finalized && (
        <p className="mt-5 rounded-xl border border-amber-400/40 bg-amber-400/10 px-4 py-2.5 text-[13px] text-amber-200">
          Final results are still being confirmed: players who started before the close can still finish.
        </p>
      )}

      <div className="mt-6 rounded-2xl border border-[#3a3a3a] bg-black/40 p-4 sm:p-5">
        {w ? (
          <div className="flex flex-wrap items-center gap-4">
            <Avatar name={w.name} url={w.avatarUrl} size={52} ring />
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 text-[12px] uppercase tracking-wider text-[#9a9a9a]"><Crown size={14} className="text-[#fc4f7b]" aria-hidden="true" /> {summary.finalized ? 'Winner' : 'Leading'}</p>
              <p className="truncate text-[20px] font-semibold text-white">{w.name}</p>
            </div>
            <div className="text-right">
              <p className="text-[12px] uppercase tracking-wider text-[#9a9a9a]">Winning time</p>
              <p className="exo tabular-nums text-[24px] text-white">{formatDuration(w.durationMs)}</p>
            </div>
          </div>
        ) : (
          <p className="text-[14px] leading-6 text-[#BBBABA]">
            {summary.participantCount ? `${summary.participantCount} ${summary.participantCount === 1 ? 'player' : 'players'} took part, but nobody finished with a perfect score, so there's no winner.` : 'Nobody played this game.'}
          </p>
        )}
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-4">
        {player && played ? (
          <div className="rounded-2xl border border-emerald-400/40 bg-emerald-400/10 px-5 py-3 text-[14px]">
            <p className="font-medium text-emerald-300">You played this game</p>
            <p className="mt-0.5 text-[#E3E3E3]">
              {you?.rank ? <>Rank <span className="font-semibold text-[#fc4f7b]">#{you.rank}</span> · <span className="exo tabular-nums">{formatDuration(you.durationMs)}</span></> : you ? <span className="text-[#BBBABA]">{you.score}/{you.total} · not ranked</span> : 'Result recorded'}
            </p>
          </div>
        ) : player ? (
          <p className="text-[14px] text-[#BBBABA]">You didn't play this game.</p>
        ) : null}
        {player && played && <Button to={ROUTES.results(challenge.id)}>View your results</Button>}
        <Button to={ROUTES.leaderboard(challenge.id)} variant={player && played ? 'outline' : 'primary'}>Full leaderboard</Button>
      </div>

      {upcoming && (
        <p className="mt-6 border-t border-[#262626] pt-4 text-[14px] text-[#BBBABA]">
          Next up: <span className="text-white">{upcoming.title}</span>, opens {formatDateTime(upcoming.startsAt)}.
        </p>
      )}
    </Card>
  );
}

/** Shown only when no administrator has published a challenge for today. */
function NoChallenge({ upcoming }) {
  const now = useNow(1000);
  return (
    <Card feature className="p-6 sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <StatusPill status="closed" />
      </div>
      <EmptyState icon={CalendarClock} title="No challenge available today">
        {upcoming ? (
          <>
            <p>Nothing is open right now. The next challenge, <span className="text-white">{upcoming.title}</span>, opens on {formatDateTime(upcoming.startsAt)}
              {upcoming.startsAt > now && <> (in <span className="exo tabular-nums text-white">{formatRemaining(upcoming.startsAt - now)}</span>)</>}.</p>
          </>
        ) : (
          <p>The Circle admins haven't published a challenge for today. New challenges appear here as soon as they're released, so check back soon.</p>
        )}
      </EmptyState>
    </Card>
  );
}

function TodayCard({ data, onChanged }) {
  const { player } = usePlayer();
  const navigate = useNavigate();
  const now = useRefreshAt(data.today.challenge.closesAt, onChanged);
  const { challenge, attempt } = data.today;
  const remaining = challenge.closesAt - now;
  const status = attempt.state;

  return (
    <Card feature className="p-6 sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <StatusPill status={status === 'in_progress' ? 'in_progress' : status === 'completed' ? 'completed' : 'available'} />
        <p className="flex items-center gap-2 text-[14px] text-[#E3E3E3]">
          <Clock size={15} className="text-[#fc4f7b]" aria-hidden="true" />
          {remaining > 0 ? <>Closes in <span className="exo tabular-nums font-semibold">{formatRemaining(remaining)}</span></> : 'Closing…'}
        </p>
      </div>

      <p className="mt-6 text-[13px] uppercase tracking-[0.2em] text-[#fc4f7b]">Today's challenge · {challenge.topic}</p>
      <h2 className="mt-1 text-[30px] font-semibold leading-tight tracking-wide text-white sm:text-[40px]">{challenge.title}</h2>
      <p className="mt-3 max-w-[560px] leading-7 text-[#CECECE]">{challenge.description || `Answer all ${challenge.questionCount} questions correctly, as fast as you can.`}</p>

      <ul className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-[14px] text-[#E3E3E3]">
        <li className="flex items-center gap-2"><ListChecks size={16} className="text-[#fc4f7b]" aria-hidden="true" />{challenge.questionCount} questions</li>
        <li className="flex items-center gap-2"><Timer size={16} className="text-[#fc4f7b]" aria-hidden="true" />Timed · max {formatMinutes(challenge.timeLimitSeconds)}</li>
        <li className="flex items-center gap-2"><Zap size={16} className="text-[#fc4f7b]" aria-hidden="true" />{challenge.maxAttempts === 1 ? 'One attempt' : `${challenge.maxAttempts} attempts`}</li>
      </ul>

      <div className="mt-7">
        {player === undefined ? <Skeleton className="h-12 w-52" /> : !player ? (
          <div className="max-w-[520px] rounded-2xl border border-[#fc4f7b]/60 bg-black/40 p-5">
            <p className="mb-1 font-medium text-white">Join the arena</p>
            <AuthForm onDone={onChanged} note="Sign in or create an account to play and appear on the leaderboard." />
          </div>
        ) : status === 'in_progress' ? (
          <div className="flex flex-wrap items-center gap-4">
            <Button size="lg" onClick={() => navigate(ROUTES.play)}>Resume Challenge <ArrowRight size={18} /></Button>
            <p className="text-[13px] text-amber-300">Your timer is still running.</p>
          </div>
        ) : attempt.canPlay ? (
          <div className="flex flex-wrap items-center gap-4">
            <Button size="lg" onClick={() => navigate(ROUTES.play)}>{status === 'can_retry' ? 'Try again' : 'Start Challenge'} <span className="rounded-full bg-white p-[5px]"><ArrowRight size={18} className="text-[#fc4f7b]" /></span></Button>
            <p className="text-[13px] text-[#BBBABA]">{status === 'can_retry' ? `${attempt.maxAttempts - attempt.attemptsUsed} attempt(s) left. Your best counts.` : 'The timer starts when you press start.'}</p>
            {status === 'can_retry' && <Button to={ROUTES.results(challenge.id)} variant="outline">Last result</Button>}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-4">
            <div className="rounded-2xl border border-emerald-400/40 bg-emerald-400/10 px-5 py-3 text-[14px]">
              <p className="font-medium text-emerald-300">You've completed today's challenge</p>
              <p className="mt-0.5 text-[#E3E3E3]">{data.leaderboard?.you ? <>Rank <span className="font-semibold text-[#fc4f7b]">#{data.leaderboard.you.rank}</span> · <span className="exo tabular-nums">{formatDuration(data.leaderboard.you.durationMs)}</span></> : data.leaderboard?.youUnranked ? <span className="text-[#BBBABA]">{data.leaderboard.youUnranked.score}/{data.leaderboard.youUnranked.total} · not ranked</span> : 'Result recorded'}</p>
            </div>
            <Button to={ROUTES.results(challenge.id)}>View results</Button>
            <Button to={ROUTES.leaderboard(challenge.id)} variant="outline">Leaderboard</Button>
          </div>
        )}
      </div>
    </Card>
  );
}

function PreviewCard({ lb, challengeId, state }) {
  const live = state === 'live';
  const hasBoard = live || state === 'completed';
  return (
    <Card className="p-5 sm:p-6">
      <SectionTitle aside={hasBoard && <Link to={ROUTES.leaderboard(challengeId)} className="whitespace-nowrap text-[14px] text-[#fc4f7b] underline-offset-4 hover:underline">Full leaderboard →</Link>}>
        <span className="flex items-center gap-2"><Trophy size={22} className="shrink-0 text-[#fc4f7b]" aria-hidden="true" /> {state === 'completed' ? 'Final leaderboard' : "Today's leaderboard"}</span>
      </SectionTitle>
      {!hasBoard ? (
        <EmptyState compact icon={Trophy} title="No leaderboard yet">{state === 'upcoming' ? 'The leaderboard opens as soon as the game starts.' : 'The leaderboard appears when a challenge is live.'}</EmptyState>
      ) : !lb.participantCount ? (
        <EmptyState compact icon={Trophy} title={live ? 'Nobody has finished yet' : 'Nobody played this game'}>{live ? "Be the first to complete today's challenge and take the top spot." : 'This game ended without any finished attempts.'}</EmptyState>
      ) : (
        <>
          <LeaderList compact entries={lb.preview} you={lb.you} empty={live ? 'Nobody has a perfect score yet. Get all 5 right to take the lead.' : 'Nobody finished with a perfect score.'} />
          <p className="mt-4 text-[12px] text-[#7d7d7d]">{lb.qualifiedCount} ranked · {lb.participantCount} finished. Ranked by fastest time with every answer correct.</p>
          {lb.youUnranked && <p className="mt-2 text-[13px] text-[#BBBABA]">You finished with {lb.youUnranked.score}/{lb.youUnranked.total}, so you're not ranked on this challenge.</p>}
        </>
      )}
    </Card>
  );
}

function HowItWorks() {
  const steps = [
    ['Go perfect', 'Answer every question correctly to qualify for the ranking.'],
    ['Go fast', 'Among perfect scores, the shortest completion time ranks highest.'],
    ['Tie-break', 'Same time? The earliest submission wins.'],
  ];
  return (
    <Card className="p-5">
      <h3 className="mb-4 text-[18px] font-medium tracking-wide text-white">How ranking works</h3>
      <ol className="space-y-3">
        {steps.map(([t, d], i) => (
          <li key={t} className="flex gap-3">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#fc4f7b] text-[13px] font-bold text-white">{i + 1}</span>
            <p className="text-[14px] leading-6 text-[#CECECE]"><span className="font-medium text-white">{t}.</span> {d}</p>
          </li>
        ))}
      </ol>
      <p className="mt-4 border-t border-[#262626] pt-3 text-[12px] leading-5 text-[#7d7d7d]">Your time is measured by the game's server, from the moment you start to your final answer.</p>
    </Card>
  );
}

export default function GameCentre() {
  const { player } = usePlayer();
  const { data, error, loading, reload } = useAsync(() => gameApi.getOverview(), [player?.id]);
  const state = data?.today.state;

  return (
    <div className="mx-auto max-w-[1200px] px-5 pt-8 md:px-10 lg:pt-12">
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: [0.25, 1, 0.5, 1] }} className="mb-10 text-center lg:mb-14">
        <Eyebrow>Game Centre</Eyebrow>
        <h1 className="mt-4 text-[40px] font-semibold leading-tight tracking-wide text-[#E3E3E3] xsm:max-lg:text-5xl lg:text-[64px]">Daily Tech Quiz</h1>
        <p className="mx-auto mt-4 max-w-[560px] text-lg leading-8 text-[#CECECE]">Five tech questions. Race the Circle to the top of the leaderboard.</p>
      </motion.div>

      {error ? <ErrorNote error={error} onRetry={reload} /> : loading && !data ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3"><Skeleton className="h-[380px] lg:col-span-2" /><Skeleton className="h-[380px]" /></div>
      ) : (
        <>
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
            <div className="min-w-0 space-y-6 lg:col-span-2">
              {state === 'live' ? <TodayCard data={data} onChanged={reload} />
                : state === 'upcoming' ? <UpcomingCard data={data} onChanged={reload} />
                : state === 'completed' ? <CompletedCard data={data} />
                : <NoChallenge upcoming={data.today.upcoming} />}
              <PreviewCard lb={data.leaderboard} challengeId={data.today.challenge?.id} state={state} />
            </div>
            <div className="min-w-0 space-y-6">
              <StatsCard stats={data.stats} form={data.form} hasPlayer={!!player} />
              <HowItWorks />
            </div>
          </div>

          <section className="mt-14" aria-labelledby="history-h">
            <SectionTitle><span id="history-h">Previous challenges</span></SectionTitle>
            <History rows={data.history} signedIn={!!player} />
          </section>
        </>
      )}
    </div>
  );
}
