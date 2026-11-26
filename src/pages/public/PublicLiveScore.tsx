import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { fetchPublicTournament } from '../../api/tournamentLive';
import KeepTournamentGoing from '../tenant/KeepTournamentGoing';
import type { TournamentState } from '../../utils/tournament';

export default function PublicLiveScore() {
  const { token = '' } = useParams();
  const [board, setBoard] = useState<TournamentState | null>(null);
  const [error, setError] = useState('');
  const loaded = useRef(false);

  useEffect(() => {
    if (!token) return;
    let stop = false;

    const load = async () => {
      try {
        const next = await fetchPublicTournament(token);
        if (!stop) {
          loaded.current = true;
          setBoard(next);
          setError('');
        }
      } catch {
        if (!stop && !loaded.current) setError('This score link is not available.');
      }
    };

    void load();
    const timer = window.setInterval(() => void load(), 4000);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, [token]);

  return (
    <div className="live-score-page">
      <header className="live-score-banner">
        <div>
          <h1>Live scores</h1>
          <p>View only. Scores update automatically.</p>
        </div>
      </header>
      {error ? (
        <p className="toast-error">{error}</p>
      ) : (
        <KeepTournamentGoing readOnly liveBoard={board} />
      )}
    </div>
  );
}
