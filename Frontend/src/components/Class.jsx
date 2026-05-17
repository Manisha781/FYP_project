import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Pause, Square, Wifi, WifiOff, RefreshCw } from 'lucide-react';
import CircularProgress from './CircularProgress';
import { apiFetchJson } from '../lib/apiClient';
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

function statusLabel(status) {
  if (status === 'Live') return 'Live monitoring';
  if (status === 'Paused') return 'Detection paused';
  return 'Monitoring offline';
}

export default function Class() {
  const { isLight } = useAppTheme();
  const [classOptions, setClassOptions] = useState(['BSCS-B1', 'BSCS-B2', 'BSSE-A1', 'BSIT-C1']);
  const [roomOptions, setRoomOptions] = useState(['Lab 1', 'Lab 2', 'Lab 3', 'Lab 4', 'Room 101']);
  const [sectionMap, setSectionMap] = useState({
    'BSCS-B1': ['Section A', 'Section B'],
    'BSCS-B2': ['Section A', 'Section B'],
    'BSSE-A1': ['Section A', 'Section B'],
    'BSIT-C1': ['Section A', 'Section B'],
  });
  const [selectedClass, setSelectedClass] = useState('BSCS-B1');
  const [selectedSection, setSelectedSection] = useState('Section A');
  const [selectedRoom, setSelectedRoom] = useState('Lab 4');
  const [sessionStatus, setSessionStatus] = useState(() => readStoredSessionStatus());
  const [connectionState, setConnectionState] = useState('connecting');
  const [students, setStudents] = useState({});
  const [retryKey, setRetryKey] = useState(0);
  const sessionStatusRef = useRef(sessionStatus);

  useEffect(() => {
    let cancelled = false;

    async function loadConfig() {
      try {
        const data = await apiFetchJson('/class_config');
        if (cancelled) return;

        const classes = Array.isArray(data.classes) && data.classes.length > 0 ? data.classes : ['BSCS-B1', 'BSCS-B2', 'BSSE-A1', 'BSIT-C1'];
        const rooms = Array.isArray(data.rooms) && data.rooms.length > 0 ? data.rooms : ['Lab 1', 'Lab 2', 'Lab 3', 'Lab 4', 'Room 101'];
        const sections = data.sections && typeof data.sections === 'object'
          ? data.sections
          : {
              'BSCS-B1': ['Section A', 'Section B'],
              'BSCS-B2': ['Section A', 'Section B'],
              'BSSE-A1': ['Section A', 'Section B'],
              'BSIT-C1': ['Section A', 'Section B'],
            };

        const firstClass = classes[0] || 'BSCS-B1';
        const activeSectionList = Array.isArray(sections[firstClass]) && sections[firstClass].length > 0
          ? sections[firstClass]
          : ['Section A'];

        setClassOptions(classes);
        setRoomOptions(rooms);
        setSectionMap(sections);
        setSelectedClass((prev) => (classes.includes(prev) ? prev : firstClass));
        setSelectedRoom((prev) => (rooms.includes(prev) ? prev : (rooms[0] || 'Lab 1')));
        setSelectedSection((prev) => (activeSectionList.includes(prev) ? prev : activeSectionList[0]));
      } catch {
        // Keep built-in fallbacks if backend config is unavailable.
      }
    }

    loadConfig();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    sessionStatusRef.current = sessionStatus;
  }, [sessionStatus]);

  useEffect(() => {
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

        const currentStatus = sessionStatusRef.current;

        if (payload.type === 'teacher') {
          if (currentStatus !== 'Live') return;
          return;
        }

        if (payload.type === 'session_state') {
          const nextStatus = payload.status || 'Offline';
          setSessionStatus(nextStatus);
          writeStoredSessionStatus(nextStatus);
          if (nextStatus === 'Ended') {
            setStudents({});
          }
          return;
        }

        if (payload.type === 'student') {
          if (currentStatus !== 'Live') return;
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

  const studentList = useMemo(
    () => Object.values(students).sort((a, b) => (b.frame || 0) - (a.frame || 0)),
    [students],
  );

  const engagement =
    studentList.length > 0
      ? studentList.reduce((sum, item) => sum + (item.score || 0), 0) / studentList.length
      : 0;

  const total = studentList.length || 0;
  const happyCount = studentList.filter((item) => item.label === 'Happy').length;
  const neutralCount = studentList.filter((item) => item.label === 'Neutral').length;
  const sadCount = studentList.filter((item) => item.label === 'Sad').length;

  const engagementLabel =
    engagement >= 0.75 ? 'Good' : engagement >= 0.5 ? 'Moderate' : engagement > 0 ? 'Low' : 'No data';

  const pageTheme = isLight
    ? {
        page: 'bg-slate-100 text-slate-900',
        panel: 'bg-white border-slate-200 shadow-[0_12px_40px_rgba(15,23,42,0.08)]',
        panelSoft: 'bg-slate-50 border-slate-200',
        title: 'text-slate-900',
        subtitle: 'text-slate-600',
        muted: 'text-slate-600',
        strong: 'text-slate-900',
        select: 'bg-slate-50 text-slate-900 border-slate-200',
        chip: 'bg-slate-200 text-slate-700 border-slate-300',
        buttonPrimary: 'bg-blue-600 hover:bg-blue-500 text-white',
        buttonSecondary: 'bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/30 text-amber-700',
        buttonDanger: 'bg-red-500/15 hover:bg-red-500/25 border border-red-400/30 text-red-700',
        statBox: 'bg-slate-50 border-slate-200',
      }
    : {
        page: 'bg-[#0a1024] text-white',
        panel: 'bg-[#0e183f] border-blue-800/50 shadow-2xl',
        panelSoft: 'bg-blue-950/20 border-blue-800/40',
        title: 'text-white',
        subtitle: 'text-blue-400',
        muted: 'text-blue-400',
        strong: 'text-white',
        select: 'bg-[#1e293b] text-white border-blue-800/50',
        chip: 'bg-white/10 text-white border-white/20',
        buttonPrimary: 'bg-blue-600 hover:bg-blue-500 text-white',
        buttonSecondary: 'bg-amber-600/20 hover:bg-amber-600/30 border border-amber-900/50 text-amber-300',
        buttonDanger: 'bg-red-600/20 hover:bg-red-600/30 border border-red-900/50 text-red-400',
        statBox: 'bg-blue-900/20',
      };

  const handleStartSession = async () => {
    try {
      if (sessionStatus === 'Paused') {
        await apiFetchJson('/session_resume', {
          method: 'POST',
        });
      } else {
        await apiFetchJson('/session_start', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            class_name: selectedClass,
            section: selectedSection,
            room: selectedRoom,
          }),
        });
      }
      setSessionStatus('Live');
      writeStoredSessionStatus('Live');
    } catch (err) {
      console.error('Failed to save session metadata', err);
      window.alert(err?.message || 'Could not start or resume the session. Make sure the backend API and ML environment are running.');
    }
  };

  const handlePauseSession = async () => {
    try {
      await apiFetchJson('/session_pause', {
        method: 'POST',
      });
      setSessionStatus('Paused');
      writeStoredSessionStatus('Paused');
    } catch (err) {
      console.error('Failed to pause session', err);
      window.alert(err?.message || 'Could not pause the session right now.');
    }
  };

  const handleEndSession = async () => {
    try {
      await apiFetchJson('/session_end', {
        method: 'POST',
      });
    } catch (err) {
      console.error('Failed to end session', err);
    }
    setSessionStatus('Offline');
    writeStoredSessionStatus('Offline');
    setStudents({});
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
          <h1 className={`text-3xl font-semibold tracking-wide ${pageTheme.title}`}>Class</h1>
        </div>
        <button
          type="button"
          onClick={() => setRetryKey((v) => v + 1)}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-all ${pageTheme.buttonPrimary}`}
        >
          <RefreshCw size={16} />
          Reconnect
        </button>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 max-w-7xl mx-auto">
        <div className="lg:col-span-2 space-y-6">
          <div className={`rounded-[24px] p-8 min-h-[420px] flex flex-col justify-between ${pageTheme.panel}`}>
            <div className="space-y-5">
              <div className={`rounded-2xl border p-5 flex items-center justify-between gap-4 ${pageTheme.panelSoft}`}>
                <div>
                  <p className={`text-xs uppercase tracking-[0.2em] ${pageTheme.subtitle}`}>Detection Status</p>
                  <p className={`mt-1 text-2xl font-semibold ${pageTheme.strong}`}>{statusLabel(sessionStatus)}</p>
                </div>
                <div
                  className={`px-4 py-2 rounded-full text-sm font-semibold border ${
                    sessionStatus === 'Live'
                      ? isLight ? 'bg-emerald-500/10 text-emerald-700 border-emerald-500/30' : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                      : sessionStatus === 'Paused'
                        ? isLight ? 'bg-amber-500/10 text-amber-700 border-amber-500/30' : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                        : isLight ? 'bg-slate-200 text-slate-600 border-slate-300' : 'bg-slate-500/15 text-slate-300 border-slate-500/30'
                  }`}
                >
                  {sessionStatus}
                </div>
              </div>
            </div>

            <div className="flex justify-center space-x-6 pt-6">
                <button
                  onClick={handleStartSession}
                  disabled={sessionStatus === 'Live'}
                  className={`${sessionStatus === 'Live' ? (isLight ? 'bg-blue-200 text-slate-500 opacity-70 cursor-not-allowed' : 'bg-blue-800 opacity-50 cursor-not-allowed') : pageTheme.buttonPrimary} px-8 py-3 rounded-full flex items-center space-x-2 transition-all shadow-lg ${isLight ? 'shadow-slate-200' : 'shadow-blue-900/50'}`}
                >
                  <Play size={18} fill="currentColor" />
                  <span className="font-medium">{sessionStatus === 'Paused' ? 'Resume' : sessionStatus === 'Live' ? 'Running' : 'Start'}</span>
                </button>
                <button
                  onClick={handlePauseSession}
                  disabled={sessionStatus !== 'Live'}
                  className={`${sessionStatus !== 'Live' ? 'opacity-50 cursor-not-allowed' : pageTheme.buttonSecondary} px-8 py-3 rounded-full flex items-center space-x-2 transition-all`}
                >
                  <Pause size={18} fill="currentColor" />
                  <span className="font-medium">Pause</span>
                </button>
                <button
                  onClick={handleEndSession}
                  disabled={sessionStatus === 'Offline'}
                  className={`${sessionStatus === 'Offline' ? 'opacity-50 cursor-not-allowed' : pageTheme.buttonDanger} px-8 py-3 rounded-full flex items-center space-x-2 transition-all`}
                >
                  <Square size={18} fill="currentColor" />
                  <span className="font-medium">End Session</span>
                </button>
              </div>
            </div>
          </div>

        <div className="space-y-6">
          <div className={`rounded-[20px] p-5 shadow-xl ${pageTheme.panel}`}>
            <h2 className={`text-lg font-medium mb-4 ${pageTheme.strong}`}>Class Info</h2>
            <div className="space-y-3">
              <div className={`flex justify-between items-center py-2 border-b ${isLight ? 'border-slate-200' : 'border-blue-800/30'}`}>
                <span className={`text-sm ${pageTheme.muted}`}>Class</span>
                <select
                  className={`text-sm rounded-md px-2 py-1 border outline-none focus:border-blue-500 cursor-pointer ${pageTheme.select}`}
                  value={selectedClass}
                  onChange={(e) => {
                    const nextClass = e.target.value;
                    setSelectedClass(nextClass);
                    const nextSections = sectionMap[nextClass] || ['Section A'];
                    setSelectedSection(nextSections[0]);
                  }}
                >
                  {classOptions.map((cls) => (
                    <option key={cls} value={cls}>{cls}</option>
                  ))}
                </select>
              </div>
              <div className={`flex justify-between items-center py-2 border-b ${isLight ? 'border-slate-200' : 'border-blue-800/30'}`}>
                <span className={`text-sm ${pageTheme.muted}`}>Room</span>
                <select
                  className={`text-sm rounded-md px-2 py-1 border outline-none focus:border-blue-500 cursor-pointer ${pageTheme.select}`}
                  value={selectedRoom}
                  onChange={(e) => setSelectedRoom(e.target.value)}
                >
                  {roomOptions.map((room) => (
                    <option key={room} value={room}>{room}</option>
                  ))}
                </select>
              </div>
              <div className={`flex justify-between items-center py-2 border-b ${isLight ? 'border-slate-200' : 'border-blue-800/30'}`}>
                <span className={`text-sm ${pageTheme.muted}`}>Section</span>
                <select
                  className={`text-sm rounded-md px-2 py-1 border outline-none focus:border-blue-500 cursor-pointer ${pageTheme.select}`}
                  value={selectedSection}
                  onChange={(e) => setSelectedSection(e.target.value)}
                >
                  {(sectionMap[selectedClass] || ['Section A']).map((section) => (
                    <option key={section} value={section}>{section}</option>
                  ))}
                </select>
              </div>
              <div className="flex justify-between items-center py-2">
                <span className={`text-sm ${pageTheme.muted}`}>Status</span>
                <span
                  className={`font-medium ${
                    sessionStatus === 'Live'
                      ? isLight ? 'text-emerald-600' : 'text-green-400'
                      : sessionStatus === 'Paused'
                        ? isLight ? 'text-amber-600' : 'text-yellow-400'
                        : isLight ? 'text-slate-500' : 'text-gray-400'
                  }`}
                >
                  {sessionStatus}
                </span>
              </div>
              <div className={`flex justify-between items-center py-2 border-t ${isLight ? 'border-slate-200' : 'border-blue-800/30'}`}>
                <span className={`text-sm ${pageTheme.muted}`}>Live Detections</span>
                <span className={`font-medium ${pageTheme.strong}`}>{total}</span>
              </div>
            </div>
          </div>

          <div className={`rounded-[20px] p-5 shadow-xl ${pageTheme.panel}`}>
            <h2 className={`text-lg font-medium mb-4 ${pageTheme.strong}`}>Class Engagement</h2>
            <div className="flex flex-col items-center">
              <div className="transform scale-75 mb-2">
                <CircularProgress percentage={Math.round(engagement * 100)} label={engagementLabel} />
              </div>
              <div className="grid grid-cols-3 gap-4 w-full mt-2">
                <div className={`text-center p-2 rounded-lg ${pageTheme.statBox}`}>
                  <div className={`text-xs ${pageTheme.muted}`}>Happy</div>
                  <div className={`font-bold ${pageTheme.strong}`}>{Math.round((happyCount / Math.max(total, 1)) * 100)}%</div>
                </div>
                <div className={`text-center p-2 rounded-lg ${pageTheme.statBox}`}>
                  <div className={`text-xs ${pageTheme.muted}`}>Neutral</div>
                  <div className={`font-bold ${pageTheme.strong}`}>{Math.round((neutralCount / Math.max(total, 1)) * 100)}%</div>
                </div>
                <div className={`text-center p-2 rounded-lg ${pageTheme.statBox}`}>
                  <div className={`text-xs ${pageTheme.muted}`}>Sad</div>
                  <div className={`font-bold ${pageTheme.strong}`}>{Math.round((sadCount / Math.max(total, 1)) * 100)}%</div>
                </div>
              </div>
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}
