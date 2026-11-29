import React from "react";
import { BrowserRouter, Routes, Route } from 'react-router-dom'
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
          <Route path="admin" element={<GameCentreAdmin />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
export default App
