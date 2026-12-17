import type { ReactNode } from 'react';
import type { GameEvent } from '../engine/state';
import { BankDecision } from './bank';
import { GrantReveal } from './businessCase';

/**
 * Extra content for a full pop-up, shown under the event's body in `EventModal`: a chart,
 * a reveal, a spec sheet. Add one case per event kind that needs more than words; put the
 * component itself in its system's UI file.
 */
export function MomentDetail({ event }: { event: GameEvent }): ReactNode {
  switch (event.kind) {
    case 'grantApproved':
    case 'grantRejected':
      return <GrantReveal event={event} />;
    case 'bankOffer':
    case 'bankRejected':
      return <BankDecision event={event} />;
    default:
      return null;
  }
}
