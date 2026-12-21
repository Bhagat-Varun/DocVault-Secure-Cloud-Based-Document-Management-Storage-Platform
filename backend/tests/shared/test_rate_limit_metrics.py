"""Unit tests for the Prometheus counter behind the rate-limit dashboard panel."""

from __future__ import annotations

from prometheus_client import REGISTRY

from shared.metrics import record_rejection


def _value(policy: str) -> float:
    sample = REGISTRY.get_sample_value(
        "docvault_rate_limit_rejections_total", {"policy": policy}
    )
    return 0.0 if sample is None else sample


def test_rejection_is_counted_by_policy_family() -> None:
    before = _value("upload")
    record_rejection("upload:42")
    assert _value("upload") == before + 1


def test_subject_never_becomes_a_label() -> None:
    """An email/IP must not leak into metric labels."""

    record_rejection("login:email:person@example.com")
    assert _value("login") >= 1
    assert (
        REGISTRY.get_sample_value(
            "docvault_rate_limit_rejections_total",
            {"policy": "login:email:person@example.com"},
        )
        is None
    )
