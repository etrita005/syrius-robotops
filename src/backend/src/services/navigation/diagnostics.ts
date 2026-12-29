import type { Action } from './types.js';

export type Failure = {
  pointId: string;
  pointName: string;
  round: number;
  cursor: number;
  attemptNumber: number;
  stage: string;
  source: string;
  code: string;
  message: string;
  retryable: boolean;
  at: number;
};
const reasons: Record<string, string> = {
  '9001': 'Behavior tree could not be loaded',
  '9002': 'Coordinate transform failed',
  '9003': 'Navigation timed out',
  '9004': 'Navigation canceled',
  ASSISTED_TELEOPS_ACTIVE: 'Assisted teleoperation is active',
  MANUAL_BRAKE_RELEASE_BUTTON_PRESSED: 'Manual brake release button pressed',
  PRECHECK_STATE_UNAVAILABLE: 'Precheck state unavailable',
  EMPTY_ROUTE: 'No valid route returned by Marie',
  ROUTE_UNAVAILABLE: 'Route service temporarily unavailable',
  ROUTE_TIMEOUT: 'Route request timed out',
  NO_PATH: 'No path to target',
};
export function safeReason(text: unknown) {
  if (typeof text !== 'string') return '';
  const value = text.replace(/[\x00-\x1f\x7f]/g, ' ').trim();
  if (/password|secret|token|authorization|bearer|api[_-]?key|:\/\/|stack trace|\bat .+\(.+:\d+:\d+\)/i.test(value))
    return '';
  return value.slice(0, 512);
}
// Error codes are local to each VRS result type.
export function actionFailure(action: Action, code: string) {
  let reasons: Record<string, string>;
  switch (action.kind) {
    case 'lift':
      reasons = { 2: 'Invalid lift pose', 3: 'Lift timed out', 4: 'Lift hardware failure' };
      break;
    case 'dock_to_cage':
    case 'dock_to_charger':
      reasons = {
        2: 'Dock not found in database',
        3: 'Invalid dock',
        4: 'Could not reach the staging pose',
        5: 'Failed to detect dock',
        6: 'Docking control failed',
        7: 'External notification missing',
      };
      break;
    case 'undock_from_cage':
    case 'undock_from_charging_station':
      reasons = { 2: 'Invalid dock', 3: 'Undocking control failed' };
      break;
  }
  return reasons[code] ?? 'Device reported failure without a detailed reason';
}

export function diagnose(code: string, detail?: string) {
  const text = safeReason(detail);
  const message =
    (text && text !== 'NavigateToPoseBehaviorResult failed' ? (reasons[text] ?? text) : undefined) ??
    reasons[code] ??
    (/^\d+$/.test(code) ? 'Device did not provide a detailed reason' : code.replaceAll('_', ' '));
  const retryable =
    ['ROUTE_TIMEOUT', 'ROUTE_UNAVAILABLE', 'NO_PATH', '9003'].includes(code) ||
    (code === '9000' &&
      ([
        'ComputePathThroughPoses produced no valid path',
        'Timed out waiting for global CSpace',
        'ROUTE_REPLAN_REQUIRED',
      ].includes(text) ||
        /^cannot found path, route index: \d+$/.test(text)));
  return { message, retryable };
}
