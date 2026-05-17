import React from 'react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer
} from 'recharts';
import { apiFetchJson } from '../lib/apiClient';
import { useAppTheme } from '../lib/useAppTheme';

function formatPercent(value) {
  return `${Math.round((Number(value) || 0) * 100)}%`;
}

function attentionLabel(engagement) {
  if (engagement >= 0.75) return 'High';
  if (engagement >= 0.5) return 'Moderate';
  return 'Low';
}

function formatTimelineLabel(timestamp) {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return String(timestamp || '').slice(11, 19);
  }
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export default function Analytics() {
  const { isLight } = useAppTheme();
  const [engagement, setEngagement] = React.useState(0);
  const [timeline, setTimeline] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');

  React.useEffect(() => {
    let cancelled = false;

    async function loadLatestSessionAnalytics() {
      setLoading(true);
      setError('');

      try {
        const sessionsData = await apiFetchJson('/sessions');
        const sessions = Array.isArray(sessionsData.sessions) ? sessionsData.sessions : [];

        if (sessions.length === 0) {
          if (!cancelled) {
            setEngagement(0);
            setTimeline([]);
          }
          return;
        }

        const summaries = await Promise.all(
          sessions.map(async (session) => {
            try {
              const summary = await apiFetchJson(`/class_summary?session=${encodeURIComponent(session)}`);
              return { session, summary };
            } catch {
              return { session, summary: null };
            }
          }),
        );

        const latestNonEmpty =
          summaries.find((entry) => Number(entry.summary?.total_records || 0) > 0) ||
          summaries[summaries.length - 1];

        if (!latestNonEmpty?.session) {
          if (!cancelled) {
            setEngagement(0);
            setTimeline([]);
          }
          return;
        }

        const summary = latestNonEmpty.summary || {
          class_engagement: 0,
          total_records: 0,
        };
        const timelineData = await apiFetchJson(
          `/timeline?session=${encodeURIComponent(latestNonEmpty.session)}`,
        );

        if (cancelled) return;

        setEngagement(Number(summary.class_engagement || 0));
        setTimeline(
          (Array.isArray(timelineData.timeline) ? timelineData.timeline : []).map((row) => ({
            name: formatTimelineLabel(row.timestamp),
            value: Math.round((Number(row.engagement) || 0) * 100),
          })),
        );
      } catch (err) {
        if (cancelled) return;
        setError(err.message || 'Failed to load analytics data');
        if (err.status === 401) {
          localStorage.removeItem('authToken');
          window.location.href = '/login';
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    loadLatestSessionAnalytics();

    return () => {
      cancelled = true;
    };
  }, []);

  const chartData = React.useMemo(() => {
    if (timeline.length === 0) {
      return [{ name: 'No data', value: 0 }];
    }

    if (timeline.length <= 10) {
      return timeline;
    }

    const bucketSize = Math.ceil(timeline.length / 10);
    const buckets = [];

    for (let i = 0; i < timeline.length; i += bucketSize) {
      const slice = timeline.slice(i, i + bucketSize);
      const average = Math.round(
        slice.reduce((sum, item) => sum + (Number(item.value) || 0), 0) / Math.max(1, slice.length),
      );
      buckets.push({
        name: slice[0]?.name || '',
        value: average,
      });
    }

    return buckets;
  }, [timeline]);

  return (
    <div className={`p-8 h-full min-h-screen ${isLight ? 'bg-slate-100 text-slate-900' : 'bg-[#0a1024] text-white'}`}>
      <header className="mb-8">
        <h1 className={`text-3xl font-semibold tracking-wide ${isLight ? 'text-slate-900' : 'text-white'}`}>Analytics</h1>
        <p className={`text-sm mt-1 ${isLight ? 'text-slate-600' : 'text-blue-400'}`}>Overview of engagement metrics</p>
      </header>

      <div className="max-w-7xl mx-auto space-y-6">
        {error ? (
          <div className={`rounded-2xl p-4 text-sm ${isLight ? 'bg-red-50 border border-red-200 text-red-700' : 'bg-red-500/10 border border-red-500/30 text-red-200'}`}>
            {error}
          </div>
        ) : null}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className={`rounded-[24px] p-8 flex flex-col justify-center min-h-[160px] ${isLight ? 'bg-white border border-slate-200 shadow-[0_12px_40px_rgba(15,23,42,0.08)]' : 'bg-[#0e183f] border border-blue-800/50 shadow-2xl'}`}>
            <span className={`text-sm uppercase tracking-widest font-medium mb-1 ${isLight ? 'text-slate-600' : 'text-blue-400'}`}>Engagement</span>
            <span className={`text-5xl font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
              {loading ? '--' : formatPercent(engagement)}
            </span>
          </div>

          <div className={`rounded-[24px] p-8 flex flex-col justify-center min-h-[160px] ${isLight ? 'bg-white border border-slate-200 shadow-[0_12px_40px_rgba(15,23,42,0.08)]' : 'bg-[#0e183f] border border-blue-800/50 shadow-2xl'}`}>
            <span className={`text-sm uppercase tracking-widest font-medium mb-1 ${isLight ? 'text-slate-600' : 'text-blue-400'}`}>Attention Level</span>
            <span className={`text-5xl font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
              {loading ? '--' : attentionLabel(engagement)}
            </span>
          </div>
        </div>

        <div className={`rounded-[24px] p-8 ${isLight ? 'bg-white border border-slate-200 shadow-[0_12px_40px_rgba(15,23,42,0.08)]' : 'bg-[#0e183f] border border-blue-800/50 shadow-2xl'}`}>
          <h2 className={`text-lg font-medium mb-8 uppercase tracking-widest ${isLight ? 'text-slate-900' : 'text-blue-200'}`}>Engagement Over Time</h2>
          <div className="h-[350px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 5, right: 30, left: 20, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={isLight ? '#e2e8f0' : '#1e293b'} vertical={false} />
                <XAxis 
                  dataKey="name" 
                  axisLine={false} 
                  tickLine={false} 
                  tick={{ fill: isLight ? '#64748b' : '#64748b', fontSize: 12 }}
                  dy={10}
                />
                <YAxis 
                  axisLine={false} 
                  tickLine={false} 
                  tick={{ fill: isLight ? '#64748b' : '#64748b', fontSize: 12 }}
                  domain={[0, 100]}
                  ticks={[0, 20, 40, 60, 80, 100]}
                />
                <Tooltip 
                  contentStyle={{ backgroundColor: isLight ? '#ffffff' : '#0f172a', borderColor: isLight ? '#cbd5e1' : '#1e3a8a', color: isLight ? '#0f172a' : '#fff', borderRadius: '12px' }}
                  itemStyle={{ color: '#3b82f6' }}
                  formatter={(value) => [`${value}%`, 'Engagement']}
                  labelFormatter={(label) => `Time: ${label}`}
                  cursor={false}
                />
                <Bar
                  dataKey="value"
                  fill="#3b82f6"
                  radius={[8, 8, 0, 0]}
                  barSize={24}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-4 px-4 text-xs text-blue-400/70 leading-relaxed">
            Each bar shows the average class engagement for a short time slice of the selected session.
          </div>
          <div className="flex justify-between mt-2 text-[10px] text-blue-500/60 font-medium px-4">
            <span>Time</span>
            <span>Engagement (%)</span>
          </div>
        </div>
      </div>
    </div>
  );
}
