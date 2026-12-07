"""Offline regressions for grounded citations and bounded provider recovery."""

from copy import deepcopy
from io import BytesIO
import json
from types import SimpleNamespace
from unittest.mock import Mock

from fastapi.testclient import TestClient
from google import genai
from google.genai import errors, types
import httpx
from PIL import Image
import pytest

from app.image_context_analysis import analysis_service, extraction_service, provider_execution
from app.main import app
from app.routers import image_context_analysis as router


SOURCES = [{
    "title": "Recorded source", "url": "https://example.org/original",
    "content": "The library event starts at 6pm. Admission is free.",
}]
EXTRACTION = {"extracted_caption": "The library event starts at 6pm.",
              "main_claim": "The library event starts at 6pm."}
ASSESSMENT = {
    "concern_label": "Low Concern", "explanation": "The supplied source supports the caption.",
    "evidence_links": [{"excerpt_id": "source-1-excerpt-1", "relationship": "supports",
                        "summary": "The event starts at the stated time."}],
}


def response(payload):
    return SimpleNamespace(text=json.dumps(payload))


def unavailable(retry_after=None):
    headers = {"Retry-After": retry_after} if retry_after else {}
    return errors.ServerError(503, {"error": {"code": 503, "status": "UNAVAILABLE"}},
                              httpx.Response(503, headers=headers))


@pytest.fixture
def fake_clock(monkeypatch):
    now = [100.0]
    sleeps = []
    monkeypatch.setattr(provider_execution, "monotonic", lambda: now[0])
    def sleep(seconds):
        sleeps.append(seconds)
        now[0] += seconds
    monkeypatch.setattr(provider_execution, "sleep", sleep)
    monkeypatch.setattr(provider_execution.random, "uniform", lambda *_: 0.0)
    return now, sleeps


def providers(monkeypatch, outcomes):
    call = Mock(side_effect=outcomes)
    client = SimpleNamespace(models=SimpleNamespace(generate_content=call))
    monkeypatch.setattr(analysis_service, "client", client)
    monkeypatch.setattr(analysis_service, "GEMINI_API_KEY", "offline-test-key")
    monkeypatch.setattr(extraction_service, "client", client)
    monkeypatch.setattr(extraction_service, "API_KEY", "offline-test-key")
    search = Mock(return_value=deepcopy(SOURCES))
    monkeypatch.setattr(analysis_service, "_search_tavily", search)
    return call, search


def assess():
    return analysis_service.analyse_image_context(
        Image.new("RGB", (32, 32)), EXTRACTION["extracted_caption"],
        EXTRACTION["main_claim"], "screenshot.png",
    )


def post(client, caption=""):
    data = BytesIO()
    Image.new("RGB", (32, 32)).save(data, format="PNG")
    return client.post("/analysis/image-context",
                       files={"image": ("screenshot.png", data.getvalue(), "image/png")},
                       data={"caption": caption}, headers={"Idempotency-Key": "recovery-test"})


def route_store(signed_analysis, monkeypatch):
    store, identity = signed_analysis
    uid = identity["user"].uid
    store.documents["users", uid]["role"] = "premium"
    monkeypatch.setattr(router, "get_analysis_store", lambda: store)
    monkeypatch.setenv("SAVE_ANALYSIS_IMAGES", "0")
    return store, uid


def test_excerpt_selection_inserts_only_original_source_fields(monkeypatch):
    call, _ = providers(monkeypatch, [response(ASSESSMENT)])
    result = assess()
    assert result["evidence_links"] == [{
        "title": SOURCES[0]["title"], "url": SOURCES[0]["url"],
        "quote": SOURCES[0]["content"], "relationship": "supports",
        "summary": ASSESSMENT["evidence_links"][0]["summary"],
    }]
    assert "excerpt_id" not in result["evidence_links"][0]
    assert '"excerpt_id": "source-1-excerpt-1"' in call.call_args.kwargs["contents"][1]


def test_long_unicode_source_excerpts_remain_exact_slices():
    source = {**SOURCES[0], "content": ("A café opens at 6pm.\n" * 120) + "Last full sentence."}
    evidence, excerpts = analysis_service._numbered_excerpts([source])
    assert len(excerpts) > 1
    assert len(evidence[0]["excerpts"]) == len(excerpts)
    assert all(10 <= len(item["quote"]) <= 1000 and item["quote"] in source["content"]
               for item in excerpts.values())


@pytest.mark.parametrize("change", [
    {"excerpt_id": "source-99-excerpt-1"},
    {"url": "https://example.org/invented"},
    {"quote": "The model invented this quotation."},
])
def test_unknown_or_overridden_excerpt_fails_closed(monkeypatch, change):
    invalid = deepcopy(ASSESSMENT)
    invalid["evidence_links"][0].update(change)
    call, _ = providers(monkeypatch, [response(invalid), response(invalid)])
    with pytest.raises(ValueError):
        assess()
    assert call.call_count <= 2


def test_bad_legacy_quote_gets_one_correction_using_same_evidence(monkeypatch):
    invalid = deepcopy(ASSESSMENT)
    invalid["evidence_links"] = [{"url": SOURCES[0]["url"], "relationship": "supports",
                                  "summary": "An assertion.", "quote": "Invented quotation."}]
    call, search = providers(monkeypatch, [response(invalid), response(ASSESSMENT)])
    result = assess()
    assert result["evidence_links"][0]["quote"] == SOURCES[0]["content"]
    assert search.call_count == 1
    assert call.call_count == 2
    assert call.call_args_list[0].kwargs["contents"] == call.call_args_list[1].kwargs["contents"][:3]


@pytest.mark.parametrize("label", ["Low Concern", "High Concern"])
def test_directional_labels_still_require_matching_grounded_evidence(monkeypatch, label):
    invalid = {**ASSESSMENT, "concern_label": label, "evidence_links": []}
    providers(monkeypatch, [response(invalid)])
    result = assess()
    assert result["concern_label"] == "Not Enough Information"
    assert result["evidence_links"] == []


def test_analysis_503_retries_only_failed_stage_and_charges_once(signed_analysis, monkeypatch, fake_clock):
    store, uid = route_store(signed_analysis, monkeypatch)
    call, search = providers(monkeypatch, [response(EXTRACTION), unavailable(), response(ASSESSMENT)])
    with TestClient(app) as client:
        first = post(client)
        replay = post(client)
    assert first.status_code == replay.status_code == 200
    assert first.json()["result_id"] == replay.json()["result_id"]
    assert call.call_count == 3
    assert search.call_count == 1
    assert store.documents["usage_allowances", uid]["successful_submissions"] == 1
    assert fake_clock[1] == [1.0]
    assert all(item.kwargs["config"].http_options.retry_options.attempts == 1
               for item in call.call_args_list)


def test_caption_503_recovers_before_one_search(signed_analysis, monkeypatch, fake_clock):
    store, uid = route_store(signed_analysis, monkeypatch)
    call, search = providers(monkeypatch, [unavailable(), response(EXTRACTION), response(ASSESSMENT)])
    with TestClient(app) as client:
        result = post(client)
    assert result.status_code == 200
    assert call.call_count == 3
    assert search.call_count == 1
    assert store.documents["usage_allowances", uid]["successful_submissions"] == 1


@pytest.mark.parametrize("outcomes,caption,expected_calls,expected_searches", [
    ([unavailable(), unavailable()], "", 2, 0),
    ([response(EXTRACTION), unavailable(), unavailable()], "", 3, 1),
    ([unavailable(), response(EXTRACTION), unavailable()], "", 3, 1),
    ([unavailable(), unavailable()], "A typed caption", 2, 0),
])
def test_exhausted_transient_retries_never_charge_or_complete(
        signed_analysis, monkeypatch, fake_clock, outcomes, caption, expected_calls, expected_searches):
    store, uid = route_store(signed_analysis, monkeypatch)
    call, search = providers(monkeypatch, outcomes)
    with TestClient(app) as client:
        result = post(client, caption)
    assert result.status_code == 503
    assert call.call_count == expected_calls
    assert search.call_count == expected_searches
    assert store.documents["usage_allowances", uid]["successful_submissions"] == 0
    records = [value for value in store.documents.values() if value.get("input_type") == "image_context"]
    assert records and all(value.get("processing_status") == "failed" for value in records)


def test_correction_and_transport_retries_share_three_call_budget(signed_analysis, monkeypatch, fake_clock):
    store, uid = route_store(signed_analysis, monkeypatch)
    invalid = deepcopy(ASSESSMENT)
    invalid["evidence_links"][0]["excerpt_id"] = "invented-id"
    call, search = providers(monkeypatch, [response(EXTRACTION), response(invalid), unavailable()])
    with TestClient(app) as client:
        result = post(client)
    assert result.status_code == 503
    assert call.call_count == 3
    assert search.call_count == 1
    assert fake_clock[1] == []
    assert store.documents["usage_allowances", uid]["successful_submissions"] == 0


def test_nontransient_error_is_not_retried(monkeypatch, fake_clock):
    call, _ = providers(monkeypatch, [errors.ClientError(400, {"error": {"code": 400}})])
    with pytest.raises(errors.ClientError):
        assess()
    assert call.call_count == 1
    assert fake_clock[1] == []


def test_retry_after_is_honoured(monkeypatch, fake_clock):
    call, _ = providers(monkeypatch, [unavailable("3"), response(ASSESSMENT)])
    assert assess()["concern_label"] == "Low Concern"
    assert fake_clock[1] == [3.0]
    assert call.call_count == 2


@pytest.mark.parametrize("recovers", [True, False])
def test_real_sdk_transport_does_not_multiply_retries(fake_clock, recovers):
    requests = []
    def transport(request):
        requests.append(request)
        if recovers and len(requests) == 2:
            return httpx.Response(200, json={"candidates": [{"content": {
                "role": "model", "parts": [{"text": json.dumps(ASSESSMENT)}],
            }}]})
        return httpx.Response(503, headers={"Retry-After": "2"},
                              json={"error": {"code": 503, "status": "UNAVAILABLE"}})

    with httpx.Client(transport=httpx.MockTransport(transport)) as http_client:
        with genai.Client(api_key="offline-test-key", http_options=types.HttpOptions(
            httpx_client=http_client, retry_options=types.HttpRetryOptions(attempts=5),
        )) as sdk_client:
            if recovers:
                result = provider_execution.generate_content(sdk_client, model="offline-model", contents=["test"])
                assert json.loads(result.text) == ASSESSMENT
            else:
                with pytest.raises(errors.ServerError):
                    provider_execution.generate_content(sdk_client, model="offline-model", contents=["test"])
    assert len(requests) == 2
    assert fake_clock[1] == [2.0]
    assert all(request.extensions["timeout"]["read"] == 45.0 for request in requests)


@pytest.mark.parametrize("recovers", [True, False])
def test_deepfake_backoff_keeps_real_sdk_to_three_requests(fake_clock, recovers):
    requests = []
    def transport(request):
        requests.append(request)
        if recovers and len(requests) == 3:
            return httpx.Response(200, json={"candidates": [{"content": {
                "role": "model", "parts": [{"text": json.dumps(ASSESSMENT)}],
            }}]})
        return httpx.Response(503, json={"error": {"code": 503, "status": "UNAVAILABLE"}})
    with httpx.Client(transport=httpx.MockTransport(transport)) as http_client:
        with genai.Client(api_key="offline-test-key", http_options=types.HttpOptions(
            httpx_client=http_client, retry_options=types.HttpRetryOptions(attempts=5),
        )) as sdk_client:
            kwargs = dict(model="offline-model", contents=["test"], retry_delays=(2.0, 5.0),
                          operation="deepfake_visual_review")
            if recovers:
                result = provider_execution.generate_content(sdk_client, **kwargs)
                assert json.loads(result.text) == ASSESSMENT
            else:
                with pytest.raises(errors.ServerError):
                    provider_execution.generate_content(sdk_client, **kwargs)
    assert len(requests) == 3
    assert fake_clock[1] == [2.0, 5.0]


@pytest.mark.parametrize("retry_after,remaining", [("300", 180), ("5", 5)])
def test_retry_wait_cannot_exceed_budget(monkeypatch, fake_clock, retry_after, remaining):
    call, _ = providers(monkeypatch, [unavailable(retry_after)])
    with provider_execution.provider_budget(provider_execution.ProviderBudget(deadline=100 + remaining)):
        with pytest.raises(errors.ServerError):
            assess()
    assert call.call_count == 1
    assert fake_clock[1] == []


def test_gemini_timeout_uses_remaining_deadline(monkeypatch, fake_clock):
    call, _ = providers(monkeypatch, [response(ASSESSMENT)])
    with provider_execution.provider_budget(provider_execution.ProviderBudget(deadline=107.0)):
        assess()
    assert call.call_args.kwargs["config"].http_options.timeout == 7000


def test_tavily_timeout_is_clipped_before_request(monkeypatch, fake_clock):
    monkeypatch.setattr(analysis_service, "TAVILY_API_KEY", "offline-test-key")
    http_client = Mock()
    http_client.__enter__ = Mock(return_value=http_client)
    http_client.__exit__ = Mock(return_value=None)
    http_client.post.return_value = httpx.Response(200, json={"results": SOURCES},
                                                  request=httpx.Request("POST", "https://example.org"))
    factory = Mock(return_value=http_client)
    monkeypatch.setattr(analysis_service.httpx, "Client", factory)
    with provider_execution.provider_budget(provider_execution.ProviderBudget(deadline=107.0)):
        analysis_service._search_tavily("claim")
    assert factory.call_args.kwargs["timeout"] == 7.0


def test_expired_search_cannot_start_gemini(monkeypatch, fake_clock):
    call, _ = providers(monkeypatch, [])
    def slow_search(_):
        fake_clock[0][0] += 181
        return SOURCES
    monkeypatch.setattr(analysis_service, "_search_tavily", slow_search)
    with pytest.raises(TimeoutError):
        assess()
    call.assert_not_called()


def test_late_provider_response_cannot_start_next_stage_or_charge(signed_analysis, monkeypatch, fake_clock):
    store, uid = route_store(signed_analysis, monkeypatch)
    call, search = providers(monkeypatch, [])
    def late_response(**_):
        fake_clock[0][0] += 181
        return response(EXTRACTION)
    call.side_effect = late_response
    with TestClient(app) as client:
        result = post(client)
    assert result.status_code == 504
    assert call.call_count == 1
    search.assert_not_called()
    assert store.documents["usage_allowances", uid]["successful_submissions"] == 0
