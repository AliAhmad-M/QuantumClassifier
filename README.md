# QNN Binary Classification

This repository compares a parameterized Quantum Neural Network (QNN) against classical machine learning baselines on a two-dimensional binary classification task.

## Project Structure

```text
.
├── dataset.py          # Generates 1,000 synthetic 2D points, splits (70/15/15), and scales to [-pi, pi]
├── models.py           # Classical classifiers and MLP neural network
├── qnn.py              # QNN: rotation-gate encoding, parameterized circuit, and training loop (QNNClassifier)
├── helpers.py          # Held-out evaluation metrics, confusion matrices, and boundary/loss plots
├── optimize.py      # Validation-based hyperparameter search and QNN ablation comparisons
├── results.ipynb       # End-to-end baseline, optimization, and ablation workflow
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