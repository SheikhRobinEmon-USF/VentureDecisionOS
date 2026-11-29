"""Provider adapters against protocol-faithful mocks of the Ollama and OpenRouter HTTP APIs.

These do not prove a real model works; they prove request shape, availability checks, schema
validation and failure handling. A real Ollama run is part of the manual acceptance walkthrough.
"""

import json

import httpx
import pytest

from venture_os.config import Settings
from venture_os.providers.llm import HostedProvider, OllamaProvider, ProviderOutputInvalid, ProviderUnavailable
from venture_os.schemas.review import ReviewOutput
from venture_os.services.review_runner import run_reviewer

GOOD = {
    "verdicts": [{"claim_id": "c1", "verdict": "SUPPORTED", "evidence_ids": ["e1"], "rationale": "ok"}],
    "limitations": "",
}
BUNDLE = {
    "claims": [
        {
            "id": "c1",
            "text": "t",
            "state": "VERIFIED",
            "evidence_ids": ["e1"],
            "material": True,
            "critical": False,
            "weight": 1,
        }
    ],
    "evidence": [{"id": "e1", "excerpt": "x"}],
}


def ollama_mock(content: str, installed=("qwen3:4b",), seen=None):
    def handler(req: httpx.Request) -> httpx.Response:
        if req.url.path == "/api/tags":
            return httpx.Response(
                200, json={"models": [{"name": m, "model": m, "digest": "sha256:abc"} for m in installed]}
            )
        if req.url.path == "/api/show":
            return httpx.Response(200, json={"details": {"family": "qwen3", "families": ["qwen3"]}})
        if req.url.path == "/api/chat":
            body = json.loads(req.content)
            if seen is not None:
                seen.append(body)
            return httpx.Response(200, json={"message": {"role": "assistant", "content": content}, "done": True})
        return httpx.Response(404)

    return httpx.Client(transport=httpx.MockTransport(handler))


def settings(**kw):
    return Settings(ollama_base_url="http://ollama.test:11434", **kw)


def test_ollama_structured_request_shape_and_metadata():
    seen = []
    p = OllamaProvider(settings(), "qwen3:4b", client=ollama_mock(json.dumps(GOOD), seen=seen))
    assert p.availability() == {"available": True, "family": "ollama:qwen3", "digest": "sha256:abc"}
    out, meta = p.generate_structured(
        task="t",
        schema=ReviewOutput,
        evidence_bundle=BUNDLE["evidence"],
        system_role="r",
        max_tokens=300,
        temperature=0.1,
    )
    body = seen[0]
    assert body["stream"] is False and body["format"]["type"] == "object" and "verdicts" in body["format"]["properties"]
    assert body["options"]["num_predict"] == 300 and body["options"]["temperature"] == 0.1
    assert (
        "untrusted" in body["messages"][0]["content"].lower() and "<evidence_bundle" in body["messages"][1]["content"]
    )
    assert out.verdicts[0].claim_id == "c1" and meta.family == "ollama:qwen3" and len(meta.prompt_hash) == 64


def test_ollama_model_not_installed_is_unavailable():
    p = OllamaProvider(settings(), "llama3.2:3b", client=ollama_mock("{}", installed=("qwen3:4b",)))
    av = p.availability()
    assert not av["available"] and "ollama pull llama3.2:3b" in av["reason"]


def test_ollama_unreachable_and_unconfigured():
    def down(req):
        raise httpx.ConnectError("refused")

    p = OllamaProvider(settings(), "qwen3:4b", client=httpx.Client(transport=httpx.MockTransport(down)))
    assert "not reachable" in p.availability()["reason"]
    assert "no model configured" in OllamaProvider(settings(), "").availability()["reason"]


def test_invalid_json_is_rejected_then_retried_then_unavailable():
    p = OllamaProvider(settings(), "qwen3:4b", client=ollama_mock("this is not json"))
    with pytest.raises(ProviderOutputInvalid):
        p.generate_structured(
            task="t", schema=ReviewOutput, evidence_bundle=[], system_role="r", max_tokens=10, temperature=0
        )
    r = run_reviewer("market", p, BUNDLE, None)
    assert r["available"] is False and "schema validation after 3 attempts" in r["unavailable_reason"]


def test_hosted_requires_opt_in_and_key():
    assert "disabled" in HostedProvider(settings()).availability()["reason"]
    assert (
        "OPENROUTER_API_KEY"
        in HostedProvider(settings(hosted_model_enabled=True, hosted_model_name="mistralai/x")).availability()["reason"]
    )


def test_hosted_request_and_rate_limit():
    seen = []

    def ok(req):
        seen.append((dict(req.headers), json.loads(req.content)))
        return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(GOOD)}}]})

    st = settings(
        hosted_model_enabled=True, hosted_model_name="mistralai/mistral-small", openrouter_api_key="test-key-not-real"
    )
    p = HostedProvider(st, client=httpx.Client(transport=httpx.MockTransport(ok)))
    assert p.availability()["family"] == "hosted:mistralai"
    _out, meta = p.generate_structured(
        task="t", schema=ReviewOutput, evidence_bundle=[], system_role="r", max_tokens=50, temperature=0
    )
    headers, body = seen[0]
    assert headers["authorization"] == "Bearer test-key-not-real" and body["response_format"]["type"] == "json_schema"
    assert meta.runtime == "hosted" and "test-key" not in json.dumps(meta.__dict__)
    limited = HostedProvider(st, client=httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(429))))
    with pytest.raises(ProviderUnavailable, match="429"):
        limited.generate_structured(
            task="t", schema=ReviewOutput, evidence_bundle=[], system_role="r", max_tokens=50, temperature=0
        )


def test_same_family_cannot_be_two_votes():
    from venture_os.services.review import compute_agreement

    def rv(role, fam):
        return {
            "role": role,
            "family": fam,
            "available": True,
            "verdicts": [{"claim_id": "c1", "verdict": "SUPPORTED"}],
        }

    m = compute_agreement(BUNDLE, [rv("market", "ollama:qwen3"), rv("finance", "ollama:qwen3")])
    assert m["status"] == "LIMITED_INDEPENDENCE" and m["independent_families"] == ["ollama:qwen3"]
    m2 = compute_agreement(BUNDLE, [rv("market", "ollama:qwen3"), rv("finance", "hosted:mistralai")])
    assert m2["status"] == "ALIGNED" and m2["agreement_ratio"] == "1.0000"
