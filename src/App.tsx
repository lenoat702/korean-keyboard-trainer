import { useCallback, useEffect, useMemo, useState } from 'react';
import { Dashboard } from './components/dashboard/Dashboard';
import { FallingSummary, FallingWords } from './components/FallingWords';
import { FreeType } from './components/FreeType';
import { bestOnDay, Games, type GameKind } from './components/Games';
import { KeyProgress } from './components/KeyProgress';
import { Placement } from './components/Placement';
import { PlacementOffer } from './components/PlacementOffer';
import { Practice } from './components/Practice';
import { SettingsMenu } from './components/SettingsMenu';
import { Summary } from './components/Summary';
import { generateText, practiceWords, type Pair } from './engine/generator';
import { focusUnit } from './engine/keyStats';
import { isRankSprint, qualifyingSprints, rankName, sprintFloor, sprintScore } from './engine/rank';
import type { Round } from './engine/round';
import { TrainerDB, type SessionMode } from './storage/db';
import {
  dailyText,
  inFreeText,
  loadOwnTexts,
  loadState,
  saveDailyGoal,
  saveGame,
  savePlacement,
  saveRound,
  setOwnTextPart,
  status as statusOf,
  type AppState,
  type GameResult,
  type OwnText,
  type Reward,
} from './storage/progress';

const db = new TrainerDB();

interface Drill {
  text: string;
  focus?: string;
  /** Set when drilling one slow key pair from the progress screen. */
  pair?: Pair;
  /** Set when typing a part of your own text: the text as it was when the part started. */
  own?: OwnText;
}

function nextDrill(state: AppState, pair?: Pair): Drill {
  const { unlocked } = state.progress;
  if (pair) return { text: generateText({ unlocked, pair }), pair };
  const focus = focusUnit(unlocked, state.stats, state.settings, state.progress.placed);
  return { text: generateText({ unlocked, focus, freeText: inFreeText(statusOf(state)) }), focus };
}

function ownDrill(text: OwnText): Drill {
  return { text: text.parts[text.part], own: text };
}

/** Sprint text: more than anyone types in a minute, so it never runs out. */
const SPRINT_KEYSTROKES = 900;
const SPRINT_MS = 60_000;

interface Result {
  round: Round;
  saving: boolean;
  unlocked?: string;
  reward?: Reward;
  /** Set when the round couldn't be stored, so the screen says so instead of waiting. */
  saveError?: string;
}

/** A game in progress or just finished. Sprint and daily are timed or fixed-text rounds. */
type Play =
  | { kind: 'sprint' | 'daily'; text: string; id: number; repeat?: boolean; result?: Result }
  | {
      kind: 'falling';
      id: number;
      result?: { game: GameResult & { level: number; missed: number; cleared: number }; reward?: Reward; saveError?: string };
    };

type View = 'practice' | 'games' | 'free' | 'progress';

const VIEWS: ReadonlyArray<[View, string]> = [
  ['practice', 'Practice'],
  ['games', 'Games'],
  ['free', 'Free type'],
  ['progress', 'Progress'],
];

/** Your usual speed for tuning games: the mean of recent jamo-checked rounds. */
function typingSpeed(state: AppState): number {
  const recent = state.sessions.filter((s) => s.mode !== 'falling' && s.netSpeed > 0).slice(-10);
  return recent.length ? recent.reduce((a, s) => a + s.netSpeed, 0) / recent.length : 60;
}

export function App() {
  const [view, setView] = useState<View>('practice');
  const [state, setState] = useState<AppState | null>(null);
  const [drill, setDrill] = useState<Drill | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [play, setPlay] = useState<Play | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Bumped to remount Practice with a fresh round, even when the text is unchanged.
  const [roundId, setRoundId] = useState(0);
  // Free-type text lives here so it survives switching screens.
  const [freeTyped, setFreeTyped] = useState<string[]>([]);
  const [ownTexts, setOwnTexts] = useState<OwnText[]>([]);
  // The placement test is offered until your first round; `placing` while it runs.
  const [placing, setPlacing] = useState(false);
  const [offerDeclined, setOfferDeclined] = useState(false);
  // True once the placement result is stored but not yet dismissed, so leaving the screen doesn't rerun the test.
  const [placementStored, setPlacementStored] = useState(false);

  const load = useCallback(() => {
    Promise.all([loadState(db), loadOwnTexts(db)])
      .then(([s, texts]) => {
        setState(s);
        setOwnTexts(texts);
        setDrill(nextDrill(s));
        setResult(null);
        setPlay(null);
        setPlacing(false);
        setRoundId((n) => n + 1);
      })
      .catch((e: unknown) => setError(`Couldn't open saved progress: ${String(e)}`));
  }, []);

  useEffect(load, [load]);

  // Leaving the Games screen cancels an unfinished run, so it doesn't start over when you come back.
  useEffect(() => {
    if (view !== 'games') setPlay((p) => (p && !p.result ? null : p));
  }, [view]);

  // Leaving the result by a header tab counts as dismissing it; coming back shouldn't start the test again.
  useEffect(() => {
    if (view !== 'practice' && placing && placementStored) {
      setPlacing(false);
      setPlacementStored(false);
      setOfferDeclined(true);
    }
  }, [view, placing, placementStored]);

  const unlockedSet = useMemo(() => new Set(state?.progress.unlocked), [state]);
  const status = useMemo(() => (state ? statusOf(state) : null), [state]);

  // Each screen starts at the top, so e.g. a pair drill's banner isn't left scrolled out of view.
  // Braces matter: newer browsers return a Promise from scrollTo, and an effect may only return a cleanup function.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [view, play?.id]);

  /** Saves a finished round in any mode, then hands the outcome to `show`. */
  const saveFinished = useCallback(
    (round: Round, mode: Exclude<SessionMode, 'falling'>, show: (r: Result) => void, repeat?: boolean) => {
      if (!state) return;
      show({ round, saving: true });
      saveRound(db, state, round, mode, repeat)
        .then(({ state: next, unlocked, reward }) => {
          setState(next);
          show({ round, saving: false, unlocked, reward });
        })
        .catch((e: unknown) => {
          setError(`This round couldn't be saved: ${String(e)}`);
          show({ round, saving: false, saveError: String(e) });
        });
    },
    [state],
  );

  const onFinish = useCallback(
    (round: Round) => {
      if (!drill) return;
      saveFinished(round, drill.own ? 'own' : drill.pair ? 'pair' : 'adaptive', setResult);
      // Move your place in your own text on to the next part (back to the start after the last).
      const own = drill.own;
      if (own) {
        setOwnTextPart(db, own, own.part + 1)
          .then((next) => setOwnTexts((list) => list.map((t) => (t.id === next.id ? next : t))))
          .catch((e: unknown) => setError(`Couldn't save your place in the text: ${String(e)}`));
      }
    },
    [drill, saveFinished],
  );

  const startDrill = useCallback((next: Drill) => {
    setDrill(next);
    setResult(null);
    setRoundId((n) => n + 1);
  }, []);

  // After a pair drill, Next goes back to adaptive practice; Retry repeats the same text.
  // In your own text, Next types the following part, and after the last part goes back too.
  const ownLastPart = drill?.own !== undefined && drill.own.part + 1 >= drill.own.parts.length;
  const onNext = useCallback(() => {
    if (!state) return;
    const own = drill?.own && ownTexts.find((t) => t.id === drill.own!.id);
    startDrill(own && !ownLastPart ? ownDrill(own) : nextDrill(state));
  }, [state, drill, ownTexts, ownLastPart, startDrill]);
  const onRetry = useCallback(() => drill && startDrill(drill), [drill, startDrill]);
  const onDrillPair = useCallback(
    (pair: Pair) => {
      if (!state) return;
      startDrill(nextDrill(state, pair));
      setView('practice');
    },
    [state, startDrill],
  );

  const onPlacementSave = useCallback(
    async (rounds: Round[], passed: number) => {
      if (!state) return undefined;
      const { state: next } = await savePlacement(db, state, rounds, passed);
      setState(next);
      setPlacementStored(true);
      const grew = next.progress.unlocked.length > state.progress.unlocked.length;
      return grew ? next.progress.unlocked.at(-1) : undefined;
    },
    [state],
  );
  const onPlacementDone = useCallback(() => {
    setPlacing(false);
    setPlacementStored(false);
    setOfferDeclined(true);
    if (state) startDrill(nextDrill(state));
  }, [state, startDrill]);

  const startGame = useCallback(
    async (kind: GameKind, text?: string) => {
      if (!state) return;
      const id = Date.now();
      if (kind === 'falling') setPlay({ kind, id });
      else if (kind === 'sprint') {
        const freeText = inFreeText(statusOf(state));
        setPlay({
          kind,
          id,
          // Only "same text again" passes a text in.
          repeat: text !== undefined,
          text: text ?? generateText({ unlocked: state.progress.unlocked, keystrokes: SPRINT_KEYSTROKES, freeText }),
        });
      } else setPlay({ kind, id, text: text ?? (await dailyText(db, state)) });
    },
    [state],
  );

  const onGoalChange = useCallback(
    (minutes: number) => {
      if (!state) return;
      saveDailyGoal(db, state, minutes)
        .then(setState)
        .catch((e: unknown) => setError(`Couldn't save the daily goal: ${String(e)}`));
    },
    [state],
  );

  const backToGames = useCallback(() => setPlay(null), []);

  function renderGame() {
    if (!state || !status) return null;
    if (!play) return <Games state={state} status={status} onPlay={(k) => void startGame(k)} />;

    if (play.kind === 'falling') {
      if (play.result) {
        const { game, reward, saveError } = play.result;
        return (
          <FallingSummary
            result={game}
            reward={reward}
            saveError={saveError}
            onAgain={() => void startGame('falling')}
            onBack={backToGames}
          />
        );
      }
      return (
        <FallingWords
          key={play.id}
          words={practiceWords(state.progress.unlocked)}
          typingSpeed={typingSpeed(state)}
          onQuit={backToGames}
          onFinish={(game) => {
            setPlay({ ...play, result: { game } });
            saveGame(db, state, game)
              .then(({ state: next, reward }) => {
                setState(next);
                setPlay((p) => (p?.id === play.id && p.kind === 'falling' ? { ...p, result: { game, reward } } : p));
              })
              .catch((e: unknown) => {
                setError(`This game couldn't be saved: ${String(e)}`);
                setPlay((p) => (p?.id === play.id && p.kind === 'falling' ? { ...p, result: { game, saveError: String(e) } } : p));
              });
          }}
        />
      );
    }

    const show = (r: Result) => setPlay((p) => (p?.id === play.id ? { ...play, result: r } : p));
    if (play.result) {
      const sprint = play.kind === 'sprint';
      return (
        <Summary
          round={play.result.round}
          saving={play.result.saving}
          saveError={play.result.saveError}
          unlocked={play.result.unlocked}
          reward={play.result.reward}
          title={sprint ? 'Sprint finished' : 'Daily challenge complete'}
          nextLabel={sprint ? 'New sprint' : 'Back to games'}
          retryLabel={sprint ? 'Practise same text' : 'Try again'}
          onNext={sprint ? () => void startGame('sprint') : backToGames}
          onRetry={() => void startGame(play.kind, play.text)}
          onBack={sprint ? backToGames : undefined}
          extra={sprint ? <SprintNote state={state} repeat={play.repeat} /> : <DailyNote state={state} />}
        />
      );
    }
    return (
      <>
        <p className="drill-banner">
          {play.kind === 'sprint'
            ? 'Sprint: type as fast as you can for 60 seconds. The timer starts on your first key.'
            : "Daily challenge: today's text is the same all day."}{' '}
          <button className="link" onClick={backToGames}>
            Back to games
          </button>
        </p>
        <Practice
          key={play.id}
          text={play.text}
          unlocked={unlockedSet}
          onFinish={(round) => saveFinished(round, play.kind, show, play.repeat)}
          timeLimitMs={play.kind === 'sprint' ? SPRINT_MS : undefined}
        />
      </>
    );
  }

  return (
    <main>
      <header>
        <div className="title">
          <h1>
            Korean Keyboard Trainer <span lang="ko">두벌식</span>
          </h1>
          {status && (
            <button className="status-line" onClick={() => setView('progress')} title="Rank, streak and XP: open Progress">
              <span lang="ko">{rankName(status.rank)}</span> · {status.streak.current} day streak ·{' '}
              {status.xpTotal.toLocaleString()} XP
            </button>
          )}
        </div>
        <div className="header-actions">
          <nav aria-label="Screens">
            {VIEWS.map(([v, label]) => (
              <button key={v} className={view === v ? 'active' : ''} aria-current={view === v ? 'page' : undefined} onClick={() => setView(v)}>
                {label}
              </button>
            ))}
          </nav>
          <SettingsMenu />
        </div>
      </header>

      {error && <p className="error">{error}</p>}

      {view === 'free' ? (
        // Free type needs no saved progress, so it doesn't wait for the database.
        <FreeType typed={freeTyped} setTyped={setFreeTyped} />
      ) : !state || !drill || !status ? (
        !error && <p className="loading">Loading your progress…</p>
      ) : view === 'progress' ? (
        <Dashboard
          db={db}
          state={state}
          status={status}
          onDrillPair={onDrillPair}
          onGoalChange={onGoalChange}
          onRestored={load}
        />
      ) : view === 'games' ? (
        renderGame()
      ) : placing ? (
        <Placement targets={state.settings} onSave={onPlacementSave} onDone={onPlacementDone} />
      ) : (
        <>
          {drill.pair && !result && (
            <p className="drill-banner" lang="ko">
              Drilling a slow pair: {drill.pair[0]} → {drill.pair[1]}
            </p>
          )}
          {drill.own && !result && (
            <p className="drill-banner">
              Your text · part {drill.own.part + 1} of {drill.own.parts.length}{' '}
              <button className="link" onClick={() => startDrill(nextDrill(state))}>
                Back to practice
              </button>
            </p>
          )}
          {result ? (
            <Summary
              round={result.round}
              saving={result.saving}
              unlocked={result.unlocked}
              reward={result.reward}
              title={drill.own ? `Part ${drill.own.part + 1} of ${drill.own.parts.length} done` : undefined}
              nextLabel={drill.own ? (ownLastPart ? 'Back to practice' : 'Next part') : undefined}
              onNext={onNext}
              onRetry={onRetry}
            />
          ) : (
            <Practice
              key={roundId}
              text={drill.text}
              unlocked={unlockedSet}
              focus={drill.focus}
              onFinish={onFinish}
              overlay={
                // Offered until your first round, over the panel so the choice comes before typing.
                state.sessions.length === 0 && !offerDeclined ? (
                  <PlacementOffer onTake={() => setPlacing(true)} onDecline={() => setOfferDeclined(true)} />
                ) : undefined
              }
            />
          )}
          <KeyProgress state={state} focus={drill.focus} />
        </>
      )}

      <footer>
        Keep your input language on English: the trainer reads physical keys and builds Hangul itself. Progress is saved
        in this browser only.
      </footer>
    </main>
  );
}

/** The sprint's rank-test score after this result. */
function SprintNote({ state, repeat }: { state: AppState; repeat?: boolean }) {
  const sprints = state.sessions.filter(isRankSprint);
  // The same floor the next rank asks for, so this score and the rank ladder agree.
  const floor = sprintFloor(statusOf(state).rank);
  const score = sprintScore(sprints, floor);
  // Only sprints at the floor count towards the score, so count those rather than every sprint.
  const counting = qualifyingSprints(sprints, floor).length;
  return (
    <p className="mode-note">
      {repeat && 'You had typed this text before, so this run is practice only. '}
      {score === null
        ? `Rank test: ${Math.min(counting, 3)} of 3 sprints at ${floor}%+ accuracy so far. Your score is the mean of your best 3 of the last 10.`
        : `Sprint score ${score} 타/분 (best 3 of your last 10 at ${floor}%+ accuracy).`}
    </p>
  );
}

/** How today's best compares with earlier days. */
/** The same time of day, `d` calendar days earlier. Subtracting 24 hours drifts by an hour across a clock change. */
function daysBefore(now: number, d: number): number {
  const t = new Date(now);
  t.setDate(t.getDate() - d);
  return t.getTime();
}

function DailyNote({ state }: { state: AppState }) {
  const now = Date.now();
  const days = [0, 1, 2, 3, 4, 5, 6].map((d) => ({ d, best: bestOnDay(state.sessions, daysBefore(now, d)) }));
  const earlier = days.slice(1).filter((x) => x.best !== null);
  const today = days[0].best;
  return (
    <p className="mode-note">
      Today's best {today ?? '—'} 타/분
      {earlier.length > 0
        ? ` · ${earlier.map((x) => `${x.d === 1 ? 'yesterday' : `${x.d} days ago`} ${x.best}`).join(' · ')}`
        : ' · come back tomorrow to compare'}
    </p>
  );
}
