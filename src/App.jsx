import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Award,
  Check,
  ChevronRight,
  CircleHelp,
  Crown,
  Instagram,
  LogIn,
  LogOut,
  Pencil,
  Plus,
  Trophy,
  UserRound,
  UsersRound,
  X,
} from 'lucide-react';
import { isSupabaseConfigured, supabase } from './lib/supabase.js';

const HISTORY_PAGE_SIZE = 50;
const ATTENDANCE_PAGE_SIZE = 1000;
const FREE_GAME_MIN_DAYS = 11;

function localDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function monthStart(year, month) {
  return localDateString(new Date(year, month, 1));
}

function monthTitle(year, month) {
  return new Date(year, month, 1).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
  });
}

function displayDate(date) {
  return new Date(`${date}T00:00:00`).toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
}

function sportName(sport) {
  return sport === 'badminton' ? 'Badminton' : 'Pickleball';
}

function initials(name) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

function rankingFor(players, attendance) {
  const totals = new Map();
  for (const entry of attendance) {
    totals.set(entry.player_id, (totals.get(entry.player_id) ?? 0) + 1);
  }
  return players
    .map((player) => ({ ...player, games: totals.get(player.id) ?? 0 }))
    .sort((a, b) => b.games - a.games || a.name.localeCompare(b.name));
}

function pastMonthlyWinners(attendance, players) {
  const months = new Map();
  for (const entry of attendance) {
    const month = entry.played_on.slice(0, 7);
    if (!months.has(month)) months.set(month, new Map());
    const sports = months.get(month);
    if (!sports.has(entry.sport)) sports.set(entry.sport, new Map());
    const playersForSport = sports.get(entry.sport);
    playersForSport.set(
      entry.player_id,
      (playersForSport.get(entry.player_id) ?? 0) + 1,
    );
  }

  const playerNames = new Map(players.map((player) => [player.id, player.name]));
  return [...months.entries()]
    .sort(([first], [second]) => second.localeCompare(first))
    .map(([month, sports]) => ({
      month,
      sports: ['badminton', 'pickleball'].map((sport) => {
        const ranking = [...(sports.get(sport) ?? new Map()).entries()]
          .map(([playerId, games]) => ({
            id: playerId,
            name: playerNames.get(playerId) ?? 'Unknown player',
            games,
          }))
          .sort((a, b) => b.games - a.games || a.name.localeCompare(b.name));
        const topScore = ranking[0]?.games ?? 0;
        return {
          sport,
          topScore,
          winners: topScore >= FREE_GAME_MIN_DAYS
            ? ranking.filter((player) => player.games === topScore)
            : [],
        };
      }),
    }));
}

function App() {
  const [currentDate, setCurrentDate] = useState(() => new Date());
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const daysCompleted = currentDate.getDate();
  const [players, setPlayers] = useState([]);
  const [attendance, setAttendance] = useState([]);
  const [previousAttendance, setPreviousAttendance] = useState([]);
  const [sport, setSport] = useState('badminton');
  const [boardPeriod, setBoardPeriod] = useState('month');
  const [loading, setLoading] = useState(true);
  const [yearlyLoading, setYearlyLoading] = useState(false);
  const [yearlyError, setYearlyError] = useState('');
  const [yearlyAttendance, setYearlyAttendance] = useState([]);
  const [pastWinnersLoading, setPastWinnersLoading] = useState(false);
  const [pastWinnersError, setPastWinnersError] = useState('');
  const [pastAttendance, setPastAttendance] = useState([]);
  const [error, setError] = useState('');
  const [session, setSession] = useState(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [activeTab, setActiveTab] = useState('leaderboard');
  const [showLogin, setShowLogin] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const refresh = useCallback(() => setRefreshKey((key) => key + 1), []);

  useEffect(() => {
    if (!supabase) return undefined;

    let alive = true;
    const checkAdmin = async (nextSession) => {
      if (!alive) return;
      setSession(nextSession);
      if (!nextSession) {
        setIsAdmin(false);
        return;
      }
      const { data, error: membershipError } = await supabase
        .from('admin_users')
        .select('user_id')
        .eq('user_id', nextSession.user.id)
        .maybeSingle();
      if (!alive) return;
      if (membershipError) {
        setError(membershipError.message);
        setIsAdmin(false);
        return;
      }
      setIsAdmin(Boolean(data));
    };

    supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (sessionError) setError(sessionError.message);
      checkAdmin(data?.session ?? null);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      checkAdmin(nextSession);
    });

    return () => {
      alive = false;
      data.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!supabase) return undefined;

    let alive = true;
    const previousMonth = new Date(year, month - 1, 1);
    const from = monthStart(year, month);
    const until = monthStart(year, month + 1);
    const previousFrom = monthStart(
      previousMonth.getFullYear(),
      previousMonth.getMonth(),
    );

    async function loadBoard() {
      setLoading(true);
      setError('');
      const [playersResult, attendanceResult, previousResult] = await Promise.all([
        supabase.from('players').select('id, name').order('name'),
        supabase
          .from('attendance')
          .select('player_id, played_on, sport')
          .gte('played_on', from)
          .lt('played_on', until),
        supabase
          .from('attendance')
          .select('player_id, played_on, sport')
          .gte('played_on', previousFrom)
          .lt('played_on', from)
          .eq('sport', sport),
      ]);

      if (!alive) return;
      const queryError =
        playersResult.error || attendanceResult.error || previousResult.error;
      if (queryError) {
        setError(queryError.message);
      } else {
        setPlayers(playersResult.data ?? []);
        setAttendance(attendanceResult.data ?? []);
        setPreviousAttendance(previousResult.data ?? []);
      }
      setLoading(false);
    }

    loadBoard();
    return () => {
      alive = false;
    };
  }, [year, month, sport, refreshKey]);

  useEffect(() => {
    if (!supabase || boardPeriod !== 'year') return undefined;

    let alive = true;
    const from = monthStart(year, 0);
    const until = monthStart(year + 1, 0);

    async function loadYearlyAttendance() {
      setYearlyLoading(true);
      setYearlyError('');
      const results = [];
      let offset = 0;
      let failed = false;

      while (true) {
        const { data, error: loadError } = await supabase
          .from('attendance')
          .select('player_id, played_on, sport')
          .gte('played_on', from)
          .lt('played_on', until)
          .order('played_on', { ascending: true })
          .order('player_id', { ascending: true })
          .order('sport', { ascending: true })
          .range(offset, offset + ATTENDANCE_PAGE_SIZE - 1);

        if (loadError) {
          failed = true;
          if (alive) setYearlyError(loadError.message);
          break;
        }

        const page = data ?? [];
        results.push(...page);
        if (page.length < ATTENDANCE_PAGE_SIZE) break;
        offset += page.length;
      }

      if (alive) {
        if (!failed) setYearlyAttendance(results);
        setYearlyLoading(false);
      }
    }

    loadYearlyAttendance();
    return () => {
      alive = false;
    };
  }, [boardPeriod, refreshKey, year]);

  useEffect(() => {
    if (!supabase || !isAdmin || boardPeriod !== 'winners') return undefined;

    let alive = true;
    const until = monthStart(year, month);

    async function loadPastAttendance() {
      setPastWinnersLoading(true);
      setPastWinnersError('');
      const results = [];
      let offset = 0;
      let failed = false;

      while (true) {
        const { data, error: loadError } = await supabase
          .from('attendance')
          .select('player_id, played_on, sport')
          .lt('played_on', until)
          .order('played_on', { ascending: true })
          .order('player_id', { ascending: true })
          .order('sport', { ascending: true })
          .range(offset, offset + ATTENDANCE_PAGE_SIZE - 1);

        if (loadError) {
          failed = true;
          if (alive) setPastWinnersError(loadError.message);
          break;
        }

        const page = data ?? [];
        results.push(...page);
        if (page.length < ATTENDANCE_PAGE_SIZE) break;
        offset += page.length;
      }

      if (alive) {
        if (!failed) setPastAttendance(results);
        setPastWinnersLoading(false);
      }
    }

    loadPastAttendance();
    return () => {
      alive = false;
    };
  }, [boardPeriod, isAdmin, month, refreshKey, year]);

  useEffect(() => {
    if (isAdmin) return;
    setPastAttendance([]);
    setPastWinnersError('');
    setPastWinnersLoading(false);
    if (boardPeriod === 'winners') setBoardPeriod('month');
  }, [boardPeriod, isAdmin]);

  const sportAttendance = useMemo(
    () => attendance.filter((entry) => entry.sport === sport),
    [attendance, sport],
  );
  const monthlyPlayerCounts = useMemo(() => {
    const badmintonPlayers = new Set();
    const pickleballPlayers = new Set();
    for (const entry of attendance) {
      if (entry.sport === 'badminton') badmintonPlayers.add(entry.player_id);
      if (entry.sport === 'pickleball') pickleballPlayers.add(entry.player_id);
    }
    return {
      badminton: badmintonPlayers.size,
      pickleball: pickleballPlayers.size,
    };
  }, [attendance]);
  const ranking = useMemo(
    () => rankingFor(players, sportAttendance).filter((player) => player.games > 0),
    [players, sportAttendance],
  );
  const leadingScore = ranking[0]?.games ?? 0;
  const lastMonthRanking = useMemo(
    () => rankingFor(players, previousAttendance),
    [players, previousAttendance],
  );
  const lastMonthScore = lastMonthRanking[0]?.games ?? 0;
  const lastMonthWinners = lastMonthScore >= FREE_GAME_MIN_DAYS
    ? lastMonthRanking.filter((player) => player.games === lastMonthScore)
    : [];
  const pastWinnerMonths = useMemo(
    () => pastMonthlyWinners(pastAttendance, players),
    [pastAttendance, players],
  );
  const displayedBoardPeriod =
    boardPeriod === 'winners' && !isAdmin ? 'month' : boardPeriod;
  useEffect(() => {
    const timer = window.setInterval(() => setCurrentDate(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  if (!isSupabaseConfigured) {
    return <SetupScreen />;
  }

  async function handleLogin(event) {
    event.preventDefault();
    setError('');
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email') ?? '').trim();
    const password = String(form.get('password') ?? '');
    const { error: loginError } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (loginError) setError(loginError.message);
    else setShowLogin(false);
  }

  async function handleLogout() {
    const { error: logoutError } = await supabase.auth.signOut();
    if (logoutError) setError(logoutError.message);
    else setActiveTab('leaderboard');
  }

  return (
    <div className="app-shell">
      <header className="site-header">
        <a className="brand" href="#" onClick={() => setActiveTab('leaderboard')}>
          <span className="brand-mark"><span /><span /><span /><span /></span>
          <span className="brand-copy">
            <strong>Noida Sports Club</strong>
            <small>PLAY TOGETHER. CLIMB TOGETHER.</small>
          </span>
        </a>
        <nav className="header-actions" aria-label="Main navigation">
          <a className="nav-link" href="#leaderboard" onClick={() => setActiveTab('leaderboard')}>
            Leaderboard
          </a>
          {isAdmin ? (
            <>
              <button
                className={`nav-link ${activeTab === 'admin' ? 'nav-link-active' : ''}`}
                type="button"
                onClick={() => setActiveTab(activeTab === 'admin' ? 'leaderboard' : 'admin')}
              >
                {activeTab === 'admin' ? 'Public board' : 'Manage club'}
              </button>
              <button className="icon-button logout-button" type="button" onClick={handleLogout} aria-label="Sign out">
                <LogOut size={17} />
                <span>Sign out</span>
              </button>
            </>
          ) : (
            <button className="admin-button" type="button" onClick={() => { setError(''); setShowLogin(true); }}>
              <LogIn size={16} />
              <span>Admin login</span>
            </button>
          )}
        </nav>
      </header>

      <main>
        {activeTab === 'admin' && isAdmin ? (
          <AdminPanel
            players={players}
            sport={sport}
            onSportChange={setSport}
            error={error}
            refreshKey={refreshKey}
            onError={setError}
            onRefresh={refresh}
          />
        ) : (
          <>
            <section className="welcome-section">
              <div>
                <div className="eyebrow"><span className="live-dot" /> CLUB STANDINGS</div>
                <h1>Good games.<br /><span>Great company.</span></h1>
                <p className="welcome-copy">
                  Every game counts. Show up, play your best, and see where you land.
                </p>
              </div>
              <div className="month-stamp">
                <span>THE MONTHLY RACE</span>
                <strong>{monthTitle(year, month)}</strong>
                <div
                  className="month-progress"
                  role="progressbar"
                  aria-label="Days completed this month"
                  aria-valuemin={0}
                  aria-valuemax={daysInMonth}
                  aria-valuenow={daysCompleted}
                >
                  <span style={{ width: `${(daysCompleted / daysInMonth) * 100}%` }} />
                </div>
                <div className="month-progress-label">
                  <strong>{daysCompleted}/{daysInMonth}</strong>
                  <span>days completed</span>
                </div>
                <div className="stamp-line"><span /> Resetting on the 1st</div>
              </div>
            </section>

            <section className="highlight-grid" aria-label="Club highlights">
              <div className="winner-card">
                <span className="court-art" aria-hidden="true">
                  <span className="court-ball" />
                </span>
                {lastMonthWinners.length > 0 ? (
                  <div className="winner-content">
                    <div className="winner-avatar">{initials(lastMonthWinners[0].name)}</div>
                    <div className="winner-name-wrap">
                      <strong>{lastMonthWinners.map((player) => player.name).join(' & ')}</strong>
                      <span>
                        {lastMonthWinners.length > 1 ? 'Tied for the top spot · ' : ''}
                        Qualified with {lastMonthScore} play days last month
                      </span>
                    </div>
                    <Award className="winner-award" size={28} />
                  </div>
                ) : (
                  <div className="winner-content winner-empty">
                    <div className="winner-avatar"><Trophy size={19} /></div>
                    <div className="winner-name-wrap">
                      <strong>{lastMonthScore > 0 ? 'No one qualified last month' : 'The next free game is up for grabs'}</strong>
                      <span>Play on at least 11 days this month to qualify for next month’s free game.</span>
                    </div>
                  </div>
                )}
              </div>

              <div className="stats-card">
                <div className="stat-heading">
                  <span className="stat-icon"><UsersRound size={18} /></span>
                  <span>UNIQUE PLAYERS · THIS MONTH</span>
                </div>
                <div className="stat-numbers stats-sports">
                  <div><strong>{monthlyPlayerCounts.badminton}</strong><span>badminton</span></div>
                  <i />
                  <div><strong>{monthlyPlayerCounts.pickleball}</strong><span>pickleball</span></div>
                </div>
              </div>
            </section>

            {error && <ErrorNotice message={error} onDismiss={() => setError('')} />}

            <section className="board-section" id="leaderboard">
              <div className="section-heading">
                <div>
                  <div className="eyebrow board-eyebrow"><Trophy size={14} /> THE RACE IS ON</div>
                  <h2>
                    {displayedBoardPeriod === 'month'
                      ? 'Monthly leaderboard'
                      : displayedBoardPeriod === 'year' ? 'Yearly leaderboard' : 'Past winners'}
                  </h2>
                  <p>
                    {displayedBoardPeriod === 'month'
                      ? `${sportName(sport)} games joined in ${monthTitle(year, month)}`
                      : displayedBoardPeriod === 'year'
                        ? `Full-year badminton and pickleball standings for ${year}`
                        : 'Monthly free-game winners from previous months'}
                  </p>
                </div>
                <div className="board-controls">
                  <div className="sport-selector" role="group" aria-label="Choose leaderboard period">
                    {[
                      ['month', 'Monthly'],
                      ['year', 'Yearly'],
                      ...(isAdmin ? [['winners', 'Past winners']] : []),
                    ].map(([period, label]) => (
                      <button
                        className={`sport-option ${displayedBoardPeriod === period ? 'sport-option-active' : ''}`}
                        type="button"
                        aria-pressed={displayedBoardPeriod === period}
                        onClick={() => setBoardPeriod(period)}
                        key={period}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {displayedBoardPeriod === 'month' && (
                    <SportSelector sport={sport} onChange={setSport} label="Choose leaderboard sport" />
                  )}
                </div>
              </div>

              {displayedBoardPeriod === 'month' && (
                <div className="free-game-rule">
                  <Trophy size={17} aria-hidden="true" />
                  <p>
                    <strong>How to win a free game</strong>
                    At month-end, the player(s) with the most check-ins in this sport win a free game next month, if they checked in on at least 11 separate days. Current standings are provisional; ties share the win.
                  </p>
                </div>
              )}

              {displayedBoardPeriod === 'year' ? (
                yearlyLoading ? (
                  <div className="loading-state"><span className="loader" /> Loading yearly standings…</div>
                ) : yearlyError ? (
                  <ErrorNotice message={yearlyError} />
                ) : (
                  <div className="annual-board-grid">
                    {['badminton', 'pickleball'].map((annualSport) => (
                      <AnnualBoard
                        key={annualSport}
                        sport={annualSport}
                        year={year}
                        ranking={rankingFor(
                          players,
                          yearlyAttendance.filter((entry) => entry.sport === annualSport),
                        ).filter((player) => player.games > 0)}
                      />
                    ))}
                  </div>
                )
              ) : displayedBoardPeriod === 'winners' && isAdmin ? (
                pastWinnersLoading ? (
                  <div className="loading-state"><span className="loader" /> Loading past winners…</div>
                ) : pastWinnersError ? (
                  <ErrorNotice message={pastWinnersError} />
                ) : (
                  <PastWinners months={pastWinnerMonths} />
                )
              ) : loading ? (
                <div className="loading-state"><span className="loader" /> Loading the leaderboard…</div>
              ) : players.length === 0 ? (
                <div className="empty-state">
                  <span className="empty-icon"><UsersRound size={22} /></span>
                  <strong>Your club board is ready</strong>
                  <p>Ask your club admin to add the first players.</p>
                </div>
              ) : ranking.length === 0 ? (
                <div className="empty-state">
                  <span className="empty-icon"><Trophy size={22} /></span>
                  <strong>No games on this board yet</strong>
                  <p>Players appear here after their first {sportName(sport).toLowerCase()} game this month.</p>
                </div>
              ) : (
                <div className="leaderboard-card">
                  <div className="leaderboard-head">
                    <span>RANK & PLAYER <small>(NOIDA {sport.toUpperCase()} CLUB)</small></span><span>GAMES</span>
                  </div>
                  <ol className="leaderboard-list">
                    {ranking.map((player, index) => (
                      <li
                        className={`leader-row ${leadingScore > 0 && player.games === leadingScore ? 'leader-row-leading' : ''} ${index < 3 && player.games > 0 ? `rank-${index + 1}` : ''}`}
                        key={player.id}
                        style={{ animationDelay: `${Math.min(index, 7) * 45}ms` }}
                      >
                        <span className="rank-number" aria-label={player.games === leadingScore && leadingScore > 0 ? 'Leading player' : `Rank ${index + 1}`}>
                          {leadingScore > 0 && player.games === leadingScore ? <Crown size={17} /> : String(index + 1).padStart(2, '0')}
                        </span>
                        <span className={`player-avatar avatar-${index % 5}`}>{initials(player.name)}</span>
                        <span className="player-name">{player.name}</span>
                        {leadingScore > 0 && player.games === leadingScore && <span className="leader-tag">LEADING</span>}
                        <span className="game-count">
                          {player.games}
                          <small>{player.games === 1 ? ' game' : ' games'}</small>
                          <span className="score-track" aria-hidden="true">
                            <span style={{ width: `${(player.games / leadingScore) * 100}%` }} />
                          </span>
                        </span>
                      </li>
                    ))}
                  </ol>
                  <div className="board-footer">
                    <span><CircleHelp size={14} /> Ties are ranked alphabetically.</span>
                    <span>{players.length} {players.length === 1 ? 'player' : 'players'} in the club</span>
                  </div>
                </div>
              )}
            </section>
          </>
        )}
      </main>

      <footer className="site-footer">
        <a className="footer-brand" href="#" onClick={() => setActiveTab('leaderboard')}>
          <span className="brand-mark small-mark"><span /><span /><span /><span /></span>
          <span>Noida Sports Club</span>
        </a>
        <span>Badminton <b>·</b> Pickleball <b>·</b> Good people</span>
        <a className="instagram-link" href="https://www.instagram.com/smash_serve_repeat/" target="_blank" rel="noopener noreferrer">
          <Instagram size={14} />
          <span>@smash_serve_repeat</span>
        </a>
        <span className="footer-note">New month, fresh start.</span>
      </footer>

      {showLogin && (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowLogin(false); }}>
          <section className="login-modal" role="dialog" aria-modal="true" aria-labelledby="login-title">
            <button className="modal-close" type="button" onClick={() => setShowLogin(false)} aria-label="Close login">
              <X size={19} />
            </button>
            <span className="login-icon"><UserRound size={21} /></span>
            <div className="eyebrow">CLUB ORGANISER</div>
            <h2 id="login-title">Welcome back</h2>
            <p>Sign in to update the roster and log today’s games.</p>
            {error && <ErrorNotice message={error} onDismiss={() => setError('')} />}
            <form className="login-form" onSubmit={handleLogin}>
              <label htmlFor="email">Email</label>
              <input autoComplete="username" id="email" name="email" type="email" placeholder="you@example.com" required />
              <label htmlFor="password">Password</label>
              <input autoComplete="current-password" id="password" name="password" type="password" placeholder="Your password" required />
              <button className="primary-button login-submit" type="submit">Sign in <ChevronRight size={17} /></button>
            </form>
            <span className="login-footnote"><span /> Admin access only</span>
          </section>
        </div>
      )}
    </div>
  );
}

function AdminPanel({
  players,
  sport,
  onSportChange,
  error,
  refreshKey,
  onError,
  onRefresh,
}) {
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState('');
  const [checkinDate, setCheckinDate] = useState(localDateString());
  const [dateAttendance, setDateAttendance] = useState([]);
  const [dateAttendanceLoading, setDateAttendanceLoading] = useState(true);
  const [dateAttendanceError, setDateAttendanceError] = useState('');
  const [historyMonth, setHistoryMonth] = useState(() => localDateString().slice(0, 7));
  const [historyRecords, setHistoryRecords] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState('');
  const [historyOffset, setHistoryOffset] = useState(0);
  const [historyHasMore, setHistoryHasMore] = useState(false);
  const [editingAttendance, setEditingAttendance] = useState(null);
  const checkedInPlayerIds = new Set(dateAttendance.map((entry) => entry.player_id));
  const checkedInPlayers = players.filter((player) => checkedInPlayerIds.has(player.id));
  const eligiblePlayers = players.filter(
    (player) => !checkedInPlayerIds.has(player.id),
  );

  useEffect(() => {
    let alive = true;
    async function loadDateAttendance() {
      setDateAttendanceLoading(true);
      setDateAttendanceError('');
      const { data, error: loadError } = await supabase
        .from('attendance')
        .select('player_id, played_on, sport')
        .eq('played_on', checkinDate)
        .eq('sport', sport);

      if (!alive) return;
      if (loadError) {
        setDateAttendanceError(loadError.message);
        setDateAttendance([]);
      } else {
        setDateAttendance(data ?? []);
      }
      setDateAttendanceLoading(false);
    }

    loadDateAttendance();
    return () => {
      alive = false;
    };
  }, [checkinDate, sport, refreshKey]);

  useEffect(() => {
    let alive = true;
    const [selectedYear, selectedMonth] = historyMonth.split('-').map(Number);
    const from = monthStart(selectedYear, selectedMonth - 1);
    const until = monthStart(selectedYear, selectedMonth);

    async function loadHistory() {
      setHistoryLoading(true);
      setHistoryError('');
      const { data, error: loadError } = await supabase
        .from('attendance')
        .select('player_id, played_on, sport')
        .gte('played_on', from)
        .lt('played_on', until)
        .order('played_on', { ascending: false })
        .order('sport', { ascending: true })
        .range(0, HISTORY_PAGE_SIZE);

      if (!alive) return;
      if (loadError) {
        setHistoryError(loadError.message);
        setHistoryRecords([]);
        setHistoryOffset(0);
        setHistoryHasMore(false);
      } else {
        const results = data ?? [];
        const page = results.slice(0, HISTORY_PAGE_SIZE);
        setHistoryRecords(page);
        setHistoryOffset(page.length);
        setHistoryHasMore(results.length > HISTORY_PAGE_SIZE);
      }
      setHistoryLoading(false);
    }

    loadHistory();
    return () => {
      alive = false;
    };
  }, [historyMonth, refreshKey]);

  async function addPlayer(event) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const name = String(form.get('name') ?? '').trim();
    if (!name) return;
    setBusy(true);
    setSuccess('');
    onError('');
    const { error: insertError } = await supabase.from('players').insert({ name });
    setBusy(false);
    if (insertError) onError(insertError.message);
    else {
      formElement.reset();
      setSuccess(`${name} is on the roster.`);
      onRefresh();
    }
  }

  async function addAttendance(event) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const playerId = String(form.get('player_id') ?? '');
    if (!playerId) return;
    setBusy(true);
    setSuccess('');
    onError('');
    const { error: insertError } = await supabase.rpc('record_attendance', {
      p_player_id: playerId,
      p_played_on: checkinDate,
      p_sport: sport,
    });
    setBusy(false);
    if (insertError) onError(insertError.message);
    else {
      const player = players.find((item) => item.id === playerId);
      setSuccess(`${player?.name ?? 'Player'} added to ${sportName(sport).toLowerCase()} games on ${displayDate(checkinDate)}.`);
      onRefresh();
      formElement.reset();
    }
  }

  async function removeAttendance(player) {
    setBusy(true);
    setSuccess('');
    onError('');
    const { error: deleteError } = await supabase
      .from('attendance')
      .delete()
      .eq('player_id', player.id)
      .eq('played_on', checkinDate)
      .eq('sport', sport);
    setBusy(false);
    if (deleteError) onError(deleteError.message);
    else {
      setSuccess(`${player.name} removed from ${sportName(sport).toLowerCase()} games on ${displayDate(checkinDate)}.`);
      onRefresh();
    }
  }

  async function loadMoreHistory() {
    if (historyLoading || !historyHasMore) return;
    const [selectedYear, selectedMonth] = historyMonth.split('-').map(Number);
    const from = monthStart(selectedYear, selectedMonth - 1);
    const until = monthStart(selectedYear, selectedMonth);
    setHistoryLoading(true);
    setHistoryError('');
    const { data, error: loadError } = await supabase
      .from('attendance')
      .select('player_id, played_on, sport')
      .gte('played_on', from)
      .lt('played_on', until)
      .order('played_on', { ascending: false })
      .order('sport', { ascending: true })
      .range(historyOffset, historyOffset + HISTORY_PAGE_SIZE);

    if (loadError) {
      setHistoryError(loadError.message);
    } else {
      const results = data ?? [];
      const page = results.slice(0, HISTORY_PAGE_SIZE);
      setHistoryRecords((records) => [...records, ...page]);
      setHistoryOffset((offset) => offset + page.length);
      setHistoryHasMore(results.length > HISTORY_PAGE_SIZE);
    }
    setHistoryLoading(false);
  }

  async function updateAttendance(record, updated) {
    setBusy(true);
    setSuccess('');
    onError('');
    const { error: updateError } = await supabase
      .from('attendance')
      .update({
        player_id: updated.player_id,
        played_on: updated.played_on,
        sport: updated.sport,
      })
      .eq('player_id', record.player_id)
      .eq('played_on', record.played_on)
      .eq('sport', record.sport);
    setBusy(false);
    if (updateError) {
      onError(updateError.message);
    } else {
      const player = players.find((item) => item.id === updated.player_id);
      setEditingAttendance(null);
      setSuccess(`${player?.name ?? 'Player'}’s check-in updated.`);
      onRefresh();
    }
  }

  return (
    <section className="admin-section">
      <div className="admin-heading">
        <div>
          <div className="eyebrow"><span className="live-dot" /> ORGANISER DESK</div>
          <h1>Run the club.</h1>
          <p>Manage your roster and keep attendance up to date.</p>
        </div>
      </div>
      <SportSelector sport={sport} onChange={onSportChange} label="Choose sport for attendance" />
      {error && <ErrorNotice message={error} onDismiss={() => onError('')} />}
      {success && <div className="success-notice"><Check size={17} /> {success}</div>}

      <div className="admin-grid">
        <section className="admin-card">
          <div className="admin-card-heading">
            <span className="admin-card-icon"><UserRound size={18} /></span>
            <div><h2>Add a player</h2><p>Grow your registered club roster.</p></div>
          </div>
          <form className="admin-form" onSubmit={addPlayer}>
            <label htmlFor="player-name">Player’s name</label>
            <div className="input-with-button">
              <input id="player-name" name="name" placeholder="e.g. Aditi Sharma" maxLength={80} required disabled={busy} />
              <button className="primary-button" type="submit" disabled={busy}>
                <Plus size={17} /><span>Add player</span>
              </button>
            </div>
          </form>
        </section>

        <section className="admin-card attendance-admin-card">
          <div className="admin-card-heading">
            <span className="admin-card-icon today-icon"><Check size={18} /></span>
            <div><h2>Log {sportName(sport)} games</h2><p>Record games for today or a previous date.</p></div>
          </div>
          <div className="checkin-date-picker">
            <label htmlFor="checkin-date">Game date</label>
            <input
              id="checkin-date"
              type="date"
              value={checkinDate}
              max={localDateString()}
              onChange={(event) => {
                if (event.currentTarget.value) setCheckinDate(event.currentTarget.value);
              }}
              disabled={busy}
            />
          </div>
          <div className="attendance-summary">
            <span>Players checked in for {displayDate(checkinDate)}</span>
            <strong>{dateAttendance.length}</strong>
          </div>
          {dateAttendanceError && <ErrorNotice message={dateAttendanceError} />}
          {dateAttendanceLoading ? (
            <div className="history-status"><span className="loader" /> Loading check-ins…</div>
          ) : dateAttendanceError ? null : eligiblePlayers.length > 0 ? (
            <form className="admin-form checkin-form" onSubmit={addAttendance}>
              <label htmlFor="attendance-player">Add someone who played</label>
              <div className="input-with-button">
                <select id="attendance-player" name="player_id" defaultValue="" required disabled={busy}>
                  <option value="" disabled>Select a player</option>
                  {eligiblePlayers.map((player) => <option value={player.id} key={player.id}>{player.name}</option>)}
                </select>
                <button className="primary-button" type="submit" disabled={busy}><Check size={17} /><span>Check in</span></button>
              </div>
            </form>
          ) : (
            <div className="checkin-complete">
              <Check size={16} />
              <span>{players.length === 0 ? 'Add players to your roster to start.' : 'Everyone on the roster is checked in.'}</span>
            </div>
          )}
          {!dateAttendanceLoading && !dateAttendanceError && (
            <>
              <div className="today-list-heading"><span>CHECKED IN FOR SELECTED DATE</span><span>{dateAttendance.length}</span></div>
              {checkedInPlayers.length > 0 ? (
                <ul className="today-list">
                  {checkedInPlayers.map((player) => {
                    const record = dateAttendance.find((entry) => entry.player_id === player.id);
                    return (
                      <li key={player.id}>
                        <span className="player-avatar avatar-0">{initials(player.name)}</span>
                        <span>{player.name}</span>
                        <button
                          type="button"
                          className="edit-checkin-button"
                          onClick={() => record && setEditingAttendance(record)}
                          disabled={busy || !record}
                          aria-label={`Edit ${player.name}'s check-in`}
                        >
                          <Pencil size={14} /><span>Edit</span>
                        </button>
                        <button type="button" className="remove-checkin" onClick={() => removeAttendance(player)} disabled={busy} aria-label={`Remove ${player.name} from ${sportName(sport).toLowerCase()} attendance on ${checkinDate}`}>
                          <X size={16} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="no-checkins">No one checked in for this date yet.</p>
              )}
            </>
          )}
        </section>
      </div>

      <section className="admin-card history-card">
        <div className="history-heading">
          <div className="admin-card-heading">
            <span className="admin-card-icon"><Pencil size={18} /></span>
            <div><h2>Attendance history</h2><p>Edit a past check-in’s player, sport, or date.</p></div>
          </div>
          <label className="history-month-picker" htmlFor="history-month">
            <span>Month</span>
            <input
              id="history-month"
              type="month"
              value={historyMonth}
              max={localDateString().slice(0, 7)}
              onChange={(event) => setHistoryMonth(event.currentTarget.value)}
            />
          </label>
        </div>
        {historyError && <ErrorNotice message={historyError} />}
        {historyLoading && historyRecords.length === 0 ? (
          <div className="history-status"><span className="loader" /> Loading check-ins…</div>
        ) : historyError && historyRecords.length === 0 ? (
          <div className="history-status">Could not load check-ins.</div>
        ) : historyRecords.length === 0 ? (
          <div className="history-status">No check-ins recorded for this month.</div>
        ) : (
          <>
            <ul className="history-list">
              {historyRecords.map((record) => {
                const player = players.find((item) => item.id === record.player_id);
                return (
                  <li className="history-row" key={`${record.player_id}-${record.played_on}-${record.sport}`}>
                    <span className="player-avatar avatar-0">{initials(player?.name ?? '?')}</span>
                    <div className="history-player">
                      <strong>{player?.name ?? 'Unknown player'}</strong>
                      <span>{displayDate(record.played_on)}</span>
                    </div>
                    <span className={`sport-pill sport-pill-${record.sport}`}>{sportName(record.sport)}</span>
                    <button
                      type="button"
                      className="edit-checkin-button"
                      onClick={() => setEditingAttendance(record)}
                      disabled={busy}
                      aria-label={`Edit ${player?.name ?? 'player'}'s ${sportName(record.sport)} check-in on ${record.played_on}`}
                    >
                      <Pencil size={14} /><span>Edit</span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {historyLoading && <div className="history-status"><span className="loader" /> Loading more…</div>}
            {historyHasMore && (
              <button className="secondary-button load-more-button" type="button" onClick={loadMoreHistory} disabled={historyLoading}>
                Load more check-ins
              </button>
            )}
          </>
        )}
      </section>

      <div className="admin-note">
        <ArrowDownRight size={17} />
        <span>Each player can be checked in once per sport per day. Monthly totals roll over automatically on the 1st.</span>
        <ArrowUpRight className="admin-note-arrow" size={17} />
      </div>
      {editingAttendance && (
        <AttendanceEditModal
          key={`${editingAttendance.player_id}-${editingAttendance.played_on}-${editingAttendance.sport}`}
          record={editingAttendance}
          players={players}
          busy={busy}
          onSave={updateAttendance}
          onClose={() => setEditingAttendance(null)}
        />
      )}
    </section>
  );
}

function AnnualBoard({ sport, year, ranking }) {
  const topScore = ranking[0]?.games ?? 0;
  const winners = ranking.filter((player) => player.games === topScore);

  return (
    <section className="annual-sport-card" aria-label={`${sportName(sport)} annual standings`}>
      <div className="annual-sport-heading">
        <div>
          <div className="eyebrow">{sportName(sport).toUpperCase()}</div>
          <h3>{year} standings</h3>
        </div>
        <span className="annual-player-count">
          {ranking.length} unique {ranking.length === 1 ? 'player' : 'players'}
        </span>
      </div>
      {winners.length > 0 ? (
        <div className="annual-winner">
          <span className="stat-icon"><Trophy size={18} /></span>
          <div>
            <span className="annual-winner-label">{winners.length > 1 ? 'TIED YEAR WINNERS' : 'YEAR WINNER'}</span>
            <strong>{winners.map((player) => player.name).join(' & ')}</strong>
            <span>{topScore} {topScore === 1 ? 'check-in' : 'check-ins'} this year</span>
          </div>
        </div>
      ) : (
        <div className="annual-empty">No {sportName(sport).toLowerCase()} check-ins this year yet.</div>
      )}
      <div className="annual-participants-heading">
        <strong>Unique players</strong>
        <span>{ranking.length}</span>
      </div>
      {ranking.length > 0 && (
        <ol className="leaderboard-list annual-participants">
          {ranking.map((player, index) => (
            <li
              className={`leader-row ${player.games === topScore ? 'leader-row-leading' : ''}`}
              key={player.id}
              style={{ animationDelay: `${Math.min(index, 7) * 45}ms` }}
            >
              <span className="rank-number">
                {player.games === topScore ? <Crown size={16} /> : String(index + 1).padStart(2, '0')}
              </span>
              <span className={`player-avatar avatar-${index % 5}`}>{initials(player.name)}</span>
              <span className="player-name">{player.name}</span>
              <span className="game-count">
                {player.games}
                <small>{player.games === 1 ? ' check-in' : ' check-ins'}</small>
                <span className="score-track" aria-hidden="true">
                  <span style={{ width: `${(player.games / topScore) * 100}%` }} />
                </span>
              </span>
            </li>
          ))}
        </ol>
      )}
      <div className="board-footer">
        <span>Each player is listed once.</span>
        <span>{year}</span>
      </div>
    </section>
  );
}

function PastWinners({ months }) {
  if (months.length === 0) {
    return (
      <div className="empty-state">
        <span className="empty-icon"><Trophy size={22} /></span>
        <strong>No past winners yet</strong>
        <p>Completed months with attendance will appear here.</p>
      </div>
    );
  }

  return (
    <div className="past-winners-list">
      {months.map(({ month, sports }) => {
        const [year, monthNumber] = month.split('-').map(Number);
        return (
          <section className="past-month-card" key={month} aria-label={`Winners for ${month}`}>
            <h3>{monthTitle(year, monthNumber - 1)}</h3>
            <div className="past-month-sports">
              {sports.map(({ sport, topScore, winners }) => (
                <div className="past-sport-winner" key={sport}>
                  <span className={`sport-pill sport-pill-${sport}`}>{sportName(sport)}</span>
                  {winners.length > 0 ? (
                    <div className="past-winner-names">
                      <strong>{winners.map((player) => player.name).join(' & ')}</strong>
                      <span>
                        {winners.length > 1 ? 'Tied winners · ' : ''}
                        {topScore} play {topScore === 1 ? 'day' : 'days'}
                      </span>
                    </div>
                  ) : (
                    <span className="past-no-winner">No one qualified</span>
                  )}
                  {winners.length > 0 && <Trophy className="past-winner-icon" size={17} />}
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function AttendanceEditModal({ record, players, busy, onSave, onClose }) {
  const [playerId, setPlayerId] = useState(record.player_id);
  const [sport, setSport] = useState(record.sport);
  const [playedOn, setPlayedOn] = useState(record.played_on);

  async function handleSubmit(event) {
  event.preventDefault();
  await onSave(record, {
    player_id: playerId,
    sport,
    played_on: playedOn,
  });
  }

  return (
  <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="login-modal edit-modal" role="dialog" aria-modal="true" aria-labelledby="edit-checkin-title">
      <button className="modal-close" type="button" onClick={onClose} aria-label="Close edit check-in">
        <X size={19} />
      </button>
      <span className="login-icon"><Pencil size={19} /></span>
      <div className="eyebrow">ATTENDANCE RECORD</div>
      <h2 id="edit-checkin-title">Edit check-in</h2>
      <p>Change the player, sport, or date for this check-in.</p>
      <form className="edit-form" onSubmit={handleSubmit}>
        <label htmlFor="edit-player">Player</label>
        <select id="edit-player" value={playerId} onChange={(event) => setPlayerId(event.currentTarget.value)} required disabled={busy}>
          {players.map((player) => <option key={player.id} value={player.id}>{player.name}</option>)}
        </select>
        <label htmlFor="edit-sport">Sport</label>
        <select id="edit-sport" value={sport} onChange={(event) => setSport(event.currentTarget.value)} required disabled={busy}>
          <option value="badminton">Badminton</option>
          <option value="pickleball">Pickleball</option>
        </select>
        <label htmlFor="edit-date">Date</label>
        <input id="edit-date" type="date" value={playedOn} max={localDateString()} onChange={(event) => setPlayedOn(event.currentTarget.value)} required disabled={busy} />
        <div className="edit-actions">
          <button className="secondary-button" type="button" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="primary-button" type="submit" disabled={busy}>Save changes</button>
        </div>
      </form>
    </section>
  </div>
  );
}

function SportSelector({ sport, onChange, label }) {
  return (
    <div className="sport-selector" role="group" aria-label={label}>
      {['badminton', 'pickleball'].map((option) => (
        <button
          className={`sport-option ${sport === option ? 'sport-option-active' : ''}`}
          type="button"
          aria-pressed={sport === option}
          key={option}
          onClick={() => onChange(option)}
        >
          {sportName(option)}
        </button>
      ))}
    </div>
  );
}

function ErrorNotice({ message, onDismiss }) {
  return (
    <div className="error-notice" role="alert">
      <span>{message}</span>
      {onDismiss && <button type="button" onClick={onDismiss} aria-label="Dismiss error"><X size={15} /></button>}
    </div>
  );
}

function SetupScreen() {
  return (
    <main className="setup-screen">
      <span className="setup-icon"><UsersRound size={25} /></span>
      <div className="eyebrow">NOIDA SPORTS CLUB</div>
      <h1>Almost ready<br />for game day.</h1>
      <p>Connect this site to your Supabase project to load the live club leaderboard.</p>
      <div className="setup-instructions">
        <strong>To finish setup</strong>
        <ol>
          <li>Copy <code>.env.example</code> to <code>.env.local</code>.</li>
          <li>Add your Supabase project URL and publishable key.</li>
          <li>Run the SQL in <code>supabase/schema.sql</code> in the Supabase SQL Editor.</li>
        </ol>
      </div>
    </main>
  );
}

export default App;
