import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { fetchPublicTournament } from '../../api/tournamentLive';
import KeepTournamentGoing from '../tenant/KeepTournamentGoing';
import type { TournamentState } from '../../utils/tournament';

export default function PublicLiveScore() {
  const { token = '' } = useParams();
  const [board, setBoard] = useState<TournamentState | null>(null);
  const [error, setError] = useState('');
  const loaded = useRef(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const fitRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let stop = false;

    const load = async () => {
      try {
        const next = await fetchPublicTournament(token || undefined);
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
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stop = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [token]);

  useLayoutEffect(() => {
    const stage = stageRef.current;
    const fit = fitRef.current;
    if (!stage || !fit) return;

    const apply = () => {
      const width = Math.max(fit.scrollWidth, 1);
      const height = Math.max(fit.scrollHeight, 1);
      const scale = Math.min((stage.clientWidth - 2) / width, (stage.clientHeight - 2) / height);
      const safe = Number.isFinite(scale) && scale > 0 ? scale : 1;
      fit.style.transform = `scale(${safe})`;
      fit.style.left = `${(stage.clientWidth - width * safe) / 2}px`;
      fit.style.top = `${(stage.clientHeight - height * safe) / 2}px`;
    };

    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(stage);
    window.addEventListener('resize', apply);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', apply);
    };
  }, [board, error]);

  return (
    <div className="live-score-page">
      <div className="live-score-stage" ref={stageRef}>
        <div className="live-score-fit" ref={fitRef}>
          <header className="live-score-banner">
            <h1>Live scores</h1>
          </header>
          {error ? (
            <p className="toast-error">{error}</p>
          ) : (
            <KeepTournamentGoing readOnly liveBoard={board} />
          )}
        </div>
      </div>
    </div>
  );
}
