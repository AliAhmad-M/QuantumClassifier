from sklearn.linear_model import LogisticRegression
from sklearn.svm import SVC
from sklearn.tree import DecisionTreeClassifier
from sklearn.ensemble import GradientBoostingClassifier, AdaBoostClassifier
from sklearn.naive_bayes import GaussianNB
from sklearn.neighbors import KNeighborsClassifier
from sklearn.neural_network import MLPClassifier
from xgboost import XGBClassifier

# Return dictionary of classical and neural network baselines
def get_models(random_state=42):
    models = {
        "Logistic Regression": LogisticRegression(random_state=random_state),
        "SVM (RBF)": SVC(kernel="rbf", probability=True, random_state=random_state),
        "Decision Tree": DecisionTreeClassifier(max_depth=5, random_state=random_state),
        "Gradient Boosting": GradientBoostingClassifier(n_estimators=100, random_state=random_state),
        "AdaBoost": AdaBoostClassifier(n_estimators=100, random_state=random_state),
        "XGBoost": XGBClassifier(
            n_estimators=100,
            max_depth=4,
            learning_rate=0.1,
            eval_metric="logloss",
            random_state=random_state
        ),
        "Naive Bayes": GaussianNB(),
        "KNN (k=7)": KNeighborsClassifier(n_neighbors=7),
        "Neural Network (MLP)": MLPClassifier(
            hidden_layer_sizes=(8, 4),
            activation="tanh",
            solver="adam",
            learning_rate_init=0.01,
            max_iter=500,
            early_stopping=True,
            validation_fraction=0.15,
            random_state=random_state
        )
    }
    return models