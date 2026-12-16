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
├── export.py           # Runs the pipeline once and writes dashboard/data.js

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
    
## Web Dashboard

`dashboard/index.html` presents the results in one page: headline numbers, a
quantum-vs-classical leaderboard, decision surfaces for every model, learning
curves, the circuit-depth/parameter/entanglement comparison, and the noise study.
Every chart has a hover tooltip and a "Table view" button, and there is a
light/dark theme switch. It needs no server, build step or internet connection:
just open the file in a browser.

```bash
cd src
python export.py
```

`dashboard/data.js` is committed, so the page works straight away. Re-run the
export script (about 2-3 minutes) after changing the models, data or noise settings.

