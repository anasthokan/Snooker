import { useEffect, useState } from 'react';
import { fetchPublicTournament } from '../../api/tournamentLive';
import { overlayModel, type OverlayModel } from '../../utils/tournament';
import './ScoreOverlay.css';

export default function ScoreOverlay() {
  const [model, setModel] = useState<OverlayModel | null>(null);

  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const root = document.getElementById('root');
    const previous = {
      html: html.style.background,
      body: body.style.background,
      root: root?.style.background ?? '',
    };
    html.style.background = 'transparent';
    body.style.background = 'transparent';
    if (root) root.style.background = 'transparent';
    return () => {
      html.style.background = previous.html;
      body.style.background = previous.body;
      if (root) root.style.background = previous.root;
    };
  }, []);

  useEffect(() => {
    let stop = false;
    const load = async () => {
      try {
        const board = await fetchPublicTournament();
        if (stop) return;
        setModel(overlayModel(board));
      } catch {
        if (!stop) setModel(null);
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
  }, []);

  if (!model) {
    return (
      <div className="overlay-page">
        <p className="overlay-sample">Waiting for the local scoreboard.</p>
      </div>
    );
  }

  return (
    <div className="overlay-page">
      <div className="overlay-hud">
        <div className="overlay-flags">
          <div className="overlay-flag">
            <span>AHEAD</span>
            <strong>{model.ahead}</strong>
          </div>
          <div className="overlay-flag">
            <span>REMAINING</span>
            <strong>{model.remaining}</strong>
          </div>
        </div>
        <div className="overlay-bar">
          <div className="overlay-name"><span>{model.nameA}</span></div>
          <div className="overlay-points">{model.pointsA}</div>
          <div className="overlay-frames">
            <span>{model.framesA}</span>
            <em>({model.frameNo})</em>
            <span>{model.framesB}</span>
          </div>
          <div className="overlay-points">{model.pointsB}</div>
          <div className="overlay-name overlay-name--right">
            <span>{model.nameB}</span>
            <i className="overlay-arrow" />
          </div>
        </div>
      </div>
    </div>
  );
}
