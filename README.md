# Nifty 50 Portfolio Optimizer

**Mean-variance portfolio optimization under cardinality, sector, and transaction-cost constraints, built on 27 years of Nifty 50 data.**

A full-stack decision-support tool that implements Markowitz mean-variance optimization in two modes:

- **Easy Mode (convex QP):** the idealized benchmark. No stock-count limit, no sector exclusions, no fees.
- **Hard Mode (MIQP):** a realistic model with binary stock-selection variables that enforce a **cardinality limit ($K$)**, **sector filtering**, and a **fixed per-stock brokerage fee**.

An automated **Auto-Sharpe** sweep can also search the efficient frontier for the tangency portfolio that maximizes the Sharpe ratio over a 7% risk-free rate.

**Authors:** Sri Hansika Chitturi, Kuppa Mahithi, Geethika Grandhe

---

## Why this project

Classical mean-variance optimization is a convex quadratic program, but its solutions are often hard to execute in practice:

1. **Dust weights.** The optimizer may give tiny allocations (e.g. 0.05%) to 20 or more stocks just to shave off a little variance.
2. **Transaction friction.** Real portfolios pay fixed per-order or per-position costs. A continuous optimizer treats holding 40 stocks as costing the same as holding 4.
3. **Sector constraints.** Investors often restrict capital to certain sectors because of a market view or a mandate.

This project puts the idealized model and a constraint-aware model side by side, so you can see exactly what diversification, sector limits, cardinality, and fees cost in risk-adjusted performance.

## Features

- **Two optimization regimes:** Easy (QP) and Hard (MIQP), switchable from the UI.
- **Cardinality limit $K$:** cap the portfolio at no more than $K$ stocks.
- **Sector filtering:** restrict the investable universe to chosen sectors.
- **Flat per-stock brokerage fee:** deducted from expected return, which creates a genuine discrete trade-off between adding a stock and paying its fee.
- **Manual target return or Auto-Sharpe:** fix a target annual return, or let the engine sweep 25 candidate targets and pick the maximum-Sharpe portfolio.
- **Flexible lookback window:** date pickers plus 1Y, 3Y, 5Y, 10Y, and All presets, automatically clamped to the dataset range.
- **Rich results:** expected return, volatility, Sharpe ratio, total brokerage fees, number of stocks held, and allocation donut charts by stock and by sector.
- **Exports:** download results as CSV or PDF.
- **Robust error handling:** infeasible or under-determined problems return structured HTTP 422 errors, and the UI shows a clear banner instead of stale results.
- **Light and dark themes.**

## Architecture

The system is a decoupled three-tier web application.

| Layer | Technologies | Responsibilities |
|---|---|---|
| **Optimization engine** (`portfolio_engine.py`) | Python, Pandas, NumPy, CVXPY, IBM CPLEX | Data window filtering, annualized $\mu$ and $\Sigma$, QP/MIQP construction, Auto-Sharpe frontier sweep |
| **API and validation** (`app.py`) | FastAPI, Pydantic, Uvicorn | Exposes the REST endpoints, validates inputs, clamps date ranges, maps solver infeasibility to structured HTTP 422 responses |
| **Interactive client** (`App.tsx`, `ResultsPanel.tsx`) | React, TypeScript, Vite, Tailwind CSS | Mode toggle, date presets, Auto-Sharpe vs manual controls, allocation charts, sector breakdowns, CSV/PDF export |

```
PortfolioOptimiser/
├── backend/
│   ├── app.py                         # FastAPI app and request validation
│   ├── portfolio_engine.py            # CVXPY QP / MIQP engine
│   ├── requirements.txt
│   └── nifty50_historical_data.csv    # historical prices
└── frontend/                          # React + TypeScript + Vite client
```

## Prerequisites

- **Python** 3.10 or higher
- **Node.js** 18 or higher (includes `npm`)
- **Optimization solver:** IBM ILOG CPLEX Optimization Studio, or the CVXPY-compatible open-source solvers (`clarabel`, `highs`, `scipy`) listed in `requirements.txt`

## Dataset

The optimizer uses `nifty50_historical_data.csv`, compiled from Yahoo Finance records for **49 Nifty 50 constituents from 1999 to 2026** (over 300,000 daily observations). Each row contains the trading date, stock ticker, sector, and closing price.

- Location: `backend/nifty50_historical_data.csv`
- Repository link: https://github.com/koa-la-06/PortfolioOptimiser/blob/main/backend/nifty50_historical_data.csv

If you are running from an archive that does not include the CSV, download it from the link above and place it at `PortfolioOptimiser/backend/nifty50_historical_data.csv`.

## Getting started

### 1. Start the backend (FastAPI)

Open a terminal in the `backend/` directory:

```bash
cd backend
python -m venv .venv

# Activate the virtual environment
# macOS / Linux:
source .venv/bin/activate
# Windows (PowerShell):
# .venv\Scripts\Activate.ps1

pip install -r requirements.txt
uvicorn app:app --reload --host 127.0.0.1 --port 8000
```

Check that the backend is running by opening http://127.0.0.1:8000/api/health.

### 2. Start the frontend (React + Vite)

Open a second terminal in the `frontend/` directory:

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173/ in your browser.

## Using the app

1. **Choose a mode:** Easy (QP) or Hard (MIQP).
2. **Pick a date range** with the date pickers or the 1Y / 3Y / 5Y / 10Y / All presets.
3. **Choose how to set the return target:**
   - *Optimal (Max Sharpe)* runs the Auto-Sharpe sweep.
   - *Manual target* lets you enter a target annual return.
4. **In Hard Mode,** set the maximum number of stocks $K$, the allowed sectors, and the per-stock brokerage fee.
5. Click **Optimise portfolio**.
6. Review the metrics and the by-stock and by-sector allocation charts, then export a CSV or PDF report if needed.

If the constraints cannot be satisfied (for example, a target return higher than any combination of stocks can reach), the app shows an *Infeasible portfolio* message. Try lowering the target return, raising $K$, allowing more sectors, or lowering the fee.

## API reference

| Endpoint | Description |
|---|---|
| `GET /api/health` | Health check |
| `GET /api/meta` | Dataset date range and the number of stocks per sector |
| `POST /api/optimize` | Runs the optimization for the given mode, date range, target, and constraints |

Failed optimizations return **HTTP 422 (Unprocessable Content)** with a structured error code, either `INFEASIBLE` or `INSUFFICIENT_DATA`. Interactive API docs are available at http://127.0.0.1:8000/docs while the backend is running (FastAPI default).
