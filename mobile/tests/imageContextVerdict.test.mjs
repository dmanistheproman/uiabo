import assert from 'node:assert/strict';
import test from 'node:test';
import { factualVerdicts } from '../src/utils/webResearch.js';
import { imageContextVerdict } from '../src/utils/imageContextVerdict.js';
import { assessmentLabel } from '../src/utils/assessment.js';
import { resultPresentation } from '../src/utils/resultPresentation.js';

for (const [verdict, shared] of Object.entries(factualVerdicts)) {
  test(`image history and detail use the same text verdict for ${verdict}`, () => {
    const result={input_type:'image_context',processing_status:'completed',verdict,concern_label:'Needs Caution'};
    assert.equal(imageContextVerdict(result).title,shared.title);
    assert.equal(assessmentLabel(result),shared.title);
    assert.equal(resultPresentation(result).title,shared.title);
    assert.equal(resultPresentation(result).outcome,shared.outcome);
  });
}
test('historical caution is not silently rewritten as misinformation or mixed evidence', () => {
  const result={input_type:'image_context',concern_label:'Needs Caution'};
  assert.equal(assessmentLabel(result),'Needs more verification');
  assert.equal(resultPresentation(result).outcome,'insufficient_evidence');
});
test('service failures override a stored verdict', () => {
  const result={input_type:'image_context',processing_status:'failed',verdict:'true'};
  assert.equal(imageContextVerdict(result).outcome,'failed');
});
test('unrecognised image verdicts never display a favourable verdict', () => {
  assert.equal(imageContextVerdict({input_type:'image_context',verdict:'unknown'}).title,'Not enough evidence');
});
