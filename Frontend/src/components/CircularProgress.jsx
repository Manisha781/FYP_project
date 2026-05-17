import React from 'react';
import { useAppTheme } from '../lib/useAppTheme';

export default function CircularProgress({ percentage, label }) {
  const { isLight } = useAppTheme();
  const sqSize = 160;
  const strokeWidth = 20;
  const radius = (sqSize - strokeWidth) / 2;
  const viewBox = `0 0 ${sqSize} ${sqSize}`;
  const dashArray = radius * Math.PI * 2;
  
  // Create a horseshoe effect by leaving a small gap at the bottom
  const circleDashOffset = dashArray * 0.25; 
  const progressDashOffset = dashArray - ((dashArray - circleDashOffset) * percentage) / 100;

  return (
    <div className="flex items-center space-x-8">
      <div className="relative flex flex-col items-center justify-center">
        <svg width={sqSize} height={sqSize} viewBox={viewBox} className="transform rotate-[135deg]">
          <circle
            className={`fill-none ${isLight ? 'stroke-slate-200' : 'stroke-blue-900/60'}`}
            cx={sqSize / 2}
            cy={sqSize / 2}
            r={radius}
            strokeWidth={strokeWidth}
            strokeDasharray={dashArray}
            strokeDashoffset={circleDashOffset}
            strokeLinecap="round"
          />
          <circle
            className={`fill-none transition-all duration-1000 ease-in-out ${isLight ? 'stroke-blue-500' : 'stroke-blue-500'}`}
            cx={sqSize / 2}
            cy={sqSize / 2}
            r={radius}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={dashArray}
            strokeDashoffset={progressDashOffset}
          />
        </svg>
        <div className={`absolute inset-0 flex items-center justify-center text-3xl font-medium ${isLight ? 'text-slate-900' : 'text-white'}`}>
          {percentage}%
        </div>
      </div>
      <div className={`text-xl font-medium tracking-wide ${isLight ? 'text-slate-900' : 'text-white'}`}>
        {label}
      </div>
    </div>
  );
}
