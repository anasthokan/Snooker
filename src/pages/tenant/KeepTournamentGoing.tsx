import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  clearPublishedTournament,
  fetchMyTournament,
  markSynced,
  publicScoreUrl,
  publishTournament,
  savedShareToken,
  savedSyncAt,
  tournamentActivity,
} from '../../api/tournamentLive';
import {
  addMatchFrame,
  buildCompetitorList,
  canPickWinner,
  competitorCountLabel,
  createGroupedTournament,
  findMatch,
  frameResult,
  frameTally,
  GROUP_META,
  groupMatchPlan,
  getChampion,
  getNextMatch,
  isMatchDecided,
  loadTournament,
  matchContext,
  removeMatchFrame,
  roundLabel,
  saveTournament,
  setMatchWinner,
  type BracketMatch,
  type Competitor,
  type GroupBracket,
  type GroupId,
  type MatchPairing,
  type TournamentMode,
  type TournamentState,
} from '../../utils/tournament';
import './KeepTournamentGoing.css';

function matchLabel(match: { slotA: { label: string } | null; slotB: { label: string } | null }) {
  const a = match.slotA?.label ?? 'TBD';
  const b = match.slotB?.label ?? 'TBD';
  return `${a} vs ${b}`;
}

function BracketSlot({
  label,
  tone,
  winner,
  muted,
  onClick,
}: {
  label: string;
  tone: string;
  winner?: boolean;
  muted?: boolean;
  onClick?: () => void;
}) {
  const className = `bracket-cell bracket-cell--${tone}${winner ? ' bracket-cell--winner' : ''}${muted ? ' bracket-cell--muted' : ''}`;
  if (!onClick) return <div className={className}>{label}</div>;
  return (
    <button type="button" className={className} onClick={onClick}>
      {label}
    </button>
  );
}

function BracketPair({
  match,
  tone,
  selected,
  onSelect,
}: {
  match: BracketMatch;
  tone: string;
  selected?: boolean;
  onSelect: (matchId: string) => void;
}) {
  const empty = !match.slotA && !match.slotB;
  const open = !!(match.slotA && match.slotB && match.slotA.label !== 'BYE' && match.slotB.label !== 'BYE');
  const tally = frameTally(match);
  const hasFrames = (match.frames?.length ?? 0) > 0;
  return (
    <div className={`bracket-pair${empty ? ' bracket-pair--empty' : ''}${open ? ' bracket-pair--open' : ''}${selected ? ' bracket-pair--selected' : ''}`}>
      <BracketSlot
        label={match.slotA?.label ?? 'TBD'}
        tone={tone}
        muted={match.slotA?.label === 'BYE'}
        winner={!!match.winnerId && match.winnerId === match.slotA?.id}
        onClick={open ? () => onSelect(match.id) : undefined}
      />
      <BracketSlot
        label={match.slotB?.label ?? 'TBD'}
        tone={tone}
        muted={match.slotB?.label === 'BYE'}
        winner={!!match.winnerId && match.winnerId === match.slotB?.id}
        onClick={open ? () => onSelect(match.id) : undefined}
      />
      {hasFrames && <span className="bracket-tally">{tally.a}–{tally.b}</span>}
    </div>
  );
}

function ScoreSheet({
  match,
  readOnly = false,
  onAdd,
  onRemove,
  onFinish,
}: {
  match: BracketMatch;
  readOnly?: boolean;
  onAdd: (scoreA: number, scoreB: number) => void;
  onRemove: (index: number) => void;
  onFinish: (winnerId: string) => void;
}) {
  const [scoreA, setScoreA] = useState('');
  const [scoreB, setScoreB] = useState('');
  const frames = match.frames ?? [];
  const tally = frameTally(match);
  const locked = readOnly || !!match.winnerId;
  const leader =
    tally.a === tally.b ? null : tally.a > tally.b ? match.slotA : match.slotB;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const a = Number(scoreA);
    const b = Number(scoreB);
    if (scoreA.trim() === '' || scoreB.trim() === '' || Number.isNaN(a) || Number.isNaN(b)) return;
    onAdd(a, b);
    setScoreA('');
    setScoreB('');
  };

  return (
    <div className="score-sheet">
      <div className="score-sheet-head">
        <span>{match.slotA?.label}</span>
        <span className="tournament-vs">vs</span>
        <span>{match.slotB?.label}</span>
      </div>
      <table className="score-table">
        <thead>
          <tr>
            <th />
            <th>{match.slotA?.label}</th>
            <th>{match.slotB?.label}</th>
            <th>Frame winner</th>
          </tr>
        </thead>
        <tbody>
          {frames.length === 0 && (
            <tr>
              <td colSpan={4} className="score-empty">No frames yet. Enter both scores and add a frame.</td>
            </tr>
          )}
          {frames.map((frame, index) => {
            const result = frameResult(frame);
            const winner =
              result === 'A' ? match.slotA?.label : result === 'B' ? match.slotB?.label : 'Tie';
            return (
              <tr key={`${match.id}-${index}`}>
                <td>Match {index + 1}</td>
                <td className={result === 'A' ? 'score-win' : ''}>{frame.a}</td>
                <td className={result === 'B' ? 'score-win' : ''}>{frame.b}</td>
                <td>
                  {winner}
                  {!locked && (
                    <button type="button" className="score-remove" onClick={() => onRemove(index)}>
                      Remove
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="score-tally">
        Frames {tally.a} – {tally.b}
        {leader ? ` · ${leader.label} leads` : frames.length > 0 ? ' · level' : ''}
      </p>
      {!locked && (
        <form className="score-entry" onSubmit={submit}>
          <label>
            {match.slotA?.label}
            <input
              className="form-input"
              type="number"
              min={0}
              inputMode="numeric"
              value={scoreA}
              onChange={(event) => setScoreA(event.target.value)}
            />
          </label>
          <label>
            {match.slotB?.label}
            <input
              className="form-input"
              type="number"
              min={0}
              inputMode="numeric"
              value={scoreB}
              onChange={(event) => setScoreB(event.target.value)}
            />
          </label>
          <button type="submit" className="btn btn-secondary">Add frame</button>
        </form>
      )}
      {!locked && leader && (
        <button type="button" className="btn btn-primary" onClick={() => onFinish(leader.id)}>
          {leader.label} wins the match
        </button>
      )}
      {locked && leader && <p className="score-tally">{leader.label} won this match.</p>}
    </div>
  );
}

function GroupColumn({
  group,
  tone,
  place,
  selectedId,
  onSelect,
}: {
  group: GroupBracket;
  tone: string;
  place: string;
  selectedId: string | null;
  onSelect: (matchId: string) => void;
}) {
  const reverse = place.endsWith('right');
  return (
    <section className={`bracket-group bracket-group--${place}`}>
      <h3 className={`bracket-group-title bracket-cell--${tone}`}>{group.label}</h3>
      {group.rounds.length === 0 ? (
        <p className="tournament-hint">Empty</p>
      ) : (
        <div className={`bracket-columns${reverse ? ' bracket-columns--reverse' : ''}`}>
          {group.rounds.map((round, index) => (
            <div key={index} className="bracket-column">
              {round.map((match) => (
                <BracketPair
                  key={match.id}
                  match={match}
                  tone={tone}
                  selected={match.id === selectedId}
                  onSelect={onSelect}
                />
              ))}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export default function KeepTournamentGoing({
  readOnly = false,
  liveBoard = null,
}: {
  readOnly?: boolean;
  liveBoard?: TournamentState | null;
}) {
  const [tournament, setTournament] = useState<TournamentState | null>(readOnly ? liveBoard : null);
  const [mode, setMode] = useState<TournamentMode>('single');
  const [namesText, setNamesText] = useState('');
  const [error, setError] = useState('');
  const [step, setStep] = useState<'names' | 'groups' | 'pair'>('names');
  const [competitors, setCompetitors] = useState<Competitor[]>([]);
  const [buckets, setBuckets] = useState<Record<GroupId, string[]>>({ A: [], B: [], C: [], D: [] });
  const [activeGroup, setActiveGroup] = useState<GroupId>('A');
  const [pairsByGroup, setPairsByGroup] = useState<Record<GroupId, MatchPairing[]>>({
    A: [],
    B: [],
    C: [],
    D: [],
  });
  const [pickA, setPickA] = useState<string | null>(null);
  const [pickB, setPickB] = useState<string | null>(null);
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [shareNote, setShareNote] = useState('');
  const [ready, setReady] = useState(readOnly);
  const stepRef = useRef(step);
  const tournamentRef = useRef(tournament);
  const savingRef = useRef(false);
  const seenMsRef = useRef(0);
  const readyRef = useRef(readOnly);
  stepRef.current = step;
  tournamentRef.current = tournament;

  useEffect(() => {
    if (readOnly) {
      setTournament(liveBoard ?? null);
      return;
    }

    let stop = false;

    const adopt = (board: TournamentState, updatedMs: number) => {
      saveTournament(board);
      const repaired = loadTournament() ?? board;
      seenMsRef.current = updatedMs;
      markSynced(updatedMs);
      setTournament(repaired);
    };

    const pushLocal = async (board: TournamentState) => {
      setTournament(board);
      savingRef.current = true;
      try {
        const meta = await publishTournament(board);
        if (!stop) seenMsRef.current = meta.updatedMs;
      } catch {
        if (!stop) {
          setShareNote('Saved on this PC only. Open Tournaments again when the server is reachable.');
        }
      } finally {
        savingRef.current = false;
      }
    };

    const reconcile = async () => {
      const local = loadTournament();
      try {
        const remote = await fetchMyTournament();
        if (stop) return;
        if (!remote) {
          if (local) await pushLocal(local);
          else setTournament(null);
          return;
        }
        if (!local) {
          adopt(remote.board, remote.updatedMs);
          return;
        }
        const synced = savedSyncAt();
        if (!synced) {
          if (tournamentActivity(local) >= tournamentActivity(remote.board)) await pushLocal(local);
          else adopt(remote.board, remote.updatedMs);
          return;
        }
        if (remote.updatedMs > synced) adopt(remote.board, remote.updatedMs);
        else {
          setTournament(local);
          seenMsRef.current = synced;
        }
      } catch {
        if (!stop) {
          setTournament(local);
          seenMsRef.current = savedSyncAt();
        }
      }
    };

    const tick = async () => {
      if (!readyRef.current || savingRef.current || stop) return;
      if (stepRef.current !== 'names' && !tournamentRef.current) return;
      try {
        const remote = await fetchMyTournament();
        if (stop || savingRef.current) return;
        if (!remote) {
          if (tournamentRef.current && seenMsRef.current) {
            saveTournament(null);
            seenMsRef.current = 0;
            markSynced(0);
            setTournament(null);
          }
          return;
        }
        if (remote.updatedMs > seenMsRef.current) {
          if (stepRef.current !== 'names' && !tournamentRef.current) return;
          adopt(remote.board, remote.updatedMs);
        }
      } catch {
        // Keep the board already on screen if this refresh fails.
      }
    };

    void reconcile().finally(() => {
      if (stop) return;
      readyRef.current = true;
      setReady(true);
    });
    const timer = window.setInterval(() => void tick(), 4000);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, [readOnly, liveBoard]);

  const nextMatch = useMemo(
    () => (tournament ? getNextMatch(tournament) : null),
    [tournament]
  );

  const champion = useMemo(
    () => (tournament?.championId ? getChampion(tournament) : null),
    [tournament]
  );

  const playerCount = namesText
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean).length;

  const persist = (next: TournamentState | null) => {
    setTournament(next);
    saveTournament(next);
    savingRef.current = true;
    const job = next
      ? publishTournament(next).then((meta) => {
          seenMsRef.current = meta.updatedMs;
        })
      : clearPublishedTournament().then(() => {
          seenMsRef.current = 0;
        });
    void job
      .catch(() => {
        setShareNote('Saved on this PC only. The other PC will not see this change until the server accepts it.');
      })
      .finally(() => {
        savingRef.current = false;
      });
  };

  const handleShare = async () => {
    if (!tournament) return;
    savingRef.current = true;
    try {
      const meta = await publishTournament(tournament);
      seenMsRef.current = meta.updatedMs;
      const url = publicScoreUrl();
      try {
        await navigator.clipboard.writeText(url);
        setShareNote(`Link copied. Anyone can view scores at ${url}`);
      } catch {
        setShareNote(`Share this link. Anyone can view scores: ${url}`);
      }
    } catch {
      const existing = savedShareToken();
      setShareNote(
        existing
          ? `Could not update the link. Last link: ${publicScoreUrl()}`
          : 'Could not create the link. Check that the API is running.'
      );
    } finally {
      savingRef.current = false;
    }
  };

  const placedIds = new Set(Object.values(buckets).flat());
  const unassigned = competitors.filter((c) => !placedIds.has(c.id));
  const competitorsIn = (groupId: GroupId) =>
    (buckets[groupId] ?? []).map((id) => competitors.find((c) => c.id === id)).filter(Boolean) as Competitor[];
  const activePlayers = competitorsIn(activeGroup);
  const activePlan = groupMatchPlan(activePlayers.length);
  const activePaired = new Set((pairsByGroup[activeGroup] ?? []).flatMap((pair) => [pair.aId, pair.bId]));
  const activeAvailable = activePlayers.filter((c) => !activePaired.has(c.id));

  const labelOf = (id: string | null) => competitors.find((c) => c.id === id)?.label ?? '';

  const handleChooseGroups = () => {
    setError('');
    const { competitors: list, error: err } = buildCompetitorList(namesText, mode);
    if (err || list.length < 2) {
      setError(err ?? 'Enter at least 2 players.');
      return;
    }
    setCompetitors(list);
    setBuckets({ A: [], B: [], C: [], D: [] });
    setPairsByGroup({ A: [], B: [], C: [], D: [] });
    setActiveGroup('A');
    setPickA(null);
    setPickB(null);
    setStep('groups');
  };

  const handleAssign = (id: string) => {
    setBuckets((current) => {
      const next: Record<GroupId, string[]> = { A: [], B: [], C: [], D: [] };
      (Object.keys(next) as GroupId[]).forEach((key) => {
        next[key] = current[key].filter((playerId) => playerId !== id);
      });
      next[activeGroup] = [...next[activeGroup], id];
      return next;
    });
    setError('');
  };

  const handleUnassign = (id: string) => {
    setBuckets((current) => {
      const next = { ...current };
      (Object.keys(next) as GroupId[]).forEach((key) => {
        next[key] = next[key].filter((playerId) => playerId !== id);
      });
      return next;
    });
  };

  const handleGoToMatches = () => {
    if (unassigned.length > 0) {
      setError('Put every player into a group.');
      return;
    }
    setPairsByGroup({ A: [], B: [], C: [], D: [] });
    setPickA(null);
    setPickB(null);
    setError('');
    setStep('pair');
  };

  const handlePick = (id: string) => {
    if (activePaired.has(id) || (pairsByGroup[activeGroup] ?? []).length >= activePlan.matches) return;
    if (pickA === id) {
      setPickA(null);
      return;
    }
    if (pickB === id) {
      setPickB(null);
      return;
    }
    if (!pickA) setPickA(id);
    else if (!pickB) setPickB(id);
    else setPickB(id);
  };

  const handleAddMatch = () => {
    if (!pickA || !pickB || pickA === pickB) {
      setError('Select two different players for the match.');
      return;
    }
    if ((pairsByGroup[activeGroup] ?? []).length >= activePlan.matches) return;
    setError('');
    setPairsByGroup((current) => ({
      ...current,
      [activeGroup]: [...current[activeGroup], { aId: pickA, bId: pickB }],
    }));
    setPickA(null);
    setPickB(null);
  };

  const handleRemoveMatch = (groupId: GroupId, index: number) => {
    setPairsByGroup((current) => ({
      ...current,
      [groupId]: current[groupId].filter((_, i) => i !== index),
    }));
    setPickA(null);
    setPickB(null);
    setError('');
  };

  const groupsReady = GROUP_META.every((meta) => {
    const count = competitorsIn(meta.id).length;
    return (pairsByGroup[meta.id] ?? []).length === groupMatchPlan(count).matches;
  });

  const handleStart = () => {
    setError('');
    const assignment = {
      A: competitorsIn('A'),
      B: competitorsIn('B'),
      C: competitorsIn('C'),
      D: competitorsIn('D'),
    };
    const { tournament: created, error: err } = createGroupedTournament(assignment, pairsByGroup, mode);
    if (err || !created) {
      setError(err ?? 'Could not start tournament.');
      return;
    }
    setStep('names');
    persist(created);
  };

  const handleWinner = (matchId: string, winnerId: string) => {
    if (!tournament) return;
    persist(setMatchWinner(tournament, matchId, winnerId));
    setSelectedMatchId(null);
  };

  const selectedMatch =
    tournament && selectedMatchId ? findMatch(tournament, selectedMatchId) : null;
  const scoreMatch =
    selectedMatch?.slotA &&
    selectedMatch.slotB &&
    selectedMatch.slotA.label !== 'BYE' &&
    selectedMatch.slotB.label !== 'BYE'
      ? selectedMatch
      : nextMatch;

  const handleAddFrame = (scoreA: number, scoreB: number) => {
    if (!tournament || !scoreMatch) return;
    persist(addMatchFrame(tournament, scoreMatch.id, scoreA, scoreB));
    setSelectedMatchId(scoreMatch.id);
  };

  const handleRemoveFrame = (index: number) => {
    if (!tournament || !scoreMatch) return;
    persist(removeMatchFrame(tournament, scoreMatch.id, index));
    setSelectedMatchId(scoreMatch.id);
  };

  const handleReset = () => {
    if (!window.confirm('Start a new tournament? Current progress will be cleared.')) return;
    persist(null);
    setNamesText('');
    setError('');
    setStep('names');
    setCompetitors([]);
    setBuckets({ A: [], B: [], C: [], D: [] });
    setPairsByGroup({ A: [], B: [], C: [], D: [] });
    setPickA(null);
    setPickB(null);
  };

  if (!readOnly && !ready) {
    return (
      <div className="page-header">
        <h2>Tournaments</h2>
        <p className="tournament-hint">Loading tournament…</p>
      </div>
    );
  }

  if (readOnly && !tournament) {
    return (
      <div className="page-header">
        <h2>Live scores</h2>
        <p className="tournament-hint">Waiting for the scoreboard…</p>
      </div>
    );
  }

  if (!readOnly && !tournament && step === 'names') {
    return (
      <div>
        <div className="page-header">
          <div>
            <h2>Tournaments</h2>
            <p className="tournament-hint">
              Four groups, like the draw sheet. You choose who goes in each group and who plays whom.
              Group winners meet in the semi-finals, then the final.
            </p>
          </div>
        </div>

        {error && <div className="toast-error" style={{ marginBottom: '1rem' }}>{error}</div>}

        <div className="kpi-card tournament-setup-card">
          <h3 className="section-title">Tournament type</h3>
          <div className="tournament-mode-toggle" style={{ marginBottom: '1.25rem' }}>
            <button
              type="button"
              className={`btn ${mode === 'single' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setMode('single')}
            >
              Single Player
            </button>
            <button
              type="button"
              className={`btn ${mode === 'double' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setMode('double')}
            >
              Double Player
            </button>
          </div>
          <p className="tournament-hint" style={{ marginBottom: '1rem' }}>
            {mode === 'single'
              ? 'Each player is one team (1 vs 1 matches).'
              : 'Every two players form one team (e.g. Player1 & Player2 vs Player3 & Player4).'}
          </p>

          <div className="form-group">
            <label className="form-label">Player names</label>
            <textarea
              className="form-input tournament-names-input"
              value={namesText}
              onChange={(e) => setNamesText(e.target.value)}
              placeholder={'Player1\nPlayer2\nPlayer3\nPlayer4\n…\n(one name per line)'}
            />
            <p className="tournament-hint">
              {playerCount > 0
                ? mode === 'double'
                  ? `${competitorCountLabel(mode, playerCount)}. Teams follow the order you type: line 1 with 2, line 3 with 4.`
                  : competitorCountLabel(mode, playerCount)
                : 'Tip: 8, 16, or 32 players work best for a clean bracket.'}
            </p>
          </div>

          <button type="button" className="btn btn-primary" onClick={handleChooseGroups}>
            Choose groups
          </button>
        </div>
      </div>
    );
  }

  if (!readOnly && !tournament && step === 'groups') {
    return (
      <div>
        <div className="page-header">
          <div>
            <h2>Tournaments</h2>
            <p className="tournament-hint">
              Select a group, then click players to place them. Group 1 and Group 4 are the left side.
              Group 2 and Group 3 are the right side.
            </p>
          </div>
          <div className="tournament-toolbar">
            <button type="button" className="btn btn-secondary" onClick={() => setStep('names')}>
              Back
            </button>
          </div>
        </div>

        {error && <div className="toast-error" style={{ marginBottom: '1rem' }}>{error}</div>}

        <div className="kpi-card" style={{ marginBottom: '1rem' }}>
          <h3 className="section-title">Not placed</h3>
          <div className="tournament-pool">
            {unassigned.length === 0 && <p className="tournament-hint">Everyone is in a group.</p>}
            {unassigned.map((competitor) => (
              <button
                key={competitor.id}
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => handleAssign(competitor.id)}
              >
                {competitor.label}
              </button>
            ))}
          </div>
        </div>

        <div className="group-assign-board">
          {GROUP_META.map((meta) => (
            <section key={meta.id} className={`group-assign-card group-assign-card--${meta.place}`}>
              <button
                type="button"
                className={`bracket-group-title bracket-cell--${meta.tone}${activeGroup === meta.id ? ' bracket-group-title--active' : ''}`}
                onClick={() => setActiveGroup(meta.id)}
              >
                {meta.label}
                {activeGroup === meta.id ? ' · selected' : ''}
              </button>
              <div className="tournament-pool">
                {competitorsIn(meta.id).map((competitor) => (
                  <button
                    key={competitor.id}
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => handleUnassign(competitor.id)}
                  >
                    {competitor.label}
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>

        <button
          type="button"
          className="btn btn-primary"
          style={{ marginTop: '1rem' }}
          onClick={handleGoToMatches}
          disabled={unassigned.length > 0}
        >
          Choose matches
        </button>
      </div>
    );
  }

  if (!readOnly && !tournament && step === 'pair') {
    const sideLabel = mode === 'double' ? 'team' : 'player';
    const matchesLeft = activePlan.matches - (pairsByGroup[activeGroup] ?? []).length;
    const activeMeta = GROUP_META.find((meta) => meta.id === activeGroup)!;

    return (
      <div>
        <div className="page-header">
          <div>
            <h2>Tournaments</h2>
            <p className="tournament-hint">
              Set the first-round matches inside each group. A group with one player goes straight to the semi-final.
            </p>
          </div>
          <div className="tournament-toolbar">
            <button type="button" className="btn btn-secondary" onClick={() => setStep('groups')}>
              Back
            </button>
          </div>
        </div>

        {error && <div className="toast-error" style={{ marginBottom: '1rem' }}>{error}</div>}

        <div className="tournament-mode-toggle" style={{ marginBottom: '1rem' }}>
          {GROUP_META.map((meta) => {
            const needed = groupMatchPlan(competitorsIn(meta.id).length).matches;
            const done = (pairsByGroup[meta.id] ?? []).length;
            return (
              <button
                key={meta.id}
                type="button"
                className={`btn ${activeGroup === meta.id ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => {
                  setActiveGroup(meta.id);
                  setPickA(null);
                  setPickB(null);
                }}
              >
                {meta.label} {needed === 0 ? '' : `(${done}/${needed})`}
              </button>
            );
          })}
        </div>

        <div className="kpi-card tournament-setup-card tournament-setup-card--wide">
          <h3 className="section-title">{activeMeta.label}</h3>
          {activePlan.matches === 0 ? (
            <p className="tournament-hint">
              {activePlayers.length === 0
                ? 'This group is empty.'
                : `${activePlayers[0]?.label} has no group match and goes to the semi-final.`}
            </p>
          ) : (
            <>
              <div className="tournament-pool">
                {activeAvailable.map((competitor) => {
                  const selected = competitor.id === pickA || competitor.id === pickB;
                  return (
                    <button
                      key={competitor.id}
                      type="button"
                      className={`btn btn-sm ${selected ? 'btn-primary' : 'btn-secondary'}`}
                      onClick={() => handlePick(competitor.id)}
                    >
                      {competitor.label}
                    </button>
                  );
                })}
              </div>
              <div className="tournament-pair-slots">
                <span className="tournament-slot">{labelOf(pickA) || `First ${sideLabel}`}</span>
                <span className="tournament-vs">vs</span>
                <span className="tournament-slot">{labelOf(pickB) || `Second ${sideLabel}`}</span>
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={handleAddMatch}
                disabled={!pickA || !pickB || matchesLeft <= 0}
              >
                Add match
              </button>
              {activePlan.byePlayers > 0 && matchesLeft === 0 && (
                <p className="tournament-hint" style={{ marginTop: '0.75rem' }}>
                  Bye: {activeAvailable.map((c) => c.label).join(', ')}
                </p>
              )}
              <p className="tournament-hint">
                {matchesLeft > 0
                  ? `${matchesLeft} more match${matchesLeft === 1 ? '' : 'es'} in ${activeMeta.label}.`
                  : `${activeMeta.label} matches are set.`}
              </p>
            </>
          )}

          {(pairsByGroup[activeGroup] ?? []).length > 0 && (
            <div className="tournament-match-list" style={{ marginTop: '1rem' }}>
              {(pairsByGroup[activeGroup] ?? []).map((pair, index) => (
                <div key={`${pair.aId}-${pair.bId}`} className="tournament-match-row">
                  <span className="tournament-match-label">
                    Match {index + 1}: {labelOf(pair.aId)} vs {labelOf(pair.bId)}
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => handleRemoveMatch(activeGroup, index)}
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          )}

          <button
            type="button"
            className="btn btn-primary"
            style={{ marginTop: '1rem' }}
            onClick={handleStart}
            disabled={!groupsReady}
          >
            Start tournament
          </button>
        </div>
      </div>
    );
  }

  if (!tournament) return null;

  const totalRounds = tournament.rounds.length;
  const grouped = tournament.format === 'groups' && tournament.groups && tournament.finalFour;
  const leftSemi = tournament.finalFour?.[0]?.[0];
  const rightSemi = tournament.finalFour?.[0]?.[1];
  const finalMatch = tournament.finalFour?.[1]?.[0];

  return (
    <div className={readOnly ? 'scoreboard-screen' : undefined}>
      <div className="page-header">
        <div>
          <h2>Tournaments</h2>
          <p className="tournament-hint">
            {tournament.mode === 'single' ? 'Single player' : 'Double player'}
            {grouped ? ' · 4 groups' : ` · ${roundLabel(Math.max(0, totalRounds - 1), Math.max(totalRounds, 1))}`}
          </p>
        </div>
        <div className="tournament-toolbar">
          {!readOnly && (
            <>
              <button type="button" className="btn btn-primary" onClick={() => void handleShare()}>
                Copy public link
              </button>
              <button type="button" className="btn btn-secondary" onClick={handleReset}>
                New Tournament
              </button>
            </>
          )}
        </div>
      </div>

      {shareNote && !readOnly && (
        <p className="tournament-hint" style={{ marginBottom: '1rem' }}>{shareNote}</p>
      )}

      <div className="scoreboard-side">
      {champion && (
        <div className="kpi-card tournament-champion" style={readOnly ? undefined : { marginBottom: '1.25rem' }}>
          <p style={{ margin: 0, color: 'var(--text-secondary)' }}>Champion</p>
          <p className="tournament-champion-name">{champion.label}</p>
        </div>
      )}

      {scoreMatch && (
        <div className="kpi-card tournament-now-playing" style={readOnly ? undefined : { marginBottom: '1.25rem' }}>
          <h3>{scoreMatch.winnerId ? 'Match score' : 'Now Playing'}</h3>
          <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
            {grouped
              ? matchContext(tournament, scoreMatch.id)
              : `${roundLabel(scoreMatch.roundIndex, totalRounds)} · Match ${scoreMatch.matchIndex + 1}`}
            {readOnly ? ' · view only' : ' · higher score wins the frame'}
          </p>
          <ScoreSheet
            key={scoreMatch.id}
            match={scoreMatch}
            readOnly={readOnly}
            onAdd={handleAddFrame}
            onRemove={handleRemoveFrame}
            onFinish={(winnerId) => handleWinner(scoreMatch.id, winnerId)}
          />
        </div>
      )}
      </div>

      {grouped && leftSemi && rightSemi && finalMatch && (
        <div className="bracket-board">
          {GROUP_META.map((meta) => {
            const group = tournament.groups!.find((item) => item.id === meta.id);
            if (!group) return null;
            return (
              <GroupColumn
                key={meta.id}
                group={group}
                tone={meta.tone}
                place={meta.place}
                selectedId={scoreMatch?.id ?? null}
                onSelect={setSelectedMatchId}
              />
            );
          })}
          <div className="bracket-center">
            <div>
              <p className="bracket-center-label">Semi-final</p>
              <BracketPair match={leftSemi} tone="neutral" selected={leftSemi.id === scoreMatch?.id} onSelect={setSelectedMatchId} />
            </div>
            <div className="bracket-final">
              <p className="bracket-center-label">Final</p>
              <BracketPair match={finalMatch} tone="neutral" selected={finalMatch.id === scoreMatch?.id} onSelect={setSelectedMatchId} />
            </div>
            <div>
              <p className="bracket-center-label">Semi-final</p>
              <BracketPair match={rightSemi} tone="neutral" selected={rightSemi.id === scoreMatch?.id} onSelect={setSelectedMatchId} />
            </div>
          </div>
        </div>
      )}

      {!grouped && (
      <div className="tournament-rounds">
        {tournament.rounds.map((round, roundIdx) => (
          <div key={roundIdx}>
            <h3 className="tournament-round-title">{roundLabel(roundIdx, totalRounds)}</h3>
            <div className="tournament-match-list">
              {round.map((match) => {
                if (!match.slotA && !match.slotB) return null;
                const isCurrent = nextMatch?.id === match.id;
                const isDone = isMatchDecided(match);
                const winner =
                  match.winnerId === match.slotA?.id
                    ? match.slotA?.label
                    : match.winnerId === match.slotB?.id
                      ? match.slotB?.label
                      : null;

                return (
                  <div
                    key={match.id}
                    className={`tournament-match-row${isCurrent ? ' tournament-match-row--current' : ''}${isDone ? ' tournament-match-row--done' : ''}`}
                  >
                    <span className="tournament-match-label">{matchLabel(match)}</span>
                    {isDone && winner ? (
                      <span className="tournament-match-winner">{winner} won</span>
                    ) : canPickWinner(match) && !readOnly ? (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => setSelectedMatchId(match.id)}
                      >
                        Enter score
                      </button>
                    ) : canPickWinner(match) ? (
                      <span style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>Live</span>
                    ) : (
                      <span style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>TBD</span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      )}
    </div>
  );
}
