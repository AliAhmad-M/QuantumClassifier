import numpy as np
import pandas as pd
import pennylane as qml
from pennylane import numpy as pnp
from sklearn.metrics import accuracy_score

from qnn import encode_features, entangle

# Noise channels applied to every qubit after every gate layer.
# Each maps a single "strength" number to a PennyLane channel.
NOISE_CHANNELS = {
    "Depolarizing": qml.DepolarizingChannel,   # qubit randomly replaced by noise
    "Bit flip": qml.BitFlip,                   # X error: 0 <-> 1
    "Phase damping": qml.PhaseDamping,         # loses phase info (dephasing)
    "Amplitude damping": qml.AmplitudeDamping,  # energy loss: |1> decays to |0>
}


def _apply_noise(channel, strength, n_qubits):
    if channel is None or strength <= 0:
        return
    for q in range(n_qubits):
        channel(strength, wires=q)


# Same circuit as qnn.make_qnn, but with a noise channel after each gate layer
def make_noisy_qnn(n_qubits=2, n_layers=2, entanglement="linear",
                   noise_type="Depolarizing", strength=0.0):
    if noise_type not in NOISE_CHANNELS:
        raise ValueError(f"noise_type must be one of {list(NOISE_CHANNELS)}")
    channel = NOISE_CHANNELS[noise_type]

    # default.mixed simulates density matrices, which is needed for noise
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


# <Z_0> for every row of X under noise, in chunks to keep memory small
def noisy_expectation(model, X, noise_type="Depolarizing", strength=0.0, chunk_size=200):
    circuit = make_noisy_qnn(model.n_qubits, model.n_layers, model.entanglement,
                             noise_type, strength)
    weights = pnp.array(model.weights_, requires_grad=False)
    X = np.asarray(X)
    out = [np.asarray(circuit(pnp.array(X[i:i + chunk_size].T, requires_grad=False), weights))
           for i in range(0, len(X), chunk_size)]
    return np.concatenate(out)


# Simulate N measurement shots: each shot gives +1 or -1 with P(+1) = (1 + <Z>) / 2
def sample_expectation(expval, shots, rng):
    p_plus = np.clip((1.0 + expval) / 2.0, 0.0, 1.0)
    return 2.0 * rng.binomial(shots, p_plus) / shots - 1.0


# Accuracy of the trained QNN for each noise type and noise strength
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


# Accuracy with finite measurement shots (no gate noise), repeated to show the spread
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


# Noise robustness of several trained architectures at one noise setting per row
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
