# QNN Binary Classification

This repository compares a parameterized Quantum Neural Network (QNN) against classical machine learning baselines on a two-dimensional binary classification task.

## Project Structure

```text
.
├── dataset.py          # Generates 1,000 synthetic 2D points, splits (70/15/15), and scales to [-pi, pi]
├── models.py           # Classical classifiers and MLP neural network
├── qnn.py              # QNN: rotation-gate encoding, parameterized circuit, and training loop (QNNClassifier)
├── helpers.py          # Held-out evaluation metrics, confusion matrices, and boundary/loss plots
├── results.ipynb       # Experiment notebook for baselines, QNN sweeps, and noise analysis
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