import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardList, Lock, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { Avatar, Button, Card, EmptyState, ErrorNote, Eyebrow, Skeleton } from '../features/game-centre/components/ui';
import Dropdown from '../features/game-centre/components/Dropdown';
import QuestionImport from '../features/game-centre/components/QuestionImport';
import { AuthForm } from '../features/game-centre/components/AuthForm';
import { gameApi } from '../features/game-centre/api';
import { usePlayer, useAsync } from '../features/game-centre/hooks';
import { ROUTES } from '../features/game-centre/config';
import { formatDateTime, formatDayLabel, formatDuration, fromLocalInput, toDateInput, toLocalInput } from '../features/game-centre/lib/time';

const field = 'w-full rounded-xl border border-[#3a3a3a] bg-[#0E0E0E] px-3 py-2 text-white placeholder:text-[#6b6b6b] focus:border-[#fc4f7b] focus:outline-none disabled:opacity-60 [color-scheme:dark]';
const LIFE_LABEL = { draft: 'Draft', scheduled: 'Scheduled', live: 'Live', closed: 'Closed' };
const LIFE_CLS = {
  draft: 'border-[#555] text-[#BBBABA]', scheduled: 'border-sky-400 text-sky-300',
  live: 'border-[#fc4f7b] text-[#fc4f7b]', closed: 'border-[#555] text-[#9a9a9a]',
};
const Badge = ({ lifecycle }) => <span className={`rounded-full border px-2.5 py-0.5 text-[11px] ${LIFE_CLS[lifecycle]}`}>{LIFE_LABEL[lifecycle]}</span>;

const blankQuestion = () => ({ text: '', explanation: '', options: ['', '', '', ''], correctIndex: 0 });
const blankForm = () => ({
  id: null, status: 'draft', lifecycle: 'draft', locked: false,
  title: '', topic: 'Tech', description: '', challengeDate: '', startsAt: '', closesAt: '', timeLimitMinutes: '5', maxAttempts: 1,
  questions: Array.from({ length: 5 }, blankQuestion),
});
const fromApi = (c) => ({
  id: c.id, status: c.status, lifecycle: c.lifecycle, locked: c.locked,
  title: c.title, topic: c.topic, description: c.description,
  challengeDate: c.challengeDate, startsAt: toLocalInput(c.startsAt), closesAt: toLocalInput(c.closesAt),
  timeLimitMinutes: String(c.timeLimitSeconds / 60), maxAttempts: c.maxAttempts,
  questions: Array.from({ length: 5 }, (_, i) => {
    const q = c.questions[i];
    if (!q) return blankQuestion();
    return { text: q.text, explanation: q.explanation, options: [...q.options, ...Array(Math.max(0, 4 - q.options.length)).fill('')], correctIndex: q.correctIndex < 0 ? 0 : q.correctIndex };
  }),
});
function toPayload(f) {
  if (!f.challengeDate || !f.startsAt || !f.closesAt) throw new Error('Set the challenge date, start time and closing time.');
  const mins = Number(f.timeLimitMinutes);
  if (!Number.isFinite(mins) || mins <= 0) throw new Error('Enter the time allowance in minutes.');
  return {
    title: f.title, topic: f.topic, description: f.description, challengeDate: f.challengeDate,
    startsAt: fromLocalInput(f.startsAt), closesAt: fromLocalInput(f.closesAt),
    timeLimitSeconds: Math.round(mins * 60), maxAttempts: Number(f.maxAttempts),
    questions: f.questions,
  };
}

function QuestionEditor({ q, i, onChange, disabled }) {
  const set = (patch) => onChange({ ...q, ...patch });
  const setOpt = (oi, v) => set({ options: q.options.map((o, k) => (k === oi ? v : o)) });
  return (
    <div className="rounded-2xl border border-[#313131] bg-black/30 p-4">
      <p className="mb-2 text-[12px] uppercase tracking-wider text-[#fc4f7b]">Question {i + 1}</p>
      <label className="sr-only" htmlFor={`q-${i}`}>Question {i + 1} text</label>
      <textarea id={`q-${i}`} rows={2} value={q.text} disabled={disabled} onChange={(e) => set({ text: e.target.value })} className={field} placeholder="Question text" />
      <fieldset className="mt-3 space-y-2" disabled={disabled}>
        <legend className="mb-1 text-[12px] text-[#9a9a9a]">Answer options (select the correct one)</legend>
        {q.options.map((o, oi) => (
          <div key={oi} className="flex items-center gap-2">
            <input type="radio" name={`correct-${i}`} checked={q.correctIndex === oi} onChange={() => set({ correctIndex: oi })} aria-label={`Option ${oi + 1} is correct`} className="h-4 w-4 accent-[#fc4f7b]" />
            <input value={o} onChange={(e) => setOpt(oi, e.target.value)} className={field} placeholder={`Option ${oi + 1}`} aria-label={`Question ${i + 1} option ${oi + 1}`} />
            {q.options.length > 2 && (
              <button type="button" aria-label="Remove option" onClick={() => set({ options: q.options.filter((_, k) => k !== oi), correctIndex: q.correctIndex === oi ? 0 : q.correctIndex > oi ? q.correctIndex - 1 : q.correctIndex })} className="text-[#BBBABA] hover:text-[#ff8aa5]"><Trash2 size={16} /></button>
            )}
          </div>
        ))}
        {q.options.length < 5 && <button type="button" onClick={() => set({ options: [...q.options, ''] })} className="flex items-center gap-1 text-[13px] text-[#fc4f7b] hover:underline"><Plus size={14} /> Add option</button>}
      </fieldset>
      <input value={q.explanation} disabled={disabled} onChange={(e) => set({ explanation: e.target.value })} className={`${field} mt-3`} placeholder="Short explanation shown in results (optional)" aria-label={`Question ${i + 1} explanation`} />
    </div>
  );
}

function Editor({ id, onChanged, onSelect, msg, setMsg }) {
  const loaded = useAsync(() => (id ? gameApi.adminGet(id) : null), [id]);
  const [form, setForm] = useState(blankForm());
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!id) { setForm(blankForm()); } else if (loaded.data) { setForm(fromApi(loaded.data)); }
  }, [id, loaded.data]);

  if (id && loaded.error) return <ErrorNote error={loaded.error} onRetry={loaded.reload} />;
  if (id && (loaded.loading || !loaded.data)) return <Skeleton className="h-[400px]" />;

  const locked = form.locked;
  const published = form.status === 'published';
  const readOnly = locked;
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function run(fn, ok) {
    setBusy(true); setMsg(null);
    try { const r = await fn(); if (ok) setMsg({ ok: true, text: ok }); await onChanged(); return r; }
    catch (e) { setMsg({ ok: false, text: e.message }); return null; } finally { setBusy(false); }
  }
  const save = async () => {
    const payload = toPayload(form);
    const saved = form.id ? await gameApi.adminUpdate(form.id, payload) : await gameApi.adminCreate(payload);
    setForm(fromApi(saved));
    if (!form.id) onSelect(saved.id);
    return saved;
  };

  return (
    <Card className="p-5 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[20px] font-medium text-white">{form.id ? 'Edit challenge' : 'New challenge'}</h3>
        {form.id && <Badge lifecycle={form.lifecycle} />}
      </div>
      {locked && <p className="mb-4 flex items-center gap-2 rounded-xl border border-amber-400/40 bg-amber-400/10 px-4 py-3 text-[14px] text-amber-200"><Lock size={15} /> Players have started this challenge, so its content is locked to keep the competition fair.</p>}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div><label className="mb-1 block text-[13px] text-[#BBBABA]" htmlFor="c-title">Title</label><input id="c-title" className={field} disabled={readOnly} value={form.title} onChange={set('title')} maxLength={80} /></div>
        <div><label className="mb-1 block text-[13px] text-[#BBBABA]" htmlFor="c-topic">Topic tag</label><input id="c-topic" className={field} disabled={readOnly} value={form.topic} onChange={set('topic')} maxLength={24} /></div>
        <div className="sm:col-span-2"><label className="mb-1 block text-[13px] text-[#BBBABA]" htmlFor="c-desc">Description / introduction</label><textarea id="c-desc" rows={2} className={field} disabled={readOnly} value={form.description} onChange={set('description')} maxLength={300} /></div>
        <div><label className="mb-1 block text-[13px] text-[#BBBABA]" htmlFor="c-date">Challenge date</label><input id="c-date" type="date" className={field} disabled={readOnly} value={form.challengeDate} onChange={set('challengeDate')} /></div>
        <div><label className="mb-1 block text-[13px] text-[#BBBABA]" htmlFor="c-time">Time allowance (minutes)</label><input id="c-time" type="number" min="0.5" max="60" step="0.5" className={field} disabled={readOnly} value={form.timeLimitMinutes} onChange={set('timeLimitMinutes')} /></div>
        <div><label className="mb-1 block text-[13px] text-[#BBBABA]" htmlFor="c-start">Opens (your local time)</label><input id="c-start" type="datetime-local" className={field} disabled={readOnly} value={form.startsAt} onChange={set('startsAt')} /></div>
        <div><label className="mb-1 block text-[13px] text-[#BBBABA]" htmlFor="c-close">Closes (your local time)</label><input id="c-close" type="datetime-local" className={field} disabled={readOnly && form.lifecycle !== 'x'} value={form.closesAt} onChange={set('closesAt')} /></div>
        <div className="sm:col-span-2 sm:max-w-[280px]">
          <span className="mb-1 block text-[13px] text-[#BBBABA]">Attempts allowed per member</span>
          <Dropdown label="Attempts allowed" disabled={readOnly} value={Number(form.maxAttempts)} onChange={(v) => setForm((f) => ({ ...f, maxAttempts: v }))}
            options={[1, 2, 3, 4, 5].map((n) => ({ value: n, label: n === 1 ? '1 attempt (recommended)' : `${n} attempts`, hint: n > 1 ? 'Best valid attempt counts' : undefined }))} />
        </div>
      </div>
      <p className="mt-3 text-[12px] text-[#7d7d7d]">Exactly 5 questions. A draft is never visible to players. A published challenge becomes playable only between its opening and closing times.</p>

      <div className="mt-4 space-y-4">
        {form.questions.map((q, i) => <QuestionEditor key={i} q={q} i={i} disabled={readOnly} onChange={(nq) => setForm((f) => ({ ...f, questions: f.questions.map((x, k) => (k === i ? nq : x)) }))} />)}
      </div>

      {msg && <p role="status" className={`mt-4 text-[14px] ${msg.ok ? 'text-emerald-300' : 'text-[#ff8aa5]'}`}>{msg.text}</p>}
      <div className="mt-5 flex flex-wrap gap-3">
        {!locked && <Button disabled={busy} variant={published ? 'primary' : 'outline'} onClick={() => run(save, published ? 'Changes saved.' : 'Draft saved. It is not visible to players.')}>{published ? 'Save changes' : 'Save draft'}</Button>}
        {!locked && !published && <Button disabled={busy} onClick={() => run(async () => { const s = await save(); const p = await gameApi.adminPublish(s.id); setForm(fromApi(p)); }, 'Published. It will be playable during its scheduled window.')}>Publish</Button>}
        {published && !locked && <Button disabled={busy} variant="outline" onClick={() => run(async () => setForm(fromApi(await gameApi.adminUnpublish(form.id))), 'Unpublished. It is a draft again.')}>Unpublish</Button>}
        {published && form.lifecycle === 'live' && <Button disabled={busy} variant="outline" onClick={() => { if (window.confirm('Close this challenge now? Players mid-attempt can still finish within their time limit.')) run(async () => setForm(fromApi(await gameApi.adminClose(form.id))), 'Challenge closed.'); }}>Close now</Button>}
        {form.id && !published && !locked && <Button disabled={busy} variant="ghost" onClick={() => { if (window.confirm('Delete this draft permanently?')) run(async () => { await gameApi.adminDelete(form.id); onSelect(null); }); }}><Trash2 size={16} /> Delete</Button>}
      </div>
    </Card>
  );
}

function ChallengesTab() {
  const list = useAsync(() => gameApi.adminList(), []);
  const [sel, setSel] = useState(null); // null = new challenge, id = existing
  const [msg, setMsg] = useState(null);
  if (list.error) return <ErrorNote error={list.error} onRetry={list.reload} />;
  if (list.loading && !list.data) return <Skeleton className="h-[400px]" />;
  const rows = list.data;
  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
      <div className="space-y-3">
        <Button className="w-full" variant={sel === null ? 'primary' : 'outline'} onClick={() => { setMsg(null); setSel(null); }}><Plus size={16} /> New challenge</Button>
        <Card className="divide-y divide-[#262626] overflow-hidden">
          {!rows.length ? (
            <EmptyState compact icon={ClipboardList} title="No challenges yet">Create the first one with the form. Nothing is published automatically.</EmptyState>
          ) : rows.map((d) => (
            <button key={d.id} onClick={() => { setMsg(null); setSel(d.id); }} aria-current={sel === d.id}
              className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition ${sel === d.id ? 'bg-[#fc4f7b]/10' : 'hover:bg-white/[0.03]'}`}>
              <span className="min-w-0">
                <span className="block truncate text-[14px] text-white">{d.title}</span>
                <span className="block text-[12px] text-[#9a9a9a]">{formatDayLabel(d.challengeDate)}{d.participants ? ` · ${d.participants} played` : ''}</span>
              </span>
              <Badge lifecycle={d.lifecycle} />
            </button>
          ))}
        </Card>
      </div>
      <Editor key={sel || 'new'} id={sel} msg={msg} setMsg={setMsg} onSelect={setSel} onChanged={async () => list.reload()} />
    </div>
  );
}

function ResultsTab() {
  const list = useAsync(() => gameApi.adminList(), []);
  const [pick, setPick] = useState(null);
  const options = useMemo(() => (list.data || []).map((c) => ({ value: c.id, label: `${formatDayLabel(c.challengeDate)} · ${c.title}`, hint: `${c.lifecycle}${c.participants ? ` · ${c.participants} played` : ''}` })), [list.data]);
  const id = pick || options[0]?.value;
  const res = useAsync(() => (id ? gameApi.adminResults(id) : null), [id]);

  if (list.error) return <ErrorNote error={list.error} onRetry={list.reload} />;
  if (list.loading && !list.data) return <Skeleton className="h-[300px]" />;
  if (!options.length) return <Card><EmptyState icon={ClipboardList} title="No challenges yet">Results will appear here once a challenge exists and members play it.</EmptyState></Card>;
  const data = res.data;
  return (
    <div>
      <div className="mb-5 max-w-[460px]"><Dropdown label="Choose a challenge" value={id} onChange={setPick} options={options} /></div>
      {res.error ? <ErrorNote error={res.error} onRetry={res.reload} /> : res.loading || !data ? <Skeleton className="h-[300px]" /> : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[['Participants', data.totals.participants], ['Ranked (perfect)', data.totals.qualified], ['Attempts', data.totals.attempts], ['In progress', data.totals.inProgress]].map(([l, v]) => (
              <Card key={l} className="p-4"><p className="text-[12px] uppercase tracking-wider text-[#9a9a9a]">{l}</p><p className="exo text-[28px] tabular-nums text-white">{v}</p></Card>
            ))}
          </div>
          <Card className="p-5">
            <h3 className="mb-3 text-[18px] font-medium text-white">Accuracy per question</h3>
            {data.perQuestion.length ? (
              <ul className="space-y-3">
                {data.perQuestion.map((q, i) => {
                  const pct = q.answered ? Math.round((q.correct / q.answered) * 100) : 0;
                  return (
                    <li key={q.id}>
                      <div className="flex justify-between gap-4 text-[13px] text-[#E3E3E3]"><span className="truncate">{i + 1}. {q.text}</span><span className="exo shrink-0 tabular-nums">{q.answered ? `${pct}% (${q.correct}/${q.answered})` : '—'}</span></div>
                      <div className="mt-1 h-2 rounded-full bg-white/10"><div className="h-2 rounded-full bg-[#fc4f7b]" style={{ width: `${pct}%` }} /></div>
                    </li>
                  );
                })}
              </ul>
            ) : <p className="text-[14px] text-[#9a9a9a]">No questions saved yet.</p>}
          </Card>
          <Card className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-[14px]">
              <caption className="sr-only">Participants</caption>
              <thead className="text-[12px] uppercase tracking-wider text-[#9a9a9a]"><tr><th className="px-4 py-3">Rank</th><th className="px-4 py-3">Player</th><th className="px-4 py-3">Score</th><th className="px-4 py-3">Time</th><th className="px-4 py-3">Status</th></tr></thead>
              <tbody className="divide-y divide-[#262626] text-[#E3E3E3]">
                {data.rows.map((r) => (
                  <tr key={r.userId}>
                    <td className="exo px-4 py-2.5">{r.rank ?? '—'}</td>
                    <td className="px-4 py-2.5"><span className="flex items-center gap-2"><Avatar name={r.name} url={r.avatarUrl} size={26} />{r.name}</span></td>
                    <td className="exo px-4 py-2.5">{r.score}/{r.total}</td>
                    <td className="exo px-4 py-2.5 tabular-nums">{formatDuration(r.durationMs)}</td>
                    <td className="px-4 py-2.5">{r.status === 'completed' ? (r.rank ? 'Ranked' : 'Completed') : r.status === 'expired' ? 'Timed out' : 'Invalid'}</td>
                  </tr>
                ))}
                {!data.rows.length && <tr><td colSpan={5} className="px-4 py-8 text-center text-[#9a9a9a]">No participants yet.</td></tr>}
              </tbody>
            </table>
          </Card>
        </div>
      )}
    </div>
  );
}

function ActivityTab() {
  const { data, error, loading, reload } = useAsync(() => gameApi.adminAudit(), []);
  if (error) return <ErrorNote error={error} onRetry={reload} />;
  if (loading && !data) return <Skeleton className="h-[200px]" />;
  if (!data.length) return <Card><EmptyState compact icon={ClipboardList} title="No activity yet">Admin actions (create, publish, close…) are recorded here.</EmptyState></Card>;
  return (
    <Card className="divide-y divide-[#262626] overflow-hidden">
      {data.map((e) => (
        <div key={e.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-[14px]">
          <span className="text-[#E3E3E3]"><span className="text-[#fc4f7b]">{e.action}</span>{e.details?.title ? ` · ${e.details.title}` : ''}</span>
          <span className="text-[12px] text-[#9a9a9a]">{e.actor || 'unknown'} · {formatDateTime(e.at)}</span>
        </div>
      ))}
    </Card>
  );
}

export default function GameCentreAdmin() {
  const { player, signOut } = usePlayer();
  const [tab, setTab] = useState('challenges');
  // keep the hidden admin page out of search results
  useEffect(() => {
    const m = document.createElement('meta');
    m.name = 'robots'; m.content = 'noindex, nofollow';
    document.head.appendChild(m);
    return () => { document.head.removeChild(m); };
  }, []);
  const head = <div className="mb-8 text-center"><Eyebrow>Admin</Eyebrow><h1 className="mt-4 text-[36px] font-semibold tracking-wide text-[#E3E3E3] lg:text-[48px]">Manage challenges</h1></div>;

  let body;
  if (player === undefined) body = <Skeleton className="h-[300px]" />;
  else if (!player) {
    body = <Card className="mx-auto max-w-[440px] p-6"><div className="mb-4 flex items-center gap-2 text-[20px] font-medium text-white"><Lock size={18} className="text-[#fc4f7b]" /> Administrator sign-in</div><AuthForm admin initialMode="signin" note="Sign in with an administrator account. To create one you need the admin access code." /></Card>;
  } else if (player.role !== 'admin') {
    body = <Card className="mx-auto max-w-[520px]"><EmptyState icon={ShieldAlert} title="Administrators only" action={<div className="flex flex-wrap justify-center gap-3"><Button to={ROUTES.home} variant="outline">Back to Game Centre</Button><Button variant="ghost" onClick={signOut}>Sign out</Button></div>}>Your account doesn't have permission to manage challenges.</EmptyState></Card>;
  } else {
    body = (
      <>
        <div className="mb-6 flex flex-wrap gap-2" role="tablist">
          {[['challenges', 'Challenges'], ['import', 'Import questions'], ['results', 'Participants & results'], ['activity', 'Activity log']].map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`rounded-full border px-4 py-1.5 text-[14px] transition ${tab === k ? 'border-[#fc4f7b] bg-[#fc4f7b]/15 text-white' : 'border-[#313131] text-[#BBBABA] hover:text-white'}`}>{l}</button>
          ))}
        </div>
        {tab === 'challenges' ? <ChallengesTab /> : tab === 'import' ? <QuestionImport onOpenChallenges={() => setTab('challenges')} /> : tab === 'results' ? <ResultsTab /> : <ActivityTab />}
        <p className="mt-10 text-center text-[12px] text-[#7d7d7d]"><Link to={ROUTES.home} className="underline underline-offset-4 hover:text-white">Back to Game Centre</Link> · Times shown in your local time zone ({toDateInput(Date.now())}).</p>
      </>
    );
  }
  return <div className="mx-auto max-w-[1200px] px-5 pt-8 md:px-10 lg:pt-12">{head}{body}</div>;
}
