import numpy as np
import matplotlib as mpl
import matplotlib.pyplot as plt
from matplotlib.colors import LinearSegmentedColormap
from sklearn.metrics import accuracy_score, confusion_matrix

# Okabe-Ito colorblind-safe palette
COLORS = {
    "blue": "#0072B2",
    "vermillion": "#D55E00",
    "orange": "#E69F00",
    "sky": "#56B4E9",
    "green": "#009E73",
    "purple": "#CC79A7",
    "yellow": "#F0E442",
    "black": "#000000",
    "gray": "#8C8C8C",
    "light_gray": "#D9D9D9",
    "text": "#333333",
}

# Fixed class colors shared across all plots
CLASS_COLORS = {0: COLORS["blue"], 1: COLORS["vermillion"]}
CLASS_LABELS = {0: "Class 0", 1: "Class 1"}

# Light diverging map centered at 0.5 so scatter points stay readable
PROBA_CMAP = LinearSegmentedColormap.from_list(
    "class_proba", ["#4A90C2", "#C6DBEF", "#FFFFFF", "#F6C9A8", "#E07B39"]
)


def set_plot_style():
    """Clean matplotlib defaults."""
    mpl.rcParams.update({
        "figure.dpi": 110,
        "savefig.dpi": 200,
        "figure.facecolor": "white",
        "axes.facecolor": "white",
        "font.size": 10,
        "axes.titlesize": 11,
        "axes.titleweight": "regular",
        "axes.titlelocation": "left",
        "axes.titlepad": 8,
        "axes.labelsize": 10,
        "axes.labelcolor": COLORS["text"],
        "axes.edgecolor": "#666666",
        "axes.linewidth": 0.8,
        "axes.spines.top": False,
        "axes.spines.right": False,
        "axes.grid": False,
        "axes.prop_cycle": mpl.cycler(color=[
            COLORS["blue"], COLORS["vermillion"], COLORS["green"],
            COLORS["orange"], COLORS["purple"], COLORS["sky"],
        ]),
        "grid.color": "#E5E5E5",
        "grid.linewidth": 0.7,
        "xtick.color": "#555555",
        "ytick.color": "#555555",
        "xtick.labelsize": 9,
        "ytick.labelsize": 9,
        "xtick.major.size": 3,
        "ytick.major.size": 3,
        "legend.frameon": False,
        "legend.fontsize": 9,
        "figure.titlesize": 12,
        "figure.titleweight": "bold",
        "lines.linewidth": 1.8,
    })


set_plot_style()


def _finalize(fig, title, subtitle=None, bottom_in=0.0, right=1.0, hspace=None, wspace=None):
    """Apply tight_layout and place a left-aligned title/subtitle above the axes."""
    height = fig.get_figheight()
    header_in = 0.42 + (0.34 if subtitle else 0.0)
    top = 1 - header_in / height
    bottom = bottom_in / height
    fig.tight_layout(rect=(0, bottom, right, top))
    if hspace is not None or wspace is not None:
        fig.subplots_adjust(hspace=hspace, wspace=wspace)
    fig.text(0.01, 1 - 0.06 / height, title, ha="left", va="top",
             fontsize=12, fontweight="bold", color="#111111")
    if subtitle:
        fig.text(0.01, 1 - 0.30 / height, subtitle, ha="left", va="top",
                 fontsize=9, color="#555555")


def _spread_labels(positions, min_gap):
    """Nudge close y-positions apart so end-of-line labels don't overlap."""
    order = np.argsort(positions)
    adjusted = np.asarray(positions, dtype=float).copy()
    for prev, cur in zip(order[:-1], order[1:]):
        if adjusted[cur] - adjusted[prev] < min_gap:
            adjusted[cur] = adjusted[prev] + min_gap
    # Re-centre the group so the labels stay close to their lines
    shift = (adjusted - np.asarray(positions)).mean()
    return adjusted - shift


def _scatter_classes(ax, X, y, size=16, edge="white", label=True):
    for cls in (0, 1):
        mask = y == cls
        ax.scatter(
            X[mask, 0], X[mask, 1], s=size, color=CLASS_COLORS[cls],
            edgecolors=edge, linewidths=0.4, label=CLASS_LABELS[cls] if label else None,
            zorder=3,
        )


def _square_feature_axes(ax, lim):
    ax.set_xlim(-lim, lim)
    ax.set_ylim(-lim, lim)
    ax.set_aspect("equal")
    ticks = [-np.pi, 0, np.pi]
    ax.set_xticks(ticks, [r"$-\pi$", "0", r"$\pi$"])
    ax.set_yticks(ticks, [r"$-\pi$", "0", r"$\pi$"])


# 2D scatter plot of the dataset on [-pi, pi]^2
def plot_dataset(X, y, title="Training data", subtitle=None):
    fig, ax = plt.subplots(figsize=(5.2, 5.2))
    _scatter_classes(ax, X, y, size=18)
    _square_feature_axes(ax, np.pi * 1.08)
    ax.set_xlabel(r"$x_1$")
    ax.set_ylabel(r"$x_2$")
    ax.legend(
        loc="upper center", bbox_to_anchor=(0.5, -0.13), ncol=2,
        handletextpad=0.2, columnspacing=1.5, markerscale=1.6,
    )
    _finalize(fig, title, subtitle)

    # Center-align title and subtitle
    for txt in fig.texts:
        txt.set_x(0.5)
        txt.set_ha("center")
        txt.set_multialignment("center")

    plt.show()


# Plot 2D decision surfaces for all models on shared axes, ordered by accuracy
def plot_decision_boundaries(trained_models, X, y, cols=3, title="Decision surfaces",
                             split_name="validation"):
    accuracies = {name: accuracy_score(y, m.predict(X)) for name, m in trained_models.items()}
    ordered = sorted(trained_models, key=lambda n: accuracies[n], reverse=True)

    n_models = len(ordered)
    rows = int(np.ceil(n_models / cols))
    fig, axes = plt.subplots(rows, cols, figsize=(2.9 * cols, 3.2 * rows + 1.4),
                             sharex=True, sharey=True, squeeze=False)
    axes = axes.flatten()

    lim = np.pi * 1.08
    xx, yy = np.meshgrid(np.linspace(-lim, lim, 220), np.linspace(-lim, lim, 220))
    grid = np.c_[xx.ravel(), yy.ravel()]

    for ax, name in zip(axes, ordered):
        model = trained_models[name]
        probs = model.predict_proba(grid)[:, 1].reshape(xx.shape)
        surface = ax.contourf(xx, yy, probs, levels=np.linspace(0, 1, 21),
                              cmap=PROBA_CMAP, vmin=0, vmax=1)
        ax.contour(xx, yy, probs, levels=[0.5], colors="#333333", linewidths=1.0)
        _scatter_classes(ax, X, y, size=10, label=False)
        _square_feature_axes(ax, lim)
        ax.set_title(f"{name}\naccuracy {accuracies[name]:.2f}", fontsize=9.5, loc="center")
        ax.tick_params(length=0)
        for spine in ax.spines.values():
            spine.set_visible(False)

    for ax in axes[n_models:]:
        ax.axis("off")
    for ax in axes[(rows - 1) * cols:]:
        ax.set_xlabel(r"$x_1$")
    for ax in axes[::cols]:
        ax.set_ylabel(r"$x_2$")

    _finalize(
        fig, title,
        "Shading = predicted P(class 1); dark line = decision boundary",
        bottom_in=0.65, hspace=0.32,
    )

    # Center-align figure title and subtitle
    for txt in fig.texts:
        txt.set_x(0.5)
        txt.set_ha("center")
        txt.set_multialignment("center")

    height = fig.get_figheight()
    cax = fig.add_axes([0.38, 0.22 / height, 0.24, 0.1 / height])
    cbar = fig.colorbar(surface, cax=cax, orientation="horizontal", ticks=[0, 0.5, 1])
    cbar.set_label("Predicted P(class 1)", fontsize=9)
    cbar.outline.set_visible(False)
    cbar.ax.tick_params(labelsize=8, length=0)

    handles = [plt.Line2D([], [], marker="o", ls="", color=CLASS_COLORS[c], markeredgecolor="white",
                          markersize=6, label=CLASS_LABELS[c]) for c in (0, 1)]
    fig.legend(handles=handles, loc="lower left", bbox_to_anchor=(0.01, 0.02 / height),
               ncol=1, fontsize=8)
    plt.show()


# Plot learning curves without a dual y-axis: loss and accuracy on stacked panels
def plot_learning_curve(loss_history, val_scores=None, title="Learning curve",
                        val_loss=None, train_scores=None, best_epoch=None,
                        x_label="Epoch"):
    has_acc = val_scores is not None or train_scores is not None
    nrows = 2 if has_acc else 1
    fig, axes = plt.subplots(nrows, 1, figsize=(7, 2.6 * nrows + 0.4), sharex=True, squeeze=False)
    axes = axes[:, 0]

    def _panel(ax, series):
        """series: list of (values, color, label). Lines are labelled directly at their ends."""
        ends = []
        for values, color, label in series:
            values = np.asarray(values, dtype=float)
            ax.plot(np.arange(len(values)), values, color=color)
            ends.append((len(values) - 1, values[-1], color, label))
        return ends

    def _label_ends(ax, ends):
        lo, hi = ax.get_ylim()
        ys = _spread_labels([e[1] for e in ends], min_gap=0.09 * (hi - lo))
        for (x, _, color, label), y in zip(ends, ys):
            ax.annotate(label, (x, y), xytext=(6, 0), textcoords="offset points",
                        va="center", fontsize=9, color=color, annotation_clip=False)

    loss_series = [(loss_history, COLORS["blue"], "Train")]
    if val_loss is not None:
        loss_series.append((val_loss, COLORS["vermillion"], "Validation"))
    loss_ends = _panel(axes[0], loss_series)
    axes[0].set_ylabel("Loss (cross-entropy)")

    acc_ends = []
    if has_acc:
        acc_series = []
        if train_scores is not None:
            acc_series.append((train_scores, COLORS["blue"], "Train"))
        if val_scores is not None:
            acc_series.append((val_scores, COLORS["vermillion"], "Validation"))
        acc_ends = _panel(axes[1], acc_series)
        axes[1].set_ylabel("Accuracy")
        axes[1].set_ylim(top=1.0)
    for ax in axes:
        ax.grid(axis="y")

    if best_epoch is not None:
        for ax in axes:
            ax.axvline(best_epoch, color=COLORS["gray"], linewidth=0.9, linestyle=":")
        axes[0].annotate("selected epoch", (best_epoch, 1), xycoords=("data", "axes fraction"),
                         xytext=(4, -2), textcoords="offset points", va="top",
                         fontsize=8, color=COLORS["gray"])

    for ax in axes:
        ax.margins(x=0.02)
        ax.spines["left"].set_position(("outward", 4))
    axes[-1].set_xlabel(x_label)
    axes[-1].xaxis.set_major_locator(mpl.ticker.MaxNLocator(integer=True))
    _label_ends(axes[0], loss_ends)
    if has_acc:
        _label_ends(axes[1], acc_ends)
    _finalize(fig, title, right=0.88)
    plt.show()


# Confusion matrices on a common colour scale, ordered by accuracy
def plot_confusion_matrices(trained_models, X, y, cols=5, title="Confusion matrices",
                            split_name="validation"):
    matrices = {name: confusion_matrix(y, m.predict(X), labels=[0, 1])
                for name, m in trained_models.items()}
    accuracy = {name: np.trace(cm) / cm.sum() for name, cm in matrices.items()}
    ordered = sorted(matrices, key=lambda n: accuracy[n], reverse=True)
    vmax = max(cm.max() for cm in matrices.values())

    n_models = len(ordered)
    cols = min(cols, n_models)
    rows = int(np.ceil(n_models / cols))
    fig, axes = plt.subplots(rows, cols, figsize=(2.35 * cols, 2.75 * rows + 0.7), squeeze=False)
    axes = axes.flatten()
    cmap = plt.get_cmap("Blues")

    for idx, (ax, name) in enumerate(zip(axes, ordered)):
        cm = matrices[name]
        ax.imshow(cm, cmap=cmap, vmin=0, vmax=vmax)
        for i in range(2):
            for j in range(2):
                shade = cm[i, j] / vmax
                ax.text(j, i, f"{cm[i, j]:d}", ha="center", va="center", fontsize=11,
                        color="white" if shade > 0.55 else COLORS["text"])
        ax.set_xticks([0, 1], ["0", "1"])
        ax.set_yticks([0, 1], ["0", "1"])
        ax.tick_params(length=0)
        for spine in ax.spines.values():
            spine.set_visible(False)
        ax.set_title(f"{name}\naccuracy {accuracy[name]:.2f}", fontsize=9.5, loc="left")
        if idx % cols == 0:
            ax.set_ylabel("True class")
        if idx >= n_models - cols:
            ax.set_xlabel("Predicted class")

    for ax in axes[n_models:]:
        ax.axis("off")

    _finalize(fig, title, f"Counts on the {split_name} split (n = {len(y)}); "
                          "diagonal = correct. Shared colour scale; ordered by accuracy.",
              hspace=0.55 if rows > 1 else None)
    plt.show()


# Accuracy vs. noise strength: one line per noise type, plus the classical reference
def plot_noise_accuracy(sweep, clean_accuracy=None, classical_accuracy=None,
                        classical_label="Best classical", title="Effect of gate noise on QNN accuracy"):
    noise_types = list(dict.fromkeys(sweep["Noise"]))
    palette = [COLORS["blue"], COLORS["vermillion"], COLORS["green"], COLORS["purple"],
               COLORS["orange"], COLORS["sky"]]
    fig, axes = plt.subplots(1, 2, figsize=(10.5, 3.9), sharex=True)

    for color, noise_type in zip(palette, noise_types):
        part = sweep[sweep["Noise"] == noise_type].sort_values("Strength")
        axes[0].plot(part["Strength"], part["Accuracy"], marker="o", ms=4, color=color,
                     label=noise_type)
        axes[1].plot(part["Strength"], part["Mean |<Z0>|"], marker="o", ms=4, color=color)

    axes[0].axhline(0.5, color=COLORS["gray"], linestyle=":", linewidth=1)
    axes[0].annotate("random guessing", (sweep["Strength"].max(), 0.5), xytext=(0, 4),
                     textcoords="offset points", ha="right", fontsize=8, color=COLORS["gray"])
    if clean_accuracy is not None:
        axes[0].axhline(clean_accuracy, color=COLORS["black"], linestyle="--", linewidth=1)
        axes[0].annotate("QNN without noise", (sweep["Strength"].max(), clean_accuracy),
                         xytext=(0, 4), textcoords="offset points", ha="right", fontsize=8)
    if classical_accuracy is not None:
        axes[0].axhline(classical_accuracy, color=COLORS["green"], linestyle="-.", linewidth=1)
        axes[0].annotate(classical_label, (sweep["Strength"].max(), classical_accuracy),
                         xytext=(0, 4), textcoords="offset points", ha="right", fontsize=8,
                         color=COLORS["green"])

    axes[0].set_ylim(0.4, 1.02)
    axes[0].set_ylabel("Held-out test accuracy")
    axes[0].set_title("Accuracy")
    axes[1].set_ylim(0, None)
    axes[1].set_ylabel(r"Mean $|\langle Z_0\rangle|$ (confidence)")
    axes[1].set_title("Confidence of the output")
    for ax in axes:
        ax.set_xlabel("Noise strength per gate layer")
        ax.grid(axis="y")
    axes[0].legend(loc="lower left")
    _finalize(fig, title, "Trained weights are fixed; noise is added only when predicting")
    plt.show()


# Accuracy vs. number of measurement shots (mean +/- 1 std over repeats)
def plot_shot_noise(shot_df, classical_accuracy=None, title="Effect of finite measurement shots"):
    exact = shot_df[shot_df["Shots"] == "exact"]["Mean Accuracy"].iloc[0]
    part = shot_df[shot_df["Shots"] != "exact"].copy()
    shots = part["Shots"].astype(int).to_numpy()
    mean, std = part["Mean Accuracy"].to_numpy(), part["Std"].to_numpy()

    fig, ax = plt.subplots(figsize=(6.2, 3.8))
    ax.plot(shots, mean, marker="o", ms=4, color=COLORS["blue"])
    ax.fill_between(shots, mean - std, mean + std, color=COLORS["blue"], alpha=0.2, linewidth=0)
    ax.axhline(exact, color=COLORS["black"], linestyle="--", linewidth=1)
    ax.annotate("exact expectation (infinite shots)", (shots.max(), exact), xytext=(0, 4),
                textcoords="offset points", ha="right", fontsize=8)
    if classical_accuracy is not None:
        ax.axhline(classical_accuracy, color=COLORS["green"], linestyle="-.", linewidth=1)
        ax.annotate("Best classical (no noise)", (shots.max(), classical_accuracy),
                    xytext=(0, 4), textcoords="offset points", ha="right", fontsize=8,
                    color=COLORS["green"])
    ax.set_xscale("log")
    ax.set_xlabel("Shots per prediction")
    ax.set_ylabel("Held-out test accuracy")
    ax.grid(axis="y")
    _finalize(fig, title, "Line = mean over repeats, band = +/- 1 standard deviation")
    plt.show()
