from __future__ import annotations

from typing import Any, Dict, Iterable, Mapping, Optional, Tuple

import numpy as np
import pandas as pd
from sklearn.base import clone
from sklearn.metrics import accuracy_score, f1_score, roc_auc_score
from sklearn.model_selection import ParameterGrid

from models import get_models
from qnn import QNNClassifier

# Hyperparameter grid search for classical models
CLASSICAL_PARAM_GRIDS = {
    "Logistic Regression": {"C": [0.1, 1.0, 10.0]},
    "SVM (RBF)": {"C": [0.1, 1.0, 10.0], "gamma": ["scale", 0.1]},
    "Decision Tree": {
        "max_depth": [2, 5, None],
        "min_samples_leaf": [1, 3],
    },
    "Gradient Boosting": {
        "n_estimators": [50, 100],
        "learning_rate": [0.05, 0.1],
        "max_leaf_nodes": [3, None],
    },
    "AdaBoost": {
        "n_estimators": [50, 100],
        "learning_rate": [0.05, 0.5],
    },
    "XGBoost": {
        "n_estimators": [50, 100],
        "max_depth": [2, 4],
        "learning_rate": [0.05, 0.1],
    },
    "Naive Bayes": {"var_smoothing": [1e-10, 1e-9, 1e-8]},
    "KNN (k=7)": {
        "n_neighbors": [3, 5, 7, 9],
        "weights": ["uniform", "distance"],
    },
    "Neural Network (MLP)": {
        "hidden_layer_sizes": [(8,), (8, 4)],
        "alpha": [1e-4, 1e-2],
        "learning_rate_init": [0.001, 0.01],
    },
}


# Initialize the default search space for QNNs
def default_qnn_search_space(
    epochs: int = 20,
    batch_size: int = 32,
    learning_rates: Tuple[float, ...] = (0.03, 0.1),
) -> list[Dict[str, Any]]:
    architectures = [
        {"n_qubits": 2, "n_layers": layers, "entanglement": pattern}
        for layers in (1, 2, 3)
        for pattern in ("none", "linear")
    ]
    architectures.extend(
        {"n_qubits": n_qubits, "n_layers": 2, "entanglement": pattern}
        for n_qubits in (3, 4)
        for pattern in ("none", "linear", "ring")
    )

    return [
        {
            **architecture,
            "epochs": epochs,
            "batch_size": batch_size,
            "learning_rate": learning_rate,
        }
        for architecture in architectures
        for learning_rate in learning_rates
    ]

# Initialize resources for the quantum circuit
def _circuit_resources(config: Mapping[str, Any]) -> Dict[str, int]:
    n_qubits = int(config["n_qubits"])
    n_layers = int(config["n_layers"])
    pattern = str(config["entanglement"])
    cnot_count = 0 if pattern == "none" else n_qubits - 1
    if pattern == "ring" and n_qubits > 2:
        cnot_count += 1

    if pattern == "none":
        cnot_depth = 0
    elif pattern == "ring" and n_qubits == 3:
        cnot_depth = 3
    elif n_qubits == 2:
        cnot_depth = 1
    else:
        cnot_depth = 2

    # Depth-2 Havlicek ZZ feature map: 2 layers x 5 parallel steps (H, RZ, CNOT, RZ, CNOT)
    # and 2 CNOTs per disjoint wire pair per layer
    encoding_cnots = 4 * (n_qubits // 2)
    encoding_depth = 10

    return {
        "Trainable Parameters": 2 * n_qubits * n_layers,
        "CNOT Gates": encoding_cnots + cnot_count * n_layers,
        "Circuit Depth": encoding_depth + n_layers * (2 + cnot_depth),
    }


# Return validation metrics as a dictionary
def _validation_metrics(model: Any, X: np.ndarray, y: np.ndarray) -> Dict[str, float]:
    probabilities = model.predict_proba(X)[:, 1]
    return {
        "Val Accuracy": float(accuracy_score(y, probabilities >= 0.5)),
        "Val ROC-AUC": float(roc_auc_score(y, probabilities)),
    }


# Return testing metrics as a dictionary
def _test_metrics(model: Any, X: np.ndarray, y: np.ndarray) -> Dict[str, float]:
    probabilities = model.predict_proba(X)[:, 1]
    predictions = (probabilities >= 0.5).astype(int)
    return {
        "Test Accuracy": float(accuracy_score(y, predictions)),
        "Test F1": float(f1_score(y, predictions)),
        "Test ROC-AUC": float(roc_auc_score(y, probabilities)),
    }


# Return the best candidate based on validation accuracy and ROC-AUC
def _best_candidate(rows: Iterable[Dict[str, Any]]) -> Dict[str, Any]:
    return max(rows, key=lambda row: (row["Val Accuracy"], row["Val ROC-AUC"]))


# Tune on train/validation splits then return the comparison statistics
def optimize_and_ablate(
    data: Mapping[str, np.ndarray],
    qnn_configs: Optional[Iterable[Mapping[str, Any]]] = None,
    classical_param_grids: Optional[Mapping[str, Mapping[str, list]]] = None,
    random_state: int = 42,
) -> Dict[str, Any]:
  
    required_keys = {
        "X_train", "y_train", "X_val", "y_val", "X_test", "y_test"
    }
    missing = required_keys.difference(data)
    if missing:
        raise ValueError(f"Dataset is missing required keys: {sorted(missing)}")

    X_train = np.asarray(data["X_train"])
    y_train = np.asarray(data["y_train"])
    X_val = np.asarray(data["X_val"])
    y_val = np.asarray(data["y_val"])
    X_test = np.asarray(data["X_test"])
    y_test = np.asarray(data["y_test"])
    X_dev = np.concatenate((X_train, X_val), axis=0)
    y_dev = np.concatenate((y_train, y_val), axis=0)

    qnn_candidates = list(
        qnn_configs if qnn_configs is not None else default_qnn_search_space()
    )
    if not qnn_candidates:
        raise ValueError("qnn_configs must contain at least one configuration")

    qnn_rows = []
    for config in qnn_candidates:
        candidate = QNNClassifier(random_state=random_state, **dict(config))
        candidate.fit(X_train, y_train, X_val, y_val)
        row = {
            **dict(config),
            **_validation_metrics(candidate, X_val, y_val),
            "Best Epoch": candidate.best_epoch_,
            **_circuit_resources(config),
        }
        qnn_rows.append(row)

    best_qnn_row = _best_candidate(qnn_rows)
    best_qnn_config = {
        key: best_qnn_row[key]
        for key in qnn_candidates[0]
    }
    best_qnn_model = QNNClassifier(
        random_state=random_state,
        **{**best_qnn_config, "epochs": best_qnn_row["Best Epoch"]},
    )
    best_qnn_model.fit(X_dev, y_dev)

    base_models = get_models(random_state=random_state)
    parameter_grids = (
        CLASSICAL_PARAM_GRIDS
        if classical_param_grids is None
        else classical_param_grids
    )
    missing_grids = set(base_models).difference(parameter_grids)
    if missing_grids:
        raise ValueError(
            f"Missing hyperparameter grids for models: {sorted(missing_grids)}"
        )

    classical_search_rows = []
    selected_classical = {}
    for name, base_model in base_models.items():
        family_rows = []
        for parameters in ParameterGrid(parameter_grids[name]):
            candidate = clone(base_model).set_params(**parameters)
            candidate.fit(X_train, y_train)
            scores = _validation_metrics(candidate, X_val, y_val)
            row = {
                "Model": name,
                "Parameters": parameters,
                **scores,
            }
            family_rows.append(row)
            classical_search_rows.append(row)

        best_row = _best_candidate(family_rows)
        selected = clone(base_model).set_params(**best_row["Parameters"])
        selected.fit(X_dev, y_dev)
        selected_classical[name] = (selected, best_row)

    comparison_rows = []
    for name, (model, selected_row) in selected_classical.items():
        comparison_rows.append(
            {
                "Model": name,
                "Family": "Classical",
                "Val Accuracy": selected_row["Val Accuracy"],
                **_test_metrics(model, X_test, y_test),
                "Trainable Parameters": np.nan,
                "CNOT Gates": np.nan,
                "Circuit Depth": np.nan,
                "Entanglement": "N/A",
                "Best Parameters": str(selected_row["Parameters"]),
            }
        )

    comparison_rows.append(
        {
            "Model": "Optimized QNN",
            "Family": "Quantum",
            "Val Accuracy": best_qnn_row["Val Accuracy"],
            **_test_metrics(best_qnn_model, X_test, y_test),
            "Trainable Parameters": best_qnn_row["Trainable Parameters"],
            "CNOT Gates": best_qnn_row["CNOT Gates"],
            "Circuit Depth": best_qnn_row["Circuit Depth"],
            "Entanglement": best_qnn_row["entanglement"],
            "Best Parameters": str(best_qnn_config),
        }
    )

    comparison = pd.DataFrame(comparison_rows).sort_values(
        "Val Accuracy", ascending=False
    ).reset_index(drop=True)
    qnn_ablation = pd.DataFrame(qnn_rows).sort_values(
        ["Val Accuracy", "Val ROC-AUC"], ascending=False
    ).reset_index(drop=True)
    classical_search = pd.DataFrame(classical_search_rows).sort_values(
        ["Model", "Val Accuracy", "Val ROC-AUC"],
        ascending=[True, False, False],
    ).reset_index(drop=True)

    return {
        "comparison": comparison,
        "qnn_ablation": qnn_ablation,
        "classical_search": classical_search,
        "qnn_model": best_qnn_model,
        "classical_models": {
            name: model for name, (model, _) in selected_classical.items()
        },
    }
