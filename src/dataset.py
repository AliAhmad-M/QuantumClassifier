import numpy as np
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import FunctionTransformer

# 2-qubit Hadamard matrix
_H2 = 0.5 * np.array(
    [
        [1.0,  1.0,  1.0,  1.0],
        [1.0, -1.0,  1.0, -1.0],
        [1.0,  1.0, -1.0, -1.0],
        [1.0, -1.0, -1.0,  1.0],
    ],
    dtype=np.complex128,
)


# Haar-random 2-qubit unitary
def _random_unitary_2q(rng):
    z = (rng.standard_normal((4, 4)) + 1j * rng.standard_normal((4, 4))) / np.sqrt(2.0)
    q, r = np.linalg.qr(z)
    diag = np.diag(r)
    phases = diag / np.abs(diag)
    return q * phases[None, :]


# Depth-2 Havlicek ZZ feature map
def _havlicek_feature_states(X):
    x0 = X[:, 0]
    x1 = X[:, 1]
    zz = (np.pi - x0) * (np.pi - x1)

    # Single-qubit RZ and ZZ interaction phases
    phases = np.stack(
        [
            -(x0 + x1 + zz),
            -(x0 - x1 - zz),
            -(-x0 + x1 - zz),
            -(-x0 - x1 + zz),
        ],
        axis=1,
    )
    diag_layer = np.exp(1j * phases)

    # Layer 1
    states = 0.5 * diag_layer
    # Layer 2
    states = (states @ _H2.T) * diag_layer
    return states


# Generate balanced 2D Havlicek dataset with train/val/test splits
def get_dataset(n_samples=1000, noise=0.0, gap=0.3, random_state=42):
    if n_samples < 2:
        raise ValueError("n_samples must be at least 2")
    if not 0.0 <= gap < 1.0:
        raise ValueError("gap must be in [0, 1)")
    if not 0.0 <= noise <= 1.0:
        raise ValueError("noise must be in [0, 1]")

    rng = np.random.default_rng(random_state)

    # Random observable O = V^dagger (Z0 x Z1) V
    V = _random_unitary_2q(rng)
    ZZ = np.diag([1.0, -1.0, -1.0, 1.0])
    O = V.conj().T @ ZZ @ V

    n_pos_target = n_samples // 2
    n_neg_target = n_samples - n_pos_target
    X_pos, X_neg = [], []
    n_pos, n_neg = 0, 0
    batch_size = max(2048, 4 * n_samples)

    # Rejection-sample on [-pi, pi]^2 outside the margin
    while n_pos < n_pos_target or n_neg < n_neg_target:
        candidates = rng.uniform(-np.pi, np.pi, size=(batch_size, 2))
        states = _havlicek_feature_states(candidates)
        expvals = np.einsum("ij,jk,ik->i", states.conj(), O, states).real

        if n_pos < n_pos_target:
            pos_pts = candidates[expvals >= gap]
            if len(pos_pts) > 0:
                take = min(len(pos_pts), n_pos_target - n_pos)
                X_pos.append(pos_pts[:take])
                n_pos += take

        if n_neg < n_neg_target:
            neg_pts = candidates[expvals <= -gap]
            if len(neg_pts) > 0:
                take = min(len(neg_pts), n_neg_target - n_neg)
                X_neg.append(neg_pts[:take])
                n_neg += take

    X = np.vstack(X_pos + X_neg)
    y = np.concatenate(
        [
            np.ones(n_pos_target, dtype=np.int64),
            np.zeros(n_neg_target, dtype=np.int64),
        ]
    )

    # Shuffle
    perm = rng.permutation(n_samples)
    X = X[perm]
    y = y[perm]

    # Random label flips
    if noise > 0:
        flip_mask = rng.random(n_samples) < noise
        y[flip_mask] ^= 1

    # Stratified 70/15/15 split
    X_train, X_temp, y_train, y_temp = train_test_split(
        X, y, test_size=0.30, stratify=y, random_state=random_state
    )
    X_val, X_test, y_val, y_test = train_test_split(
        X_temp, y_temp, test_size=0.50, stratify=y_temp, random_state=random_state
    )

    # Identity scaler (features are already in [-pi, pi])
    scaler = FunctionTransformer(validate=False)
    scaler.fit(X_train)

    return {
        "X_train": X_train, "y_train": y_train,
        "X_val": X_val, "y_val": y_val,
        "X_test": X_test, "y_test": y_test,
        "scaler": scaler,
    }
