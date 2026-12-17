import type { ReactNode } from 'react';
import type { GameEvent } from '../engine/state';
import { GrantReveal } from './businessCase';
import { TaxBillDetail } from './tax';
import { VatChoiceDetail } from './vat';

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
    case 'taxDue':
    case 'taxPlan':
      return <TaxBillDetail event={event} />;
    case 'vatRegistered':
      return <VatChoiceDetail event={event} />;
    default:
      return null;
  }
}
