import React from "react";
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import './App.css'
import './index.css' 
import LandingPage from './pages/LandingPage';
import ScrollToTop from "./components/ScrollToTop";
import HackathonPageRework from "./pages/HackathonPageRework";
import Rules from "./pages/Rules";
import Challenges from "./pages/Challenges";
import GameShell from "./features/game-centre/components/GameShell";
import GameCentre from "./pages/GameCentre";
import GameCentrePlay from "./pages/GameCentrePlay";
import GameCentreResults from "./pages/GameCentreResults";
import GameCentreLeaderboard from "./pages/GameCentreLeaderboard";
import GameCentreAdmin from "./pages/GameCentreAdmin";
import { ADMIN_ENTRY_PATH, ROUTES } from "./features/game-centre/config";

function App() {
  return (
    <BrowserRouter>
    <ScrollToTop />
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/hackathon" element={<HackathonPageRework />} />
        <Route path="/rules" element={<Rules />} />
        <Route path="/Challenges" element={<Challenges />} />
        <Route path="/game-centre" element={<GameShell />}>
          <Route index element={<GameCentre />} />
          <Route path="play" element={<GameCentrePlay />} />
          <Route path="results/:challengeId" element={<GameCentreResults />} />
          <Route path="leaderboard/:challengeId?" element={<GameCentreLeaderboard />} />
          {/* the old /game-centre/admin (and any other unknown Game Centre address) no longer exposes admin pages */}
          <Route path="*" element={<Navigate to={ROUTES.home} replace />} />
        </Route>
        {/* hidden admin entry: sign-in / admin sign-up / dashboard. Access is enforced by the API, not by this path. */}
        <Route path={ADMIN_ENTRY_PATH} element={<GameShell />}>
          <Route index element={<GameCentreAdmin />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
export default App
