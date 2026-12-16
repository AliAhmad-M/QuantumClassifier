"""Run the full pipeline once and save every number the web dashboard shows.

Usage (from the src folder):
    python export.py

Output: ../dashboard/data.js  (a plain JS file, so index.html works by double-click)
"""
import json
import math
import time
from datetime import date
from pathlib import Path

import numpy as np
from sklearn.metrics import accuracy_score, f1_score, precision_score, recall_score, roc_auc_score

from dataset import get_dataset
from noise import architecture_noise_table, noise_sweep, shot_noise_sweep
from optimize import default_qnn_search_space, optimize_and_ablate
from qnn import QNNClassifier

OUT = Path(__file__).resolve().parent.parent / "dashboard" / "data.js"
GRID = 72                      # decision-surface resolution (GRID x GRID cells)
LIM = float(np.pi * 1.08)      # same plotting range as helpers.py


def clean(value):
    """Make numpy / pandas values JSON-safe (NaN -> null)."""
    if isinstance(value, (np.integer,)):
        return int(value)
    if isinstance(value, (np.floating, float)):
        return None if math.isnan(value) else round(float(value), 5)
    if isinstance(value, dict):
        return {str(k): clean(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [clean(v) for v in value]
    return value


def records(df):
    return [clean(row) for row in df.to_dict(orient="records")]


def metrics(model, X, y):
    probs = model.predict_proba(X)[:, 1]
    preds = (probs >= 0.5).astype(int)
    return {
        "accuracy": accuracy_score(y, preds),
        "precision": precision_score(y, preds, zero_division=0),
        "recall": recall_score(y, preds, zero_division=0),
        "f1": f1_score(y, preds, zero_division=0),
        "roc_auc": roc_auc_score(y, probs),
    }


def surface(model):
    """P(class 1) on a grid, stored as integer percent to keep the file small."""
    axis = np.linspace(-LIM, LIM, GRID)
    xx, yy = np.meshgrid(axis, axis)
    probs = model.predict_proba(np.c_[xx.ravel(), yy.ravel()])[:, 1]
    return np.round(probs * 100).astype(int).reshape(GRID, GRID).tolist()  # rows = y, cols = x


def main():
    started = time.time()
    n_samples, noise_rate, gap, seed = 1000, 0.0, 0.3, 42
    data = get_dataset(n_samples=n_samples, noise=noise_rate, gap=gap, random_state=seed)

    # 1. Hyperparameter search + ablation + final held-out comparison (Section 8/9)
    print("Running hyperparameter search (this takes a few minutes)...")
    space = default_qnn_search_space(epochs=12, batch_size=32)
    study = optimize_and_ablate(data, qnn_configs=space, random_state=seed)
    best_qnn = study["qnn_model"]
    tuned = study["classical_models"]

    # 2. Learning curve: the 2-qubit, 3-layer reference model from Section 5/6
    print("Training the reference QNN for the learning curves...")
    ref = QNNClassifier(
        n_qubits=2, n_layers=3, entanglement="linear",
        epochs=30, batch_size=32, learning_rate=0.1, random_state=seed,
    )
    ref.fit(data["X_train"], data["y_train"], data["X_val"], data["y_val"])

    # 3. Models shown on the decision-surface and leaderboard views
    X_test, y_test = data["X_test"], data["y_test"]
    models = {"Optimized QNN": best_qnn, **tuned}
    leaderboard = []
    surfaces = {}
    for name, model in models.items():
        clean_name = name.replace(" (k=7)", "")
        row = {
            "model": clean_name,
            "family": "Quantum" if name == "Optimized QNN" else "Classical",
        }
        row.update(metrics(model, X_test, y_test))
        leaderboard.append(clean(row))
        surfaces[clean_name] = surface(model)
    leaderboard.sort(key=lambda r: (-r["accuracy"], -r["roc_auc"], -r["f1"]))

    comparison = study["comparison"].copy()
    comparison["Model"] = comparison["Model"].str.replace(r"\s*\(k=7\)", "", regex=True)
    val_acc = {r["Model"]: r["Val Accuracy"] for r in records(comparison)}

    # Also capture best validation ROC-AUC per model for consistent tie-breaking
    classical_search = study["classical_search"].copy()
    classical_search["Model"] = classical_search["Model"].str.replace(r"\s*\(k=7\)", "", regex=True)
    val_auc = {}
    for model_name, grp in classical_search.groupby("Model"):
        top = grp.sort_values(["Val Accuracy", "Val ROC-AUC"], ascending=False).iloc[0]
        val_auc[model_name] = float(top["Val ROC-AUC"])
    best_qnn_abl = study["qnn_ablation"].sort_values(["Val Accuracy", "Val ROC-AUC"], ascending=False).iloc[0]
    val_auc["Optimized QNN"] = float(best_qnn_abl["Val ROC-AUC"])

    for row in leaderboard:
        row["val_accuracy"] = val_acc.get(row["model"])
        row["val_roc_auc"] = clean(val_auc.get(row["model"]))

    # 4. Noise study (Task 8) on the optimized QNN, plus a few architectures
    print("Running the noise study...")
    noise_df = noise_sweep(best_qnn, X_test, y_test)
    shot_df = shot_noise_sweep(
        best_qnn, X_test, y_test,
        shots_list=(10, 25, 100, 500, 2000), repeats=20, random_state=seed,
    )
    arch_specs = {
        "2q, 1 layer, no entanglement": dict(n_qubits=2, n_layers=1, entanglement="none"),
        "2q, 1 layer, linear": dict(n_qubits=2, n_layers=1, entanglement="linear"),
        "2q, 3 layers, linear": dict(n_qubits=2, n_layers=3, entanglement="linear"),
        "3q, 2 layers, ring": dict(n_qubits=3, n_layers=2, entanglement="ring"),
        "4q, 2 layers, ring": dict(n_qubits=4, n_layers=2, entanglement="ring"),
    }
    arch_models = {}
    for label, spec in arch_specs.items():
        m = QNNClassifier(epochs=30, batch_size=32, learning_rate=0.1, random_state=seed, **spec)
        m.fit(data["X_train"], data["y_train"], data["X_val"], data["y_val"])
        arch_models[label] = m
    strengths = (0.0, 0.02, 0.05, 0.1, 0.2)
    arch = {}
    for noise_type in ("Depolarizing", "Bit flip", "Phase damping", "Amplitude damping"):
        table = architecture_noise_table(
            arch_models, X_test, y_test,
            noise_type=noise_type, strengths=strengths,
        )
        table.insert(1, "Params", [m.n_params for m in arch_models.values()])
        arch[noise_type] = records(table)

    best = {
        "n_qubits": best_qnn.n_qubits,
        "n_layers": best_qnn.n_layers,
        "entanglement": best_qnn.entanglement,
        "epochs": best_qnn.epochs,
        "learning_rate": best_qnn.learning_rate,
        "n_params": best_qnn.n_params,
    }

    classical_search["Parameters"] = classical_search["Parameters"].astype(str)

    payload = {
        "meta": {
            "generated": date.today().isoformat(),
            "dataset": "Havlíček et al. (2019) 2D ad-hoc",
            "gap": gap,
            "noise": noise_rate,
            "n_samples": int(len(data["y_train"]) + len(data["y_val"]) + len(data["y_test"])),
            "n_train": int(len(data["y_train"])),
            "n_val": int(len(data["y_val"])),
            "n_test": int(len(data["y_test"])),
            "best_qnn": best,
            "grid": GRID,
            "lim": round(LIM, 5),
        },
        "points": {
            split: {
                "x": np.round(data[f"X_{split}"], 3).tolist(),
                "y": data[f"y_{split}"].astype(int).tolist(),
            }
            for split in ("train", "val", "test")
        },
        "leaderboard": leaderboard,
        "surfaces": surfaces,
        "learning": {
            "title": f"{ref.n_qubits} qubits, {ref.n_layers} layers, {ref.entanglement} entanglement ({ref.n_params} params)",
            "history": clean(ref.history_),
            "best_epoch": int(ref.best_epoch_),
        },
        "ablation": records(study["qnn_ablation"]),
        "classical_search": records(classical_search),
        "noise": {
            "gate": records(noise_df),
            "shots": records(shot_df),
            "architectures": arch,
            "strengths": list(strengths),
            "clean_qnn_accuracy": clean(accuracy_score(y_test, best_qnn.predict(X_test))),
        },
    }

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(
        "window.DASHBOARD_DATA = " + json.dumps(clean(payload), separators=(",", ":")) + ";\n",
        encoding="utf-8",
    )
    print(f"Wrote {OUT} ({OUT.stat().st_size / 1024:.0f} KB) in {time.time() - started:.0f}s")
    print("Leaderboard top 3:")
    for r in leaderboard[:3]:
        print(f"  {r['model']:22s} | Val: {r['val_accuracy']:.4f} | Test Acc: {r['accuracy']:.4f} | ROC-AUC: {r['roc_auc']:.4f}")


if __name__ == "__main__":
    main()
