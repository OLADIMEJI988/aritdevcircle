import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowDown, ArrowUp, CalendarDays, CheckCircle2, FileText, Plus, Trash2, UploadCloud } from 'lucide-react';
import { Button, Card, ErrorNote, Skeleton } from './ui';
import Dropdown from './Dropdown';
import { gameApi } from '../api';
import { useAsync } from '../hooks';
import { formatDayLabel, toDateInput } from '../lib/time';

// Same input styling as the challenge editor in pages/GameCentreAdmin.jsx.
const field = 'w-full rounded-xl border border-[#3a3a3a] bg-[#0E0E0E] px-3 py-2 text-white placeholder:text-[#6b6b6b] focus:border-[#fc4f7b] focus:outline-none disabled:opacity-60 [color-scheme:dark]';
const label = 'mb-1 block text-[13px] text-[#BBBABA]';
const LETTERS = ['A', 'B', 'C', 'D', 'E'];

let keySeq = 0;
const newKey = () => `q${++keySeq}`;
const toEditable = (q) => ({
  key: newKey(), text: q.text, options: q.options.length ? [...q.options] : ['', ''], correctIndex: q.correctIndex,
  explanation: q.explanation, source: q.source,
  parserWarnings: (q.flags || []).filter((f) => f.severity === 'warning'), edited: false,
});
const blankOption = (opts) => (opts.length < 2 ? [...opts, ...Array(2 - opts.length).fill('')] : opts);

function Flags({ errors, warnings }) {
  if (!errors.length && !warnings.length) return null;
  return (
    <ul className="mt-3 space-y-1.5 text-[13px]">
      {errors.map((f) => <li key={f.code + f.message} className="flex gap-2 text-[#ff8aa5]"><AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" /><span><span className="sr-only">Problem: </span>{f.message}</span></li>)}
      {warnings.map((f) => <li key={f.code + f.message} className="flex gap-2 text-amber-300"><AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" /><span><span className="sr-only">Check: </span>{f.message}</span></li>)}
    </ul>
  );
}

function Counter({ value, max }) {
  if (value <= max * 0.85) return null;
  return <span className={`text-[12px] tabular-nums ${value > max ? 'text-[#ff8aa5]' : 'text-[#9a9a9a]'}`}>{value}/{max}</span>;
}

function ReviewCard({ q, i, n, flags, limits, onChange, onMove, onRemove }) {
  const errors = flags.filter((f) => f.severity === 'error');
  const warnings = [...flags.filter((f) => f.severity === 'warning'), ...(q.edited ? [] : q.parserWarnings.filter((w) => !flags.some((f) => f.code === w.code)))];
  const set = (patch) => onChange({ ...q, ...patch, edited: true });
  const setOpt = (oi, v) => set({ options: q.options.map((o, k) => (k === oi ? v : o)) });
  const bad = errors.length > 0;
  return (
    <div className={`rounded-2xl border bg-black/30 p-4 ${bad ? 'border-[#7a2a3d]' : 'border-[#313131]'}`}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12px] uppercase tracking-wider text-[#fc4f7b]">
          Question {i + 1}{q.source ? <span className="normal-case tracking-normal text-[#7d7d7d]"> · from {q.source.toLowerCase()}</span> : null}
        </p>
        <div className="flex items-center gap-1">
          {bad ? <span className="rounded-full border border-[#fc4f7b] px-2.5 py-0.5 text-[11px] text-[#fc4f7b]">Needs attention</span> : <span className="rounded-full border border-emerald-400/60 px-2.5 py-0.5 text-[11px] text-emerald-300">Ready</span>}
          <button type="button" aria-label={`Move question ${i + 1} up`} disabled={i === 0} onClick={() => onMove(-1)} className="rounded-full p-1.5 text-[#BBBABA] hover:text-white disabled:opacity-30"><ArrowUp size={16} /></button>
          <button type="button" aria-label={`Move question ${i + 1} down`} disabled={i === n - 1} onClick={() => onMove(1)} className="rounded-full p-1.5 text-[#BBBABA] hover:text-white disabled:opacity-30"><ArrowDown size={16} /></button>
          <button type="button" aria-label={`Remove question ${i + 1}`} onClick={onRemove} className="rounded-full p-1.5 text-[#BBBABA] hover:text-[#ff8aa5]"><Trash2 size={16} /></button>
        </div>
      </div>
      <div className="flex items-end justify-between"><label className="sr-only" htmlFor={`${q.key}-t`}>Question {i + 1} text</label><span /><Counter value={q.text.length} max={limits.question} /></div>
      <textarea id={`${q.key}-t`} rows={2} value={q.text} onChange={(e) => set({ text: e.target.value })} className={field} placeholder="Question text" />
      <fieldset className="mt-3 space-y-2">
        <legend className="mb-1 text-[12px] text-[#9a9a9a]">Answer options (select the correct one)</legend>
        {q.options.map((o, oi) => (
          <div key={oi} className="flex items-center gap-2">
            <input type="radio" name={`${q.key}-c`} checked={q.correctIndex === oi} onChange={() => set({ correctIndex: oi })} aria-label={`Option ${LETTERS[oi]} is correct`} className="h-4 w-4 shrink-0 accent-[#fc4f7b]" />
            <span className="exo w-4 shrink-0 text-center text-[13px] text-[#9a9a9a]" aria-hidden="true">{LETTERS[oi]}</span>
            <input value={o} onChange={(e) => setOpt(oi, e.target.value)} className={`${field} ${o.length > limits.option ? 'border-[#7a2a3d]' : ''}`} placeholder={`Option ${LETTERS[oi]}`} aria-label={`Question ${i + 1} option ${LETTERS[oi]}`} />
            {q.options.length > 2 && (
              <button type="button" aria-label={`Remove option ${LETTERS[oi]}`} onClick={() => set({ options: q.options.filter((_, k) => k !== oi), correctIndex: q.correctIndex === oi ? null : q.correctIndex != null && q.correctIndex > oi ? q.correctIndex - 1 : q.correctIndex })} className="text-[#BBBABA] hover:text-[#ff8aa5]"><Trash2 size={16} /></button>
            )}
          </div>
        ))}
        {q.options.length < limits.options && <button type="button" onClick={() => set({ options: [...q.options, ''] })} className="flex items-center gap-1 text-[13px] text-[#fc4f7b] hover:underline"><Plus size={14} /> Add option</button>}
      </fieldset>
      <div className="mt-3 flex items-end justify-between"><label className="text-[12px] text-[#9a9a9a]" htmlFor={`${q.key}-e`}>Explanation (optional, shown in results)</label><Counter value={q.explanation.length} max={limits.explanation} /></div>
      <input id={`${q.key}-e`} value={q.explanation} onChange={(e) => set({ explanation: e.target.value })} className={`${field} mt-1`} placeholder="Leave blank for no explanation" />
      <Flags errors={errors} warnings={warnings} />
    </div>
  );
}

function Tile({ title, value, tone }) {
  return <Card className="p-4"><p className="text-[12px] uppercase tracking-wider text-[#9a9a9a]">{title}</p><p className={`exo text-[28px] tabular-nums ${tone || 'text-white'}`}>{value}</p></Card>;
}

export default function QuestionImport({ onOpenChallenges }) {
  const cfg = useAsync(() => gameApi.importConfig(), []);
  const [phase, setPhase] = useState('upload'); // upload | reading | review | done
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState(null);
  const [drag, setDrag] = useState(false);
  const [doc, setDoc] = useState(null); // { fileName, format, notes, importId }
  const [qs, setQs] = useState([]);
  const [sched, setSched] = useState(null);
  const [plan, setPlan] = useState(null);
  const [planErr, setPlanErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const inputRef = useRef(null);
  const seq = useRef(0);

  const perDay = cfg.data?.perDay || 5;
  const limits = cfg.data?.limits || { question: 300, option: 120, explanation: 240, options: 5 };

  const reset = () => { setPhase('upload'); setDoc(null); setQs([]); setPlan(null); setPlanErr(null); setError(null); setResult(null); setProgress(0); if (inputRef.current) inputRef.current.value = ''; };

  async function handleFile(file) {
    if (!file) return;
    setError(null);
    if (cfg.data && file.size > cfg.data.maxFileBytes) { setError({ message: `That file is ${(file.size / 1048576).toFixed(1)} MB. The limit is ${Math.round(cfg.data.maxFileBytes / 1048576)} MB.` }); return; }
    setPhase('reading'); setProgress(0);
    try {
      const res = await gameApi.importParse(file, setProgress);
      setDoc({ fileName: res.fileName, format: res.format, notes: res.notes, importId: crypto.randomUUID(), stats: res.stats });
      setQs(res.questions.map(toEditable));
      setSched({
        startDate: toDateInput(Date.now() + 86400000), titlePrefix: res.fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 60) || 'Daily challenge',
        topic: 'Tech', description: '', opensAt: '09:00', closesAt: '21:00', timeLimitMinutes: '5', maxAttempts: 1,
      });
      setPhase('review');
    } catch (e) { setError(e); setPhase('upload'); }
  }

  /* server-side validation + day plan, re-run (debounced) whenever the reviewer changes anything */
  const payload = useMemo(() => (sched ? {
    questions: qs.map(({ text, options, correctIndex, explanation }) => ({ text, options, correctIndex, explanation })),
    schedule: { ...sched, timeLimitSeconds: Math.round(Number(sched.timeLimitMinutes) * 60) },
  } : null), [qs, sched]);
  useEffect(() => {
    if (phase !== 'review' || !payload || !payload.questions.length) return undefined;
    const mine = ++seq.current;
    const t = setTimeout(() => {
      gameApi.importPlan(payload).then((p) => { if (mine === seq.current) { setPlan(p); setPlanErr(null); } })
        .catch((e) => { if (mine === seq.current) setPlanErr(e); });
    }, 350);
    return () => clearTimeout(t);
  }, [payload, phase]);

  const update = useCallback((i, q) => setQs((all) => all.map((x, k) => (k === i ? q : x))), []);
  const move = (i, d) => setQs((all) => { const a = [...all]; [a[i], a[i + d]] = [a[i + d], a[i]]; return a; });
  const remove = (i) => { if (window.confirm('Remove this question from the import?')) setQs((all) => all.filter((_, k) => k !== i)); };
  const setS = (k) => (e) => setSched((s) => ({ ...s, [k]: e.target.value }));

  async function commit() {
    setBusy(true); setError(null);
    try {
      const res = await gameApi.importCommit({ importId: doc.importId, fileName: doc.fileName, ...payload });
      setResult(res); setPhase('done');
    } catch (e) { setError(e); } finally { setBusy(false); }
  }

  if (cfg.error) return <ErrorNote error={cfg.error} onRetry={cfg.reload} />;
  if (cfg.loading && !cfg.data) return <Skeleton className="h-[300px]" />;

  /* ------------------------------ done ------------------------------ */
  if (phase === 'done' && result) {
    const partial = result.days.find((d) => !d.complete);
    return (
      <Card className="mx-auto max-w-[760px] p-6 sm:p-8">
        <div className="flex items-center gap-3 text-[22px] font-medium text-white"><CheckCircle2 className="text-emerald-400" aria-hidden="true" />
          {result.alreadyImported ? 'This import was already completed' : `${result.days.length} draft day${result.days.length > 1 ? 's' : ''} created`}</div>
        <p className="mt-2 text-[14px] leading-6 text-[#BBBABA]">{result.questionCount} questions from <span className="text-white">{result.fileName}</span> were added as drafts. Nothing is visible to players until you publish each day from the Challenges tab.</p>
        <ul className="mt-5 divide-y divide-[#262626] overflow-hidden rounded-xl border border-[#313131]">
          {result.days.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-[14px]">
              <span className="text-white">{d.title}<span className="ml-2 text-[#9a9a9a]">{formatDayLabel(d.challengeDate)}</span></span>
              <span className={d.complete ? 'text-[#BBBABA]' : 'text-amber-300'}>{d.questionCount} question{d.questionCount === 1 ? '' : 's'}{d.complete ? '' : ` · needs ${perDay - d.questionCount} more to publish`}</span>
            </li>
          ))}
        </ul>
        {partial && <p className="mt-4 flex gap-2 text-[13px] leading-5 text-amber-300"><AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />{partial.title} has {partial.questionCount} question{partial.questionCount === 1 ? '' : 's'}. A day must have exactly {perDay} questions before it can be published: open it in Challenges to add {perDay - partial.questionCount} more.</p>}
        <div className="mt-6 flex flex-wrap gap-3"><Button onClick={onOpenChallenges}>Go to Challenges</Button><Button variant="outline" onClick={reset}>Import another file</Button></div>
      </Card>
    );
  }

  /* ----------------------------- upload ------------------------------ */
  if (phase === 'upload' || phase === 'reading') {
    const reading = phase === 'reading';
    return (
      <div className="mx-auto max-w-[760px] space-y-4">
        <Card className="p-5 sm:p-6">
          <h3 className="text-[20px] font-medium text-white">Import questions from a document</h3>
          <p className="mt-1 text-[14px] leading-6 text-[#BBBABA]">Upload one file with many questions. You review everything before anything is saved, and the questions are spread over consecutive days with at most {perDay} per day.</p>
          <label
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); if (!reading) handleFile(e.dataTransfer.files?.[0]); }}
            className={`mt-5 flex cursor-pointer flex-col items-center gap-2 rounded-2xl border border-dashed px-4 py-10 text-center transition ${drag ? 'border-[#fc4f7b] bg-[#fc4f7b]/10' : 'border-[#4a4a4a] hover:border-[#fc4f7b]/70'} ${reading ? 'pointer-events-none opacity-70' : ''}`}>
            <UploadCloud size={30} className="text-[#fc4f7b]" aria-hidden="true" />
            <span className="text-[16px] text-white">{reading ? 'Working…' : 'Choose a file or drop it here'}</span>
            <span className="text-[13px] text-[#9a9a9a]">PDF, Word (.docx), CSV, or text / Markdown · up to {Math.round(cfg.data.maxFileBytes / 1048576)} MB</span>
            <input ref={inputRef} type="file" className="sr-only" accept=".pdf,.docx,.csv,.tsv,.txt,.text,.md,.markdown" disabled={reading} onChange={(e) => handleFile(e.target.files?.[0])} />
          </label>
          {reading && (
            <div role="status" aria-live="polite" className="mt-4">
              <div className="h-2 overflow-hidden rounded-full bg-white/10"><div className={`h-2 rounded-full bg-[#fc4f7b] transition-all ${progress >= 1 ? 'animate-pulse' : ''}`} style={{ width: `${Math.max(6, Math.round(progress * 100))}%` }} /></div>
              <p className="mt-2 text-[13px] text-[#BBBABA]">{progress < 1 ? `Uploading… ${Math.round(progress * 100)}%` : 'Reading the document and finding questions…'}</p>
            </div>
          )}
          {error && <p role="alert" className="mt-4 whitespace-pre-line rounded-xl border border-[#7a2a3d] bg-[#fc4f7b]/10 px-4 py-3 text-[14px] text-[#ffb3c4]">{error.message}</p>}
        </Card>
        <Card className="p-5 text-[14px] leading-6 text-[#BBBABA]">
          <p className="mb-2 flex items-center gap-2 text-white"><FileText size={16} className="text-[#fc4f7b]" aria-hidden="true" /> How to format the document</p>
          <pre className="overflow-x-auto rounded-xl bg-black/40 p-3 text-[13px] leading-5 text-[#E3E3E3]">{`Question 1: What is the capital of Nigeria?
A. Lagos
B. Abuja
C. Kano
D. Ibadan
Correct Answer: B
Explanation: Abuja is the capital city of Nigeria.   (optional)`}</pre>
          <ul className="mt-3 list-disc space-y-1 pl-5">
            <li>CSV: columns <span className="text-white">Question, Option A–E, Correct Answer, Explanation</span> in the first row.</li>
            <li><span className="text-white">Google Docs:</span> use File → Download → Microsoft Word (.docx) or PDF, then upload that file. Links to Google Docs cannot be read.</li>
            <li>Scanned or photographed pages are not supported (there is no text recognition). Use a document exported from Word or Google Docs.</li>
          </ul>
        </Card>
      </div>
    );
  }

  /* ----------------------------- review ------------------------------ */
  const flagsOf = (i) => plan?.questions[i]?.flags || [];
  const errorCount = plan ? plan.summary.questionsWithErrors : qs.filter((q) => q.correctIndex == null).length;
  const dayOf = (i) => Math.floor(i / perDay);
  const reason = !qs.length ? 'There are no questions left to import.'
    : planErr ? 'Could not check the questions. Check your connection.'
    : !plan ? 'Checking…'
    : plan.scheduleErrors[0]?.message
    || (plan.summary.questionsWithErrors ? `${plan.summary.questionsWithErrors} question${plan.summary.questionsWithErrors > 1 ? 's' : ''} need${plan.summary.questionsWithErrors > 1 ? '' : 's'} attention.` : null)
    || (plan.conflicts.length ? `A challenge already exists on ${plan.conflicts.slice(0, 3).map((c) => formatDayLabel(c.date)).join(', ')}${plan.conflicts.length > 3 ? '…' : ''}. Choose another start date.` : null);
  const ready = plan && qs.length - errorCount;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-[15px] text-white"><FileText size={18} className="text-[#fc4f7b]" aria-hidden="true" /> {doc.fileName}</p>
        <Button size="sm" variant="ghost" onClick={() => { if (window.confirm('Discard this import and start over?')) reset(); }}>Start over</Button>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Tile title="Questions" value={qs.length} />
        <Tile title="Ready" value={ready ?? '…'} tone="text-emerald-300" />
        <Tile title="Need attention" value={plan ? errorCount : '…'} tone={errorCount ? 'text-[#fc4f7b]' : 'text-white'} />
        <Tile title="Days to create" value={plan?.summary.days ?? Math.ceil(qs.length / perDay)} />
      </div>
      {doc.notes.length > 0 && (
        <Card className="p-4"><ul className="space-y-1.5 text-[13px]">{doc.notes.map((n) => <li key={n.code + n.message} className={`flex gap-2 ${n.severity === 'error' ? 'text-[#ff8aa5]' : 'text-amber-300'}`}><AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />{n.message}</li>)}</ul></Card>
      )}

      <Card className="p-5 sm:p-6">
        <h3 className="mb-1 text-[18px] font-medium text-white">Schedule</h3>
        <p className="mb-4 text-[13px] text-[#9a9a9a]">One draft day is created for each group of {perDay} questions, on consecutive dates. Opening and closing times are in {cfg.data.timezone}.</p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div><label className={label} htmlFor="imp-title">Title (day number is added)</label><input id="imp-title" className={field} value={sched.titlePrefix} onChange={setS('titlePrefix')} maxLength={60} /></div>
          <div><label className={label} htmlFor="imp-topic">Topic tag</label><input id="imp-topic" className={field} value={sched.topic} onChange={setS('topic')} maxLength={24} /></div>
          <div className="sm:col-span-2"><label className={label} htmlFor="imp-desc">Description (same for every day, optional)</label><input id="imp-desc" className={field} value={sched.description} onChange={setS('description')} maxLength={300} /></div>
          <div><label className={label} htmlFor="imp-date">Date of Day 1</label><input id="imp-date" type="date" className={field} value={sched.startDate} onChange={setS('startDate')} /></div>
          <div><label className={label} htmlFor="imp-limit">Time allowance (minutes)</label><input id="imp-limit" type="number" min="0.5" max="60" step="0.5" className={field} value={sched.timeLimitMinutes} onChange={setS('timeLimitMinutes')} /></div>
          <div><label className={label} htmlFor="imp-open">Opens each day</label><input id="imp-open" type="time" className={field} value={sched.opensAt} onChange={setS('opensAt')} /></div>
          <div><label className={label} htmlFor="imp-close">Closes each day</label><input id="imp-close" type="time" className={field} value={sched.closesAt} onChange={setS('closesAt')} /></div>
          <div className="sm:col-span-2 sm:max-w-[280px]">
            <span className={label}>Attempts allowed per member</span>
            <Dropdown label="Attempts allowed" value={Number(sched.maxAttempts)} onChange={(v) => setSched((s) => ({ ...s, maxAttempts: v }))}
              options={[1, 2, 3, 4, 5].map((n) => ({ value: n, label: n === 1 ? '1 attempt (recommended)' : `${n} attempts`, hint: n > 1 ? 'Best valid attempt counts' : undefined }))} />
          </div>
        </div>
        {plan && plan.scheduleErrors.length > 0 && <ul className="mt-3 space-y-1 text-[13px] text-[#ff8aa5]">{plan.scheduleErrors.map((e) => <li key={e.field}>{e.message}</li>)}</ul>}
        {plan && plan.days.length > 0 && (
          <ol className="mt-5 divide-y divide-[#262626] overflow-hidden rounded-xl border border-[#313131]" aria-label="Days that will be created">
            {plan.days.map((d) => (
              <li key={d.dayNumber} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-[14px]">
                <span className="flex items-center gap-2 text-white"><CalendarDays size={15} className="text-[#fc4f7b]" aria-hidden="true" />Day {d.dayNumber}<span className="text-[#9a9a9a]">{formatDayLabel(d.challengeDate)}</span></span>
                <span className="flex flex-wrap items-center gap-2">
                  {d.conflict && <span className="rounded-full border border-[#fc4f7b] px-2.5 py-0.5 text-[11px] text-[#fc4f7b]">Date taken: {d.conflict}</span>}
                  {!d.complete && <span className="rounded-full border border-amber-400/70 px-2.5 py-0.5 text-[11px] text-amber-300">Needs {perDay - d.questionCount} more before it can be published</span>}
                  <span className="exo tabular-nums text-[#E3E3E3]">{d.questionCount} question{d.questionCount === 1 ? '' : 's'}</span>
                </span>
              </li>
            ))}
          </ol>
        )}
      </Card>

      <section aria-label="Extracted questions" className="space-y-4">
        {qs.map((q, i) => (
          <React.Fragment key={q.key}>
            {i % perDay === 0 && (
              <h3 className="pt-2 text-[16px] font-medium text-white">Day {dayOf(i) + 1}{plan?.days[dayOf(i)] ? <span className="ml-2 text-[14px] font-normal text-[#9a9a9a]">{formatDayLabel(plan.days[dayOf(i)].challengeDate)}</span> : null}</h3>
            )}
            <ReviewCard q={{ ...q, options: blankOption(q.options) }} i={i} n={qs.length} flags={flagsOf(i)} limits={limits} onChange={(nq) => update(i, nq)} onMove={(d) => move(i, d)} onRemove={() => remove(i)} />
          </React.Fragment>
        ))}
        {!qs.length && <Card className="p-6 text-center text-[#BBBABA]">Every question was removed. Start over to upload a file again.</Card>}
      </section>

      <div className="sticky bottom-3 z-10 rounded-2xl border border-[#313131] bg-[#141414]/95 p-4 backdrop-blur">
        {error && <p role="alert" className="mb-3 text-[14px] text-[#ff8aa5]">{error.message}</p>}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p role="status" className={`min-w-0 flex-1 basis-60 text-[13px] ${reason ? 'text-amber-300' : 'text-emerald-300'}`}>
            {reason || `Ready: ${qs.length} questions → ${plan.summary.days} draft day${plan.summary.days > 1 ? 's' : ''}.${plan.summary.partialDay ? ` Day ${plan.summary.partialDay.dayNumber} will have ${plan.summary.partialDay.questionCount} and can't be published until it has ${perDay}.` : ''}`}
          </p>
          <Button disabled={busy || !plan?.canCommit} onClick={commit}>{busy ? 'Creating…' : `Create ${plan?.summary.days ?? ''} draft day${plan?.summary.days === 1 ? '' : 's'}`}</Button>
        </div>
      </div>
    </div>
  );
}
