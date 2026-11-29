# Game Centre (frontend)

Contains no game data. Every challenge, question, leaderboard and history row comes from
the backend in `/backend` through `api.js`. Set `VITE_QAC_API_URL` (see root `.env.example`).
Errors and empty results render honest states; nothing falls back to sample data.
Routes (in `src/App.jsx`): `/game-centre`, `/play`, `/results/:id`, `/leaderboard/:id?`, `/admin` (admin accounts only).
`components/Dropdown.jsx` is the accessible custom select used for the leaderboard picker and attempt limit.
