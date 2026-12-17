import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "desktop"))

from decision_engine import (  # noqa: E402
    analyze_decision,
    gemini_challenge,
    normalize_weights,
    sample_decision,
    score_option,
    validate_decision,
    DEFAULT_CRITERIA,
)


def test_sample_governs_end_to_end():
    report = analyze_decision(sample_decision())
    assert report["ok"] is True
    assert report["winner"]
    assert len(report["ranked"]) == 3
    assert 5 <= report["recommendation"]["confidence"] <= 97
    assert len(report["actionPlan"]) >= 3
    assert len(report["auditTrail"]) >= 4
    assert report["reviewDate"]


def test_expected_value_math():
    criteria = normalize_weights([{"name": "Impact", "weight": 100}])
    scored = score_option(
        {"name": "Bet", "cost": 10, "benefit": 100, "downside": 40,
         "probability": 0.5, "scores": {"Impact": 8}}, criteria)
    assert scored["expectedValue"] == 20
    assert scored["worstCase"] == -50
    assert scored["bestCase"] == 90
    assert scored["weightedScore"] == 8


def test_validation():
    assert len(validate_decision({"title": "", "options": [{"name": "Only"}]})) >= 3
    assert analyze_decision({})["ok"] is False


def test_weights_sum_to_one():
    criteria = normalize_weights(DEFAULT_CRITERIA)
    assert abs(sum(c["share"] for c in criteria) - 1) < 1e-9


def test_do_nothing_can_win():
    data = sample_decision()
    data["options"][0].update(benefit=5, probability=0.2)
    data["options"][1].update(benefit=5, probability=0.1)
    data["options"][2]["scores"] = {k: 10 for k in data["options"][2]["scores"]}
    report = analyze_decision(data)
    assert report["winner"] == "Do nothing for now"
    assert any("trigger" in s["step"] for s in report["actionPlan"])


def test_bias_flags():
    data = sample_decision()
    for option in data["options"]:
        option["cons"] = []
    data["options"][0]["probability"] = 0.99
    names = [b["name"] for b in analyze_decision(data)["biases"]]
    assert "Confirmation bias" in names
    assert "Overconfidence" in names


def test_sensitivity_shape():
    report = analyze_decision(sample_decision())
    assert 0 <= report["sensitivity"]["stabilityPercent"] <= 100
    assert len(report["sensitivity"]["scenarios"]) == 13


def test_evidence_and_regret():
    report = analyze_decision(sample_decision())
    assert report["evidence"]["unsupportedCount"] == 1
    assert len(report["regret"]) == 3
    assert all(r["maxRegret"] >= 0 for r in report["regret"])


def test_gemini_demo_without_key(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    report = analyze_decision(sample_decision())
    result = gemini_challenge(report)
    assert result["mode"] == "demo"
    assert "Demo mode" in result["text"]


def test_ranking_sorted():
    report = analyze_decision(sample_decision())
    scores = [o["finalScore"] for o in report["ranked"]]
    assert scores == sorted(scores, reverse=True)
