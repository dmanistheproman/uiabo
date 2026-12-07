import { factualVerdicts } from './webResearch.js';

const meanings = {
  true: 'The evidence directly supports the main factual message.',
  likely_true: 'The evidence supports the message, with some qualifications.',
  mixed: 'Relevant evidence disagrees about the same important part of the message.',
  likely_false: 'The evidence weighs against an important part of the message.',
  false: 'The evidence directly contradicts an important part of the message.',
  insufficient_evidence: 'We could not find enough relevant evidence to assess the message.',
  not_checkable: 'There is no factual statement here that we can verify.',
};
const appearances = {
  positive: { icon: 'check-circle', color: '#17613B', backgroundColor: '#EAF5EE' },
  negative: { icon: 'alert-triangle', color: '#9B2727', backgroundColor: '#FCEDEA' },
  caution: { icon: 'help-circle', color: '#7A4D00', backgroundColor: '#FFF4D6' },
  neutral: { icon: 'message-circle', color: '#0B3C68', backgroundColor: '#EAF2F8' },
};

export function imageContextVerdict(result) {
  if (result?.input_type !== 'image_context') return null;
  if (result.processing_status === 'failed') return {
    title: 'We could not finish this check', outcome: 'failed', tone: 'negative',
    message: result.message || 'Please try again. This failed check used no allowance.',
    ...appearances.negative,
  };
  // Stored caution is not evidence of either a contradiction or a genuine conflict.
  if (!result.verdict && result.concern_label === 'Needs Caution') return {
    title: 'Needs more verification', outcome: 'insufficient_evidence', tone: 'caution',
    message: 'This earlier check did not reach a clear verdict. Check the image again for an updated assessment.',
    ...appearances.caution,
  };
  const code = result.verdict || {
    'Low Concern': 'likely_true', 'High Concern': 'likely_false',
    'Not Enough Information': 'insufficient_evidence',
  }[result.concern_label];
  const verdict = Object.hasOwn(factualVerdicts, code) ? code : 'insufficient_evidence';
  const presentation = factualVerdicts[verdict];
  return { ...presentation, verdict, message: meanings[verdict], ...appearances[presentation.tone] };
}
