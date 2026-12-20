import type {LcdPageId, LiveTelemetry} from './types';

export const LCD_COLS = 16;

export const LCD_PAGES: {id: LcdPageId; label: string}[] = [
  {id: 'vi', label: 'V / I'},
  {id: 'power', label: 'Power'},
  {id: 'grid', label: 'Freq / PF'},
  {id: 'loads', label: 'Loads'},
  {id: 'status', label: 'Status'},
];

/**
 * Guarantees a string is strictly 16 ASCII-friendly cells wide.
 * Pads shorter strings with spaces and clips anything beyond 16 characters.
 */
export function padOrClip16(text: string): string {
  if (text.length >= LCD_COLS) {
    return text.slice(0, LCD_COLS);
  }
  return text.padEnd(LCD_COLS, ' ');
}

/**
 * Places `left` flush-left and `right` flush-right inside a 16-column LCD row.
 */
export function formatLcdRow(left: string, right: string): string {
  const safeRight = right.slice(0, LCD_COLS);
  const maxLeft = Math.max(0, LCD_COLS - safeRight.length - (safeRight.length > 0 ? 1 : 0));
  const safeLeft = left.slice(0, maxLeft);
  const gap = Math.max(0, LCD_COLS - safeLeft.length - safeRight.length);
  return padOrClip16(safeLeft + ' '.repeat(gap) + safeRight);
}

export function getLcdLines(
  page: LcdPageId,
  live: LiveTelemetry,
  isRunning: boolean,
  registrationConfirmed: boolean
): [string, string] {
  switch (page) {
    case 'vi':
      return [
        formatLcdRow('Voltage', `${live.voltage.toFixed(1)}V`),
        formatLcdRow('Current', `${live.current.toFixed(3)}A`),
      ];
    case 'power': {
      const powerText = live.power >= 1000 ? `${(live.power / 1000).toFixed(2)}kW` : `${live.power.toFixed(1)}W`;
      const energyDigits = live.energy >= 100 ? 1 : live.energy >= 10 ? 2 : 3;
      return [
        formatLcdRow('Power', powerText),
        formatLcdRow('Energy', `${live.energy.toFixed(energyDigits)}kWh`),
      ];
    }
    case 'grid':
      return [
        formatLcdRow('Freq', `${live.frequency.toFixed(1)}Hz`),
        formatLcdRow('PF', live.powerFactor.toFixed(2)),
      ];
    case 'loads': {
      const totalText = live.power >= 1000 ? `${(live.power / 1000).toFixed(2)}kW` : `${live.power.toFixed(1)}W`;
      return [
        formatLcdRow('Loads:', `${live.activeLoadCount} ON`),
        formatLcdRow('Total', totalText),
      ];
    }
    case 'status':
      return [
        padOrClip16(isRunning ? 'State: RUNNING' : 'State: PAUSED'),
        padOrClip16(registrationConfirmed ? 'Reg: CONFIRMED' : 'Reg: PENDING'),
      ];
  }
}
