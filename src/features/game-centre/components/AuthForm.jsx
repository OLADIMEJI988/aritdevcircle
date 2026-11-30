import React, { useRef, useState } from 'react';
import { Camera } from 'lucide-react';
import { Avatar, Button } from './ui';
import { fileToAvatar } from '../api';
import { usePlayer } from '../hooks';

const input = 'w-full rounded-xl border border-[#3a3a3a] bg-[#0E0E0E] px-4 py-2.5 text-white placeholder:text-[#6b6b6b] focus:border-[#fc4f7b] focus:outline-none';

/** Sign in / create account against the Game Centre backend. */
export function AuthForm({ onDone, initialMode = 'signin', note, admin = false }) {
  const { signIn, register, adminSignIn, adminRegister } = usePlayer();
  const [mode, setMode] = useState(initialMode);
  const [f, setF] = useState({ email: '', password: '', displayName: '', inviteCode: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      if (admin) {
        if (mode === 'signin') await adminSignIn({ email: f.email, password: f.password });
        else await adminRegister(f);
      } else if (mode === 'signin') await signIn({ email: f.email, password: f.password });
      else await register({ email: f.email, password: f.password, displayName: f.displayName });
      onDone?.();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit} className="space-y-4 text-left">
      <div className="flex gap-2" role="tablist">
        {[['signin', 'Sign in'], ['register', 'Create account']].map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={mode === k} onClick={() => { setMode(k); setError(''); }}
            className={`rounded-full border px-4 py-1.5 text-[14px] transition ${mode === k ? 'border-[#fc4f7b] bg-[#fc4f7b]/15 text-white' : 'border-[#313131] text-[#BBBABA] hover:text-white'}`}>{l}</button>
        ))}
      </div>
      {note && <p className="text-[14px] text-[#BBBABA]">{note}</p>}
      {mode === 'register' && (
        <div>
          <label htmlFor="qac-dn" className="mb-1 block text-[13px] text-[#BBBABA]">Display name (shown on the leaderboard)</label>
          <input id="qac-dn" className={input} value={f.displayName} onChange={set('displayName')} maxLength={24} required autoComplete="nickname" placeholder="e.g. Ada O." />
        </div>
      )}
      <div>
        <label htmlFor="qac-em" className="mb-1 block text-[13px] text-[#BBBABA]">Email</label>
        <input id="qac-em" type="email" className={input} value={f.email} onChange={set('email')} required autoComplete="email" />
      </div>
      <div>
        <label htmlFor="qac-pw" className="mb-1 block text-[13px] text-[#BBBABA]">Password{mode === 'register' ? ' (8+ characters)' : ''}</label>
        <input id="qac-pw" type="password" className={input} value={f.password} onChange={set('password')} required minLength={mode === 'register' ? 8 : undefined} autoComplete={mode === 'register' ? 'new-password' : 'current-password'} />
      </div>
      {admin && mode === 'register' && (
        <div>
          <label htmlFor="qac-ic" className="mb-1 block text-[13px] text-[#BBBABA]">Admin access code</label>
          <input id="qac-ic" type="password" className={input} value={f.inviteCode} onChange={set('inviteCode')} required autoComplete="off" spellCheck={false} />
        </div>
      )}
      {error && <p role="alert" className="text-[14px] text-[#ff8aa5]">{error}</p>}
      <Button type="submit" disabled={busy}>{busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Create account'}</Button>
    </form>
  );
}

/** Edit display name and photo of the signed-in member. */
export function ProfileForm({ onDone, onCancel }) {
  const { player, updateProfile } = usePlayer();
  const [name, setName] = useState(player?.displayName || '');
  const [avatar, setAvatar] = useState(undefined); // undefined = unchanged, null = removed
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  const shown = avatar === undefined ? player?.avatarUrl : avatar;

  async function pick(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    try { setAvatar(await fileToAvatar(file)); setError(''); } catch (err) { setError(err.message); }
  }
  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      await updateProfile({ displayName: name, ...(avatar !== undefined ? { avatarUrl: avatar } : {}) });
      onDone?.();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit} className="space-y-4 text-left">
      <div className="flex items-center gap-4">
        <button type="button" onClick={() => fileRef.current?.click()} className="group relative rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#fc4f7b]" aria-label="Choose a profile photo">
          <Avatar name={name || '?'} url={shown} size={64} />
          <span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/55 opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100"><Camera size={20} className="text-white" /></span>
        </button>
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={pick} />
        <div className="flex-1">
          <label htmlFor="qac-pname" className="mb-1 block text-[13px] text-[#BBBABA]">Display name</label>
          <input id="qac-pname" className={input} value={name} onChange={(e) => setName(e.target.value)} maxLength={24} required />
        </div>
      </div>
      {shown && <button type="button" onClick={() => setAvatar(null)} className="text-[13px] text-[#BBBABA] underline hover:text-white">Remove photo</button>}
      {error && <p role="alert" className="text-[14px] text-[#ff8aa5]">{error}</p>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={busy || name.trim().length < 2}>{busy ? 'Saving…' : 'Save profile'}</Button>
        {onCancel && <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>}
      </div>
    </form>
  );
}
