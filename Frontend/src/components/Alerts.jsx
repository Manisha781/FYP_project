import React from 'react';
import { Lightbulb, BookOpen, Heart, Brain } from 'lucide-react';
import { apiFetchJson } from '../lib/apiClient';
import { useAppTheme } from '../lib/useAppTheme';

function sumValues(obj = {}) {
  return Object.values(obj).reduce((sum, value) => sum + (Number(value) || 0), 0);
}

function pickLatestSession(sessions = []) {
  return [...sessions].sort((a, b) => {
    const aTime = Number(a.created_at_ts) || 0;
    const bTime = Number(b.created_at_ts) || 0;
    if (bTime !== aTime) return bTime - aTime;
    return String(b.session || '').localeCompare(String(a.session || ''));
  })[0] || null;
}

function describeTeacherGuidance(state) {
  if (!state?.detected) {
    return {
      tone: 'No live teacher feed',
      detail: 'Turn on the teacher camera so the page can give posture and movement guidance.',
    };
  }

  const posture = String(state.posture || 'unknown').toLowerCase();
  const movement = String(state.movement || 'unknown').toLowerCase();
  const facing = String(state.facing || 'unknown').toLowerCase();

  if (posture === 'standing' && movement === 'gesturing') {
    return {
      tone: 'Excellent',
      detail: 'The teacher is standing and gesturing well. This is a strong teaching posture for keeping attention high.',
    };
  }

  if (movement === 'pacing') {
    return {
      tone: 'Good',
      detail: 'The teacher is moving around the room. Keep the pace balanced with short questions or quick pauses.',
    };
  }

  if (posture === 'sitting' && movement === 'stationary') {
    return {
      tone: 'Needs Energy',
      detail: 'The teacher looks seated and still. Try standing, using hand gestures, or walking a little to lift energy.',
    };
  }

  if (posture === 'standing') {
    return {
      tone: 'Active',
      detail: 'The teacher is standing. Add a few gestures or a quick question to make the class feel more interactive.',
    };
  }

  return {
    tone: 'Live',
    detail: `Teacher state detected as ${posture}${movement ? ` and ${movement}` : ''}${facing ? `, facing ${facing}` : ''}.`,
  };
}

function buildAlerts({ summary, timeline, teacherState }) {
  const distribution = summary?.emotion_distribution || {};
  const total = Math.max(1, sumValues(distribution));
  const engagement = Number(summary?.class_engagement || 0);
  const confusedRatio = (Number(distribution.confused) || 0) / total;
  const sadRatio = (Number(distribution.sad) || 0) / total;
  const neutralRatio = (Number(distribution.neutral) || 0) / total;
  const happyRatio = (Number(distribution.happy) || 0) / total;
  const teacherGuidance = describeTeacherGuidance(teacherState);

  const timelineValues = Array.isArray(timeline) ? timeline.map((row) => Number(row.engagement) || 0) : [];
  const firstWindow = timelineValues.slice(0, Math.max(1, Math.floor(timelineValues.length / 3)));
  const lastWindow = timelineValues.slice(Math.max(0, timelineValues.length - firstWindow.length));
  const firstAvg = firstWindow.length ? firstWindow.reduce((a, b) => a + b, 0) / firstWindow.length : engagement;
  const lastAvg = lastWindow.length ? lastWindow.reduce((a, b) => a + b, 0) / lastWindow.length : engagement;
  const trendDelta = lastAvg - firstAvg;

  const currentAlert =
    engagement >= 0.75
      ? {
          icon: Heart,
          title: 'Excellent Engagement',
          suggestion: `The latest session is performing very well at ${Math.round(engagement * 100)}% engagement. Keep the lesson moving and use this moment for deeper questions or advanced examples.`,
          accent: '#10b981',
          bgAccent: 'rgba(16, 185, 129, 0.08)',
          borderAccent: 'rgba(16, 185, 129, 0.2)',
        }
      : engagement >= 0.5
        ? {
            icon: Lightbulb,
            title: 'Moderate Engagement',
            suggestion: `The session is steady at ${Math.round(engagement * 100)}% engagement. Keep students active with short questions or quick discussions to avoid a drop in attention.`,
            accent: '#3b82f6',
            bgAccent: 'rgba(59, 130, 246, 0.08)',
            borderAccent: 'rgba(59, 130, 246, 0.2)',
          }
        : {
            icon: Brain,
            title: 'Engagement Dropping',
            suggestion: `The current session is at ${Math.round(engagement * 100)}% engagement. Consider pausing for a question, recap, or small activity to re-engage the class.`,
            accent: '#f59e0b',
            bgAccent: 'rgba(245, 158, 11, 0.08)',
            borderAccent: 'rgba(245, 158, 11, 0.2)',
          };

  const emotionAlert =
    confusedRatio >= 0.35
      ? {
          icon: BookOpen,
          title: 'Students Need Support',
          suggestion: `Confused detections are high (${Math.round(confusedRatio * 100)}%). Try breaking the topic into smaller steps, repeating the key idea, or using a quick example.`,
          accent: '#f59e0b',
          bgAccent: 'rgba(245, 158, 11, 0.08)',
          borderAccent: 'rgba(245, 158, 11, 0.2)',
        }
      : sadRatio >= 0.2
        ? {
            icon: BookOpen,
            title: 'Students May Need Support',
            suggestion: `Sad detections are noticeable (${Math.round(sadRatio * 100)}%). A short break, a lighter question, or a collaborative activity may help the class reset.`,
            accent: '#f59e0b',
            bgAccent: 'rgba(245, 158, 11, 0.08)',
            borderAccent: 'rgba(245, 158, 11, 0.2)',
          }
        : {
            icon: Heart,
            title: 'Positive Classroom Mood',
            suggestion: `Happy and neutral reactions are strong (${Math.round((happyRatio + neutralRatio) * 100)}%). The class appears steady, so you can continue with the current teaching flow.`,
            accent: '#10b981',
            bgAccent: 'rgba(16, 185, 129, 0.08)',
            borderAccent: 'rgba(16, 185, 129, 0.2)',
          };

  const teacherAlert =
    engagement >= 0.75
      ? {
          icon: Heart,
          title: 'Teacher Suggestion',
          suggestion: 'Excellent class energy. Keep the lesson moving, ask one deeper question, and use this momentum for a more interactive discussion.',
          accent: '#10b981',
          bgAccent: 'rgba(16, 185, 129, 0.08)',
          borderAccent: 'rgba(16, 185, 129, 0.2)',
        }
      : engagement >= 0.5
        ? {
            icon: Lightbulb,
            title: 'Teacher Suggestion',
            suggestion: 'The class is fairly steady. Add a short question, quick example, or mini activity to raise engagement a little more.',
            accent: '#3b82f6',
            bgAccent: 'rgba(59, 130, 246, 0.08)',
            borderAccent: 'rgba(59, 130, 246, 0.2)',
          }
        : {
            icon: Brain,
            title: 'Teacher Suggestion',
            suggestion: 'Student engagement is low right now. Pause, recap the last point, ask an easy question, or use a quick interactive task to bring attention back.',
            accent: '#f59e0b',
            bgAccent: 'rgba(245, 158, 11, 0.08)',
            borderAccent: 'rgba(245, 158, 11, 0.2)',
          };

  const trendAlert =
    trendDelta < -0.08
      ? {
          icon: Brain,
          title: 'Review Recommended',
          suggestion: `Engagement dropped by about ${Math.round(Math.abs(trendDelta) * 100)} points across the session. Revisit the last concept, use visuals, or ask a quick recap question.`,
          accent: '#a855f7',
          bgAccent: 'rgba(168, 85, 247, 0.08)',
          borderAccent: 'rgba(168, 85, 247, 0.2)',
        }
      : trendDelta > 0.08
        ? {
            icon: Heart,
            title: 'Momentum Improving',
            suggestion: `Engagement improved by about ${Math.round(trendDelta * 100)} points over time. The class is warming up, so this is a good time for richer discussion.`,
            accent: '#10b981',
          bgAccent: 'rgba(16, 185, 129, 0.08)',
          borderAccent: 'rgba(16, 185, 129, 0.2)',
        }
        : {
            icon: Brain,
            title: 'Review Recommended',
            suggestion: 'The session is steady, but you can still improve engagement by revisiting the last concept, asking a quick recap question, or using a short interactive task.',
            accent: '#a855f7',
            bgAccent: 'rgba(168, 85, 247, 0.08)',
            borderAccent: 'rgba(168, 85, 247, 0.2)',
          };

  return [currentAlert, emotionAlert, teacherAlert, trendAlert];
}

export default function Alerts() {
  const { isLight } = useAppTheme();
  const [alerts, setAlerts] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');
  const [sessionLabel, setSessionLabel] = React.useState('Latest session');
  const [snapshot, setSnapshot] = React.useState({
    engagement: 0,
    confusedPct: 0,
  });

  React.useEffect(() => {
    let cancelled = false;

    async function loadAlerts() {
      setLoading(true);
      setError('');

      try {
        const sessionsData = await apiFetchJson('/report_sessions');
        const sessions = Array.isArray(sessionsData.sessions) ? sessionsData.sessions : [];
        const latestSession = pickLatestSession(sessions);

        if (!latestSession?.session) {
          if (cancelled) return;
          setAlerts([]);
          setSessionLabel('No session data available');
          setSnapshot({
            engagement: 0,
            confusedPct: 0,
          });
          return;
        }

        const [summary, timelineData, teacherState] = await Promise.all([
          apiFetchJson(`/class_summary?session=${encodeURIComponent(latestSession.session)}`).catch(() => ({
            class_engagement: 0,
            emotion_distribution: {},
          })),
          apiFetchJson(`/timeline?session=${encodeURIComponent(latestSession.session)}`).catch(() => ({ timeline: [] })),
          apiFetchJson('/teacher/state').catch(() => null),
        ]);

        if (cancelled) return;

        const derivedAlerts = buildAlerts({
          summary,
          timeline: Array.isArray(timelineData.timeline) ? timelineData.timeline : [],
          teacherState,
        });

        const distribution = summary?.emotion_distribution || {};
        const total = Math.max(1, sumValues(distribution));
        setAlerts(derivedAlerts);
        setSnapshot({
          engagement: Math.round((Number(summary?.class_engagement || 0)) * 100),
          confusedPct: Math.round(((Number(distribution.confused) || 0) / total) * 100),
        });
        setSessionLabel(
          `${latestSession.class_name || 'Unknown'} | ${latestSession.room || 'Room N/A'} | ${latestSession.section || 'Section N/A'}`,
        );
      } catch (err) {
        if (cancelled) return;
        setError(err.message || 'Failed to load alerts');
        if (err.status === 401) {
          localStorage.removeItem('authToken');
          window.location.href = '/login';
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadAlerts();
    const timer = window.setInterval(loadAlerts, 5000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  return (
    <div className={`p-8 h-full min-h-screen ${isLight ? 'bg-slate-100 text-slate-900' : 'bg-[#0a1024] text-white'}`}>
      <header className="mb-8">
        <h1 className={`text-3xl font-semibold tracking-wide ${isLight ? 'text-slate-900' : 'text-white'}`}>Alerts</h1>
        <p className={`text-sm mt-1 ${isLight ? 'text-slate-600' : 'text-blue-400'}`}>Real-time AI-powered teaching suggestions</p>
        <p className={`text-xs mt-2 ${isLight ? 'text-slate-500' : 'text-blue-300/70'}`}>{sessionLabel}</p>
      </header>

      {error ? (
        <div className={`max-w-5xl mx-auto mb-4 rounded-2xl p-4 text-sm ${isLight ? 'bg-red-50 border border-red-200 text-red-700' : 'bg-red-500/10 border border-red-500/30 text-red-200'}`}>
          {error}
        </div>
      ) : null}

      <div className="max-w-5xl mx-auto space-y-4">
        {loading && alerts.length === 0 ? (
          <div className={`rounded-[20px] p-6 ${isLight ? 'bg-white border border-slate-200 text-slate-600' : 'bg-[#0e183f] border border-blue-800/50 text-blue-200'}`}>
            Loading live alerts...
          </div>
        ) : null}

        {alerts.map((item, index) => {
          const Icon = item.icon;
          const cardStyle = isLight
            ? {
                backgroundColor: '#ffffff',
                border: '1px solid #dbeafe',
                boxShadow: '0 12px 40px rgba(15,23,42,0.06)',
              }
            : {
                backgroundColor: item.bgAccent,
                border: `1px solid ${item.borderAccent}`,
              };
          return (
            <div
              key={index}
              className={`rounded-[20px] p-6 transition-all hover:scale-[1.01] hover:shadow-lg ${index === 0 ? (isLight ? 'ring-1 ring-blue-200/70' : 'ring-1 ring-white/10') : ''}`}
              style={cardStyle}
            >
              <div className="flex items-start gap-5">
                <div
                  className="w-12 h-12 rounded-xl flex items-center justify-center shrink-0 mt-0.5"
                  style={{ backgroundColor: isLight ? `${item.borderAccent}` : item.borderAccent }}
                >
                  <Icon size={22} style={{ color: item.accent }} />
                </div>

                <div className="flex-1">
                  <h3
                    className="text-lg font-semibold mb-2"
                    style={{ color: item.accent }}
                  >
                    {item.title}
                  </h3>
                  <p className={`text-sm leading-relaxed ${isLight ? 'text-slate-700' : 'text-blue-100/70'}`}>
                    {item.suggestion}
                  </p>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
