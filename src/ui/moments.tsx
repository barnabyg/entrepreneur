import type { ReactNode } from 'react';
import type { GameEvent } from '../engine/state';
import { BankDecision } from './bank';
import { AngelCheckpointDetail, RivalDetail } from './funding';
import { ToolingReveal } from './manufacturing';
import { GrantReveal } from './businessCase';
import { TaxBillDetail, TaxPaidDetail } from './tax';
import { VatChoiceDetail } from './vat';
import { HelperDetail, MarketplaceDetail, UpgradeDetail, UpgradeReadyDetail } from './growth';

/**
 * Extra content for a full pop-up, shown under the event's body in `EventModal`: a chart,
 * a reveal, a spec sheet. Add one case per event kind that needs more than words; put the
 * component itself in its system's UI file.
 */
export function MomentDetail({ event }: { event: GameEvent }): ReactNode {
  switch (event.kind) {
    case 'toolingReady':
      return <ToolingReveal event={event} />;
    case 'grantApproved':
    case 'grantRejected':
      return <GrantReveal event={event} />;
    case 'bankOffer':
    case 'bankRejected':
      return <BankDecision event={event} />;
    case 'angelRejected':
      return <GrantReveal event={event} judge="Marta" />;
    case 'taxDue':
    case 'taxPlan':
      return <TaxBillDetail event={event} />;
    case 'taxPaid':
      return <TaxPaidDetail event={event} />;
    case 'rivalLaunch':
      return <RivalDetail event={event} />;
    case 'angelCheckpoint':
      return <AngelCheckpointDetail event={event} />;
    case 'vatRegistered':
      return <VatChoiceDetail event={event} />;
    case 'upgradeOffer':
      return <UpgradeDetail event={event} />;
    case 'upgradeReady':
      return <UpgradeReadyDetail event={event} />;
    case 'helperOffer':
      return <HelperDetail event={event} />;
    case 'marketplaceOffer':
      return <MarketplaceDetail event={event} />;
    default:
      return null;
  }
}
