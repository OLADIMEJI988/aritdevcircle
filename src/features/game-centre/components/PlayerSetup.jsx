import React, { useRef, useState } from 'react';
import { Camera } from 'lucide-react';
import { Avatar, Button } from './ui';
import { fileToAvatar } from '../api';
import { usePlayer } from '../hooks';

/** Display name + optional photo. Used to join the arena and to edit the profile. */
export default function PlayerSetup({ onDone, submitLabel = 'Save & continue', onCancel }) {
  const { player, saveProfile } = usePlayer();
  const [name, setName] = useState(player?.name || '');
  const [avatar, setAvatar] = useState(undefined); // undefined = unchanged, null = removed
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  const shownAvatar = avatar === undefined ? player?.avatarUrl : avatar;

  async function pick(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    try { setAvatar(await fileToAvatar(file)); setError(''); } catch (err) { setError(err.message); }
  }
  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      await saveProfile({ name, avatarUrl: avatar });
      onDone?.();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit} className="space-y-4 text-left">
      <div className="flex items-center gap-4">
        <button type="button" onClick={() => fileRef.current?.click()} className="relative group rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#fc4f7b]" aria-label="Choose a profile photo">
          <Avatar name={name || '?'} url={shownAvatar} size={64} />
          <span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/55 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition"><Camera size={20} className="text-white" /></span>
        </button>
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={pick} />
        <div className="flex-1">
          <label htmlFor="qac-name" className="block text-[13px] text-[#BBBABA] mb-1">Display name (shown on the leaderboard)</label>
          <input
            id="qac-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={24} required autoComplete="nickname"
            placeholder="e.g. Ada O."
            className="w-full rounded-xl border border-[#3a3a3a] bg-[#0E0E0E] px-4 py-2.5 text-white placeholder:text-[#6b6b6b] focus:border-[#fc4f7b] focus:outline-none"
          />
        </div>
      </div>
      {shownAvatar && <button type="button" onClick={() => setAvatar(null)} className="text-[13px] text-[#BBBABA] underline hover:text-white">Remove photo</button>}
      {error && <p role="alert" className="text-[14px] text-[#ff8aa5]">{error}</p>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={busy || name.trim().length < 2}>{busy ? 'Saving…' : submitLabel}</Button>
        {onCancel && <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>}
      </div>
    </form>
  );
}
