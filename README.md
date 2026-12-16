# QNN Binary Classification

This repository compares a parameterized Quantum Neural Network (QNN) against classical machine learning baselines on a two-dimensional binary classification task.

## Project Structure

```text
.
├── dataset.py          # Generates 1,000 synthetic 2D points, splits (70/15/15), and scales to [-pi, pi]
├── models.py           # Classical classifiers and MLP neural network
├── qnn.py              # QNN: rotation-gate encoding, parameterized circuit, and training loop (QNNClassifier)
├── helpers.py          # Held-out evaluation metrics, confusion matrices, and boundary/loss plots
├── optimize.py         # Validation-based hyperparameter search and QNN ablation comparisons
├── noise.py            # Noisy-circuit simulation: gate noise, shot noise, noise vs. circuit design (Task 8)
├── export_dashboard_data.py  # Runs the pipeline once and writes dashboard/data.js

├── results.ipynb       # End-to-end baseline, optimization, and ablation workflow
├── dashboard/          # Web dashboard (index.html, styles.css, app.js, data.js)
└── requirements.txt    # Python dependencies
```

## Prerequisites

- Python 3.9 or higher
- `pip` and `venv`
- Git

## Build & Setup Guide

1. **Clone the repository:**
   ```bash
   git clone <your-repo-url>
   cd <your-repo-directory>
   ```
   
2. **Create and activate a virtual environment:**
- Windows (CMD)
    ```bash
    python -m venv venv
    venv\Scripts\activate
    ```

- Windows (PS)
    ```bash
    python -m venv venv
    .\venv\Scripts\Activate.ps1
    ```

3. **Install dependencies:**
    ```bash
    python -m pip install --upgrade pip
    pip install -r requirements.txt
    ```

4. **Running the project:**
    ```bash
    cd src
    jupyter notebook results.ipynb
    ```

## Hyperparameter Optimization and Ablations

In `src/results.ipynb`, run the cells in order; Section 8 executes the full
search and ablation workflow and performs the final held-out test comparison.
The equivalent Python API is:

```python
from optimize import optimize_and_ablate

study = optimize_and_ablate(data)
display(study["comparison"])
display(study["qnn_ablation"])
display(study["classical_search"])
```

The QNN search covers 2–4 qubits, circuit depth, no/linear/ring entanglement,
and two learning rates. Each existing classical model family is tuned over a
small parameter grid. Validation accuracy selects configurations (ROC-AUC
breaks ties); selected models are refit on train plus validation data, and the
held-out test split is used only for the final comparison. The QNN ablation
table reports validation scores, trainable-parameter counts, CNOT counts, and
estimated logical circuit depth. Depth assumes parallel single-qubit
rotations and parallel CNOTs on disjoint wire pairs.

For a shorter or custom experiment, pass a reduced `qnn_configs` iterable
and/or a replacement `classical_param_grids` mapping to `optimize_and_ablate`.

## Noise Analysis (Task 8)

`src/noise.py` re-runs a trained QNN on PennyLane's density-matrix simulator
(`default.mixed`) with noise added **only at prediction time**; the trained
weights are never changed. A noise channel acts on every qubit after the
encoding layer, each rotation layer and each CNOT layer, so deeper and more
entangled circuits collect more noise. Four channels are supported:
depolarizing, bit flip, phase damping and amplitude damping.

```python
from noise import noise_sweep, shot_noise_sweep, architecture_noise_table

noise_df = noise_sweep(qnn, data["X_test"], data["y_test"])        # accuracy vs. noise strength
shot_df = shot_noise_sweep(qnn, data["X_test"], data["y_test"])    # accuracy vs. number of shots
```

`shot_noise_sweep` simulates a limited number of measurement shots by drawing
the +1/-1 outcomes from the exact circuit probabilities. `architecture_noise_table`
compares several trained circuits under the same noise. Section 10 of
`src/results.ipynb` runs all three and plots the results next to the best
classical baseline.

## Web Dashboard

`dashboard/index.html` presents the results in one page: headline numbers, a
quantum-vs-classical leaderboard, decision surfaces for every model, learning
curves, the circuit-depth/parameter/entanglement comparison, and the noise study.
Every chart has a hover tooltip and a "Table view" button, and there is a
light/dark theme switch. It needs no server, build step or internet connection:
just open the file in a browser.

```bash
cd src
python export_dashboard_data.py     # optional: re-run the models and refresh ../dashboard/data.js
```

`dashboard/data.js` is committed, so the page works straight away. Re-run the
export script (about 2-3 minutes) after changing the models, data or noise settings.

