import numpy as np
import pennylane as qml
from pennylane import numpy as pnp


# Depth-2 Havlicek et al. (2019) IQP / ZZ feature map (tiled across wire pairs for n_qubits > 2)
def encode_features(x, n_qubits):
    x0, x1 = x[0], x[1]
    zz_angle = 2.0 * (np.pi - x0) * (np.pi - x1)
    for _ in range(2):
        for q in range(n_qubits):
            qml.Hadamard(wires=q)
            qml.RZ(2.0 * x[q % 2], wires=q)
        for q in range(0, n_qubits - 1, 2):
            qml.CNOT(wires=[q, q + 1])
            qml.RZ(zz_angle, wires=q + 1)
            qml.CNOT(wires=[q, q + 1])


# CNOT entanglement layer
def entangle(n_qubits, entanglement="linear"):
    if entanglement == "none" or n_qubits < 2:
        return
    for q in range(n_qubits - 1):
        qml.CNOT(wires=[q, q + 1])
    if entanglement == "ring" and n_qubits > 2:
        qml.CNOT(wires=[n_qubits - 1, 0])


# Variational ansatz: RY/RZ rotations per qubit followed by entanglement
def variational_circuit(weights, n_qubits, entanglement="linear"):
    for layer in weights:
        for q in range(n_qubits):
            qml.RY(layer[q, 0], wires=q)
            qml.RZ(layer[q, 1], wires=q)
        entangle(n_qubits, entanglement)


# Build QNode returning <Z_0> in [-1, 1]
def make_qnn(n_qubits=2, n_layers=3, entanglement="linear", device_name="default.qubit",
             diff_method="best"):
    if not 2 <= n_qubits <= 4:
        raise ValueError("n_qubits must be between 2 and 4")
    if entanglement not in ("none", "linear", "ring"):
        raise ValueError("entanglement must be 'none', 'linear', or 'ring'")

    dev = qml.device(device_name, wires=n_qubits)

    @qml.qnode(dev, diff_method=diff_method)
    def circuit(x, weights):
        encode_features(x, n_qubits)
        variational_circuit(weights, n_qubits, entanglement)
        return qml.expval(qml.PauliZ(0))

    return circuit


# Random initial angles in [-pi, pi]
def init_weights(n_qubits=2, n_layers=3, random_state=42):
    rng = np.random.default_rng(random_state)
    return rng.uniform(-np.pi, np.pi, size=(n_layers, n_qubits, 2))


# Binary cross-entropy loss (clipped to avoid log(0))
def bce_loss(probs, y, eps=1e-7):
    probs = pnp.clip(probs, eps, 1 - eps)
    return -pnp.mean(y * pnp.log(probs) + (1 - y) * pnp.log(1 - probs))


# Sklearn-compatible QNN classifier
class QNNClassifier:
    def __init__(self, n_qubits=2, n_layers=3, entanglement="linear",
                 device_name="default.qubit", diff_method="best",
                 epochs=30, batch_size=32, learning_rate=0.1,
                 random_state=42, verbose=False):
        self.n_qubits = n_qubits
        self.n_layers = n_layers
        self.entanglement = entanglement
        self.device_name = device_name
        self.diff_method = diff_method
        self.epochs = epochs
        self.batch_size = batch_size
        self.learning_rate = learning_rate
        self.random_state = random_state
        self.verbose = verbose
        self.circuit = make_qnn(n_qubits, n_layers, entanglement, device_name, diff_method)

    @property
    def n_params(self):
        return 2 * self.n_qubits * self.n_layers

    # Batched P(class 1) using PennyLane parameter broadcasting
    def _class1_proba(self, X, weights):
        X = pnp.array(X, requires_grad=False)
        return (1.0 + self.circuit(X.T, weights)) / 2.0

    # Mini-batch Adam loop; keeps best-validation-loss weights when X_val is provided
    def fit(self, X, y, X_val=None, y_val=None):
        rng = np.random.default_rng(self.random_state)
        weights = pnp.array(init_weights(self.n_qubits, self.n_layers, self.random_state),
                            requires_grad=True)
        y = np.asarray(y)
        opt = qml.AdamOptimizer(stepsize=self.learning_rate)
        has_val = X_val is not None and y_val is not None

        # Entry 0 is the untrained baseline before epoch 1
        self.history_ = {"train_loss": [], "train_acc": [], "val_loss": [], "val_acc": []}
        self.weights_ = weights
        self._record(X, y, "train")
        best_val_loss = self._record(X_val, y_val, "val") if has_val else np.inf
        self.best_epoch_ = 0 if has_val else self.epochs
        best_weights = weights

        for epoch in range(1, self.epochs + 1):
            order = rng.permutation(len(X))
            for start in range(0, len(X), self.batch_size):
                idx = order[start:start + self.batch_size]
                Xb, yb = X[idx], y[idx]

                def cost(w):
                    return bce_loss(self._class1_proba(Xb, w), yb)

                weights = opt.step(cost, weights)

            # Log per-epoch metrics
            self.weights_ = weights
            self._record(X, y, "train")
            if has_val:
                val_loss = self._record(X_val, y_val, "val")
                if val_loss < best_val_loss:
                    best_val_loss = val_loss
                    self.best_epoch_ = epoch
                    best_weights = pnp.array(weights, requires_grad=True)

            if self.verbose:
                msg = (f"epoch {epoch:3d}  train loss {self.history_['train_loss'][-1]:.4f}"
                       f"  train acc {self.history_['train_acc'][-1]:.3f}")
                if has_val:
                    msg += (f"  val loss {self.history_['val_loss'][-1]:.4f}"
                            f"  val acc {self.history_['val_acc'][-1]:.3f}")
                print(msg)

        self.weights_ = best_weights if has_val else weights
        return self

    def _record(self, X, y, split):
        probs = np.asarray(self._class1_proba(X, self.weights_))
        loss = float(bce_loss(probs, np.asarray(y)))
        acc = float(np.mean((probs >= 0.5).astype(int) == np.asarray(y)))
        self.history_[f"{split}_loss"].append(loss)
        self.history_[f"{split}_acc"].append(acc)
        return loss

    # Predict [P(0), P(1)] in chunks for large grids
    def predict_proba(self, X, chunk_size=5000):
        X = np.asarray(X)
        p1 = np.concatenate([
            np.asarray(self._class1_proba(X[i:i + chunk_size], self.weights_))
            for i in range(0, len(X), chunk_size)
        ])
        return np.column_stack([1 - p1, p1])

    def predict(self, X):
        return (self.predict_proba(X)[:, 1] >= 0.5).astype(int)
