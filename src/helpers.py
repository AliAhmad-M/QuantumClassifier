import numpy as np
import pandas as pd
import matplotlib.pyplot as plt
from sklearn.metrics import accuracy_score, f1_score, roc_auc_score, ConfusionMatrixDisplay

# Held-out metrics for one already-trained model (any object with predict / predict_proba)
def evaluate_model(name, model, data):
    val_preds = model.predict(data["X_val"])
    test_preds = model.predict(data["X_test"])
    test_probs = model.predict_proba(data["X_test"])[:, 1]

    return {
        "Model": name,
        "Val Accuracy": accuracy_score(data["y_val"], val_preds),
        "Test Accuracy": accuracy_score(data["y_test"], test_preds),
        "Test F1": f1_score(data["y_test"], test_preds),
        "Test ROC-AUC": roc_auc_score(data["y_test"], test_probs)
    }

# Train all models and compute validation and test metrics
def train_and_evaluate(models, data):
    results = []
    trained_models = {}

    for name, model in models.items():
        model.fit(data["X_train"], data["y_train"])
        trained_models[name] = model
        results.append(evaluate_model(name, model, data))

    metrics_df = pd.DataFrame(results).sort_values(by="Test Accuracy", ascending=False)
    return trained_models, metrics_df

# Plot 2D decision boundaries for all models in a grid
def plot_decision_boundaries(trained_models, X, y, cols=3):
    n_models = len(trained_models)
    rows = int(np.ceil(n_models / cols))
    fig, axes = plt.subplots(rows, cols, figsize=(5 * cols, 4 * rows))
    axes = axes.flatten()

    x_min, x_max = X[:, 0].min() - 0.3, X[:, 0].max() + 0.3
    y_min, y_max = X[:, 1].min() - 0.3, X[:, 1].max() + 0.3
    xx, yy = np.meshgrid(np.linspace(x_min, x_max, 200), np.linspace(y_min, y_max, 200))
    grid = np.c_[xx.ravel(), yy.ravel()]

    for idx, (name, model) in enumerate(trained_models.items()):
        ax = axes[idx]
        probs = model.predict_proba(grid)[:, 1].reshape(xx.shape)

        ax.contourf(xx, yy, probs, levels=25, cmap="RdBu", alpha=0.75)
        ax.contour(xx, yy, probs, levels=[0.5], colors="black", linewidths=1.5)
        ax.scatter(X[:, 0], X[:, 1], c=y, cmap="RdBu", edgecolors="k", s=25)
        ax.set_title(name)
        ax.set_xlabel("$x_1$ (scaled)")
        ax.set_ylabel("$x_2$ (scaled)")

    for j in range(idx + 1, len(axes)):
        axes[j].axis("off")

    plt.tight_layout()
    plt.show()

# Plot learning curve for iterative models
def plot_learning_curve(loss_history, val_scores=None, title="Training Loss Curve"):
    fig, ax1 = plt.subplots(figsize=(7, 4))
    ax1.plot(loss_history, label="Train Loss", color="tab:blue", linewidth=2)
    ax1.set_xlabel("Epoch / Iteration")
    ax1.set_ylabel("Loss", color="tab:blue")

    if val_scores is not None:
        ax2 = ax1.twinx()
        ax2.plot(val_scores, label="Validation Accuracy", color="tab:orange", linestyle="--")
        ax2.set_ylabel("Validation Accuracy", color="tab:orange")

    plt.title(title)
    plt.tight_layout()
    plt.show()

# Plot test-set confusion matrices in a grid (rows = true class, columns = predicted)
def plot_confusion_matrices(trained_models, X, y, cols=5):
    n_models = len(trained_models)
    rows = int(np.ceil(n_models / cols))
    fig, axes = plt.subplots(rows, cols, figsize=(3.4 * cols, 3.2 * rows))
    axes = np.atleast_1d(axes).flatten()

    for ax, (name, model) in zip(axes, trained_models.items()):
        ConfusionMatrixDisplay.from_predictions(y, model.predict(X), ax=ax, colorbar=False, cmap="Blues")
        ax.set_title(name, fontsize=10)

    for ax in axes[n_models:]:
        ax.axis("off")

    plt.tight_layout()
    plt.show()
