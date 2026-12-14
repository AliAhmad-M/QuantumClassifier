import numpy as np
import pennylane as qml


# Task 2: encode the two scaled features into qubit rotations.
# Qubits start in |0...0>. Qubit q gets RY(feature[q % 2]), so with 2 qubits
# each feature has its own qubit, and with 3-4 qubits the features are repeated.
def encode_features(x, n_qubits):
    for q in range(n_qubits):
        qml.RY(x[q % 2], wires=q)


# Entangling gates (CNOTs) that connect the qubits in one of three patterns.
def entangle(n_qubits, entanglement="linear"):
    if entanglement == "none" or n_qubits < 2:
        return
    for q in range(n_qubits - 1):
        qml.CNOT(wires=[q, q + 1])
    # "ring" also connects the last qubit back to the first
    if entanglement == "ring" and n_qubits > 2:
        qml.CNOT(wires=[n_qubits - 1, 0])


# Task 3: the trainable part U(theta).
# Each layer = RY and RZ rotation on every qubit, then the entangling gates.
# weights has shape (n_layers, n_qubits, 2).
def variational_circuit(weights, n_qubits, entanglement="linear"):
    for layer in weights:
        for q in range(n_qubits):
            qml.RY(layer[q, 0], wires=q)
            qml.RZ(layer[q, 1], wires=q)
        entangle(n_qubits, entanglement)


# Build the full model |psi(x, theta)> = U(theta) U_enc(x) |0...0>.
# Returns a function f(x, weights) that gives <Z_0>, a number in [-1, 1].
def make_qnn(n_qubits=2, n_layers=2, entanglement="linear", device_name="default.qubit"):
    if not 2 <= n_qubits <= 4:
        raise ValueError("n_qubits must be between 2 and 4")
    if entanglement not in ("none", "linear", "ring"):
        raise ValueError("entanglement must be 'none', 'linear', or 'ring'")

    dev = qml.device(device_name, wires=n_qubits)

    @qml.qnode(dev)
    def circuit(x, weights):
        encode_features(x, n_qubits)
        variational_circuit(weights, n_qubits, entanglement)
        return qml.expval(qml.PauliZ(0))

    return circuit


# Random starting values for the trainable angles, shape (n_layers, n_qubits, 2).
def init_weights(n_qubits=2, n_layers=2, random_state=42):
    rng = np.random.default_rng(random_state)
    return rng.uniform(-np.pi, np.pi, size=(n_layers, n_qubits, 2))


# Turn <Z_0> into a class-1 probability: p(class 1) = (1 + <Z_0>) / 2.
def predict_proba_one(circuit, x, weights):
    return (1.0 + circuit(x, weights)) / 2.0
