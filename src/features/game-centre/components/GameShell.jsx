import React, { useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { X } from 'lucide-react';
import Logo from '../../../assets/QueenAritCircleLogo.webp';
import centerglow from '../../../assets/centerglow.svg';
import innerglow from '../../../assets/footerglow.webp';
import { usePlayer } from '../hooks';
import PlayerProvider from './PlayerProvider';
import { Avatar, Card } from './ui';
import { AuthForm, ProfileForm } from './AuthForm';
import { ROUTES } from '../config';

const NAV = [
  { to: ROUTES.home, label: 'Game Centre', end: true },
  { to: ROUTES.leaderboard(), label: 'Leaderboard' },
];

function ProfileChip() {
  const { player, signOut } = usePlayer();
  const [open, setOpen] = useState(false);
  if (player === undefined) return <span className="h-10 w-24" />;
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="flex items-center gap-2 rounded-full border border-[#313131] bg-[#141414]/80 py-1 pl-1 pr-4 text-[14px] text-[#E3E3E3] hover:border-[#fc4f7b] transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#fc4f7b]"
      >
        <Avatar name={player?.displayName || '?'} url={player?.avatarUrl} size={32} />
        <span className="max-w-[110px] truncate">{player ? player.displayName : 'Sign in'}</span>
      </button>
      {open && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label={player ? 'Your profile' : 'Sign in'} onClick={() => setOpen(false)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-[460px]">
            <Card className="p-6 bg-[#141414]">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-white text-[20px] font-medium">{player ? 'Your profile' : 'Join the arena'}</h2>
                <button onClick={() => setOpen(false)} aria-label="Close" className="text-[#BBBABA] hover:text-white"><X size={20} /></button>
              </div>
              {player ? (
                <>
                  <ProfileForm onDone={() => setOpen(false)} onCancel={() => setOpen(false)} />
                  <button onClick={() => { signOut(); setOpen(false); }} className="mt-5 text-[13px] text-[#BBBABA] underline underline-offset-4 hover:text-white">Sign out</button>
                </>
              ) : <AuthForm onDone={() => setOpen(false)} />}
            </Card>
          </div>
        </div>
      )}
    </>
  );
}

const navCls = ({ isActive }) => `relative group transition ${isActive ? 'text-white' : 'text-[#BBBABA] hover:text-white'}`;

function Shell() {
  const { pathname } = useLocation();
  const focus = pathname === ROUTES.play; // distraction-free during a run
  const { player } = usePlayer();
  const nav = player?.role === 'admin' ? [...NAV, { to: ROUTES.admin, label: 'Admin' }] : NAV;

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#0E0E0E] antialiased inter text-left">
      <img src={centerglow} alt="" className="mobile:max-lg:hidden absolute top-0 left-1/2 -translate-x-1/2 w-[900px] pointer-events-none select-none" />
      <img src={innerglow} alt="" className="absolute lg:hidden top-5 w-full h-[600px] object-cover pointer-events-none select-none opacity-80" />

      <header className="relative z-20 px-5 md:px-10 pt-4 text-[#BBBABA]">
        <div className="flex items-center justify-between">
          <Link to="/" aria-label="Queen Arit Circle home"><img className="h-16" src={Logo} alt="Queen Arit Circle" /></Link>
          {!focus && (
            <div className="flex items-center gap-7 xl:gap-10 tracking-wide">
              <nav aria-label="Game Centre" className="hidden lg:flex gap-7 xl:gap-10 text-[15px] xl:text-[19px]">
                {nav.map((n) => (
                  <NavLink key={n.to} to={n.to} end={n.end} className={navCls}>
                    {({ isActive }) => (<>{n.label}<span className={`absolute left-0 -bottom-1 h-[2px] bg-[#fc4f7b] transition-all duration-300 ${isActive ? 'w-full' : 'w-0 group-hover:w-full'}`} /></>)}
                  </NavLink>
                ))}
              </nav>
              <ProfileChip />
            </div>
          )}
        </div>
        {!focus && (
          <nav aria-label="Game Centre" className="lg:hidden mt-3 flex justify-center gap-2 text-[14px]">
            {nav.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => `rounded-full border px-4 py-1.5 transition ${isActive ? 'border-[#fc4f7b] bg-[#fc4f7b]/15 text-white' : 'border-[#313131] text-[#BBBABA]'}`}>{n.label}</NavLink>
            ))}
          </nav>
        )}
      </header>

      <main className="relative z-10">
        <Outlet />
      </main>

      {!focus && (
        <footer className="relative z-10 mt-20 border-t border-[#313131] px-5 md:px-10 py-6 text-[12px] text-[#CECECE]/70 flex flex-col sm:flex-row items-center justify-between gap-3">
          <p>© 2025 Queen Arit Circle. All Rights Reserved.</p>
          <div className="flex gap-5">
            <Link to="/" className="hover:text-white">Back to the community site</Link>
            <Link to="/rules" className="hover:text-white">Community rules</Link>
          </div>
        </footer>
      )}
    </div>
  );
}

export default function GameShell() {
  return (
    <PlayerProvider>
      <Shell />
    </PlayerProvider>
  );
}
