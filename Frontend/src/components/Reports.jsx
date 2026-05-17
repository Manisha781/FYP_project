import React, { useEffect, useState } from 'react';
import {
  PieChart, Pie, Cell, LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid
} from 'recharts';
import { Download } from 'lucide-react';
import { apiFetchJson } from '../lib/apiClient';
import { useAppTheme } from '../lib/useAppTheme';

const EMOTION_COLORS = {
  happy: '#10b981',
  neutral: '#3b82f6',
  sad: '#f59e0b',
  confused: '#a855f7',
  fear: '#8b5cf6',
  disgust: '#14b8a6',
  surprise: '#f59e0b',
  unknown: '#64748b',
};

function prettySessionLabel(session) {
  return session?.replace(/^session_/, '').replace(/\.csv$/i, '') || 'Session';
}

function formatSessionDate(session) {
  const match = session?.match(/^session_(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})(?:_\d+)?\.csv$/i);
  if (!match) return 'This Week';

  const [, year, month, day, hour, minute, second] = match;
  const parsed = new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}`);
  if (Number.isNaN(parsed.getTime())) return 'This Week';

  return parsed.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatSessionDay(session) {
  const match = session?.match(/^session_(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})(?:_\d+)?\.csv$/i);
  if (!match) return 'MON';

  const [, year, month, day, hour, minute, second] = match;
  const parsed = new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}`);
  if (Number.isNaN(parsed.getTime())) return 'MON';

  return parsed.toLocaleDateString([], { weekday: 'short' }).toUpperCase();
}

function normalizePdfText(value) {
  return String(value ?? '')
    .replace(/\r/g, '')
    .replace(/[^\x09\x0A\x0D\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function wrapPdfText(text, maxChars = 90) {
  const normalized = normalizePdfText(text);
  if (!normalized) return [''];

  const words = normalized.split(' ');
  const lines = [];
  let current = '';

  words.forEach((word) => {
    const next = current ? `${current} ${word}` : word;
    if (next.length > maxChars && current) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
  });

  if (current) lines.push(current);
  return lines;
}

function escapePdfString(text) {
  return normalizePdfText(text)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function formatPdfPercent(value, total) {
  if (!total) return '0%';
  return `${Math.round((Number(value) || 0) * 100 / total)}%`;
}

function truncatePdfText(text, maxLength = 24) {
  const normalized = normalizePdfText(text);
  if (normalized.length <= maxLength) return normalized;
  if (maxLength <= 1) return normalized.slice(0, maxLength);
  return `${normalized.slice(0, maxLength - 1)}...`;
}

function summarizeTimeline(timeline) {
  const points = (timeline || [])
    .map((point) => ({
      timestamp: point.timestamp,
      value: Math.round((Number(point.engagement) || 0) * 100),
    }))
    .filter((point) => Number.isFinite(point.value));

  if (points.length === 0) {
    return {
      available: false,
      average: 0,
      min: 0,
      max: 0,
      start: 0,
      end: 0,
      direction: 'No timeline data available',
      firstLabel: '',
      lastLabel: '',
    };
  }

  const values = points.map((point) => point.value);
  const average = Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const start = values[0];
  const end = values[values.length - 1];
  const delta = end - start;
  let direction = 'Stable';
  if (delta > 7) direction = 'Improving';
  if (delta < -7) direction = 'Declining';

  const firstLabel = new Date(points[0].timestamp).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
  const lastLabel = new Date(points[points.length - 1].timestamp).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  return {
    available: true,
    average,
    min,
    max,
    start,
    end,
    direction,
    firstLabel,
    lastLabel,
  };
}

function buildReportPdfBlob({
  selectedSession,
  sessionMeta,
  report,
  classSummary,
  timeline,
  visibleTotalDetections,
  dominantEmotion,
  happyCount,
  neutralCount,
  confusedCount,
  sadCount,
  engagementScore,
  avgAttentionMinutes,
  summaryText,
}) {
  const pageWidth = 595;
  const pageHeight = 842;
  const className = report?.class_name || classSummary?.class_name || sessionMeta?.class_name || 'Unknown Class';
  const room = report?.room || classSummary?.room || sessionMeta?.room || 'N/A';
  const section = report?.section || classSummary?.section || sessionMeta?.section || 'N/A';
  const day = sessionMeta?.day || formatSessionDay(selectedSession);
  const date = sessionMeta?.date || formatSessionDate(selectedSession);
  const reportSummary = normalizePdfText(summaryText || 'No summary available.');
  const trend = summarizeTimeline(timeline);
  const totalEmotionCount = Math.max(
    1,
    Number(happyCount || 0) + Number(neutralCount || 0) + Number(confusedCount || 0) + Number(sadCount || 0),
  );
  const trendPointsRaw = (timeline || [])
    .map((point) => ({
      timestamp: point.timestamp,
      value: Math.round((Number(point.engagement) || 0) * 100),
    }))
    .filter((point) => Number.isFinite(point.value));
  const trendPoints = (() => {
    if (trendPointsRaw.length <= 12) return trendPointsRaw;
    const bucketSize = Math.ceil(trendPointsRaw.length / 12);
    const buckets = [];
    for (let index = 0; index < trendPointsRaw.length; index += bucketSize) {
      const slice = trendPointsRaw.slice(index, index + bucketSize);
      const avg = Math.round(slice.reduce((sum, item) => sum + item.value, 0) / Math.max(1, slice.length));
      buckets.push({
        timestamp: slice[0]?.timestamp,
        value: avg,
      });
    }
    return buckets;
  })();

  const generatedAt = new Date().toLocaleString([], {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const hexToRgb = (hex) => {
    const normalized = hex.replace('#', '');
    const value = normalized.length === 3
      ? normalized.split('').map((char) => char + char).join('')
      : normalized;
    const int = Number.parseInt(value, 16);
    return {
      r: ((int >> 16) & 255) / 255,
      g: ((int >> 8) & 255) / 255,
      b: (int & 255) / 255,
    };
  };

  const cmds = [];
  const add = (command) => cmds.push(command);
  const color = (hex, alpha = 1) => {
    const { r, g, b } = hexToRgb(hex);
    return `${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} ${alpha === 1 ? 'rg' : 'rg'}`;
  };
  const stroke = (hex) => {
    const { r, g, b } = hexToRgb(hex);
    return `${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} RG`;
  };
  const drawRect = (x, y, w, h, fillHex = null, strokeHex = null, strokeWidth = 1) => {
    add('q');
    if (fillHex) add(color(fillHex));
    if (strokeHex) {
      add(stroke(strokeHex));
      add(`${strokeWidth} w`);
    }
    add(`${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re`);
    add(fillHex ? (strokeHex ? 'B' : 'f') : 'S');
    add('Q');
  };
  const drawLine = (x1, y1, x2, y2, strokeHex = '#1d4ed8', width = 1) => {
    add('q');
    add(stroke(strokeHex));
    add(`${width} w`);
    add(`${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`);
    add('Q');
  };
  const drawText = (x, y, text, {
    size = 11,
    bold = false,
    hex = '#0f172a',
  } = {}) => {
    const font = bold ? '/F2' : '/F1';
    const { r, g, b } = hexToRgb(hex);
    const safe = escapePdfString(text);
    add(`BT ${font} ${size} Tf ${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${safe}) Tj ET`);
  };
  const drawWrappedText = (x, yTop, text, options = {}) => {
    const { size = 11, bold = false, hex = '#0f172a', maxChars = 80, lineGap = 4 } = options;
    const lines = wrapPdfText(text, maxChars);
    let y = yTop;
    lines.forEach((line) => {
      drawText(x, y, line, { size, bold, hex });
      y -= size + lineGap;
    });
    return y;
  };
  const drawCard = (x, y, w, h, title, value, subtitle = '', accent = '#2563eb') => {
    drawRect(x, y, w, h, '#ffffff', '#dbeafe', 1);
    drawRect(x, y + h - 7, w, 7, accent, null, 0);
    drawText(x + 16, y + h - 28, title.toUpperCase(), { size: 9, bold: true, hex: '#2563eb' });
    drawText(x + 16, y + 18, String(value), { size: 18, bold: true, hex: '#111827' });
    if (subtitle) {
      drawText(x + 16, y + 8, subtitle, { size: 9, bold: false, hex: '#64748b' });
    }
  };

  add('0.98 0.99 1.00 rg');
  add(`0 0 ${pageWidth} ${pageHeight} re f`);

  // Header band
  drawRect(0, pageHeight - 92, pageWidth, 92, '#0f172a', null, 0);
  drawText(36, pageHeight - 40, 'CLASS SUMMARY REPORT', { size: 20, bold: true, hex: '#ffffff' });
  drawText(36, pageHeight - 62, 'Detailed performance and engagement overview', { size: 10, hex: '#bfdbfe' });
  drawText(36, pageHeight - 78, `Generated ${generatedAt}`, { size: 9, hex: '#93c5fd' });
  drawRect(394, pageHeight - 70, 166, 34, '#1d4ed8', '#2563eb', 1);
  drawText(406, pageHeight - 49, truncatePdfText(prettySessionLabel(selectedSession), 26), {
    size: 8,
    bold: true,
    hex: '#ffffff',
  });

  // Session metadata card
  const infoY = 672;
  drawRect(24, infoY, 547, 76, '#ffffff', '#dbeafe', 1);
  drawText(44, infoY + 49, 'SESSION INFORMATION', { size: 9, bold: true, hex: '#2563eb' });
  drawText(44, infoY + 27, `Class: ${className}`, { size: 11, bold: true, hex: '#111827' });
  drawText(44, infoY + 10, `Room: ${room}`, { size: 10, hex: '#334155' });
  drawText(212, infoY + 27, `Section: ${section}`, { size: 11, bold: true, hex: '#111827' });
  drawText(212, infoY + 10, `Day: ${day}`, { size: 10, hex: '#334155' });
  drawText(360, infoY + 27, `Session: ${prettySessionLabel(selectedSession)}`, { size: 10, bold: true, hex: '#111827' });
  drawText(360, infoY + 10, `Date: ${date}`, { size: 10, hex: '#334155' });

  // Metric cards
  const cardW = 260;
  const cardH = 76;
  const leftX = 24;
  const rightX = 311;
  const row1Y = 572;
  const row2Y = 486;
  drawCard(leftX, row1Y, cardW, cardH, 'Engagement Score', `${engagementScore}%`, 'Average class engagement', '#2563eb');
  drawCard(rightX, row1Y, cardW, cardH, 'Avg Attention', `${avgAttentionMinutes > 0 ? `${avgAttentionMinutes} min` : '0 min'}`, 'Session attention span', '#2563eb');
  drawCard(leftX, row2Y, cardW, cardH, 'Total Records', `${visibleTotalDetections}`, 'Visible detections in report', '#2563eb');
  drawCard(rightX, row2Y, cardW, cardH, 'Dominant Emotion', dominantEmotion, 'Most frequent observed emotion', '#2563eb');

  // Emotion breakdown box
  const emotionY = 344;
  drawRect(24, emotionY, 547, 122, '#ffffff', '#dbeafe', 1);
  drawText(44, emotionY + 98, 'EMOTION BREAKDOWN', { size: 11, bold: true, hex: '#2563eb' });
  drawText(44, emotionY + 74, 'Counts and share of the visible emotion detections', { size: 9, hex: '#64748b' });

  const emotionItems = [
    { label: 'Happy', value: happyCount, hex: '#10b981' },
    { label: 'Neutral', value: neutralCount, hex: '#3b82f6' },
    { label: 'Confused', value: confusedCount, hex: '#a855f7' },
    { label: 'Sad', value: sadCount, hex: '#f59e0b' },
  ];
  const emX = [44, 182, 320, 458];
  emotionItems.forEach((item, index) => {
    const percent = totalEmotionCount ? `${Math.round((Number(item.value || 0) / totalEmotionCount) * 100)}%` : '0%';
    drawRect(emX[index] + 8, emotionY + 36, 8, 8, item.hex, null, 0);
    drawText(emX[index] + 22, emotionY + 38, item.label, { size: 10, bold: true, hex: '#0f172a' });
    drawText(emX[index] + 10, emotionY + 18, `${item.value} | ${percent}`, { size: 10, hex: '#334155' });
  });

  // Summary box
  const summaryY = 214;
  drawRect(24, summaryY, 547, 110, '#ffffff', '#dbeafe', 1);
  drawText(44, summaryY + 86, 'EXECUTIVE SUMMARY', { size: 11, bold: true, hex: '#2563eb' });
  const summaryBody = reportSummary || 'No summary available.';
  let summaryTextEnd = drawWrappedText(44, summaryY + 66, summaryBody, {
    size: 10,
    hex: '#334155',
    maxChars: 94,
    lineGap: 6,
  });
  if (summaryTextEnd < summaryY + 24) {
    summaryTextEnd = summaryY + 24;
  }

  // Trend box with small sparkline
  const trendY = 80;
  drawRect(24, trendY, 547, 120, '#ffffff', '#dbeafe', 1);
  drawText(44, trendY + 96, 'ENGAGEMENT TREND', { size: 11, bold: true, hex: '#2563eb' });
  drawText(44, trendY + 76, `Average: ${trend.available ? `${trend.average}%` : '0%'}`, { size: 10, bold: true, hex: '#0f172a' });
  drawText(44, trendY + 58, `Direction: ${trend.direction}`, { size: 10, hex: '#334155' });
  drawText(44, trendY + 40, trend.available ? `Start ${trend.start}% -> End ${trend.end}%` : 'No timeline data available.', {
    size: 10,
    hex: '#334155',
  });
  drawText(44, trendY + 22, trend.available ? `Peak ${trend.max}% / Low ${trend.min}%` : '', {
    size: 10,
    hex: '#334155',
  });

  const spark = trendPoints;
  if (spark.length > 1) {
    const sparkX = 330;
    const sparkY = trendY + 20;
    const sparkW = 220;
    const sparkH = 72;
    drawRect(sparkX, sparkY, sparkW, sparkH, '#f8fafc', '#e2e8f0', 1);
    const values = spark.map((entry) => entry.value);
    const minVal = Math.min(...values);
    const maxVal = Math.max(...values);
    const range = Math.max(1, maxVal - minVal);
    const points = spark.map((entry, index) => {
      const x = sparkX + 12 + ((sparkW - 24) * (spark.length === 1 ? 0 : index / (spark.length - 1)));
      const y = sparkY + 12 + ((entry.value - minVal) / range) * (sparkH - 24);
      return { x, y };
    });
    add('q');
    add('1.5 w');
    add('0.231 0.510 0.965 RG');
    const startPoint = points[0];
    add(`${startPoint.x.toFixed(2)} ${startPoint.y.toFixed(2)} m`);
    points.slice(1).forEach((point) => {
      add(`${point.x.toFixed(2)} ${point.y.toFixed(2)} l`);
    });
    add('S');
    add('Q');
    points.forEach((point) => {
      drawRect(point.x - 1.7, point.y - 1.7, 3.4, 3.4, '#3b82f6', '#3b82f6', 1);
    });
  } else {
    drawText(354, trendY + 52, 'No timeline data to chart.', { size: 10, hex: '#64748b' });
  }

  drawText(24, 24, `Class Pulse Report | ${prettySessionLabel(selectedSession)}`, { size: 8, hex: '#64748b' });
  drawText(470, 24, 'Page 1', { size: 8, hex: '#64748b' });

  const content = cmds.join('\n');
  const objects = [];
  const offsets = [];
  let pdf = '%PDF-1.4\n';

  function addObject(body) {
    offsets.push(pdf.length);
    const objectNumber = objects.length + 1;
    const objectText = `${objectNumber} 0 obj\n${body}\nendobj\n`;
    objects.push(objectText);
    pdf += objectText;
    return objectNumber;
  }

  const fontRegular = addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const fontBold = addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  const contentObject = addObject(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  const pageObject = addObject(
    `<< /Type /Page /Parent 5 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 ${fontRegular} 0 R /F2 ${fontBold} 0 R >> >> /Contents ${contentObject} 0 R >>`,
  );
  const pagesObject = addObject(`<< /Type /Pages /Kids [${pageObject} 0 R] /Count 1 >>`);
  const catalogObject = addObject(`<< /Type /Catalog /Pages ${pagesObject} 0 R >>`);

  const xrefStart = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';

  offsets.forEach((offset) => {
    pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  });

  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogObject} 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;

  return new Blob([pdf], { type: 'application/pdf' });
}

export default function Reports() {
  const { isLight } = useAppTheme();
  const [sessions, setSessions] = useState([]);
  const [selectedSession, setSelectedSession] = useState('');
  const [report, setReport] = useState(null);
  const [classSummary, setClassSummary] = useState(null);
  const [timeline, setTimeline] = useState([]);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingReport, setLoadingReport] = useState(false);
  const [reportError, setReportError] = useState('');
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [deletingSession, setDeletingSession] = useState('');
  const [error, setError] = useState('');
  const pageTheme = isLight
    ? {
        page: 'bg-slate-100 text-slate-900',
        title: 'text-slate-900',
        subtitle: 'text-slate-600',
        panel: 'bg-white border-slate-200 shadow-[0_12px_40px_rgba(15,23,42,0.08)]',
        panelSoft: 'bg-slate-50 border-slate-200',
        chip: 'bg-slate-100 text-slate-700 border-slate-200',
        smallLabel: 'text-slate-500',
        strong: 'text-slate-900',
        muted: 'text-slate-600',
        buttonNeutral: 'bg-slate-200 hover:bg-slate-300 text-slate-900 border border-slate-300',
        buttonPrimary: 'bg-blue-600 hover:bg-blue-500 text-white',
        rowHover: 'hover:bg-slate-50',
        text: 'text-slate-700',
      }
    : {
        page: 'bg-[#0a1024] text-white',
        title: 'text-white',
        subtitle: 'text-blue-400',
        panel: 'bg-[#0e183f] border-blue-800/50 shadow-2xl',
        panelSoft: 'bg-blue-900/40',
        chip: 'bg-blue-900/40 text-white border-blue-700/30',
        smallLabel: 'text-blue-400',
        strong: 'text-white',
        muted: 'text-blue-100/70',
        buttonNeutral: 'bg-slate-800 hover:bg-slate-700 text-white border border-blue-700/40',
        buttonPrimary: 'bg-blue-600 hover:bg-blue-500 text-white',
        rowHover: 'hover:bg-blue-900/30',
        text: 'text-blue-100',
      };

  useEffect(() => {
    let cancelled = false;

    async function loadSessions() {
      try {
        setLoadingList(true);
        setError('');
        const data = await apiFetchJson('/report_sessions');
        if (cancelled) return;

        const sessionList = Array.isArray(data.sessions) ? data.sessions : [];
        const sortedSessions = [...sessionList].sort((a, b) => {
          const aTime = Number(a.created_at_ts) || 0;
          const bTime = Number(b.created_at_ts) || 0;
          if (bTime !== aTime) return bTime - aTime;
          return String(b.session || '').localeCompare(String(a.session || ''));
        });

        setSessions(sortedSessions);
        setSelectedSession((prev) => {
          const stillValid = prev && sortedSessions.some((item) => item.session === prev);
          return stillValid ? prev : '';
        });
      } catch (err) {
        if (cancelled) return;
        setError(err.message || 'Failed to load sessions');
      } finally {
        if (!cancelled) setLoadingList(false);
      }
    }

    loadSessions();
    return () => {
      cancelled = true;
    };
  }, [refreshNonce]);

  async function handleDeleteSession(sessionKey) {
    if (!sessionKey) return;
    const prettyName = prettySessionLabel(sessionKey);
    const confirmed = window.confirm(`Delete ${prettyName} and its saved report data?`);
    if (!confirmed) return;

    try {
      setDeletingSession(sessionKey);
      setError('');
      await apiFetchJson(`/report_session?session=${encodeURIComponent(sessionKey)}`, {
        method: 'DELETE',
      });

      if (selectedSession === sessionKey) {
        setSelectedSession('');
      }
      setRefreshNonce((value) => value + 1);
    } catch (err) {
      setError(err.message || 'Failed to delete session');
    } finally {
      setDeletingSession('');
    }
  }

  useEffect(() => {
    if (!selectedSession) {
      setReport(null);
      setTimeline([]);
      return;
    }

    let cancelled = false;

    async function loadReport() {
      try {
        setLoadingReport(true);
        setError('');
        setReportError('');

        const [summaryData, timelineData] = await Promise.all([
          apiFetchJson(`/class_summary?session=${encodeURIComponent(selectedSession)}`),
          apiFetchJson(`/timeline?session=${encodeURIComponent(selectedSession)}`),
        ]);

        if (cancelled) return;

        setClassSummary(summaryData);
        setTimeline(Array.isArray(timelineData.timeline) ? timelineData.timeline : []);

        try {
          const aiReportData = await apiFetchJson(`/report?session=${encodeURIComponent(selectedSession)}`);
          if (cancelled) return;
          setReport(aiReportData);
        } catch (aiErr) {
          if (cancelled) return;
          setReport(null);
          setReportError(aiErr.message || 'AI summary unavailable');
        }
      } catch (err) {
        if (cancelled) return;
        if (err.status === 401) {
          window.location.assign('/login');
          return;
        }
        setReport(null);
        setClassSummary(null);
        setTimeline([]);
        setReportError('');
      } finally {
        if (!cancelled) setLoadingReport(false);
      }
    }

    loadReport();
    const refreshTimer = window.setInterval(loadReport, 4000);
    return () => {
      cancelled = true;
      window.clearInterval(refreshTimer);
    };
  }, [selectedSession]);

  const summaryDistribution = classSummary?.emotion_distribution || report?.emotion_distribution || {};
  const displayDistribution = Object.fromEntries(
    Object.entries(summaryDistribution).filter(([name]) => name.toLowerCase() !== 'angry'),
  );
  const summaryPieData = Object.entries(displayDistribution).map(([name, value]) => ({
    name: name.charAt(0).toUpperCase() + name.slice(1),
    value: Number(value) || 0,
    color: EMOTION_COLORS[name] || '#60a5fa',
  }));
  const totalDetections = Object.values(summaryDistribution).reduce(
    (sum, count) => sum + (Number(count) || 0),
    0,
  );
  const visibleTotalDetections = Object.values(displayDistribution).reduce(
    (sum, count) => sum + (Number(count) || 0),
    0,
  );
  const dominantEmotionEntry = Object.entries(displayDistribution).sort(
    (a, b) => (Number(b[1]) || 0) - (Number(a[1]) || 0),
  )[0];
  const dominantEmotion = dominantEmotionEntry
    ? dominantEmotionEntry[0].charAt(0).toUpperCase() + dominantEmotionEntry[0].slice(1)
    : 'N/A';

  const lineData = timeline.map((point) => ({
    name: new Date(point.timestamp).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    }),
    value: Math.round((Number(point.engagement) || 0) * 100),
  }));

  const chartData = (() => {
    if (lineData.length <= 8) return lineData;
    const bucketSize = Math.ceil(lineData.length / 8);
    const buckets = [];

    for (let i = 0; i < lineData.length; i += bucketSize) {
      const slice = lineData.slice(i, i + bucketSize);
      const avg = Math.round(
        slice.reduce((sum, item) => sum + (Number(item.value) || 0), 0) / Math.max(1, slice.length),
      );
      buckets.push({
        name: slice[0]?.name || '',
        value: avg,
      });
    }

    return buckets;
  })();

  const happyCount = Number(displayDistribution?.happy || 0);
  const neutralCount = Number(displayDistribution?.neutral || 0);
  const confusedCount = Number(displayDistribution?.confused || 0);
  const sadCount = Number(displayDistribution?.sad || 0);
  const engagementScore = Math.round((Number(classSummary?.class_engagement ?? report?.class_engagement) || 0) * 100);
  const sessionMeta = sessions.find((item) => item.session === selectedSession);
  const avgAttentionMinutes = lineData.length > 0
    ? Math.max(
        1,
        Math.round(
          (new Date(timeline[timeline.length - 1]?.timestamp).getTime() -
            new Date(timeline[0]?.timestamp).getTime()) /
            60000,
        ),
      )
    : 0;

  function handleDownloadPdf() {
    const summaryText = report?.summary || classSummary?.summary || 'No summary available.';
    const blob = buildReportPdfBlob({
      selectedSession,
      sessionMeta,
      report,
      classSummary,
      timeline,
      visibleTotalDetections,
      dominantEmotion,
      happyCount,
      neutralCount,
      confusedCount,
      sadCount,
      engagementScore,
      avgAttentionMinutes,
      summaryText,
    });

    const url = window.URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `class_summary_${prettySessionLabel(selectedSession)}.pdf`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.URL.revokeObjectURL(url);
  }

  if (!selectedSession) {
    return (
      <div className={`p-8 h-full min-h-screen ${pageTheme.page}`}>
        <header className="mb-8">
          <h1 className={`text-3xl font-semibold tracking-wide ${pageTheme.title}`}>Reports</h1>
          <p className={`text-sm mt-1 ${pageTheme.subtitle}`}>Select a class session to view the full summary report</p>
        </header>

        <div className="max-w-6xl mx-auto">
          <div className={`rounded-[24px] overflow-hidden ${pageTheme.panel}`}>
            <div className={`grid grid-cols-6 p-4 text-xs font-semibold uppercase tracking-widest ${isLight ? 'bg-slate-50 text-slate-600' : 'bg-blue-900/40 text-blue-300'}`}>
              <div>Class</div>
              <div>Room</div>
              <div>Section</div>
              <div>Day</div>
              <div>Date</div>
              <div className="text-right">Action</div>
            </div>
            <div className={isLight ? 'divide-y divide-slate-200' : 'divide-y divide-blue-800/30'}>
              {error && (
                <div className={`p-4 text-sm ${isLight ? 'text-red-700' : 'text-red-300'}`}>{error}</div>
              )}
              {loadingList && (
                <div className={`p-4 text-sm ${pageTheme.muted}`}>Loading sessions...</div>
              )}
              {!loadingList && sessions.length === 0 && (
                <div className={`p-4 text-sm ${pageTheme.muted}`}>No session files found yet.</div>
              )}
              {sessions.map((item) => (
                <div
                  key={item.session}
                  onClick={() => setSelectedSession(item.session)}
                  className={`grid grid-cols-6 p-4 text-sm items-center cursor-pointer transition-colors ${pageTheme.text} ${pageTheme.rowHover}`}
                >
                  <div className={`font-medium ${pageTheme.strong}`}>{item.class_name || prettySessionLabel(item.session)}</div>
                  <div>{item.room || 'N/A'}</div>
                  <div>{item.section || 'N/A'}</div>
                  <div>{item.day || formatSessionDay(item.session)}</div>
                  <div>{item.date || formatSessionDate(item.session)}</div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        handleDeleteSession(item.session);
                      }}
                      disabled={deletingSession === item.session}
                      className={`disabled:opacity-60 disabled:cursor-not-allowed px-4 py-2 rounded-lg text-xs font-semibold transition-colors ${isLight ? 'bg-red-500 hover:bg-red-600 text-white' : 'bg-red-600/90 hover:bg-red-500 text-white'}`}
                    >
                      {deletingSession === item.session ? 'Deleting...' : 'Delete'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`p-8 h-full min-h-screen ${pageTheme.page}`}>
      <header className="mb-6 flex items-center justify-between">
        <div>
          <h1 className={`text-3xl font-semibold tracking-wide ${pageTheme.title}`}>Class Summary</h1>
          <p className={`text-sm mt-1 ${pageTheme.subtitle}`}>Detailed performance and engagement report</p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={handleDownloadPdf}
            disabled={loadingReport}
            className={`inline-flex items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed px-4 py-2 rounded-xl text-sm font-medium transition-all ${isLight ? 'bg-slate-200 hover:bg-slate-300 text-slate-900 border border-slate-300' : 'bg-slate-800 hover:bg-slate-700 text-white border border-blue-700/40'}`}
          >
            <Download className="w-4 h-4" />
            Download PDF
          </button>
          <button
            onClick={() => setSelectedSession('')}
            className={`${pageTheme.buttonPrimary} px-5 py-2 rounded-xl text-sm font-medium transition-all`}
          >
            {'<- Back to Reports'}
          </button>
        </div>
      </header>

      <div className="max-w-7xl mx-auto space-y-6">
        <div className={`rounded-[20px] p-5 shadow-xl flex flex-wrap items-center gap-6 ${pageTheme.panel}`}>
          <div className="flex items-center gap-2">
            <span className={`text-xs font-medium ${pageTheme.smallLabel}`}>Class</span>
            <span className={`text-sm px-4 py-2 rounded-lg border font-medium ${isLight ? 'bg-slate-50 text-slate-900 border-slate-200' : 'bg-blue-900/40 text-white border-blue-700/30'}`}>
              {report?.class_name || sessionMeta?.class_name || 'Unknown Class'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className={`text-xs font-medium ${pageTheme.smallLabel}`}>Day</span>
            <span className={`text-sm px-4 py-2 rounded-lg border font-medium ${isLight ? 'bg-slate-50 text-slate-900 border-slate-200' : 'bg-blue-900/40 text-white border-blue-700/30'}`}>
              {sessionMeta?.day || formatSessionDay(selectedSession)}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className={`text-xs font-medium ${pageTheme.smallLabel}`}>Date</span>
            <span className={`text-sm px-4 py-2 rounded-lg border font-medium ${isLight ? 'bg-slate-50 text-slate-900 border-slate-200' : 'bg-blue-900/40 text-white border-blue-700/30'}`}>
              {sessionMeta?.date || formatSessionDate(selectedSession)}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className={`text-xs font-medium ${pageTheme.smallLabel}`}>Session</span>
            <span className={`text-sm px-4 py-2 rounded-lg border font-medium ${isLight ? 'bg-slate-50 text-slate-900 border-slate-200' : 'bg-blue-900/40 text-white border-blue-700/30'}`}>
              {prettySessionLabel(selectedSession)}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
          <div className={`rounded-[20px] p-6 shadow-xl text-center ${pageTheme.panel}`}>
            <div className={`text-[10px] uppercase font-bold mb-1 ${pageTheme.smallLabel}`}>Engagement Score</div>
            <div className={`text-3xl font-bold ${pageTheme.strong}`}>{engagementScore}%</div>
          </div>
          <div className={`rounded-[20px] p-6 shadow-xl text-center ${pageTheme.panel}`}>
            <div className={`text-[10px] uppercase font-bold mb-1 ${pageTheme.smallLabel}`}>Avg Attention</div>
            <div className={`text-3xl font-bold ${pageTheme.strong}`}>{avgAttentionMinutes > 0 ? `${avgAttentionMinutes} min` : '0 min'}</div>
          </div>
          <div className={`rounded-[20px] p-6 shadow-xl text-center ${pageTheme.panel}`}>
            <div className={`text-[10px] uppercase font-bold mb-1 ${pageTheme.smallLabel}`}>Total Records</div>
            <div className={`text-3xl font-bold ${pageTheme.strong}`}>{visibleTotalDetections}</div>
          </div>
          <div className={`rounded-[20px] p-6 shadow-xl text-center ${pageTheme.panel}`}>
            <div className={`text-[10px] uppercase font-bold mb-1 ${pageTheme.smallLabel}`}>Dominant Emotion</div>
            <div className={`text-2xl font-bold ${pageTheme.strong}`}>{dominantEmotion}</div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
          <div className={`rounded-[20px] p-6 shadow-xl text-center ${pageTheme.panel}`}>
            <div className={`text-[10px] uppercase font-bold mb-1 ${pageTheme.smallLabel}`}>Happy Events</div>
            <div className={`text-3xl font-bold ${pageTheme.strong}`}>{happyCount}</div>
          </div>
          <div className={`rounded-[20px] p-6 shadow-xl text-center ${pageTheme.panel}`}>
            <div className={`text-[10px] uppercase font-bold mb-1 ${pageTheme.smallLabel}`}>Neutral Events</div>
            <div className={`text-3xl font-bold ${pageTheme.strong}`}>{neutralCount}</div>
          </div>
          <div className={`rounded-[20px] p-6 shadow-xl text-center ${pageTheme.panel}`}>
            <div className={`text-[10px] uppercase font-bold mb-1 ${pageTheme.smallLabel}`}>Confused Events</div>
            <div className={`text-3xl font-bold ${pageTheme.strong}`}>{confusedCount}</div>
          </div>
          <div className={`rounded-[20px] p-6 shadow-xl text-center ${pageTheme.panel}`}>
            <div className={`text-[10px] uppercase font-bold mb-1 ${pageTheme.smallLabel}`}>Sad Events</div>
            <div className={`text-3xl font-bold ${pageTheme.strong}`}>{sadCount}</div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className={`rounded-[24px] p-8 shadow-2xl h-[400px] ${pageTheme.panel}`}>
            <h2 className={`text-sm font-semibold uppercase tracking-widest mb-4 ${pageTheme.smallLabel}`}>Emotion Distribution</h2>
            <div className="h-full w-full flex items-center">
              <div className="flex-1 h-full">
                {summaryPieData.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={summaryPieData}
                        innerRadius={80}
                        outerRadius={120}
                        paddingAngle={5}
                        dataKey="value"
                      >
                        {summaryPieData.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{ backgroundColor: isLight ? '#ffffff' : '#0f172a', borderColor: isLight ? '#cbd5e1' : '#1e3a8a', color: isLight ? '#0f172a' : '#fff', borderRadius: '12px' }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                ) : (
                  <div className={`h-full flex items-center justify-center text-sm ${pageTheme.muted}`}>No emotion data</div>
                )}
              </div>
              <div className="w-32 space-y-3">
                {summaryPieData.map((item, i) => (
                  <div key={i} className="flex items-center space-x-2">
                    <div className="w-3 h-3 rounded-full" style={{ backgroundColor: item.color }} />
                    <span className={`text-xs ${pageTheme.muted}`}>{item.name}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className={`mt-4 text-xs text-center ${pageTheme.muted}`}>
              Emotion labels show how many detections fell into each category.
            </div>
          </div>

          <div className={`rounded-[24px] p-8 shadow-2xl h-[400px] ${pageTheme.panel}`}>
            <h2 className={`text-sm font-semibold uppercase tracking-widest mb-4 ${pageTheme.smallLabel}`}>Engagement Over Time</h2>
            <div className="h-full w-full">
              {chartData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData} margin={{ top: 10, right: 20, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={isLight ? '#e2e8f0' : '#1e293b'} vertical={false} opacity={0.45} />
                    <XAxis
                      dataKey="name"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fill: isLight ? '#64748b' : '#7aa2ff', fontSize: 10 }}
                    />
                    <YAxis
                      domain={[0, 100]}
                      axisLine={false}
                      tickLine={false}
                      tick={{ fill: isLight ? '#64748b' : '#7aa2ff', fontSize: 10 }}
                      tickFormatter={(value) => `${value}%`}
                    />
                    <Tooltip
                      contentStyle={{ backgroundColor: isLight ? '#ffffff' : '#0f172a', borderColor: isLight ? '#cbd5e1' : '#1e3a8a', color: isLight ? '#0f172a' : '#fff', borderRadius: '12px' }}
                    />
                    <Line
                      type="monotone"
                      dataKey="value"
                      stroke="#3b82f6"
                      strokeWidth={4}
                      dot={{ r: 4, fill: '#3b82f6', stroke: '#3b82f6' }}
                      activeDot={{ r: 6 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              ) : (
                <div className={`h-full flex items-center justify-center text-sm ${pageTheme.muted}`}>No timeline data</div>
              )}
            </div>
            <div className={`mt-3 flex items-center justify-between text-xs ${pageTheme.muted}`}>
              <span>Time</span>
              <span>Engagement (%)</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
