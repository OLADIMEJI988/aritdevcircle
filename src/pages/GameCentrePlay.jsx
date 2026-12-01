import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowLeft, ArrowRight, CalendarClock, Check, Lock, Timer } from 'lucide-react';
import { Button, Card, EmptyState, ErrorNote, Skeleton } from '../features/game-centre/components/ui';
import { gameApi } from '../features/game-centre/api';
import { usePlayer, useNow } from '../features/game-centre/hooks';
import { ROUTES } from '../features/game-centre/config';
import { formatClock, formatMinutes } from '../features/game-centre/lib/time';

const LETTERS = ['A', 'B', 'C', 'D', 'E'];

/** Live stopwatch driven by the server-recorded start time (survives reloads). */
function Stopwatch({ startedAt, limitMs }) {
  const now = useNow(100);
  const elapsed = now - startedAt;
  const nearLimit = elapsed > limitMs - 60000;
  return (
    <div className={`flex items-center gap-2 rounded-full border px-4 py-1.5 ${nearLimit ? 'border-amber-400 text-amber-300' : 'border-[#fc4f7b] text-white'}`} role="timer" aria-label="Elapsed time">
      <Timer size={18} className={nearLimit ? '' : 'text-[#fc4f7b]'} aria-hidden="true" />
      <span className="exo tabular-nums text-[22px] sm:text-[26px] leading-none min-w-[88px] text-center">{formatClock(elapsed)}</span>
    </div>
  );
}

function Progress({ index, total }) {
  return (
    <div className="flex gap-1.5" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={index} aria-label={`Question ${index + 1} of ${total}`}>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className="relative h-2 flex-1 overflow-hidden rounded-full bg-white/10">
          <motion.span
            className="absolute inset-y-0 left-0 rounded-full bg-[#fc4f7b]"
            initial={false}
            animate={{ width: i < index ? '100%' : i === index ? '45%' : '0%' }}
            transition={{ duration: 0.4, ease: 'easeOut' }}
          />
        </span>
      ))}
    </div>
  );
}

export default function GameCentrePlay() {
  const navigate = useNavigate();
  const reduce = useReducedMotion();
  const { player } = usePlayer();
  const [phase, setPhase] = useState('loading'); // loading | unavailable | intro | countdown | running | finishing | error
  const [count, setCount] = useState(3);
  const [challenge, setChallenge] = useState(null);
  const [attempt, setAttempt] = useState(null);
  const [question, setQuestion] = useState(null);
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const busyRef = useRef(false);

  const challengeId = challenge?.id;
  const toResults = useCallback((id) => navigate(ROUTES.results(id || challengeId), { replace: true }), [navigate, challengeId]);

  /* ---- decide what to show: intro, resume, or already-done ---- */
  useEffect(() => {
    if (player === undefined) return;
    if (player === null) { navigate(ROUTES.home, { replace: true }); return; }
    let alive = true;
    (async () => {
      try {
        const today = await gameApi.getToday();
        if (!alive) return;
        if (today.state !== 'live') { setPhase('unavailable'); return; }
        const ch = today.challenge;
        setChallenge(ch);
        const st = today.attempt.state;
        if (st === 'in_progress') {
          const active = await gameApi.getActive(ch.id);
          if (!alive) return;
          if (!active) { toResults(ch.id); return; }
          setAttempt(active.attempt); setQuestion(active.question); setPhase('running');
        } else if (today.attempt.canPlay) setPhase('intro');
        else toResults(ch.id); // already used every attempt
      } catch (e) { if (alive) { setError(e); setPhase('error'); } }
    })();
    return () => { alive = false; };
  }, [player, navigate, toResults]);

  /* ---- 3-2-1 then officially start (timer begins server-side on success) ---- */
  useEffect(() => {
    if (phase !== 'countdown') return undefined;
    if (count === 0) {
      let alive = true;
      gameApi.startAttempt(challenge.id)
        .then((res) => { if (!alive) return; setAttempt(res.attempt); setQuestion(res.question); setSelected(null); setPhase('running'); })
        .catch((e) => { if (!alive) return; if (e.code === 'ALREADY_PLAYED') toResults(challenge.id); else { setError(e); setPhase('error'); } });
      return () => { alive = false; };
    }
    const id = setTimeout(() => setCount((c) => c - 1), 800);
    return () => clearTimeout(id);
  }, [phase, count, toResults, challenge]);

  /* ---- warn before leaving mid-run (the clock keeps running regardless) ---- */
  useEffect(() => {
    if (phase !== 'running') return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [phase]);

  /* ---- auto-close when the time limit passes ---- */
  const now = useNow(1000);
  useEffect(() => {
    if (phase === 'running' && attempt && challenge && now - attempt.startedAt > challenge.timeLimitSeconds * 1000 + 3500) toResults();
  }, [phase, attempt, challenge, now, toResults]);

  const submit = useCallback(async () => {
    if (selected == null || busyRef.current || !question) return;
    busyRef.current = true; setBusy(true);
    try {
      const res = await gameApi.submitAnswer({ attemptId: attempt.id, questionId: question.id, optionId: question.options[selected].id });
      if (res.done) { setPhase('finishing'); setTimeout(toResults, reduce ? 0 : 900); return; }
      setAttempt(res.attempt); setQuestion(res.question); setSelected(null);
    } catch (e) {
      if (['TIMED_OUT', 'FINISHED'].includes(e.code)) toResults(); else { setError(e); setPhase('error'); }
    } finally { busyRef.current = false; setBusy(false); }
  }, [selected, question, attempt, toResults, reduce]);

  /* ---- keyboard: 1-5 / A-E to choose, Enter to submit ---- */
  useEffect(() => {
    if (phase !== 'running' || !question) return undefined;
    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      const byNum = Number(k);
      const byLetter = LETTERS.findIndex((l) => l.toLowerCase() === k);
      const idx = byNum >= 1 && byNum <= question.options.length ? byNum - 1 : byLetter;
      if (idx >= 0 && idx < question.options.length) { setSelected(idx); e.preventDefault(); }
      else if (e.key === 'Enter' && selected != null) { e.preventDefault(); submit(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, question, selected, submit]);

  const wrap = 'px-5 md:px-10 pt-6 lg:pt-10 max-w-[760px] mx-auto';

  if (phase === 'error') return <div className={wrap}><ErrorNote error={error} /><div className="mt-4 text-center"><Button to={ROUTES.home} variant="outline">Back to Game Centre</Button></div></div>;
  if (phase === 'unavailable') {
    return (
      <div className={wrap}>
        <Card className="p-6"><EmptyState icon={CalendarClock} title="No challenge is open right now" action={<Button to={ROUTES.home}>Back to Game Centre</Button>}>There's nothing to play at the moment. New challenges appear when an admin publishes them.</EmptyState></Card>
      </div>
    );
  }
  if (phase === 'loading') return <div className={wrap}><Skeleton className="h-[360px]" /></div>;

  if (phase === 'intro' || phase === 'countdown') {
    return (
      <div className={wrap}>
        <Link to={ROUTES.home} className="mb-5 inline-flex items-center gap-2 text-[14px] text-[#BBBABA] hover:text-white"><ArrowLeft size={16} /> Back</Link>
        <Card feature className="p-6 sm:p-9 text-center min-h-[420px] flex flex-col justify-center">
          <AnimatePresence mode="wait">
            {phase === 'intro' ? (
              <motion.div key="intro" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                <p className="text-[13px] uppercase tracking-[0.2em] text-[#fc4f7b]">{challenge?.topic}</p>
                <h1 className="mt-1 text-white text-[32px] sm:text-[42px] font-semibold tracking-wide">{challenge?.title}</h1>
                <p className="mt-2 text-[#CECECE]">Ready, {player?.displayName}?</p>
                <ul className="mx-auto mt-6 max-w-[440px] space-y-3 text-left text-[15px] text-[#E3E3E3]">
                  <li className="flex gap-3"><Check size={18} className="mt-0.5 shrink-0 text-[#fc4f7b]" />{challenge?.questionCount} questions, one at a time. Pick an answer, then press Next.</li>
                  <li className="flex gap-3"><Timer size={18} className="mt-0.5 shrink-0 text-[#fc4f7b]" />Your clock starts at question 1 and stops at your last answer. It can't be paused.</li>
                  <li className="flex gap-3"><Lock size={18} className="mt-0.5 shrink-0 text-[#fc4f7b]" />No going back. You have {challenge?.maxAttempts === 1 ? 'one attempt' : `${challenge?.maxAttempts} attempts`}, and leaving the page won't stop the clock.</li>
                </ul>
                <Button size="lg" className="mt-8" onClick={() => { setCount(3); setPhase('countdown'); }}>I'm ready, start <ArrowRight size={18} /></Button>
              </motion.div>
            ) : (
              <motion.div key="cd" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="py-10" aria-live="assertive">
                <p className="text-[#BBBABA] mb-2">Get set…</p>
                <AnimatePresence mode="wait">
                  <motion.p key={count} initial={reduce ? false : { scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 1.6, opacity: 0 }} transition={{ duration: 0.35 }}
                    className="exo text-[#fc4f7b] text-[120px] leading-none font-bold">{count === 0 ? 'Go!' : count}</motion.p>
                </AnimatePresence>
              </motion.div>
            )}
          </AnimatePresence>
        </Card>
      </div>
    );
  }

  if (phase === 'finishing') {
    return (
      <div className={wrap}>
        <Card feature className="p-10 text-center min-h-[320px] flex flex-col items-center justify-center" role="status">
          <motion.span animate={reduce ? {} : { rotate: 360 }} transition={{ repeat: Infinity, duration: 1.2, ease: 'linear' }} className="mb-5 h-12 w-12 rounded-full border-4 border-[#fc4f7b]/30 border-t-[#fc4f7b]" />
          <p className="text-white text-[22px] font-medium">Locking in your time…</p>
          <p className="mt-1 text-[#BBBABA]">Checking your answers.</p>
        </Card>
      </div>
    );
  }

  /* ------------------------------- running -------------------------------- */
  const total = question.total;
  const isLast = question.index === total - 1;
  return (
    <div className={wrap}>
      <div className="mb-5 flex items-center justify-between gap-4">
        <p className="text-white text-[18px] sm:text-[20px] font-medium tracking-wide">
          Question <span className="exo tabular-nums">{question.index + 1}</span> <span className="text-[#9a9a9a]">of {total}</span>
        </p>
        <Stopwatch startedAt={attempt.startedAt} limitMs={challenge.timeLimitSeconds * 1000} />
      </div>
      <Progress index={question.index} total={total} />

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={question.id}
          initial={reduce ? { opacity: 0 } : { opacity: 0, x: 48 }}
          animate={{ opacity: 1, x: 0 }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, x: -48 }}
          transition={{ duration: 0.28, ease: [0.25, 1, 0.5, 1] }}
          className="mt-6"
        >
          <Card feature className="p-5 sm:p-8">
            <h1 className="text-white text-[22px] sm:text-[28px] font-medium leading-snug tracking-wide" id="qtext">{question.text}</h1>
            <div role="radiogroup" aria-labelledby="qtext" className="mt-6 grid grid-cols-1 gap-3">
              {question.options.map((o, i) => {
                const on = selected === i;
                return (
                  <button
                    key={o.id} type="button" role="radio" aria-checked={on} onClick={() => setSelected(i)} disabled={busy}
                    className={`group flex items-center gap-4 rounded-2xl border px-4 py-3.5 text-left transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#fc4f7b]
                      ${on ? 'border-[#fc4f7b] bg-[#fc4f7b]/15 shadow-[0_0_8px_#FF4F76]' : 'border-[#3a3a3a] bg-black/40 hover:border-[#fc4f7b]/70 hover:bg-white/[0.04]'}`}
                  >
                    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[15px] font-semibold transition ${on ? 'bg-[#fc4f7b] text-white' : 'border border-[#4a4a4a] text-[#CECECE] group-hover:border-[#fc4f7b]'}`}>{LETTERS[i]}</span>
                    <span className="text-[16px] sm:text-[18px] text-[#E3E3E3]">{o.text}</span>
                  </button>
                );
              })}
            </div>
            <div className="mt-7 flex flex-wrap items-center justify-between gap-3">
              <p className="hidden sm:block text-[12px] text-[#7d7d7d]">Tip: press 1–{question.options.length} or A–{LETTERS[question.options.length - 1]} to choose, Enter to continue.</p>
              <Button size="lg" onClick={submit} disabled={selected == null || busy} className="w-full sm:w-auto sm:ml-auto">
                {busy ? 'Saving…' : isLast ? 'Submit answers' : 'Next question'} {!busy && <ArrowRight size={18} />}
              </Button>
            </div>
          </Card>
        </motion.div>
      </AnimatePresence>
      <p className="mt-4 text-center text-[12px] text-[#7d7d7d]">Answers are locked once you continue. Time limit {formatMinutes(challenge.timeLimitSeconds)}.</p>
    </div>
  );
}
