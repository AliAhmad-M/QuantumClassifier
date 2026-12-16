import numpy as np
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import FunctionTransformer

# Two-qubit Hadamard matrix H \otimes H
_H2 = 0.5 * np.array(
    [
        [1.0,  1.0,  1.0,  1.0],
        [1.0, -1.0,  1.0, -1.0],
        [1.0,  1.0, -1.0, -1.0],
        [1.0, -1.0, -1.0,  1.0],
    ],
    dtype=np.complex128,
)


# Sample a Haar-random 2-qubit unitary via QR decomposition
def _random_unitary_2q(rng):
    z = (rng.standard_normal((4, 4)) + 1j * rng.standard_normal((4, 4))) / np.sqrt(2.0)
    q, r = np.linalg.qr(z)
    diag = np.diag(r)
    phases = diag / np.abs(diag)
    return q * phases[None, :]


# Evaluate the depth-2 Havlicek et al. (2019) IQP / ZZ feature-map state |Phi(x)>
def _havlicek_feature_states(X):
    x0 = X[:, 0]
    x1 = X[:, 1]
    zz = (np.pi - x0) * (np.pi - x1)

    # Diagonal phases from RZ(2*x0) \otimes RZ(2*x1) followed by
    # CNOT(0, 1) (I \otimes RZ(2*(pi - x0)*(pi - x1))) CNOT(0, 1)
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

    # Depth 1: (H \otimes H)|00> = [0.5, 0.5, 0.5, 0.5], then diagonal phase layer
    states = 0.5 * diag_layer
    # Depth 2: repeat (H \otimes H) and diagonal phase layer
    states = (states @ _H2.T) * diag_layer
    return states


# Generate, split, and return a balanced 2D Havlicek ad-hoc binary classification dataset
def get_dataset(n_samples=1000, noise=0.0, gap=0.3, random_state=42):
    if n_samples < 2:
        raise ValueError("n_samples must be at least 2")
    if not 0.0 <= gap < 1.0:
        raise ValueError("gap must be in [0, 1)")
    if not 0.0 <= noise <= 1.0:
        raise ValueError("noise must be in [0, 1]")

    rng = np.random.default_rng(random_state)

    # Fixed seeded 2-qubit unitary V and observable O = V^\dagger (Z_0 \otimes Z_1) V
    V = _random_unitary_2q(rng)
    ZZ = np.diag([1.0, -1.0, -1.0, 1.0])
    O = V.conj().T @ ZZ @ V

    n_pos_target = n_samples // 2
    n_neg_target = n_samples - n_pos_target
    X_pos, X_neg = [], []
    n_pos, n_neg = 0, 0
    batch_size = max(2048, 4 * n_samples)

    # Rejection-sample uniformly on [-pi, pi]^2 with margin `gap`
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

    # Shuffle combined balanced samples
    perm = rng.permutation(n_samples)
    X = X[perm]
    y = y[perm]

    # Flip labels with probability equal to noise
    if noise > 0:
        flip_mask = rng.random(n_samples) < noise
        y[flip_mask] ^= 1

    # 70% train, 15% validation, 15% held-out test (stratified)
    X_train, X_temp, y_train, y_temp = train_test_split(
        X, y, test_size=0.30, stratify=y, random_state=random_state
    )
    X_val, X_test, y_val, y_test = train_test_split(
        X_temp, y_temp, test_size=0.50, stratify=y_temp, random_state=random_state
    )

    # Features already lie on [-pi, pi]^2; keep an identity scaler for compatibility
    scaler = FunctionTransformer(validate=False)
    scaler.fit(X_train)

    return {
        "X_train": X_train, "y_train": y_train,
        "X_val": X_val, "y_val": y_val,
        "X_test": X_test, "y_test": y_test,
        "scaler": scaler,
    }
