# Nifty 50 Portfolio Optimizer

Full-stack Markowitz Mean-Variance Portfolio Optimizer supporting both idealized continuous **Easy Mode (QP)** and constraint-aware **Hard Mode (MIQP)** with cardinality limits ($K$), sector filtering, fixed per-stock brokerage fees, and automated Maximum Sharpe Ratio frontier sweeping.

## Prerequisites
* **Python:** 3.10 or higher
* **Node.js & npm:** Node 18+ (includes `npm`)
* **Optimization Solver:** IBM ILOG CPLEX Optimization Studio (or CVXPY-compatible open-source solvers `clarabel` / `highs` / `scipy` listed in `requirements.txt`)

---

## 1. Dataset
The historical market dataset (`nifty50_historical_data.csv`) is located in `backend/nifty50_historical_data.csv` and is also hosted in the repository:
* **Dataset URL:** https://github.com/koa-la-06/PortfolioOptimiser/blob/main/backend/nifty50_historical_data.csv

*(If running from an archive without the CSV bundled, download it from the link above and place it in `PortfolioOptimiser/backend/nifty50_historical_data.csv`.)*

---

## 2. Start the Backend Server (FastAPI)
Open a terminal in the `backend/` directory:

```bash
cd backend
python -m venv .venv

# Activate virtual environment:
# macOS / Linux:
source .venv/bin/activate
# Windows (PowerShell):
# .venv\Scripts\Activate.ps1

pip install -r requirements.txt
uvicorn app:app --reload --host 127.0.0.1 --port 8000
```

Verify the backend is running by visiting `http://127.0.0.1:8000/api/health`.

---

## 3. Start the Frontend Client (React + Vite)
Open a second terminal in the `frontend/` directory:

```bash
cd frontend
npm install
npm run dev
```

Open the local URL http://localhost:5173/ in your browser.