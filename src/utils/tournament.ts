export type TournamentMode = 'single' | 'double';

export interface Competitor {
  id: string;
  label: string;
  members: string[];
}

export interface FrameScore {
  a: number;
  b: number;
}

export interface BracketMatch {
  id: string;
  roundIndex: number;
  matchIndex: number;
  slotA: Competitor | null;
  slotB: Competitor | null;
  winnerId: string | null;
  isBye: boolean;
  frames?: FrameScore[];
}

export type GroupId = 'A' | 'B' | 'C' | 'D';

export interface GroupBracket {
  id: GroupId;
  label: string;
  rounds: BracketMatch[][];
}

export interface StreamScore {
  matchId: string;
  pointsA: number;
  pointsB: number;
  ahead: number;
  remaining: number;
}

export interface OverlayModel {
  nameA: string;
  nameB: string;
  framesA: number;
  framesB: number;
  frameNo: number;
  pointsA: number;
  pointsB: number;
  ahead: number;
  remaining: number;
}

export interface TournamentState {
  id: string;
  mode: TournamentMode;
  name: string;
  rounds: BracketMatch[][];
  createdAt: string;
  championId: string | null;
  format?: 'flat' | 'groups';
  groups?: GroupBracket[];
  finalFour?: BracketMatch[][];
  stream?: StreamScore;
  /** Match the cashier is scoring, so the public live screen follows it. */
  focusMatchId?: string | null;
}

export const GROUP_META: {
  id: GroupId;
  label: string;
  place: 'top-left' | 'top-right' | 'bottom-right' | 'bottom-left';
  tone: 'green' | 'blue' | 'brown' | 'gold';
}[] = [
  { id: 'A', label: 'Group 1', place: 'top-left', tone: 'green' },
  { id: 'B', label: 'Group 2', place: 'top-right', tone: 'blue' },
  { id: 'C', label: 'Group 3', place: 'bottom-right', tone: 'brown' },
  { id: 'D', label: 'Group 4', place: 'bottom-left', tone: 'gold' },
];

const STORAGE_KEY = 'gamehub_keep_tournament';

function uid(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function nextPowerOfTwo(n: number): number {
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

function parseNames(raw: string): string[] {
  return raw
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function buildCompetitors(names: string[], mode: TournamentMode): Competitor[] {
  if (mode === 'single') {
    return names.map((name) => ({
      id: uid(),
      label: name,
      members: [name],
    }));
  }
  const teams: Competitor[] = [];
  for (let i = 0; i < names.length; i += 2) {
    const a = names[i];
    const b = names[i + 1];
    if (!b) {
      teams.push({ id: uid(), label: a, members: [a] });
    } else {
      teams.push({
        id: uid(),
        label: `${a} & ${b}`,
        members: [a, b],
      });
    }
  }
  return teams;
}

function createByeCompetitor(): Competitor {
  return { id: `bye-${uid()}`, label: 'BYE', members: [] };
}

function emptyBracketRounds(slotCount: number): BracketMatch[][] {
  const rounds: BracketMatch[][] = [];
  let matchesInRound = slotCount / 2;
  let roundIndex = 0;
  while (matchesInRound >= 1) {
    const round: BracketMatch[] = [];
    for (let i = 0; i < matchesInRound; i++) {
      round.push({
        id: uid(),
        roundIndex,
        matchIndex: i,
        slotA: null,
        slotB: null,
        winnerId: null,
        isBye: false,
      });
    }
    rounds.push(round);
    matchesInRound /= 2;
    roundIndex++;
  }
  return rounds;
}

function autoAdvanceByes(rounds: BracketMatch[][]): void {
  let changed = true;
  while (changed) {
    changed = false;
    for (const round of rounds) {
      for (const match of round) {
        if (match.winnerId) continue;
        const a = match.slotA;
        const b = match.slotB;
        if (!a || !b) continue;
        if (a.label === 'BYE' && b.label !== 'BYE') {
          match.winnerId = b.id;
          match.isBye = true;
          propagateWinner(rounds, match);
          changed = true;
        } else if (b.label === 'BYE' && a.label !== 'BYE') {
          match.winnerId = a.id;
          match.isBye = true;
          propagateWinner(rounds, match);
          changed = true;
        }
      }
    }
  }
}

function resolveChampion(rounds: BracketMatch[][]): string | null {
  const final = rounds[rounds.length - 1]?.[0];
  if (!final?.winnerId || !final.slotA || !final.slotB) return null;
  return final.winnerId;
}

function rebuildBracket(rounds: BracketMatch[][]): void {
  for (const round of rounds) {
    for (const match of round) {
      if (match.winnerId && (!match.slotA || !match.slotB)) {
        match.winnerId = null;
        match.isBye = false;
      }
    }
  }

  for (let r = 1; r < rounds.length; r++) {
    for (const match of rounds[r]) {
      match.slotA = null;
      match.slotB = null;
    }
  }

  for (let r = 0; r < rounds.length - 1; r++) {
    for (const match of rounds[r]) {
      if (match.winnerId && match.slotA && match.slotB) {
        propagateWinner(rounds, match);
      }
    }
  }

  const final = rounds[rounds.length - 1]?.[0];
  if (final?.winnerId && (!final.slotA || !final.slotB)) {
    final.winnerId = null;
    final.isBye = false;
  }
}

function cloneRounds(rounds: BracketMatch[][]): BracketMatch[][] {
  return rounds.map((round) =>
    round.map((m) => ({
      ...m,
      slotA: m.slotA ? { ...m.slotA, members: [...m.slotA.members] } : null,
      slotB: m.slotB ? { ...m.slotB, members: [...m.slotB.members] } : null,
      frames: m.frames?.map((frame) => ({ ...frame })),
    }))
  );
}

/** Top semi: Group 2 vs Group 1. Bottom semi: Group 4 vs Group 3. */
const SEMI_SLOT: Record<GroupId, { matchIndex: number; slot: 'A' | 'B' }> = {
  B: { matchIndex: 0, slot: 'A' },
  A: { matchIndex: 0, slot: 'B' },
  D: { matchIndex: 1, slot: 'A' },
  C: { matchIndex: 1, slot: 'B' },
};

function groupWinner(rounds: BracketMatch[][]): Competitor | null {
  if (rounds.length === 0) return null;
  const last = rounds[rounds.length - 1]?.[0];
  if (!last?.winnerId) return null;
  return getCompetitorFromMatch(last, last.winnerId);
}

function groupFinished(rounds: BracketMatch[][]): boolean {
  if (rounds.length === 0) return true;
  const last = rounds[rounds.length - 1]?.[0];
  return !!(last?.winnerId && last.slotA && last.slotB);
}

function emptyGroupBye(groupId: GroupId): Competitor {
  return { id: `bye-group-${groupId}`, label: 'BYE', members: [] };
}

function syncFinalFour(groups: GroupBracket[], finalFour: BracketMatch[][]) {
  for (const group of groups) {
    const pos = SEMI_SLOT[group.id];
    const semi = finalFour[0][pos.matchIndex];
    const winner = groupFinished(group.rounds)
      ? (groupWinner(group.rounds) ?? emptyGroupBye(group.id))
      : null;
    if (pos.slot === 'A') semi.slotA = winner;
    else semi.slotB = winner;
    if (semi.winnerId && semi.winnerId !== semi.slotA?.id && semi.winnerId !== semi.slotB?.id) {
      semi.winnerId = null;
      semi.isBye = false;
    }
  }

  const final = finalFour[1][0];
  const previousFinalWinner = final.winnerId;
  final.slotA = null;
  final.slotB = null;
  final.winnerId = null;
  final.isBye = false;
  for (const semi of finalFour[0]) {
    if (semi.winnerId && semi.slotA && semi.slotB) propagateWinner(finalFour, semi);
  }
  const finalSlotA = final.slotA as Competitor | null;
  const finalSlotB = final.slotB as Competitor | null;
  if (
    previousFinalWinner &&
    (finalSlotA?.id === previousFinalWinner || finalSlotB?.id === previousFinalWinner)
  ) {
    final.winnerId = previousFinalWinner;
  }
  autoAdvanceByes(finalFour);
}

function repairTournament(tournament: TournamentState): TournamentState {
  if (tournament.format === 'groups' && tournament.groups && tournament.finalFour) {
    const groups = tournament.groups.map((group) => ({
      ...group,
      rounds: cloneRounds(group.rounds),
    }));
    for (const group of groups) {
      if (group.rounds.length === 0) continue;
      rebuildBracket(group.rounds);
      autoAdvanceByes(group.rounds);
    }
    const finalFour = cloneRounds(tournament.finalFour);
    syncFinalFour(groups, finalFour);
    return { ...tournament, groups, finalFour, championId: resolveChampion(finalFour) };
  }

  const rounds = cloneRounds(tournament.rounds ?? []);
  rebuildBracket(rounds);
  autoAdvanceByes(rounds);
  return { ...tournament, rounds, championId: resolveChampion(rounds) };
}

function propagateWinner(rounds: BracketMatch[][], match: BracketMatch) {
  const nextRound = match.roundIndex + 1;
  if (nextRound >= rounds.length || !match.winnerId) return;
  const nextMatchIdx = Math.floor(match.matchIndex / 2);
  const nextMatch = rounds[nextRound][nextMatchIdx];
  const winner = getCompetitorFromMatch(match, match.winnerId);
  if (!winner) return;
  if (match.matchIndex % 2 === 0) {
    nextMatch.slotA = winner;
  } else {
    nextMatch.slotB = winner;
  }
}

function getCompetitorFromMatch(match: BracketMatch, id: string): Competitor | null {
  if (match.slotA?.id === id) return match.slotA;
  if (match.slotB?.id === id) return match.slotB;
  return null;
}

export interface MatchPairing {
  aId: string;
  bId: string;
}

export function firstRoundRequirement(competitorCount: number): {
  bracketSize: number;
  byePlayers: number;
  matches: number;
} {
  const bracketSize = nextPowerOfTwo(Math.max(competitorCount, 2));
  const byePlayers = Math.max(0, bracketSize - competitorCount);
  const matches = Math.max(0, (competitorCount - byePlayers) / 2);
  return { bracketSize, byePlayers, matches };
}

export function buildCompetitorList(
  rawNames: string,
  mode: TournamentMode
): { competitors: Competitor[]; error?: string } {
  const names = parseNames(rawNames);
  if (names.length < 2) {
    return { competitors: [], error: 'Enter at least 2 players.' };
  }
  if (mode === 'double' && names.length < 4) {
    return {
      competitors: [],
      error: 'Double player tournament needs at least 4 players (2 teams).',
    };
  }
  return { competitors: buildCompetitors(names, mode) };
}

export function createPairedTournament(
  competitors: Competitor[],
  pairs: MatchPairing[],
  mode: TournamentMode,
  name = 'Tournament'
): { tournament: TournamentState; error?: string } {
  const plan = firstRoundRequirement(competitors.length);
  if (pairs.length !== plan.matches) {
    return {
      tournament: null as unknown as TournamentState,
      error: `Choose ${plan.matches} match${plan.matches === 1 ? '' : 'es'} before starting.`,
    };
  }

  const byId = new Map(competitors.map((c) => [c.id, c]));
  const used = new Set<string>();
  const ordered: Competitor[] = [];

  for (const pair of pairs) {
    const a = byId.get(pair.aId);
    const b = byId.get(pair.bId);
    if (!a || !b) {
      return { tournament: null as unknown as TournamentState, error: 'Each match needs two players.' };
    }
    if (a.id === b.id || used.has(a.id) || used.has(b.id)) {
      return {
        tournament: null as unknown as TournamentState,
        error: 'Each player can only be in one first-round match.',
      };
    }
    used.add(a.id);
    used.add(b.id);
    ordered.push(a, b);
  }

  for (const competitor of competitors) {
    if (used.has(competitor.id)) continue;
    ordered.push(competitor, createByeCompetitor());
  }

  if (ordered.length !== plan.bracketSize) {
    return { tournament: null as unknown as TournamentState, error: 'Could not build the bracket.' };
  }

  const rounds = emptyBracketRounds(plan.bracketSize);
  const round0 = rounds[0];
  for (let i = 0; i < round0.length; i++) {
    round0[i].slotA = ordered[i * 2];
    round0[i].slotB = ordered[i * 2 + 1];
  }

  autoAdvanceByes(rounds);

  const tournament: TournamentState = {
    id: uid(),
    mode,
    name,
    rounds,
    createdAt: new Date().toISOString(),
    championId: resolveChampion(rounds),
  };
  return { tournament };
}

function buildGroupRounds(
  competitors: Competitor[],
  pairs: MatchPairing[]
): { rounds: BracketMatch[][]; error?: string } {
  if (competitors.length === 0) return { rounds: [] };
  if (competitors.length === 1) {
    const rounds = emptyBracketRounds(2);
    rounds[0][0].slotA = competitors[0];
    rounds[0][0].slotB = createByeCompetitor();
    autoAdvanceByes(rounds);
    return { rounds };
  }

  const plan = firstRoundRequirement(competitors.length);
  if (pairs.length !== plan.matches) {
    return {
      rounds: [],
      error: `Choose ${plan.matches} match${plan.matches === 1 ? '' : 'es'} in this group.`,
    };
  }

  const byId = new Map(competitors.map((c) => [c.id, c]));
  const used = new Set<string>();
  const ordered: Competitor[] = [];
  for (const pair of pairs) {
    const a = byId.get(pair.aId);
    const b = byId.get(pair.bId);
    if (!a || !b || a.id === b.id || used.has(a.id) || used.has(b.id)) {
      return { rounds: [], error: 'Each player can only be in one match in their group.' };
    }
    used.add(a.id);
    used.add(b.id);
    ordered.push(a, b);
  }
  for (const competitor of competitors) {
    if (used.has(competitor.id)) continue;
    ordered.push(competitor, createByeCompetitor());
  }
  if (ordered.length !== plan.bracketSize) {
    return { rounds: [], error: 'Could not build this group.' };
  }

  const rounds = emptyBracketRounds(plan.bracketSize);
  for (let i = 0; i < rounds[0].length; i++) {
    rounds[0][i].slotA = ordered[i * 2];
    rounds[0][i].slotB = ordered[i * 2 + 1];
  }
  autoAdvanceByes(rounds);
  return { rounds };
}

function emptyFinalFour(): BracketMatch[][] {
  return [
    [0, 1].map((matchIndex) => ({
      id: uid(),
      roundIndex: 0,
      matchIndex,
      slotA: null,
      slotB: null,
      winnerId: null,
      isBye: false,
    })),
    [
      {
        id: uid(),
        roundIndex: 1,
        matchIndex: 0,
        slotA: null,
        slotB: null,
        winnerId: null,
        isBye: false,
      },
    ],
  ];
}

export function createGroupedTournament(
  assignment: Record<GroupId, Competitor[]>,
  pairsByGroup: Record<GroupId, MatchPairing[]>,
  mode: TournamentMode,
  name = 'Tournament'
): { tournament: TournamentState; error?: string } {
  const groups: GroupBracket[] = [];
  for (const meta of GROUP_META) {
    const built = buildGroupRounds(assignment[meta.id] ?? [], pairsByGroup[meta.id] ?? []);
    if (built.error) {
      return {
        tournament: null as unknown as TournamentState,
        error: `${meta.label}: ${built.error}`,
      };
    }
    groups.push({ id: meta.id, label: meta.label, rounds: built.rounds });
  }

  const finalFour = emptyFinalFour();
  syncFinalFour(groups, finalFour);

  return {
    tournament: {
      id: uid(),
      mode,
      name,
      rounds: [],
      format: 'groups',
      groups,
      finalFour,
      createdAt: new Date().toISOString(),
      championId: resolveChampion(finalFour),
    },
  };
}

export function groupMatchPlan(count: number): { matches: number; byePlayers: number } {
  if (count < 2) return { matches: 0, byePlayers: 0 };
  const plan = firstRoundRequirement(count);
  return { matches: plan.matches, byePlayers: plan.byePlayers };
}

function bracketRounds(tournament: TournamentState): BracketMatch[][][] {
  if (tournament.format === 'groups' && tournament.groups && tournament.finalFour) {
    return [...tournament.groups.map((group) => group.rounds), tournament.finalFour];
  }
  return [tournament.rounds];
}

export function matchContext(tournament: TournamentState, matchId: string): string {
  if (tournament.format !== 'groups' || !tournament.groups || !tournament.finalFour) return '';
  for (const group of tournament.groups) {
    for (const round of group.rounds) {
      const match = round.find((item) => item.id === matchId);
      if (match) return `${group.label} · ${roundLabel(match.roundIndex, group.rounds.length)}`;
    }
  }
  if (tournament.finalFour[0].some((match) => match.id === matchId)) return 'Semi-final';
  if (tournament.finalFour[1][0]?.id === matchId) return 'Final';
  return '';
}

export function setMatchWinner(
  tournament: TournamentState,
  matchId: string,
  winnerId: string
): TournamentState {
  if (tournament.format === 'groups' && tournament.groups && tournament.finalFour) {
    const groups = tournament.groups.map((group) => ({
      ...group,
      rounds: cloneRounds(group.rounds),
    }));
    const finalFour = cloneRounds(tournament.finalFour);
    let target: BracketMatch | null = null;
    let targetRounds: BracketMatch[][] | null = null;
    for (const group of groups) {
      for (const round of group.rounds) {
        const found = round.find((match) => match.id === matchId);
        if (found) {
          target = found;
          targetRounds = group.rounds;
        }
      }
    }
    if (!target) {
      for (const round of finalFour) {
        const found = round.find((match) => match.id === matchId);
        if (found) {
          target = found;
          targetRounds = finalFour;
        }
      }
    }
    if (!target || !targetRounds) return tournament;
    if (target.slotA?.id !== winnerId && target.slotB?.id !== winnerId) return tournament;
    target.winnerId = winnerId;
    propagateWinner(targetRounds, target);
    autoAdvanceByes(targetRounds);
    syncFinalFour(groups, finalFour);
    return {
      ...tournament,
      groups,
      finalFour,
      championId: resolveChampion(finalFour),
      focusMatchId: matchId,
    };
  }

  const rounds = cloneRounds(tournament.rounds);
  let target: BracketMatch | null = null;
  for (const round of rounds) {
    const found = round.find((m) => m.id === matchId);
    if (found) {
      target = found;
      break;
    }
  }
  if (!target) return tournament;
  if (target.slotA?.id !== winnerId && target.slotB?.id !== winnerId) return tournament;

  target.winnerId = winnerId;
  propagateWinner(rounds, target);
  autoAdvanceByes(rounds);

  return { ...tournament, rounds, championId: resolveChampion(rounds), focusMatchId: matchId };
}

export function getCurrentRoundIndex(tournament: TournamentState): number {
  for (let i = 0; i < tournament.rounds.length; i++) {
    const incomplete = tournament.rounds[i].some(
      (m) => m.slotA && m.slotB && !m.winnerId && m.slotA.label !== 'BYE' && m.slotB.label !== 'BYE'
    );
    if (incomplete) return i;
  }
  return tournament.rounds.length - 1;
}

export function isMatchDecided(match: BracketMatch): boolean {
  return !!(match.winnerId && match.slotA && match.slotB);
}

export function frameResult(frame: FrameScore): 'A' | 'B' | 'tie' {
  if (frame.a > frame.b) return 'A';
  if (frame.b > frame.a) return 'B';
  return 'tie';
}

export function frameTally(match: BracketMatch): { a: number; b: number } {
  let a = 0;
  let b = 0;
  for (const frame of match.frames ?? []) {
    const result = frameResult(frame);
    if (result === 'A') a += 1;
    if (result === 'B') b += 1;
  }
  return { a, b };
}

function withMatch(
  tournament: TournamentState,
  matchId: string,
  edit: (match: BracketMatch) => void
): TournamentState {
  if (tournament.format === 'groups' && tournament.groups && tournament.finalFour) {
    const groups = tournament.groups.map((group) => ({
      ...group,
      rounds: cloneRounds(group.rounds),
    }));
    const finalFour = cloneRounds(tournament.finalFour);
    const pools = [...groups.map((group) => group.rounds), finalFour];
    for (const rounds of pools) {
      for (const round of rounds) {
        const match = round.find((item) => item.id === matchId);
        if (match) {
          edit(match);
          return { ...tournament, groups, finalFour, focusMatchId: matchId };
        }
      }
    }
    return tournament;
  }

  const rounds = cloneRounds(tournament.rounds);
  for (const round of rounds) {
    const match = round.find((item) => item.id === matchId);
    if (match) {
      edit(match);
      return { ...tournament, rounds, focusMatchId: matchId };
    }
  }
  return tournament;
}

export function findMatch(tournament: TournamentState, matchId: string): BracketMatch | null {
  for (const rounds of bracketRounds(tournament)) {
    for (const round of rounds) {
      const match = round.find((item) => item.id === matchId);
      if (match) return match;
    }
  }
  return null;
}

export function addMatchFrame(
  tournament: TournamentState,
  matchId: string,
  scoreA: number,
  scoreB: number
): TournamentState {
  if (!Number.isFinite(scoreA) || !Number.isFinite(scoreB) || scoreA < 0 || scoreB < 0) return tournament;
  return withMatch(tournament, matchId, (match) => {
    if (match.winnerId || !canPickWinner(match)) return;
    match.frames = [...(match.frames ?? []), { a: scoreA, b: scoreB }];
  });
}

export function removeMatchFrame(
  tournament: TournamentState,
  matchId: string,
  index: number
): TournamentState {
  return withMatch(tournament, matchId, (match) => {
    if (match.winnerId) return;
    match.frames = (match.frames ?? []).filter((_, frameIndex) => frameIndex !== index);
  });
}

export function canPickWinner(match: BracketMatch): boolean {
  return !!(
    match.slotA &&
    match.slotB &&
    !match.winnerId &&
    match.slotA.label !== 'BYE' &&
    match.slotB.label !== 'BYE'
  );
}

function firstPlayable(tournament: TournamentState): BracketMatch | null {
  for (const rounds of bracketRounds(tournament)) {
    for (const round of rounds) {
      for (const match of round) {
        if (match.slotA && match.slotB && match.slotA.label !== 'BYE' && match.slotB.label !== 'BYE') {
          return match;
        }
      }
    }
  }
  return null;
}

export function setStreamScore(tournament: TournamentState, score: StreamScore): TournamentState {
  return { ...tournament, stream: score, focusMatchId: score.matchId };
}

function playable(match: BracketMatch | null | undefined): match is BracketMatch {
  return !!(match?.slotA && match.slotB && match.slotA.label !== 'BYE' && match.slotB.label !== 'BYE');
}

/** Match shown in the score panel. The public screen follows the last scored match, not the first empty one. */
export function displayMatch(
  tournament: TournamentState,
  selectedId: string | null,
  readOnly: boolean
): BracketMatch | null {
  const selected = selectedId ? findMatch(tournament, selectedId) : null;
  if (playable(selected)) return selected;
  if (!readOnly) return getNextMatch(tournament);
  const focused = tournament.focusMatchId ? findMatch(tournament, tournament.focusMatchId) : null;
  if (playable(focused)) return focused;
  const streamed = tournament.stream?.matchId ? findMatch(tournament, tournament.stream.matchId) : null;
  if (playable(streamed)) return streamed;
  return latestScored(tournament) ?? getNextMatch(tournament);
}

function latestScored(tournament: TournamentState): BracketMatch | null {
  let found: BracketMatch | null = null;
  for (const rounds of bracketRounds(tournament)) {
    for (const round of rounds) {
      for (const match of round) {
        if ((match.frames?.length ?? 0) > 0 && match.slotA && match.slotB) found = match;
      }
    }
  }
  return found;
}

export function overlayModel(tournament: TournamentState): OverlayModel | null {
  const streamed = tournament.stream?.matchId ? findMatch(tournament, tournament.stream.matchId) : null;
  const next = getNextMatch(tournament);
  const scored = latestScored(tournament);
  const nextHasScore = (next?.frames?.length ?? 0) > 0;
  const match =
    streamed?.slotA && streamed.slotB
      ? streamed
      : nextHasScore
        ? next
        : scored ?? next ?? firstPlayable(tournament);
  if (!match?.slotA || !match.slotB || match.slotA.label === 'BYE' || match.slotB.label === 'BYE') return null;

  const tally = frameTally(match);
  const frames = match.frames ?? [];
  const last = frames[frames.length - 1];
  const live = tournament.stream?.matchId === match.id ? tournament.stream : null;
  const pointsA = live?.pointsA ?? last?.a ?? 0;
  const pointsB = live?.pointsB ?? last?.b ?? 0;
  return {
    nameA: match.slotA.label,
    nameB: match.slotB.label,
    framesA: tally.a,
    framesB: tally.b,
    frameNo: Math.max(1, frames.length + (match.winnerId ? 0 : 1)),
    pointsA,
    pointsB,
    ahead: live?.ahead ?? Math.abs(pointsA - pointsB),
    remaining: live?.remaining ?? 0,
  };
}

export function getNextMatch(tournament: TournamentState): BracketMatch | null {
  for (const rounds of bracketRounds(tournament)) {
    for (const round of rounds) {
      for (const match of round) {
        if (
          match.slotA &&
          match.slotB &&
          !match.winnerId &&
          match.slotA.label !== 'BYE' &&
          match.slotB.label !== 'BYE'
        ) {
          return match;
        }
      }
    }
  }
  return null;
}

export function roundLabel(roundIndex: number, totalRounds: number): string {
  const fromFinal = totalRounds - 1 - roundIndex;
  if (fromFinal === 0) return 'Final';
  if (fromFinal === 1) return 'Semi Final';
  if (fromFinal === 2) return 'Quarter Final';
  return `Round ${roundIndex + 1}`;
}

export function competitorCountLabel(mode: TournamentMode, playerCount: number): string {
  if (mode === 'single') return `${playerCount} players`;
  const teams = Math.ceil(playerCount / 2);
  return `${playerCount} players · ${teams} teams`;
}

export function prepareTournamentBoard(tournament: TournamentState): TournamentState {
  return repairTournament(tournament);
}

export function loadTournament(): TournamentState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const tournament = JSON.parse(raw) as TournamentState;
    const repaired = repairTournament(tournament);
    saveTournament(repaired);
    return repaired;
  } catch {
    return null;
  }
}

export function saveTournament(tournament: TournamentState | null) {
  if (!tournament) {
    localStorage.removeItem(STORAGE_KEY);
    return;
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(tournament));
}

export function getChampion(tournament: TournamentState): Competitor | null {
  if (!tournament.championId) return null;
  for (const rounds of bracketRounds(tournament)) {
    for (const round of rounds) {
      for (const match of round) {
        if (match.winnerId === tournament.championId) {
          return getCompetitorFromMatch(match, tournament.championId);
        }
        if (match.slotA?.id === tournament.championId) return match.slotA;
        if (match.slotB?.id === tournament.championId) return match.slotB;
      }
    }
  }
  return null;
}
