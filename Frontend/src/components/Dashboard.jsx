import React from 'react';
import {
  BarChart, Bar, XAxis, Tooltip, ResponsiveContainer, Cell,
  AreaChart, Area, YAxis, LabelList
} from 'recharts';
import { UserCheck, LogIn } from 'lucide-react';
import { Link } from 'react-router-dom';
import CircularProgress from './CircularProgress';
import { apiFetchJson } from '../lib/apiClient';
import { useAppTheme } from '../lib/useAppTheme';

const EMOTION_CONFIG = [
  { key: 'happy', label: 'Happy', color: '#10b981' },
  { key: 'neutral', label: 'Neutral', color: '#3b82f6' },
  { key: 'sad', label: 'Sad', color: '#f59e0b' },
  { key: 'confused', label: 'Confused', color: '#a855f7' },
];

function formatPercent(value) {
  return `${Math.round((Number(value) || 0) * 100)}%`;
}

function teacherMoodLabel(state) {
  if (!state?.detected) return 'Waiting for feed';
  const parts = [state.posture, state.movement].filter(Boolean);
  return parts.length ? parts.join(' | ') : 'Live';
}

export default function Dashboard() {
  const { isLight } = useAppTheme();
  const [error, setError] = React.useState('');
  const [sessionMeta, setSessionMeta] = React.useState(null);
  const [classSummary, setClassSummary] = React.useState(null);
  const [timeline, setTimeline] = React.useState([]);
  const [teacherState, setTeacherState] = React.useState(null);
  const mountedRef = React.useRef(true);

  const loadDashboard = React.useCallback(async () => {
    setError('');

    try {
      const sessionsData = await apiFetchJson('/report_sessions');
      const sessions = Array.isArray(sessionsData.sessions) ? sessionsData.sessions : [];
      const latestSession = sessions.find((item) => item?.session) || null;

      if (!latestSession?.session) {
        if (!mountedRef.current) return;
        setSessionMeta(null);
        setClassSummary(null);
        setTimeline([]);
        setTeacherState(null);
        return;
      }

      const [summaryData, timelineData, teacherData] = await Promise.all([
        apiFetchJson(`/class_summary?session=${encodeURIComponent(latestSession.session)}`).catch(() => ({
          class_engagement: 0,
          emotion_distribution: {},
          total_records: 0,
        })),
        apiFetchJson(`/timeline?session=${encodeURIComponent(latestSession.session)}`).catch(() => ({ timeline: [] })),
        apiFetchJson('/teacher/state').catch(() => null),
      ]);

      if (!mountedRef.current) return;
      setSessionMeta(latestSession);
      setClassSummary(summaryData || {
        class_engagement: 0,
        emotion_distribution: {},
        total_records: 0,
      });
      setTimeline(Array.isArray(timelineData.timeline) ? timelineData.timeline : []);
      setTeacherState(teacherData);
    } catch (err) {
      if (!mountedRef.current) return;
      setError(err.message || 'Failed to load dashboard data');
      if (err.status === 401) {
        localStorage.removeItem('authToken');
        window.location.href = '/login';
      }
      setSessionMeta(null);
      setClassSummary(null);
      setTimeline([]);
      setTeacherState(null);
    }
  }, []);

  React.useEffect(() => {
    mountedRef.current = true;
    loadDashboard();

    const refreshTimer = window.setInterval(() => {
      loadDashboard();
    }, 5000);

    return () => {
      mountedRef.current = false;
      window.clearInterval(refreshTimer);
    };
  }, [loadDashboard]);

  const engagementScore = Math.round((Number(classSummary?.class_engagement) || 0) * 100);
  const classEngagementLabel = engagementScore >= 75 ? 'Good' : engagementScore >= 50 ? 'Moderate' : 'Low';
  const teacherLabel = teacherMoodLabel(teacherState);

  const emotionData = React.useMemo(() => {
    const distribution = classSummary?.emotion_distribution || {};
    return EMOTION_CONFIG.map((emotion) => ({
      name: emotion.label,
      value: Number(distribution[emotion.key] || 0),
    }));
  }, [classSummary]);

  const trendData = React.useMemo(() => {
    const points = timeline.map((row) => ({
      time: new Date(row.timestamp).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      }),
      value: Math.round((Number(row.engagement) || 0) * 100),
    }));

    if (points.length === 0) {
      return [{ time: 'No data', value: 0 }];
    }

    if (points.length <= 9) {
      return points;
    }

    const bucketSize = Math.ceil(points.length / 9);
    const buckets = [];

    for (let i = 0; i < points.length; i += bucketSize) {
      const slice = points.slice(i, i + bucketSize);
      const average = Math.round(
        slice.reduce((sum, item) => sum + (Number(item.value) || 0), 0) / Math.max(1, slice.length),
      );
      buckets.push({
        time: slice[0]?.time || '',
        value: average,
      });
    }

    return buckets;
  }, [timeline]);

  const latestSessionLabel = sessionMeta
    ? `${sessionMeta.class_name || 'Unknown'} | ${sessionMeta.room || 'Room N/A'} | ${sessionMeta.section || 'Section N/A'}`
    : 'No session data available';

  const pageTheme = isLight
    ? {
        page: 'bg-slate-100 text-slate-900',
        title: 'text-slate-900',
        subtitle: 'text-slate-600',
        accent: 'text-blue-700',
        panel: 'bg-white border-slate-200 shadow-[0_12px_40px_rgba(15,23,42,0.08)]',
        label: 'text-slate-700',
        labelStrong: 'text-slate-900',
        mutedPanel: 'bg-slate-50 border-slate-200',
        chip: 'bg-slate-200/80 text-slate-700 border-slate-300/80',
        button: 'bg-blue-600 hover:bg-blue-500 text-white',
        login: 'bg-slate-200 hover:bg-slate-300 text-slate-900 border-slate-300',
        chartTick: '#64748b',
        chartGrid: '#e2e8f0',
      }
    : {
        page: 'bg-[#0a1024] text-white',
        title: 'text-white',
        subtitle: 'text-blue-100',
        accent: 'text-blue-400',
        panel: 'bg-[#0e183f] border-blue-800/50 shadow-2xl',
        label: 'text-blue-300',
        labelStrong: 'text-white',
        mutedPanel: 'bg-blue-900/20 border-blue-800/20',
        chip: 'bg-white/10 text-white border-white/20',
        button: 'bg-blue-600 hover:bg-blue-500 text-white',
        login: 'bg-white/10 hover:bg-white/20 text-white border-white/20',
        chartTick: '#e2e8f0',
        chartGrid: '#1e293b',
      };

  return (
    <div className={`p-8 h-full min-h-screen relative ${pageTheme.page}`}>
      <header className="mb-10 text-center relative">
        <div className="absolute right-0 top-0">
          <Link to="/login" className={`flex items-center space-x-2 px-4 py-2 rounded-full border transition-all group ${pageTheme.login}`}>
            <span className="text-sm font-medium opacity-0 group-hover:opacity-100 transition-opacity">Login</span>
            <LogIn size={20} />
          </Link>
        </div>
        <h1 className={`text-3xl lg:text-4xl font-semibold mb-2 tracking-wide ${pageTheme.title}`} style={{ fontFamily: 'Georgia, serif' }}>AI Emotion & Engagement Dashboard</h1>
        <p className={`text-xl font-light mt-4 ${pageTheme.subtitle}`}>Welcome Teacher</p>
        <p className={`text-sm mt-2 ${pageTheme.accent}`}>{latestSessionLabel}</p>
      </header>

      {error ? (
        <div className="max-w-6xl mx-auto mb-6 bg-red-500/10 border border-red-500/30 rounded-2xl p-4 text-red-700 text-sm">
          {error}
        </div>
      ) : null}

      <div className="grid grid-cols-1 md:grid-cols-2 grid-rows-2 gap-4 max-w-6xl mx-auto h-[calc(100vh-160px)]">
        <div className={`rounded-[20px] p-4 flex flex-col items-center h-full w-full ${pageTheme.panel}`}>
          <h2 className={`text-lg font-medium w-full text-left ${pageTheme.labelStrong}`}>Class Engagement</h2>
          <div className="flex-1 flex w-full items-center justify-center transform scale-90">
            <CircularProgress percentage={engagementScore} label={sessionMeta ? classEngagementLabel : 'No data'} />
          </div>
        </div>

        <div className={`rounded-[20px] p-4 flex flex-col items-center h-full w-full ${pageTheme.panel}`}>
          <h2 className={`text-lg font-medium w-full text-left ${pageTheme.labelStrong}`}>Teacher Mood</h2>
          <div className="flex-1 flex w-full flex-col items-center justify-center">
            <div className="flex items-center space-x-4">
              <UserCheck size={80} className={isLight ? 'text-blue-500 stroke-1' : 'text-blue-300 stroke-1'} />
              <span className={`text-2xl font-medium tracking-wide ${pageTheme.labelStrong}`}>{teacherState ? teacherLabel : 'No data'}</span>
            </div>
          </div>
        </div>

        <div className={`rounded-[20px] p-4 flex flex-col items-center h-full w-full ${pageTheme.panel}`}>
          <h2 className={`text-lg font-medium mb-2 w-full text-left ${pageTheme.labelStrong}`}>Emotion Stats</h2>
          <div className="flex-1 w-full relative">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={emotionData} margin={{ top: 25, right: 10, left: 10, bottom: 5 }}>
                <XAxis
                  dataKey="name"
                  tick={{ fill: pageTheme.chartTick, fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                  dy={10}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(59, 130, 246, 0.1)' }}
                  contentStyle={{ backgroundColor: isLight ? '#ffffff' : '#0f172a', borderColor: isLight ? '#cbd5e1' : '#1e3a8a', color: isLight ? '#0f172a' : '#fff', borderRadius: '8px' }}
                  formatter={(value) => [`${value}`, 'Detections']}
                />
                <Bar dataKey="value" maxBarSize={35} radius={[4, 4, 0, 0]}>
                  {emotionData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={EMOTION_CONFIG[index]?.color || '#3b82f6'} opacity={0.85} />
                  ))}
                  <LabelList
                    dataKey="value"
                    position="top"
                    content={(props) => {
                      const { x, y, width, value } = props;
                      return (
                        <text x={x + width / 2} y={y - 10} fill="#fff" fontSize={12} textAnchor="middle">
                          {value}
                        </text>
                      );
                    }}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className={`rounded-[20px] p-4 flex flex-col items-center h-full w-full ${pageTheme.panel}`}>
          <h2 className={`text-lg font-medium mb-2 w-full text-left ${pageTheme.labelStrong}`}>Engagement Trend</h2>
          <div className="flex-1 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trendData} margin={{ top: 10, right: 10, left: 10, bottom: 5 }}>
                <defs>
                  <linearGradient id="colorValue" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.8} />
                    <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <XAxis dataKey="time" hide />
                <YAxis hide domain={[0, 100]} />
                <Tooltip
                  contentStyle={{ backgroundColor: isLight ? '#ffffff' : '#0f172a', borderColor: isLight ? '#cbd5e1' : '#1e3a8a', color: isLight ? '#0f172a' : '#fff', borderRadius: '8px' }}
                  itemStyle={{ color: '#60a5fa' }}
                  formatter={(value) => [`${value}%`, 'Engagement']}
                />
                <Area
                  type="monotone"
                  dataKey="value"
                  stroke="#3b82f6"
                  strokeWidth={3}
                  fillOpacity={1}
                  fill="url(#colorValue)"
                  activeDot={{ r: 6, fill: '#60a5fa' }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}
