import React from 'react';
import { Camera, Maximize2, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { useAppTheme } from '../lib/useAppTheme';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000';
const WS_URL =
  import.meta.env.VITE_WS_BASE_URL ||
  (() => {
    const url = new URL('/ws/live', API_BASE_URL);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    return url.toString();
  })();
const SESSION_STATE_KEY = 'classpulse_session_status';

function readStoredSessionStatus() {
  if (typeof window === 'undefined') return 'Offline';
  return window.sessionStorage.getItem(SESSION_STATE_KEY) || 'Offline';
}

function writeStoredSessionStatus(status) {
  if (typeof window === 'undefined') return;
  window.sessionStorage.setItem(SESSION_STATE_KEY, status || 'Offline');
}

const EMPTY_FRAME = 'data:image/svg+xml;utf8,' + encodeURIComponent(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 540">
    <rect width="960" height="540" rx="24" fill="#0f172a"/>
    <rect x="24" y="24" width="912" height="492" rx="20" fill="#15264f" stroke="#1e3a8a" stroke-width="2"/>
    <circle cx="480" cy="250" r="80" fill="none" stroke="rgba(96,165,250,0.35)" stroke-width="4"/>
    <text x="480" y="360" fill="rgba(191,219,254,0.8)" font-size="24" text-anchor="middle" font-family="Arial, sans-serif">
      Waiting for live backend stream...
    </text>
  </svg>
`);

function emotionLabel(emotion) {
  const key = String(emotion || 'unknown').toLowerCase();
  if (key === 'happy') return 'Happy';
  if (key === 'neutral') return 'Neutral';
  if (key === 'sad') return 'Sad';
  if (key === 'confused') return 'Confused';
  if (key === 'angry') return 'Angry';
  if (key === 'fear') return 'Fear';
  if (key === 'disgust') return 'Disgust';
  if (key === 'surprise') return 'Surprise';
  return 'Unknown';
}

function engagementScore(emotion) {
  const key = String(emotion || 'unknown').toLowerCase();
  if (key === 'happy') return 1.0;
  if (key === 'neutral') return 0.6;
  if (key === 'confused') return 0.4;
  if (key === 'sad') return 0.2;
  if (key === 'angry' || key === 'fear' || key === 'disgust') return 0.1;
  if (key === 'surprise') return 0.5;
  return 0.5;
}

function formatPercent(value) {
  return `${Math.round(value * 100)}%`;
}

export default function LiveDetection() {
  const { isLight } = useAppTheme();
  const [connectionState, setConnectionState] = React.useState('connecting');
  const [sessionState, setSessionState] = React.useState(() => readStoredSessionStatus());
  const [teacherFrame, setTeacherFrame] = React.useState(EMPTY_FRAME);
  const [studentFrame, setStudentFrame] = React.useState(EMPTY_FRAME);
  const [teacherState, setTeacherState] = React.useState(null);
  const [students, setStudents] = React.useState({});
  const [retryKey, setRetryKey] = React.useState(0);

  React.useEffect(() => {
    let ws;
    let reconnectTimer;
    let isUnmounted = false;

    const connect = () => {
      setConnectionState('connecting');
      ws = new WebSocket(WS_URL);

      ws.onopen = () => {
        setConnectionState('connected');
      };

      ws.onmessage = (event) => {
        let payload;
        try {
          payload = JSON.parse(event.data);
        } catch {
          return;
        }

        if (payload.type === 'frame') {
          if (payload.camera === 'teacher') {
            setTeacherFrame(payload.jpeg || EMPTY_FRAME);
          } else {
            setStudentFrame(payload.jpeg || EMPTY_FRAME);
          }
          return;
        }

        if (payload.type === 'session_state') {
          const nextStatus = payload.status || 'Offline';
          setSessionState(nextStatus);
          writeStoredSessionStatus(nextStatus);
          if (nextStatus === 'Ended') {
            setTeacherFrame(EMPTY_FRAME);
            setStudentFrame(EMPTY_FRAME);
            setTeacherState(null);
            setStudents({});
          }
          return;
        }

        if (payload.type === 'teacher') {
          setTeacherState(payload);
          return;
        }

        if (payload.type === 'student') {
          const label = emotionLabel(payload.emotion);
          setStudents((current) => ({
            ...current,
            [payload.face_id]: {
              ...payload,
              label,
              score: engagementScore(payload.emotion),
            },
          }));
        }
      };

      ws.onerror = () => {
        setConnectionState('error');
      };

      ws.onclose = () => {
        if (isUnmounted) return;
        setConnectionState('closed');
        reconnectTimer = window.setTimeout(() => {
          setRetryKey((v) => v + 1);
        }, 2000);
      };
    };

    connect();

    return () => {
      isUnmounted = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (ws && ws.readyState <= 1) ws.close();
    };
  }, [retryKey]);

  const studentList = Object.values(students).sort((a, b) => (b.frame || 0) - (a.frame || 0));
  const latestThree = studentList.slice(0, 3);
  const engagement =
    studentList.length > 0
      ? studentList.reduce((sum, item) => sum + (item.score || 0), 0) / studentList.length
      : 0.8;

  const happyCount = studentList.filter((item) => item.label === 'Happy').length;
  const neutralCount = studentList.filter((item) => item.label === 'Neutral').length;
  const sadCount = studentList.filter((item) => item.label === 'Sad').length;

  const teacherSummary = teacherState
    ? [teacherState.posture, teacherState.movement, teacherState.gesture, teacherState.facing]
        .filter(Boolean)
        .join(' • ')
    : 'Waiting for teacher updates';
  const cameraReady = teacherFrame !== EMPTY_FRAME || studentFrame !== EMPTY_FRAME;
  const pageTheme = isLight
    ? {
        page: 'bg-slate-100 text-slate-900',
        panel: 'bg-white border-slate-200 shadow-[0_12px_40px_rgba(15,23,42,0.08)]',
        panelSoft: 'bg-slate-50 border-slate-200',
        title: 'text-slate-900',
        subtitle: 'text-slate-600',
        muted: 'text-slate-600',
        strong: 'text-slate-900',
        chip: 'bg-slate-200 text-slate-700 border-slate-300',
        overlay: 'bg-white/85 text-slate-800 border-slate-200',
        border: 'border-slate-200',
        badgeNeutral: 'bg-slate-200 text-slate-700 border-slate-300',
      }
    : {
        page: 'bg-[#0a1024] text-white',
        panel: 'bg-[#0e183f] border-blue-800/50 shadow-2xl',
        panelSoft: 'bg-blue-950/20 border-blue-800/40',
        title: 'text-white',
        subtitle: 'text-blue-400',
        muted: 'text-blue-200',
        strong: 'text-white',
        chip: 'bg-blue-500/10 text-blue-200 border-blue-500/30',
        overlay: 'bg-black/45 text-blue-100 border-white/10',
        border: 'border-blue-800/40',
        badgeNeutral: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
      };

  return (
    <div className={`p-8 h-full min-h-screen ${pageTheme.page}`}>
      <header className="mb-6 flex justify-between items-center">
        <div>
          <div className="flex items-center gap-3 mb-2">
            <span
              className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold border ${
                connectionState === 'connected'
                  ? isLight ? 'bg-emerald-500/10 text-emerald-700 border-emerald-500/30' : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  : connectionState === 'error'
                    ? isLight ? 'bg-red-500/10 text-red-700 border-red-500/30' : 'bg-red-500/15 text-red-300 border-red-500/30'
                    : isLight ? 'bg-amber-500/10 text-amber-700 border-amber-500/30' : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
              }`}
            >
              {connectionState === 'connected' ? <Wifi size={14} /> : <WifiOff size={14} />}
              {connectionState.toUpperCase()}
            </span>
          </div>
          <h1 className={`text-3xl font-semibold tracking-wide ${pageTheme.title}`}>Live Detection</h1>
          <p className={`text-sm mt-1 ${pageTheme.subtitle}`}>Real-time classroom monitoring active</p>
          <div className={`mt-3 inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs ${isLight ? 'border-slate-300 bg-slate-200 text-slate-700' : 'border-blue-500/30 bg-blue-500/10 text-blue-200'}`}>
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                sessionState === 'Live'
                  ? 'bg-emerald-400'
                  : sessionState === 'Paused'
                    ? 'bg-amber-400'
                    : isLight ? 'bg-slate-400' : 'bg-slate-400'
              }`}
            />
            {sessionState === 'Live'
              ? 'Class session active'
              : sessionState === 'Paused'
                ? 'Class session paused'
                : 'Waiting for class start'}
          </div>
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            <span className={`px-3 py-1 rounded-full border ${isLight ? 'border-slate-300 bg-slate-200 text-slate-700' : 'border-blue-500/30 bg-blue-500/10 text-blue-200'}`}>
              Teacher Camera 0
            </span>
            <span className={`px-3 py-1 rounded-full border ${isLight ? 'border-slate-300 bg-slate-200 text-slate-700' : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'}`}>
              Student Camera 1
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setRetryKey((v) => v + 1)}
          className="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-xl text-sm font-medium transition-all"
        >
          <RefreshCw size={16} />
          Reconnect
        </button>
      </header>

      <div className="max-w-7xl mx-auto space-y-6">
        <div className={`rounded-2xl px-5 py-4 ${isLight ? 'border border-slate-200 bg-white text-slate-700' : 'border border-blue-800/40 bg-blue-950/20 text-blue-100'}`}>
          {sessionState === 'Live'
            ? cameraReady
              ? 'Camera feed is live. End Session on the Class page will stop it.'
              : 'Session started. Camera is warming up and frames will appear shortly.'
            : sessionState === 'Paused'
              ? 'The class is paused. Camera stays on, but detections are frozen until Resume is pressed.'
            : 'No active class session. Click Start on the Class page to turn the camera on.'}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className={`rounded-[24px] p-6 overflow-hidden relative ${pageTheme.panel}`}>
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className={`text-lg font-medium ${isLight ? 'text-slate-900' : 'text-blue-200'}`}>Teacher Live Detection</h2>
              <span className={`px-3 py-1 rounded-full border text-xs ${isLight ? 'border-slate-300 bg-slate-200 text-slate-700' : 'border-blue-500/30 bg-blue-500/10 text-blue-200'}`}>
                Camera 0
              </span>
            </div>
            <div className={`relative aspect-video rounded-xl overflow-hidden border ${isLight ? 'bg-slate-100 border-slate-200' : 'bg-blue-900/20 border-blue-800/30'}`}>
              <img src={teacherFrame} alt="Teacher live feed" className="w-full h-full object-cover" />
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div className="w-48 h-48 border-2 border-blue-400 rounded-lg opacity-70" />
              </div>
              <div className={`absolute top-4 left-4 px-3 py-1.5 rounded-full text-xs border ${pageTheme.overlay}`}>
                {teacherSummary}
              </div>
              <div className={`absolute top-4 right-4 p-2 rounded-lg ${isLight ? 'bg-white/80' : 'bg-black/40'}`}>
                <Maximize2 size={16} className="text-white opacity-70" />
              </div>
              <div className={`absolute bottom-4 left-4 right-4 backdrop-blur-md rounded-2xl p-3 border ${isLight ? 'bg-white/85 border-slate-200' : 'bg-black/50 border-white/10'}`}>
                <p className={`text-xs uppercase tracking-[0.18em] ${isLight ? 'text-slate-500' : 'text-blue-200/70'}`}>Teacher State</p>
                <p className={`text-sm mt-1 ${isLight ? 'text-slate-900' : 'text-white'}`}>{teacherSummary}</p>
              </div>
            </div>
          </div>

          <div className={`rounded-[24px] p-6 overflow-hidden relative ${pageTheme.panel}`}>
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className={`text-lg font-medium ${isLight ? 'text-slate-900' : 'text-blue-200'}`}>Students Emotion Detection</h2>
              <span className={`px-3 py-1 rounded-full border text-xs ${isLight ? 'border-slate-300 bg-slate-200 text-slate-700' : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'}`}>
                Camera 1
              </span>
            </div>
            <div className={`relative aspect-video rounded-xl overflow-hidden border ${isLight ? 'bg-slate-100 border-slate-200' : 'bg-blue-900/20 border-blue-800/30'}`}>
              <img src={studentFrame} alt="Student live feed" className="w-full h-full object-cover" />

              {latestThree.length > 0 ? (
                latestThree.map((student, index) => (
                  <div
                    key={student.face_id}
                    className="absolute w-20 h-20 border-2 rounded"
                    style={{
                      left: `${8 + index * 30}%`,
                      top: '30%',
                      borderColor:
                        student.label === 'Happy'
                          ? 'rgba(250,204,21,0.75)'
                          : student.label === 'Neutral'
                            ? 'rgba(96,165,250,0.75)'
                            : student.label === 'Sad'
                              ? 'rgba(168,85,247,0.75)'
                              : 'rgba(255,255,255,0.75)',
                    }}
                  >
                    <div
                      className={`absolute -top-6 left-0 text-[10px] px-2 py-0.5 rounded font-medium ${
                        student.label === 'Happy'
                          ? 'bg-yellow-400/80 text-black'
                          : student.label === 'Neutral'
                            ? 'bg-blue-400/80 text-white'
                            : student.label === 'Sad'
                              ? 'bg-purple-400/80 text-white'
                              : 'bg-white/80 text-black'
                      }`}
                    >
                      ID {student.face_id} {student.label}
                    </div>
                  </div>
                ))
              ) : (
                <>
                  <div className="absolute top-[30%] left-[5%] w-20 h-20 border-2 border-yellow-400/70 rounded">
                    <div className="absolute -top-6 left-0 text-[10px] bg-yellow-400/70 text-black px-2 py-0.5 rounded font-medium">
                      Happy
                    </div>
                  </div>
                  <div className="absolute top-[30%] left-[38%] w-20 h-20 border-2 border-blue-400/70 rounded">
                    <div className="absolute -top-6 left-0 text-[10px] bg-blue-400/70 text-white px-2 py-0.5 rounded font-medium">
                      Neutral
                    </div>
                  </div>
                  <div className="absolute top-[30%] left-[71%] w-20 h-20 border-2 border-purple-400/70 rounded">
                    <div className="absolute -top-6 left-0 text-[10px] bg-purple-400/70 text-white px-2 py-0.5 rounded font-medium">
                      Sad
                    </div>
                  </div>
                </>
              )}

              <div className={`absolute top-4 right-4 p-2 rounded-lg ${isLight ? 'bg-white/80' : 'bg-black/40'}`}>
                <Camera size={16} className="text-white opacity-70" />
              </div>
            </div>
          </div>
        </div>

        <div className={`rounded-[24px] p-8 ${pageTheme.panel}`}>
          <div className="flex flex-col md:flex-row items-center justify-between space-y-6 md:space-y-0 md:space-x-12">
            <div className="w-full md:w-1/3 space-y-2">
              <div className="flex justify-between items-end mb-1">
                <span className="text-lg font-medium text-blue-200 uppercase tracking-widest">
                  Engagement
                </span>
                <span className="text-2xl font-bold text-blue-400">{formatPercent(engagement)}</span>
              </div>
              <div className={`w-full h-4 rounded-full overflow-hidden border ${isLight ? 'bg-slate-200 border-slate-300' : 'bg-blue-900/40 border-blue-800/30'}`}>
                <div
                  className="bg-gradient-to-r from-blue-600 to-blue-400 h-full rounded-full"
                  style={{ width: `${Math.round(engagement * 100)}%` }}
                />
              </div>
            </div>

            <div className="flex-1 grid grid-cols-3 gap-4 w-full">
              <div className={`text-center p-4 rounded-2xl border ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-blue-900/20 border-blue-800/20'}`}>
                <div className={`text-xs font-medium mb-1 ${isLight ? 'text-slate-500' : 'text-blue-400'}`}>Happy</div>
                <div className={`text-2xl font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>{formatPercent(happyCount / Math.max(studentList.length, 1))}</div>
              </div>
              <div className={`text-center p-4 rounded-2xl border ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-blue-900/20 border-blue-800/20'}`}>
                <div className={`text-xs font-medium mb-1 ${isLight ? 'text-slate-500' : 'text-blue-400'}`}>Neutral</div>
                <div className={`text-2xl font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>{formatPercent(neutralCount / Math.max(studentList.length, 1))}</div>
              </div>
              <div className={`text-center p-4 rounded-2xl border ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-blue-900/20 border-blue-800/20'}`}>
                <div className={`text-xs font-medium mb-1 ${isLight ? 'text-slate-500' : 'text-blue-400'}`}>Sad</div>
                <div className={`text-2xl font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>{formatPercent(sadCount / Math.max(studentList.length, 1))}</div>
              </div>
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}
