"""Offline deepfake recovery tests: no real images, accounts or provider calls."""
from io import BytesIO
import json
from types import SimpleNamespace
from unittest.mock import Mock

from fastapi.testclient import TestClient
from google.genai import errors
import httpx
from PIL import Image
import pytest

from app.deepfakeAI_analysis import service
from app.image_context_analysis import provider_execution
from app.main import app
from app.routers import deepfakeAI_analysis as router


DETECTOR = {"label": "Fake", "confidence": .9,
            "real_probability": .1, "fake_probability": .9}
VISUAL = {"assessment": "AI-generated/AI-deepfake", "agreement": "Agree",
          "visual_evidence": ["Distorted background lettering."],
          "reasoning": "Visible artifacts support this assessment.",
          "limitations": "This is an automated assessment, not proof."}


def unavailable():
    return errors.ServerError(503, {"error": {"code": 503, "status": "UNAVAILABLE"}},
                              httpx.Response(503))


def providers(monkeypatch, outcomes):
    detector = Mock(return_value=DETECTOR)
    call = Mock(side_effect=outcomes)
    monkeypatch.setattr(service, 'score_deepfakeAI', detector)
    monkeypatch.setattr(service, 'client', SimpleNamespace(models=SimpleNamespace(generate_content=call)))
    monkeypatch.setattr(provider_execution, 'sleep', lambda _: None)
    return detector, call


def response():
    return SimpleNamespace(text=json.dumps(VISUAL))


def test_temporary_visual_failure_retries_only_the_provider(monkeypatch):
    detector, call = providers(monkeypatch, [unavailable(), response()])
    result = service.analyse_deepfakeAI(Image.new('RGB', (32, 32)))
    assert result['label'] == 'Fake'
    assert detector.call_count == 1
    assert call.call_count == 2
    for request in call.call_args_list:
        assert request.kwargs['config'].http_options.timeout <= 45000
        assert request.kwargs['config'].http_options.retry_options.attempts == 1


def test_persistent_failure_stops_after_two_retries(monkeypatch):
    detector, call = providers(monkeypatch, [unavailable(), unavailable(), unavailable()])
    with pytest.raises(errors.ServerError):
        service.analyse_deepfakeAI(Image.new('RGB', (32, 32)))
    assert detector.call_count == 1
    assert call.call_count == 3


def test_invalid_credentials_are_not_retried(monkeypatch):
    error = errors.ClientError(400, {'error': {'code': 400, 'message': 'Invalid key'}})
    _, call = providers(monkeypatch, [error])
    with pytest.raises(errors.ClientError):
        service.analyse_deepfakeAI(Image.new('RGB', (32, 32)))
    assert call.call_count == 1


def test_provider_recovery_saves_one_result_and_charges_once(signed_analysis, monkeypatch):
    store, identity = signed_analysis
    uid = identity['user'].uid
    store.documents['users', uid]['role'] = 'premium'
    monkeypatch.setattr(router, 'get_analysis_store', lambda: store)
    monkeypatch.setenv('SAVE_ANALYSIS_IMAGES', '0')
    detector, call = providers(monkeypatch, [unavailable(), unavailable(), response()])
    image = BytesIO()
    Image.new('RGB', (32, 32)).save(image, format='PNG')
    client = TestClient(app)
    def post():
        return client.post('/analysis/deepfakeAI',
            files={'image': ('demo.png', image.getvalue(), 'image/png')},
            headers={'Idempotency-Key': 'deepfake-recovery'})
    first, replay = post(), post()
    assert first.status_code == replay.status_code == 200
    assert first.json() == replay.json()
    assert detector.call_count == 1
    assert call.call_count == 3
    assert store.documents['usage_allowances', uid]['successful_submissions'] == 1


def test_exhausted_provider_failure_preserves_allowance_and_logs_safe_category(signed_analysis, monkeypatch, caplog):
    store, identity = signed_analysis
    uid = identity['user'].uid
    store.documents['users', uid]['role'] = 'premium'
    monkeypatch.setattr(router, 'get_analysis_store', lambda: store)
    _, call = providers(monkeypatch, [unavailable(), unavailable(), unavailable()])
    image = BytesIO()
    Image.new('RGB', (32, 32)).save(image, format='PNG')
    result = TestClient(app).post('/analysis/deepfakeAI',
        files={'image': ('demo.png', image.getvalue(), 'image/png')})
    assert result.status_code == 503
    assert 'temporarily unavailable' in result.json()['detail']['message']
    assert 'No check was used' in result.json()['detail']['message']
    assert call.call_count == 3
    assert store.documents['usage_allowances', uid]['successful_submissions'] == 0
    assert 'error_type=ServerError provider_status=503' in caplog.text
    failed = [value for (collection, _), value in store.documents.items()
              if collection == 'analysis_results']
    assert len(failed) == 1
    assert failed[0]['processing_status'] == 'failed'


def test_backoff_recovers_on_third_attempt_without_repeating_detector(monkeypatch, caplog):
    import logging
    caplog.set_level(logging.INFO, logger='uvicorn.error.image_provider')
    detector, call = providers(monkeypatch, [unavailable(), unavailable(), response()])
    sleeps = []
    monkeypatch.setattr(provider_execution, 'sleep', sleeps.append)
    monkeypatch.setattr(provider_execution.random, 'uniform', lambda *_: 0.0)
    result = service.analyse_deepfakeAI(Image.new('RGB', (32, 32)))
    assert result['label'] == 'Fake'
    assert sleeps == [2.0, 5.0]
    assert detector.call_count == 1 and call.call_count == 3
    assert 'attempt=1 max_attempts=3 outcome=retrying provider_status=503' in caplog.text
    assert 'attempt=2 max_attempts=3 outcome=retrying provider_status=503' in caplog.text
    assert 'attempt=3 max_attempts=3 outcome=success provider_status=200' in caplog.text
    assert 'recovered=True' in caplog.text


def test_deepfake_honours_retry_after_without_exceeding_deadline(monkeypatch):
    error = errors.ServerError(503, {'error': {'code': 503}},
                              httpx.Response(503, headers={'Retry-After': '7'}))
    detector, call = providers(monkeypatch, [error, response()])
    sleeps = []
    monkeypatch.setattr(provider_execution, 'sleep', sleeps.append)
    assert service.analyse_deepfakeAI(Image.new('RGB', (32, 32)))['label'] == 'Fake'
    assert sleeps == [7.0] and detector.call_count == 1 and call.call_count == 2


def test_deepfake_does_not_wait_past_remaining_deadline(monkeypatch, caplog):
    detector, call = providers(monkeypatch, [unavailable()])
    monkeypatch.setattr(provider_execution, 'monotonic', lambda: 100.0)
    with provider_execution.provider_budget(provider_execution.ProviderBudget(deadline=102.0)):
        with pytest.raises(errors.ServerError):
            service.analyse_deepfakeAI(Image.new('RGB', (32, 32)))
    assert detector.call_count == call.call_count == 1
    assert 'stop_reason=deadline' in caplog.text


def test_provider_logs_do_not_include_images_prompts_or_error_messages(monkeypatch, caplog):
    private = 'private-image-and-key-must-not-be-logged'
    error = errors.ServerError(503, {'error': {'code': 503, 'message': private}})
    providers(monkeypatch, [error, error, error])
    with pytest.raises(errors.ServerError):
        service.analyse_deepfakeAI(Image.new('RGB', (32, 32)))
    assert private not in caplog.text
    assert 'stop_reason=attempt_limit' in caplog.text


def test_known_ai_image_disagreement_keeps_observations_without_fabricating_final_scores():
    detector = {'label': 'Real', 'confidence': .962,
                'real_probability': .962, 'fake_probability': .038}
    visual = {**VISUAL, 'agreement': 'Disagree'}
    result = service.final_result(detector, visual)
    assert result['label'] == 'Uncertain'
    assert result['real_probability'] is result['fake_probability'] is None
    assert result['explanation']['visual_evidence'] == visual['visual_evidence']
    assert 'AI-generated' in result['explanation']['reasoning']
    assert visual['reasoning'] in result['explanation']['reasoning']
