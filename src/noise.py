import numpy as np
import pandas as pd
import pennylane as qml
from pennylane import numpy as pnp
from sklearn.metrics import accuracy_score

from qnn import encode_features, entangle

# PennyLane noise channels applied per qubit after each gate layer
NOISE_CHANNELS = {
    "Depolarizing": qml.DepolarizingChannel,   # random Pauli noise
    "Bit flip": qml.BitFlip,                   # X flip
    "Phase damping": qml.PhaseDamping,         # dephasing
    "Amplitude damping": qml.AmplitudeDamping,  # energy decay
}


def _apply_noise(channel, strength, n_qubits):
    if channel is None or strength <= 0:
        return
    for q in range(n_qubits):
        channel(strength, wires=q)


# Noisy variant of make_qnn
def make_noisy_qnn(n_qubits=2, n_layers=2, entanglement="linear",
                   noise_type="Depolarizing", strength=0.0):
    if noise_type not in NOISE_CHANNELS:
        raise ValueError(f"noise_type must be one of {list(NOISE_CHANNELS)}")
    channel = NOISE_CHANNELS[noise_type]

    # Density-matrix device for noise simulation
    dev = qml.device("default.mixed", wires=n_qubits)

    @qml.qnode(dev)
    def circuit(x, weights):
        encode_features(x, n_qubits)
        _apply_noise(channel, strength, n_qubits)
        for layer in weights:
            for q in range(n_qubits):
                qml.RY(layer[q, 0], wires=q)
                qml.RZ(layer[q, 1], wires=q)
            _apply_noise(channel, strength, n_qubits)
            entangle(n_qubits, entanglement)
            if entanglement != "none" and n_qubits >= 2:
                _apply_noise(channel, strength, n_qubits)
        return qml.expval(qml.PauliZ(0))

    return circuit


# Batched <Z_0> expectation under noise
def noisy_expectation(model, X, noise_type="Depolarizing", strength=0.0, chunk_size=200):
    circuit = make_noisy_qnn(model.n_qubits, model.n_layers, model.entanglement,
                             noise_type, strength)
    weights = pnp.array(model.weights_, requires_grad=False)
    X = np.asarray(X)
    out = [np.asarray(circuit(pnp.array(X[i:i + chunk_size].T, requires_grad=False), weights))
           for i in range(0, len(X), chunk_size)]
    return np.concatenate(out)


# Sample N measurement shots from exact <Z>
def sample_expectation(expval, shots, rng):
    p_plus = np.clip((1.0 + expval) / 2.0, 0.0, 1.0)
    return 2.0 * rng.binomial(shots, p_plus) / shots - 1.0


# Sweep accuracy across noise channels and strengths
def noise_sweep(model, X, y, strengths=(0.0, 0.01, 0.02, 0.05, 0.1, 0.2, 0.3, 0.5),
                noise_types=None):
    noise_types = list(noise_types or NOISE_CHANNELS)
    rows = []
    for noise_type in noise_types:
        for strength in strengths:
            ev = noisy_expectation(model, X, noise_type, strength)
            probs = (1.0 + ev) / 2.0
            rows.append({
                "Noise": noise_type,
                "Strength": strength,
                "Accuracy": float(accuracy_score(y, probs >= 0.5)),
                "Mean |<Z0>|": float(np.mean(np.abs(ev))),
            })
    return pd.DataFrame(rows)


# Sweep accuracy over finite shot counts
def shot_noise_sweep(model, X, y, shots_list=(10, 25, 100, 500, 2000), repeats=20,
                     random_state=42):
    rng = np.random.default_rng(random_state)
    exact = noisy_expectation(model, X, "Depolarizing", 0.0)
    rows = [{"Shots": "exact", "Mean Accuracy": float(accuracy_score(y, exact >= 0)),
             "Std": 0.0}]
    for shots in shots_list:
        accs = [accuracy_score(y, sample_expectation(exact, shots, rng) >= 0)
                for _ in range(repeats)]
        rows.append({"Shots": shots, "Mean Accuracy": float(np.mean(accs)),
                     "Std": float(np.std(accs))})
    return pd.DataFrame(rows)


# Compare noise robustness across architectures
def architecture_noise_table(models, X, y, noise_type="Depolarizing",
                             strengths=(0.0, 0.02, 0.05, 0.1)):
    rows = []
    for label, model in models.items():
        row = {"Model": label}
        for s in strengths:
            ev = noisy_expectation(model, X, noise_type, s)
            row[f"p={s:g}"] = float(accuracy_score(y, ev >= 0))
        rows.append(row)
    return pd.DataFrame(rows)
