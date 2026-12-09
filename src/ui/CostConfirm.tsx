import type { NeedsConfirm } from '../data/aiApi';

/** What one request costs, roughly: Claude Opus 5.5 reading the snapshot of their finances and answering. */
export const COST_PER_REQUEST = 'about 5–20¢';

/** "Before we continue": shown near or past the daily Claude limit. The request goes ahead only on Continue. */
export default function CostConfirm({ need, onContinue, onCancel }: { need: NeedsConfirm; onContinue: () => void; onCancel: () => void }) {
  return (
    <div className="cost-confirm" role="alertdialog" aria-labelledby="cost-confirm-title">
      <strong id="cost-confirm-title">Before we continue</strong>
      <p className="small">
        {need.stage === 'near'
          ? `You've used ${need.count} of today's ${need.limit} Claude requests. `
          : `You're past ${need.limit} Claude requests today (${need.count} so far). `}
        Each one costs {COST_PER_REQUEST} in Anthropic API fees, more for long chats, billed to the account the app's API key belongs to.
        {need.stage === 'near' ? ` You'll be asked again past ${need.limit}.` : ' You won’t be asked again today.'}
      </p>
      <div className="row-buttons">
        <button type="button" onClick={onContinue}>Continue</button>
        <button type="button" className="ghost" onClick={onCancel}>Not now</button>
      </div>
    </div>
  );
}
