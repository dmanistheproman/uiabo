import json
from types import SimpleNamespace
import httpx
import pytest
from app.image_context_analysis import analysis_service as service
from app.pipeline.shared.web_research import VERDICT_PRESENTATION
from app.portal.service import result_label

SOURCES = [
    {'title':'Health guidance','url':'https://www.who.int/example',
     'content':'Staying hydrated is important for overall health, but it does not prevent coronavirus infection.'},
    {'title':'Other source','url':'https://example.org/other',
     'content':'The supplied event announcement confirms that the event starts at 6pm.'},
]

def validate(verdict, relationships):
    payload={'verdict':verdict,'explanation':'The cited evidence addresses the main factual allegation.',
             'evidence_links':[{'excerpt_id':f'source-{i+1}-excerpt-1',
                 'relationship':stance,'summary':'This passage addresses the checked assertion.'}
                 for i,stance in enumerate(relationships)]}
    _,excerpts=service._numbered_excerpts(SOURCES)
    return service._validate_analysis_response(SimpleNamespace(text=json.dumps(payload)),
        SOURCES,excerpts,'message.png','A readable factual message.')

@pytest.mark.parametrize('verdict,relationships',[
    ('true',['supports']),('likely_true',['supports']),
    ('likely_false',['contradicts']),('false',['contradicts']),
    ('mixed',['supports','contradicts']),('insufficient_evidence',[]),('not_checkable',[]),
])
def test_image_and_text_use_identical_factual_verdict_meanings(verdict,relationships):
    result=validate(verdict,relationships)
    assert result['verdict']==verdict
    assert result['concern_label']==VERDICT_PRESENTATION[verdict][1]
    assert result_label({'input_type':'image_context',**result})==VERDICT_PRESENTATION[verdict][3]
    assert result_label({'input_type':'text','research_assessment':{'verdict':verdict}})==VERDICT_PRESENTATION[verdict][3]
    assert 'misinformation_risk_score' not in result

@pytest.mark.parametrize('verdict',['likely_false','false'])
def test_topic_context_cannot_be_promoted_to_misinformation(verdict):
    result=validate(verdict,['context'])
    assert result['verdict']=='insufficient_evidence'

def test_supported_contradiction_can_produce_misinformation_with_qualifications():
    result=validate('likely_false',['contradicts'])
    assert result['verdict']=='likely_false'
    assert result['evidence_links'][0]['quote']==SOURCES[0]['content']

def test_mixed_requires_evidence_in_both_directions():
    with pytest.raises(service.EvidenceGroundingError):validate('mixed',['context'])

def test_search_runs_independent_verification_and_deduplicates_sources(monkeypatch):
    requests=[]
    original=httpx.Client
    def respond(request):
        payload=json.loads(request.content);requests.append(payload)
        return httpx.Response(200,json={'results':[SOURCES[0]] if len(requests)==1 else SOURCES})
    monkeypatch.setattr(service,'TAVILY_API_KEY','offline-key')
    monkeypatch.setattr(service.httpx,'Client',lambda **kwargs: original(transport=httpx.MockTransport(respond)))
    results=service._search_tavily('Keeping a moist throat prevents infection within 10 minutes.')
    assert len(requests)==2
    assert requests[0]['search_depth']=='basic'
    assert requests[1]['search_depth']=='advanced'
    assert 'fact check' in requests[1]['query']
    assert len(results)==2
    assert [source['url'] for source in results]==[source['url'] for source in SOURCES]
