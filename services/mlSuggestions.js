// services/mlSuggestions.js â€” ML problem detection + multi-model code generation
'use strict';

function getMLSuggestion(data, columns, columnTypes) {
    const numCols = columns.filter(c => columnTypes[c] === 'numeric');
    const catCols = columns.filter(c => columnTypes[c] === 'categorical');
    const hasDate = columns.some(c => /date|time|year|month|day|timestamp/i.test(c));

    let problemType = 'unsupervised', targetCol = null;

    // â”€â”€ Classification: pick the categorical column with fewest unique values (most likely target)
    let bestCatCol = null, bestUniq = Infinity;
    for (const cat of catCols) {
        const uniq = new Set(data.map(r => r[cat])).size;
        if (uniq >= 2 && uniq <= 50 && uniq < bestUniq) {
            bestCatCol = cat;
            bestUniq = uniq;
        }
    }
    if (bestCatCol) {
        problemType = 'classification';
        targetCol = bestCatCol;
    }

    // â”€â”€ Regression: pick the last numeric column if no classification target found
    if (problemType === 'unsupervised' && numCols.length >= 1) {
        const lastNum = numCols[numCols.length - 1];
        const uniqNum = new Set(data.map(r => r[lastNum])).size;
        if (uniqNum > 10) { problemType = 'regression'; targetCol = lastNum; }
    }

    // â”€â”€ Forecasting: upgrade regression if a date column exists
    if (hasDate && problemType === 'regression') problemType = 'forecasting';

    return buildSuggestion(problemType, targetCol, columns, numCols, catCols);
}

// â”€â”€â”€ Master Code Library (each key = model id) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function codeForModel(modelId, target, columns) {
    const lib = {
        // â”€â”€ Classification â”€â”€
        'random-forest-clf': `import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.model_selection import train_test_split, cross_val_score
from sklearn.preprocessing import LabelEncoder
from sklearn.metrics import classification_report, confusion_matrix

df = pd.read_csv('your_data.csv')
for col in df.select_dtypes(include='object').columns:
    df[col] = LabelEncoder().fit_transform(df[col].astype(str))

X = df.drop(columns=['${target}'])
y = df['${target}']
X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42, stratify=y)

model = RandomForestClassifier(n_estimators=200, class_weight='balanced', random_state=42)
model.fit(X_train, y_train)
print(classification_report(y_test, model.predict(X_test)))
print("Feature Importances:")
for n, i in sorted(zip(X.columns, model.feature_importances_), key=lambda x: -x[1]):
    print(f"  {n}: {i:.4f}")`,

        'logistic-regression': `import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import LabelEncoder, StandardScaler
from sklearn.metrics import classification_report, roc_auc_score
from sklearn.pipeline import Pipeline

df = pd.read_csv('your_data.csv')
for col in df.select_dtypes(include='object').columns:
    df[col] = LabelEncoder().fit_transform(df[col].astype(str))

X = df.drop(columns=['${target}'])
y = df['${target}']
X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42, stratify=y)

pipe = Pipeline([('scaler', StandardScaler()), ('lr', LogisticRegression(max_iter=1000, class_weight='balanced'))])
pipe.fit(X_train, y_train)
print(classification_report(y_test, pipe.predict(X_test)))`,

        'svm-clf': `import pandas as pd
from sklearn.svm import SVC
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import LabelEncoder, StandardScaler
from sklearn.metrics import classification_report
from sklearn.pipeline import Pipeline

df = pd.read_csv('your_data.csv')
for col in df.select_dtypes(include='object').columns:
    df[col] = LabelEncoder().fit_transform(df[col].astype(str))

X = df.drop(columns=['${target}'])
y = df['${target}']
X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42, stratify=y)

pipe = Pipeline([('scaler', StandardScaler()), ('svm', SVC(kernel='rbf', C=1.0, gamma='scale', class_weight='balanced'))])
pipe.fit(X_train, y_train)
print(classification_report(y_test, pipe.predict(X_test)))`,

        'knn-clf': `import pandas as pd
from sklearn.neighbors import KNeighborsClassifier
from sklearn.model_selection import train_test_split, cross_val_score
from sklearn.preprocessing import LabelEncoder, StandardScaler
from sklearn.metrics import classification_report
from sklearn.pipeline import Pipeline
import numpy as np

df = pd.read_csv('your_data.csv')
for col in df.select_dtypes(include='object').columns:
    df[col] = LabelEncoder().fit_transform(df[col].astype(str))

X = df.drop(columns=['${target}'])
y = df['${target}']
X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42, stratify=y)

# Find optimal k
best_k, best_score = 3, 0
for k in range(3, 21, 2):
    score = cross_val_score(Pipeline([('s', StandardScaler()), ('knn', KNeighborsClassifier(k))]),
                            X_train, y_train, cv=5, scoring='accuracy').mean()
    if score > best_score: best_k, best_score = k, score

pipe = Pipeline([('scaler', StandardScaler()), ('knn', KNeighborsClassifier(n_neighbors=best_k))])
pipe.fit(X_train, y_train)
print(f"Best k={best_k}")
print(classification_report(y_test, pipe.predict(X_test)))`,

        'naive-bayes': `import pandas as pd
from sklearn.naive_bayes import GaussianNB
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import LabelEncoder
from sklearn.metrics import classification_report

df = pd.read_csv('your_data.csv')
for col in df.select_dtypes(include='object').columns:
    df[col] = LabelEncoder().fit_transform(df[col].astype(str))

X = df.drop(columns=['${target}'])
y = df['${target}']
X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42, stratify=y)

model = GaussianNB()
model.fit(X_train, y_train)
print(classification_report(y_test, model.predict(X_test)))`,

        'decision-tree-clf': `import pandas as pd
from sklearn.tree import DecisionTreeClassifier, export_text
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import LabelEncoder
from sklearn.metrics import classification_report

df = pd.read_csv('your_data.csv')
for col in df.select_dtypes(include='object').columns:
    df[col] = LabelEncoder().fit_transform(df[col].astype(str))

X = df.drop(columns=['${target}'])
y = df['${target}']
X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42, stratify=y)

model = DecisionTreeClassifier(max_depth=6, class_weight='balanced', random_state=42)
model.fit(X_train, y_train)
print(classification_report(y_test, model.predict(X_test)))
print("\\nDecision Rules (first 20 lines):")
print("\\n".join(export_text(model, feature_names=list(X.columns)).split("\\n")[:20]))`,

        'neural-net-clf': `import pandas as pd
import numpy as np
from sklearn.model_selection import train_test_split, cross_val_score
from sklearn.preprocessing import LabelEncoder, StandardScaler
from sklearn.neural_network import MLPClassifier
from sklearn.pipeline import Pipeline
from sklearn.metrics import classification_report

df = pd.read_csv('your_data.csv')
for col in df.select_dtypes(include='object').columns:
    df[col] = LabelEncoder().fit_transform(df[col].astype(str))

X = df.drop(columns=['${target}'])
y = df['${target}']
X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42, stratify=y)

pipe = Pipeline([
    ('scaler', StandardScaler()),
    ('mlp', MLPClassifier(hidden_layer_sizes=(128, 64), activation='relu',
                          max_iter=300, random_state=42, early_stopping=True,
                          validation_fraction=0.15, verbose=False))
])
pipe.fit(X_train, y_train)
print("Neural Network (MLP) Classifier Results:")
print(classification_report(y_test, pipe.predict(X_test)))
cv = cross_val_score(pipe, X, y, cv=5, scoring='accuracy')
print(f"5-Fold CV Accuracy: {cv.mean():.4f} \u00b1 {cv.std():.4f}")`,

        // â”€â”€ Regression â”€â”€
        'gradient-boost-reg': `import pandas as pd
from sklearn.ensemble import GradientBoostingRegressor
from sklearn.model_selection import train_test_split, cross_val_score
from sklearn.metrics import mean_absolute_error, r2_score
from sklearn.preprocessing import LabelEncoder

df = pd.read_csv('your_data.csv')
for col in df.select_dtypes(include='object').columns:
    df[col] = LabelEncoder().fit_transform(df[col].astype(str))

X = df.drop(columns=['${target}'])
y = df['${target}']
X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)

model = GradientBoostingRegressor(n_estimators=300, learning_rate=0.05, max_depth=4, random_state=42)
model.fit(X_train, y_train)
preds = model.predict(X_test)
print(f"MAE: {mean_absolute_error(y_test, preds):.4f}")
print(f"RÂ²:  {r2_score(y_test, preds):.4f}")
cv = cross_val_score(model, X, y, cv=5, scoring='r2')
print(f"CV RÂ²: {cv.mean():.4f} Â± {cv.std():.4f}")`,

        'random-forest-reg': `import pandas as pd
from sklearn.ensemble import RandomForestRegressor
from sklearn.model_selection import train_test_split
from sklearn.metrics import mean_absolute_error, r2_score
from sklearn.preprocessing import LabelEncoder

df = pd.read_csv('your_data.csv')
for col in df.select_dtypes(include='object').columns:
    df[col] = LabelEncoder().fit_transform(df[col].astype(str))

X = df.drop(columns=['${target}'])
y = df['${target}']
X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)

model = RandomForestRegressor(n_estimators=200, random_state=42)
model.fit(X_train, y_train)
preds = model.predict(X_test)
print(f"MAE: {mean_absolute_error(y_test, preds):.4f}")
print(f"RÂ²:  {r2_score(y_test, preds):.4f}")
print("\\nTop Features:")
for n, i in sorted(zip(X.columns, model.feature_importances_), key=lambda x: -x[1])[:5]:
    print(f"  {n}: {i:.4f}")`,

        'ridge-lasso-reg': `import pandas as pd
from sklearn.linear_model import Ridge, Lasso, ElasticNet
from sklearn.model_selection import train_test_split, cross_val_score
from sklearn.preprocessing import LabelEncoder, StandardScaler
from sklearn.pipeline import Pipeline
from sklearn.metrics import mean_absolute_error, r2_score

df = pd.read_csv('your_data.csv')
for col in df.select_dtypes(include='object').columns:
    df[col] = LabelEncoder().fit_transform(df[col].astype(str))

X = df.drop(columns=['${target}'])
y = df['${target}']
X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)

for name, Model in [('Ridge', Ridge(alpha=1.0)), ('Lasso', Lasso(alpha=0.1)), ('ElasticNet', ElasticNet(alpha=0.1, l1_ratio=0.5))]:
    pipe = Pipeline([('scaler', StandardScaler()), ('model', Model)])
    pipe.fit(X_train, y_train)
    preds = pipe.predict(X_test)
    print(f"\\n{name}: MAE={mean_absolute_error(y_test, preds):.4f}  RÂ²={r2_score(y_test, preds):.4f}")`,

        'svr-reg': `import pandas as pd
from sklearn.svm import SVR
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import LabelEncoder, StandardScaler
from sklearn.pipeline import Pipeline
from sklearn.metrics import mean_absolute_error, r2_score

df = pd.read_csv('your_data.csv')
for col in df.select_dtypes(include='object').columns:
    df[col] = LabelEncoder().fit_transform(df[col].astype(str))

X = df.drop(columns=['${target}'])
y = df['${target}']
X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)

pipe = Pipeline([('scaler', StandardScaler()), ('svr', SVR(kernel='rbf', C=1.0))])
pipe.fit(X_train, y_train)
preds = pipe.predict(X_test)
print(f"MAE: {mean_absolute_error(y_test, preds):.4f}")
print(f"RÂ²:  {r2_score(y_test, preds):.4f}")`,

        'knn-reg': `import pandas as pd
from sklearn.neighbors import KNeighborsRegressor
from sklearn.model_selection import train_test_split, cross_val_score
from sklearn.preprocessing import LabelEncoder, StandardScaler
from sklearn.pipeline import Pipeline
from sklearn.metrics import mean_absolute_error, r2_score

df = pd.read_csv('your_data.csv')
for col in df.select_dtypes(include='object').columns:
    df[col] = LabelEncoder().fit_transform(df[col].astype(str))

X = df.drop(columns=['${target}'])
y = df['${target}']
X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)

best_k, best_score = 5, -999
for k in range(3, 21, 2):
    score = cross_val_score(Pipeline([('s', StandardScaler()), ('knn', KNeighborsRegressor(k))]),
                            X_train, y_train, cv=5, scoring='r2').mean()
    if score > best_score: best_k, best_score = k, score

pipe = Pipeline([('scaler', StandardScaler()), ('knn', KNeighborsRegressor(n_neighbors=best_k))])
pipe.fit(X_train, y_train)
preds = pipe.predict(X_test)
print(f"Best k={best_k}")
print(f"MAE: {mean_absolute_error(y_test, preds):.4f}")
print(f"RÂ²:  {r2_score(y_test, preds):.4f}")`,

        'neural-net-reg': `import pandas as pd
import numpy as np
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import LabelEncoder, StandardScaler
from sklearn.metrics import mean_absolute_error, r2_score
import tensorflow as tf
from tensorflow import keras

df = pd.read_csv('your_data.csv')
for col in df.select_dtypes(include='object').columns:
    df[col] = LabelEncoder().fit_transform(df[col].astype(str))

X = df.drop(columns=['${target}']).values.astype('float32')
y = df['${target}'].values.astype('float32')

scaler = StandardScaler()
X = scaler.fit_transform(X)
X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)

model = keras.Sequential([
    keras.layers.Dense(128, activation='relu', input_shape=(X_train.shape[1],)),
    keras.layers.BatchNormalization(),
    keras.layers.Dropout(0.3),
    keras.layers.Dense(64, activation='relu'),
    keras.layers.Dropout(0.2),
    keras.layers.Dense(1)
])
model.compile(optimizer='adam', loss='mse')
model.fit(X_train, y_train, epochs=100, batch_size=32, validation_split=0.15, verbose=1)
preds = model.predict(X_test).flatten()
print(f"MAE: {mean_absolute_error(y_test, preds):.4f}")
print(f"RÂ²:  {r2_score(y_test, preds):.4f}")`,

        'decision-tree-reg': `import pandas as pd
from sklearn.tree import DecisionTreeRegressor
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import LabelEncoder
from sklearn.metrics import mean_absolute_error, r2_score

df = pd.read_csv('your_data.csv')
for col in df.select_dtypes(include='object').columns:
    df[col] = LabelEncoder().fit_transform(df[col].astype(str))

X = df.drop(columns=['${target}'])
y = df['${target}']
X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)

model = DecisionTreeRegressor(max_depth=6, random_state=42)
model.fit(X_train, y_train)
preds = model.predict(X_test)
print(f"MAE: {mean_absolute_error(y_test, preds):.4f}")
print(f"RÂ²:  {r2_score(y_test, preds):.4f}")`,

        // â”€â”€ Forecasting â”€â”€
        'prophet': `import pandas as pd
from prophet import Prophet
import warnings
warnings.filterwarnings('ignore')

df = pd.read_csv('your_data.csv')
# Auto-detect date and value columns
date_col = next((c for c in df.columns if any(k in c.lower() for k in ['date','time','year','month','timestamp'])), df.columns[0])
value_col = next((c for c in df.columns if df[c].dtype in ['float64','int64'] and c != date_col), df.columns[-1])

df = df[[date_col, value_col]].rename(columns={date_col: 'ds', value_col: 'y'})
df['ds'] = pd.to_datetime(df['ds'], errors='coerce')
df = df.dropna().sort_values('ds')

model = Prophet(seasonality_mode='multiplicative', yearly_seasonality=True, weekly_seasonality=True)
model.fit(df)
future = model.make_future_dataframe(periods=30)
forecast = model.predict(future)
print(f"Prophet Forecast Results ({value_col}):")
print(forecast[['ds','yhat','yhat_lower','yhat_upper']].tail(10).to_string(index=False))
print(f"\\nForecast for next 30 days \u2014 Last predicted value: {forecast['yhat'].iloc[-1]:.4f}")`,

        'arima': `import pandas as pd
import warnings
warnings.filterwarnings('ignore')
from statsmodels.tsa.arima.model import ARIMA
from sklearn.metrics import mean_absolute_error

df = pd.read_csv('your_data.csv')
# Auto-detect date and value columns
date_col = next((c for c in df.columns if any(k in c.lower() for k in ['date','time','year','month','timestamp'])), df.columns[0])
value_col = next((c for c in df.columns if df[c].dtype in ['float64','int64'] and c != date_col), df.columns[-1])

df[date_col] = pd.to_datetime(df[date_col], errors='coerce')
df = df.dropna(subset=[date_col]).set_index(date_col).sort_index()
series = df[value_col].dropna()

train, test = series.iloc[:-min(30,len(series)//5)], series.iloc[-min(30,len(series)//5):]
model = ARIMA(train, order=(5,1,2))
fit = model.fit()
preds = fit.forecast(steps=len(test))
print(f"ARIMA Forecast Results ({value_col}):")
print(f"MAE: {mean_absolute_error(test, preds):.4f}")
print(f"\\nActual vs Predicted (last {len(test)} points):")
result = pd.DataFrame({'Actual': test.values, 'Predicted': preds.values})
print(result.to_string(index=False))
print(fit.summary())`,

        // ── Unsupervised / Clustering â”€â”€
        'kmeans': `import pandas as pd
import numpy as np
from sklearn.cluster import KMeans
from sklearn.preprocessing import StandardScaler, LabelEncoder
from sklearn.metrics import silhouette_score

df = pd.read_csv('your_data.csv')
original_df = df.copy()
for col in df.select_dtypes(include='object').columns:
    df[col] = LabelEncoder().fit_transform(df[col].astype(str))

df_clean = df.dropna()
scaler = StandardScaler()
X = scaler.fit_transform(df_clean)

print("Finding optimal k via Silhouette Score (k=2..10)...")
scores = []
for k in range(2, min(11, len(df_clean))):
    km_tmp = KMeans(k, random_state=42, n_init=10)
    lbl = km_tmp.fit_predict(X)
    scores.append((k, silhouette_score(X, lbl)))
    print(f"  k={k}: silhouette={scores[-1][1]:.4f}")

best_k, best_score = max(scores, key=lambda x: x[1])
print(f"\n>>> Best k = {best_k}  (silhouette = {best_score:.4f})")

km = KMeans(best_k, random_state=42, n_init=10)
labels = km.fit_predict(X)
df_clean = df_clean.copy()
df_clean['Cluster'] = labels

print(f"\n{'='*50}")
print("CLUSTER SIZE DISTRIBUTION")
print('='*50)
print(df_clean['Cluster'].value_counts().sort_index().to_string())

print(f"\n{'='*50}")
print("CLUSTER PROFILES (feature means per cluster)")
print('='*50)
profile = df_clean.groupby('Cluster').mean(numeric_only=True)
print(profile.round(3).to_string())

print(f"\n{'='*50}")
print("TOP DISTINGUISHING FEATURES PER CLUSTER")
print('='*50)
global_mean = df_clean.drop(columns=['Cluster']).mean(numeric_only=True)
for c in range(best_k):
    cluster_rows = df_clean[df_clean['Cluster'] == c]
    diff = (cluster_rows.mean(numeric_only=True) - global_mean).abs().drop('Cluster', errors='ignore')
    top = diff.nlargest(5)
    print(f"\nCluster {c} (n={len(cluster_rows)}) most distinct features:")
    for feat, val in top.items():
        cluster_val = cluster_rows[feat].mean()
        print(f"  {feat}: cluster_mean={cluster_val:.3f}  (global_mean={global_mean[feat]:.3f})")`,

        'dbscan': `import pandas as pd
import numpy as np
from sklearn.cluster import DBSCAN
from sklearn.preprocessing import StandardScaler, LabelEncoder
from sklearn.neighbors import NearestNeighbors

df = pd.read_csv('your_data.csv')
for col in df.select_dtypes(include='object').columns:
    df[col] = LabelEncoder().fit_transform(df[col].astype(str))

df_clean = df.dropna()
scaler = StandardScaler()
X = scaler.fit_transform(df_clean)

# Auto-tune eps using k-distance
k = 5
nn = NearestNeighbors(n_neighbors=k).fit(X)
dists, _ = nn.kneighbors(X)
auto_eps = round(float(np.percentile(dists[:, -1], 90)), 3)
print(f"Auto-selected eps={auto_eps} (90th percentile of {k}-NN distances)")

model = DBSCAN(eps=auto_eps, min_samples=k)
labels = model.fit_predict(X)
n_clusters = len(set(labels)) - (1 if -1 in labels else 0)
n_noise = int((labels == -1).sum())

print(f"\n{'='*50}")
print("DBSCAN RESULTS")
print('='*50)
print(f"Clusters found : {n_clusters}")
print(f"Noise points   : {n_noise} / {len(X)} ({n_noise/len(X)*100:.1f}%)")

df_result = df_clean.copy()
df_result['Cluster'] = labels
print(f"\nCluster sizes:")
for c, cnt in df_result['Cluster'].value_counts().sort_index().items():
    label = 'NOISE' if c == -1 else f'Cluster {c}'
    print(f"  {label}: {cnt} rows ({cnt/len(df_result)*100:.1f}%)")

print(f"\n{'='*50}")
print("CLUSTER PROFILES (means, noise excluded)")
print('='*50)
core = df_result[df_result['Cluster'] != -1]
if len(core):
    print(core.groupby('Cluster').mean(numeric_only=True).round(3).to_string())
else:
    print("All points classified as noise â€” try a larger eps value.")`,

        'hierarchical': `import pandas as pd
import numpy as np
from sklearn.preprocessing import StandardScaler, LabelEncoder
from scipy.cluster.hierarchy import linkage, fcluster, inconsistent

df = pd.read_csv('your_data.csv')
for col in df.select_dtypes(include='object').columns:
    df[col] = LabelEncoder().fit_transform(df[col].astype(str))

df_clean = df.dropna()
X = StandardScaler().fit_transform(df_clean)
Z = linkage(X, method='ward')

# Try k = 2..6 and pick best by within-cluster variance
print("Hierarchical Clustering â€” testing k=2..6:")
best_k, best_var = 3, float('inf')
for k in range(2, min(7, len(df_clean))):
    lbl = fcluster(Z, t=k, criterion='maxclust')
    var = sum(
        np.var(X[lbl == c], axis=0).sum()
        for c in np.unique(lbl)
    )
    print(f"  k={k}: total within-cluster variance = {var:.4f}")
    if var < best_var:
        best_k, best_var = k, var

print(f"\n>>> Selected k = {best_k}")
labels = fcluster(Z, t=best_k, criterion='maxclust')
df_result = df_clean.copy()
df_result['Cluster'] = labels

print(f"\n{'='*50}")
print("CLUSTER SIZE DISTRIBUTION")
print('='*50)
print(df_result['Cluster'].value_counts().sort_index().to_string())

print(f"\n{'='*50}")
print("CLUSTER PROFILES (feature means)")
print('='*50)
print(df_result.groupby('Cluster').mean(numeric_only=True).round(3).to_string())

print(f"\n{'='*50}")
print("MERGE HISTORY â€” Top 10 largest merges (dendrogram peaks)")
print('='*50)
merge_dists = sorted(Z[:, 2], reverse=True)[:10]
for i, d in enumerate(merge_dists, 1):
    print(f"  Merge {i}: distance = {d:.4f}")`,

        'pca-viz': `import pandas as pd
import numpy as np
from sklearn.preprocessing import StandardScaler, LabelEncoder
from sklearn.decomposition import PCA

df = pd.read_csv('your_data.csv')
col_names = [c for c in df.select_dtypes(include='object').columns]
for col in col_names:
    df[col] = LabelEncoder().fit_transform(df[col].astype(str))

df_clean = df.dropna()
feature_names = list(df_clean.columns)
X = StandardScaler().fit_transform(df_clean)

pca = PCA()
coords = pca.fit_transform(X)
explained = pca.explained_variance_ratio_
cumulative = np.cumsum(explained)

print('='*50)
print("PCA â€” SCREE TABLE (variance explained per component)")
print('='*50)
print(f"{'PC':<6} {'Variance%':<12} {'Cumulative%':<14} {'Bar'}")
print('-'*50)
for i, (ev, cum) in enumerate(zip(explained, cumulative), 1):
    bar = 'â–ˆ' * int(ev * 40)
    print(f"PC{i:<4} {ev*100:>8.2f}%   {cum*100:>10.2f}%   {bar}")
    if cum > 0.95 and i > 1:
        print(f"  â†‘ {i} components explain >95% of variance")
        break

print(f"\n{'='*50}")
print("FEATURE LOADINGS â€” which features drive each PC")
print('='*50)
loadings = pd.DataFrame(
    pca.components_[:min(5, len(feature_names))].T,
    index=feature_names,
    columns=[f'PC{i+1}' for i in range(min(5, len(feature_names)))]
)
for pc in loadings.columns:
    top = loadings[pc].abs().nlargest(5).index
    print(f"\n{pc} top contributors:")
    for feat in top:
        val = loadings.loc[feat, pc]
        direction = '+' if val > 0 else '-'
        print(f"  {direction} {feat}: {val:.4f}")

print(f"\nSummary: {int((cumulative > 0.90).argmax()) + 1} components needed for 90% variance")`,

        // â”€â”€ Anomaly Detection â”€â”€
        'isolation-forest': `import pandas as pd
import numpy as np
from sklearn.ensemble import IsolationForest
from sklearn.preprocessing import StandardScaler, LabelEncoder

df = pd.read_csv('your_data.csv')
original_df = df.copy()
for col in df.select_dtypes(include='object').columns:
    df[col] = LabelEncoder().fit_transform(df[col].astype(str))

df_clean = df.dropna().reset_index(drop=True)
X = StandardScaler().fit_transform(df_clean)

model = IsolationForest(contamination=0.05, random_state=42)
scores = model.fit(X).decision_function(X)   # lower = more anomalous
labels = model.predict(X)

df_result = df_clean.copy()
df_result['anomaly_score'] = -scores   # flip sign: higher = more anomalous
df_result['is_anomaly'] = (labels == -1)

anomalies = int((labels == -1).sum())
normal = int((labels == 1).sum())

print(f"{'='*55}")
print("ISOLATION FOREST â€” ANOMALY DETECTION RESULTS")
print('='*55)
print(f"Total rows    : {len(df_result)}")
print(f"Normal        : {normal} ({normal/len(df_result)*100:.1f}%)")
print(f"Anomalies     : {anomalies} ({anomalies/len(df_result)*100:.1f}%)")

anom_df = df_result[df_result['is_anomaly']].sort_values('anomaly_score', ascending=False)
print(f"\n{'='*55}")
print(f"TOP 20 MOST ANOMALOUS ROWS (by isolation score)")
print('='*55)
print(anom_df.drop(columns=['is_anomaly']).head(20).to_string(index=True))

print(f"\n{'='*55}")
print("FEATURE STATS: ANOMALIES vs NORMAL")
print('='*55)
norm_df = df_result[~df_result['is_anomaly']]
for col in df_clean.columns:
    a_mean = anom_df[col].mean() if col in anom_df.columns else None
    n_mean = norm_df[col].mean() if col in norm_df.columns else None
    if a_mean is not None and n_mean is not None and abs(a_mean - n_mean) > 0.01:
        print(f"  {col}: anomaly_mean={a_mean:.3f}  normal_mean={n_mean:.3f}  diff={a_mean-n_mean:+.3f}")`,

        // â”€â”€ Dimensionality Reduction â”€â”€
        'tsne': `import pandas as pd
import numpy as np
from sklearn.manifold import TSNE
from sklearn.preprocessing import StandardScaler, LabelEncoder
from sklearn.cluster import KMeans
from sklearn.metrics import silhouette_score

df = pd.read_csv('your_data.csv')
for col in df.select_dtypes(include='object').columns:
    df[col] = LabelEncoder().fit_transform(df[col].astype(str))

df_clean = df.dropna().reset_index(drop=True)
os_size = min(1000, len(df_clean))   # t-SNE is slow on very large sets
sample = df_clean.sample(os_size, random_state=42) if len(df_clean) > 1000 else df_clean
X = StandardScaler().fit_transform(sample)

perp = min(30, max(5, len(sample)//10))
print(f"Running t-SNE (n={len(sample)}, perplexity={perp})...")
tsne = TSNE(n_components=2, perplexity=perp, random_state=42, n_iter=1000)
coords = tsne.fit_transform(X)

# Run KMeans on t-SNE coords to detect natural clusters
best_k, best_score = 2, -1
for k in range(2, min(9, len(sample))):
    lbl = KMeans(k, random_state=42, n_init=10).fit_predict(coords)
    s = silhouette_score(coords, lbl)
    if s > best_score:
        best_k, best_score = k, s

final_labels = KMeans(best_k, random_state=42, n_init=10).fit_predict(coords)

df_out = pd.DataFrame({'tsne_x': coords[:,0], 'tsne_y': coords[:,1], 'cluster': final_labels})

print(f"\n{'='*55}")
print("t-SNE EMBEDDING ANALYSIS")
print('='*55)
print(f"Rows embedded  : {len(sample)}")
print(f"Clusters found : {best_k} (silhouette = {best_score:.4f})")
print(f"\nt-SNE coordinate ranges:")
print(f"  X axis: [{coords[:,0].min():.2f}, {coords[:,0].max():.2f}]")
print(f"  Y axis: [{coords[:,1].min():.2f}, {coords[:,1].max():.2f}]")
print(f"\nCluster size distribution:")
cs = pd.Series(final_labels).value_counts().sort_index()
for c, n in cs.items():
    print(f"  Cluster {c}: {n} rows ({n/len(sample)*100:.1f}%)")
print(f"\nCluster centroids in embedding space:")
print(df_out.groupby('cluster')[['tsne_x','tsne_y']].mean().round(3).to_string())
print(f"\nTip: t-SNE is non-linear; distances between clusters are NOT meaningful.")
print(f"Use this embedding to visually confirm cluster separability.")`,

        // â”€â”€ Ensemble: model comparison â”€â”€
        'model-comparison-clf': `import pandas as pd
from sklearn.model_selection import train_test_split, cross_val_score
from sklearn.preprocessing import LabelEncoder, StandardScaler
from sklearn.pipeline import Pipeline
from sklearn.ensemble import RandomForestClassifier, GradientBoostingClassifier, AdaBoostClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.svm import SVC
from sklearn.neighbors import KNeighborsClassifier
from sklearn.naive_bayes import GaussianNB
from sklearn.tree import DecisionTreeClassifier

df = pd.read_csv('your_data.csv')
for col in df.select_dtypes(include='object').columns:
    df[col] = LabelEncoder().fit_transform(df[col].astype(str))

X = df.drop(columns=['${target}'])
y = df['${target}']

models = {
    'Random Forest': RandomForestClassifier(200, random_state=42),
    'Gradient Boosting': GradientBoostingClassifier(random_state=42),
    'Logistic Regression': Pipeline([('s', StandardScaler()), ('lr', LogisticRegression(max_iter=1000))]),
    'SVM': Pipeline([('s', StandardScaler()), ('svm', SVC())]),
    'KNN': Pipeline([('s', StandardScaler()), ('knn', KNeighborsClassifier())]),
    'Naive Bayes': GaussianNB(),
    'Decision Tree': DecisionTreeClassifier(max_depth=6, random_state=42),
    'AdaBoost': AdaBoostClassifier(random_state=42),
}

print(f"{'Model':<25} {'Accuracy':>10} {'Std':>8}")
print('-' * 45)
for name, model in models.items():
    scores = cross_val_score(model, X, y, cv=5, scoring='accuracy')
    print(f"{name:<25} {scores.mean():>10.4f} {scores.std():>8.4f}")`,

        'model-comparison-reg': `import pandas as pd
from sklearn.model_selection import cross_val_score
from sklearn.preprocessing import LabelEncoder, StandardScaler
from sklearn.pipeline import Pipeline
from sklearn.ensemble import RandomForestRegressor, GradientBoostingRegressor, AdaBoostRegressor
from sklearn.linear_model import Ridge, Lasso, ElasticNet
from sklearn.svm import SVR
from sklearn.neighbors import KNeighborsRegressor
from sklearn.tree import DecisionTreeRegressor

df = pd.read_csv('your_data.csv')
for col in df.select_dtypes(include='object').columns:
    df[col] = LabelEncoder().fit_transform(df[col].astype(str))

X = df.drop(columns=['${target}'])
y = df['${target}']

models = {
    'Random Forest': RandomForestRegressor(200, random_state=42),
    'Gradient Boosting': GradientBoostingRegressor(random_state=42),
    'Ridge': Pipeline([('s', StandardScaler()), ('m', Ridge())]),
    'Lasso': Pipeline([('s', StandardScaler()), ('m', Lasso())]),
    'ElasticNet': Pipeline([('s', StandardScaler()), ('m', ElasticNet())]),
    'SVR': Pipeline([('s', StandardScaler()), ('m', SVR())]),
    'KNN': Pipeline([('s', StandardScaler()), ('m', KNeighborsRegressor())]),
    'Decision Tree': DecisionTreeRegressor(max_depth=6, random_state=42),
}

print(f"{'Model':<25} {'RÂ²':>10} {'Std':>8}")
print('-' * 45)
for name, model in models.items():
    scores = cross_val_score(model, X, y, cv=5, scoring='r2')
    print(f"{name:<25} {scores.mean():>10.4f} {scores.std():>8.4f}")`,
    };

    return lib[modelId] || `# Code for "${modelId}" â€” not found.\n# Try one of the supported models.`;
}


// â”€â”€â”€ Build the full suggestion response â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function buildSuggestion(type, targetCol, columns, numCols, catCols) {
    // Models per problem type, with their IDs for code lookup
    const map = {
        classification: {
            problem: 'Classification',
            description: `Column <strong>"${targetCol}"</strong> looks like a categorical target â€” predict the class label.`,
            models: [
                { id: 'random-forest-clf', name: 'Random Forest Classifier', why: 'Handles mixed types, robust to outliers, no scaling needed' },
                { id: 'logistic-regression', name: 'Logistic Regression', why: 'Fast, interpretable baseline' },
                { id: 'svm-clf', name: 'SVM (RBF kernel)', why: 'Great on smallâ€“medium datasets with clear margins' },
                { id: 'knn-clf', name: 'K-Nearest Neighbors', why: 'Simple, instance-based, good for non-linear boundaries' },
                { id: 'naive-bayes', name: 'Naive Bayes', why: 'Ultra-fast, great for text and sparse data' },
                { id: 'decision-tree-clf', name: 'Decision Tree', why: 'Fully interpretable, easy to visualise rules' },
                { id: 'neural-net-clf', name: 'Neural Network (Keras)', why: 'Deep learning â€” best for complex non-linear patterns' },
                { id: 'model-comparison-clf', name: 'Compare All Models', why: 'Auto-benchmark 8 classifiers with cross-validation' },
            ],
            preprocessing: [
                'Encode categoricals: pd.get_dummies() or LabelEncoder',
                'Scale numerics: StandardScaler or MinMaxScaler',
                'Handle imbalance: class_weight="balanced" or SMOTE',
                'Split: train_test_split(test_size=0.2, stratify=y)',
                'Feature selection: SelectKBest or feature_importances_'
            ],
            defaultModel: 'random-forest-clf'
        },
        regression: {
            problem: 'Regression',
            description: `Column <strong>"${targetCol}"</strong> looks like a continuous target â€” predict its value.`,
            models: [
                { id: 'gradient-boost-reg', name: 'Gradient Boosting (sklearn)', why: 'Best-in-class on tabular data, pure sklearn' },
                { id: 'random-forest-reg', name: 'Random Forest Regressor', why: 'Robust to outliers, no scaling needed' },
                { id: 'ridge-lasso-reg', name: 'Ridge / Lasso / ElasticNet', why: 'Interpretable, handles multicollinearity' },
                { id: 'svr-reg', name: 'SVR', why: 'Works well when features are on similar scale' },
                { id: 'knn-reg', name: 'K-Nearest Neighbors', why: 'Non-parametric, adapts to local patterns' },
                { id: 'decision-tree-reg', name: 'Decision Tree', why: 'Interpretable, fast training' },
                { id: 'neural-net-reg', name: 'Neural Network (Keras)', why: 'Deep learning for complex non-linear regression' },
                { id: 'model-comparison-reg', name: 'Compare All Models', why: 'Auto-benchmark 8 regressors with cross-validation' },
            ],
            preprocessing: [
                'Drop or impute null values first',
                'Encode categoricals: pd.get_dummies()',
                'Scale: StandardScaler (required for Ridge/Lasso/SVR/KNN)',
                'Log-transform skewed target if needed',
                'Split: train_test_split(test_size=0.2, random_state=42)',
                'Check for outliers in target variable'
            ],
            defaultModel: 'gradient-boost-reg'
        },
        forecasting: {
            problem: 'Time-Series Forecasting',
            description: 'A date/time column was detected. Forecast future values over time.',
            models: [
                { id: 'prophet', name: 'Prophet (Meta)', why: 'Easy-to-use, handles seasonality & holidays automatically' },
                { id: 'arima', name: 'ARIMA / SARIMA', why: 'Classic, interpretable, great for stationary series' },
            ],
            preprocessing: [
                'Parse date: pd.to_datetime(df["date_col"])',
                'Sort by date and set as index',
                'Resample if uneven: df.resample("W").mean()',
                'Handle gaps: df.asfreq("D").ffill()',
                'Engineer lag & rolling window features'
            ],
            defaultModel: 'prophet'
        },
        unsupervised: {
            problem: 'Clustering (Unsupervised)',
            description: 'No obvious target detected. Suitable for clustering, anomaly detection, or dimensionality reduction.',
            models: [
                { id: 'kmeans', name: 'K-Means Clustering', why: 'Fast, scalable starting point' },
                { id: 'dbscan', name: 'DBSCAN', why: 'Arbitrary-shape clusters, handles noise & outliers' },
                { id: 'hierarchical', name: 'Hierarchical Clustering', why: 'No need to specify k, produces a dendrogram' },
                { id: 'pca-viz', name: 'PCA + Visualisation', why: 'Reduce to 2D/3D for exploratory analysis' },
                { id: 'isolation-forest', name: 'Isolation Forest', why: 'Anomaly / outlier detection â€” unsupervised' },
                { id: 'tsne', name: 't-SNE Embedding', why: 'Non-linear 2D embedding for visualization' },
            ],
            preprocessing: [
                'Encode categoricals: LabelEncoder or OneHotEncoder',
                'Scale ALL features: StandardScaler (critical for KMeans/DBSCAN)',
                'Drop nulls or impute before clustering',
                'Use Elbow Method or Silhouette Score to pick k',
                'Reduce dimensions with PCA if >10 features'
            ],
            defaultModel: 'kmeans'
        }
    };

    const cfg = map[type] || map.unsupervised;
    const defaultCode = codeForModel(cfg.defaultModel, targetCol, []);

    return {
        ...cfg,
        targetCol: targetCol || '',   // expose for frontend use
        code: defaultCode,
        allCodes: Object.fromEntries(
            cfg.models.map(m => [m.id, codeForModel(m.id, targetCol, [])])
        )
    };
}

function prepareCodeForExecution(modelId, targetCol, csvPathNumSlashes) {
    let rawCode = codeForModel(modelId, targetCol, []);

    // Data loading + auto-cleaning replaces 'your_data.csv'
    const dataLoaderAndCleaner = `df = pd.read_csv(r'${csvPathNumSlashes}')
# Auto-clean user data
df.dropna(axis=1, how='all', inplace=True)
for col in df.columns:
    if df[col].dtype == 'object':
        df[col] = df[col].fillna(df[col].mode()[0] if not df[col].mode().empty else 'Unknown')
    else:
        df[col] = df[col].fillna(df[col].median() if not pd.isna(df[col].median()) else 0)`;

    rawCode = rawCode.replace(/df = pd\.read_csv\(['"]your_data\.csv['"]\)/g, dataLoaderAndCleaner);

    // Safe stratify: skip stratify when any class has < 2 samples
    rawCode = rawCode.replace(
        /stratify=y/g,
        `stratify=y if (len(y.value_counts()) > 1 and y.value_counts().min() >= 2) else None`
    );

    // Disable GUI plot calls
    rawCode = rawCode.replace(/plt\.show\(\)/g, '# plt.show() disabled');

    // Remove the first bare 'import pandas as pd' since the preamble already has it
    rawCode = rawCode.replace(/^import pandas as pd\r?\n/m, '');

    // === Preamble ===
    // Monkey-patches cross_val_score + GridSearchCV at the Python level so
    // n_splits > min_class errors NEVER happen no matter what cv= value the
    // generated code passes — works for multiline calls too.
    const preamble = `
import warnings
warnings.filterwarnings('ignore')
import matplotlib
matplotlib.use('Agg')
import pandas as pd

# ---- Safe CV monkey-patch -----------------------------------------------
import sklearn.model_selection as _skl_ms
_orig_cross_val_score = _skl_ms.cross_val_score
_orig_GridSearchCV    = _skl_ms.GridSearchCV

def _safe_cv_val(y, requested_cv=5):
    try:
        vc = pd.Series(y).value_counts()
        return max(2, min(int(requested_cv), int(vc.min())))
    except Exception:
        return 2

def _safe_cross_val_score(estimator, X, y, *args, cv=5, **kwargs):
    cv = _safe_cv_val(y, cv if isinstance(cv, int) else 5)
    return _orig_cross_val_score(estimator, X, y, *args, cv=cv, **kwargs)

class _SafeGridSearchCV(_orig_GridSearchCV):
    def fit(self, X, y=None, **fit_params):
        if y is not None and isinstance(self.cv, int):
            self.cv = _safe_cv_val(y, self.cv)
        return super().fit(X, y, **fit_params)

_skl_ms.cross_val_score = _safe_cross_val_score
_skl_ms.GridSearchCV    = _SafeGridSearchCV
from sklearn.model_selection import cross_val_score, GridSearchCV, train_test_split
# ---- End safe CV patch ---------------------------------------------------
`;

    return preamble + rawCode;
}


module.exports = { getMLSuggestion, prepareCodeForExecution };
