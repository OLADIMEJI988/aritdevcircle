import React, { useMemo } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { CheckCircle2, Clock, Crown, Lock, Timer, XCircle } from 'lucide-react';
import { Button, Card, ErrorNote, Eyebrow, SectionTitle, Skeleton } from '../features/game-centre/components/ui';
import { BUBBLE } from '../features/game-centre/theme';
import { gameApi } from '../features/game-centre/api';
import { usePlayer, useAsync, useNow } from '../features/game-centre/hooks';
import { ROUTES } from '../features/game-centre/config';
import { formatDayLabel, formatDuration, formatRemaining } from '../features/game-centre/lib/time';

const LETTERS = ['A', 'B', 'C', 'D', 'E'];

function ScoreRing({ score, total, perfect }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const reduce = useReducedMotion();
  return (
    <div className="relative h-[140px] w-[140px] shrink-0" role="img" aria-label={`Score ${score} out of ${total}`}>
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
        <circle cx="60" cy="60" r={r} fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="9" />
        <motion.circle cx="60" cy="60" r={r} fill="none" stroke={perfect ? '#fc4f7b' : '#BBBABA'} strokeWidth="9" strokeLinecap="round"
          strokeDasharray={c} initial={{ strokeDashoffset: reduce ? c * (1 - score / total) : c }} animate={{ strokeDashoffset: c * (1 - score / total) }} transition={{ duration: 1, ease: 'easeOut' }} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="exo tabular-nums text-white text-[38px] leading-none font-bold">{score}<span className="text-[#9a9a9a] text-[24px]">/{total}</span></span>
        <span className="mt-1 text-[11px] uppercase tracking-wider text-[#9a9a9a]">correct</span>
      </div>
    </div>
  );
}

/** Light celebratory burst for a ranked run. Purely decorative. */
function Confetti() {
  const reduce = useReducedMotion();
  const bits = useMemo(() => Array.from({ length: 22 }, (_, i) => ({ i, x: (i * 37) % 100, d: 0.04 * i, s: 6 + ((i * 7) % 8), r: (i * 53) % 360 })), []);
  if (reduce) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 h-full overflow-hidden" aria-hidden="true">
      {bits.map((b) => (
        <motion.span key={b.i} className="absolute top-0 rounded-sm" style={{ left: `${b.x}%`, width: b.s, height: b.s * 1.6, background: ['#EFE3E6', '#fc4f7b', '#1d4f91'][b.i % 3] }}
          initial={{ y: -20, opacity: 1, rotate: 0 }} animate={{ y: 360, opacity: 0, rotate: b.r + 360 }} transition={{ duration: 2.2, delay: b.d, ease: 'easeIn' }} />
      ))}
    </div>
  );
}

function headlineFor(data) {
  const { qualified, rank, reason, attempt } = data;
  if (qualified && rank === 1) return { title: 'You\'re leading the board!', sub: 'Perfect score and the fastest time so far today.' };
  if (qualified) return { title: 'Perfect run!', sub: `You qualified and currently sit #${rank} out of ${data.qualifiedCount} ranked players.` };
  if (reason === 'timed_out') return { title: 'Time ran out', sub: 'The attempt hit the time limit, so it can\'t be ranked. Back tomorrow!' };
  if (reason === 'invalid') return { title: 'Attempt not valid', sub: 'This attempt could not be verified, so it is not ranked.' };
  return { title: 'So close!', sub: `You got ${attempt.score} of ${attempt.total}. You need all ${attempt.total} right to qualify for the ranking.` };
}

export default function GameCentreResults() {
  const { challengeId } = useParams();
  const { player } = usePlayer();
  const reduce = useReducedMotion();
  const now = useNow(1000);
  const { data, error, loading, reload } = useAsync(() => (player ? gameApi.getResult(challengeId) : null), [challengeId, player?.id]);

  if (player === null) return <Navigate to={ROUTES.home} replace />;
  if (player === undefined || loading) return <div className="px-5 md:px-10 pt-10 max-w-[900px] mx-auto"><Skeleton className="h-[320px]" /></div>;
  if (error) {
    if (error.code === 'NOT_FINISHED') return <Navigate to={ROUTES.play} replace />;
    if (error.status === 404) return <div className="mx-auto max-w-[640px] px-5 pt-10 text-center md:px-10"><Card className="p-8"><p className="mb-2 text-[20px] text-white">Challenge not found</p><p className="mb-5 text-[#BBBABA]">It may not exist yet, or hasn't opened.</p><Button to={ROUTES.home}>Back to Game Centre</Button></Card></div>;
    return <div className="px-5 md:px-10 pt-10 max-w-[900px] mx-auto"><ErrorNote error={error} onRetry={reload} /></div>;
  }
  if (!data) {
    return (
      <div className="px-5 md:px-10 pt-10 max-w-[640px] mx-auto text-center">
        <Card className="p-8"><p className="text-white text-[20px] mb-2">No attempt recorded</p><p className="text-[#BBBABA] mb-5">You haven't played this challenge.</p><Button to={ROUTES.home}>Back to Game Centre</Button></Card>
      </div>
    );
  }

  const { attempt, breakdown } = data;
  const perfect = attempt.score === attempt.total;
  const head = headlineFor(data);
  const showTime = attempt.durationMs != null;

  return (
    <div className="px-5 md:px-10 pt-8 lg:pt-12 max-w-[900px] mx-auto">
      <div className="text-center mb-8">
        <Eyebrow>Results · {formatDayLabel(data.challenge.challengeDate)}</Eyebrow>
      </div>

      <motion.div initial={reduce ? false : { opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
        <Card feature className="relative p-6 sm:p-10">
          {data.qualified && <Confetti />}
          <div className="relative flex flex-col items-center gap-6 text-center md:flex-row md:text-left md:gap-10">
            <ScoreRing score={attempt.score} total={attempt.total} perfect={perfect} />
            <div className="flex-1">
              <h1 className="text-white text-[30px] sm:text-[40px] font-semibold tracking-wide leading-tight">{head.title}</h1>
              <p className="mt-2 text-[#CECECE] leading-7">{head.sub}</p>
              <div className="mt-5 flex flex-wrap justify-center gap-3 md:justify-start">
                <div className="rounded-xl border border-[#3a3a3a] bg-black/40 px-4 py-2.5">
                  <p className="text-[11px] uppercase tracking-wider text-[#9a9a9a]">Completion time</p>
                  <p className="exo tabular-nums text-white text-[24px] flex items-center gap-2"><Timer size={18} className="text-[#fc4f7b]" aria-hidden="true" />{showTime ? formatDuration(attempt.durationMs) : '—'}</p>
                </div>
                <div className="rounded-xl border border-[#3a3a3a] bg-black/40 px-4 py-2.5">
                  <p className="text-[11px] uppercase tracking-wider text-[#9a9a9a]">Leaderboard</p>
                  <p className="exo tabular-nums text-white text-[24px] flex items-center gap-2">
                    {data.qualified ? <><span style={{ background: BUBBLE }} className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[13px] font-bold text-[#2a0a12]">{data.rank}</span> of {data.qualifiedCount}</> : <span className="text-[#BBBABA] text-[18px]">Not ranked</span>}
                  </p>
                </div>
                <div className={`rounded-xl border px-4 py-2.5 ${data.qualified ? 'border-emerald-400/50 bg-emerald-400/10' : 'border-[#3a3a3a] bg-black/40'}`}>
                  <p className="text-[11px] uppercase tracking-wider text-[#9a9a9a]">Qualified</p>
                  <p className={`text-[20px] font-medium ${data.qualified ? 'text-emerald-300' : 'text-[#BBBABA]'}`}>{data.qualified ? 'Yes' : 'No'}</p>
                </div>
              </div>
              <div className="mt-6 flex flex-wrap justify-center gap-3 md:justify-start">
                <Button to={ROUTES.leaderboard(challengeId)} size="lg">{data.rank === 1 ? <Crown size={18} /> : null} View leaderboard</Button>
                <Button to={ROUTES.home} variant="outline" size="lg">Game Centre</Button>
              </div>
            </div>
          </div>
        </Card>
      </motion.div>

      {!data.closed && (
        <p className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-[14px] text-[#BBBABA]">
          <span className="flex items-center gap-2"><Clock size={15} className="text-[#fc4f7b]" aria-hidden="true" /> Challenge closes in <span className="exo tabular-nums text-white">{formatRemaining(data.closesAt - now)}</span></span>
          {data.attemptsUsed < data.maxAttempts && <Button to={ROUTES.play} variant="outline" size="sm">Try again ({data.maxAttempts - data.attemptsUsed} left)</Button>}
          {data.bestCounts && <span className="text-[#7d7d7d]">Your best attempt counts.</span>}
        </p>
      )}

      <section className="mt-12" aria-labelledby="bd">
        <SectionTitle><span id="bd">Answer breakdown</span></SectionTitle>
        <ol className="space-y-3">
          {breakdown.map((b, i) => (
            <li key={b.id}>
              <Card className={`p-4 sm:p-5 ${b.correct ? '' : 'border-[#7a2a3d]'}`}>
                <div className="flex gap-3">
                  {b.correct ? <CheckCircle2 className="mt-0.5 shrink-0 text-emerald-400" size={22} aria-label="Correct" /> : <XCircle className="mt-0.5 shrink-0 text-[#fc4f7b]" size={22} aria-label="Incorrect" />}
                  <div className="min-w-0 flex-1">
                    <p className="text-[12px] uppercase tracking-wider text-[#9a9a9a]">Question {i + 1}{b.timeMs != null && <span className="exo tabular-nums normal-case tracking-normal"> · {formatDuration(b.timeMs)}</span>}</p>
                    <p className="mt-0.5 text-white text-[17px] leading-snug">{b.text}</p>
                    <ul className="mt-3 grid grid-cols-1 gap-1.5 text-[14px]">
                      {b.options.map((o, oi) => {
                        const yours = b.yourIndex === oi;
                        const right = b.correctIndex === oi;
                        return (
                          <li key={o} className={`flex items-center gap-2.5 rounded-lg border px-3 py-1.5 ${right ? 'border-emerald-400/60 bg-emerald-400/10 text-emerald-200' : yours ? 'border-[#fc4f7b]/70 bg-[#fc4f7b]/10 text-[#ffb3c4]' : 'border-transparent text-[#9a9a9a]'}`}>
                            <span className="exo w-5 text-center">{LETTERS[oi]}</span><span className="flex-1">{o}</span>
                            {yours && <span className="text-[11px] uppercase tracking-wider">Your answer</span>}
                            {right && !yours && <span className="text-[11px] uppercase tracking-wider">Correct</span>}
                          </li>
                        );
                      })}
                    </ul>
                    {b.explanation ? <p className="mt-3 text-[13px] leading-5 text-[#BBBABA]">{b.explanation}</p>
                      : b.correctIndex == null && <p className="mt-3 flex items-center gap-1.5 text-[13px] text-[#9a9a9a]"><Lock size={13} aria-hidden="true" /> The correct answer unlocks when this challenge closes{data.closed ? '' : ` in ${formatRemaining(data.closesAt - now)}`}, so nobody can pass it on while it's live.</p>}
                  </div>
                </div>
              </Card>
            </li>
          ))}
        </ol>
      </section>

      <p className="mt-8 text-center text-[13px] text-[#7d7d7d]">
        {data.participantCount} member{data.participantCount === 1 ? '' : 's'} finished this challenge · <Link to={ROUTES.home} className="underline underline-offset-4 hover:text-white">Back to Game Centre</Link>
      </p>
    </div>
  );
}
