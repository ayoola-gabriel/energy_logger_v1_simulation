import {Sun, Moon, RotateCw} from 'lucide-react';
import {LCD_COLS, LCD_PAGES, getLcdLines} from '../lib/lcd';
import type {LcdPageId, LiveTelemetry} from '../lib/types';

interface LcdDisplayProps {
  page: LcdPageId;
  onSelectPage: (page: LcdPageId) => void;
  autoRotate: boolean;
  onToggleAutoRotate: () => void;
  backlightOn: boolean;
  onToggleBacklight: () => void;
  live: LiveTelemetry;
  isRunning: boolean;
  registrationConfirmed: boolean;
}

export function LcdDisplay({
  page,
  onSelectPage,
  autoRotate,
  onToggleAutoRotate,
  backlightOn,
  onToggleBacklight,
  live,
  isRunning,
  registrationConfirmed,
}: LcdDisplayProps) {
  const [row1, row2] = getLcdLines(page, live, isRunning, registrationConfirmed);
  const rows = [row1, row2];
  const activePageIndex = LCD_PAGES.findIndex((p) => p.id === page) + 1;

  return (
    <div className="rounded-xl bg-[#182126] p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#94A3B8]">
        <div className="flex items-center gap-2 font-mono tabular-nums">
          <span>16×2 LCD</span>
          <span aria-hidden="true">·</span>
          <span>
            Page {activePageIndex}/{LCD_PAGES.length}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleAutoRotate}
            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14B8A6] ${
              autoRotate
                ? 'border-[#14B8A6]/60 bg-[#0F766E]/30 text-[#CCFBF1]'
                : 'border-[#334155] bg-transparent text-[#CBD5E1] hover:bg-[#233037]'
            }`}
          >
            <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
            {autoRotate ? 'Auto-rotate on' : 'Auto-rotate off'}
          </button>
          <button
            type="button"
            onClick={onToggleBacklight}
            aria-label={backlightOn ? 'Turn LCD backlight off' : 'Turn LCD backlight on'}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[#334155] bg-transparent px-2.5 py-1 text-xs font-medium text-[#CBD5E1] transition-colors hover:bg-[#233037] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14B8A6]"
          >
            {backlightOn ? (
              <Sun className="h-3.5 w-3.5 text-[#D9F99D]" aria-hidden="true" />
            ) : (
              <Moon className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{backlightOn ? 'Backlight' : 'Dim'}</span>
          </button>
        </div>
      </div>

      {/* Physical recessed LCD bezel */}
      <div className="rounded-lg border-4 border-[#0E1418] bg-[#10171B] p-2 sm:p-3">
        <div
          className={`rounded px-2 py-2.5 sm:px-3 sm:py-3.5 transition-colors duration-200 ${
            backlightOn ? 'lcd-glass-on' : 'lcd-glass-off'
          }`}
          role="img"
          aria-label={`Simulated 16 by 2 LCD display. Row 1: ${row1.trim()}. Row 2: ${row2.trim()}.`}
        >
          <div className="space-y-1.5 sm:space-y-2">
            {rows.map((rowText, rowIdx) => (
              <div
                key={rowIdx}
                className="grid gap-[2px] sm:gap-[3px]"
                style={{gridTemplateColumns: `repeat(${LCD_COLS}, minmax(0, 1fr))`}}
              >
                {Array.from({length: LCD_COLS}, (_, colIdx) => {
                  const char = rowText[colIdx] ?? ' ';
                  return (
                    <span
                      key={colIdx}
                      className="lcd-cell h-8 text-[14px] sm:h-11 sm:text-[22px] md:text-[24px]"
                    >
                      {char === ' ' ? '\u00A0' : char}
                    </span>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Hardware page selector buttons */}
      <div className="mt-3 flex flex-wrap items-center gap-1.5" role="tablist" aria-label="LCD pages">
        {LCD_PAGES.map((item) => {
          const active = item.id === page;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSelectPage(item.id)}
              className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14B8A6] ${
                active
                  ? 'bg-[#0F766E] text-white'
                  : 'bg-[#233037] text-[#CBD5E1] hover:bg-[#2E3E47] hover:text-white'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
