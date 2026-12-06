"""Deterministic benchmark. The buyer sees only diagnosis and quote metadata."""

import hashlib
import json
import sys

import numpy as np
from sklearn.datasets import load_digits
from sklearn.metrics import confusion_matrix
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVC


PROVIDERS = {
    "atlas": {"name": "Atlas Data", "offer": "Balanced pack", "price": 36},
    "signal": {"name": "Signal Labs", "offer": "Targeted pack", "price": 64},
}
LABELS = list(range(10))
MIN_SUPPORT = 20


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)


def digest(value):
    return "0x" + hashlib.sha256(value.encode("utf-8")).hexdigest()


def split_dataset(y, seed, imbalance):
    rng = np.random.default_rng(seed)
    splits = {name: [] for name in ("training", "diagnosis", "acceptance", "test", "atlas", "signal")}
    for digit in LABELS:
        ids = rng.permutation(np.flatnonzero(y == digit)).tolist()
        base_end, diagnosis_end, acceptance_end, test_end = (int(len(ids) * part) for part in (0.35, 0.50, 0.65, 0.80))
        base = ids[:base_end]
        splits["training"].extend(base[:3] if digit == imbalance else base)
        splits["diagnosis"].extend(ids[base_end:diagnosis_end])
        splits["acceptance"].extend(ids[diagnosis_end:acceptance_end])
        splits["test"].extend(ids[acceptance_end:test_end])
        pool = ids[test_end:]
        splits["atlas"].extend(pool[: len(pool) - 21])
        splits["signal"].extend(pool[len(pool) - 21 :])
    assigned = [index for ids in splits.values() for index in ids]
    if len(assigned) != len(set(assigned)):
        raise ValueError("Dataset split overlap")
    return splits


def train(x, y, training):
    model = make_pipeline(StandardScaler(), SVC(C=4.0, kernel="rbf", gamma="scale"))
    model.fit(x[training], y[training])
    return model


def bps(numerator, denominator):
    return (int(numerator) * 10000 + denominator // 2) // denominator if denominator else 0


def metrics(expected, predicted):
    matrix = confusion_matrix(expected, predicted, labels=LABELS)
    support = matrix.sum(axis=1)
    diagonal = matrix.diagonal()
    per_class = [
        {"digit": i, "support": int(support[i]), "correct": int(diagonal[i]), "recall": bps(diagonal[i], int(support[i]))}
        for i in LABELS
    ]
    return {
        "accuracy": bps(diagonal.sum(), len(expected)),
        "count": len(expected),
        "classes": per_class,
        "confusion": matrix.tolist(),
    }


def sample(x, y, index):
    return {"id": index, "label": int(y[index]), "pixels": x[index].astype(int).tolist()}


def create_pack(x, y, splits, provider, digit):
    selected = [index for index in splits[provider] if y[index] == digit]
    selected = selected[: 12 if provider == "atlas" else 20]
    if provider == "atlas":
        for alternative in [value for value in LABELS if value != digit][:6]:
            selected.append(next(index for index in splits[provider] if y[index] == alternative))
    pack = [sample(x, y, index) for index in sorted(selected)]
    histogram = [sum(item["label"] == label for item in pack) for label in LABELS]
    return canonical(pack), histogram


def evaluate(x, y, splits, payload):
    digit, provider, policy, raw = (payload[field] for field in ("digit", "provider", "policy", "dataset"))
    expected, _ = create_pack(x, y, splits, provider, digit)
    if raw != expected or digest(raw) != payload["datasetHash"]:
        raise ValueError("Dataset failed provider identity, split or integrity checks")
    data = json.loads(raw)
    extra = [item["id"] for item in data]
    baseline = train(x, y, splits["training"])
    candidate = train(x, y, splits["training"] + extra)
    acceptance_ids = splits["acceptance"]
    baseline_acceptance = metrics(y[acceptance_ids], baseline.predict(x[acceptance_ids]))
    candidate_acceptance = metrics(y[acceptance_ids], candidate.predict(x[acceptance_ids]))
    before, after = (result["classes"][digit] for result in (baseline_acceptance, candidate_acceptance))
    improvement = after["recall"] - before["recall"]
    accuracy_delta = candidate_acceptance["accuracy"] - baseline_acceptance["accuracy"]
    checks = [
        {"label": "Minimum class support", "actual": after["support"], "required": MIN_SUPPORT, "unit": "samples"},
        {"label": "Target class recall", "actual": after["recall"], "required": policy["targetRecall"], "unit": "%"},
        {"label": "Recall improvement", "actual": improvement, "required": policy["minimumGain"], "unit": "pp"},
        {"label": "Overall accuracy change", "actual": accuracy_delta, "required": -policy["accuracyTolerance"], "unit": "pp"},
    ]
    for check in checks:
        check["pass"] = check["actual"] >= check["required"]

    test_ids = splits["test"]
    test_expected = y[test_ids]
    baseline_test = baseline.predict(x[test_ids])
    candidate_test = candidate.predict(x[test_ids])
    predictions = [
        {**sample(x, y, int(index)), "baseline": int(old), "candidate": int(new)}
        for index, old, new in zip(test_ids, baseline_test, candidate_test)
        if y[index] == digit
    ]
    predictions.sort(key=lambda item: (item["baseline"] == digit or item["candidate"] != digit, item["id"]))
    return {
        "accepted": all(check["pass"] for check in checks),
        "checks": checks,
        "acceptance": {"baseline": baseline_acceptance, "candidate": candidate_acceptance},
        "finalTest": {"baseline": metrics(test_expected, baseline_test), "candidate": metrics(test_expected, candidate_test)},
        "examples": predictions[:6],
        "samples": data[:8],
    }


def run(action, payload):
    x, y = load_digits(return_X_y=True)
    splits = split_dataset(y, payload["seed"], payload["imbalanceDigit"])
    if action == "diagnose":
        model = train(x, y, splits["training"])
        ids = splits["diagnosis"]
        report = metrics(y[ids], model.predict(x[ids]))
        weakest = min(report["classes"], key=lambda item: (item["recall"], item["digit"]))
        return {
            "metrics": report,
            "weakestDigit": weakest["digit"],
            "trainingCount": len(splits["training"]),
            "manifest": {name: {"count": len(ids), "hash": digest(canonical(sorted(ids)))} for name, ids in splits.items()},
        }
    if action in ("quote", "deliver"):
        provider = payload["provider"]
        raw, histogram = create_pack(x, y, splits, provider, payload["digit"])
        if action == "deliver":
            return {"dataset": raw, "datasetHash": digest(raw)}
        return {**PROVIDERS[provider], "datasetHash": digest(raw), "histogram": histogram, "sampleCount": sum(histogram)}
    if action == "evaluate":
        return evaluate(x, y, splits, payload)
    raise ValueError("Unknown experiment action")


if __name__ == "__main__":
    json.dump(run(sys.argv[1], json.load(sys.stdin)), sys.stdout, separators=(",", ":"), allow_nan=False)
